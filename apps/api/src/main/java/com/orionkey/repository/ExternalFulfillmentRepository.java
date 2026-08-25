package com.orionkey.repository;

import com.orionkey.entity.ExternalFulfillment;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface ExternalFulfillmentRepository extends JpaRepository<ExternalFulfillment, UUID> {
    Optional<ExternalFulfillment> findByOrderItemId(UUID orderItemId);
}
