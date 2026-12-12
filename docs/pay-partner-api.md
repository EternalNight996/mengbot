# Cloud Desktop 对接 API（外部服务方）

> 版本：`cloudContractVersion = 1` · 维护：`server/pay/` · 适用：需要代用户获取 MengBot Cloud 桌面会话与权益的服务端程序

## 1. 能不能对接

可以。`/api/cloud/desktop/*` 是**公开接口**（与 `/api/v1/*` 同域），设计上允许第三方服务端代用户换取桌面 token。但它原本是为「桌面客户端」写的，外部使用必须遵守本文的边界。

三条通道，按场景选：

| 通道 | 端点 | 需要什么 | 是否需要用户操作 | 适用 |
| --- | --- | --- | --- | --- |
| A 服务端对服务端 | `POST /api/cloud/desktop/oidc/exchange` | OIDC access token（`accounts.mengbot.com.cn` 签发） | 否 | 己方系统内部、可信后端 |
| B 设备码 | `POST authorize` → 用户批准 → `POST token` | 无 | 是（一次） | 桌面/CLI 等无浏览器终端 |
| C 只读权益 | `GET /api/v1/accounts/{email}/entitlement` | 任意 MengBot API 令牌 | 否 | 只读套餐，不建会话 |

**推荐**：服务端集成只用 A；需要落地桌面会话再用 B；只查套餐用 C。

## 2. 通道 A：服务端对服务端（免配对）

### 2.1 拿 OIDC access token

向 `OIDC_ISSUER`（默认 `https://accounts.mengbot.com.cn`）用你们自己的 client（`client_credentials` 或授权码）换取 access token，scope 至少包含 `openid profile email`。

### 2.2 换桌面 token

```http
POST /api/cloud/desktop/oidc/exchange
Authorization: Bearer <OIDC access token>
Content-Type: application/json

{ "deviceName": "partner-billing", "platform": "linux" }
```

`platform` 只接受 `win32 | darwin | linux`；`deviceName` 最长 100 字符。

服务端会拿这个 token 去 issuer 的 `/me` 校验，取 `sub`（优先）或 `email` 匹配账号，然后签一个 30 天的设备 token。

```json
{
  "cloudContractVersion": 1,
  "accessToken": "omc_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "expiresAt": 1797000000000,
  "device": { "id": "dev_ab12cd34ef56" },
  "account": { "id": "u_123", "email": "a@b.com", "avatarUrl": "https://..." },
  "entitlement": {
    "plan": "pro", "tier": "pro", "status": "active",
    "expiresAt": 1797000000000, "version": 1,
    "caps": { "bots": 10, "apps": 5 }
  }
}
```

后续所有请求带 `Authorization: Bearer omc_...`。

### 2.3 读当前状态

```http
GET /api/cloud/desktop/session
Authorization: Bearer omc_...
```

返回与 2.2 相同的 `account` / `entitlement` / `expiresAt`。这是推荐的高频调用点（见第 5 节轮询约定）。

### 2.4 撤销

```http
POST /api/cloud/desktop/revoke
Authorization: Bearer omc_...
```

## 3. 通道 B：设备码

```http
POST /api/cloud/desktop/authorize
{ "deviceName": "MengBot Desktop", "platform": "win32", "appVersion": "1.0.0" }

200 { "deviceCode": "...", "userCode": "ABCD-EFGH", "verificationUriComplete": "https://cloud.mengbot.com.cn/cloud/desktop?code=...", "expiresIn": 600, "interval": 5 }
```

把 `verificationUriComplete` 展示给用户，用户在网页里登录并 `approve`；客户端按 `interval` 轮询：

```http
POST /api/cloud/desktop/token
{ "deviceCode": "<deviceCode>" }
```

未批准返回 `400 authorization_pending`，批准后返回与 2.2 相同的结构。

## 4. entitlement 字段语义

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `plan` | `free` \| `pro` | **只有两值**；任何在跑订阅都是 `pro` |
| `tier` | `personal` \| `pro` \| `max` | 套餐档位；未知 sku 会回落 `pro` |
| `status` | `active` \| `inactive` | 仅 `active` 视为有权益 |
| `expiresAt` | 毫秒时间戳 \| `null` | 订阅结束时刻；过了即无权益 |
| `version` | 恒 `1` | **协议版本，不是变更版本**，不能用于比较新旧 |
| `revision` | 毫秒时间戳 | **单调**；权益状态每次变化都会变大。客户端缓存只接受更大的 `revision` |
| `caps.bots` | 整数 \| `null` | 机器人/员工数上限（席位）；`null` = 不限 |
| `caps.apps` | 整数 \| `null` | 应用数上限；`null` = 不限 |

套餐对照（`packages/contracts/src/index.ts`）：

| sku | tier | 价格 | 周期 | bots | apps |
| --- | --- | --- | --- | --- | --- |
| `sub-personal` | `personal` | 39 元 | 30 天 | 10 | 3 |
| `sub-pro` | `pro` | 79 元 | 30 天 | 10 | 5 |
| `sub-max` | `max` | 329 元 | 30 天 | 不限 | 不限 |

续费是**叠加**的：`until = max(until, paidAt) + days`，不会重叠；退款满额的订单不计入。

## 5. 变更通知：webhook 为主 + 轮询兜底

