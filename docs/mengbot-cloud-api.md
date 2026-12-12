# MengBot Cloud API · 开发者文档

> 版本 `2026-11` · 契约版本 `cloudContractVersion = 1` · 面向外部集成方

MengBot Cloud 提供三类能力供外部系统集成：

1. **账号与权益** —— 查询某个账号当前在跑的订阅与其配额；
2. **登录与会话** —— 让用户在你的系统里登录 MengBot 账号，或让服务端代用户建立桌面会话；
3. **变更通知** —— 订阅发生变化时主动推送（需开通）。

---

## 1. 基本约定

| 项 | 值 |
| --- | --- |
| API 主机 | `https://api.mengbot.com.cn` |
| 账号 / OIDC 主机 | `https://accounts.mengbot.com.cn` |
| 支付与订阅页 | `https://pay.mengbot.com.cn` |
| 传输 | 仅 HTTPS，`Content-Type: application/json; charset=utf-8` |
| 时间 | 一律 **Unix 毫秒时间戳**（`expiresAt`、`revision`、`occurredAt`） |
| 编码 | UTF-8；响应不压缩时也按 UTF-8 解析 |
| 幂等 | 写操作建议带 `Idempotency-Key`；只读接口天然幂等 |

所有响应都是 JSON 对象，错误形如：

```json
{ "error": "invalid_grant" }
```

---

## 2. 认证

三种凭证，用途不同，**不要混用**：

| 凭证 | 前缀 | 签发方式 | 有效期 | 用途 |
| --- | --- | --- | --- | --- |
| API Token（client） | `mbt_` | 后台创建 | 长期，可撤销 | 服务端调用 `/api/v1/*` |
| API Token（admin） | `mba_` | 后台创建 | 长期，可撤销 | 管理类接口，权限更高 |
| 设备 Token | `omc_` | 设备码或 OIDC 换取 | **30 天** | 代表某个用户的桌面会话 |

统一放在请求头：

```http
Authorization: Bearer mbt_xxxxxxxxxxxxxxxxxxxxxxxx
```

**安全红线**：`omc_` 等同于用户身份，只能在服务端保存（加密存储），绝不下发到浏览器或客户端本地明文。

---

## 3. 快速上手

### 3.1 查一个账号的权益

```bash
curl -s https://api.mengbot.com.cn/api/v1/accounts/user@example.com/entitlement \
  -H "Authorization: Bearer $MB_TOKEN"
```

```json
{
  "email": "user@example.com",
  "subscription": {
    "sku": "sub-pro", "name": "MengBot 个人 Pro（月付）",
    "activeUntil": "2026-12-13T00:00:00.000Z", "daysLeft": 30,
    "bots": 10, "apps": 5
  },
  "entitlement": {
    "plan": "pro", "tier": "pro", "status": "active",
    "expiresAt": 1797000000000, "version": 1, "revision": 1796400000000,
    "caps": { "bots": 10, "apps": 5 }
  }
}
```

没有在跑订阅时：`subscription: null`，`entitlement` 为 `{ "plan": "free", "status": "inactive", "expiresAt": null, "version": 1, "revision": 0 }`（无 `caps`）。

### 3.2 服务端代用户建立会话（推荐）

```bash
# 1) 用你们自己的 OIDC 客户端拿到 access token（client_credentials 或授权码）
# 2) 换成 MengBot 桌面 token
curl -s -X POST https://api.mengbot.com.cn/api/cloud/desktop/oidc/exchange \
  -H "Authorization: Bearer $OIDC_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"deviceName":"your-service","platform":"linux"}'
```

```json
{
  "cloudContractVersion": 1,
  "accessToken": "omc_xxxxxxxxxxxxxxxx",
  "expiresAt": 1797000000000,
  "device": { "id": "dev_ab12cd34ef56" },
  "account": { "id": "u_123", "email": "user@example.com" },
  "entitlement": { "plan": "pro", "tier": "pro", "status": "active", "expiresAt": 1797000000000, "version": 1, "revision": 1796400000000, "caps": { "bots": 10, "apps": 5 } }
}
```

之后用 `omc_` 调 `GET /api/cloud/desktop/session` 读实时状态。

---

## 4. 接口参考

### 4.1 账号与权益

#### `GET /api/v1/accounts/{email}/subscription`

返回该邮箱账号当前在跑的订阅与 entitlement。`/entitlement` 是同一响应的别名。

| 参数 | 位置 | 说明 |
| --- | --- | --- |
| `email` | path | 账号邮箱，URL 编码 |

| 响应字段 | 说明 |
| --- | --- |
| `subscription` | 当前订阅；无则 `null` |
| `entitlement` | 桌面端契约的权益快照，见第 5 节 |

鉴权：任意有效 API Token（client 或 admin）。

### 4.2 OIDC 登录（授权码流程）

MengBot 账号系统是标准 OIDC Provider，支持 `authorization_code`（机密客户端，`client_secret_basic`）。

