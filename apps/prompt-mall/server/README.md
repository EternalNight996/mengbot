# 开箱商城 · API 服务端

零第三方依赖的 Node 服务：静态托管 web/ 目录、作品投稿与审核、管理员 SSE 事件流与 webhook 推送。
只使用 Node 内置模块（`node:http` / `node:crypto` / `node:fs/promises` / `node:path` / `node:url`），Node **>= 18**。

## 快速开始

```sh
# 在项目根目录（prompt-mall/）
node server/server.mjs
```

- 商城前台：http://localhost:8790/
- 管理端：http://localhost:8790/admin/
- 接口：http://localhost:8790/api/health
- 首次启动会建库、建管理员。没配 `ADMIN_PASSWORD` 时会随机生成，
  写在 `server/data/logs/admin-init.txt`（读到后请改配置并删除该文件）。

推荐启动方式（显式给管理员密码）：

```sh
# Windows PowerShell
$env:ADMIN_USER="admin"; $env:ADMIN_PASSWORD="换成你的强密码"; node server/server.mjs

# Linux / macOS
ADMIN_USER=admin ADMIN_PASSWORD='换成你的强密码' node server/server.mjs
```

自测（起临时实例、跑完整链路、退出即清理）：

```sh
node server/scripts/smoke.mjs
```

## 命令行参数

| 参数 | 说明 | 默认 |
| --- | --- | --- |
| `--port <端口>` | 监听端口（也可用 `PORT`） | 8790 |
| `--host <地址>` | 监听地址（也可用 `HOST`） | 0.0.0.0 |
| `--root <目录>` | 静态根目录（也可用 `STATIC_ROOT`） | web/ |
| `--data <目录>` | 数据目录（也可用 `DATA_DIR`） | `server/data` |
| `--config <文件>` | 配置文件路径 | `server/config.json` |
| `--help` | 打印用法 | — |

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | 端口，默认 8790 |
| `HOST` | 监听地址，默认 0.0.0.0；反代场景建议 127.0.0.1 |
| `ADMIN_USER` | 初始管理员用户名（库里没有 admin 时创建） |
| `ADMIN_PASSWORD` | 初始管理员密码，至少 8 位；留空则随机生成 |
| `SECRET` | token 签名密钥（HMAC-SHA256）；留空自动生成到 `data/secret.key` |
| `WEBHOOK_URL` | 审核事件外推地址，留空关闭 |
| `SITE_NAME` | 站点名，默认「开箱商城」 |
| `ALLOW_ORIGIN` | CORS 允许来源，默认 `*` |
| `UPLOAD_MAX_MB` | 上传体积上限（MB），默认 3 |
| `STATIC_ROOT` / `DATA_DIR` | 静态根 / 数据目录 |
| `MENGBOT_API_BASE` | MengBot 账号服务地址，默认 `https://pay.mengbot.com.cn`（只用来问 `/api/auth/me`） |
| `MENGBOT_ADMIN_SECRET` | 与 pay 的 `PAY_ADMIN_SECRET` 一致；配了才认服务票（管理台内置面板）与 `pay_admin` 会话，也才能用 `/api/auth/sso` |

配置文件：`cp server/config.example.json server/config.json` 后按需修改；
**环境变量优先级高于配置文件**。`config.json` 已加入 `.gitignore`。

## 目录说明

```
server/
├── server.mjs              # 入口：路由、静态托管、启动编排
├── lib/
│   ├── http.mjs            # 请求解析、JSON 响应、静态文件、CORS、限流、路径穿越防护
│   ├── auth.mjs            # scrypt 密码哈希 + HMAC-SHA256 自签 token
│   ├── db.mjs              # JSON 原子存储（tmp + rename）、结构迁移、密钥持久化
│   ├── projects.mjs        # 作品业务：校验、落盘、检索、审核、统计
│   └── push.mjs            # SSE 广播中心 + 外部 webhook 推送
├── scripts/smoke.mjs       # 全链路自测
├── deploy/                 # nginx / systemd / Dockerfile
├── config.example.json     # 配置样例
├── .env.example            # 环境变量样例
└── data/                   # 运行时数据（已 gitignore）
    ├── db.json             # 用户 + 作品
    ├── secret.key          # token 密钥
    ├── uploads/<id>/       # 投稿产物：index.html、cover.png|jpg|webp
    └── logs/
        ├── audit.log       # 审核事件 JSONL
        └── admin-init.txt  # 自动生成的管理员密码（只生成一次）
```

