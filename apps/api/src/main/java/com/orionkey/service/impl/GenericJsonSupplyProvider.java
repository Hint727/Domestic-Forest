package com.orionkey.service.impl;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.orionkey.service.SupplyProvider;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;

@Component
@RequiredArgsConstructor
public class GenericJsonSupplyProvider implements SupplyProvider {
    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;
    @Value("${supplier.generic.base-url:}") private String baseUrl;
    @Value("${supplier.generic.api-key:}") private String apiKey;
    @Value("${supplier.generic.api-secret:}") private String apiSecret;

    @Override public String code() { return "generic"; }

    @Override
    public SupplyResult purchase(String externalProductId, int quantity, String idempotencyKey) {
        if (baseUrl.isBlank() || apiKey.isBlank() || apiSecret.isBlank()) {
            return new SupplyResult(false, null, List.of(), "供应商 generic 未配置");
        }
        try {
            String timestamp = String.valueOf(Instant.now().getEpochSecond());
            String nonce = UUID.randomUUID().toString();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("product_id", externalProductId);
            body.put("quantity", quantity);
            body.put("idempotency_key", idempotencyKey);
            String json = objectMapper.writeValueAsString(body);
            String signature = hmac(timestamp + "\n" + nonce + "\n" + sha256(json));

            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.set("X-Api-Key", apiKey);
            headers.set("X-Timestamp", timestamp);
            headers.set("X-Nonce", nonce);
            headers.set("X-Signature", signature);
            headers.set("Idempotency-Key", idempotencyKey);
            ResponseEntity<String> response = restTemplate.exchange(
                    baseUrl.replaceAll("/$", "") + "/orders", HttpMethod.POST,
                    new HttpEntity<>(json, headers), String.class);
            Map<String, Object> data = objectMapper.readValue(response.getBody(), new TypeReference<>() {});
            boolean ok = Boolean.TRUE.equals(data.get("success"));
            List<String> items = data.get("items") instanceof List<?> list
                    ? list.stream().map(Object::toString).toList() : List.of();
            return new SupplyResult(ok, Objects.toString(data.get("order_id"), null), items,
                    ok ? null : Objects.toString(data.get("message"), "供应商返回失败"));
        } catch (Exception e) {
            return new SupplyResult(false, null, List.of(), "供应商请求失败: " + e.getClass().getSimpleName());
        }
    }

    private String hmac(String value) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(apiSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
    }
    private String sha256(String value) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(value.getBytes(StandardCharsets.UTF_8)));
    }
}
