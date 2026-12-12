# 市场资源拓扑与同步（market.mengbot.com.cn / api.mengbot.com.cn）

> 这份文档回答三个问题：用户的每个资源从哪个域名来、文件实际存在哪、改完多久生效。
> 相关文档：[`market-api.md`](market-api.md)（接口契约）、[`cloud-api-unified.md`](cloud-api-unified.md)（统一 API 部署）。

## 1. 一句话

**页面、图标、安装包都由 `market.mengbot.com.cn`（香港 edge 的静态文件）公开直出；`api.mengbot.com.cn`（百度云）只管清单、上下架状态和计数；桌面客户端取图标与安装包时先经过本机 server 代理/下载器，再落到本地缓存。**

## 2. 拓扑

```
用户浏览器                          桌面客户端（Electron）
    │                                    │
    │ HTTPS                              │ HTTPS（图标/清单经本机 server，成员头像目前例外）
    ▼                                    ▼
market.mengbot.com.cn               api.mengbot.com.cn
香港 edge · Caddy file_server       香港 Caddy → 百度云 18088（统一 API）
    │                                    │
    ├─ /srv/market/cn                  ├─ GET  /api/v1/market/items     清单/分页/版本
    │   HTML、assets、data             ├─ GET  /api/v1/market/stats     浏览/点赞数
    ├─ /srv/market/global              ├─ GET  /api/v1/market/teams     团队目录
    ├─ /srv/market/teams-files         ├─ POST /api/v1/market/events    浏览/点赞上报
    │   files/…（安装物）              ├─ GET  /api/market-site/overrides  站点构建取状态
    ├─ /srv/market/uploads             ├─ POST /api/market-site/site       站点回报构建结果
    │   广告图                          └─ PostgreSQL：上下架/推荐/版本/统计
    └─ /uploads/*、/intl/*、/files/*
```

## 3. 域名与角色

| 域名 | 机器 | 角色 | 缓存 |
|---|---|---|---|
| `market.mengbot.com.cn` | 香港 edge（Caddy 静态） | 页面、图标/头像、`data/*.json`、安装包、releases、广告图 | HTML `no-cache`；assets 1 年 immutable；`/files/*` 默认 |
| `api.mengbot.com.cn` | 香港 Caddy → 百度云 | 清单、详情、团队目录、计数、事件、站点构建对接 | 客户端 60s；无 CDN |
| `analytics.mengbot.com.cn` | 百度云 8060 | 站点访问统计（Umami 反代） | 无 |

## 4. 资源清单

| 资源 | 地址 | 实际文件 | 缓存 | 鉴权 | 拿不到时 |
|---|---|---|---|---|---|
| 页面 HTML | `market…/skills/`、`/staff/…html` | 香港 `/srv/market/cn`（构建产物） | `no-cache` | 无 | 下架即 404 |
| 站点 CSS/JS | `market…/assets/*.css\|js?v=hash` | 同上 `assets/` | 1 年 immutable | 无 | 样式退化 |
| 应用图标 | `market…/assets/icons/<slug>.ico\|png` | 构建从 `apps/market/assets/icons` 拷入 | 同上 | 无 | 首字色块 |
| MCP 图标 | `market…/assets/icons/mcp/<pub>_<name>.png` | 同上 | 同上 | 无 | 首字母块 |
| 成员/员工头像 | `market…/assets/avatars/<role>.svg` | 同上 | 同上 | 无 | emoji/首字 |
| 列表数据 | `market…/data/list-<shelf>.json`、`data/search-index.json` | 同上 `data/` | **未设置** | 无 | 只剩首屏 16 条 |
| 模板安装包 | `market…/files/packages/zh/<id>.md` | 香港 `/srv/market/teams-files` | Caddy 默认 | 无 | 安装失败/提示已下架 |
| 技能安装包 | `market…/files/skills/<slug>.md` | 同上 | 同上 | 无 | 同上 |
| 团队文件 | `market…/files/teams/<slug>/team.mengteam.json` 等 | 同上 | 同上 | 无 | 同上 |
| 团队目录 | `api…/api/v1/market/teams`（索引）→ 文件回 market | 香港 files + API | API 60s + 客户端 60s | 无 | 回退内置目录 |
| 桌面安装包 | `market…/files/releases/*`（约 3.2G） | 同上 | Caddy 默认 | **无** | 下载失败 |
| 广告图 | `market…/uploads/ads/<id>.jpg` | 香港 `/srv/market/uploads`（pay 上传写入） | 1 天 | 上传需 admin | 广告位空白 |
| 计数 | `api…/api/v1/market/stats` | 百度云 PG | `no-store` | 无 | 显示 0 |
| 事件上报 | `POST api…/api/v1/market/events` | 百度云 PG | — | 匿名 + 限流 | 静默失败 |

## 5. 客户端的图标要绕一圈

```
渲染进程 <img src="/api/market/icon?kind=apps&id=feishu">
      │  本机 server（不是外网）
      ▼
本机 server 抓 https://market.mengbot.com.cn/assets/icons/feishu.ico
      │  存到 %APPDATA%\MengBot\market-icons\<sha>.png
      ▼
返回渲染进程，7 天 immutable
```

原因：市场站可能拒绝热链；第二次打开不再走网络。代码：[`server/routes/market-icons.ts`](../server/routes/market-icons.ts)。

