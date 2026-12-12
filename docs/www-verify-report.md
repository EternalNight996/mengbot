# 官网 + 客服线索验收报告

- 契约：`docs/adr/0002-official-site-and-leads.md` §3–§5、§8
- 脚本：`scripts/verify-official-site.mjs`（Node 24，纯内置模块，零依赖）
- 本次运行：**2026-11-15 02:25:37（Asia/Shanghai）／2026-11-14T18:25:37Z**（未再复跑；§8 于 02:30 按 Lead 两条裁决更新：README 条已失效删除、首页价格单位口径已定）
- 结论：**19 项全 PASS，0 项 FAIL，退出码 0 —— 官网 + 客服线索链路验收通过**
- 上一轮（02:24）唯一失败项 h2 已按对齐后的口径转绿；`packages/contracts` 重建后 build 不再走文本兜底（见 i4）

## 1. 环境

| 项 | 值 |
| --- | --- |
| 主机 | Windows Server（本机开发机） |
| Node | v24.19.0 |
| 仓库根 | `F:\MyApp\eternal\mengbot\mengbot` |
| 服务启动 | `node --experimental-strip-types server/pay/server.ts`（cwd = 仓库根） |
| 存储 | JSON 回退：`DATABASE_URL` 清空，`PAY_LEADS_FILE` / `PAY_SITE_FILE` / `PAY_ORDERS_FILE` / `PAY_SETTINGS_FILE` 全指向 `os.tmpdir()` 下的临时目录 |
| 端口 | 自动挑空闲端口（本次 65344） |
| 身份 | `PAY_ADMIN_PASSWORD` + `PAY_ADMIN_SECRET` 现场生成，随临时目录消失 |

临时目录、进程、.json 数据跑完即删（`--keep` 保留），不触碰仓库里的业务数据。

## 2. 单元测试

```
$ pnpm exec vitest run server/pay/leads.test.ts server/pay/site.test.ts server/pay/permissions.test.ts
 ✓ server/pay/leads.test.ts (15 tests)
 ✓ server/pay/site.test.ts (6 tests)
 ✓ server/pay/permissions.test.ts (8 tests)
 Test Files  3 passed (3)
      Tests  29 passed (29)
```

- `leads.test.ts`（15）：校验边界、联系方式类型推断、IP 摘要、文件库增删改查、CSV BOM。
- `site.test.ts`（6）：默认值、局部合并、邮箱校验、截断、持久化、视图字段。
- `permissions.test.ts`（8，含本轮追加 3 条）：`leads` / `site` 的路由映射与角色矩阵。

## 3. 本次结果（19 项）

| 检查项 | 结果 | 细节 |
| --- | --- | --- |
| a  GET /api/public/site 返回 contacts | PASS | `email=mengbot996@163.com`，六字段齐（email/phone/wechat/qq/hours/address），未配置回落内置默认值 |
| b  POST /api/public/leads 匿名提交 | PASS | `id=ld_8d9bfa3b7badac7f`，leads 文件落条，interest=enterprise，ipHash 只存 16 位摘要 |
| c  同 IP 连发触发限流 | PASS | 序列 200,200,200,200,200,429；第 6 次 429，`retryAfter=600` |
| d  蜜罐 `hp` 非空 | PASS | 回 200 且 `id` 为空，线索条数不变（6 → 6） |
| e1 应急超管登录 | PASS | `email` 空 + `PAY_ADMIN_PASSWORD` → 200，role=super_admin，拿到 `pay_admin` Cookie |
| e2 GET /api/admin/leads | PASS | items=6 total=6，counts 结构齐 |
| e3 PATCH 线索状态 | PASS | `b` 那条 → `contacted`，接口 200 且 leads 文件同步 |
| e4 GET /api/admin/leads/export.csv | PASS | 首字节 `EF BB BF`，`text/csv; charset=utf-8`，7 行、表头中文 |
| f  merchant 越权 | PASS | 签名 merchant 会话 → 403「当前角色没有这个权限」 |
| g1 官网三页 + 表单接口 | PASS | `apps/www/dist` 三页齐全，contact.html 引用 `/api/public/leads` |
| g2 `apps/www/app.js` | PASS | `node --check` 通过 |
| h1 产物新鲜度 | PASS | 跑 `node apps/www/scripts/build.mjs` 后，index/business/contact/styles.css/app.js/data/plans.json 六个文件 sha1 与源码全一致；日志里已无 contracts/dist 落后警告 |
| h2 登录入口 | PASS | 见 §4 口径 |
| h3 Cookie 域开关 | PASS | `setSessionCookie` / `clearSessionCookie` 都拼了 `sessionCookieDomain()`；仓库根 `.env.example` 与 `deploy/edge/.env.example` 都有 `MB_SESSION_COOKIE_DOMAIN` |
| h4 管理台接线 | PASS | `GET /`（Host: admin.mengbot.com.cn）含 `data-perm="site"`、`id="page-site"`、`/site-admin.js`；`GET /site-admin.js` 200，`application/javascript; charset=utf-8` |
| i1 表单可访问性（§8.4） | PASS | contact.html `<label>` 8 个、控件 10 个，错误提示容器存在（非阻塞项） |
| i2 `server/pay/site-admin.js`（§8.1） | PASS | `node --check` 通过（非阻塞项） |
| i3 PUT /api/admin/site（§5） | PASS | 公告写入后公开接口立即读到，`site.json` 落盘（非阻塞项） |
| i4 build 走 contracts/dist 导出 | PASS | build 日志里没有「落后于 src / 文本解析」，`data/plans.json` 的 `source` = `contracts/dist 导出`，17 个订阅套餐 + 3 个解锁 SKU（非阻塞项） |

