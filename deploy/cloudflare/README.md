> 国内版警告：此文为复制的历史说明，包含海外资源，禁止直接执行。国内部署以根目录 DEPLOY_CLOUDFLARE.md 为准。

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

## ImgURL 图片上传（当前方案）

Forest 管理员上传图片时，文件先由 API Worker 校验，再由 Worker 转发至 ImgURL。
API Token 只保存在 GitHub Secrets 与 Worker Secrets 中，不会发送到浏览器。当前默认使用
ImgURL v3 Bearer Token（`sk-` 开头）；旧版 v2 仍可通过 UID + Token 自动兼容。

在 GitHub 仓库 `Settings → Secrets and variables → Actions → Secrets` 中设置：

- `FOREST_IMGURL_TOKEN`

v3 不需要 UID。只有继续使用旧版 v2 Token 时，才额外设置可选的
`FOREST_IMGURL_UID`。

重新运行 `Deploy Forest API to Cloudflare` 后生效。上传只允许后台管理员使用，
支持 JPG、PNG、GIF、WebP，单图最大 5MB；Worker 会同时核对 MIME 类型和文件头，
并用 UUID 替换原始文件名。ImgURL 返回的 HTTPS 地址继续保存到现有 `cover_url`，
因此不需要数据库迁移，也不影响 HStora 同步的外部图片。

ImgURL 属于第三方公共图床，应在本地保留原图，并定期从商品数据导出图片 URL 清单。
免费额度或服务策略变化时，可以继续使用下面保留的七牛 Provider，或迁移到 R2。

## 七牛云图片直传（保留备用）

Forest 的商品封面和站点图片支持“Worker 签发短期凭证，浏览器直传七牛 Kodo”。
AccessKey/SecretKey 只保存在 GitHub Secrets 和 Worker Secrets 中，不会发送到浏览器。

在 GitHub 仓库 `Settings → Secrets and variables → Actions` 中设置：

Secrets：

- `FOREST_QINIU_ACCESS_KEY`
- `FOREST_QINIU_SECRET_KEY`

Variables：

- `FOREST_QINIU_BUCKET`：七牛空间名称
- `FOREST_QINIU_PUBLIC_BASE_URL`：图片 HTTPS 域名，例如 `https://img.example.com`
- `FOREST_QINIU_UPLOAD_URL`：空间对应上传域名；必须以七牛空间区域的官方地址为准

七牛空间还需要配置：

- 公开读取、自定义图片域名、HTTPS。
- CORS 只允许 Forest 正式站点域名，方法允许 `POST`。
- 正式图片目录 `products/` 不设置自动删除规则。
- 如启用 Referer 防盗链，应允许空 Referer，避免直接打开图片、微信或部分代理环境出现 403。

上传凭证有效期为 10 分钟，只允许一个由服务端生成的对象 Key；支持
JPG、PNG、GIF、WebP，单图最大 10MB。未配置以上参数时，管理员仍可填写外部
HTTPS 图片地址，但本地上传按钮会明确提示图片存储尚未配置。