> **不要硬编码端点路径**：以 `GET https://accounts.mengbot.com.cn/.well-known/openid-configuration` 的
> `authorization_endpoint` / `token_endpoint` / `userinfo_endpoint` 为准（当前分别是 `/auth`、`/token`、`/me`，
> 都在域名根路径，**没有 `/oidc` 前缀**）。早期有接入方按旧文档硬编码 `/oidc/auth` 吃了 404，排查成本很高。

```http
GET https://accounts.mengbot.com.cn/auth?
    client_id=YOUR_CLIENT
    &redirect_uri=https%3A%2F%2Fyour.app%2Fcallback
    &response_type=code
    &scope=openid%20profile%20email
    &state=RANDOM_CSRF_TOKEN
```

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `client_id` | 是 | 由 MengBot 注册分配 |
| `redirect_uri` | 是 | **必须事先注册进白名单**，未注册会被拒绝 |
| `response_type` | 是 | 固定 `code` |
| `scope` | 是 | `openid profile email`（需要离线访问再加 `offline_access`） |
| `state` | 建议 | 原样回传，用于防 CSRF |

回跳：`https://your.app/callback?code=...&state=...`。

> 回跳**只带 `code`，不会直接给会话 token**。拿 code 换 token：

```http
POST https://accounts.mengbot.com.cn/token
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=...&redirect_uri=https%3A%2F%2Fyour.app%2Fcallback
```

返回标准 `id_token` / `access_token` / `refresh_token`。用 `access_token` 可调 `/me`，也可作为 4.3 的 exchange 输入。

### 4.3 桌面会话

#### 方式 A：服务端对服务端（免配对，推荐）

`POST /api/cloud/desktop/oidc/exchange`

| 头 / 字段 | 说明 |
| --- | --- |
| `Authorization: Bearer <OIDC access token>` | 必须是 `accounts.mengbot.com.cn` 签发的有效 token |
| `deviceName` | 最长 100 字符，用于账号的「已登录设备」列表 |
| `platform` | `win32` \| `darwin` \| `linux` |

返回同 3.2。**无需用户操作**，适合己方可信后端。

#### 方式 B：设备码（无浏览器终端）

```http
POST /api/cloud/desktop/authorize
{ "deviceName": "MengBot Desktop", "platform": "win32", "appVersion": "1.0.0" }

200 {
  "deviceCode": "b64url...",
  "userCode": "ABCD-EFGH",
  "verificationUriComplete": "https://pay.mengbot.com.cn/cloud/desktop?code=ABCD-EFGH",
  "expiresIn": 600, "interval": 5
}
```

把 `verificationUriComplete` 给用户，让其登录并确认；客户端按 `interval` 轮询：

```http
POST /api/cloud/desktop/token
{ "deviceCode": "b64url..." }
```

未确认返回 `400 authorization_pending`；确认后返回桌面 token。设备码 **10 分钟**过期。

#### `GET /api/cloud/desktop/session`

读当前会话，返回 `account` / `entitlement` / `expiresAt`。这是高频轮询点（见第 6 节）。

#### `POST /api/cloud/desktop/revoke`

撤销当前设备 token，立即失效。换新 token 前请先撤销旧的。

---

## 5. 数据模型

### 5.1 Entitlement

```ts
interface Entitlement {
  plan: "free" | "pro";                 // 只有两值：有订阅即 pro
  tier?: "personal" | "pro" | "max";    // 套餐档位
  status: "active" | "inactive";        // 仅 active 视为有权益
  expiresAt: number | null;             // 订阅结束时刻（毫秒），过了即无权益
  version: 1;                           // 协议版本，不用于比较新旧
  revision: number;                     // 单调：状态每次变化都会变大，缓存按它取舍
  caps?: { bots: number | null; apps: number | null };
}
```

### 5.2 caps 语义

| 键 | 含义 | `null` |
| --- | --- | --- |
| `bots` | 可创建的机器人（员工）数量上限，即**席位** | 不限 |
| `apps` | 可添加的应用数量上限 | 不限 |

`caps` **不包含**并发数、调用次数、存储配额；不要用价格反推配额，价格会变、cap 不会。

### 5.3 套餐对照

| sku | tier | 价格 | 周期 | bots | apps |
| --- | --- | --- | --- | --- | --- |
| `sub-personal` | `personal` | 39 元 | 30 天 | 10 | 3 |
| `sub-pro` | `pro` | 79 元 | 30 天 | 10 | 5 |
| `sub-max` | `max` | 329 元 | 30 天 | 不限 | 不限 |

续费是**叠加**的：`until = max(until, paidAt) + days`，不会重叠；全额退款的订单不计入。

---

## 6. 变更通知与缓存

### 6.1 轮询（默认可用）

| 场景 | 频率 |
| --- | --- |
| 常态 | `GET /api/cloud/desktop/session` 每 **5 分钟** |
| 用户刚完成支付 | 10 秒内连拉 3 次（0s / 3s / 10s） |
| 本地缓存 | 以 `expiresAt` 硬过期；`status !== "active"` 立即失效 |
| 版本比较 | 只比较 `revision`，**不要**比较 `version` |

### 6.2 Webhook（需开通）

