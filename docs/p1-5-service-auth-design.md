# P1-5 服务间鉴权改造：从“本机即信任”到“主体 + 令牌”

> 2026-11-19 · 对应审计 P1-5（`SERVICE_ALLOW` 共享服务器跨 bot 越权）
> 本文只做“先了解 + 方案”，不改代码；待确认部署事实后实施。

## 一、当前是什么

主服务 `server/request-auth.ts` 对 loopback 请求有两档信任：

- **owner**：桌面应用；loopback 请求直接拿到 `admin + client`。
- **service**：共享服务器 / Cloud home；loopback 请求只拿到 `client`，且只能走 `SERVICE_ALLOW` 白名单。

`SERVICE_ALLOW` 里除了健康检查，还有这些**跨 bot**的写操作：

```
POST   /api/bots/:id/tasks
POST   /api/bots/:id/messages/guarded
GET    /api/bots/:id/requests/:id
POST   /api/bots/:id/requests/:id/interrupt
DELETE /api/bots/:id/queue/:id
POST   /api/threads/:id/respond      （只能拒绝卡片）
POST/GET/PUT/PATCH/DELETE /api/internal/*
```

它们原本是给 **cloud Slack worker** 用的：worker 和主服务共享网络命名空间，调用时没有会话，靠“我也是本机”被认出来。

**问题**：在共享服务器上，每个 bot 的 shell 也是本机进程。于是任意一个 bot 沦陷/被提示注入，就能：

- 向任意 bot 的线程发 `guarded` 消息（包括已有的 Full-access 线程）；
- 在操作者开着共享 Full access 时新开 Full-access 线程；
- 打断任意请求、拒绝任意卡片、删任意队列项；
- 这些操作不需要任何会话或令牌。

源码注释也自认这是 open risk，计划是 “relay token only the Slack worker holds”。

## 二、先说清“微信登录”这件事

memory-eternal 商户侧**有自己的管理系统和账户体系**，MengBot Cloud 只做“像微信登录一样”的身份入口。这意味着：

| 能力 | 归属 |
|---|---|
| 商户的用户、角色、权限、成员管理 | **memory-eternal 自己** |
| 登录身份（`sub` 稳定、`email`/`email_verified`） | MengBot OIDC（IdP） |
| 套餐/权益（plan、expiresAt、caps） | MengBot（订阅与 webhook） |
| MengBot 后台的 `merchant` 角色、`merchant_members` 商户 claims | **可选**；如果 memory 自管账户，不应把它当权限来源 |

对 P1-5 的启示：**服务间鉴权也不该靠“你在哪台机器/哪个网络命名空间”，而应靠“你是谁、持有什么凭据”**。这跟 OAuth 的 client credentials 是同一个思路：

- Slack worker = 一个 **service principal**，持有服务令牌；
- 每个 bot = 一个 **bot principal**，持有本轮/本 bot 的 capability；
- 人 = 会话（owner/admin/client）；
- 网络位置（loopback、同 namespace）不再单独构成授权。

## 三、三个可选方案

### A. Relay token（最小改动，先堵住跨 bot）

- 服务启动时生成/读取 `MB_RELAY_TOKEN`（32+ 字节，写入 0600 文件供同机 worker 读取，或直接注入 worker env）。
- worker 调 `SERVICE_ALLOW` 路由时带 `Authorization: Bearer <relay>` 或 `x-mengbot-relay`。
- `resolveRequestAuth` 在 service 信任下：**没有 relay token 就只允许 `/api/health`**；跨 bot 路由一律 403。
- bot shell 没有 relay token → 不能再跨 bot。
- 优点：改动集中、可快速上线；缺点：worker 是外部仓库（mengbot-cloud），要同步改；relay 是全工作区级，worker 仍能操作所有 bot（它本来就是这种角色）。

### B. 每个 bot 一个 capability（更细）

- bot 启动时已有 `MB_COMMS_TOKEN`（当前是 turn-scoped capability，含 `botId/threadId/generation`）。
- 对 `/api/bots/:id/*` 与 `/api/threads/:id/respond`：
  - 要求请求带 `Authorization: Bearer <comms token>`；
  - 校验 capability 的 `botId` 等于路径 bot（或线程所属 bot），且 generation 仍是当前 turn；
  - 不再接受无凭据的 loopback。
- 优点：bot 只能操作自己；不需要新密钥。缺点：worker 没有 bot capability，仍需 A 的 service token；部分 bot 进程的 shell 可能拿不到 token（token 在 agent env，不一定在用户 shell）。

