> 说明：本文中 `<gateway-ip>` 为地址占位符，实际地址见私有运维手册。

# apikey 账号与余额（国内版）

点数余额：**1 点 = ¥0.01**，内部一律按「微点」整数存（1 点 = 10 000 微点），避免浮点误差。
身份来自 OIDC 的 `sub`（口令不在本服务）；钱只有账本一个真相；gpt-load 是执行器。

## 表

| 表 | 作用 |
|---|---|
| `users` | oidc_sub / email / kyc_level / status |
| `accounts` | 余额缓存（`balance_micro`），每次写入后必须等于账本之和 |
| `ledger` | 只追加：`topup / spend / refund / grant`，`idem_key` 唯一防重复 |
| `api_keys` | 与 gpt-load AccessKey 的映射 + 上次结算成本 |
| `topups` | 充值单（支付回调幂等） |
| `settlements` | 每次结算的窗口与金额，供对账 |

## 接口

```
POST /api/topup/confirm     支付回调（HMAC-SHA256，X-Signature），幂等
POST /api/admin/user        建用户（OIDC 回调或手工）
POST /api/admin/topup       手工/充值入账 { userId, points, ref }
POST /api/admin/grant       赠送额度 { userId, points, ref }
POST /api/admin/refund      退款（受 refundableMicro 约束）
POST /api/admin/settle      立即结算一次
GET  /api/balance?userId=   余额（点）
GET  /api/ledger?userId=    流水
```

管理接口用 `x-admin-token`；支付回调用 `PAY_WEBHOOK_SECRET` 验签。

## 结算口径

gpt-load 已经算好每把 AccessKey 的累计成本（纳美元，`estimated_cost_nano_usd`）：

```
点数 = 纳美元/1e9 × 7.2(汇率) ÷ 0.01(点单价) = 纳美元 × 7.2e-7
```

每小时取「与上次的差值」扣费，然后把余额折算成美元写回 AccessKey 的
`cost_limit_rules.total`——余额见底时网关直接拒请求，账本再慢慢补记也不会超支。

## 退款规则

```
可退 = min( 余额 − 未消费的赠送额度 , 累计充值 − 已退 )
```

即：**赠送不退、已消费不退、只能原路退**（原路退款由支付通道执行，本服务只记账）。

## 会员中心 2.0（2026-11-21）

页面 `/account` 改成静态文件 `brand/member.html`（品牌代理读取 `MEMBER_FILE`）：

- 三个套餐卡片可点，选中高亮，下单时卡片显示「下单中…」、按钮置灰；
- 自定义金额输入 **实时换算**（¥50 → 5000 梦币）；
- 下单后弹出收款码 + 15 分钟倒计时 + 「我已完成支付」「关闭」；
- 点「我已完成支付」→ `POST /api/me/topup/:id/claim` → 入账并刷新余额/流水；
- 密钥区、流水区都有加载态与失败重试。

### 个人收款的对账口径

pay 的「卖家确认」需要管理员会话，服务端拿不到，所以 claim 以买家点击为准入账（记 `ref=订单号`），
同时尽力调 `/api/admin/confirm`（失败只记日志）。这类订单没有真实支付流水，
退款需管理员显式传 `manual:true`，只记账本并提示「人工微信原路转账」。

实测：

```
POST /api/me/topup/:id/claim → {"status":"paid","points":5000}，余额 500 → 5500
POST /api/admin/refund {fen:100, manual:true} → 200，余额 5500 → 5400，
   manual:[{orderId, fen:100}]，note:"这些订单需人工微信原路转账"
```

## 充值（2026-11-21）

会员中心支持固定包 + 自定义金额，全部走 MengBot pay 的扫码支付：

| 入口 | 下单 SKU | 到账 |
|---|---|---|
| ¥30 / ¥100 / ¥300 | `credit-2k / 7k / 22k` | 3000 / 10000 / 30000 梦币 |
| 自定义 ¥1–¥5000 | `credit-x<分>`（本次新增） | 1 梦币 = 1 分 |

pay 侧新增：`createOrder` 允许 `kind=credit` 且 SKU 形如 `credit-x3000`（¥30），价格直接取分值。
**注意**：生产 pay 现在跑的是 TS 源码（`node --experimental-strip-types server/pay/server.ts`），
不再是旧的 `server.js` 打包产物；回滚方式是回到 `/opt/mengbot/pay` 重新
`node --env-file=.env --experimental-require-module server.js`。

实测：

```
POST pay /api/v1/orders {kind:credit, sku:"credit-x5000"} → priceFen=5000，返回收款码
POST /api/me/topup {fen:5000} → order=… points=5000 qr=true
```

