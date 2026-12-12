# MengBot 资产中枢（market）

五类资产（技能 / 应用 / MCP / 团队模板 / 员工模板）的公开店铺。**静态站，零依赖，纯 Node 生成。**

## 本地预览

```bash
cd apps/market
node scripts/extract.mjs   # 从现有仓库抽取数据 -> data/*.json
node scripts/build.mjs     # 生成 dist/cn 与 dist/global
node scripts/serve.mjs     # http://127.0.0.1:8090/
```

**单域名**：国内版在 `/`，国际版在 `/intl/`（旧 `/global/` 301 到 `/intl/`）。
构建时给国际版加 `/intl` 前缀（链接、资源、sitemap 全部带上），部署用 Caddy `handle_path /intl/*`。

## 目录

```
apps/market/
  data/           资产归一后的 JSON（skills/apps/mcp/teams/staff）
  scripts/
    extract.mjs   从 skills/、server/apps-cn.ts、mengbot-teams、魔搭种子抽取
    sync-client-files.mjs  从 ../mengbot-teams 复制模板库快照到 data/client-files/
    build.mjs     data -> dist/<region>/ HTML + 客户端数据（data/apps.json、files/）
    verify-client-files.mjs 校验构建产物里的 apps.json / catalog.json / 安装链接
    serve.mjs     本地静态预览
  assets/         styles.css / search.js / favicon.svg（无外部依赖）
  dist/           构建产物（cn / global）
```

## 客户端拉取的数据

构建时在 `dist/<region>/` 下额外产出两份客户端可直接拉取的数据（CN 与国际版各一份）：

- `data/apps.json`：应用库索引。数组，元素 `{slug,label,blurb,categories,region}`；只收录 `regions` 含 `cn` 的应用
- `files/`：模板库快照。保持相对路径（`catalog.json`、`packages/…`、`teams/…`），并补齐 `files/packages/zh/<id>.md` 安装包

`files/` 的源是 `data/client-files/`（`node scripts/sync-client-files.mjs` 从同级 `mengbot-teams` 仓库复制 `catalog.json` + `packages/` + `teams/`，可重复执行，删掉重建），
构建时再叠加本仓库 `packages/*.md` 作为安装包。改完跑 `node scripts/verify-client-files.mjs` 自检。

## 布局

三栏：左侧分类筛选，中间列表（大屏三列，每页 16 条，前端分页，支持 ?page=N），右侧站点数据 + 广告位 + 热门。
顶栏只留站点级入口（首页 / 交流群 / 关于）；技能、连接器等资产类型统一由列表上方的分类胶囊（quick-nav）切换，
同一组入口不再同时出现在顶栏、左栏和列表上方。
卡片带厂商图标（飞书、企微、钉钉、微信、金山、语雀、QQ邮箱、百度网盘…；MCP 用魔搭 logo），无图标的用首字色块。
波普风深色主题（#08080c 底、霓虹紫/橙/青、硬阴影、点阵背景），零外部依赖。

## 站点数据（右栏）

右栏「站点数据」显示历史访问量、今日访问量和在线人数，数据来自 Umami 聚合：

- 正式环境：页面每次加载（含刷新、跳转）拉一次 `GET /api/v1/market/overview`（cloud-api 公开接口，
  服务端持 Umami Key，30 秒缓存）。**页面不轮询、不自动刷新数字**，用户刷新或点进新页才更新。
- 历史 / 今日为页面浏览量（按中国时区切日）；在线为**最近 10 分钟有访问的访客数**，不是“当前这一秒的人数”。
- 服务端需要 `UMAMI_URL`、`UMAMI_API_KEY`（或 `UMAMI_USERNAME` + `UMAMI_PASSWORD`）和 `UMAMI_WEBSITE_ID`，
  其中站点 id 必须与页面里 tracker 的 `data-website-id` 一致，否则显示的是别的站点。
- 本地预览：`serve.mjs` 用内存计数回答同形状的 `/api/overview`（按 HTML 浏览量累加、最近 10 分钟按来源
  去重记在线），不写 `data/stats.json`；Umami 未配置或不可用时页面保留「—」，不影响其它内容。

## 点赞与浏览

- 列表卡片显示 👁 浏览 / ♥ 点赞；详情页有「浏览」与「♥ 点赞」按钮
- 排序支持「默认 / 按浏览 / 按点赞」，URL 带 `?sort=views|likes`
- 预览服务的 API：`GET /api/stats`、`POST /api/like`、`POST /api/view`，数据落 `data/stats.json`；站点数据走 `GET /api/overview`（内存计数，不落盘，见上节）
- 部署到正式环境时，浏览 / 点赞接口按同一契约搬到云端，静态站自动对接；演示数据来自本地种子，上线前清空

