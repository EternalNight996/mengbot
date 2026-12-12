# 云端上线 Runbook（Cloudflare + 服务器 + 发布）

目标：把「我的云 / 团队云 / 托管端点 / 更新与分发」一条线部署到生产。
所有命令在**仓库根目录**执行；本地测试环境（`local-cloud/`）与本文无关。

## 0. 前置条件

| 项 | 说明 |
|---|---|
| Cloudflare 账号 | 已接入 zone `mengbot.com.cn`（NS 指向 CF） |
| API Token | 权限：`Workers Scripts:Edit`、`D1:Edit`、`Account Settings:Read`、`Zone:Edit`；导出为 `CLOUDFLARE_API_TOKEN` |
| 账号 ID | `CLOUDFLARE_ACCOUNT_ID` |
| Composio | `COMPOSIO_API_KEY`（只影响"已连接应用"，没有可跳过第 3 步） |
| 邮件 | Email Routing 配好 `noreply@mengbot.com.cn`（控制面用） |

> 程序化方式：把 token 放进环境变量即可；交互方式：`npx wrangler login`。

## 1. 域名与 DNS

在 Cloudflare 后台确认：

- `accounts.mengbot.com.cn` → 控制面 Worker（custom domain，wrangler 自动建）
- `composio.mengbot.com.cn` → Broker Worker（custom domain）
- `cloud.mengbot.com.cn` → 真实服务器 / Fly（第 4 步）
- `docs.mengbot.com.cn` → 文档站托管（第 7 步）

## 2. 控制面（accounts.mengbot.com.cn）

```powershell
# 需要 CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID
pwsh deploy/cloud/deploy-control-plane.ps1
```

脚本做的事（可手工照做）：

1. `wrangler d1 create mengbot-control-plane`（已存在会失败，忽略）
2. 把返回的 `database_id` 填进 `cloudflare/control-plane/wrangler.jsonc`
3. `wrangler d1 migrations apply mengbot-control-plane --remote --config cloudflare/control-plane/wrangler.jsonc`
4. `wrangler secret put BETTER_AUTH_SECRET`（≥32 字节随机）
5. `wrangler secret put CLOUDFLARE_API_TOKEN`（给 Worker 建隧道/DNS 用，可先用同一把）
6. `wrangler deploy --config cloudflare/control-plane/wrangler.jsonc`
7. 验证：`https://accounts.mengbot.com.cn/health`

## 3. Composio Broker（composio.mengbot.com.cn）

```powershell
pwsh deploy/cloud/deploy-composio.ps1
```

1. `wrangler d1 create mengbot-composio` → 填 `REPLACE_WITH_COMPOSIO_D1_ID`
2. 建 3 个限流命名空间（或沿用 `wrangler.jsonc` 里注释说明的数字），替换 `namespace_id`
3. `wrangler d1 migrations apply mengbot-composio --remote --config cloudflare/composio-broker/wrangler.jsonc`
4. `wrangler secret put COMPOSIO_API_KEY`
5. `wrangler deploy --config cloudflare/composio-broker/wrangler.jsonc`
6. 验证：`https://composio.mengbot.com.cn/health`

## 4. 真实 Home 服务器（cloud.mengbot.com.cn）

任选其一：

**A. 自有 VPS（Docker）**

```bash
git clone <repo> && cd mengbot/deploy
cp .env.example .env      # 设 DOMAIN=cloud.mengbot.com.cn
docker compose up -d      # Caddy 自动申请正式证书
```

**B. Fly Machines**

```bash
cd deploy/fly
fly launch --copy-config
fly secrets set ...       # 见 fly.toml 注释
```

验证：`https://cloud.mengbot.com.cn/api/health` → `{"app":"mengbot"}`

## 5. 托管端点（c-xxxx.mengbot.com.cn）

控制面需要一把能建 **Tunnel + DNS** 的 token（第 2 步的 `CLOUDFLARE_API_TOKEN`）。
上线后验证：控制面 `GET /v1/endpoints`（带安装凭证）返回 `{ endpoint, connectorToken }`，
域名形如 `c-<32hex>.mengbot.com.cn`。

## 6. 更新通道与 GitHub

1. 建仓库 `EternalNight996/mengbot`（+ `mengbot-releases`）
2. 首次 Release 上传安装包
3. 打开 `electron-builder.yml` 的 `publish`（当前为 `null`）并填 owner/repo
4. `server/update-check.ts` 的 `LATEST_RELEASE_URL` 已指向 `EternalNight996/mengbot`

## 7. npm 包 / 连接器镜像 / 文档站

```bash
pnpm package:prepare                    # 生成 dist-server / dist
node scripts/build-npm-package.mjs      # 产出 npm 包目录
npm publish <dir> --access public       # 名字 mengbot（npm 上未被占用）

pnpm build:server                       # 连接器镜像走 CI：connector-release.yml
pnpm --filter @mengbot/docs build       # 文档站产物
```

## 8. 验收清单

| 项 | 命令 / 检查 |
|---|---|
| 控制面健康 | `curl https://accounts.mengbot.com.cn/health` |
| Broker 健康 | `curl https://composio.mengbot.com.cn/health` |
| Home 健康 | `curl https://cloud.mengbot.com.cn/api/health` |
| TLS | `openssl s_client -connect <host>:443 -servername <host>` |
| 配对 | Home 上 `mengbot pair`，手机/桌面端完成配对 |
| 更新 | GitHub Release 存在 → 桌面端"检查更新" |

## 回滚

- Worker：`wrangler rollback --config <config>`
- D1：保留最近一次 `wrangler d1 export`
- 服务器：`docker compose down` + 卷备份
