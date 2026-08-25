package com.orionkey.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.util.UUID;

@Getter
@Setter
@Entity
@Table(name = "external_fulfillments", uniqueConstraints = {
        @UniqueConstraint(name = "uk_external_fulfillment_order_item", columnNames = "order_item_id"),
        @UniqueConstraint(name = "uk_external_fulfillment_idempotency", columnNames = "idempotency_key")
})
public class ExternalFulfillment extends BaseEntity {
    @Column(nullable = false) private UUID orderId;
    @Column(name = "order_item_id", nullable = false) private UUID orderItemId;
    @Column(nullable = false) private String supplierCode;
    @Column(nullable = false) private String externalProductId;
    @Column(name = "idempotency_key", nullable = false) private String idempotencyKey;
    @Column(nullable = false) private String status = "PENDING";
    private int attempts = 0;
    private String supplierOrderId;
    @Column(columnDefinition = "TEXT") private String lastError;
}
