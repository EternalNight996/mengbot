# MengBot 侧答复（2026-11-19 复核版）

> 对应 memory-eternal 的六项清单。旧版 [mengbot-integration-reply.md](mengbot-integration-reply.md) 写于 2026-11-13，
> 其中「webhook 尚未接线」「issuer=accounts.mengbot.com.cn」「sub-max 329 元」等已过期，**以本文为准**。
>
> 证据来源：仓库 HEAD `b1a2d23` 代码 + 本机 `mengbot-pay` 容器（127.0.0.1:18788）与 `mengbot-pg` 的只读查询 +
> 2026-11-19 的公网只读探测。生产库如与本机镜像不同，以生产为准。

## 零、一张表

| # | 事项 | 结论 | 备注 |
|---|---|---|---|
| 1 | OIDC `email_verified` | ✅ 返回，当前**恒为 true** | 需要 `email` scope；语义是「MengBot 断言」，不是库里的逐地址验证记录 |
| 2 | OIDC `sub` 稳定 | ✅ `sub = users.id`（`usr_` + 16 hex），public subject | 同一个人跨客户端同 sub；改邮箱/改名不变；删号重建会变 |
| 3 | OTP 端点域名 | ⚠️ **当前没有任何域名在服务这组 OTP 端点** | `accounts.mengbot.com.cn` 是 pay/OIDC；`api.mengbot.com.cn` 只代理 `/api/v1/*`。建议直接用 OIDC |
| 4 | Webhook 7 天 0 条 | ❌ 配置错域名：DB 里写的是 `mem.mengbot.com.cn`，该域名无解析；正确是 `mem.mengbot.com.cn` | `last_error=HTTP 404` 已记录在案 |
| 5 | 退款/欠费/降级事件 | 只有「支付成功/续费/升级」和「**全额退款**」两个事件；到期/欠费/部分退款**不发** | `subscription.expired` 类型存在但从未触发（无定时任务） |
| 6 | memoryeternal2@163.com 管 sub-merchant* | ❌ 该账号在 MengBot 侧**不存在**（users/admin_users/merchant_members 都没有） | 先建 Cloud 账号，再绑 merchant 角色/商户 |

---

## 一、`email_verified`（硬前提 1）

实现位置：`server/pay/oidc.ts:250-285`（HEAD 与运行中容器一致，已进容器核对）。

```ts
claims: { email: ["email", "email_verified"], ... }
findAccount(...) {
  return {
    accountId: user.id,
    async claims() {
      return { sub: user.id, email: user.email, email_verified: true, ... }
    }
  }
}
```

- **始终返回 true**，且 discovery 的 `claims_supported` 已包含 `email_verified`（已在线拉取确认）。
- 取到它需要请求 `email` scope（你们的 client 已注册 `openid profile email offline_access`）。
- 语义提醒：这不是「库里有一条该邮箱的验证记录」，而是 MengBot 的断言。自助注册/邮箱验证码登录都证明了邮箱控制权；
  管理员导入的账号虽然也能没有验证就存在，但在拿到 OIDC 会话之前必须有一次该邮箱的口令/验证码流程。
- 因此：**可以据 true 做自动合并**，但建议按下面的顺序：
  1. 先按 `sub` 查 identities；命中就直接登录（邮箱改了也不换人）；
  2. 未命中且 `email_verified=true`，再按小写 email 合并到已有本地账号，记审计；
  3. 未命中且 false/缺失，才新建账号。
- 如果你们要严格语义（比如将来允许用户改邮箱），我们需要在 `users` 表加真实的 `email_verified_at`，而不是常量。

## 二、`sub`（硬前提 2）

- `sub` 就是 `users.id`：`usr_` + `randomBytes(8).toString("hex")`（如 `usr_3e4572ca427dd2f2`）。
- `subject_types_supported = ["public"]`（在线 discovery 确认）：同一个账号对 admin / desktop / memory-eternal-cloud
  三个 client 的 `sub` 完全一致，适合做 `identities.external_id`。
- 稳定性：注册时生成；`on conflict (email) do nothing` 后回查同一行；没有改邮箱/改 id 的接口；管理员导入复用同一行。
  只有删除后重新注册才会换 sub（当前没有自助删号入口）。
- 建议 identities 表：`(provider='mengbot', external_id=sub, email, linked_at)`，并把 `email` 只当「可变的辅助索引」。
  商户身份也随 `openid` 一起下发：`merchant_id / merchant_role / merchant_features`（来自 `merchant_members`，不是 `admin_users`）。

## 三、OTP 端点域名（问题 3）

### 3.1 代码读的是哪个变量

- `verifyMengbotLogin()` 读 **`MEMORY_MENGBOT_BASE_URL`**（`memory-eternal/lib/cloud-auth.js:460-468`），
  你们配的 `MEMORY_MENGBOT_API_BASE` 只被 `verifyMbtToken()`（`:409-415`）和 billing/subscription-sync 使用。
  两条链路共用一把配置、两个变量名，确实是坑。最小修法：`baseUrl: mb.baseUrl || env.MEMORY_MENGBOT_BASE_URL || env.MEMORY_MENGBOT_API_BASE`。

