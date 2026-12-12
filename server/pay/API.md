# 统一 API（令牌访问）

Base URL: `https://api.mengbot.com.cn/api/v1`

所有请求带：

    Authorization: Bearer <token>

## 令牌

| 环境变量 | 用途 |
|---|---|
| UNIFIED_API_TOKEN | 客户端令牌：创建订单、查询订单、提交已支付 |
| UNIFIED_API_ADMIN_TOKEN | 管理员令牌：列表、确认收款、退款、查询任意订单。**未设置时不会回落客户端令牌**，管理端点直接不可用 |

令牌只存服务器环境变量（pay.env），不入库、不进仓库。

## 端点

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /health | 健康检查（含模式、是否连数据库） |
| GET | /version | 版本与运行环境 |
| POST | /orders | 创建订单：sku、kind、可选 note（备注）、channel；网页路径要求登录会话 |
| GET | /orders/:id | 查询订单状态与解锁码（client 令牌只能查自己创建的订单；admin 可查任意） |
| POST | /orders/:id/claim | 买家提交「我已支付」（同样是创建该订单的令牌） |
| GET | /orders?status=&page=&pageSize= | 订单列表（管理员令牌） |
| GET | /stats | 汇总统计（管理员令牌） |
| POST | /orders/:id/confirm | 确认收款并发码（管理员令牌） |
| POST | /orders/:id/refund | 退款（管理员令牌，可选 priceFen） |
| GET | /accounts/:email/subscription | 账号当前订阅 + entitlement（任意 API 令牌；无订阅返回 null/free） |
| GET | /accounts/:email/entitlement | 同上，Cloud Admin 显式取 entitlement 用 |
| GET | /market/resources | 五类资产的清单地址（公开，无需令牌） |
| GET | /market/plans | 订阅与解锁的价格（公开，无需令牌） |
| GET | /market/overview | 站点历史 / 今日访问量与在线人数（公开，无需令牌） |
| POST | /aggregate/key | **登录会话**鉴权：按账号套餐发网关虚拟钥匙（DeepSeek/千问额度，人民币计价） |
| GET | /aggregate/usage | **登录会话**鉴权：返回 `spendCny / budgetCny / resetAt`（网关 spend 有 30–60s 落库延迟） |
| POST | /aggregate/rotate | **登录会话**鉴权：撤销当前钥匙、版本 +1、发新钥匙（逾期或泄露时用） |

## 聚合额度（聚合网关）

三条端点用**登录会话**（`mbs_` 会话令牌或 httpOnly cookie）鉴权，不认 `mbt_` API 令牌——这把钥匙对应「这个人」的额度。

```
POST /api/v1/aggregate/key
  → 200 { baseUrl: "https://apikey.mengbot.com.cn", model: "mengbot-deepseek-flash",
          key: "sk-mb-…", alias: "mb-…", budgetCny: 30, expiresAt: "…", models: [...] }
  → 401 未登录 · 403 当前套餐不含额度 · 503 网关未配置 · 502 网关不可达

GET  /api/v1/aggregate/usage      → { spendCny, budgetCny, resetAt, version }
POST /api/v1/aggregate/rotate     → 同 /key，version + 1（旧钥匙立即失效）
```

服务端环境变量：

| 变量 | 用途 |
|---|---|
| AGGREGATE_ADMIN_URL | gpt-load 管理地址（如 `http://127.0.0.1:3001` 或隧道 `http://127.0.0.1:14000`），只给服务端 |
| AGGREGATE_AUTH_KEY | gpt-load 管理密钥（`/app/data/auth.key`），只出现在这条链路上 |
| AGGREGATE_GROUP_ID | 客户钥匙挂靠的组 id（TokenHub 组为 `1`） |
| AGGREGATE_KEY_SECRET | 推导钥匙值的服务端密钥；换掉它等于让所有已发钥匙失效 |
| AGGREGATE_PUBLIC_URL | 客户端用的公开地址，默认 `https://apikey.mengbot.com.cn` |
| AGGREGATE_BUDGETS | 可选，覆盖档位额度（人民币），如 `{"pro":30,"max":150}` |
| MB_USD_CNY | 可选，人民币→美元汇率，默认 7.2 |

