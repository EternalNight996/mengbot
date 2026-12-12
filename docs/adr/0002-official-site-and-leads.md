# 官网（www）+ 客服线索：设计契约

日期：2026-11-15
状态：实施中
落地：`apps/www`（静态站）、`server/pay`（线索与官网配置 API）、管理后台「官网」页、`deploy/edge`（Caddy + compose）

## 1. 问题

MengBot 现在只有功能性入口（pay / market / docs / prompt-mall / account），没有一张品牌门面：
新用户在搜索引擎、朋友转发、应用商店点进来，没有一个能看懂「这是什么、多少钱、怎么联系」的页面；
想咨询的人没有地方留联系方式，客服只能靠私人微信捡漏，线索留不下、跟不动、也统计不了。

## 2. 决策（复用优先）

| 需要 | 已有能力 | 结论 |
| --- | --- | --- |
| 静态站 | `apps/market` 的静态发布（Caddy `file_server` + 卷挂载） | 复用同一套：静态产物放 `/opt/mengbot/www`，Caddy 直接发 |
| 账号登录 | account 的 `users` / `user_sessions` / `mengbot_session` Cookie | 不新建账号体系，官网只读登录态 |
| 管理后台 | `admin.html` + `/api/admin/*` + Casbin RBAC | 新增「官网」页，走同一套门禁 |
| 订单/订阅 | `orders` 表、`/api/v1/accounts/:email/subscription` | 线索只绑 `user_id`，业务数据按需联查，不复制 |
| 限流 / 审计 | `overRate()`、`admin_audit` | 公告提交走 `overRate`，客服改动写审计 |

不引入任何新依赖、不新建服务：官网是纯静态，数据全部落在统一 API（pay 服务）。

## 3. 数据

### 3.1 线索 `leads`

Postgres（有 `DATABASE_URL` 时）或 JSON（`PAY_LEADS_FILE`，默认 `/data/leads.json`），与 `orders` 同一套双轨。

```sql
create table if not exists leads (
  id           text primary key,
  name         text not null default '',
  contact      text not null,
  contact_type text not null default 'phone',   -- phone | email | wechat | qq | other
  company      text not null default '',
  role         text not null default '',
  interest     text not null default 'personal',-- personal | team | enterprise | api | partner | other
  message      text not null default '',
  source       text not null default '',        -- utm_source 或页面来源
  page         text not null default '',
  utm          jsonb not null default '{}',
  user_id      text,
  user_email   text,
  status       text not null default 'new',     -- new | contacted | qualified | won | closed
  owner        text not null default '',
  note         text not null default '',
  ip_hash      text not null default '',        -- sha256(ip + secret) 前 16 位，不存明文 IP
  ua           text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
```

### 3.2 官网配置 `site.json`（`PAY_SITE_FILE`，默认 `/data/site.json`）

```ts
interface SiteSettings {
  // email 默认 mengbot996@163.com：与 README / SPONSOR / 法务页一致，管理台可改
  contacts: { email: string; phone: string; wechat: string; qq: string; hours: string; address: string };
  notice: string;        // 官网顶部公告，空字符串 = 不显示
  updatedAt?: string;
}
```

## 4. 公开接口（官网调用，无鉴权）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/public/leads` | 提交线索 |
| GET | `/api/public/site` | 联系信息 + 公告（未配置返回内置默认值，永不 500） |

`POST /api/public/leads` 请求：

```json
{ "name":"张三", "contact":"13800138000", "contactType":"phone",
  "company":"某某科技", "role":"CTO", "interest":"enterprise",
  "message":"想了解私有部署", "page":"/business.html",
  "source":"baidu", "utm":{"source":"baidu","medium":"cpc","campaign":"q4"} }
```