## 接口一览

统一前缀 `/api`，返回 JSON。错误体固定为 `{ "error": { "code": "...", "message": "中文说明" } }`。
鉴权头：`Authorization: Bearer <token>`；token 自签 HMAC-SHA256，有效期 7 天。

### 账号（商城前台只有 MengBot 账号一条通道）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/mengbot` | 浏览器带 `.mengbot.com.cn` 的 `mengbot_session` Cookie → `{token,user,mengbot:{email,name}}`；首次登录按邮箱建本地用户（随机口令、不可本地登录） |
| GET | `/api/auth/me` | 需登录 → `{user}` |
| GET | `/api/auth/session` | `{ok,user,source:"local"|"mengbot-cookie"}`；管理台挂在 admin 域时可免登录识别 |
| POST | `/api/auth/sso` | `{token}`（pay 签发的 `admin_users` 会话票）→ 换本地 admin token |
| POST | `/api/auth/login` | 只留给商城管理员（`/admin/` 登录门）；普通账号返回 403 `mengbot_only` |
| POST | `/api/auth/register` | 已下线，固定返回 410 `mengbot_only` |

> 商城不再有本地注册与用户密码登录；用户身份只来自 MengBot 账号（`cloud.mengbot.com.cn`）。
> 前端登录流程：点「用 MengBot 账号登录」→ 小窗/整页跳到账号页 → 回来后 `POST /api/auth/mengbot` 换会话 →
> 站内弹「确认回跳」（说明登录成谁、确认后回到刚才的位置：投稿 / 我的投稿）。