## 资源清单（公开，无需令牌）

`GET /api/v1/market/resources?region=cn`

客户端先取这一张表，再按每项的 `url` 拉具体清单并解析。换镜像或换域名只改服务端
（`MARKET_PUBLIC_URL`、`PUBLIC_API_URL`），客户端不用发版。

```json
{
  "format": "mengbot.resources",
  "version": 1,
  "generatedAt": "2026-11-10T01:10:00.000Z",
  "region": "cn",
  "resources": [
    { "kind": "teams", "url": "https://api.mengbot.com.cn/api/v1/market/teams", "format": "mengbot.catalog", "files": "https://market.mengbot.com.cn/files" },
    { "kind": "skills", "url": "https://api.mengbot.com.cn/api/v1/market/items?type=skills&pageSize=100&region=cn", "format": "market.items" },
    { "kind": "apps", "url": "…type=apps…", "format": "market.items" },
    { "kind": "mcp", "url": "…type=mcp…", "format": "market.items" },
    { "kind": "staff", "url": "…type=staff…", "format": "market.items" }
  ]
}
```

团队清单的 `files` 是相对路径（`packages/…`、`teams/…`）的根；桌面端只接受
market/api/teams 三个域名的地址，其他域名会被忽略并回退到内置地址。

## 令牌前缀与用途（别混用）

| 前缀 | 是什么 | 谁能用 | 会不会展示给终端用户 |
|---|---|---|---|
| `mbo_` | OIDC **客户端密钥**（服务端 ↔ MengBot 换令牌） | 只给接入方服务端 | 仅「外部接入」创建/轮换弹窗显示一次 |
| `mbt_` | API 令牌（调 `/api/v1`） | 可交给可信第三方 | 「API」页创建时显示一次 |
| `mba_` | 管理员 API 令牌（`scope=admin`） | 仅内部运维 | 「API」页创建时显示一次 |
| `mb_` | 用户登录会话令牌 | 客户端自己 | 客户端本地保存 |

**常见误用**：把 `mbo_` 客户端密钥填进第三方插件的「访问密钥」——它会返回 `invalid_client`/「无法识别的令牌」。
第三方要调 API 请用 `mbt_`。

## 管理后台权限（Casbin RBAC）

- 角色：`super_admin`（超管）、`ops`（运营）、`support`（客服）；
- 登录（主）：`POST /api/admin/login-account` 传 `{ email, password }`，凭据校验走 account 的 `users` 表，授权看 `admin_users`；
- 登录（应急）：`POST /api/admin/login` 传 `{ email, password }`；邮箱留空 = 用 `PAY_ADMIN_PASSWORD` 的应急超管；
- 策略在 `server/pay/permissions.ts`（随代码评审，不落库）；谁持有什么角色在 `admin_users` 表；
- 每条 `/api/admin/*` 请求按（角色, 资源, 读/写）在进入 handler 前统一校验；
- 改角色/禁用不会让已签名的 12 小时会话立刻失效；需要立即全端下线时轮换 `PAY_ADMIN_SECRET`。
- 兄弟控制台单点登录：`GET /api/admin/sso?redirect=<https 白名单地址>`（需已登录的管理员 cookie）返回 302，
  目标地址带 `#sso=<5 分钟签名票>`；提示词商城用同一 `PAY_ADMIN_SECRET` 验票换取本地 token，
  管理员账号只在 `admin_users` 一处维护（白名单：prompt./market./admin.mengbot.com.cn）。

## 官网与客服线索

官网（`apps/www`，www.mengbot.com.cn）是纯静态站，数据只有两个来源，也只需要这两个接口。

### 公开（无需令牌）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/public/site` | 客服邮箱 / 电话 / 微信 / QQ / 工作时间 / 地址 + 顶部公告。未配置时返回内置默认值（客服邮箱 `mengbot996@163.com`，与 README / SPONSOR 一致），不会 500 |
| POST | `/api/public/leads` | 提交咨询线索 |

