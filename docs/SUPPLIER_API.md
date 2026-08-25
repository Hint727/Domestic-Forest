# 通用供应商 API 协议

Forest 的内置供应商代码为 `generic`。服务端调用：

```http
POST {SUPPLIER_GENERIC_BASE_URL}/orders
Content-Type: application/json
X-Api-Key: ...
X-Timestamp: Unix秒
X-Nonce: UUID
X-Signature: HMAC-SHA256
Idempotency-Key: forest:{orderId}:{orderItemId}
```

签名原文：

```text
timestamp + "\n" + nonce + "\n" + sha256(原始JSON请求体)
```

请求：

```json
{"product_id":"supplier-product-1","quantity":2,"idempotency_key":"forest:..."}
```

成功响应：

```json
{"success":true,"order_id":"supplier-order-1","items":["账号----密码","账号----密码"]}
```

失败响应：

```json
{"success":false,"message":"库存不足"}
```

供应商必须保证相同 `Idempotency-Key` 不会重复扣款，并在重复请求时返回相同的
`order_id` 和完整 `items`。Forest 会验证 `items` 数量必须与购买数量完全相同；失败
订单每分钟自动补偿，最多尝试五次，之后需要管理员检查供应商状态。

接入不同签名或字段的平台时，新建一个 `SupplyProvider` 实现并使用独立的 provider
code，不要在通用实现中硬编码第三方密钥。