### 作品

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/projects?q=&tag=&model=&type=&author=&limit=&offset=` | 公开列表 + 检索，仅 `status=published` → `{items,total}`（见下「检索参数」） |
| GET | `/api/projects/:id` | 详情；未公开时仅作者本人或管理员可读 |
| POST | `/api/projects` | 需登录，提交投稿 → `{project}`，`status=pending` |
| POST | `/api/projects/:id/resubmit` | 需登录且为作者本人；`rejected`/`offline` 的作品改完重投 → 回到 `pending`（不传文件即沿用原文件，没带的字段沿用原值） |
| GET | `/api/me/projects` | 需登录，我的全部投稿（含 pending/rejected/offline，带 `reviewNote` 驳回原因） |

投稿体：

```jsonc
{
  "title": "标题（<=60 字符）",
  "tagline": "一句话简介（<=120）",
  "taglineEn": "英文副标（可选）",
  "type": "game",
  "tags": ["canvas", "零依赖"],
  "accent": "#6ee7ff",
  "model": { "name": "Claude Fable 5.2", "vendor": "Anthropic", "short": "Fable 5.2" },
  "source": { "label": "原始提示词", "href": "https://example.com/p" },
  "authorName": "展示用作者名（可选）",
  "prompt": "提示词正文（<=20000 字符）",
  "promptZh": "中文提示词（可选）",
  "metrics": [{ "k": "构建", "v": "1 轮提示" }],
  "entryHtml": "base64 的 index.html（解码后 <=3MB）",
  "coverDataUrl": "data:image/png;base64,...（<=1.5MB，png/jpeg/webp）"
}
```

产物落到 `data/uploads/<id>/`，返回 `demo=/uploads/<id>/index.html`、`cover=/uploads/<id>/cover.<ext>`。

### 检索参数

`GET /api/projects` 在原有 `q / model / type / author` 上补齐了 `tag` 与分页；返回值仍是 `{ items, total }`，
前端（`web/market.js`）只读 `items`，所以新增字段是纯增量。

| 参数 | 匹配方式 | 说明 |
| --- | --- | --- |
| `q` | 模糊（子串，不区分大小写） | 在 title / tagline / taglineEn / type / tags / 作者名 / 模型名 / 提示词里找词 |
| `tag` | 精确（不区分大小写） | 单个标签完全相等，如 `FPS` |
| `model` | 精确或互相包含 | 命中模型的 name / vendor / short |
| `type` | 精确（不区分大小写） | 如 `game`、`tool` |
| `author` | 精确 | 作者 id 或作者名 |
| `limit` | —— | 每页条数，默认 20，最大 50；`<=0` 收敛为 1，`>50` 收敛为 50，非数字回默认 20 |
| `offset` | —— | 起始偏移，默认 0；负数收敛为 0，非数字回默认 0 |

- `total` 是**过滤后、分页前**的总数，用来翻页。
- **一个检索参数都不带**时（`GET /api/projects`）不做分页，返回全部 published、顺序与以前一致。
- 只要带了任意一个检索/分页参数（含 `limit=`、`offset=`），就按 `limit` 分页，默认一页 20 条。
- 每个 item 稳定给出这些字段（缺失给空值，不省略）：`id`、`title`、`tagline`、`type`、`tags[]`、`accent`、`author`（`{id,name}`）、`model`（`{name,vendor,short}`）、`promptZh`、`promptEn`（英文原文，等于 `prompt`）、`demoUrl`（等于 `demo`）、`createdAt`。

示例：

```sh
# 按关键词找作品（模糊）
curl -s 'http://127.0.0.1:8790/api/projects?q=%E6%8F%90%E7%A4%BA%E8%AF%8D'

# 按标签精确找
curl -s 'http://127.0.0.1:8790/api/projects?tag=FPS'

# 按模型找
curl -s 'http://127.0.0.1:8790/api/projects?model=DeepSeek'

# 组合 + 分页（第 2 页，每页 5 条）
curl -s 'http://127.0.0.1:8790/api/projects?type=game&limit=5&offset=5'

# 只看总数：q= 空串也能触发分页，读 total
curl -s 'http://127.0.0.1:8790/api/projects?q=&limit=1'
```

自测（起临时实例，三种查询 + 分页 + 越界收敛全部走真实 HTTP）：

```sh
node server/scripts/search-check.mjs
```

### 管理端（三条通道任一成立：本地 admin token / 60 秒服务票 / pay_admin 会话）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/admin/queue` | 待审队列，按 createdAt 升序 |
| GET | `/api/admin/projects?status=&q=&tag=&model=&page=&pageSize=&sort=&order=` | 分页列表 → `{items,total,page,pageSize,pages}`；`status=all\|pending\|published\|rejected\|offline`，待审默认按时间升序（先来的先审） |
| POST | `/api/admin/projects/:id/review` | `{decision:"approve"\|"reject", note?}`（驳回原因最多 500 字，写进 `reviewNote`） |
| POST | `/api/admin/projects/:id/status` | `{status:"published"\|"offline"}` |
| POST | `/api/admin/projects/:id/featured` | `{featured:true\|false}` 推荐位（与应用商城同名字段） |
| POST | `/api/admin/projects/:id/version` | `{version}` 版本号（自动去掉 `v` 前缀，最多 24 字符） |
| GET | `/api/admin/audit?limit=50` | 最近操作（audit.log 尾部，新的在前），管理台展示“谁审的” |
| GET | `/api/admin/stats` | `{pending,published,offline,rejected,featured,users,today}`（today = 今日新增投稿） |
| GET | `/api/admin/events` | SSE 事件流，token 可用 `?token=` 或请求头 |