`POST /api/public/leads` 的 body：

```json
{ "name":"张三", "contact":"13800138000", "contactType":"phone",
  "company":"某某科技", "role":"CTO", "interest":"enterprise",
  "message":"想了解私有部署", "page":"/business.html",
  "source":"baidu", "utm":{"source":"baidu","medium":"cpc"} }
```

- `contact` 必填（3–120 字符）；`contactType` 不传时按内容推断（手机号 / 邮箱 / QQ / 其它）；
  `interest` 取 `personal|team|enterprise|api|partner|other`，其它值回落 `personal`；
  `name` ≤40、`company` ≤80、`role` ≤40、`message` ≤2000，超出截断。
- 请求带 `mengbot_session` Cookie 时自动绑 `user_id` 与 `user_email`——客服在后台能看到「这是注册用户」；
  不带也能提交。
- 蜜罐字段 `hp` 非空：直接返回 200 且不入库（对机器人不回 4xx，避免它换策略）。
- 限流：同 IP 5 次 / 10 分钟、同联系方式 3 次 / 小时，超出返回 429 与 `retryAfter`。
- 成功：`{"ok":true,"id":"ld_…"}`；失败：`{"error":"中文提示","code":"invalid_contact"}`。
- 只存 IP 摘要（`sha256(ip|salt)` 前 16 位），不落明文地址。

### 管理端（`/api/admin/*`，Casbin 资源 `leads` / `site`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/leads?status=&interest=&q=&page=&pageSize=` | 列表 + `counts`（各状态与 all） |
| PATCH | `/api/admin/leads/:id` | `{status?, note?, owner?}`，写审计 |
| DELETE | `/api/admin/leads/:id` | 删除，写审计 |
| GET | `/api/admin/leads/export.csv?status=` | 导出（UTF-8 BOM，Excel 直开，状态与意向写中文） |
| GET | `/api/admin/site` | 读官网配置 |
| PUT | `/api/admin/site` | 写官网配置（`{contacts:{…}, notice}`，只提交改动项即可），写审计 |

角色：`super_admin` / `admin` 读写；`support`（客服）读写线索、只读官网设置；`ops` 只读；`merchant` 无。

### 登录态

`mengbot_session` 默认是 host-only。要让官网认出「已登录」，在统一 API 的环境里设置：

```
MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn
```

设置后 Cookie 带 `Domain=.mengbot.com.cn`（仍是 HttpOnly + SameSite=Lax + Secure），官网同源调用
`GET /api/auth/me` 即可拿到昵称与邮箱；不设置时官网显示未登录，其它功能不受影响。

## 订阅 entitlement（Cloud Admin 用）

`GET /api/v1/accounts/:email/subscription`（别名 `/entitlement`）返回：

```json
{
  "email": "person@example.com",
  "subscription": { "sku": "sub-pro", "name": "MengBot 个人 Pro（月付）", "activeUntil": "2026-12-10T...", "daysLeft": 30, "bots": 10, "apps": 5 },
  "entitlement": { "plan": "pro", "tier": "pro", "status": "active", "expiresAt": 1797000000000, "version": 1, "caps": { "bots": 10, "apps": 5 } }
}
```

- 无订阅：`subscription: null`，`entitlement: { plan: "free", status: "inactive", ... }`；
- `caps.bots/apps` 为 `null` 表示不限（Max）；
- Cloud Admin 创建云机器人/云桌面时按这份 caps 卡，和桌面端本地上限同源。

## 订阅页价格

`GET /api/v1/market/plans` 返回订阅与解锁价格的唯一来源（来自 contracts），订阅页启动时拉取并回填价格；
下架某个 SKU 只需从合同里移除，页面会隐藏对应卡片。

邮箱验证码 `POST /api/auth/email/start` 成功返回 `resendAfter: 60`；触发限流时返回 429 与
`retryAfter`（秒），前端按这个值倒计时，重开页面也不会绕过去。