### 3.2 但更要紧的是：这组端点当前没有域名在服务

代码调用的路径是 better-auth 的：

```
POST {base}/api/auth/email-otp/send-verification-otp
POST {base}/api/auth/sign-in/email-otp
GET  {base}/v1/me
```

它们属于仓库里的 **Cloudflare 控制面 Worker**（`cloudflare/control-plane`），wrangler 里配的 custom domain 是
`accounts.mengbot.com.cn`。实际探测（2026-11-19）：

| 域名 | 现状 |
|---|---|
| `accounts.mengbot.com.cn` / `api.mengbot.com.cn` | **无 A 记录**（ICP 期） |
| `accounts.mengbot.com.cn` | 解析到 Cloudflare，但返回的是 **pay/OIDC 服务**：`/health` 为 `{"mode":"manual"}`，`/.well-known/openid-configuration` 为自建 OIDC；OTA 路径 404 |
| `api.mengbot.com.cn` | 只代理 `/api/v1/*`、`/health`、`/api/cloud/desktop/*`、`/files/*`；OTP 路径也是 404 |
| `https://accounts.mengbot.com.cn/api/auth/email-otp/send-verification-otp` | **404** |
| `https://api.mengbot.com.cn/api/auth/email-otp/send-verification-otp` | **404** |

结论：**`api.mengbot.com.cn` 和 `accounts.mengbot.com.cn` 都不是 OTP 的正确地址，因为控制面 Worker 没起在这两个域名上。**
即使把 `MEMORY_MENGBOT_BASE_URL` 配对，也只会得到 404。

### 3.3 现在能跑通的两条路

1. **推荐：直接用 OIDC**（已在线可用）
   - issuer：`https://accounts.mengbot.com.cn`
   - `authorization_endpoint`：`https://accounts.mengbot.com.cn/auth`
   - `token_endpoint`：`https://accounts.mengbot.com.cn/token`
   - `userinfo_endpoint`：`https://accounts.mengbot.com.cn/me`
   - `jwks_uri`：`https://accounts.mengbot.com.cn/jwks`
   - client：`memory-eternal-cloud`，redirect_uri 由 MengBot 侧 `siteUrl("mem", ...)` 生成：
     `https://mem.mengbot.com.cn/memory-eternal/api/cloud/auth/callback` + `http://127.0.0.1:7999/memory-eternal/api/cloud/auth/callback`。
   - 拿到 `sub/email/email_verified/merchant_*`，正好满足 1、2 两条硬前提。

2. **保留 OTP**：把 `cloudflare/control-plane` 部署到一个真实域名（建议 `accounts.mengbot.com.cn` 的
   `/api/auth/*` + `/v1/*` 路由，或单独 `auth.mengbot.com.cn`），再让 memory 侧把
   `MEMORY_MENGBOT_BASE_URL` 指过去。注意它和 pay 的 `/api/auth/email/start|verify` 是两套不同合同：
   pay 返回 `mengbot_session`，不是 `/v1/me` 的 bearer，不能混用。

## 四、Webhook 7 天 0 条（问题 4）

### 4.1 已定位的根因

本机 `mengbot-pg` 的 `webhook_endpoints` 只有一条：

```
name: memory-eternal-cloud
url:  https://mem.mengbot.com.cn/memory-eternal/api/cloud/webhook/mengbot
events: entitlement.updated, subscription.canceled, subscription.expired
enabled: true
last_delivered_at: 2026-11-16T04:27:30Z
last_error: HTTP 404
```

- `mem.mengbot.com.cn` **没有 DNS 解析**；
- 正确的接收方在 `https://mem.mengbot.com.cn`：`GET /memory-eternal/api/cloud/health` 返回 200；
  对 `POST /memory-eternal/api/cloud/webhook/mengbot` 不带签名请求返回 **401**（说明路径存在，只是验签拒绝），
  而错误路径返回 404。
- 端点在 DB 里存在且 enabled，所以 env 的 `MEMORY_WEBHOOK_URL` 为空也不会走 env 回落；**它一直在往错误的域名投递**。

### 4.2 修法

在管理台「外部接入 → Webhook 接收方」把 URL 改成：

```
https://mem.mengbot.com.cn/memory-eternal/api/cloud/webhook/mengbot
```

（以 memory-eternal 实际生产域名为准；本机探测 `.vip` 通、`.com.cn` 不解析。）

然后：
1. 确认两边 `MEMORY_WEBHOOK_SECRET` 一致（memory 侧 `lib/webhook.js` 用它验 `X-MengBot-Signature: t=…,v1=…`）；
2. 点「测试」或 `POST /api/admin/webhook-endpoints/{id}/test`；
3. 看列表里的 `last_error` 清空、`last_delivered_at` 更新，同时 memory 侧日志出现 `[webhook-in]`。

### 4.3 两个协议层注意