结果语义：阻塞项 FAIL → 退出码 1；`INFO` 是非阻塞项，只提示不拦验收。

复跑命令：

```bash
node scripts/verify-official-site.mjs              # 正常跑，跑完删临时目录
node scripts/verify-official-site.mjs --keep       # 保留临时目录（排查 leads.json / site.json）
node scripts/verify-official-site.mjs --verbose    # 附子进程 stdout/stderr 末尾
node scripts/verify-official-site.mjs --port 18999 # 指定端口
```

## 4. h2 口径（已与 Lead 对齐）

> **口径 = 登录态由三页共用的 `app.js` 发起，页面通过 `<script src>` 引入；不在 HTML 上加 `data-*` 迎合断言。**

断言按此拆成两条，同时成立才算 PASS：

1. `index.html` 里有 `<script src="…/app.js">` 的引入；
2. `app.js` 里存在 `/api/auth/me` 的调用、带 `credentials: 'same-origin'`，且 200（渲染昵称 / 「进入账号」）与非 200（渲染「登录」）两个分支都有渲染，账号链接是绝对地址 `https://cloud.mengbot.com.cn/account`。

实测：`index.html` 用 `<script src="./app.js" defer>` 引入；`app.js:10` `ENDPOINTS.me = '/api/auth/me'`，`getJson()` 带 `credentials: 'same-origin'`，`renderAccount()` 双分支齐全、账号位链接为绝对地址。

## 5. h1 的失败行为

h1 只在 **build 成功** 之后比 hash：

- build 进程起不来 / 非 0 退出 → h1 直接 **FAIL**，附带 **stderr 尾部 300 字符**，并明确写「未做 hash 比对」，不会拿旧 `dist` 和新源码比出假「不一致」；
- build 成功 → 才比 `index.html` / `business.html` / `contact.html` / `styles.css` / `app.js` / `data/plans.json` 六项的 sha1，不一致的列名单并提示「先 build 再验」。

## 6. 交付清单（按 owner，便于对账）

### apps/www（官网静态站）

| 文件 | 说明 |
| --- | --- |
| `index.html` `business.html` `contact.html` `legal.html` `404.html` | 品牌首页 / 商务合作 / 联系我们（表单 → `/api/public/leads`）/ 法务页 / 404 |
| `styles.css` `app.js` | 零依赖样式与脚本（登录态、价格、表单、移动端菜单） |
| `assets/`（favicon.svg、logo.svg、og.svg、icon.png）`robots.txt` `sitemap.xml` | 本地图标与站点元信息，无外链 CDN / 字体 |
| `data/plans.json` | build 生成，来自 contracts/dist 导出（17 订阅 + 3 解锁） |
| `scripts/build.mjs` | 契约 → plans.json → dist 的构建脚本 |
| `dist/`（14 个文件） | 可直接挂 Caddy `file_server` 的产物 |
| `README.md` | 本地预览、部署、接口约定；第 60–73 行是「站内只有 `/api/*` 需网关映射」+ 跨产品入口绝对地址表，与实现一致 |

### deploy/edge（边缘与部署）

| 文件 | 说明 |
| --- | --- |
| `Caddyfile` | `www.mengbot.com.cn` 站点：`/api/*` 反代统一 API、`/icon.png`、HTML revalidate / 资产长缓存、apex 308 |
| `.env.example` | `MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn`（h3 断言点之一） |
| `publish-www.sh`（新）`publish-market.sh` `reload-edge.sh` | 官网/市场发布与边缘重载脚本 |
| `compose.yaml` `pay.env.example` `README.md` | 边缘服务编排与环境说明 |

### server/pay（公网 API 与管理台）