- 带 `mengbot_session` Cookie 时自动绑 `user_id` / `user_email`（客服能看到「这是注册用户」）；不带也能提交。
- 蜜罐字段 `hp`（隐藏输入框）非空 → 返回 200 但不入库。
- 校验：`contact` 必填 3–120 字符；`name` ≤40；`message` ≤2000；`interest` 白名单。
- 限流：同 IP 5 次 / 10 分钟，同 `contact` 3 次 / 小时 → 429 + `retryAfter`。
- 响应成功：`{ "ok": true, "id": "ld_xxx" }`；失败：`{ "error": "中文提示", "code": "invalid_contact" }`。

## 5. 管理接口（`/api/admin/*`，Casbin）

新增两个板块：`leads`（官网线索）、`site`（官网设置）。
角色：`super_admin` / `admin` 读写；`support` 读写（客服就是跟进人）；`ops` 读；`merchant` 无。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/admin/leads?status=&q=&interest=&page=&pageSize=` | 列表 + `counts` |
| PATCH | `/api/admin/leads/:id` | `{status?, note?, owner?}` |
| DELETE | `/api/admin/leads/:id` | 删除（写审计） |
| GET | `/api/admin/leads/export.csv` | 导出（UTF-8 BOM，Excel 直开） |
| GET | `/api/admin/site` | 读官网配置 |
| PUT | `/api/admin/site` | 写官网配置（写审计） |

列表响应：

```json
{ "items": [ { "id":"ld_x", "name":"张三", "contact":"138…", "status":"new",
  "interest":"enterprise", "owner":"", "note":"", "userEmail":"a@b.c",
  "createdAt":"2026-11-15T02:00:00.000Z", "utm":{...} } ],
  "total": 12, "page": 1, "pageSize": 20,
  "counts": { "new": 5, "contacted": 3, "qualified": 2, "won": 1, "closed": 1, "all": 12 } }
```

## 6. 登录态（不改账号体系）

`mengbot_session` 目前是 host-only（各子域各一份）。要让 `www` 认出「已登录」，只加一个环境变量：

```
MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn
```

- 未设置 = 保持现状（各子域各自登录），官网显示「未登录」并给登录入口，功能不受影响；
- 设置后 `setSessionCookie` / `clearSessionCookie` 带上 `Domain`，官网 `GET /api/auth/me` 同源即可拿到登录用户；
- Cookie 仍是 `HttpOnly` + `SameSite=Lax` + `Secure`，页面脚本读不到；官网只经 `/api/auth/me` 读昵称与邮箱。

## 7. 站点结构

```
apps/www/
  index.html        品牌首页：是什么 / 能做什么 / 谁在用 / 价格入口 / 下载
  business.html     商务与合作：企业版、私有部署、API 与插件接入、渠道
  contact.html      联系我们：表单（提交到 /api/public/leads）+ 微信/QQ/邮箱/工作时间
  styles.css app.js  零依赖，国内直连，无外部 CDN / 字体
  assets/           本地图标与封面（不放外链）
  scripts/build.mjs 产物 -> apps/www/dist（可选压缩/指纹，保持可直接部署）
  README.md         本地预览、部署、接口约定
```

域名：`www.mengbot.com.cn`（`mengbot.com.cn` 308 到 www），`/api/*` 反代统一 API。
静态产物部署到 `/opt/mengbot/www`，Caddy 卷挂载 `/srv/www`。

## 8. 验收

1. `node --check` 通过 `apps/www/app.js`、`server/pay/site-admin.js`；
2. `server/pay` `tsc -p tsconfig.json` 通过；
3. 本机起 pay 服务（JSON 回退，`PAY_LEADS_FILE` 指到临时目录）后按顺序验证：
   - 匿名提交线索 → 200 且 `leads.json` 落条；
   - 同 IP 连发 6 次 → 第 6 次 429；
   - 客服账号登录后台 → `GET /api/admin/leads` 200；`merchant` 角色 → 403；
   - `PATCH` 改状态 → 审计里有记录；
   - `GET /api/admin/leads/export.csv` 带 BOM；
   - `GET /api/public/site` 未配置时返回默认联系信息；
4. 官网三页在无 JS 情况下仍能读出正文与联系方式，表单有 `<label>` 与错误提示。