### C. 本地 mTLS / Unix socket peer credential

- 用 `SO_PEERCRED`（Linux）或命名管道 ACL（Windows）识别调用进程。
- 最强，但跨平台成本高，Electron/Windows 不划算。

## 四、推荐落地：A + B

1. **把跨 bot 路由从 `SERVICE_ALLOW` 移出**，改成显式的两类入口：
   - `/api/service/*`：只认 relay token，给 Slack worker；
   - `/api/bots/:id/*`：只认该 bot 的 comms capability（或 owner/admin 会话）。
2. `resolveRequestAuth` 在 service 信任下：
   - `/api/health` 仍然无凭据；
   - 其他路径先看 relay token，没有再看 bot capability；
   - 都没有 → 403 `forbidden: service credential required`。
3. `SERVICE_ALLOW` 里保留只读的 health/bots/threads/attachments？这些也会泄露其他 bot 的消息；建议同样要求 relay 或 bot 自己的 capability。
4. `/api/internal/*` 已经是 capability 在 handler 里校验，保持不变；但确保它不接受“无 capability 的 loopback”。
5. 文档/健康检查里把 `capabilities.guardedOnBehalfOf` 的语义改成“需要 relay token”。

## 五、上线顺序（不破坏现有部署）

1. 先加 relay token 支持 + 生成/读取文件，**不强制**（观察 worker 是否带上）。
2. worker 升级为携带 token；用健康检查/日志确认。
3. 打开强制开关 `MB_SERVICE_AUTH=relay`，跨 bot 路由无 token 即 403。
4. 下一个版本再把 bot 路由切到 comms capability，移除旧 loopback 例外。
5. 全程保留 owner 会话路径（桌面/配对设备）不变。

## 五之二、已实施（2026-11-19，A 步）

- `request-auth.ts` 把 `SERVICE_ALLOW` 分成三类：
  - **open**：`GET /api/health`，无凭据；
  - **capability**：`/api/internal/*`、`/api/testing/internal-capability`，handler 自己校验 bearer；
  - **relay**：其余旧路由（`/api/bots`、threads、attachments、tasks、guarded、requests、queue、respond、auth/session、edition、brand）一律要求请求头 `x-mengbot-relay`。
- 没有 relay 的 loopback 调这些路由 → `403 forbidden: a local service request without a session must present the relay token`。
- 服务端从 `MB_RELAY_TOKEN` 读取（≥24 字符），读到后从 `process.env` 删除，避免再被 bot 引擎继承；启动日志在 service 信任且未配置时告警。
- 部署要求：**MengBot 主服务和 Slack worker 两个进程使用同一个 `MB_RELAY_TOKEN`**；worker 每次请求带：
  ```
  x-mengbot-relay: <MB_RELAY_TOKEN>
  ```
- 已知边界：如果 bot shell 与服务器跑在**同一个 OS 用户**下，Linux `/proc/<server-pid>/environ` 仍能看到进程启动时的环境；真正的隔离需要把 bot 放到独立用户/容器，或改用 peer credential。A 步先把“网络位置即授权”堵掉，OS 级隔离单独部署。
- B 步（per-bot capability 校验 tasks/guarded/requests/queue）暂缓：这些路由已经不再接受无凭据的 bot shell；等确认 bot shell 是否能拿到 `MB_COMMS_TOKEN` 再做细粒度。

## 六、需要你确认的三件事

1. **生产是否真的跑 Slack worker**（mengbot-cloud 的 `server/slack-worker.ts`）？它能否改代码带一个 header，或读同机 0600 文件？
2. 共享服务器上，bot 的 shell 是否能拿到 `MB_COMMS_TOKEN`（agent 进程有，用户 shell 不一定）？如果拿不到，B 只能覆盖 agent 发起的调用，shell 发起的调用需要另一种 bot 身份（例如每 bot 一个本地服务账号/令牌文件）。
3. memory-eternal 这边是否要**完全弃用 MengBot 的 merchant 角色/claims**，只保留 OIDC 身份 + 权益 webhook？如果是，P1-5 的范围可以更窄（只修本地服务鉴权，不动商户后台）。

## 七、验收（实施后）

- 无凭据 loopback 调 `POST /api/bots/other/tasks` → 403；
- 带错 bot 的 comms capability → 403；
- 带自己 bot 的 capability → 202/200；
- 带 relay token 的 worker 调 guarded → 200；
- owner/admin 会话不受影响；
- 现有 `request-auth.test.ts` 的 SERVICE_CALLS 用例改为“无凭据 403 / 有 relay 通过”。
