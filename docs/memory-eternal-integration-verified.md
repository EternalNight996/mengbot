# memory-eternal 商铺接入 —— 端到端验证报告

> 验证时间：2026-11-14 13:26（UTC+8）
> 方式：真实调用线上的 pay / api.mengbot.com.cn / mem.mengbot.com.cn，不依赖任何本地假服务。

## 结论：**六段链路全部打通**

| # | 环节 | 结果 | 证据 |
|---|---|---|---|
| 1 | OIDC 登录跳转 | ✅ | `/cloud/auth/start` → 302 到 `accounts.mengbot.com.cn/auth`（前轮已验） |
| 2 | 商铺跳转页 | ✅ | `GET /subscribe?sku=sub-pro&source=memory-eternal` → **200 / 37,667 B**，页面含 sku 深链与 source 解析 |
| 3 | 下单归因 | ✅ | 建单返回 `note=source:memory-eternal`；非法标识会被改写成 `source:unverified` |
| 4 | 权益下发 | ✅ | 订阅生效后 entitlement 含 `caps`：`cards 10000 / rpm 300 / vaults 1` |
| 5 | webhook 推送 | ✅ | 确认收款后 `webhook_endpoints.last_delivered_at` 更新为 `05:26:52Z`，`last_error` 为空；对方日志同时出现 `POST /cloud/webhook/mengbot` |
| 6 | 主动对账 | ✅ | 用发放的 `mbt_` 调 `GET /api/v1/accounts/{email}/subscription` → 200 |

## 逐项证据

### 2. 跳转页

```
GET https://pay.mengbot.com.cn/subscribe?sku=sub-pro&source=memory-eternal
→ 200, 37667 bytes, 含 params.get('source')
```

### 3. 下单归因（三种情况）

```
source:memory-eternal  → 存储 source:memory-eternal
source:evil-vendor     → 存储 source:unverified
普通备注                → 存储 普通备注
```

### 4. 权益下发（真实订阅账号）

```json
{ "email": "…", "subscription": { "sku": "sub-pro", "daysLeft": 30,
    "bots": 10, "apps": 5, "cards": 10000, "rpm": 300, "vaults": 1, "tier": "pro" },
  "entitlement": { "plan": "pro", "tier": "pro", "status": "active",
    "caps": { "bots": 10, "apps": 5, "seats": 10, "cards": 10000, "rpm": 300, "vaults": 1 } } }
```

### 5. webhook 投递

接收方登记（表 `webhook_endpoints`）：

```
id=wh_41f92d1e562a  enabled=t
url=https://mem.mengbot.com.cn/memory-eternal/api/cloud/webhook/mengbot
events=entitlement.updated,subscription.canceled,subscription.expired
last_delivered_at=2026-11-14 05:26:52.899032+00   last_error=(空)
```

对方接收侧日志：

```
Nov 14 05:26:52 node[...]: [cloud-access] POST /cloud/webhook/mengbot origin=- cors=DENY ua=node
```

> `cors=DENY` 是他们的 CORS 记录字段，webhook 是服务端调用，不影响投递（HTTP 已 200）。

### 6. 对账

```
GET /api/v1/me                                    → 200 scope=client tokenId=tok_8a00…
GET /api/v1/accounts/{email}/subscription         → 200（含 subscription + entitlement）
GET /api/v1/accounts/{email}/entitlement          → 200（别名，返回体一致）
```

## 一个需要跟对方确认的小点

他们日志里有：

```
配额兜底：entitlement 未下发 caps.cards，按 seats(10) × 1000 = 200000 张估算。
（MengBot 承诺后续下发显式 caps.cards，届时本提示自动消失）
```

这条出现在 **free 账号** 的事件上（free 没有 caps，属正常）。现在 pro 的事件里已带 `caps.cards`，
但建议他们把兜底提示限定在「有订阅但缺字段」时才打，否则 free 用户事件会持续刷这条日志。

## 验证用的临时数据

- 建了一笔探针订阅（`probe@example.com`）验证归因与权益，**已删除**（`DELETE 1`）；
- 未改动任何真实账号的套餐；
- 发放给对方的 `mbt_` 仍有效（`tok_8a00b434a54626fb`）。
