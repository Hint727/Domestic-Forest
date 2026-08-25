package com.orionkey.service.impl;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.orionkey.constant.ErrorCode;
import com.orionkey.exception.BusinessException;
import com.orionkey.service.BepusdtService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Map;
import java.util.TreeMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class BepusdtServiceImpl implements BepusdtService {

    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;

    @Override
    public BepusdtPaymentResult createPayment(BepusdtConfig config, String orderId, BigDecimal amount, String productName) {
        // 构建表单参数（不包含 key 和 sign）
        Map<String, String> params = new TreeMap<>();
        params.put("pid", "1000");                              // BEpusdt 固定商户号
        params.put("type", config.tradeType());                 // usdt.trc20 或 usdt.bep20
        params.put("out_trade_no", orderId);
        params.put("money", amount.stripTrailingZeros().toPlainString());
        params.put("name", productName);
        params.put("notify_url", config.notifyUrl());
        params.put("return_url", config.redirectUrl());

        // 生成签名（使用 apiToken 计算）
        String sign = buildSignForSubmit(config.apiToken(), params);
        log.debug("Generated sign: {}", sign);

        // 添加 sign 和 key 到请求参数
        params.put("sign", sign);
        params.put("key", config.apiToken());

        // 构建 application/x-www-form-urlencoded 请求体
        StringBuilder formData = new StringBuilder();
        for (Map.Entry<String, String> entry : params.entrySet()) {
            if (formData.length() > 0) formData.append("&");
            formData.append(entry.getKey()).append("=").append(entry.getValue());
        }

        // 请求 URL
        String url = config.apiUrl();
        if (!url.endsWith("/")) url += "/";
        url += "submit.php";

        log.info("BEpusdt createPayment: orderId={}, amount={}, tradeType={}, apiUrl={}",
                orderId, amount, config.tradeType(), url);
        log.debug("BEpusdt request params: {}", params);

        // 发送 POST 请求
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_FORM_URLENCODED);
        HttpEntity<String> request = new HttpEntity<>(formData.toString(), headers);

        ResponseEntity<String> response;
        try {
            response = restTemplate.postForEntity(url, request, String.class);
        } catch (Exception e) {
            log.error("BEpusdt API network error: {}", e.getMessage());
            throw new BusinessException(ErrorCode.CHANNEL_UNAVAILABLE, "USDT 支付创建失败：网络异常，请重试");
        }

        String responseBody = response.getBody();
        if (responseBody == null || responseBody.isBlank()) {
            log.error("BEpusdt API returned empty response");
            throw new BusinessException(ErrorCode.CHANNEL_UNAVAILABLE, "USDT 支付创建失败：响应为空");
        }

        log.info("BEpusdt API raw response: {}", responseBody);

        // 解析 JSON 响应
        Map<String, Object> result;
        try {
            result = objectMapper.readValue(responseBody, new TypeReference<>() {});
        } catch (Exception e) {
            log.error("BEpusdt API response parse error: {}", responseBody);
            throw new BusinessException(ErrorCode.CHANNEL_UNAVAILABLE, "USDT 支付创建失败：" + responseBody);
        }

        // submit.php 返回格式：{"code":1, "msg":"success", "data":{...}}
        int code = result.get("code") instanceof Number n ? n.intValue() : -1;
        if (code != 1) {
            String msg = result.get("msg") != null ? result.get("msg").toString() : "未知错误";
            log.error("BEpusdt API error: code={}, msg={}", code, msg);
            throw new BusinessException(ErrorCode.CHANNEL_UNAVAILABLE, "USDT 支付创建失败：" + msg);
        }

        @SuppressWarnings("unchecked")
        Map<String, Object> data = (Map<String, Object>) result.get("data");
        if (data == null) {
            throw new BusinessException(ErrorCode.CHANNEL_UNAVAILABLE, "USDT 支付创建失败：响应缺少 data 字段");
        }

        String paymentUrl = getString(data, "payurl");      // 支付二维码链接
        String tradeId = getString(data, "trade_no");       // BEpusdt 交易号

        if (paymentUrl == null || paymentUrl.isBlank()) {
            log.error("BEpusdt response missing payurl: {}", data);
            throw new BusinessException(ErrorCode.CHANNEL_UNAVAILABLE, "USDT 支付创建失败：未获取到支付链接");
        }

        log.info("BEpusdt payment created: tradeId={}, paymentUrl={}", tradeId, paymentUrl);
        return new BepusdtPaymentResult(tradeId, null, null, paymentUrl, 900);
    }

    /**
     * BEpusdt submit.php 接口签名算法：
     * 1. 排除 sign 参数
     * 2. 按参数名升序排序
     * 3. 拼接成 key1=value1&key2=value2&... 格式
     * 4. 末尾加上 &key=API_TOKEN
     * 5. MD5 小写
     */
    private String buildSignForSubmit(String apiToken, Map<String, String> params) {
        TreeMap<String, String> sorted = new TreeMap<>(params);
        sorted.remove("sign");      // 移除 sign 本身
        sorted.remove("key");       // 移除 key（如果有）

        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> entry : sorted.entrySet()) {
            String value = entry.getValue();
            if (value == null || value.isEmpty()) continue;
            if (sb.length() > 0) sb.append("&");
            sb.append(entry.getKey()).append("=").append(value);
        }
        // 末尾加上 &key=API_TOKEN
        sb.append("&key=").append(apiToken);

        log.debug("Sign string: {}", sb);
        return md5(sb.toString());
    }

    // ========== 以下为接口方法（BepusdtService 要求实现）==========

    @Override
    public String buildSign(String apiToken, Map<String, String> params) {
        return buildSignForSubmit(apiToken, params);
    }

    @Override
    public boolean verifySign(String apiToken, Map<String, String> params, String signature) {
        if (signature == null || signature.isEmpty()) return false;
        String expected = buildSign(apiToken, params);
        return expected.equalsIgnoreCase(signature);
    }

    private String md5(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException("MD5 algorithm not available", e);
        }
    }

    private static String getString(Map<String, Object> map, String key) {
        Object val = map.get(key);
        return val != null ? val.toString() : "";
    }
}