## 内容管理（2026-11-09 修订）

- **团队模板以 `mengbot-teams/catalog.json` 为唯一来源**：`extract.mjs` 每次构建都从团队仓读取目录与包文件，
  写入 `data/teams.json` 与 `data/curated-teams.json`（后者只是给没有团队仓的构建机用的已发布快照）。
  站点「团队模板」与桌面端「社区模板」因此永远同一批、同样的 id 与安装链接，不再各维护一套。
- 技能/员工仍是**策展数据**：`data/curated-skills.json`、`curated-staff.json`（外部资产，保留作者与来源）
- 文件不存在或为空 = 该类型为空，首页统计仍显示 0，列表页给出空状态文案
- 当前技能 12 条，来自 skills.sh 高分榜（中文标题+中文摘要，保留作者与来源）
- 分类标签按中文标签合并去重（开发工具/开发者工具 → 开发工具）

## 模板来源

- **团队模板**：`mengbot-teams` 仓（`catalog.json` + `packages/`），与桌面端团队库同源；
  2026-11-09 起不再把 AO 工作流当团队模板上架（57 条已归档到 `backup/curated-teams-ao-20261109.json`）。
- **员工模板**：`scripts/sync-ao.mjs` 把 AO 的中文角色库转成策展数据
- 数据来自 npm 包：`agency-agents-zh`（276 个中文角色）
- 作者/来源/许可如实标注：Agency Orchestrator · jnMetaCode / GitHub / Apache-2.0
- 提示词里的 `{{变量}}` 是 AO 的运行时占位符，原样保留
- 运行前需要：`npm i agency-orchestrator agency-agents-zh yaml`（放在 AO_PKG 目录，默认 ../../tmp/ao）

## 首屏与按需加载（2026-11-12）

列表页（`/browse/ /skills/ /connectors/* /teams/ /workflows/ /staff/`）只把**第一页 16 条**写进 HTML，
其余条目放在 `data/list-<shelf>.json`（每条含渲染好的卡片 HTML）；用户翻页、搜索、点分类或排序时才取一次，
之后在内存里过滤。搜索页同理，索引在 `data/search-index.json`，不再内联进 `search.html`。

- `/browse/` 512KB → 20KB，`/staff/` 345KB → 26KB，`search.html` 123KB → 4.7KB（线上实测）
- 筛选状态写进 URL（`?page=`、`?cat=`、`?q=`、`?sort=`），可以直接分享，深链会自动加载整类
- 无 JS 时仍能看到第一页 16 条与分页之外的入口；卡片渲染仍只有 `build.mjs` 一处实现

## 上下架与推荐（与后台同源）

后台（admin.mengbot.com.cn「市场 → 条目」）的发布状态由 `server/pay` 保存，站点构建读同一份文件：

- `hidden`（下架）：列表页、详情页、搜索索引、sitemap 都不再生成；`files/catalog.json` 里去掉该团队，
  `files/teams/<slug>/`、`files/packages/zh/<id>.md`、`data/apps.json` 也一样去掉。发布后线上旧页面随目录清空消失。
- `featured`（推荐）：首页多一个「推荐」区块，并排在每个列表与客户端模板面板最前。
- `title/summary/tags`：后台改过的文案覆盖 `data/*.json` 里的原值。

读取顺序：`MARKET_OVERRIDES_FILE` → `data/market-overrides.json` → `data/overrides.json` → `/data/overrides.json`
→ `/data/market-overrides.json`（都读不到就是"全部上架"，与以前行为一致）。规则实现在
`scripts/overrides.mjs`，纯函数，有 `scripts/market-overrides.test.mjs` 覆盖。

发布：线上站点的构建在**香港 edge 主机**上跑（`/opt/mengbot/deploy/market-rebuild.sh`，systemd timer 每 30 秒）：
它用 `x-market-site-token` 调统一 API 的 `GET /api/market-site/overrides` 取发布状态，状态没变（md5 相同）就跳过；
变了就用 `node:24-slim` 容器跑 `scripts/build.mjs`，把 `dist/cn`、`dist/global` 与 `dist/cn/files` 同步到
`/opt/mengbot/market/{cn,global,teams-files}`，最后 `POST /api/market-site/site` 把结果报给后台看板。
所以后台保存后约 30–60 秒站点与客户端文件就是新的，不需要人手动发布。

## 数据来源脚本