管理台（`admin.mengbot.com.cn` → 市场 → 提示词商城）不直接持有商城账号：pay 每次请求现签一张 60 秒服务票，
放在 `x-promptmall-service` 头里；票里带操作人邮箱，商城侧据此写审计。两条通道都要求
`MENGBOT_ADMIN_SECRET`（= pay 的 `PAY_ADMIN_SECRET`）一致，没配就只认本地管理员 token。

### 其它

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 免鉴权探测：`{ok,name,version,time,counts:{pending,published,users}}` |

静态托管：`/` 直接来自 `web/`（同域，无 CORS 问题）；
`/uploads/**` 来自 `data/uploads`；`/server/**` 与隐藏路径不对外暴露。

## 事件与推送

审核 / 上架 / 下架都会做三件事：

1. SSE 广播给所有管理员连接：
   `data: {"type":"project.pending|project.published|project.rejected|project.offline","project":{...},"at":1700000000}`
   心跳：每 25 秒一行 `: ping`。
2. 追加 `data/logs/audit.log`（JSONL，含操作人、备注、当时在线的 SSE 连接数）。
3. 配了 `WEBHOOK_URL` 时 POST `{title,text,event,project,at}`，兼容企业微信 / 钉钉 / Server酱 的 `text` 字段。

前端订阅示例：

```js
const es = new EventSource('/api/admin/events?token=' + encodeURIComponent(token));
es.onmessage = (e) => {
  const payload = JSON.parse(e.data);
  if (payload.type === 'project.published') refreshQueue();
};
```

## 安全与限制

- 密码：`scrypt(N=16384,r=8,p=1)` + 16 字节随机盐，存 `scrypt$N$r$p$salt$hash`。
- token：`header.payload.sig`，base64url + HMAC-SHA256，载荷含 `sub/role/exp`，7 天过期。
- 统一登录：前台与管理端都走 **MengBot OIDC**（authorization_code + PKCE S256 + client_secret_basic），
  回调只下发 **120 秒一次性 HttpOnly 票据**（HMAC 签名 + jti 防重放），前端再用票据换本地 token —— token 不进 URL。
  配置：`MENGBOT_OIDC_ISSUER` / `MENGBOT_OIDC_CLIENT_ID` / `MENGBOT_OIDC_CLIENT_SECRET` / `MENGBOT_OIDC_REDIRECT_URI`；
  管理员绑定：`MENGBOT_ADMIN_EMAIL` 命中的 MengBot 邮箱登录即 role=admin（本地口令退为应急入口）。
- 限流：口令登录 / 注册每 IP 每 10 分钟 20 次；**MengBot 会话换取 / 轮询（`POST /api/auth/mengbot`）单独 300 次 / 10 分钟**——前端登录小窗每 4 秒确认一次，共用 20 次的额度会让「登录成功却换不到 token」；投稿每用户每小时 10 次 → 429 + `Retry-After`。
- 体积：JSON body 上限 6MB；`entryHtml` 解码后 ≤3MB；封面 ≤1.5MB 且仅 png/jpeg/webp。
- 路径穿越：所有静态请求解析后必须落在根目录内，`..`、`%2e%2e`、`\0` 一律拒绝。
- 管理接口：`role` 不等于 `admin` 直接 403；SSE 支持 query token，仅该接口。

## 统一登录（MengBot OIDC）

商城不建第二套账号。前台「登录/投稿」与管理端登录门都是同一条链路：

```
GET  /api/auth/oidc/start?intent=submit|mine|admin
     → 302 https://accounts.mengbot.com.cn/auth
           ?response_type=code&client_id=prompt-mall-cloud&redirect_uri=…
           &scope=openid profile email offline_access&state=…&nonce=…
           &code_challenge=…&code_challenge_method=S256
GET  /api/auth/oidc/callback?code=&state=
     → state 一次性校验 → code+verifier 换 token → /me 取 email
     → 按邮箱找/建本地用户（MENGBOT_ADMIN_EMAIL 命中则 role=admin）
     → Set-Cookie mall_sso=<120s 一次性票据>; 302 回 /?from=cloud
POST /api/auth/mengbot   （带上票据）
     → 票据消费一次即作废 → 签发商城本地 token（7 天）
```

