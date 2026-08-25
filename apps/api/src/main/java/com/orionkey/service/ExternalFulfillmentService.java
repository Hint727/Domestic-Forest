package com.orionkey.service;

import com.orionkey.entity.OrderItem;
import com.orionkey.entity.Product;

public interface ExternalFulfillmentService {
    boolean fulfill(OrderItem item, Product product);
}