- `scripts/extract.mjs`：技能/应用/模板/魔搭种子
- `scripts/sync-tencent.mjs`：腾讯云 MCP 广场（当前抓到第一页 30 条，写入 data/mcp-tencent.json，extract 时合并）
- 腾讯广场总共 1040 条，翻页接口未公开（页面是 SSR，URL 参数无效），后续找到 API 再全量同步

## 数据面板

右栏顶部是**站点数据**：今日访问 / 累计访问（由 POST /api/visit 统计，只算进站流量，不重复展示分类数量）。
每个条目的点赞/浏览显示在卡片与详情页；**浏览只在进入详情页时 +1**，点赞每浏览器一次。
数字按中文习惯显示（≥1 万显示「x.x 万」）。

## 打开 MengBot 的兼容处理

详情页的「添加到 MengBot / 打开 MengBot」走 `mengbot://` 深链：
- 安装了客户端：直接调起并进入安装/打开流程
- 没装或浏览器拦截：2 秒后出现「没有自动打开？下载桌面端，或直接在客户端内搜索本条安装。」提示（可关闭，下载指到 /download）
- `/download` 是本站在 `download/index.html` 的下载引导页（301 到 `/download/`），国际版在 `/intl/download/`
- 判定依据：期间页面失焦/隐藏视为已调起

## 复制

- 详情页 CTA 旁有「复制安装方式」：模板类复制 `mengbot://install?url=…`，其他复制「在 MengBot 客户端内搜索『标题』安装」
- 模板详情有「提示词」逐段复制，以及「复制全部」按钮

## 作者与来源

- 作者规则：**有作者写作者**（应用=厂商，MCP=发布者）；**作者是我们**（MengBot / MengBot Teams / 梦游）→ 「MengBot 原创」；**没有作者信息** → 「匿名」
- 详情页有「作者」「来源链接」两行：来源链接指向**作者地址**（GitHub 仓库 / 厂商官网），只显示「点击查看 ↗」不展示长地址
- 模板详情提供**提示词**列表（角色 prompt + playbook instructions），每段带「复制」按钮
- 数据来自 `extract.mjs`：应用用内置厂商表，MCP 用魔搭发布者与页面链接，模板读包 frontmatter 的 author

## 广告位

广告文案、链接都在 `data/ads.json`，`placement` 取 `rail`（右侧栏）或 `banner`（中间横幅）。
改完重跑 `build.mjs` 即可，不用动代码。

## 一键安装

团队模板、员工模板与技能详情页都有「添加到 MengBot」按钮，走 `mengbot://install?url=…` 深链，
指向 `market.mengbot.com.cn/files/packages/zh/<id>.md` 或 `/files/skills/<slug>.md`（协议允许的主机 + `.md`）：

- **模板/员工**：客户端打开模板导入面板，导入前可预览成员与文件；
- **技能**：`build.mjs` 为每条技能生成一个 SKILL.md（标题、摘要、来源与许可，正文不复制上游内容），
  客户端识别 `/files/skills/*.md` 后调用 `POST /api/skills-library/import-url` 写进技能库，
  **默认关闭**，由人在技能库里审阅后启用。

应用与 MCP 暂无安装物，仍以「打开 MengBot」深链兜底。

## 设计约束

- **只公开摘要**：安装物、连接配置、工具白名单不在网页上，客户端经鉴权获取。
- **零境外依赖**：字体走系统栈，图片/样式/脚本全部自托管，不引 Google Fonts 或境外 CDN。
- **一份源数据、两份产物**：`regions` 字段决定条目进哪个产物；CN 产物里不存在国内用不了的条目。
- 无数据库、无运行时依赖；SEO 用静态 HTML + sitemap.xml + robots.txt。

## 部署（等 Docker/服务器可用）

nginx 静态托管：

```yaml
services:
  market:
    image: nginx:alpine
    volumes:
      - ./dist:/usr/share/nginx/html:ro
    expose: ["80"]
```

Caddy 边缘（与现有 teams/cloud 同一个 443）：

```
market.mengbot.com.cn {
  root * /srv/market/cn
  encode zstd gzip
  file_server
}
```

国际版同法，root 指到 `/srv/market/global`。

## 下一步（资源补齐）

- 魔搭全量（12,892 条）：注册拿 token，走 `PUT https://modelscope.cn/openapi/v1/mcp/servers`
- 腾讯云 MCP 广场：56 个腾讯官方，人工精选进 `data/mcp.json`
- 应用目录：国际版接 Composio 清单（`app` kind，regions 含 global）
- 运行时 API：`server/routes/market.ts` + 市场 MCP server（鉴权、限流、安装上报）