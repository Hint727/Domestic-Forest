package com.orionkey.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.orionkey.entity.PaymentChannel;
import com.orionkey.repository.PaymentChannelRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Slf4j
@Component
@Order(20)
@RequiredArgsConstructor
public class BootstrapPaymentChannelRunner implements ApplicationRunner {
    private final PaymentChannelRepository paymentChannelRepository;
    private final ObjectMapper objectMapper;

    @Value("${payment.wallets.trc20}") private String trc20Wallet;
    @Value("${payment.wallets.bep20}") private String bep20Wallet;
    @Value("${payment.cny-per-usdt:7.20}") private String cnyPerUsdt;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        upsert("usdt_trc20", "USDT (TRC-20)", trc20Wallet, 10);
        upsert("usdt_bep20", "USDT (BEP-20)", bep20Wallet, 20);
    }

    private void upsert(String code, String name, String wallet, int sortOrder) {
        var existing = paymentChannelRepository.findByChannelCodeAndIsDeleted(code, 0);
        PaymentChannel channel = existing.orElseGet(PaymentChannel::new);
        ObjectNode config = objectMapper.createObjectNode();
        config.put("mode", "direct");
        config.put("wallet_address", wallet);
        config.put("cny_per_usdt", cnyPerUsdt);

        channel.setChannelCode(code);
        channel.setChannelName(name);
        channel.setProviderType("usdt");
        channel.setConfigData(config.toString());
        if (existing.isEmpty()) channel.setEnabled(true);
        channel.setSortOrder(sortOrder);
        channel.setIsDeleted(0);
        paymentChannelRepository.save(channel);
        log.info("已配置 {} 直接收款地址", code);
    }
}
