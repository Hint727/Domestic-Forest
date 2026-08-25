package com.forest.service;

import com.forest.constant.ErrorCode;
import com.forest.entity.Order;
import com.forest.exception.BusinessException;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;

@Service
public class OrderAccessService {
    public void requireOwner(Order order, UUID userId, String sessionToken) {
        boolean userOwnsOrder = userId != null && userId.equals(order.getUserId());
        boolean guestOwnsOrder = order.getUserId() == null
                && order.getSessionToken() != null
                && sessionToken != null
                && MessageDigest.isEqual(order.getSessionToken().getBytes(StandardCharsets.UTF_8),
                        sessionToken.getBytes(StandardCharsets.UTF_8));
        if (!userOwnsOrder && !guestOwnsOrder) {
            throw new BusinessException(ErrorCode.ORDER_NOT_FOUND, "订单不存在");
        }
    }
}
