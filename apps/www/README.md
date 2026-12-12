# MengBot 官网（apps/www）

中文优先的零依赖静态站：没有框架、没有 npm 依赖、没有任何外链（不引 CDN、不引在线字体、不引统计脚本）。
接口契约见 [docs/adr/0002-official-site-and-leads.md](../../docs/adr/0002-official-site-and-leads.md)。

## 目录

```text
apps/www/
  index.html        品牌首页：是什么 / 能做什么 / 产品矩阵 / 价格 / 信任区 / FAQ
  business.html     商务与合作：企业版、私有部署、API 与插件接入、渠道分销、团队培训、Teams
  contact.html      联系我们：留言表单 + 客服联系方式
  legal.html        条款与隐私：服务范围 / 账号与数据 / 退款与发票 / 隐私与联系
  404.html          兜底页
  styles.css        全部样式（深色底 + 品牌橙渐变，移动端优先）
  app.js            登录态 / 价格渲染 / 联系表单 / 移动端菜单 / 滚动入场
  assets/           logo.svg、favicon.svg、og.svg、icon.png（图标复用 server/pay/icon.png）
  data/plans.json   构建产物，从 packages/contracts 生成，不要手改
  scripts/build.mjs 构建脚本（零依赖）
  robots.txt sitemap.xml
```

## 本地预览

接口没起的时候页面照样完整可读：价格显示「以购买页为准」，联系页用内置默认联系方式。

```bash
# 1) 直接预览源码目录（改完刷新即可见）
python -m http.server 8080 -d apps/www

# 2) 或者预览构建产物
node apps/www/scripts/build.mjs
python -m http.server 8081 -d apps/www/dist
```

打开 http://127.0.0.1:8080/ 、/business.html 、/contact.html 。
预览时 `/api/*` 会 404，这是预期行为，不是页面坏了。

## 构建

```bash
node apps/www/scripts/build.mjs
```

做的事：

1. 读 `packages/contracts` 的 `SUBSCRIPTION_PLANS` / `UNLOCK_SKUS`（唯一价格来源），写 `data/plans.json`；
   - 优先 `import packages/contracts/dist/index.js`；
   - dist 不存在，或 dist 里的套餐比 `src/index.ts` 少（价格改在 src 却没重新 build），就退回 src 文本解析并打印提示；
     消除提示的办法：`cd packages/contracts && pnpm build`。
2. 把站点文件复制到 `apps/www/dist`（先清空，产物可整套替换）。
3. 校验页面里 `<script src>` / `<link href>` / `<img src>` / CSS `url()` 引用的本地资源都存在，打印清单（含文件大小与 sha1 前 8 位）。
   有缺失时退出码为 1。

## 部署

静态产物部署到 `/opt/mengbot/market/www`（HK 线上实际路径），Caddy 用 `file_server` 直接发（卷挂载 `/srv/market`）。
域名：`www.mengbot.com.cn` / `www.mengbot.com.cn` / 裸域 `mengbot.com.cn` 共用 `site_local` 片段。

站内只有 `/api/*` 需要网关映射（Caddy 规则：`/api/auth/*`、`/api/v1/*`、`/api/public/*` → 统一 API，其余 `file_server`，
不在白名单里的路径回 404）。**这三条是登录态、实时价格、客服联系方式的前提**：少了它们，`/api/*` 会落到静态站的
404 分支，页面永远显示「登录」、价格永远显示「以购买页为准」。线上真值以 HK 边缘容器 `/etc/caddy/Caddyfile`
（宿主 `/opt/mengbot/deploy/edge/Caddyfile`）的 `(site_local)` 片段为准。

移动端说明页已并入下载页（2026-11-21）：`/mobile.html`（以及 `/mobile`）在边缘 302 到
`https://app.mengbot.com.cn/download.html`，首页 iOS / Android 两张卡片也直接指向下载页。
`mobile.html` 文件保留只为回滚，不再维护内容。

跨产品入口一律写绝对地址，不依赖重定向，因此官网不会因为某个子域没配而断链：

| 入口 | 地址 |
| --- | --- |
| 登录 / 账号 | `https://cloud.mengbot.com.cn/account`（`.com.cn` 那套仍在用） |
| 下载 | `https://app.mengbot.com.cn/download.html`（移动端入口也在这里） |
| 订阅 / 购买 | `https://pay.mengbot.com.cn/subscribe`（价格卡片的 CTA 带 `?sku=`） |
| 市场 | `https://market.mengbot.com.cn/` |
| 提示词商城 | `https://prompt.mengbot.com.cn/` |
| 文档 | `https://docs.mengbot.com.cn/` |
| 法务 | 官网自己的 `./legal.html`（用户协议 / 隐私 / 退款都在这一页的四节里） |

