# Forest 安全基线

- 生产环境启用 `SPRING_PROFILES_ACTIVE=prod`。
- `PASSWORD_PLAIN` 必须为 `false`；`JWT_SECRET` 至少 48 个随机字符。
- 管理员仅通过 `ADMIN_*` 环境变量首次创建，创建成功后删除 `ADMIN_PASSWORD`。
- 游客订单凭 `X-Session-Token` 访问；订单 UUID 本身不是凭据。
- 卡密查询、发货、导出、重新支付和 TXID 补单均进行订单归属校验。
- 两条 USDT 链必须使用各自主网官方合约与匹配的钱包地址。
- 供应商密钥只能进入部署平台 Secrets，禁止进入浏览器、数据库日志和源码。
- 上线前配置 Turnstile、精确 CORS HTTPS 域名，并保持应用日志为 INFO。

若会话凭据、JWT 密钥、供应商密钥或管理员密码泄露，应立即轮换，并撤销相关会话。
