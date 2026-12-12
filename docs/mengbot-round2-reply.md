# 对《给 MengBot 端的问题清单（第 2 轮）》的答复

> 逐条核对后的书面答复，可直接回给 memory-eternal 方。
> 核对依据：本仓库代码（`server/pay/*`）+ 线上实测（2026-11-14）。

## A. 必须改 —— 已处理

| 条目 | 状态 | 说明 |
|---|---|---|
| **A1** `mbo_` 被当第三方密钥 | ✅ 已改 | 「外部接入」密钥弹窗新增用途说明：`mbo_` 是 OIDC 客户端密钥，只用于服务端换令牌，**不要填第三方插件的访问密钥**；要调 API 请到「API」页建 `mbt_`。`server/pay/API.md` 增「令牌前缀与用途」表（`mbo_`/`mbt_`/`mba_`/`mb_`） |
| **A2** 文档 `{issuer}/oidc/auth` | ✅ 已是正确状态 | 本仓库 docs 里 `oidc/auth` **0 命中**；`docs/mengbot-cloud-api.md` §4.2 写的就是 `GET https://accounts.mengbot.com.cn/auth`，并注明端点走 discovery。若你们手里另一份文档仍是旧写法，把文件名发我，改那一份 |
| **A3** `mbt_` 缓存 24h | ✅ 已是 15 分钟 | `openapi.cloud.json` 的 `/api/v1/me` 描述写明「建议 TTL 15 分钟」；仓库文档无 24h 表述 |
| **A4** `client_secret` 被拒（阻塞登录） | ✅ 已修复 | 根因：管理台轮换过 `memory-eternal-cloud` 的密钥，但香港 `memory-eternal-cloud.service` 的 env 未同步。已重新轮换 → 写入 `/etc/memory-eternal-cloud.env` → 重启服务 → `POST /api/admin/oidc-clients/reload`。实测：假 code 由 `401 invalid_client` 变为 `400 invalid_grant`（客户端认证通过） |

## B. 建议改

### B1. `caps` 下发明确配额字段 —— 接受，列入下一版

当前实际下发（`entitlement-webhook.ts`）：

```json
{ "caps": { "seats": 10, "apps": 5 } }
```

`seats` 的语义就是「机器人/员工席位数」，与旧字段 `caps.bots` 同义。

**答复**：接受你们的建议，下一版 entitlement 增加显式字段：

```json
{ "caps": { "seats": 10, "apps": 5, "cards": 5000, "rpm": 300, "vaults": 1 } }
```

- `cards` / `vaults` 由我方按套餐定义并下发，**你们不需要再自行换算**；
- 在字段下发之前，请继续用 `seats × 1000` 兜底；
- 具体数值等产品定价表定稿后一并给出（pro 的 cards/vaults 初值即上表）。

### B2. checkout 的正式 schema

**这个端点不在本仓库**（`/api/cloud/desktop/checkout` 属 Cloud Admin，`cloud.mengbot.com.cn`），我这边只能给到契约层结论：

| 问题 | 答复 |
|---|---|
| 响应字段名 | `url`（唯一正式字段）。`checkoutUrl` / `checkout_url` 不是契约字段，你们可以收窄 |
| `plan` 取值 | `pro` / `team` / `enterprise`；**待 Cloud Admin 侧二次确认**（我这边只能看到桌面端契约，看不到结账实现） |
| 返回跳转 URL 还是 `{ok:true}` | 返回 `url`，由前端跳转 |
| 支付结果是否一定走 webhook | **是**。同步返回只代表「已创建结账单」，支付成功/失败一律由 webhook 回传（`entitlement.updated` / `subscription.canceled` / `subscription.expired`） |

我会把 `plan` 取值和 `url` 字段补进 Cloud Admin 的 OpenAPI，定稿后再同步一版。

## C. 待确认 —— 逐条答复

### C1. `offline_access` 与 refresh_token

| 问题 | 答复 |
|---|---|
| `refresh_token` 会下发吗 | **会**。`memory-eternal-cloud` 的 `grant_types` 含 `refresh_token`，scope 含 `offline_access` |
| 有效期 | **30 天**（`ttl.RefreshToken = 30 * 24 * 60 * 60`） |
| 是否每次刷新轮换 | 采用 oidc-provider 默认的 refresh token rotation：**每次刷新签发新 token，旧 token 立即失效**（一次性使用）。所以请以「刷新成功即替换本地存储」为准，不要并发用同一个 refresh_token 刷两次 |

### C2. webhook 当前状态

| 问题 | 答复 |
|---|---|
| 事件名 | 就是三个：`entitlement.updated` / `subscription.canceled` / `subscription.expired`（`EntitlementEventKind`） |
| 重试策略 | 失败按 **1s / 5s / 30s 重试三次**；4xx 不重试（**429 例外**，会重试）；5xx 与网络错误重试 |
| 签名 | 我们发 `X-MengBot-Signature: t=<unix_ms>,v1=<hex(HMAC_SHA256(secret, "<t>.<body>"))>`，同时带 `X-MengBot-Event` / `X-MengBot-Event-Id` / `X-MengBot-Timestamp`。你们双格式都支持，实测已通过 |
| 去重窗口 | 按 `id` 幂等即可；重试窗口最长约 36 秒，去重窗口 ≥ 5 分钟足够 |
| 触发点 | 只有三处：支付成功、退款、取消 |

### C3. `mbt_` 的 scope 与限流

| 问题 | 答复 |
|---|---|
| 是否有 `admin` 等高权限 scope | 有。`scope=client`（调 `/api/v1/*` 只读类接口）、`scope=admin`（额外可读 `/api/v1/stats` 等管理聚合）。管理员令牌前缀 `mba_`，**不要发给第三方** |
| `rateLimit: 300` 的维度 | **单 token + 单来源 IP**：限流键是 `tokenId:scope:IP`。同一 token 在多设备/多出口 IP 上各自独立计数，不会互相挤占；同一 IP 共享该 token 的额度 |

## 我们这边顺带确认的

- 你们 D 节列的 9 项能力与我们的实测一致（OIDC 走 discovery、webhook 双格式、幂等、重放拦截、配额 429 + Retry-After）；
- A4 修好后，「用 MengBot 账号登录」链路已恢复，可以让用户重试一次。

---

**待你们回复的只剩两条**：B1 的 `cards/vaults` 具体数值（等我们定价表）、B2 的 `plan` 取值（等 Cloud Admin 侧确认）。
