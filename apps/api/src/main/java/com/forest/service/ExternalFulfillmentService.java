package com.forest.service;

import com.forest.entity.OrderItem;
import com.forest.entity.Product;

public interface ExternalFulfillmentService {
    boolean fulfill(OrderItem item, Product product);
}
