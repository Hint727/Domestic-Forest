# Forest 国内版独立部署

仅适用于 C:\Users\Administrator\Desktop\国内Forest 和 Hint727/Domestic-Forest。
历史 DEPLOY_FREE.md、deploy/cloudflare/README.md、schema.sql、migrations/ 为复制参考，不能用于国内线上部署。

## 目标与当前状态

- Web: domestic-forest-web，域名 https://aitown.shop。
- API: domestic-forest-api，通过 FOREST_API 服务绑定访问；BACKEND_URL 本地使用 http://localhost:8787。
- D1: domestic-forest-db，新建独立数据库；配置内账号和数据库占位符必须替换或由 Actions 注入。
- 本地已改造，尚未上传、创建云资源、迁移远程数据库或部署。
- 原 CI 的共享 GHCR 镜像和 demo self-hosted 部署已移除，避免操作海外服务器。

## 必须补齐

国内 Cloudflare Account ID、域名 Zone/NS 状态、新 D1 ID、仓库写入权限；国内独立 Turnstile、收款渠道和供应商凭据。
仅提供配置状态和公开 ID；密钥不要发送到聊天。
用户已授权仅导入商品和分类。待提供脱敏商品分类导出后单独审核导入；不读取或操作海外目录/云端，不导入库存卡密、用户、订单、支付或会话。当前新库验证仍保持空业务表。

## 数据库

仅运行 domestic-migrations/ 的 0000 至 0021，不先执行 schema.sql，也不混用 migrations/。
旧 schema 已带 password_iterations 和管理员安全字段，与 0005/0014 重复。
0000 国内基线删除重复字段，由原编号迁移逐步添加；0009 只保留结构，不导入分类。
D1 使用 migrations 表记录执行状态；每次部署只执行待执行迁移。严禁给现有海外库套用此基线。
本地验证：python deploy/cloudflare/verify-domestic-db.py。

## 金额与支付

商品 currency=CNY 时，base_price、规格价格和批发价格均按人民币独立设置。
当前 Worker 实际收款仅支持 TRC20/BEP20 USDT；人民币标价不代表已支持支付宝或微信。
CNY 订单以渠道汇率换算 USDT，并使用原有订单金额尾数；订单保存人民币金额和汇率快照。
USDT 商品仍按 USDT 定价；前台 reference-rate 是参考汇率，可能不同于支付渠道手动汇率，不能作为实际付款凭据。
供应商 cached_price/currency 是采购成本，不能直接作为国内售价；供应商币种、兑换汇率和采购保护预算必须核对。
保留采购签名、限额、幂等、支付证据与库存保护。新库不预设海外收款地址；配置国内渠道后才能下单。
选择支付宝/微信后需要新增服务端签名、回调验签、金额校验和幂等结算，不能仅修改渠道名称。

## 密钥与 Actions

在国内仓库单独设置 CLOUDFLARE_ACCOUNT_ID、CLOUDFLARE_API_DEPLOY_TOKEN、CLOUDFLARE_WEB_DEPLOY_TOKEN。
令牌仅授权国内账号，API 需要 Workers 和 D1 权限，Web 需要 Worker 和域名配置权限。
设置变量 CLOUDFLARE_D1_DATABASE_ID、FOREST_WEB_URL=https://aitown.shop；FOREST_API_URL 在需要时使用国内 API 地址。
分别用密码管理器生成全新 FOREST_JWT_SECRET、FOREST_INVENTORY_SECRET、FOREST_PURCHASE_AUTH_SECRET（至少48字符且互不相同）。
设置国内管理员和独立 FOREST_TURNSTILE_SITE_KEY / FOREST_TURNSTILE_SECRET；供应商及图床凭据按实际使用单独添加。
三项全新密钥已生成在本地 deploy/cloudflare/domestic.secrets.json（Git 已忽略），未上传；请从本地安全转存国内仓库 Secrets 并妥善备份，加密密钥不可随意轮换。
采购准备脚本保留原有正常采购策略，不增加操作密码。

## 上传命令（仅上传代码，不部署）

```powershell
Set-Location -LiteralPath 'C:\Users\Administrator\Desktop\国内Forest'
git remote -v
node deploy/cloudflare/check-domestic-target.mjs
python deploy/cloudflare/verify-domestic-db.py
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\cloudflare\publish.ps1 -Message 'Isolate domestic Forest deployment'
```

