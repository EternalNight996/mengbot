# MengBot 侧答复：OIDC / mbt_ Token / Webhook

> ⚠️ **2026-11-19 复核：本文部分内容已过期**（webhook 已接线、issuer 默认域名、价格表、caps 字段）。
> 以 [mengbot-integration-reply-2026-11-19.md](mengbot-integration-reply-2026-11-19.md) 为准。

> 对应 `memory-eternal/docs/MENGBOT-OIDC-WEBHOOK.md`（memory-eternal-cloud 0.45.0）
> 答复日期：2026-11-13 · 契约版本 `cloudContractVersion = 1`

结论：三项要求全部可满足，其中 **OIDC 客户端注册**、**`mbt_` 校验端点**、**Webhook 报文与签名对齐** 代码已就绪；另附 **OpenAPI 3.1 机器可读契约**。剩下三项是需要双方交换的物料（secret、token、生产域名）。

---

## 一、OIDC 客户端注册

### 1.1 issuer 与路径（回答 §1.4 第 1 问）

`issuer = https://accounts.mengbot.com.cn`，OIDC 端点挂在**域名根路径**（没有 `/oidc` 前缀）：

| 用途 | 完整地址 |
| --- | --- |
| 发现文档 | `https://accounts.mengbot.com.cn/.well-known/openid-configuration` |
| 授权 | `https://accounts.mengbot.com.cn/auth` |
| 换 token | `https://accounts.mengbot.com.cn/token` |
| 用户信息 | `https://accounts.mengbot.com.cn/me` |
| JWKS | `https://accounts.mengbot.com.cn/jwks` |

> ⚠️ 请按上面这张表拼，**不要**加 `/oidc` 前缀——那是服务内部挂载方式，对外不可见。以 discovery 文档里的 `authorization_endpoint` / `token_endpoint` 为准。

`cloud.mengbot.com.cn` 是控制台页面，**不是** issuer。

### 1.2 回跳带什么（回答 §1.4 第 2 问）

**只带 `code`**（`response_types: ["code"]`），不会回跳会话 token。标准做法，与我方实现一致。

### 1.3 PKCE 与本地回环（回答 §1.4 第 3 问）

- **PKCE S256 支持**：confidential client 也可以带 `code_challenge`，`code_verifier` 在 `/oidc/token` 里一并提交即可。
- **回环地址支持**：`http://127.0.0.1:7999/...` 已列入白名单（与你们的本地调试端口一致）。

### 1.4 已注册的客户端

```ts
{
  client_id: "memory-eternal-cloud",
  client_secret: process.env.MEMORY_ETERNAL_CLIENT_SECRET,
  redirect_uris: [
    "https://mem.mengbot.com.cn/memory-eternal/api/cloud/auth/callback",
    "http://127.0.0.1:7999/memory-eternal/api/cloud/auth/callback",
  ],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "client_secret_basic",
  scope: "openid profile email offline_access",
}
```

> 生产域名的 redirect_uri 我按 `mem.mengbot.com.cn` 预填了，**请给准确域名**，我改成你们真实地址；本地 7999 那条已经对上了。
> 未配置 `MEMORY_ETERNAL_CLIENT_SECRET` 时该客户端不会注册（不会出现半配置状态）。

### 1.5 租户标识

建议用 **`sub`**（稳定），`email` 可改。我方 `/oidc/me` 同时返回两者：

```json
{ "sub": "u_123", "email": "user@example.com", "email_verified": true }
```

---

## 二、`mbt_` API Token

### 2.1 校验端点（回答 §2.2 第 2 问）：本轮新增

```http
GET https://api.mengbot.com.cn/api/v1/me
Authorization: Bearer mbt_xxxxxxxx
```

```json
{ "ok": true, "scope": "client", "tokenId": "tok_ab12cd34", "rateLimit": 300, "cloudContractVersion": 1 }
```

| 状态 | 含义 |
| --- | --- |
| `200` | 令牌有效；`scope` 为 `client` 或 `admin` |
| `401` | 无效/已撤销/未提供 |

只返回令牌自身属性，**不涉及任何账号数据**，可以放心高频缓存。

### 2.2 限流与缓存 TTL（回答 §2.2 第 3 问）

| 项 | 值 |
| --- | --- |
| client token 默认限流 | **300 次 / 分钟**（单 token 维度） |
| admin token 默认限流 | 1200 次 / 分钟 |
| 可覆盖 | 每个 token 可单独设 `rateLimit` |
| 触发后 | `429`，按 `Retry-After` 退避 |

**建议缓存 TTL 从 24h 降到 15 分钟**：`mbt_` 支持随时撤销，24h 缓存意味着撤销后最长一天仍被你们当作有效。15 分钟是安全与请求量的合理折中（每分钟最多 4 次校验，可忽略）。

### 2.3 令牌发放

我方在控制台签发一把专用 `mbt_`（`scope=client`），走安全渠道给到你们；如需按 token 单独限流，告诉我阈值即可。

---

