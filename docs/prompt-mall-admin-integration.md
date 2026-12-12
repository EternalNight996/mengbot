# 提示词商城并入 MengBot 管理台：可行性、安全评估与最优解

> 目标：① 管理动作内置在 admin.mengbot.com.cn，不再跳转；② 下线 prompt.mengbot.com.cn/admin/；③ 子管理员按板块分权，只有总管看全部。

## 一、现状（实测）

| 项 | 事实 |
| --- | --- |
| 管理台 | `admin.mengbot.com.cn`，pay 容器（127.0.0.1:18788 → 容器 8788），登录已切 account 邮箱 + `admin_users` 授权 |
| 商城 | `prompt.mengbot.com.cn`，香港 Caddy → 百度云 nginx(:80) → prompt-mall（宿主 Node，监听 **127.0.0.1:8790**） |
| 商城管理端 | `prompt.mengbot.com.cn/admin/` 与 `admin.mengbot.com.cn/prompt/admin/`（Caddy 反代），鉴权靠 `pay_admin` cookie 验签 |
| RBAC | Casbin，资源固定 8 个：orders/users/market/settings/tokens/audit/admins/analytics；角色 3 个：super_admin(全量)/ops/support |
| 网络 | **pay 容器 → 172.17.0.1 / 172.19.0.1 / 127.0.0.1 的 8790 均不可达**（prompt-mall 只监听回环） |

结论：内置管理的第一道门槛不是代码，而是**宿主与容器之间缺一条受控通道**。

## 二、可行性分析

### 2.1 网络通道（必须先解决）

| 方案 | 做法 | 暴露面 | 结论 |
| --- | --- | --- | --- |
| N1 | prompt-mall 改监听 `0.0.0.0`，云安全组限制 8790 | 同机所有容器 + 若有内网路由则更大 | 不推荐 |
| N2 | prompt-mall 改监听 `172.19.0.1`（docker 网桥），nginx 反代改指该地址 | 同桥容器可访问（pg/umami 也能连） | 可用，次优 |
| **N3（推荐）** | 宿主 nginx 新增 `listen 172.19.0.1:8791`，`allow 172.19.0.3; deny all;` → `proxy_pass 127.0.0.1:8790` | **仅 pay 容器 IP 可访问**，prompt-mall 保持回环 | ✅ 最小暴露 |

N3 只需 nginx 配置 + reload，不改 prompt-mall 监听，不重启商城。

### 2.2 服务间鉴权

| 方案 | 说明 | 风险 |
| --- | --- | --- |
| S1 静态 token | pay 与 prompt 共享 `PROMPT_MALL_SERVICE_TOKEN` | 泄露即长期有效，需轮换机制 |
| **S2（推荐）** | pay 每次请求现签 60 秒票（复用 `signSession`），prompt 验签后要求 `role ∈ {super_admin, ops}` | 无长期凭据；仍需防重放（票短 + 仅内网） |
| S3 复用 pay_admin cookie | 服务端伪造 cookie 转发 | 语义混乱，且 cookie 语义是“浏览器会话” |

S2 的票还要带 **actor（操作人邮箱）**，便于 prompt 侧审计“谁审的”。

### 2.3 前端内置

| 方案 | 做法 | 评价 |
| --- | --- | --- |
| **F1（推荐）** | pay 的 SPA 新增「提示词商城」板块：列表（待审/已上架/已下架）+ 通过/驳回 + 上下架，全部走 `/api/admin/promptmall/*` 代理 | 同一壳、同一鉴权、同一审计，体验一致 |
| F2 | iframe 嵌 `/prompt/admin/` | 仍是跳转式、cookie 依赖、双滚动条，等于没内置 |
| F3 | 前端跨域直调 prompt API | 要 CORS + 跨域 cookie，脆弱且扩大攻击面 |

### 2.4 分权模型

| 方案 | 做法 | 问题 |
| --- | --- | --- |
| C1 角色模版（现状） | ops/support 固定资源 | 无法“每个子管理员一个板块” |
| **C2（推荐）** | `admin_users.scopes text[]`：存该用户可管的资源（如 `{market,promptmall}`），并区分读写（`market:rw`） | 需改门禁、会话、UI 三处 |
| C3 每人一个 Casbin 角色 | 动态策略落库 | 灵活但策略可被写坏，审计困难，不推荐 |

