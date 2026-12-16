> 说明：本文中 `<hk-edge-ip>` 为地址占位符，实际地址见私有运维手册。

# pay 服务在香港主机上的原生部署（2026-11-21 实测）

> 生产 `pay.mengbot.com.cn` / `cloud.mengbot.com.cn/account` 实际跑在**香港主机 `<hk-edge-ip>`** 上，
> 不是 Docker 容器。`deploy/release-pay.sh` 与 `deploy/pay/compose.yaml` 描述的是百度云/自托管那条线，
> 在 HK 上不要用它们。

## 拓扑

| 项 | 值 |
|---|---|
| 进程 | `node --env-file=.env --experimental-strip-types server/pay/server.ts` |
| 目录 | `/opt/mengbot/pay-ts`（`server/pay`、`server/runtime`、`packages/contracts`、`shared`） |
| 端口 | `PAY_PORT=8788`（只允许一个实例） |
| 日志 | `/tmp/pay-prod.log`（stdout/stderr 都重定向到这里） |
| 数据库 | `mengbot-pg` 容器，库/用户均为 `mengbot` |
| 入口 | HK Caddy `mengbot-edge-edge-1` 把 `cloud.mengbot.com.cn` 的 `/account*`、`/api/auth/*`、`/register*`、`/cloud/desktop*` 等反代到 `172.17.0.1:8788`；`pay.mengbot.*` / `accounts.mengbot.*` / `admin.mengbot.*` 也指向它 |

`ensureReady()` 在第一次非 admin 请求时建表/补列；无需手工迁移，也没有历史回填脚本。

## 发布流程（在本机验证过）

### 1. 备份当前目录

```bash
ssh root@<hk-edge-ip> 'rm -rf /opt/mengbot/pay-ts.prev && cp -a /opt/mengbot/pay-ts /opt/mengbot/pay-ts.prev'
```

### 2. 同步源码

在仓库根目录执行（`node_modules` 是主机上的软链，不要覆盖 `.env`）：

```bash
RSYNC="rsync -a --delete"
$RSYNC server/pay/            root@<hk-edge-ip>:/opt/mengbot/pay-ts/server/pay/
$RSYNC server/runtime/        root@<hk-edge-ip>:/opt/mengbot/pay-ts/server/runtime/
$RSYNC packages/contracts/    root@<hk-edge-ip>:/opt/mengbot/pay-ts/packages/contracts/
$RSYNC shared/                root@<hk-edge-ip>:/opt/mengbot/pay-ts/shared/
```

没有 rsync 时用 `scp -r`，但要注意不要覆盖 `/opt/mengbot/pay-ts/.env` 和根目录的 `node_modules` 软链。

### 3. 重启（先确认只有一个实例）

```bash
ssh root@<hk-edge-ip> 'ss -lntp | grep -E ":8788|:8789"'
ssh root@<hk-edge-ip> '
  cd /opt/mengbot/pay-ts
  pkill -TERM -f "node --env-file=.env --experimental-strip-types server/pay/server.ts" || true
  sleep 1
  PAY_PORT=8788 setsid -f node --env-file=.env --experimental-strip-types server/pay/server.ts \
    >> /tmp/pay-prod.log 2>&1 < /dev/null
'
```

关键点：

- `PAY_PORT=8788` 必须显式带上；`--env-file` 不覆盖已存在的环境变量。
- `.env` 里只保留**一行** `PAY_PORT=8788`。Node 对重复键取最后一个；历史上多出的 `PAY_PORT=8789`
  曾让一次重启落到 8789，Caddy 仍指 8788，表现为整站 502。
- 用 `setsid -f` 脱离 SSH 会话；否则会话结束进程可能被带走。

### 4. 验收

```bash
ssh root@<hk-edge-ip> '
  curl -s -o /dev/null -w "site=%{http_code}\n"     http://127.0.0.1:8788/api/public/site
  curl -s -o /dev/null -w "account=%{http_code}\n"  http://127.0.0.1:8788/account
  curl -s -o /dev/null -w "password=%{http_code}\n" http://127.0.0.1:8788/api/auth/password
  ss -lntp | grep ":8788"
'
```

期望：`site=200`、`account=200`、`password=401`（未登录时新路由返回 401；旧版会 404）。

公网再验一次：

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://cloud.mengbot.com.cn/account
curl -s -o /dev/null -w "%{http_code}\n" https://cloud.mengbot.com.cn/api/auth/password
```

### 5. 回滚

```bash
ssh root@<hk-edge-ip> '
  rm -rf /opt/mengbot/pay-ts.bad && mv /opt/mengbot/pay-ts /opt/mengbot/pay-ts.bad
  mv /opt/mengbot/pay-ts.prev /opt/mengbot/pay-ts
  cd /opt/mengbot/pay-ts
  pkill -TERM -f "node --env-file=.env --experimental-strip-types server/pay/server.ts" || true
  sleep 1
  PAY_PORT=8788 setsid -f node --env-file=.env --experimental-strip-types server/pay/server.ts \
    >> /tmp/pay-prod.log 2>&1 < /dev/null
