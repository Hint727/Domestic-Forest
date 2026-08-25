# Forest 零服务器部署目标

此目录保存 Cloudflare Workers + D1 迁移资产。`schema.sql` 使用整数分币、唯一
TXID、会话哈希和供应商幂等键，避免浮点金额、重复发货与明文会话凭据。

迁移顺序：

1. 创建 D1：`npx wrangler d1 create forest-production`
2. 将返回的 database id 写入部署配置。
3. 初始化：`npx wrangler d1 execute forest-production --remote --file deploy/cloudflare/schema.sql`
4. 使用 Cloudflare Secrets 保存 `SESSION_PEPPER`、`INVENTORY_ENCRYPTION_KEY`、
   `TRONGRID_API_KEY` 和供应商 API 密钥；禁止写入 D1 或 Git。
5. API Worker 完成全部回归前，现有 Spring API 仍是唯一生产后端，不能把两套
   后端同时指向同一订单流。

USDT 渠道后台配置：

```json
TRC-20：`{"mode":"direct","wallet_address":"TJNUPCkn4feLgEmGWZMqfXdkj6Krqmdwb5","cny_per_usdt":"7.20"}`

BEP-20：`{"mode":"direct","wallet_address":"0x5ad73a46e1af2594b9af5bf6692d1327c0e3bafd","cny_per_usdt":"7.20"}`
```

TRC-20 与 BEP-20 必须分别创建渠道并使用对应网络地址。用户提交 TXID 后，服务端
会再次核对链、官方 USDT 合约、收款地址、精确金额、时间、确认状态和 TXID 唯一性。