外链统一带 `rel="noopener"`；这些是正文里的导航链接，不是资源引用（没有外部 js / css / 字体 / 图片）。

页脚备案号是占位 `[[ICP]]`，拿到备案号后替换 `index.html` / `business.html` / `contact.html` / `404.html` 里的这一处。

## 接口（本页只用这四个）

| 方法 | 路径 | 用途 | 失败时的表现 |
| --- | --- | --- | --- |
| GET | `/api/auth/me` | 登录态（同源 Cookie） | 401 或网络错误 → 顶栏显示「登录 / 免费下载」 |
| GET | `/api/v1/market/plans` | 实时价格 | 回退 `./data/plans.json`；再失败则显示「以购买页为准」 |
| GET | `/api/public/site` | 客服邮箱 / 电话 / 微信 / QQ / 工作时间 / 公告 | 用内置默认值（邮箱 `mengbot996@163.com`，其余「暂未公开」） |
| POST | `/api/public/leads` | 提交线索 | 中文提示 + 邮件兜底 |

提交线索的请求体（`content-type: application/json`，`credentials: 'same-origin'`）：

```json
{ "name": "张三", "contact": "13800138000", "contactType": "phone",
  "company": "某某科技", "role": "CTO", "interest": "enterprise",
  "message": "想了解私有部署", "page": "/contact.html",
  "source": "baidu", "utm": { "source": "baidu", "medium": "cpc" } }
```

- `contactType`：`phone | email | wechat | qq | other`
- `interest`：`personal | team | enterprise | api | partner | other`
- 蜜罐字段 `hp` 是隐藏输入框（`tabindex=-1`、`aria-hidden`）；非空时后端返回 200 但不入库。
- 429 会带 `retryAfter`（秒），页面按键值倒计时后再放开提交按钮。
- `utm_*` 从 URL 查询串里取，`source` 取 `utm_source`。

### 登录态

官网不新建账号体系，只读 `/api/auth/me`。要让 `www` 认出已登录，两件事都要成立：

1. pay 服务把会话 Cookie 提到父域：`MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn`（HK 线上 `.env` 已设置；`.com.cn` 那套写 `.mengbot.com.cn`）。
2. 边缘把 `/api/auth/*` 反代到 pay（见上面「部署」一节），否则 `www` 上的 `/api/auth/me` 是静态站的 404。

认出来之后右上角是「头像 + 用户名」的按钮：点头像展开下拉，里面有
**用户信息**（`https://cloud.mengbot.com.cn/account?panel=profile`，账户页支持面板深链）与
**退出登录**（`POST /api/auth/logout`，吊销这条会话并清掉父域 Cookie，页面随即回到「登录 / 免费下载」）。
头像取 `/api/auth/me` 返回的 `avatarUrl`（云端存的 data URL），没有就显示昵称首字母。
点页面空白处或按 Esc 收起下拉；手机宽度下名字收进菜单，只留头像，避免把「免费下载」挤成竖排。

未登录、`/api/auth/me` 401、或接口不可用时，一律渲染「登录 / 免费下载」，页面不因此报错。

## 约定

- **价格只来自契约**：页面不写死任何金额。接口和 `data/plans.json` 都拿不到时，卡片显示「以购买页为准」并给购买页链接。
- **文案不吹牛**：不写客户 logo、用户量、奖项、融资，不承诺没做出来的能力；说不清的就写「按需求报」。
- **无外链**：不引外部 js / css / 字体 / 图片 / 统计。埋点位置留在 `app.js` 末尾的注释里（`window.__mengbotTrack`），真要接的时候在网关侧注入。
- **可访问性**：语义标签、每个输入有 `<label>`、`:focus-visible` 有可见焦点、表单状态用 `role="status" aria-live="polite"`、滚动入场尊重 `prefers-reduced-motion`。
- **无 JS 也能读**：正文、价格档位说明、联系方式、FAQ 全部是静态 HTML；表单无法用脚本提交时给了邮件兜底链接。

## 验收（改完自己跑一遍）

```bash
node --check apps/www/app.js
node apps/www/scripts/build.mjs
python -m http.server 8080 -d apps/www/dist
# 另开一个终端：
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/business.html
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/contact.html
grep -n "api/public/leads" apps/www/contact.html
# 站内根路径链接应该只剩 /api/*（其余都是 ./ 或绝对地址）
grep -nE 'href="/[a-z]' apps/www/*.html apps/www/app.js
# 外部资源引用（script/link/img/url）：只应命中 <link rel="canonical">
grep -nE '<(script|img)[^>]+src="https?://' apps/www/*.html
```

前一条应无输出；后一条应无输出——页面里没有外部 js / css / 图片引用，canonical 与 og 里的绝对地址是元信息，不是资源。