'
```

## 官网 www 的登录态（2026-11-21 修复）

**现象**：在 `cloud.mengbot.com.cn` 登录后回到 `https://www.mengbot.com.cn/`，右上角还是「登录」，没有「头像 + 用户名 → 下拉（用户信息 / 退出登录）」。

**根因在网络层，不在会话**：边缘的 `(site_local)` 片段只处理 `/download*` 与静态白名单，
`/api/*` 落到最后的 `handle { respond 404 }`：

| 路径 | 修复前 | 修复后 |
|---|---|---|
| `/api/auth/me` | 404（不是 401），前端把任何失败都当未登录 | 401 / 200，按真实会话返回 |
| `/api/v1/market/plans` | 404，价格永远「以购买页为准」 | 200，实时价格 |
| `/api/public/site` | 404，客服联系方式用兜底值 | 200，后台配置的联系方式 |

Cookie 本来就是对的：pay 的 `.env` 里有 `MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn`，登录后 `mengbot_session`
写在父域上，`www` 同源请求自带。

**改动**（宿主 `/opt/mengbot/deploy/edge/Caddyfile`，容器内 `/etc/caddy/Caddyfile`，`(site_local)` 片段内）：

```caddyfile
	handle /api/auth/* {
		reverse_proxy 172.17.0.1:8788 {
			header_up Host {http.request.host}
			header_up X-Forwarded-Proto https
		}
	}
	handle /api/v1/*   { reverse_proxy 172.17.0.1:8788 { header_up Host {http.request.host}
	                                                    header_up X-Forwarded-Proto https } }
	handle /api/public/* { reverse_proxy 172.17.0.1:8788 { header_up Host {http.request.host}
	                                                    header_up X-Forwarded-Proto https } }
```

**发布与验收**：

```bash
ssh root@<hk-edge-ip> '
  cp -a /opt/mengbot/deploy/edge/Caddyfile /opt/mengbot/deploy/edge/Caddyfile.bak-$(date +%Y%m%d-%H%M)
  # 编辑 (site_local) 片段后：
  docker exec -w /etc/caddy mengbot-edge-edge-1 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  docker exec -w /etc/caddy mengbot-edge-edge-1 caddy reload  --config /etc/caddy/Caddyfile --adapter caddyfile
  curl -s -o /dev/null -w "me=%{http_code}\n"   https://www.mengbot.com.cn/api/auth/me        # 期望 401，不是 404
  curl -s -o /dev/null -w "site=%{http_code}\n" https://www.mengbot.com.cn/api/public/site    # 期望 200
  curl -s -o /dev/null -w "plans=%{http_code}\n" https://www.mengbot.com.cn/api/v1/market/plans  # 期望 200
'
```

前端（`apps/www/app.js` / `styles.css`）同期改成「头像 + 用户名 + 下拉」，静态文件直接覆盖
`/opt/mengbot/market/www/{app.js,styles.css}`（旧文件已备份为 `*.bak-20261121-2100`）。
`www` 的响应头是 `Cache-Control: no-store`，所以这两个文件不需要改 HTML 里的版本号。

**回归点**：登录后首页右上角出现头像与昵称；点开有「用户信息 / 退出登录」；退出后回到「登录 / 免费下载」，
`/api/auth/me` 回到 401；价格卡片显示真实金额；客服浮窗显示后台配置的联系方式。

### /mobile.html 已并入下载页（2026-11-21）

首页 iOS / Android 两张卡片原来链 `./mobile.html`，而 `(site_local)` 的 `@site` 白名单里没有 `mobile.html`，
点下去就是 404。现在两条都指向下载页：

- 首页卡片 → `https://app.mengbot.com.cn/download.html`（`apps/www/index.html`）
- 边缘兜底 → `handle /mobile.html` 与 `handle /mobile` 302 到同一地址（旧链接、书签、外部引用都不会死）

验收：

```bash
curl -sI https://www.mengbot.com.cn/mobile.html | grep -i '^location'   # 期望 download.html
curl -s -o /dev/null -L -w '%{http_code} %{url_effective}\n' https://www.mengbot.com.cn/mobile.html  # 期望 200 + download.html
```

## 两个容易踩的点

1. **页面 HTML 是启动时读入的**：`server.ts` 里 `readFileSync("account.html")` 在模块加载时执行。
   只同步 `account.html` 不重启，线上仍是旧页面；必须重启进程。
2. **不要留第二个实例**：两个实例会各跑一套定时任务（审计、续费提醒），同一份数据库会被重复处理。
   验收时用 `ss -lntp | grep -E ":8788|:8789"` 确认只剩 8788。
