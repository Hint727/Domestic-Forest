# Forest Cloudflare 零服务器部署

目标架构：`forest-web`（Next.js/OpenNext Worker）+ `forest-api`（Worker）+
D1（业务数据）。不再依赖 Java 容器、Koyeb、Render、Supabase 或 R2 付费订阅。

Cloudflare D1 数据库 `forest-db` 已创建并绑定，数据库 ID 为
`70845ce6-9b7f-4e96-bd2f-e82e1fb544b6`。首次部署还需要一个限定到当前账户的
Workers/D1 API Token。商品图片使用外部 HTTPS 地址；不要开通 R2 按量计费订阅。

GitHub Actions Secrets：

```text
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID
FOREST_JWT_SECRET
FOREST_INVENTORY_SECRET
FOREST_ADMIN_USERNAME
FOREST_ADMIN_EMAIL
FOREST_ADMIN_PASSWORD
```

GitHub Actions Variables：

```text
CLOUDFLARE_D1_DATABASE_ID
FOREST_API_URL
FOREST_WEB_URL
```

部署顺序：

1. 运行 `Deploy Forest API to Cloudflare`。
2. 把 API 的 `workers.dev` 地址写入 `FOREST_API_URL`。
3. 运行 `Deploy Forest Web to Cloudflare`。
4. 把前端地址写入 `FOREST_WEB_URL`，再次运行 API 工作流以收紧 CORS。
5. 管理员首次登录成功后删除 `FOREST_ADMIN_PASSWORD`，再次部署 API。

详细逐屏教程将在实际部署时按 Cloudflare 当前界面执行。本地密钥只能放入
`apps/worker/.dev.vars`，不得提交 Git。