订阅发生真实变化时推送一条事件：`subscription.paid` / `subscription.refunded` / `subscription.cancelled`。

```json
{
  "version": 1,
  "id": "evt_3f2a...",
  "event": "subscription.paid",
  "occurredAt": 1796400000000,
  "userId": "u_123",
  "email": "user@example.com",
  "sku": "sub-pro",
  "entitlement": { "plan": "pro", "tier": "pro", "status": "active", "expiresAt": 1797000000000, "version": 1, "revision": 1796400000000, "caps": { "bots": 10, "apps": 5 } }
}
```

| 请求头 | 说明 |
| --- | --- |
| `x-mengbot-event` | 事件名 |
| `x-mengbot-timestamp` | 秒级时间戳 |
| `x-mengbot-signature` | `sha256=<hex>`，对 `"<timestamp>.<raw body>"` 做 HMAC-SHA256 |

验签与处理顺序：

1. 用原始 body 字节重算 HMAC，与 `x-mengbot-signature` 比对（常量时间比较）；
2. `|now - timestamp| <= 300` 秒，超出视为重放，丢弃；
3. 按 `id` 去重（至少保留 30 分钟窗口）；
4. 比较 `entitlement.revision`，只有更大才覆盖本地缓存；
5. 返回 `2xx` 视为成功。

重试策略（服务端）：`1s → 5s → 30s` 共三次；`2xx` 成功；`4xx`（除 `429`）不重试；`5xx` 与网络错误继续重试。接收方请保证幂等。

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyMengbotWebhook(rawBody, headers, secret) {
  const ts = Number(headers["x-mengbot-timestamp"]);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  const got = String(headers["x-mengbot-signature"] ?? "");
  const a = Buffer.from(expected); const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}
```

> 状态：Webhook 模块已实现并通过单元测试，**默认未启用**；需要开通时由 MengBot 侧配置推送地址与密钥（双方各自保存 secret）。

---

## 7. 错误码

| HTTP | `error` | 含义 | 处理 |
| --- | --- | --- | --- |
| 400 | `invalid_device` | `deviceName` 空或 `platform` 非法 | 修参数 |
| 400 | `invalid_grant` | `deviceCode` 不存在 | 重新 `authorize` |
| 400 | `expired_token` | 设备码过期（10 分钟） | 重新 `authorize` |
| 400 | `authorization_pending` | 用户尚未确认 | 按 `interval` 继续轮询 |
| 400 | `access_denied` | 账号被禁用 | 终止并提示用户 |
| 401 | `invalid_token` | 缺少/无效/已撤销的 token | 重新换取 |
| 403 | `forbidden` | 权限不足（如只读 token 调管理接口） | 检查 scope |
| 404 | `not_found` | 路径不存在 | 检查 URL |
| 429 | — | 触发限流 | 按 `Retry-After` 退避 |
| 502 | — | 上游服务异常 | 指数退避重试 |
| 503 | `device authorization needs a database` | 服务端未就绪 | 稍后重试并告警 |

---

## 8. 限流

| 凭证 | 默认上限 | 说明 |
| --- | --- | --- |
| `mbt_`（client） | **300 次 / 分钟** | 单 token 维度 |
| `mba_`（admin） | **1200 次 / 分钟** | 单 token 维度 |

每个 API Token 可单独设置 `rateLimit` 覆盖默认值。触发限流返回 `429`，请按 `Retry-After` 退避。

设备会话类接口目前未内置限流，**请勿高频轮询**（5 分钟一次足够），避免触发风控。

---

## 9. 版本与兼容

- 所有响应带 `cloudContractVersion`（当前 `1`）；新增字段向后兼容，破坏性变更升版本。
- `caps` 只增不删键；新增维度给 `null`（不限），避免旧集成误判为 0。
- `revision` 单调递增，是缓存唯一可信的比较依据。
- 弃用流程：文档标注 → 保留至少 90 天 → 移除。

---

## 10. 集成检查清单

- [ ] `omc_` token 只存服务端密文，日志里不出现明文
- [ ] 校验 `state`，回调地址与注册白名单完全一致
- [ ] webhook 用原始 body 验签，限制时间窗，按 `id` 去重
- [ ] 本地缓存按 `revision` 单调覆盖，`expiresAt` 到期即失效
- [ ] 401 触发重新换取；429/5xx 走退避，不做无限重试
- [ ] 同一用户只保留一个长期设备 token，换新前先 `revoke`

---

## 附录：Node 最小客户端

```js
const API = "https://api.mengbot.com.cn";

export async function entitlementOf(email, token) {
  const res = await fetch(`${API}/api/v1/accounts/${encodeURIComponent(email)}/entitlement`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`entitlement failed: ${res.status}`);
  return res.json();
}

export async function exchangeToDesktop(oidcAccessToken) {
  const res = await fetch(`${API}/api/cloud/desktop/oidc/exchange`, {
    method: "POST",
    headers: { authorization: `Bearer ${oidcAccessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ deviceName: "your-service", platform: "linux" }),
  });
  if (!res.ok) throw new Error(`exchange failed: ${res.status}`);
  return res.json();
}
```
