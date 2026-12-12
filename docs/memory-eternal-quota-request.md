# memory-eternal：把 `caps.vaults` 与 `caps.rpm` 真正执行起来

> 2026-11-14 · 来自 MengBot 侧
> 背景：订阅页已经把「记忆库 N 个」「每分钟 N 次调用」写成付费承诺，但你们的服务端目前只校验了 `caps.cards`。

## 一、现状核对

我在你们的 `/opt/memory-eternal-cloud` 里查过：

| 字段 | 我们下发 | 你们是否执行 | 证据 |
|---|---|---|---|
| `caps.cards` | ✅ | ✅ 已执行 | `lib/quota.js` 有 `配额兜底：plan 未下发 caps.cards`，并按 `seats × 常数` 折算 |
| `caps.vaults` | ✅ | ❌ 没读到 | `grep -rn "caps.vaults" lib src` 无结果 |
| `caps.rpm` | ✅ | ❌ 没读到 | 同上 |

同时确认你们**有多库实现**（这块没问题）：

```
GET  /api/vaults              枚举所有记忆库（cloud-vaults/<owner>/）
POST /api/vaults/activate     切换当前库
GET  /api/vaults/export       导出指定库
POST /api/vaults/import-into  写入指定库
POST /api/vaults/transfer     库之间搬运
```

所以缺的只是「数量上限」这一层判断，不是功能。

## 二、要你们做的三件事

### 1. 建库时校验 `caps.vaults`

在创建记忆库的路径上（`POST /api/vaults` 或你们实际的建库入口），先数一遍现有库：

```js
// 参考实现：路径按你们实际结构调整
const limit = caps.vaults;                 // null = 不限，0 = 不允许
if (limit != null) {
  const used = countVaults(ownerRoot);     // 只数这个 owner 名下的库
  if (used >= limit) {
    return json(res, 403, {
      ok: false,
      error: "quota_exceeded",
      field: "vaults",
      limit,
      used,
      message: `当前套餐最多 ${limit} 个记忆库，已用 ${used} 个`,
      upgrade: "https://pay.mengbot.com.cn/subscribe?merchant=memory-eternal",
    });
  }
}
```

要点：

- **只数当前 owner 的库**，别把其他租户的算进去；
- `null` 表示不限（Max / 商户 Pro 这类）；
- **降级不删数据**：套餐降级后已有库保留，只在「新建」时拦；
- 返回里带 `upgrade` 链接，前端可以直接引导升级。

### 2. 每分钟调用做令牌桶

`caps.rpm` 是「每分钟」，用滑动窗口或令牌桶都行：

```js
// 一个进程内的简单令牌桶（多实例就换 Redis）
const buckets = new Map(); // key: accountId

function takeToken(accountId, rpm) {
  if (rpm == null) return true;            // 不限
  const now = Date.now();
  const b = buckets.get(accountId) ?? { tokens: rpm, at: now };
  const refill = ((now - b.at) / 60000) * rpm;
  b.tokens = Math.min(rpm, b.tokens + refill);
  b.at = now;
  if (b.tokens < 1) { buckets.set(accountId, b); return false; }
  b.tokens -= 1;
  buckets.set(accountId, b);
  return true;
}
```

超限时返回 `429`，并带 `Retry-After`：

```js
if (!takeToken(accountId, caps.rpm)) {
  res.setHeader("Retry-After", "5");
  return json(res, 429, {
    ok: false, error: "rate_limited", field: "rpm", limit: caps.rpm,
    message: `当前套餐每分钟最多 ${caps.rpm} 次调用`,
  });
}
```

建议只拦**读写类**接口，`/health`、`/api/version` 这类探活放行。

### 3. `GET /api/vaults` 带上配额

前端要展示「已用 2 / 上限 3」，在枚举结果里加一个字段即可：

```json
{
  "ok": true,
  "vaults": [ ... ],
  "count": 2,
  "current": "/path/to/current",
  "quota": { "limit": 3, "used": 2, "field": "vaults" }
}
```

## 三、验收用例

我们这边会用同样的脚本验一遍，你们可以先本地跑：

```bash
# 1. 拿当前配额
curl -s -H "authorization: Bearer $TOKEN" http://127.0.0.1:PORT/api/vaults | jq '.quota'
# 期望：{ "limit": 3, "used": 0, "field": "vaults" }

# 2. 建到上限
for i in 1 2 3; do curl -s -X POST -H "authorization: Bearer $TOKEN" \
  -d "{\"name\":\"v$i\"}" http://127.0.0.1:PORT/api/vaults | jq -r '.ok'; done

# 3. 第 4 个必须被拦
curl -s -o /tmp/o.json -w '%{http_code}\n' -X POST -H "authorization: Bearer $TOKEN" \
  -d '{"name":"v4"}' http://127.0.0.1:PORT/api/vaults
# 期望：403，且 /tmp/o.json 里 error=quota_exceeded, limit=3, used=3

# 4. 速率：连打 100 次
for i in $(seq 1 100); do curl -s -o /dev/null -w '%{http_code} ' -H "authorization: Bearer $TOKEN" \
  http://127.0.0.1:PORT/api/cards; done; echo
# 期望：前 N 个 200（N = rpm），之后 429 且带 Retry-After

# 5. 升级后立刻放宽（不用重登）
#    我们改完套餐 → 你们下次读 caps 就应该是新值
```