## 三、Webhook（已按你们清单对齐代码）

### 3.1 签名形态：选 **B**（回答 §3.5 第 2 问）

```
X-MengBot-Signature: t=<unix_ms>,v1=<hex(HMAC_SHA256(secret, "<t>." + rawBody))>
X-MengBot-Timestamp: <unix_ms>
X-MengBot-Event: entitlement.updated
X-MengBot-Event-Id: evt_...
```

- 对 **原始 body 字节**计算，不要先重排 JSON。
- 时间戳容差 ±5 分钟（与你们一致）。
- `x-mengbot-timestamp` 与签名里的 `t` 相同，便于双校验。

### 3.2 事件与报文

| event | 触发 | 报文关键字段 |
| --- | --- | --- |
| `entitlement.updated` | 支付成功 / 续费 / 升级 | 全字段 |
| `subscription.canceled` | 退款满额 / 取消 | `plan=free, status=inactive, expiresAt=null` |
| `subscription.expired` | 到期（定时任务，后续开启） | 同上 |

```json
{
  "id": "evt_01HX...",
  "event": "entitlement.updated",
  "account": "yg@example.com",
  "plan": "pro",
  "status": "active",
  "expiresAt": "2026-12-13T00:00:00.000Z",
  "version": 1796400000000,
  "caps": { "seats": 10, "apps": 5 },
  "occurredAt": 1796400000000,
  "sku": "sub-pro",
  "userId": "u_123"
}
```

- `account` = 账号邮箱，与 OIDC 的 `email` 一致（也可用 `userId` 对 `sub`）。
- `version` = 我方 entitlement 的 `revision`，**毫秒时间戳、单调递增**；请拒绝回退值。
- `expiresAt` 为 ISO 字符串（按你们示例），`null` 表示无订阅。

### 3.3 caps 语义（回答 §3.5 第 3 问）

| 键 | 含义 | `null` |
| --- | --- | --- |
| `seats` | 机器人/员工席位数，等同我方内部 `caps.bots` | 不限 |
| `apps` | 应用数上限 | 不限 |

**没有**并发数、调用次数、存储配额。不要用价格反推。套餐对照：

| sku | tier | 价格 | seats | apps |
| --- | --- | --- | --- | --- |
| `sub-personal` | `personal` | 39 元/月 | 10 | 3 |
| `sub-pro` | `pro` | 79 元/月 | 10 | 5 |
| `sub-max` | `max` | 329 元/月 | 不限 | 不限 |

### 3.4 幂等与重试

- 我方发送侧：`1s → 5s → 30s` 重试三次；`2xx` 成功；`4xx`（除 `429`）不重试；`5xx`/网络错误继续。
- 你们返回 `200 + applied:false`（重复投递）我方按成功处理，不再重试。
- 你们不做主动重试拉取：**建议加一条兜底轮询** —— 每 15 分钟 `GET https://api.mengbot.com.cn/api/cloud/desktop/session`（Bearer `omc_`），或在用户下次登录时拉一次，避免漏事件后长时间不一致。

### 3.5 我方状态

Webhook 模块已实现、单测 6 条通过（签名形态、重试次数、4xx 不重试、幂等、free 报文），**但尚未接到支付流程**（`markPaid` / 退款 / 取消三处待接线）。接线完成后才会真正推送，届时通知你们联调。

---

## 四、需要双方交换的物料

| # | 物料 | 谁给 | 状态 |
| --- | --- | --- | --- |
| 1 | `MEMORY_ETERNAL_CLIENT_SECRET` | MengBot 生成 → 给你们 | 待生成 |
| 2 | 生产域名（写进 redirect_uris） | 你们 → 给我 | **待确认** |
| 3 | `mbt_` client token | MengBot 签发 → 给你们 | 待签发 |
| 4 | `MEMORY_WEBHOOK_SECRET` | 双方各存一份 | 待生成 |
| 5 | 生产 webhook 地址 | 你们 → 给我 | 待确认 |

---

## 五、我方待办（不需要你们等）

1. Webhook 接线到支付成功 / 退款 / 取消三处，并补集成测试；
2. `subscription.expired` 的到期扫描任务；
3. `MEMORY_ETERNAL_CLIENT_SECRET` 生成与下发（走安全渠道，不进仓库）；
4. `mbt_` token 签发（控制台「API 令牌」页，scope=client）。

## 六、OpenAPI：契约由我方维护，你们不用另存副本

两个 spec 已入库并通过 `@redocly/cli` 校验，覆盖本回复涉及的全部端点：

| 用途 | 地址（部署后可用） |
| --- | --- |
| Cloud API | `https://api.mengbot.com.cn/openapi.json` |
| OIDC | `https://api.mengbot.com.cn/openapi-oidc.json` |

