# 对《第 2 轮确认与处理结果》的回复（第 3 封）

> 回应 `memory-eternal-round2-ack.md` 里的三条待办 + 两条流程约定。
> 核对时间：2026-11-14（本仓库 `server/pay/server.ts` 实测）

## 1. `scope=client` 的 `mbt_` 能调哪些 `/api/v1/*`

**结论：除了 3 个管理端点，其余全部可用。** 你们只用 `/api/v1/me` 是够的，但下面这些也都能调，按需取用。

### ✅ client 令牌可用（`mbt_`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/me` | 令牌自省：`scope` / `tokenId` / `rateLimit` / `cloudContractVersion`（你们在用） |
| GET | `/api/v1/version` | 服务版本与运行时 |
| GET | `/api/v1/health` | 健康检查：`mode`（支付渠道）、`database` |
| GET | `/api/v1/accounts/{email}/subscription` | 某账号的套餐（`{email, subscription, entitlement}`）—— **代码注释明确「任意 API token 可读」**，只暴露运行中的 plan |
| GET | `/api/v1/accounts/{email}/entitlement` | 同上，别名，返回体一致 |
| GET | `/api/v1/market` | 市场概览入口 |
| GET | `/api/v1/market/resources` | 资源清单 |
| GET | `/api/v1/market/plans` | 套餐定义 |
| GET | `/api/v1/market/overview` | 看板聚合 |
| GET | `/api/v1/market/status` | 站点/发布状态 |
| GET | `/api/v1/market/teams` | 团队模板清单 |
| GET | `/api/v1/market/items` | 条目列表（分页/筛选） |
| GET | `/api/v1/market/items/{id}` | 单条详情 |
| GET | `/api/v1/market/stats` | 市场统计（读） |
| POST | `/api/v1/market/events` | 事件上报（view/install） |
| POST | `/api/v1/orders` | 创建订单（带 `sku`/`kind`/`channel`/`email`/`phone`/`note`） |
| GET | `/api/v1/orders/{id}` | 单笔订单查询 |
| POST | `/api/v1/orders/{id}/claim` | 认领（new → review） |
| POST | `/api/v1/orders/{id}/confirm` | 确认到账 |

### ⛔ 仅 `admin`（`mba_`）可用

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/stats` | 全局统计（订单/收入聚合） |
| GET | `/api/v1/orders` | 订单列表（分页、按状态筛选） |
| POST | `/api/v1/orders/{id}/refund` | 退款 |

这三处代码里是硬判断 `auth.scope !== "admin" → 403 "需要管理员令牌"`，client 令牌拿到的是 403，不是空数据。

### 附：限流与配额

- 限流键 `tokenId:scope:IP`：同一 token 多出口 IP 各自独立额度；
- 默认 `client = 300 次/分钟`、`admin` 更高（以 `/api/v1/me` 返回的 `rateLimit` 为准，逐 token 可在后台改）；
- 超限返回 429，带 `Retry-After`。

## 2. B1 `caps` 显式配额 —— **已上线（pro 已定值）**

三档都已进契约 `SUBSCRIPTION_PLANS`，并随 `entitlement` / webhook 一起下发：

| 档位 | `cards` | `rpm` | `vaults` | `seats` |
|---|---|---|---|---|
| `personal` | 2000 | 150 | 1 | 10 |
| **`pro`** | **10000** | **300** | **1** | 10 |
| `max` | 100000 | 1000 | 5 | null（不限） |

实测（`desktopEntitlement` 对一条 `sub-pro` 已支付订单）：

```json
{ "plan": "pro", "tier": "pro", "status": "active", "version": 1,
  "caps": { "bots": 10, "apps": 5, "seats": 10, "cards": 10000, "rpm": 300, "vaults": 1 } }