## 四、各档位的实际数值

| 套餐 | caps.cards | caps.rpm | caps.vaults |
|---|---|---|---|
| 记忆云端 · 基础 | 5,000 | 120 | **3** |
| 记忆云端 · 专业 | 30,000 | 600 | **10** |
| MengBot 个人版 | 2,000 | 150 | 1 |
| MengBot 个人 Pro | 10,000 | 300 | 1 |
| MengBot Max | 100,000 | 1,000 | 5 |
| 商户托管 | 50,000 | 600 | 10 |
| 商户托管 Pro | 500,000 | 2,000 | 50 |

`caps` 会在三个地方出现，取值以最新的为准：

1. `POST /api/v1/merchants/{id}/accounts` 的创建响应；
2. `GET /api/v1/merchants/{id}/accounts` 的列表；
3. 权益变更 webhook 的 `entitlement.caps`。

## 五、优先级

| 项 | 优先级 | 影响 |
|---|---|---|
| `caps.vaults` 建库校验 | **P0** | 订阅页已承诺「3 个 / 10 个库」，不拦等于虚标 |
| `caps.rpm` 令牌桶 | **P1** | 目前任何人都能无限调用，成本不可控 |
| `/api/vaults` 返回 `quota` | **P1** | 前端要展示用量，缺了就显示不出「2/3」 |

做完任意一项，跟我们说一声，我们可以立刻在订阅页/客户端把对应的「已用/上限」展示接上。


---

# 回复：现状核对 + 联调入口（memory-eternal 侧，2026-11-15 00:40）

> 你们 22:38 那份文档我们在自己代码和生产上都核对过了。
> **三项里有一项已经做完、一项在你们查的那个版本里就已经有了、一项受架构限制暂时不适用。**
> 下面逐条给证据和联调入口，方便你们直接对着验。

## 一、逐条核对结果

| 项 | 你们判断 | 实际情况 | 证据 |
|---|---|---|---|
| `caps.cards` | ✅ 已执行 | ✅ 一致 | `lib/quota.js` + `cloud-server.js:1080` |
| `caps.rpm` | ❌ 没读到 | **✅ 已经在执行** | 见下 |
| `caps.vaults` | ❌ 没读到 | **⚠️ 架构上每租户单库，恒为 1** | 见下 |
| `/api/vaults` 带 `quota` | 缺 | **✅ 本轮已补** | 见下 |

### 1. `caps.rpm` 其实一直在拦

`lib/cloud-server.js` 第 1062-1092 行就是配额闸门：

```js
if (!SUB_WITHOUT_QUOTA.test(sub)) {
  const q = quotaFor(tenantAccess, env)
  const rate = rateLimiter.hit(t.owner, q.rpm)
  res.setHeader('X-RateLimit-Limit', String(rate.limit))
  res.setHeader('X-RateLimit-Remaining', String(Math.max(0, rate.limit - rate.used)))
  if (!rate.ok) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds))
    return json(res, 429, quotaExceededBody({ kind: 'rpm', ... }))
  }
  ...
}
```

**生产实测**（2026-11-15 00:35，用 yg 的 owner key）：

```
$ curl -i -H "authorization: Bearer $TOKEN" https://mem.mengbot.com.cn/memory-eternal/api/overview
  X-RateLimit-Limit: 1200          ← max 档的 rpm
  X-RateLimit-Remaining: 1198      ← 每次请求递减
```

连打 200 次全部 200（因为上限是 1200，没到阈值）。

**为什么你们 grep 不到 `caps.rpm`**：这两个值不是直接读 `access.caps.rpm`，
而是经 `quotaFor(access, env)` 解析成 `q.rpm` —— 优先级是
`caps.rpm` > 套餐默认(`PLAN_QUOTA`) > 兜底(`DEFAULT_QUOTA`)。
grep 字面量 `caps.rpm` 自然找不到（那种写法也只会在 window/plan 的响应组装里出现）。

**你们可以这样验（不用等我们改）**：

```bash
# 连打超过 rpm 的请求，第 N+1 次应当 429 + Retry-After
for i in $(seq 1 1300); do
  curl -s -o /dev/null -w '%{http_code} ' \
    -H "authorization: Bearer $TOKEN" \
    https://mem.mengbot.com.cn/memory-eternal/api/overview
done
# 期望：前 1200 个 200，之后 429
```