冷却按邮箱算，且以 `email_codes.created_at` 为准：同一邮箱 60 秒内再请求直接 429，与 IP、浏览器、
刷新次数无关；另有同一邮箱 10 次/小时、同一 IP+邮箱 5 次/10 分钟两道总量限制。

`POST /api/auth/register` 现在必须带 `code`（8 位邮箱验证码）。服务端与登录、改密共用同一套校验
（存在、未过期、未超过 5 次尝试、哈希一致），校验通过即消费该验证码，因此注册无法绕过邮箱验证。

## 站点数据

`GET /api/v1/market/overview` 供资产中枢右栏使用，公开、无需令牌。页面每次加载读一次，**不轮询**；
答案由 cloud-api 代理 Umami 聚合（30 秒缓存）：

    { "pageviews": { "total": 12876, "today": 342 },
      "visitors": { "total": 5120, "today": 210 },
      "online": 7,
      "generatedAt": "2026-11-10T10:30:00.000Z" }

- `pageviews`：页面浏览量，`today` 按中国时区（Asia/Shanghai）切日；`visitors` 为同一时间窗的去重访客；
- `online`：**最近 10 分钟有访问的访客数**（Umami 同一时间窗的 `visitors`），读不到时为 `null`；
- 需要服务端配置 `UMAMI_URL` / `UMAMI_API_KEY`（或账号密码）/ `UMAMI_WEBSITE_ID`，未配置返回 503，页面保留「—」；
- 站点数据读的是**市场自己的 Umami 站点**：配置 `UMAMI_MARKET_WEBSITE_ID`（与页面 tracker 的 `data-website-id` 一致）时用它，否则回落到 `UMAMI_WEBSITE_ID`；管理端「行为分析」始终用 `UMAMI_WEBSITE_ID`（桌面端站点）；
- 与 `/market/events` 一样走公开限流（按来源地址），不做鉴权。

## 数据库与静态文件同步

- 启动时（数据指纹变化时）把五类资产写入 `market_resources`，把 `files/` 写入 `market_files`（path / bytes / sha256）；
- `GET /api/v1/market/items` 优先读数据库，数据库没有时回退 JSON 文件；
- 团队 / 工作流条目带 `members`（最多 4 人：`name / avatar（绝对 https）/ emoji / color`），客户端的卡片据此画叠层头像；
  单人、技能与应用不返回该字段。
- `GET /files/*` 由 API 直接提供同一份客户端文件（catalog、packages、teams），与数据库记录同一次构建；
- `GET /api/v1/market/status` 返回已同步的各类条数、文件数/字节数和同步时间，部署后可直接核对。

## 上下架与推荐（发布状态）

后台「市场 → 条目」的一次改动要同时到达三个地方：API、静态站 `market.mengbot.com.cn`、客户端的模板 / 应用库。
这三处读的是同一份状态，路径如下：

1. **状态只存一处**：`market_overrides`（Postgres 的 `kv`；自建无库时写 `MARKET_OVERRIDES_FILE`，默认 `/data/market-overrides.json`）。
   每条记为 `{ hidden, featured, title?, summary?, tags? }`，键是 `类型:id`（`teams:seo-growth`）。
2. **API / 客户端立即生效**：`/api/v1/market/items`、`/items/:type/:id`、`/teams?format=catalog` 都过 `marketStore.items`，
   `hidden` 的条目直接不返回（详情 404），`featured` 的条目排在最前；`POST /api/v1/market/events` 拒收已下架条目的浏览 / 点赞。
   客户端的面板有一次 60 秒的内存缓存（`market-templates.ts` / `market-apps.ts`），所以下架最迟 1 分钟内从面板消失。
3. **静态站按同一份状态构建**：每次保存都会写一份快照到 `MARKET_OVERRIDES_SNAPSHOT`（默认与 overrides 文件同目录的
   `overrides.json`），站点构建 `apps/market/scripts/build.mjs` 读它：
   - `hidden`：不生成列表 / 详情页，不进搜索索引与 sitemap，`files/catalog.json`、`files/teams/<slug>/`、
     `files/packages/zh/<id>.md` 与 `data/apps.json` 里也一并去掉（旧页面在发布时随目录清空删除）；
   - `featured`：首页多一个「推荐」区块，并排在每个列表最前；客户端的模板面板同样按推荐优先排序。