C2 规则：
- `super_admin` 永远全量（不看 scopes）；
- 其他角色：`scopes` 为空 → 退回角色默认策略（兼容现状）；非空 → **以 scopes 为准**（最小权限）；
- scopes 每次请求从 DB 读（不塞进 cookie），改权限立即生效；
- scopes 只能由 `admins` 权限（super_admin）修改，且改动写 audit。

### 2.5 下线 `/admin/`

- Caddy 对 `prompt.mengbot.com.cn/admin*` 返回 **410**（不是 302，避免“看似下线实际仍可达”）；
- 同步下线 `admin.mengbot.com.cn/prompt/*`（内置后无用）；
- **必须同时关闭 `POST /api/auth/sso`**，否则可绕过：拿票换本地 token 再调 `/api/admin/*`；
- 保留 prompt 的 `/api/admin/*`（改为只接受服务票）与前台 API。

## 三、安全性评估

| 威胁 | 现状 | 对策 |
| --- | --- | --- |
| 越权（客服能上下架） | 商城 admin 只判“是否 admin” | 代理层按资源 `promptmall` + 动作 read/write 校验；prompt 侧再校一次（双闸） |
| 重放服务票 | 无票机制 | 票 TTL 60s + 仅内网 + 绑定 actor 与目标资源 |
| 凭证泄露 | 共享静态 token（若选 S1） | 选 S2，无长期凭据 |
| CSRF | 管理台同源 cookie，POST 无 CSRF token | 代理接口校验 `Origin/Referer` 为 `admin.mengbot.com.cn`；SameSite 保持 Lax |
| 审计缺失 | pay 审计有，prompt 独立 | 代理层 `auditAdmin("promptmall.review", …)`；prompt 侧 `appendAudit` 记服务调用者 |
| 预览文件 XSS | 作品是用户上传的单文件 HTML，同源 iframe 有风险 | 预览用 `sandbox="allow-scripts"` 的独立 origin（`prompt-files.mengbot.com.cn`）或纯截图，禁同源 |
| 下线不彻底 | SPA 静态文件仍可取 | Caddy 410 + 删除服务器上前端产物（仅留 API） |
| scopes 提权 | scopes 存 DB | 只有 `admins` 写权限能改；改后写 audit 并可选 bump session_version |

## 四、最优解（推荐组合）

**N3 通道 + S2 服务票 + F1 内置面板 + C2 按用户 scopes + 410 下线**

### 阶段 1：通道与内置面板（半天）

1. nginx 加 `listen 172.19.0.1:8791; allow 172.19.0.3; deny all;` → `127.0.0.1:8790`，reload；
2. pay 新增代理路由（同一门禁 + `promptmall` 资源）：
   - `GET /api/admin/promptmall/items?status=`
   - `POST /api/admin/promptmall/projects/:id/review`
   - `POST /api/admin/promptmall/projects/:id/status`
   - 每请求现签 60s 票，头 `x-promptmall-service`（与市场那条区分开，见 `prompt-mall/docs/admin-api.md`）；
3. prompt 侧把 `requireAdmin` 拆成“浏览器票 / 服务票”两条路径，服务票要求 `actor` 头；
4. pay 前端新增板块（列表 + 通过/驳回 + 上下架 + 详情抽屉）；
5. 验收：管理台内完成一次“投稿 → 通过 → 下架”，全程不出 admin 域。

### 阶段 2：分权（1 天）

1. `admin_users` 加列 `scopes text[] default '{}'`；
2. `adminAllows(role, resource, action, scopes)`：super_admin 全量；scopes 非空时以 scopes 为准；
3. `rolePermissions` 改为按 actor 计算，前端 `data-perm` 自动隐藏；
4. 「管理员」页支持勾选板块（仅 super_admin），改动写 audit；
5. 验收：两个子管理员各给一个板块，互相看不到对方的入口与接口（403）。

### 阶段 3：下线独立入口（0.5 天）

