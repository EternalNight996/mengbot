# MengBot 云端架构（当前部署）

> 结论：当前不是一个微服务集群，而是 **一个边缘 + 两个后端 + 两套身份/数据面**。
> 香港负责运行壳、文档、市场静态站与发布物；百度云负责统一 API（pay）、PostgreSQL、账号页/支付页/设备授权/市场 API。Cloud 实例生命周期由独立的 Cloud Admin 管理，不在本仓库。

![当前部署架构](cloud-arch.png)

## 1. 接入层

| Host | 路由 | 后端 |
|---|---|---|
| `cloud.mengbot.com.cn` | `/`（302 → `/account`）、`/account*`、`/cloud`（302 → `/account`）、`/cloud/desktop*`、`/api/auth/*`、`/subscribe*`、`/api/order*`、`/icon.png`、`/device*` | 百度云统一 API（18088） |
| `cloud.mengbot.com.cn` | 其余路径 | 香港 `cloud:80` 网页壳（app.mengbot.com.cn 才是它的一等入口） |
| `pay.mengbot.com.cn` | 全部 | 百度云统一 API |
| `admin.mengbot.com.cn` | 全部 | 百度云统一 API（`/admin`） |
| `api.mengbot.com.cn` | 仅 `/api/v1/*`、`/health`、`/api/cloud/desktop/*` | 百度云统一 API，其余路径边缘直接 404 |
| `market.mengbot.com.cn` | 页面 + `/files/*` | 香港静态市场目录（`/opt/mengbot/market`） |
| `analytics.mengbot.com.cn` | 全部 | 百度云 Umami（8060） |
| `accounts.mengbot.com.cn` | `/api/auth/*`、`/v1/*` | Cloudflare Worker 控制面（better-auth + D1，旁路） |

香港边缘是 Caddy：终止 TLS，按 Host/路径分流。到百度云 18088 走自签 TLS + 私有 CA 校验，不裸奔公网。

## 2. 百度云统一 API（`server/pay`）

一个 Node 进程 + 一个 PostgreSQL，当前承担了六个域：

1. **账号认证**：邮箱验证码、密码、会话、改密、头像资料；
2. **订单/订阅**：下单、支付回调、退款、订阅推导；
3. **设备授权**：`/api/cloud/desktop/authorize|token|session|revoke`，桌面端拿 `omc_` 设备令牌；
4. **权益**：`/api/v1/accounts/:email/subscription|entitlement`，Cloud Admin / 客户端读取；
5. **市场 API**：`/api/v1/market/*`，数据从镜像/挂载读取；
6. **静态页面 + 管理后台**：`/account`、`/subscribe`、`/buy`、`/device`、`/admin`。

数据表：`users`、`user_sessions`、`email_codes`、`device_codes`、`device_tokens`、`orders`、订阅读模型、市场镜像、管理员/角色。

## 3. 香港主机

- `cloud` 容器：Cloud 运行壳/静态页，设备登录落点；账号、订单、设备 API 不在这个容器里。
- `docs`：文档站。
- `market` 静态目录：页面 HTML 用 `no-cache`，CSS/JS/图片带版本长缓存，`/files` 下是 catalog、技能包、团队文件和 `releases/` 安装包。
- 边缘 Caddy 同时负责三个域名和证书。

## 4. 身份旁路：Cloudflare 控制面

`cloudflare/control-plane` 是一个独立 Worker + D1：

- better-auth 邮箱 OTP、会话；
- 桌面安装（installation）与可撤销凭据；
- 每个安装一条 Cloudflare Tunnel，用于远程访问；
- 不存本机 bot/对话/工具输出。

它和 pay 的账号库**没有主键关联**，同一个邮箱可能是两个账号；这是当前最大的结构性问题。

## 5. 关键调用链

### 网页登录 / 账号页

`浏览器 → HK 边缘 → 百度 pay /account → /api/auth/email/* → PostgreSQL`

登录成功后写 HttpOnly 会话 cookie；`/account` 与 `/cloud/desktop` 共用这一份登录。

### 桌面端设备授权

`桌面端 → /api/cloud/desktop/authorize → 浏览器 /cloud/desktop 输入 user code → approve → 桌面端 poll token → omc_ 设备令牌`

### 订阅与权益

`/subscribe 下单 → 支付回调 → orders → pay 推导 SubscriptionView/DesktopEntitlement`

Cloud Admin 和桌面端都从 pay 读 entitlement；当前 control plane 自己还有一套套餐模型，属于重复读模型。

### 市场

`market 静态页 → /api/v1/market/*（百度 pay）`；安装包与客户端文件由香港 `/files/*` 提供。

### Cloud 实例

Cloud Admin（独立服务，不在本仓库）分配/启动每用户 Cloud 电脑；实例内跑 MengBot runtime、浏览器和文件。桌面端用设备令牌向 `/api/cloud/desktop/*` 取 session/entitlement，Cloud Admin 再回 pay 读订阅。

