package com.orionkey.service;

import java.util.List;

public interface SupplyProvider {
    String code();
    SupplyResult purchase(String externalProductId, int quantity, String idempotencyKey);

    record SupplyResult(boolean success, String supplierOrderId, List<String> items, String error) {}
}