1. Caddy：`prompt.mengbot.com.cn` 的 `/admin*` → 410；`admin.mengbot.com.cn/prompt/*` 删除；
2. 关闭 `POST /api/auth/sso`；
3. 服务器删除 `/opt/prompt-mall/web/admin/`（只留 API）；
4. 验收：直接访问两个旧地址均 410；管理功能只在 admin 域可用。

## 五、回滚

| 改动 | 回滚 |
| --- | --- |
| nginx 8791 | 删 server 块 reload |
| pay 代理与前端 | 保留 `mengbot-pay:previous` 镜像，`docker tag` 回切 |
| scopes 列 | 列可空，回退读值为空即用角色默认策略 |
| Caddy 410 | 恢复 `/etc/caddy/Caddyfile.bak-*` 并 reload |

## 六、已落地（pay 侧，2026-11-16）

「管理动作内置在 admin 域」这一半已经在 pay 侧做完，商城侧只需按契约认服务票即可。

### 6.1 代理路由（`server/pay/server.ts`，仅 `/api/admin/promptmall` 段）

| pay 路由 | 转发到商城 | 要点 |
|---|---|---|
| `GET /api/admin/promptmall/items?status=&q=&page=&pageSize=` | `GET /api/admin/projects` | `q` 与分页**原样透传**（旧的代理会先本地 filter 再返回，导致 total 与页码失真，已删除）；返回 `{ items, total, page, pageSize }`，商城没回 `total` 时回退当前页条数 |
| `GET /api/admin/promptmall/overview` | `GET /api/admin/stats` | 统计卡 |
| `GET /api/admin/promptmall/audit?limit=50&type=` | `GET /api/admin/audit` | 商城审核记录，`limit` 1–200，`type=project`/`login` 可选（其它值丢弃）；事件类型 `project.pending/published/rejected/offline/featured/version/updated` |
| `POST /api/admin/promptmall/projects/:id/review` | `POST /api/admin/projects/:id/review` | `{decision, note}`；`reject` 无 `note` 由 pay 直接 400（作者要看得到原因） |
| `POST /api/admin/promptmall/projects/:id/status` | `POST …/status` | `published`/`offline`，其它值 400 |
| `POST /api/admin/promptmall/projects/:id/featured` | `POST …/featured` | 强制布尔（商城收非布尔会 400） |
| `POST /api/admin/promptmall/projects/:id/version` | `POST …/version` | 校验交给商城（≤24 字符、字符集） |

- 门禁沿用 `adminPermissionFor` 的 `/api/admin/promptmall → 资源 promptmall`（读/写），没有为商城另开一套权限；
- 四个写操作成功后 `auditAdmin(req, "promptmall.review|status|featured|version", "project", id, …)` 留痕；
- 服务票走 `promptMallCall`（`x-promptmall-service`，HMAC-SHA256 + 60 秒 TTL + actor），与 market 同一套做法；
- 错误语义：商城的 4xx/5xx 原样透传（保留中文提示与 `code`），连不上统一 `502 {"error":"提示词商城不可达：…"}`，请求体不是 JSON 对象 `400`；
- 新增环境变量 `PROMPT_MALL_SITE`（默认 `https://prompt.mengbot.com.cn`）：把商城的相对 demo 路径补成绝对地址，列表每行多一个 `previewUrl`，前端不再自己拼域名。

### 6.2 面板（`server/pay/admin.html`，「市场 → 提示词商城」）

| 面板元素 | 调用 |
|---|---|
| 统计卡（待审核 / 已上架 / 已下架 / 已驳回 / 推荐位 / 投稿用户 / 今日新增） | `GET /overview` |
| 状态筛选、搜索框、查询 / 刷新 | `GET /items`（重置到第 1 页；刷新留在当前页） |
| 上一页 / 下一页 + 「第 x / y 页 · 共 n 条」 | `GET /items?page=&pageSize=` |
| 通过 | `POST …/review {decision:'approve'}` |
| 驳回（弹窗必填原因） | `POST …/review {decision:'reject', note}` |
| 上架 / 下架 | `POST …/status` |
| 推荐 / 取消推荐 | `POST …/featured` |
| 改（版本号） | `POST …/version` |
| 预览 | 新窗口打开 `previewUrl`（缺 demo 时提示） |
| 最近审核记录表 | `GET /audit?limit=30&type=project`（只看作品动作，不混登录记录） |
| 「商城已连接 / 商城不可达」 | `GET /items` 的成功与失败分支 |