- **没有持久化 outbox**：投递失败只重试 `1s/5s/30s` 三次，之后丢弃，只把 `last_error` 记在接收方行上；
  容器日志不打印失败。你们现有的 15 分钟 `subscription-sync` 对账是必要的兜底，别去掉。
- 事件 id 是 `evt_<orderId>_<event>`，接收方按 id 幂等即可。

## 五、退款 / 欠费 / 降级（问题 5）

| 事件 | 当前是否发 | 触发点（代码） |
|---|---|---|
| `entitlement.updated` | ✅ 发 | 支付成功 / 后台确认 / 续费 / 升级（`server.ts` 多处 `queueEntitlementEvent(..., "entitlement.updated")`） |
| `subscription.canceled` | ✅ 只在全额退款时发 | 管理台退款、`/api/v1/orders/{id}/refund`，且 `nextRefunded >= priceFen` |
| `subscription.expired` | ❌ **从不发** | 只有类型定义与测试；没有到期扫描任务 |
| 部分退款 | ❌ 不发 | 只更新 `refundedFen`，套餐仍 active（按剩余有效期） |
| 欠费 / 逾期 / chargeback | ❌ 没有这个概念 | 一次性付款，无自动续费/催收 |

- 报文里 `plan` 在 active 时恒为 `"pro"`（`subscriptions.ts:57-59`），**真实档位看 `tier`**，配额看
  `caps.cards/rpm/vaults`（记忆服务的配额已随报文下发）。
- 自动降级建议：以 `expiresAt` 为准在本地定时降级；或继续用你们已有的
  `GET https://api.mengbot.com.cn/api/v1/accounts/{email}/subscription`（Bearer `mbt_`）对账。
- 如果你们需要「到期」事件来触发降级，我们这边要补一个定时扫描（目前没有），可以排期；在那之前不要只依赖 webhook。

## 六、memoryeternal2@163.com 与 sub-merchant*（问题 6）

### 6.1 现状

本机库里 **没有** `memoryeternal2@163.com`：

- `users`：无
- `admin_users`：只有 `mengbot996@163.com`(ops)、`13048770337@163.com`(super_admin)、`007@mengbot.com.cn`(system_007)
- `merchant_members`：`memory-eternal`→mengbot996、`memory-eternal3`→13048770337、`probe-selfcheck`→probe@example.com

现有商户：`memory-eternal`（owner mengbot996，plan `sub-pro`）、`memory-eternal3`（owner 13048770337，plan `sub-merchant`）。

### 6.2 要让这个账号管 sub-merchant*，需要三步

1. **先有 Cloud 账号**：用 `memoryeternal2@163.com` 在 `https://accounts.mengbot.com.cn/account` 注册/验证码登录
   （或管理员在「账号 → 导入 Cloud 账号」里建）。没有 `users` 行，后面的角色绑不上。
2. **控制台权限**：超级管理员在「管理员」页邀请这个邮箱，角色选「商户」，绑定目标商户
   （`merchant_id` 例如 `memory-eternal3`）。对应 `admin_users.role='merchant'` + `merchant_id`。
3. **OIDC 商户 claims（如果 memory 侧也要看 merchant_*）**：在 `merchant_members` 里加一行
   `(merchant_id, email, role='admin')`。注意 OIDC 的 merchant claims 只读 `merchant_members`，不读 `admin_users`。

### 6.3 这个角色实际能做什么

- 只能进「订阅」板块；列表与操作按 `merchant_id` 强制过滤（`server.ts:4741-4744`、`4786-4795`）。
- 可以给**自己商户**的客户开通/赠期 `sub-merchant*` 以及 `memory_*` 档（`plan.tier` 以 `merchant`/`memory` 开头）。
- **不能**编辑 SKU 定义、价格、订阅页模板（那些映射到 settings/market 资源位，只有 007/超管有）。
- 如果需要「管理所有商户的 sub-merchant 订阅」，那不是 merchant 角色，而是 ops/admin。

### 6.4 只读核对（生产库）

```sql
select id, email, role, merchant_id, disabled from admin_users where lower(email)='memoryeternal2@163.com';
select id, merchant_id, email, role from merchant_members where lower(email)='memoryeternal2@163.com';
select id, name, owner_email, plan_sku, kind, status from merchants;
```

## 七、还需要你们确认/提供

1. memory-eternal 生产域名是否就是 `mem.mengbot.com.cn`（本机探测 `.vip` 通、`.com.cn` 不解析）。
2. 走 OIDC 还是坚持 OTP：走 OIDC 现在就能联调；走 OTP 需要先把控制面 Worker 部署到真实域名。
3. 生产库 `webhook_endpoints` 是否也写着 `.com.cn`（本机是）；是的话改 `.vip` 后点一次「测试」。
4. 是否要我们补：到期扫描（`subscription.expired`）＋ webhook 失败持久化 outbox。
5. `memoryeternal2@163.com` 先注册 Cloud 账号，再告诉我绑定哪个商户 id。