服务端已提供 `server/pay/entitlement-webhook.ts`：权益真的变化时（支付成功 / 退款 / 取消）向配置的地址 POST 一条带签名的事件；未配置 URL 时整体 no-op，不影响支付。

### 5.1 事件体

```json
{
  "version": 1,
  "id": "evt_3f2a...",
  "event": "subscription.paid",
  "occurredAt": 1796400000000,
  "userId": "u_123",
  "email": "a@b.com",
  "sku": "sub-pro",
  "entitlement": {
    "plan": "pro", "tier": "pro", "status": "active",
    "expiresAt": 1797000000000, "version": 1, "revision": 1796400000000,
    "caps": { "bots": 10, "apps": 5 }
  }
}
```

`event` 取值：`subscription.paid` · `subscription.refunded` · `subscription.cancelled`。

### 5.2 签名与重试

| 头 | 含义 |
| --- | --- |
| `x-mengbot-event` | 事件名 |
| `x-mengbot-timestamp` | 秒级时间戳 |
| `x-mengbot-signature` | `sha256=<hex>`，对 `"<timestamp>.<raw_body>"` 做 HMAC-SHA256 |

接收方校验顺序：验签 → 时间戳容差（建议 ±5 分钟）→ 按 `id` 去重 → 比较 `revision` 决定是否覆盖本地缓存。

重试：1s / 5s / 30s 三次；2xx 即成功；4xx（429 除外）不重试（配置问题）；5xx 与网络错误继续重试。

### 5.3 轮询兜底

webhook 不可达或客户端冷启动时，仍以读取接口为准：

| 项 | 约定 |
| --- | --- |
| 常规轮询 | `GET /api/cloud/desktop/session`，**5 分钟**一次 |
| 支付回跳 | 用户在支付页付款后，`10 秒`内连拉 3 次（0s / 3s / 10s） |
| 本地缓存 | 以 `expiresAt` 为准硬过期；`status !== active` 立即失效 |
| 版本比较 | **不要**比较 `version`（恒 1）；需要时比较 `expiresAt` 变化 |
| 失败退避 | 401 → 重新走通道 A；429 → 按 `retryAfter` 退避；5xx → 指数退避，上限 5 分钟 |

## 6. 安全边界（重要）

当前实现的状态与必须注意的点：

| 项 | 现状 | 外部集成方要做什么 |
| --- | --- | --- |
| 限流 | 这组路由**没有**内置限流 | 己方加调用频率控制；不要并发换 token |
| 设备 token 上限 | 无上限，30 天过期 | 同一用户只保留一个长期 token，换新时先 `revoke` 旧的 |
| issuer 信任 | 只校验 `/me` 的 `sub`/`email` | 只用己方 issuer 的 token，不要把用户提供的任意 token 透传进来 |
| 泄露风险 | token 即用户身份（30 天） | 存服务端密文，禁止下发到浏览器/客户端 |
| 审计 | 这组路由不进 `api_logs` | 己方记录「谁在什么时候换了谁的 token」 |

服务端侧建议的加固（待实施，不在当前契约里）：

1. `authorize` / `token` / `oidc/exchange` 各加 IP 与账号维度限流；
2. `device_tokens` 每用户上限 20，插入时踢最旧，并每日清理过期行；
3. `oidc/exchange` 增加 `aud`/`scope` 校验（当前只认 `/me`）。

## 7. 错误码

| HTTP | error | 含义 | 处理 |
| --- | --- | --- | --- |
| 400 | `invalid_device` | `deviceName` 空或 `platform` 非法 | 修正参数 |
| 400 | `invalid_grant` | `deviceCode` 不存在 | 重新 `authorize` |
| 400 | `expired_token` | 设备码过期（10 分钟） | 重新 `authorize` |
| 400 | `authorization_pending` | 用户还没批准 | 按 `interval` 继续轮询 |
| 400 | `access_denied` | 账号被禁用 | 终止，提示用户 |
| 401 | `invalid_token` | Bearer 缺失/无效/已撤销 | 重新走通道 A |
| 404 | `not_found` | 路由不存在 | 检查路径 |
| 503 | `device authorization needs a database` | 服务端未配库 | 重试或联系运维 |

## 8. 集成示例（Node，通道 A）

```js
async function partnerSession(issuerToken) {
  const res = await fetch("https://api.mengbot.com.cn/api/cloud/desktop/oidc/exchange", {
    method: "POST",
    headers: { authorization: "Bearer " + issuerToken, "content-type": "application/json" },
    body: JSON.stringify({ deviceName: "partner-billing", platform: "linux" }),
  });
  if (!res.ok) throw new Error("exchange failed: " + res.status);
  return res.json(); // { accessToken, entitlement, ... }
}

// 之后每 5 分钟
async function currentEntitlement(omcToken) {
  const res = await fetch("https://api.mengbot.com.cn/api/cloud/desktop/session", {
    headers: { authorization: "Bearer " + omcToken },
  });
  return res.json();
}
```

## 9. 兼容与变更

- 所有响应带 `cloudContractVersion`，当前为 `1`；新增字段向后兼容，破坏性变更升版本号。
- `caps` 只增不删键；新增配额维度时给默认 `null`（不限），避免旧客户端误判为 0。
- 新增套餐必须同时在 `packages/contracts` 的 `SUBSCRIPTION_PLANS` 与 `server/pay` 的 tier 映射里登记（见 `docs/resource-plan.md` 的套餐治理）。
