package com.orionkey.service.impl;

import com.orionkey.constant.CardKeyStatus;
import com.orionkey.entity.*;
import com.orionkey.repository.CardKeyRepository;
import com.orionkey.repository.ExternalFulfillmentRepository;
import com.orionkey.service.ExternalFulfillmentService;
import com.orionkey.service.SupplyProvider;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Slf4j
@Service
public class ExternalFulfillmentServiceImpl implements ExternalFulfillmentService {
    private final ExternalFulfillmentRepository repository;
    private final CardKeyRepository cardKeyRepository;
    private final Map<String, SupplyProvider> providers;

    public ExternalFulfillmentServiceImpl(ExternalFulfillmentRepository repository,
                                          CardKeyRepository cardKeyRepository,
                                          List<SupplyProvider> providers) {
        this.repository = repository;
        this.cardKeyRepository = cardKeyRepository;
        this.providers = providers.stream().collect(Collectors.toUnmodifiableMap(SupplyProvider::code, Function.identity()));
    }

    @Override
    @Transactional
    public boolean fulfill(OrderItem item, Product product) {
        ExternalFulfillment job = repository.findByOrderItemId(item.getId()).orElseGet(() -> {
            ExternalFulfillment created = new ExternalFulfillment();
            created.setOrderId(item.getOrderId());
            created.setOrderItemId(item.getId());
            created.setSupplierCode(product.getSupplierCode());
            created.setExternalProductId(product.getExternalProductId());
            created.setIdempotencyKey("forest:" + item.getOrderId() + ":" + item.getId());
            return repository.save(created);
        });
        if ("SUCCEEDED".equals(job.getStatus())) return true;
        if (job.getAttempts() >= 5) return false;

        SupplyProvider provider = providers.get(job.getSupplierCode());
        if (provider == null) {
            job.setStatus("FAILED");
            job.setLastError("未知供应商: " + job.getSupplierCode());
            repository.save(job);
            return false;
        }

        job.setStatus("PROCESSING");
        job.setAttempts(job.getAttempts() + 1);
        repository.save(job);
        SupplyProvider.SupplyResult result = provider.purchase(
                job.getExternalProductId(), item.getQuantity(), job.getIdempotencyKey());
        if (!result.success() || result.items().size() != item.getQuantity()) {
            job.setStatus("FAILED");
            job.setLastError(result.error() != null ? result.error() : "供应商返回数量不一致");
            repository.save(job);
            return false;
        }

        for (String content : result.items()) {
            CardKey key = new CardKey();
            key.setProductId(item.getProductId());
            key.setSpecId(item.getSpecId());
            key.setContent(content);
            key.setStatus(CardKeyStatus.SOLD);
            key.setOrderId(item.getOrderId());
            key.setOrderItemId(item.getId());
            key.setSoldAt(LocalDateTime.now());
            cardKeyRepository.save(key);
        }
        job.setSupplierOrderId(result.supplierOrderId());
        job.setStatus("SUCCEEDED");
        job.setLastError(null);
        repository.save(job);
        return true;
    }
}