> ⚠️ 例外：工作流/团队的**成员头像**目前由 API 下发绝对 URL，客户端 `<img>` 直连 market（跨域、无本地缓存、离线丢失）。应收进 `/api/market/icon` 的 `kind=avatars&id=<role>`。

## 6. 一次安装的完整链路

```
1. 卡片 → 本机 server: POST /api/team-library/github { url: market…/files/packages/zh/ao-wf-001.md }
2. 本机 server 下载该 .md（一次，几十 KB）
3. 导入团队 → 本地数据落盘
4. 卡片图标：/api/market/icon?kind=workflows&id=…（本机代理 + 缓存）
5. 浏览/点赞：POST api…/events（匿名 hash，限流）
```

技能同理：`files/skills/<slug>.md` → `/api/skills-library/import-url`；应用是 OAuth：`/api/connectors/<slug>/authorize`。

## 7. 上下架同步

```
admin 保存 ──► pay: market_overrides + publishAt + 快照 /data/overrides.json（毫秒级）
                     │
香港 market-sync.timer（30s）──► GET /api/market-site/overrides（令牌）
                     │ md5 相同 → 退出
                     ▼ 变了
        docker run node:24-slim → node scripts/build.mjs（MARKET_OVERRIDES_FILE）
                     ▼
        rsync --delete → /opt/mengbot/market/{cn,global,teams-files}
                     ▼
        POST /api/market-site/site → 后台看板 pending=false
```

| 阶段 | 延迟 |
|---|---|
| 保存 → API 生效 | 毫秒级 |
| 等 timer | 0–30s |
| 构建（412 条） | 30–40s |
| rsync + 回调 | 3–8s |
| **合计** | **约 35–75s** |

构建时下架条目的详情页、列表卡片、搜索索引、`catalog.json`、`teams/<slug>/`、`packages/zh/<id>.md` 都不生成；旧的由 `rsync --delete` 删除 → 404。实现见 [`apps/market/scripts/overrides.mjs`](../apps/market/scripts/overrides.mjs)、[`build.mjs`](../apps/market/scripts/build.mjs)、[`deploy/market-rebuild.sh`](../deploy/market-rebuild.sh)。

失败与回滚：构建失败不改站点（看板显示失败输出）；后台 `/api/admin/market/rollback` 用发布前快照恢复。

## 8. 缓存与生效时间

| 内容 | 策略 | 可见时间 |
|---|---|---|
| HTML | `no-cache` | 刷新即新（内容等构建 35–75s） |
| assets（带 hash） | 1 年 immutable | 新文件新 hash，立即 |
| `data/list-*.json` | **未设置** | 浏览器启发式（可能数分钟） |
| `/files/*` | Caddy 默认 | 文件替换/删除立即 |
| API 清单 | 无 CDN；客户端 60s | ≤60s |
| 客户端图标 | 本机 7 天 | 不随市场更新 |

## 9. 三个已知缺口

1. **`data/list-*.json` 无缓存头**：下架后 HTML 已新，但翻页可能仍用旧 JSON → 应加 `no-cache` 或 `?v=<catalogVersion>`。
2. **`/files/*` 全公开、无限速**，且与 3.2G releases 同域：可批量抓取、可被盗链 → 拆子域/对象存储、限速、安装包改短时签名 URL（与 sha256 校验同一批改动）。
3. **成员头像直连 market**：并入本机图标代理，恢复"渲染进程不直连市场"的约定。

## 10. 验证命令

```bash
# 站点与安装包
curl -o /dev/null -w '%{http_code}\n' https://market.mengbot.com.cn/skills/skills-sh~playwright-cli.html   # 404
curl -o /dev/null -w '%{http_code}\n' https://market.mengbot.com.cn/files/skills/skills-sh~playwright-cli.md # 404
curl -s https://market.mengbot.com.cn/files/catalog.json | head -c 200

# API
curl -s 'https://api.mengbot.com.cn/api/v1/market/items?type=skills&pageSize=3&region=cn'

# 站点构建（香港）
systemctl status market-sync.timer
journalctl -u market-sync.service -n 20
cat /opt/mengbot/market-src/.published-overrides.md5
```

## 11. 代码索引

| 关注点 | 文件 |
|---|---|
| 发布状态与快照 | [`server/pay/server.ts`](../server/pay/server.ts)（`persistMarket` / `runSiteSync`）、[`server/pay/market.ts`](../server/pay/market.ts)（`writeOverridesSnapshot`） |
| 清单读取（API 与构建同源 `market.json`） | [`server/pay/market-catalog.ts`](../server/pay/market-catalog.ts)、[`server/pay/market-api.ts`](../server/pay/market-api.ts) |
| 构建期过滤 | [`apps/market/scripts/overrides.mjs`](../apps/market/scripts/overrides.mjs)、[`apps/market/scripts/build.mjs`](../apps/market/scripts/build.mjs) |
| 香港发布脚本 | [`deploy/market-rebuild.sh`](../deploy/market-rebuild.sh) |
| 客户端清单读取 | [`server/market-templates.ts`](../server/market-templates.ts)、[`server/market-apps.ts`](../server/market-apps.ts) |
| 客户端图标代理 | [`server/routes/market-icons.ts`](../server/routes/market-icons.ts) |
| 安装与版本记录 | [`src/lib/market-install.ts`](../src/lib/market-install.ts) |