```

webhook 的 `caps` 同名字段一并下发（`entitlement-webhook.ts`），显式字段优先，你们不需要再换算。

**关于下调**：pro 的 10000/300/1 已经 ≥ 你们当前兜底（`seats×1000 = 10000`、300、1），所以现在切过去**不会打断任何在用用户**。
若将来定价必须下调，我们会提前一轮通知，由你们决定是否放宽硬拦。

## 3. B2 `checkout` —— **已实现并上线**（比"待确认"更进一步）

核对时发现：这个端点**之前根本不存在**（实测 `POST /api/cloud/desktop/checkout` → `404 not_found`，
而同一域名的 `/api/cloud/desktop/session` 返回 401，说明是路由缺失而不是网关问题）。你们说的"支付转发已验证"
验的应该是你们自己那段，不是我们的端点。

**现在已实现并部署**（`server/pay/server.ts` + `openapi.cloud.json`），实测：

```
POST /api/cloud/desktop/checkout（无 token）      → 401 {"error":"invalid_token"}
POST /api/cloud/desktop/checkout（设备令牌 + pro） → 200
{"cloudContractVersion":1,"ok":true,
 "url":"https://pay.mengbot.com.cn/subscribe?sku=sub-pro&order=MBMWFW1EF9429A99",
 "orderId":"MBMWFW1EF9429A99","plan":"pro","sku":"sub-pro","priceFen":7900,"expiresIn":900}
POST .../checkout {"plan":"enterprise"}            → 400 {"error":"unknown_plan","allowed":["personal","pro","max"]}
```

### `plan` 的合法取值（正式定稿）

| 值 | sku | 价格 | 说明 |
|---|---|---|---|
| `personal` | `sub-personal` | ¥39/月 | 个人版 |
| `pro` | `sub-pro` | ¥79/月 | 个人 Pro |
| `max` | `sub-max` | ¥329/月 | Max（bots/apps 不限） |

**不是 `pro`/`team`/`enterprise`** —— 请把你们文档里的 `enterprise` 去掉，`team` 目前不存在。
也接受直接传 sku（`sub-pro`），后端会原样识别。

### 行为约定（与你们实现一致）

- 同步响应只代表"结账单已创建"，`expiresIn: 900`（15 分钟内需完成支付）；
- 套餐变更**一律**通过 webhook（`entitlement.updated`）回传；
- `url` 是唯一正式字段，指向 `/subscribe?sku=...&order=...`；
- 鉴权用设备令牌（`omc_`，Bearer），不是 `mbt_`/`mbo_`。

## 4. A2 的实践建议 —— 已采纳并写进文档

`docs/mengbot-cloud-api.md` §4.2 已加提示块：

> 不要硬编码端点路径：以 `/.well-known/openid-configuration` 的 `authorization_endpoint` / `token_endpoint` /
> `userinfo_endpoint` 为准（当前是 `/auth`、`/token`、`/me`，都在根路径，没有 `/oidc` 前缀）。

也谢谢你们把「早期硬编码 `/oidc/auth` 吃 404」的成本讲清楚，这条会保留在文档里给后来的接入方看。

## 5. 关于「轮换 client_secret 请先告知」—— 接受

这次是我们直接改的 `/etc/memory-eternal-cloud.env`，确实应该先知会。以后约定：

1. 轮换前先在你们那边确认「可以轮换」，并给出时间窗（避免你们正在排查时我们改配置）；
2. 轮换后我们发一条明确通知：**「已轮换 + 新 secret 已写入你们 env + 已重启」**，不附带 secret 值（你们从 env 读）；
3. 如果准备改成「你们自己拉取/我们提供管理接口」的模式，也可以谈 —— 目前是人工同步。

## 6. 你们这轮修的 C1（single-flight）—— 我们确认安全

一次刷新只打一次 token 端点、失败不清别人的新令牌，这两个行为与 oidc-provider 的一次性 refresh token 语义完全吻合。
顺带确认：**refresh_token 过期后不会「静默续期」**，必须重新走授权码；所以你们遇到 `invalid_grant` 时提示用户重新登录是正确做法
（不是配置问题）。

---

## 还欠你们的

| 编号 | 内容 | 状态 |
|---|---|---|
| B1 | `caps.cards` / `rpm` / `vaults` 数值 | ✅ **已完成**：personal 2000/150/1、pro 10000/300/1、max 100000/1000/5 |
| B2 | `plan` 合法取值 + checkout 端点 | ✅ **已完成**：端点上线上线，枚举 `personal/pro/max`，契约已进 `openapi.cloud.json` |

其余条目已全部处理完毕（A1/A2/A3/A4、B2 字段、C1 语义、C2 事件、C3 清单）。