4. **自动发布**：配置 `MARKET_REBUILD_CMD` 后，保存状态 `MARKET_SYNC_DELAY_MS`（默认 1500ms）后自动跑一次构建，构建进程带
   `MARKET_OVERRIDES_FILE` 指向刚写的快照；没有配置时状态照常对 API / 客户端生效，管理端看板显示「站点待发布」，
   由站点主机上的 timer 执行 `deploy/market-rebuild.sh`（每 30 秒比对指纹，变了才构建；构建方通过
   `GET /api/market-site/overrides` 取状态，成功后 `POST /api/market-site/site` 回填结果）。
5. **站点可能不在本机**：静态站跑在别的机器上时，用 `MARKET_SITE_TOKEN` 保护的两个端点对接（不带会话 cookie，
   前缀刻意不是 `/api/admin`）：
   - `GET /api/market-site/overrides` → 当前发布状态 `{ format, version, at, items }`，构建方读它；
   - `POST /api/market-site/site` → 构建结果 `{ "ok": true, "output": "…", "at": "…" }`，服务端写进发布状态，
     看板据此显示「站点已同步 / 待发布」。请求头都是 `x-market-site-token: $MARKET_SITE_TOKEN`。
6. **管理端看得见结果**：`GET /api/admin/market/overview` 每类返回 `total / live / hidden / featured`，并带
   `site`（上一次发布的时间、成功与否、输出摘要）、`publishAt`（状态最后修改时间）与 `pending`（站点是否落后于状态）；
   `POST /api/admin/market/rebuild` 与自动发布走同一条路径（先写快照再构建），失败时返回 400 与构建输出。

## 提示词商城（管理台内置代理）

商城（prompt-mall）只存内容与文件，管理动作全部收在 `admin.mengbot.com.cn` 的「市场 → 提示词商城」面板：
pay 用同一个门禁（资源 `promptmall`）放行，再带着 60 秒服务票转发给商城内网接口。

| 方法 | 路径 | 上游 | 说明 |
|---|---|---|---|
| GET | `/api/admin/promptmall/items?status=&q=&page=&pageSize=` | `GET /api/admin/projects` | 列表。`status` 取 `all/pending/published/offline/rejected`，`page` 默认 1、`pageSize` 默认 20（收敛到 1–100）；`q`、分页**原样透传给商城**，代理不再本地过滤 |
| GET | `/api/admin/promptmall/overview` | `GET /api/admin/stats` | `{ pending, published, offline, rejected, featured, users, today }` |
| POST | `/api/admin/promptmall/projects/:id/review` | `POST /api/admin/projects/:id/review` | `{ decision:'approve'\|'reject', note }`；`reject` 必须带 `note`（否则 pay 直接 400），通过时 note 忽略 |
| POST | `/api/admin/promptmall/projects/:id/status` | `POST …/status` | `{ status:'published'\|'offline' }`，其它值 400 |
| POST | `/api/admin/promptmall/projects/:id/featured` | `POST …/featured` | `{ featured: true\|false }`，转发时强制成布尔（商城只收布尔） |
| POST | `/api/admin/promptmall/projects/:id/version` | `POST …/version` | `{ version }`，长度与字符集由商城校验（≤24 字符） |
| GET | `/api/admin/promptmall/audit?limit=50&type=` | `GET /api/admin/audit` | 商城自己的审核记录（新的在前），`limit` 1–200；`type=project\|login` 可选（其它值丢弃，不传=全部）。事件类型：`project.pending/published/rejected/offline/featured/version/updated` |