## 6. 当前结构性问题

| 问题 | 表现 |
|---|---|
| 身份重复 | pay 一套邮箱账号；control plane 一套 better-auth 账号；同邮箱可能两个账号 |
| 权益重复 | pay 从订单推导；control plane/Cloud 另有套餐模型 |
| 设备令牌三套 | pay 的 `device_tokens`、installation 凭据、Cloud 配对码，各自过期/撤销 |
| pay 是多域单体 | 认证 + 订单 + 设备 + 市场 + 管理 + 静态页同进程 |
| ~~部署漂移~~ | 已修（2026-11-16）：根路径 302 → `/cloud`，`/icon.png`、`/device*` 也改走 pay；边缘 Caddyfile 改成「就地写文件」再 reload，避免 bind mount 换 inode 后容器仍读旧配置 |

## 7. 目标架构（建议，未上线）

不是先拆微服务，而是：

1. **一个 `cloud-api`**：identity / billing / entitlement / market / admin / cloud 六个内部模块；
2. **一个 PostgreSQL** 作为唯一权威库，D1 迁移退役；
3. **身份唯一**：control plane 或 pay 二选一，另一边只读/代理；
4. **权益唯一**：pay 只保留订单与 entitlement 计算，Cloud 只读；
5. **设备唯一**：installation 凭据统一签发，pay/Cloud 只验证；
6. **market/admin 可独立部署，但不独立持库**；
7. Cloud runtime 只调 API，不再持账号库。

迁移顺序：冻结契约 → 身份收敛 → 权益收敛 → pay 瘦身 → market/admin 拆出 → D1→PG → 仓库拆分。文档估算 12–16 个工作日。

## 8. 发布

### 2026-11-16 云端界面（cloud.mengbot.com.cn）上线记录

| 面 | 改动 | 回滚 |
| --- | --- | --- |
| pay | 新增 `server/pay/cloud.html`（云端控制台）与 `GET /cloud` 路由（未登录 302 → `/account?next=/cloud`） | 镜像 `mengbot-pay:pre-cloud2-20261116-095249` → `docker tag … mengbot-pay:latest && bash /opt/mengbot/redeploy-pay.sh` |
| 香港边缘 | 根路径 `/` → 302 `/cloud`；`/cloud*`、`/icon.png`、`/device*` 反代到 pay | `/opt/mengbot/deploy/edge/Caddyfile.bak-cloud-20261116-014727`（就地 `cat` 回写后 `caddy reload`） |

实测（2026-11-16 09:55，第一版）：`/ ` 302 → `/cloud`；`/cloud` 302 → `/account?next=%2Fcloud`；`/account` 200；
`/icon.png` 200 image/png（此前返回 951 字节 HTML）；`/cloud/desktop` 302 登录门；app / prompt / admin 三个域不受影响。

### 2026-11-16 第二轮：`/cloud` 与 `/account` 合并

第一版把 `/cloud` 做成了独立控制台，但两块页面的面板几乎一样（方案 / 订单 / 设备 / 会话 / 登录记录），
维护上等于同一批渲染写两遍，而且 `/account` 顶栏的「进入云端」会跳回自己。合并方向：**账户页做唯一中枢**。

| 面 | 改动 | 回滚 |
| --- | --- | --- |
| account | 并入「云端电脑」（原设备面板 + 连接入口 + 空态指引）、「消息」（收件箱 + 未读角标 + 全部已读）；顶栏改成「连接应用 / 下载桌面端」；`?panel=inbox` 深链；`caps.apps/tasks` 缺字段显示 `—` 而不是 undefined | 镜像 `mengbot-pay:pre-merge2-…` |
| pay | `/cloud` → 302 `/account`；删除 `server/pay/cloud.html`（旧页面下线） | 同上一行 |
| 香港边缘 | 根路径改为 302 `/account`（少一跳） | Caddyfile.bak-merge-* |

实测：`/` 302 → `/account`；`/cloud` 302 → `/account`；`/cloud/desktop` 302 登录门；`/account` 200 含 `inboxBadge`；
页面里不再有指向 cloud 根的自循环链接，方案卡不再出现 `undefined`。

踩坑（写下来给下次）：边缘 `Caddyfile` 是 **bind mount 的单文件**，用 `install`/`cp` 覆盖会换 inode，
容器仍读旧内容（reload 显示成功但行为不变）；要么就地 `cat > Caddyfile`，要么重建 edge 容器。
另外 `redir /cloud 302` 会被解析成「路径 matcher /cloud → 302」，必须写 `redir * /cloud 302`。

- 香港：Caddy 边缘 + `cloud`/`docs` 容器 + 市场静态目录；
- 百度云：`mengbot-pay` 镜像 + PostgreSQL；发布用 `deploy/pay/deploy.sh`，失败自动回滚 `:previous`；
- 账号页本轮已发布到百度云统一 API（`/account` 已切换新版）。