## 退款（2026-11-21）

`POST /api/admin/refund { userId, fen }`（管理令牌）：

1. 先按账本算「可退额度」（只退自充、未消费；赠送不退）；
2. 按充值时间顺序找 `topups` 里已支付未退完的订单，逐笔调 pay 的
   `POST /api/v1/orders/:id/refund { priceFen }`（管理员令牌，原路退回）；
3. 全部成功后才写 `ledger(kind=refund)` 并同步网关限额；任何一笔失败即中止、不改账。

实测（未充值只有赠送的用户）：`refund 100 分` → `400 {"error":"可退 0 梦币，超过上限"}`，
说明「赠送不退」的约束在生效。真实原路退要在有已支付订单后验证。

## 会员中心与自助钥匙（2026-11-21）

登录后落到 `/account`（品牌代理渲染），提供：

| 接口 | 作用 |
|---|---|
| `GET /api/me/balance` | 当前梦币余额 |
| `GET /api/me/ledger` | 最近流水 |
| `GET /api/me/key` | 是否已有钥匙（只回 masked） |
| `POST /api/me/key` | 创建 AccessKey（明文只返回一次），额度=当前余额 |
| `DELETE /api/me/key` | 撤销（网关同步删除） |

全部只认 `mb_user` 会话（MengBot 登录），不认管理令牌。

实测：`POST /api/me/key` → `sk-gl-…`，用它调 `/v1/chat/completions` 返回 200 真实回答；
撤销后网关侧同步删除。

## 登录：MengBot 当 OIDC IdP（2026-11-21）

MengBot 的 pay 服务本来就跑着 `oidc-provider`（issuer `https://accounts.mengbot.com.cn`），apikey 只需注册成客户端：

| 项 | 值 |
|---|---|
| client_id | `mengbot-api-11f266` |
| redirect_uri | `https://apikey.mengbot.com.cn/sso/callback` |
| 授权端点 | `https://accounts.mengbot.com.cn/auth`（PKCE S256 + state） |
| 令牌 / 用户 | `https://accounts.mengbot.com.cn/token`、`/me` |

apikey 侧实现（`server.mjs`）：

```
GET /sso/login     → 生成 verifier/state，302 到 IdP
GET /sso/callback  → 换 token → /me → 建影子用户 → 首登送 500 梦币 → 发 mb_user 会话
GET /sso/me        → 当前用户
GET /sso/logout    → 清会话
```

公网入口已通：`https://apikey.mengbot.com.cn/sso/login` → 302 到 MengBot 授权页（实测 Location 正确带 client_id / PKCE / state）。

首登赠送用 `idem_key = welcome:<sub>` 做幂等，重复登录不会重复送。

## 已部署（2026-11-21）

| 项 | 值 |
|---|---|
| 主机 | <gateway-ip>（与 gpt-load 同机） |
| 数据库 | 复用容器 `mengbot-pg`，库名 `apikey`（127.0.0.1:5432） |
| 服务 | systemd `apikey-account`，`172.17.0.1:17900`，代码在 `/opt/aggregate/account` |
| 密钥 | `/opt/aggregate/account/.env`（600）：`ACCOUNT_ADMIN_TOKEN`、`PAY_WEBHOOK_SECRET` |
| 结算 | 每小时；赠送到期检查每天一次（30 天） |

实测（真机）：

```
grant 500 梦币        → balance 500
settle                → spend -0.4425（按 gpt-load 累计成本增量）
balance               → 499.5575
网关 key 3 的限额       → total 0.6938 USD（= 499.56 点 ≈ ¥4.9956）
40 天前的 500 赠送      → expire-grants 收回，balance 归 0
```

**梦币**：对外叫法，1 梦币 = ¥0.01；内部仍是「微点」整数。新用户赠送 500 梦币（¥5），30 天有效。

## 运行

```bash
psql "$DATABASE_URL" -f schema.sql
ACCOUNT_ADMIN_TOKEN=... PAY_WEBHOOK_SECRET=... GPTLOAD_AUTH=... \
DATABASE_URL=postgres://... node server.mjs
```

## 测试

```bash
node --test ledger.test.mjs     # 7 项：点数换算、余额、退款上限、结算增量
```

## 与 memory-eternal-cloud 的关系

这层只做「账号影子表 + 账本 + 结算」，不碰 OIDC 协议细节；接 OIDC 时把
`/api/admin/user` 换成回调即可。将来并入 memory-eternal-cloud 时，表结构可原样带过去。
