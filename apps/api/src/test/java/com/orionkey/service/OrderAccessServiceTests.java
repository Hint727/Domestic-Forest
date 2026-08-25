package com.orionkey.service;

import com.orionkey.entity.Order;
import com.orionkey.exception.BusinessException;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class OrderAccessServiceTests {
    private final OrderAccessService service = new OrderAccessService();

    @Test
    void loggedInOwnerCanAccessOwnOrder() {
        UUID owner = UUID.randomUUID();
        Order order = new Order();
        order.setUserId(owner);
        assertDoesNotThrow(() -> service.requireOwner(order, owner, null));
    }

    @Test
    void guestMustPresentMatchingSessionToken() {
        Order order = new Order();
        order.setSessionToken(UUID.randomUUID().toString());
        assertThrows(BusinessException.class, () -> service.requireOwner(order, null, "wrong-token"));
        assertDoesNotThrow(() -> service.requireOwner(order, null, order.getSessionToken()));
    }

    @Test
    void anotherUserCannotAccessOrder() {
        Order order = new Order();
        order.setUserId(UUID.randomUUID());
        assertThrows(BusinessException.class,
                () -> service.requireOwner(order, UUID.randomUUID(), null));
    }
}
