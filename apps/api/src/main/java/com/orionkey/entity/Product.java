package com.orionkey.entity;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Entity
@Table(name = "products")
public class Product extends BaseEntity {

    @Column(nullable = false)
    private String title;

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(columnDefinition = "TEXT")
    private String detailMd;

    private String coverUrl;

    @Column(nullable = false, precision = 10, scale = 2)
    private BigDecimal basePrice;

    @Column(length = 10)
    private String currency = "CNY";

    @Column(nullable = false)
    private UUID categoryId;

    @Column(length = 10)
    private String deliveryType = "AUTO";

    /** API 发货时使用的供应商标识；凭据只存在环境变量中。 */
    private String supplierCode;

    /** 供应商侧商品 ID，不包含任何密钥。 */
    private String externalProductId;

    private int lowStockThreshold = 10;

    private boolean wholesaleEnabled = false;

    @Column(name = "spec_enabled", columnDefinition = "boolean not null default false")
    private boolean specEnabled = false;

    @Column(name = "is_enabled")
    private boolean enabled = true;

    @Column(columnDefinition = "INTEGER DEFAULT 0")
    private int initialSales = 0;

    private int sortOrder = 0;

    private int isDeleted = 0;
}
