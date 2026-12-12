# 客户端（bot）接入 MengBot 订阅 —— 配置说明

> 给客户端开发者：按这份文档配置后，客户端就能订阅、能查权益、能在启动时判断是否到期。

## 一、先理解：客户端订阅要挂在一个"商户"下

MengBot 的订阅主体是**商户**（merchant），不是"某个用户"。
客户端要订阅，需要先有一个商户主体：

| 步骤 | 谁做 | 做什么 |
|---|---|---|
| 1 | 你（或运营） | 打开 `https://pay.mengbot.com.cn/merchant`，登录，用途选「客户端订阅」，创建 |
| 2 | 系统 | 返回 **商户 ID**（如 `acme-client`）+ **服务端凭据** `mbz_…`（只显示一次） |
| 3 | 你 | 把这两项写进客户端配置 |
| 4 | 用户 | 在客户端点「升级」→ 打开订阅页 → 扫码支付 |
| 5 | 系统 | webhook 通知权益变更；客户端也可主动查 |

## 一之二、登录用设备码：**必须由人点一次「允许」**

如果客户端没有浏览器（桌面 Electron、服务器实例、手机跨设备），走的是 OIDC **Device Code Flow（RFC 8628）**：

```
客户端 POST /device/auth           → 拿到 device_code + user_code（如 ABCD-1234）+ verification_uri_complete
客户端展示短码 / 二维码
用户扫码或打开链接 → 浏览器里确认
客户端轮询 POST /token（grant_type=urn:ietf:params:oauth:grant-type:device_code）
```

### 安全约定（2026-11-14 上线）

**浏览器里的确认页必须由人点「允许此应用登录」，即使用户已经登录。**

| 阶段 | 服务端行为 |
|---|---|
| 用户还没点确认 | `POST /token` 返回 `authorization_pending` |
| 用户点了「允许」 | `POST /token` 返回 `access_token`（+ `refresh_token`） |
| 用户点了「取消」 | `POST /token` 返回 `access_denied` |
| 短码过期（10 分钟） | `POST /token` 返回 `expired_token`，需重新发起 |

确认页会显示：**应用名 / 设备 UA / 授权码 / 当前登录账号**，让用户判断是不是自己在操作。

### 客户端要做的

1. 轮询间隔遵守返回的 `interval`（默认 5 秒），收到 `slow_down` 就拉长间隔；
2. 不要把 `authorization_pending` 当成失败弹错误——那是"等用户在浏览器点"；
3. 用户取消（`access_denied`）时给明确提示，而不是"登录失败"；
4. 短码过期后提供「重新生成」按钮。

> 轮询期间**不要**重复调用 `/device/auth` 生成新短码，否则用户手上那个会作废。

## 二、客户端配置

写进客户端的配置文件或环境变量：

```bash
MENGBOT_MERCHANT_ID=acme-client
MENGBOT_MERCHANT_KEY=mbz_xxxxxxxxxxxxxxxx
# 订阅页地址（用户点「升级」时打开）
MENGBOT_SUBSCRIBE_URL=https://pay.mengbot.com.cn/subscribe?view=client&merchant=acme-client
```

> `view=client` 让订阅页只显示客户端档位（单设备 / 多设备），不会和个人套餐混在一起。

## 三、查询权益（服务端调用）

```bash
curl -s https://api.mengbot.com.cn/api/v1/merchants/$MENGBOT_MERCHANT_ID/subscription \
  -H "Authorization: Bearer $MENGBOT_MERCHANT_KEY"
```

成功返回：

```json
{
  "merchantId": "acme-client",
  "merchant": { "id": "acme-client", "name": "Acme Client", "status": "active" },
  "subscription": {
    "sku": "sub-pro", "name": "MengBot 个人 Pro（月付）",
    "activeUntil": "2026-12-14T…", "daysLeft": 30,
    "cards": 10000, "rpm": 300, "vaults": 1, "tier": "pro"
  },
  "entitlement": {
    "plan": "pro", "tier": "pro", "status": "active",
    "expiresAt": 1797226012689, "version": 1, "revision": 1794634012689,
    "caps": { "seats": 10, "cards": 10000, "rpm": 300, "vaults": 1 }
  }
}
```

没有订阅时：

```json
{ "subscription": null, "entitlement": { "plan": "free", "status": "inactive", … } }
```

**判断可用性**：`entitlement.status === "active"` 且 `expiresAt > Date.now()`。

## 四、启动时的校验（建议）

```js
async function checkEntitlement(cfg) {
  const res = await fetch(
    `https://api.mengbot.com.cn/api/v1/merchants/${cfg.merchantId}/subscription`,
    { headers: { authorization: `Bearer ${cfg.merchantKey}` }, signal: AbortSignal.timeout(8000) },
  );
  if (res.status === 401) throw new Error("凭据无效或已轮换，请更新 MENGBOT_MERCHANT_KEY");
  if (!res.ok) return { ok: false, reason: "unreachable" };   // 网络问题不要锁死用户
  const data = await res.json();
  return {
    ok: data.entitlement?.status === "active" && (data.entitlement?.expiresAt ?? 0) > Date.now(),
    plan: data.entitlement?.plan,
    caps: data.entitlement?.caps,
  };
}
```

注意：**网络失败不要直接判为"未订阅"**（离线可用是底线），只在明确返回 `free/inactive` 时降级。

## 五、webhook（可选，实时性更好）

在 MengBot 后台登记接收方后，权益变更会推：

```http
POST <你的地址>
X-MengBot-Signature: t=<unix_ms>,v1=<hex(HMAC_SHA256(secret, "<t>.<body>"))>
X-MengBot-Event: entitlement.updated | subscription.canceled | subscription.expired
X-MengBot-Event-Id: evt_…
```

报文体：

```json
{ "id": "evt_…", "event": "entitlement.updated",
  "account": "owner@example.com", "merchant": "acme-client",
  "plan": "pro", "status": "active", "expiresAt": "2026-12-14T…",
  "version": 1794…, "caps": { "seats": 10, "cards": 10000, "rpm": 300, "vaults": 1 } }
```

按 `id` 幂等、按 `version` 单调覆盖（小版本丢弃）。重试 1s/5s/30s 三次。

## 六、终端用户登录（如果客户端要区分"商户管理员/成员"）

OIDC 的 `id_token` / userinfo 会带：

```json
{ "sub": "usr_…", "email": "boss@acme.com",
  "merchant_id": "acme-client", "merchant_role": "admin",
  "merchant_features": ["accounts", "billing", "quota"] }
```

`member` 的 `merchant_features` 是空数组（只读）。

## 七、常见错误

| 现象 | 原因 | 处理 |
|---|---|---|
| `401 invalid_merchant_key` | 凭据错 / 已轮换 | 到 `/merchant` 重新轮换并把新值写进配置 |
| 订阅页显示个人套餐 | URL 少了 `view=client` | 用 `/subscribe?view=client&merchant=<id>` |
| 付款后权益没变 | webhook 没登记 / 未支付成功 | 用第三节接口主动查；或查后台订单状态 |
| `plan: "free"` 但刚买过 | 买的是别的商户，或订单未确认收款 | 核对 `merchant` 是否一致、后台是否确认收款 |