- 可直接导入 Postman / Insomnia，或 `openapi-generator` 生成 SDK；
- 响应带 `cache-control: public, max-age=300`，允许跨域；
- 契约只增不删；破坏性变更升 `cloudContractVersion`，弃用保留 ≥90 天；
- 我方 CI 跑 `pnpm openapi:check`：既防"yaml 改了没重新生成"，也做 **spec ↔ 实现双向漂移检查**（spec 的路径必须在代码里存在，代码里的新路由必须登记进 spec）。

> 该地址需要下一次 `mengbot-pay` 镜像部署后生效；部署前请用仓库里的 `docs/openapi/*.yaml`。

## 七、你们清单里可以划掉的两项

- **§1.4 第 2 问**：已确认只回 `code`；
- **§3.5 第 2 问**：已确认用形态 B，且代码已按此实现。

## 八、多家接入：客户端改由数据库管理（2026-11-13 上线）

以前每家厂商都要改代码发版；现在统一走后台，**零代码**。

| 能力 | 位置 |
| --- | --- |
| 存储 | 表 `oidc_clients`（client_id、secret 密文、redirect_uris、scopes、enabled、最近使用） |
| 管理 | 后台「外部接入」页：新建 / 改 redirect_uri / 停用 / 轮换密钥 / 删除 / **重载生效** |
| 使用情况 | 表里记 `last_used_at`（5 分钟节流），后台「最近使用」列可直接看哪家还活着 |
| 接口 | `GET/POST /api/admin/oidc-clients`、`PATCH/DELETE /api/admin/oidc-clients/{id}`、`POST .../{id}/rotate` |
| 审计 | 每次变更写 `admin_audit`（actor + IP） |

### 新增一家厂商的流程

1. 对方给：厂商名、redirect_uri（可多个）、需要的 scope；
2. 后台「外部接入」新建 → **secret 只显示一次**，当场复制给对方；
3. 对方把 secret 与 redirect_uri 配到自己那边；
4. 对方换域名 → 后台改 `redirect_uri` 即可，不涉及代码。

### 安全设计

- `redirect_uri` **必须预登记、精确匹配**（https；仅 127.0.0.1/localhost 允许 http），不允许运行时注册——这是防开放重定向；
- `client_secret` 库里存 **AES-256-GCM 密文**（密钥来自 `OIDC_CLIENT_SECRET_KEY`，缺省回落 `OIDC_ADMIN_SECRET`）。注意这里不能只存 hash：OIDC 机密客户端在 `/token` 要用明文校验；
- 停用后下次加载即从 provider 的客户端列表消失；轮换后旧 secret 立刻失效。

> **生效时机（已支持热重载）**：后台改完点「重载生效」，丢弃 provider 缓存并在下次请求按最新表重建，**不需要重启容器**。
>
> 实测（严格对照）：provider 已初始化 → 新建客户端 probe2 → 不重载授权 **400** → 点重载 → 授权 **303** → 删除 + 重载 → 列表只剩正式客户端。

### 实测

```
migrated env client memory-eternal-cloud into oidc_clients
oidc_clients: memory-eternal-cloud | enabled=t | 2 redirect_uris
新建 probe-vendor → clientId=probe-vendor-c92dd7, secret 44 字符 → 删除 200
GET /auth (memory-eternal-cloud) → 303（授权流程正常）
```

## 九、Webhook 也改为多家登记（2026-11-13 上线）

和 OIDC 客户端同构：每家厂商一个接收方、一份独立 secret、各自订阅事件，后台可改，**不重启**。

| 能力 | 位置 |
| --- | --- |
| 存储 | 表 `webhook_endpoints`（name、url、secret 密文、events、enabled、最近投递、最近错误） |
| 管理 | 后台「外部接入」→「Webhook 接收方」：新增 / 停用 / 轮换密钥 / 删除 / **发送测试** |
| 接口 | `GET/POST /api/admin/webhook-endpoints`、`PATCH/DELETE .../{id}`、`POST .../{id}/rotate`、`POST .../{id}/test` |
| 回落 | 表里没有任何启用接收方时，仍用 env `MEMORY_WEBHOOK_URL` / `MEMORY_WEBHOOK_SECRET` 的单一目标 |

### 联调方式

后台点「发送测试」→ 我方立刻给该地址发一条样例 `entitlement.updated`，响应里带 `attempts` / `status`；对方收到后按第 3 节验签即可确认链路。

### 端到端实测（容器内起接收器）

```
test → {"ok":true,"attempts":1,"status":200}
收到 243 字节 · event=entitlement.updated · event_id=evt_probe_1794576585987
signature_ok: True
payload keys: account, caps, event, expiresAt, id, occurredAt, plan, status, version
caps: {seats: 10, apps: 5} · version=1794576585987（毫秒，单调）
```

### 安全

- 地址必须 https（仅 127.0.0.1/localhost 允许 http 调试），防止推送被引到明文链路；
- secret 与 OIDC 客户端共用 `secret-box`（AES-256-GCM），库里是密文；
- 每家独立 secret：一家泄露不影响其他厂商；
- 投递失败只记录 `last_error`（带厂商名与时间），不会阻塞支付，也不会无限重试（模块内 1s/5s/30s 三次）。