| 文件 | 说明 |
| --- | --- |
| `leads.ts`（新） | 线索模型、校验、双轨存储（PG / JSON）、CSV 导出（BOM） |
| `site.ts`（新） | 官网配置默认值、局部合并、校验、原子持久化 |
| `site-admin.js`（新） | 管理台「官网」页脚本 |
| `admin.html`（改） | `data-perm="site"` 菜单、`#page-site` 板块、`/site-admin.js` 引入 |
| `permissions.ts`（改） | `leads` / `site` 策略、路由 → 资源映射、板块中文名 |
| `server.ts`（改） | `/api/public/site`、`/api/public/leads`（限流 + 蜜罐 + IP 摘要）、`/api/admin/leads`（列表/PATCH/DELETE/export.csv）、`/api/admin/site`、`/site-admin.js`、Cookie 域开关 |
| `leads.test.ts`（新 15）`site.test.ts`（新 6）`permissions.test.ts`（改 +3） | 单测，合计 29 passed |
| `API.md` `PERMISSIONS.md`（改） | 接口与权限文档同步 |

### packages/contracts

| 文件 | 说明 |
| --- | --- |
| `src/index.ts`（改）+ `dist/`（重建） | 价格与配额的唯一来源；重建后 `plans.json` 走 dist 导出，不再文本兜底 |

### 契约与验收

| 文件 | 说明 |
| --- | --- |
| `docs/adr/0002-official-site-and-leads.md` | 设计契约（接口、数据结构、验收标准） |
| `scripts/verify-official-site.mjs` | 验收脚本：19 项检查 + 对齐表格 + `--keep`/`--verbose`/`--port` |
| `docs/www-verify-report.md` | 本报告 |

## 7. 覆盖不到的部分（已知盲区）

1. **审计落库（§8.3「PATCH 改状态 → 审计里有记录」）**：`auditAdmin` 在 `!pool` 时直接 return，这是设计（审计表在 Postgres）。需要一条带 DB 的 CI lane，本机不造。
2. **真实客服账号登录**：`support` / `admin` 账号存在 `admin_users`（PG）；e1 验的是应急超管通道 + 会话签名，角色矩阵由 f 与 `permissions.test.ts` 兜底。
3. **merchant 的二次限制**：「已登录 merchant 但没绑商户」那条 403 需要 PG 才触发，未覆盖。
4. **官网配置边界**：i3 只验 notice 往返；非法邮箱 400、长度截断由 `site.test.ts` 覆盖，没有端到端用例。
5. **页面文案与视觉**：h1 只保证产物与源码一致，不校验页面文字；§8.4 的「无 JS 可读」只做了 HTML 结构层近似检查（i1）。

## 8. 问题清单

### 阻塞

无。

### 非阻塞

| # | 问题 | 说明 | owner |
| --- | --- | --- | --- |
| 1 | 审计断言需要 PG | 已裁决不在本机造，需带 DB 的 CI lane | pay / CI |
| 2 | h1 会真的执行 build | 会重写 `apps/www/dist`（整目录未被 git 跟踪，不污染 diff）与 `apps/www/data/plans.json`（内容确定） | 验收脚本行为说明 |

### 已解决

- `leads.ts` / `site.ts` 缺单测 → 已补齐，29 passed（§2）。
- `packages/contracts` dist 落后 src、`plans.json` 走文本兜底 → 重建后走 dist 导出，i4 常态监控。
- h2「登录入口」口径争议 → 按 §4 口径落定，本轮 PASS。

### 已裁决、不再提

- `requestIp` 取 `x-forwarded-for`（`server.ts:113`）：与仓库既有约定一致，pay 只经 Caddy 暴露，deploy README 会写清，不改代码。脚本也利用这个头给每个检查分桶。
- **apps/www/README 与 edge 路由是否一致**：已失效。`apps/www/README.md` 在 02:22 之后重写过，第 60–73 行现在是「站内只有 `/api/*` 需要网关映射」+ 一张跨产品入口绝对地址表（cloud / pay / market / prompt / docs / legal），与实现一致，不再声称 `/login`、`/subscribe` 由 pay 提供。原「§8 非阻塞 2」已删除。
- **首页价格单位口径**：已定。卡片主体是「月付价 / 月」，年付价写在卡片备注里（如「年付 ¥790，365 天」），半年档不上首页（只在购买页出现）——首页要的是「一个月多少钱」这个可比数字，写九档会稀释。**不写成断言，www 也不再调整。** 原「§8 非阻塞 4」已删除。

## 9. 附：本次跑动观察到的实现细节（供 review 参考）

- 蜜罐在限流计数之后判定，机器人提交也占配额，但回应是 200 + 空 id，不泄露判定结果。
- 限流是「IP 5 次/10 分钟」与「contact 3 次/小时」两道，两道都带 `retryAfter`。
- 线索写入是「写临时文件 + rename」，接口返回前不等待落盘；脚本因此用 100ms 轮询读文件（最多 3s）确认真落库。
- `GET /api/public/site` 读内存里的 `siteSettings`，`site.json` 只在 PUT 时才创建——未配置时文件不存在属正常。
- `GET /` 按 `Host` 分发：`admin.*` 直接给管理台 HTML，其它 host 302 到 `/subscribe`；h4 用 `node:http` 自定义 Host 头验的正是这条分支（`fetch` 不允许改 Host）。
