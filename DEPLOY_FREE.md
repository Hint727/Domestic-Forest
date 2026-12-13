> 国内版警告：此文为复制的历史说明，包含海外资源，禁止直接执行。国内部署以根目录 DEPLOY_CLOUDFLARE.md 为准。

# Forest 免费上线操作手册

目标架构：Cloudflare Workers 托管前端，Koyeb Free Instance 托管 Spring API，
Supabase Free 托管 PostgreSQL。这样不需要购买 VPS。免费额度和规则可能调整，部署前
仍应查看三个平台的 Pricing 页面。

## 0. 准备

需要 GitHub、Cloudflare、Koyeb、Supabase 四个账号，以及一个包含本项目的 GitHub
私有仓库。不要把 `.env`、钱包私钥、助记词或真实 API 密钥提交到 Git。

生成密钥：

```bash
openssl rand -base64 48   # JWT_SECRET
openssl rand -base64 24   # ADMIN_PASSWORD
```

收款只需要公开钱包地址，项目永远不需要钱包私钥或助记词。

## 1. 创建 Supabase PostgreSQL

1. Supabase Dashboard → New project。
2. 保存数据库密码，Region 选择离 Koyeb Frankfurt 较近的欧洲区域。
3. Project Settings → Database → Connection string → Session pooler。
4. 复制 host、port、database、user；连接必须启用 SSL。
5. 暂时不执行 `data.sql`，Spring 首次启动会创建表，管理员由环境变量创建。

JDBC 格式：

```text
jdbc:postgresql://POOLER_HOST:5432/postgres?sslmode=require
```

## 2. 构建 API 镜像

1. 将代码推送到 GitHub。
2. GitHub → Actions → `Forest CI/CD`（旧仓库中可能仍显示 Forest 名称）。
3. Run workflow，`deploy` 保持关闭。
4. 完成后在 GitHub Packages 中把 API package 可见性设为 Public，或在 Koyeb 配置
   GHCR 认证。

镜像地址格式：

```text
ghcr.io/你的github用户名/forest-api:本次标签
```

## 3. 创建 Koyeb API

1. Koyeb → Create Web Service → Docker。
2. 填写上一步 API 镜像。
3. Instance 选择 `Free`，Region 选择 Frankfurt。
4. Port 填 `8080`，Health check path 填 `/api/health`。
5. 添加环境变量：

```text
PORT=8080
SPRING_PROFILES_ACTIVE=prod
DB_URL=jdbc:postgresql://POOLER_HOST:5432/postgres?sslmode=require
DB_USERNAME=数据库用户
DB_PASSWORD=数据库密码
JWT_SECRET=至少48字符随机值
PASSWORD_PLAIN=false
ADMIN_USERNAME=forest_admin
ADMIN_EMAIL=你的邮箱
ADMIN_PASSWORD=至少16位随机密码
CORS_ALLOWED_ORIGINS=https://forest-web.你的workers域名
MAIL_ENABLED=false
APP_LOG_LEVEL=INFO
JAVA_TOOL_OPTIONS=-Xms64m -Xmx320m -XX:MaxMetaspaceSize=128m
TRC20_WALLET_ADDRESS=TJNUPCkn4feLgEmGWZMqfXdkj6Krqmdwb5
BEP20_WALLET_ADDRESS=0x5ad73a46e1af2594b9af5bf6692d1327c0e3bafd
CNY_PER_USDT=7.20
```

如使用外部供货 API，再增加：

```text
SUPPLIER_GENERIC_BASE_URL=https://供应商接口域名
SUPPLIER_GENERIC_API_KEY=供应商Key
SUPPLIER_GENERIC_API_SECRET=供应商Secret
```

6. Deploy，访问 `https://你的koyeb域名/api/health`，应返回 `status: ok`。
7. 管理员创建成功后，从 Koyeb 删除 `ADMIN_PASSWORD`，其余两项可一并删除。

## 4. 部署 Cloudflare 前端

GitHub 仓库 Settings → Secrets and variables → Actions：

- Secret `CLOUDFLARE_API_TOKEN`：Cloudflare 创建的 Workers 编辑 Token。
- Secret `CLOUDFLARE_ACCOUNT_ID`：Cloudflare Account ID。
- Variable `FOREST_API_URL`：Koyeb 地址，不带末尾 `/`，例如
  `https://forest-api-xxx.koyeb.app`。

然后：

1. Actions → `Deploy Forest Web to Cloudflare` → Run workflow。
2. 第一次成功后记下 `*.workers.dev` 地址。
3. 回到 Koyeb，把 `CORS_ALLOWED_ORIGINS` 精确改成这个 HTTPS 地址并重新部署。
4. 再运行一次 Cloudflare workflow。

本地 Windows 的 OpenNext 可能因文件权限失败，仓库已经使用 Ubuntu GitHub Runner
构建，不需要在本机解决该问题。

## 5. 初始化后台

1. 打开 `https://前端地址/admin`，使用初始化管理员登录。
2. 创建分类和商品；账号商品可把每行写成 `账号----密码----备注` 后批量导入。
3. 支付渠道分别创建：

TRC-20：

```json
{"mode":"direct","wallet_address":"TJNUPCkn4feLgEmGWZMqfXdkj6Krqmdwb5","cny_per_usdt":"7.20"}
```

BEP-20：

```json
{"mode":"direct","wallet_address":"0x5ad73a46e1af2594b9af5bf6692d1327c0e3bafd","cny_per_usdt":"7.20"}
```

两个渠道的 provider type 均为 `usdt`，channel code 分别为 `usdt_trc20` 和
`usdt_bep20`。

## 6. 上线验收

每条链分别用最小可接受金额完成一次真实订单：

1. 下单后检查收款地址、链和精确金额。
2. 转账并等待确认，提交真实 TXID。
3. 确认订单变为 PAID/DELIVERED 且只发放一次。
4. 用另一浏览器直接访问订单 UUID，应得到“订单不存在”。
5. 重复提交同一 TXID，应被拒绝。
6. 检查 Koyeb 日志没有打印卡密、JWT、供应商 Secret 或数据库密码。

不要在主网测试前批量导入高价值账号。先使用测试账号完成全流程。

## 7. 当前免费方案限制

- Koyeb Free 只有 512MB RAM/0.1 vCPU，适合早期低流量；高并发时需要升级。
- Supabase 免费项目可能因长期无活动暂停。
- Koyeb 本地磁盘不应用于永久图片存储。上线初期请使用 HTTPS 图片 URL；后续接 R2。
- “零支付手续费”不等于没有链上 Gas：付款人转账、你归集资金都会产生网络费用。