视觉沿用页面既有 `stats/stat`、`table-wrap`、`pager`、`status s-*`、`button.sun/ghost`，没有引入新 CSS；
驳回原因在标题下方以 `sub` 行显示，运营不用再翻商城管看。

### 6.3 验收（本次实测）

~~~bash
# 1) 类型：server 工程全量
pnpm exec tsc -p tsconfig.server.json --noEmit        # 通过（无输出）

# 2) 内联脚本语法：抽出 admin.html 的 <script> 逐块 node --check
node tmp/check-admin-scripts.mjs server/pay/admin.html  # OK block#0 (1505 lines) failed=0

# 3) 代理联调：假商城（127.0.0.1:18791）+ pay(18788)，用 x-admin-token 直连
node tmp/promptmall-smoke.mjs
#   GET  items?status=published&q=Beta&page=2&pageSize=5 -> 200 {items:[…],total:42,page:2,pageSize:5}
#   GET  overview -> 200 {pending:3,published:5,…,featured:2}
#   GET  audit?limit=5 -> 200 {items:[{type:'project.published',…}]}
#   POST review approve -> 200；reject 无 note -> 400 {"error":"驳回请填写原因（note）"}
#   POST status offline -> 200；status bogus -> 400
#   POST featured true -> 200；POST version 1.3.0 -> 200
#   商城日志逐条带 x-promptmall-service 票（ticket=yes），q/status/page/pageSize 全部透传
# 4) 断开商城：items / overview -> 502 {"error":"提示词商城不可达：fetch failed"}

# 5) 真商城端到端（prompt-mall 起在 8799，pay 指向它，管理会话用 pay_admin cookie）
#    种子：12 个作品（pending 1 / published 10 / rejected 1）
#    items?page=1&pageSize=2 -> 200 total=12 page=1 ids=[p_alpha,p_beta]；page=2 -> ids=[p_gamma,p_fill01]
#    items?q=Beta -> 200 只命中 p_beta；items?status=pending -> 只命中 p_alpha
#    overview -> 200 {pending:1,published:10,offline:0,rejected:1,featured:1,users:2,today:12}
#    review reject（无 note）-> 400（pay 拦）；review reject 带 note -> 200，商城 db.json 里 status=rejected、
#      note 与 reviewNote 都落成该原因；review approve -> 200 status=published、reviewNote 清空
#    status offline -> 200；status published -> 200；status bogus -> 400（pay 拦）
#    featured false/true -> 200（传字符串 "true" 也被强制成布尔）；version 1.4.0 -> 200
#    audit?limit=20 -> 商城 logs/audit.log 的 by 全是服务票里的 actor（ops@example.com），
#      例如 {"type":"project.rejected","projectId":"p_fill01","by":"ops@example.com","note":"封面缺失…"}
~~~

### 6.4 还差什么（不在 pay 侧）

1. 商城 `requireAdmin` 认 `x-promptmall-service`（契约见 `prompt-mall/docs/admin-api.md`）；
2. nginx `172.19.0.1:8791` 只放行 pay 容器（阶段 1 第 1 步）；
3. 下线旧入口：Caddy 对 `prompt.mengbot.com.cn/admin*` 410、删除 `admin.mengbot.com.cn/prompt/*`、关闭 SSO；
4. 列表若要用 `tag/model` 过滤，pay 侧再补两个 query 透传即可（本次未加，面板也没对应控件）。

## 七、结论

- 技术可行，**唯一前置**是容器→商城的受控通道（N3），不做这一步内置面板无法工作；
- 安全上必须“双闸”（pay 资源校验 + prompt 服务票校验）并同步关闭 SSO，否则等于换了个门牌；
- 分权改 `scopes` 列即可满足“每人一块”，不需要把 Casbin 策略搬到数据库。
