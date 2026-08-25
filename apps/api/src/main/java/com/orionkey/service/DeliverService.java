package com.orionkey.service;

import java.util.List;
import java.util.Map;
import java.util.UUID;

public interface DeliverService {

    List<?> queryOrders(Map<String, Object> request, UUID userId, String sessionToken);

    List<?> deliverOrders(Map<String, Object> request, UUID userId, String sessionToken);

    String exportCardKeys(UUID orderId, UUID userId, String sessionToken);
}