- **鉴权**：与其他 `/api/admin/*` 一致（Cookie 会话 / 管理员令牌），按资源 `promptmall` 校验读写；转发时另签 `x-promptmall-service` 服务票（HMAC-SHA256，60 秒，带操作人邮箱），商城侧再校验一次（双闸）。
- **返回**：`items` 每行在 `projectView` 基础上多一个 `previewUrl`——代理把商城的站内相对路径（`/demos/xxx/`）补成绝对地址，域名取 `PROMPT_MALL_SITE`（默认 `https://prompt.mengbot.com.cn`）。列表整体返回 `{ items, total, page, pageSize }`；商城未返回 `total` 时回退成当前页条数。
- **错误**：商城的 4xx/5xx（含中文提示与 `code`）原样透传；连不上或回包不是 JSON 统一 `502 {"error":"提示词商城不可达：…"}`；请求体不是 JSON 对象 `400`。
- **留痕**：四个写操作成功后 pay 侧写一条审计（`promptmall.review / .status / .featured / .version`，target_type=`project`），商城侧另记自己的 audit.log。
- **通道**：`PROMPT_MALL_API`（默认 `http://172.19.0.1:8791`，nginx 只放行 pay 容器）、`PROMPT_MALL_TICKET_TTL_MS`、`PROMPT_MALL_SITE`。

## 示例

    curl -H "Authorization: Bearer $TOKEN" \
      -H "content-type: application/json" \
      -d '{"sku":"extend-v1","phone":"13800138000"}' \
      https://api.mengbot.com.cn/api/v1/orders

## 限流

- 默认客户端令牌：每令牌 + IP 每分钟 300 次
- 默认管理员令牌：每令牌 + IP 每分钟 1200 次
- 创建令牌时可单独填写「每分钟上限」，覆盖默认值
- 超限返回 429，提示稍后重试
- 可用环境变量 `API_RATE_CLIENT` / `API_RATE_ADMIN` 调整默认值

## 订阅下单（页面接口）

订阅只卖给已登录的账号，页面 `/subscribe` 走的就是这条流程：

1. 先用邮箱验证码或密码登录，拿到会话令牌（`Bearer`）
2. 选好方案：`sub-personal` / `sub-pro` / `sub-max`
3. 带令牌调用 `POST /api/order`，body `{ "sku": "sub-pro", "kind": "subscription" }`

   > **来源归因**：如果用户是从第三方跳过来的（例如 `/subscribe?sku=sub-pro&source=memory-eternal`），
   > 页面会把 `source:memory-eternal` 写进订单 `note`；管理台订单列表的「来源」列会解析并展示这个值。
   > 第三方也可以自己传 `note`（≤120 字符），约定同样用 `source:<标识>` 前缀。
   > **归因白名单**：只有已登记的标识会被原样保留（当前：`memory-eternal`，可用环境变量
   > `ORDER_SOURCE_ALLOWLIST` 追加，逗号分隔）；未登记的会被改写成 `source:unverified`，既保留线索又不污染来源列。
4. 返回订单与收款码（`qrWechat` / `qrAlipay`，XorPay 模式为 `qrImage`），直接扫码支付
5. 订单挂在令牌对应的账号上，付款确认后由客服开通

未登录调用订阅下单返回 `401 {"error":"订阅前请先登录账号。"}`。
买断解锁仍可不登录下单，填手机号或邮箱即可。

## 账号（云端与 API 共用）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | /api/auth/email/start | 发送 8 位邮箱验证码（需开启邮件通知） |
| POST | /api/auth/email/verify | 验证码登录，不存在则自动注册 |
| POST | /api/auth/register | 邮箱 + 密码 + 邮箱验证码注册，返回会话令牌 |
| POST | /api/auth/login | 登录，返回会话令牌 |
| GET | /api/auth/me | 当前账号（Bearer 会话令牌） |
| GET | /api/auth/plan | 当前账号的套餐、额度、订阅与订单 |
| POST | /api/auth/logout | 退出并吊销当前会话 |
| GET | /api/auth/password | 当前账号是否已设置登录密码（需登录） |
| POST | /api/auth/password | 设置或修改密码（需登录） |