上传脚本使用显式路径白名单和敏感文件拦截。Forest-页面功能表.md、环境文件、数据库备份不可提交。
仓库保留复制来的历史提交；若历史曾含真实敏感信息，推送前还需专项审计，不能仅依赖当前 .gitignore。

## 云端与域名操作顺序

1. 确认独立 GitHub 仓库、国内账号、仅授权国内账号的 token。
2. 国内 Cloudflare 添加 aitown.shop，复制其分配的 NS；阿里云只替换此域名的 NS，等待 Zone Active。
3. 国内账号新建 domestic-forest-db，将新 ID 配到国内仓库变量，核实数据库为空。
4. 配置独立 Secrets 和 Variables，执行国内 API 工作流：目标校验 → 全部待执行迁移 → 密钥与采购保护准备 → API 发布。
5. 执行国内 Web 工作流：目标校验 → 构建 → Web 发布，绑定国内 API 服务。
6. Web Custom Domain 绑定 aitown.shop，Cloudflare 管理 DNS 与证书；避免手动创建冲突 CNAME。
7. 等待证书有效，验证 HTTPS、页面/API、登录注册、购物车、查单、移动端和 Turnstile。
8. 先用模拟订单验证支付回调/发货，不进行真实支付、充值或采购；商品分类已获授权，导入前审核脱敏数据和国内人民币售价。

每次部署前核对国内仓库、账号 ID、D1 ID、Worker 名称、绑定和域名。占位符校验不等于账号所有权已验证。

## 大陆访问限制

普通全球 Cloudflare 网络从境外节点服务大陆访问者，不能承诺大陆可达性、延迟或稳定速度。
China Network 是 Enterprise 的额外订阅，需要 ICP 和内容审核；不能假定普通 Workers+D1 自动在大陆运行。
还需实际测试三网、手机网络、Turnstile、图床、供应商依赖及汇率服务。官方资料：
https://developers.cloudflare.com/china-network/get-started/
https://developers.cloudflare.com/support/troubleshooting/general-troubleshooting/geographic-traffic-routing/
https://developers.cloudflare.com/workers/configuration/routing/custom-domains/

## 2026-12-13 本地验证结果

22 个迁移及记录重放、空业务表、SQLite 完整性和外键检查通过。60 项安全回归、49 项采购回归通过（全部网络模拟）。Worker TypeScript 与 Next.js 生产构建通过。尚未验证 OpenNext 云端构建、远程 D1、真实浏览器手机流程及线上支付。远程目标检查按预期因缺少国内 Account ID 阻止继续。用户确认国内仓库可写、域名未加入 Cloudflare、D1 未创建，拟使用 USDT 和支付宝；支付宝尚需选定服务商并实施适配。

## 2026-12-13 接口字段全盘检查

当前迁移为 0000–0022，共 23 个。0022 修复国内基线遗漏的 operation_logs.ip_address，不重建表，不删除现有日志。
全部 30 张业务表与历史源 schema + 迁移进行独立结构比对，字段名、类型、非空和主键一致。
新增 audit-domestic-schema.py 使用 TypeScript AST 提取 Worker SQL，并在完成国内迁移的 SQLite 中执行 EXPLAIN；动态模板仅对已审阅的插值进行展开，遇到未知插值直接失败。
真实接口烟测覆盖主题保存、分类/商品新增修改、商品筛选、后台列表、日志、风险配置、维护开关、会话、购物车、积分。禁止外部网络。
原有 60 项安全回归和 49 项采购回归已改用国内完整迁移链；模拟支付渠道仅在测试中显式插入，不在生产初始化中预设钱包。
未发现 0022 之外的其他缺表或缺列。以上是本地迁移后验证，并非线上数据库结构查询；线上是否已应用 0022 需以 API 工作流的迁移结果为准。第三方支付、采购、图床接口及移动端线上交互仍需独立验证。

## 分类恢复修正

用户已授权保留商品与分类，国内初始迁移未补回分类是实施遗漏。0023_restore_catalog_categories.sql 从当前仓库历史种子最终状态恢复 67 条分类（44 条可见），保留 0015 已隐藏叶子状态；INSERT OR IGNORE 仅补缺失 ID，不覆盖人工编辑，不导入商品或敏感业务数据。当前为 24 个迁移。已验证重复执行不增加记录、不覆盖分类名称；60 项安全、49 项模拟采购和 29 次接口烟测均通过。商品记录尚未导入，线上自定义分类也不在仓库种子中，需独立脱敏导出后再核对。