- 端点全部走 `/.well-known/openid-configuration` 发现，不硬编码路径（各家 Issuer 布局不同）。
- 失败一律 302 回站内并带 `login_error=<code>`，前端把原因显示在登录弹窗里，**不留白页**。
- 旧通道（读 `.mengbot.com.cn` 的 `mengbot_session` Cookie 再问 pay `/api/auth/me`）保留为回退，
  但主路径不再依赖跨站 Cookie。
- 在 MengBot 侧注册客户端用 `server/lib/oidc.mjs` 的 `oidcClientRegistration()` 打印，形如：

```js
{
  client_id: "prompt-mall-cloud",
  client_secret: "<你生成的密钥>",
  redirect_uris: [
    "https://prompt.mengbot.com.cn/api/auth/oidc/callback",
    "http://127.0.0.1:8790/api/auth/oidc/callback"
  ],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "client_secret_basic",
  scope: "openid profile email offline_access"
}
```

## 备份与迁移

数据全在 `server/data/`（或 `--data` 指定目录）：

```sh
# 热备份：db.json 是 tmp+rename 原子写，直接复制不会读到半个文件
tar czf market-$(date +%F).tar.gz -C server data

# 恢复
tar xzf market-2026-11-13.tar.gz -C server
```

`data/secret.key` 决定 token 签名，换机器时一起带走，否则所有人都要重新登录。
库结构带 `version` 字段，启动时自动做向前兼容迁移（补默认字段、补缺失的 `files`/`status`）。

## 部署

```sh
# nginx 反代（同一台机器，Node 只监听 127.0.0.1:8790）
sudo cp server/deploy/nginx.conf /etc/nginx/conf.d/prompt-mall.conf
sudo nginx -t && sudo systemctl reload nginx

# systemd
sudo cp server/deploy/prompt-mall.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now market
sudo journalctl -u market -f

# Docker（构建上下文是项目根 prompt-mall/，web/ 会一起打进镜像）
docker build -f server/deploy/Dockerfile -t mengbot-prompt-mall .
docker run -d --name market -p 8790:8790 \
  -e ADMIN_USER=admin -e ADMIN_PASSWORD='换成你的强密码' \
  -v market-data:/data mengbot-prompt-mall
```

## 常见问题

**Q：启动后首页 404？**
静态根默认是 `web/`（`server/` 的同级目录）。用 `--root` 指到含 `index.html` 的目录。

**Q：忘了管理员密码？**
两种办法：① 停服后删掉 `data/db.json` 里该用户，重启让 `ADMIN_USER/ADMIN_PASSWORD` 重新建；
② 临时改 `ADMIN_USER` 换个新名字启动，会自动追加一个管理员。

**Q：SSE 连不上 / 事件延迟？**
反代必须关缓冲：`proxy_buffering off`、`proxy_cache off`、`gzip off`、`proxy_read_timeout` 拉长。
Nginx 默认 60 秒断流，本服务的 25 秒心跳能保活；若前面还有 CDN，同样要关缓冲。

**Q：投稿报 `file_too_large`？**
`entryHtml` 解码后超过 3MB 或封面超过 1.5MB。压缩封面、拆掉内嵌字体/纹理再传；
确需放宽时改 `UPLOAD_MAX_MB`（硬上限仍是 3MB / 1.5MB 按契约）。

**Q：token 换机器后全部失效？**
`data/secret.key` 没跟着迁移。带上它，或显式设 `SECRET` 固定密钥。

**Q：数据库坏了怎么办？**
启动会报「数据库文件已损坏」。恢复到最近备份即可；`data/uploads/` 里的产物不受影响。
