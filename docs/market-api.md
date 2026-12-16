> 说明：本文中 `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# 应用商城 / 模板商城：静态站不动，数据与交互走 api.mengbot.com.cn

> 目标（2026-11-09 定）：**市场网页依旧是静态站**；客户端与第三方通过 `api.mengbot.com.cn` 拿目录数据和
> 每个条目的**静态明细地址**；浏览/点赞/安装这些交互数据存数据库；admin 的上架/下架与 API 交互，
> 客户端看到的结果与后台一致；每个用户在客户端都走同一套 API。

## 现状

| 面 | 现在 |
|---|---|
| 市场网页 | 构建期把 `apps/market/data/*.json` 生成为静态 HTML（`/skills/<slug>.html` 等），Caddy 直接发文件 |
| 客户端·应用 | `market.mengbot.com.cn/data/apps.json`（`server/market-apps.ts`，10 分钟缓存） |
| 客户端·模板 | `market.mengbot.com.cn/files/catalog.json`（`server/team-library.ts`） |
| 交互 | 边缘 `stats` 容器的 JSON 文件（`stats.json`），数据库里没有 |
| admin | pay 服务 `/api/admin/market/*`：读写 `kv.market_overrides`；改完要点"重建静态站" |
| 统一 API | `api.mengbot.com.cn` → <origin-ip>:18088，仅放行 `/api/v1/*` 与 `/health` |

## 目标（与本仓库已实现的部分）

```
客户端 ──GET /api/v1/market/catalog?type=apps|teams|…──┐
        ──GET /api/v1/market/items/:type/:id───────────┤ api.mengbot.com.cn ─→ pay 服务（Baidu）─→ PostgreSQL
        ──POST /api/v1/market/events (view/like/install)┤                                  market_events
市场网页 ──fetch 同上（计数、上下架即时状态）───────────┘
静态站（HTML/明细页/安装物 .md）保持不变：API 返回 detailUrl / installUrl 指向它们
```

- **静态依旧是静态**：页面、SEO、安装物 `.md` 都在 `market.mengbot.com.cn`，API 只给地址。
- **交互入库**：新表 `market_events`；点赞用 `(type,item_id,actor)` 唯一索引去重，`actor` 是哈希后的随机设备号。
- **上下架即时**：admin 写 `kv.market_overrides` 后，API 每次请求合并（`hidden` 不出现，`featured`/标题/摘要覆盖生效）；
  静态站重建只影响"网页快照"，不再影响客户端看到的目录。
- **客户端统一入口**：应用、模板（以及后续技能）都从 `api.mengbot.com.cn/api/v1/market/*` 取；保留内置目录兜底。

## 已实现（P1）

新增 [`server/pay/market-api.ts`](../server/pay/market-api.ts)：详情地址、安装地址、条目合并、事件解析、计数聚合（纯函数，可测）。
[`server/pay/server.ts`](../server/pay/server.ts) 新增公开路由（无需令牌，按 IP 限流，CORS 仅放行市场域名/本地预览）：

| 方法 | 路径 | 返回 |
|---|---|---|
| GET | `/api/v1/market/items?type=apps&page=1&pageSize=24&region=cn` | 分页列表 `{type,region,page,pageSize,total,pages,totals,items[]}`（`pageSize` 上限 100） |
| GET | `/api/v1/market/items/:type/:id?region=` | 单条（`detailUrl`、可选 `installUrl`、`stats`） |
| GET | `/api/v1/market/teams?format=catalog` | 团队目录原样（`mengbot.catalog`，文件仍在市场域名） |
| GET | `/api/v1/market/stats?type=&id=` | `{views,likes,installs}`（不带 id 给全量 map） |
| POST | `/api/v1/market/events` | `{type,id,kind:"view"\|"like"\|"install",actor?,client?,version?}` → `{ok,stats}` |

条目线格式：

```json
{ "type":"teams", "id":"seo-growth", "title":"SEO 增长团队", "summary":"…", "category":"营销",
  "tags":["…"], "author":"MengBot 原创", "featured":false,
  "detailUrl":"https://market.mengbot.com.cn/teams/seo-growth.html",
  "installUrl":"https://market.mengbot.com.cn/files/packages/zh/seo-growth.md",
  "stats":{"views":0,"likes":0,"installs":0} }
```

数据库（`ensureReady` 里建表）：

```sql
create table if not exists market_events (
  id bigserial primary key, type text not null, item_id text not null, kind text not null,
  actor text not null, client text not null default 'api', version text not null default '',
  at timestamptz not null default now());
create index if not exists market_events_item_idx on market_events (type, item_id);
create unique index if not exists market_events_like_once on market_events (type, item_id, actor) where kind = 'like';
```

本地冒烟（JSON 模式，无数据库）：`catalog` 返回 8 个团队模板并带 `detailUrl`/`installUrl`；单条技能返回
`/skills/skills-sh~playwright-cli.html`；事件因无数据库返回 `503 统计未启用`；未知条目 404。单测 9 条见
[`server/pay/market-api.test.ts`](../server/pay/market-api.test.ts)。

## 待做

1. **部署**：按"本地构建镜像 → scp → docker load"上百度云，重启 pay 容器；`api.mengbot.com.cn/api/v1/market/catalog` 探活。
2. **客户端（P2）**：`server/market-apps.ts`、`server/team-library.ts` 改读 API（`MB_MARKET_API_BASE` 可回滚），
   打开详情/安装成功各上报一次 `view`/`install`；保留下架即消失、断网用上次缓存的体验。发 0.1.18x。
3. **市场网页（P3）**：`stats.js` 改调 API 计数与 `events`，边缘 `stats` 容器与 `stats.json` 下线；
   "重建静态站"从必须步骤降级为可选的 SEO 快照刷新。
4. **管理端**：上下架/置顶已有接口，补一个"API 视角"的即时刷新提示即可。


## 部署布局（2026-11-09 起的真实状态）

| 位置 | 内容 |
|---|---|
| 市场静态站 `/opt/mengbot/market/{cn,global}` | HTML 页面；Caddy 直接 file_server（`/intl/*` → global） |
| `/opt/mengbot/market/teams-files` | **`/files/*` 的实际根目录**：`catalog.json` + `packages/zh/*.md` + `teams/<slug>/*`；发布时用 `dist/cn/files` 整体替换 |
| 百度 `/opt/mengbot/market-data` | pay 容器只读挂到 `/data/market`：`apps.json`、`curated-*.json` 等目录数据 |
| 百度 pay 容器 | 镜像 `mengbot-pay:latest`（旧镜像留 `mengbot-pay:previous` 回滚），端口 `127.0.0.1:18788` |
| 香港 SSH | 只接受 publickey，本机钥匙 `~/.ssh/mengbot_hk` |

发布动作：`sync-client-files.mjs`（从 mengbot-teams 同步）→ `build.mjs` → 打包 `dist/{cn,global}` 到 `/opt/mengbot/market`，再把 `dist/cn/files` 覆盖到 `/opt/mengbot/market/teams-files`；API 侧只需替换 `market-data`（团队目录由 API 现取 `/files/catalog.json`，5 分钟缓存）。

## 计数也在 API（2026-11-09 收尾）

- 市场网页的浏览/点赞/排序计数改由 `assets/stats.js`、`assets/list.js` 直接调用
  `https://api.mengbot.com.cn/api/v1/market/{stats,events}`（CORS 只放行市场域名与本地预览）；
- 客户端（0.1.182 起）打开模板详情上报 `view`、安装成功后上报 `install`，`actor` 是每个安装在数据目录里生成的匿名 id；
- 边缘 `stats` 容器与 `/opt/mengbot/market/teams-files` 之外的 `stats.json` 已下线：Caddyfile 删掉 `handle /api/*`，
  部署 `compose.yaml` 删掉 `stats` 服务（旧文件备份在同目录 `*.bak-<时间>`）。市场页面的"今日访问/累计访问"随之移除。

## 运维脚本

| 脚本 | 在哪里跑 | 作用 |
|---|---|---|
| `deploy/pay/deploy.sh` | 百度主机 | 重建 pay 镜像 → 用旧 env/挂载重建容器（强制挂 `market-data`）→ 健康检查，失败回滚到 `mengbot-pay:previous` |
| `deploy/edge/publish-market.sh` | 香港主机 | 备份 `/opt/mengbot/market` → 换 `cn`/`global` → 用同一份构建刷 `teams-files`（客户端 `/files` 的真实根） |
| `deploy/edge/reload-edge.sh` | 香港主机 | 备份 Caddyfile → 用线上证书与 env 预校验 → 失败还原 → 重启 `edge` |
| `deploy/monitor.sh` | 百度主机 | 5 分钟探活；已加入 `/market/items` 与 `/market/teams` |

`deploy/edge/compose.yaml` 现在与线上一致（单文件 edge 部署，含 `pay`/`admin` 的 `legacy` profile、`cloud-edge`、`pg`、`docs`、`cloud`）。