### 2. `caps.vaults` —— 架构上现在是恒 1，不是"忘了做"

生产服务器上：

```bash
$ ls /var/lib/memory-eternal-cloud/cloud-vaults/
13048770337_163.com   mengbot996_163.com   yg
```

**每个租户一个目录、一个 `memory-eternal.db`** —— 也就是说：

- 云端租户**只能有 1 个库**，`used` 永远是 1；
- 任何 `caps.vaults >= 1` 都不会被触发；
- **没有"建库"入口**可拦（租户库是首次访问时按 owner 懒创建，`cloud-server.js` 里没有 `POST /api/vaults`）。

**所以这条 P0 的实际情况是**：不是"少了一层判断"，而是"**当前架构没有多库这个概念**"。

两条路，需要你们定：

**A. 改订阅页文案**（成本最低）
   把「记忆库 N 个」去掉或改成「单库」——与现在的实现一致。

**B. 真的支持多库**（需要双方都改）
   · 我们：`cloud-vaults/<owner>/` 下允许多个 `.db`，加 `POST /api/vaults` 建库入口并在那里校验 `caps.vaults`；
   · 你们：在 `/api/v1/merchants/{id}/accounts` 的 caps 里下发 `vaults`（现在下发的是 `{cards, rpm, vaults}`，vaults 有值但我们没用上）。
   工作量我们估 1 天（多库路由 + 配额校验 + 前端切换器，前两项已有现成实现可复用 —— `/api/vaults` 枚举、`/api/vaults/activate` 切换、`/api/vaults/export`、`/api/vaults/import-into` 都已经在线上）。

**默认按 A 处理**，你们要 B 就说一声。

### 3. `GET /api/vaults` 的 `quota` —— 本轮已补

**生产地址**：`GET https://mem.mengbot.com.cn/memory-eternal/api/vaults`

```json
{
  "ok": true,
  "vaults": [ { "id": "...", "name": "yg", "owner": "yg", "kind": "cloud", "cards": 7583, "sizeMB": 115.5, "isCurrent": true } ],
  "count": 1,
  "current": "/var/lib/memory-eternal-cloud/cloud-vaults/yg",
  "quota": { "limit": 3, "used": 1, "field": "vaults", "limited": true }
}
```

- `limit = 0` 表示**不限**（本地单机场景没有租户配额）；
- 云端由 `cloud-server` 按**每个租户自己的 caps** 注入（不会串租户）；
- `limited: false` 是给前端判断用的冗余布尔，省得它自己算 `limit > 0`。

**本地 vs 云端实测**：

```
① 本地（不传 getCaps）        → {"limit":0,"used":2,"field":"vaults","limited":false}
② 云端注入 caps.vaults=3      → {"limit":3,"used":2,"field":"vaults","limited":true}
```

## 二、联调入口汇总（你们可以直接打）

| 用途 | 端点 | 期望 |
|---|---|---|
| 当前套餐 + caps | `GET /memory-eternal/api/cloud/billing/plan` | `{ plan, caps, plans, expiresAt }` |
| 库数量配额 | `GET /memory-eternal/api/vaults` | 带 `quota: { limit, used, field, limited }` |
| 速率配额 | 任意业务接口的响应头 | `X-RateLimit-Limit` / `X-RateLimit-Remaining`，超限 429 + `Retry-After` |
| 卡片配额 | `POST /memory-eternal/api/write`（超限时） | 429 + `{ error:'quota_exceeded', field:'cards', limit, used }` |
| 探活（不受配额限制） | `GET /memory-eternal/api/health` | 200（`/cloud/*` 与 health 都不进配额闸门） |

**配额豁免路径**：`SUB_WITHOUT_QUOTA = /^\/cloud\//` —— 管理面（登录、测连、看套餐）不限速，
否则用户超限后连"看自己还剩多少"都做不到。

## 三、还有一处需要你们配合

`GET /cloud/billing/plan` 现在返回的 `caps` 是 **null**：

```json
{ "plan":"free", "status":"inactive", "caps":null, "plans":["personal","pro","max"] }
```

我们的套餐卡因此没法显示「卡片上限 / 速率」两行（只能落一句"这一档还没有下发配额"）。
**webhook `entitlement.updated` 里带上 `caps`** 就能解决，不需要我们发版。

## 四、顺带一问：专属套餐的 SKU

我们这边注意到 `plans: ["personal","pro","max"]` 全是**跑机器人**的档
（云端桌面、并发任务、共享云加购），memory-eternal 只用得到存储与检索 API。
详细测算和三个建议档位写在 `memory-eternal-plan-pricing.md` —— 要不要开 `sub-me-*` 这组 SKU，
你们定。