- `GET /api/auth/password` 返回 `{ hasPassword, passwordLoginEnabled }`；账号页据此显示「设置密码」或「修改密码」
- `POST /api/auth/password` 传 `{ newPassword }`：`hasPassword` 为 false（从未在本页设置过，含历史账号、
  验证码自动注册与导入的 Cloud 账号）时，已登录会话即可设置首个密码，会覆盖历史密码；
  `hasPassword` 为真时必须再传 `oldPassword`，校验通过才改，且新密码不能与当前密码相同。
  设置成功会打开该账号的密码登录（`password_login_enabled` 置回 true），吊销其它网页会话与桌面设备令牌，并给当前浏览器换发令牌
- 已设置过密码但忘记的账号，走登录页的「忘记密码」（`POST /api/auth/password/reset`，邮箱验证码 + 新密码）

- `/api/auth/plan` 的 `subscription` 是当前有效的月付订阅：由该账号已支付的订阅订单推导（每月 30 天，提前续费顺延，全额退款的那一单不计），不需要人工勾选
- 密码使用 scrypt 加盐哈希，数据库不存明文
- 会话有效期 30 天，退出即吊销
- 登录每分钟每 IP 限 20 次
- 云端登录页：https://cloud.mengbot.com.cn/account

## Cloud Admin 接入订阅（桌面端权益）

桌面端的套餐/额度由 Cloud Admin 组装（`/api/cloud/desktop/*` 的 `entitlement`）。月付订阅存在 pay 的订单里，
Cloud Admin 用下面这个接口取，不要自己再算一遍：

```
GET /api/v1/accounts/<email>/subscription
Authorization: Bearer <API 令牌>
```

返回：

```json
{
  "email": "you@example.com",
  "subscription": {
    "sku": "sub-pro",
    "name": "MengBot 个人 Pro（月付）",
    "activeUntil": "2026-12-09T00:00:00.000Z",
    "daysLeft": 30,
    "bots": 10,
    "apps": 5
  }
}
```

无有效订阅时 `subscription` 为 `null`。把 `bots/apps` 与解锁码的 caps 取较大值，并带 `activeUntil` 过期即可；
桌面端 UI 需要把该字段加进 `CloudAccountState` 才会显示。

## 在管理后台管理令牌

打开 admin 后台左侧「API」页：

- 填写名称、选择权限（客户端 / 管理员），点「生成令牌」
- 令牌只显示一次，请立即复制保存
- 列表显示状态、最近使用时间，可随时吊销
- 吊销后立即失效（下次请求返回 401）

令牌以 SHA-256 哈希存数据库，后台看不到明文。

## 商户自助注册与审核

> 2026-11-19 起自助接入**默认暂停**（`MERCHANT_SELF_SERVICE=off`）：`/merchant` 显示暂停页，
> `/api/merchant/register|claim|rotate` 返回 403 `merchant_self_service_paused`。
> 已有商户的只读订阅接口（`/api/v1/merchants/...`）保留；设 `MERCHANT_SELF_SERVICE=on` 可恢复。
> 下文的“待审核 → 领取”流程仅在恢复后生效。

自助注册不再立即发凭据：

- `POST /api/merchant/register`（需 MengBot 账号登录）→ `{ ok, pending: true, id, name, planSku, kind }`；
  不返回 `credential`，不写 `merchant_members`，OIDC 也不会带出未审核商户的 claims。
- 管理员在后台「订阅与商户 → 待审核商户」通过 / 拒绝；申请与结果都会发通知（`opsAlert` + 站内弹窗）。
- 审核接口：`POST /api/admin/merchants/{id}/review`，body `{ "decision": "approved" | "rejected" }`；
  只有能进「订阅与商户」的管理员可调。
- 通过后商户本人登录页面点「领取凭据」：`POST /api/merchant/claim`（可带 `{ merchantId }`），
  返回一次 `credential`；已领取再调返回 409，轮换仍走 `/api/merchant/rotate`。

## 当前部署位置

- API 进程：香港 mengbot-pay
- 数据库：百度云 PostgreSQL（SSH 隧道）
- 下一步可把 API 进程迁到百度，香港只做 HTTPS 入口；迁移时只需改入口地址，令牌不变

