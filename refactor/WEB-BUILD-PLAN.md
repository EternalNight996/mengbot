> 说明：本文中 `<origin-ip>` 为地址占位符，实际地址见私有运维手册。

# WEB-BUILD-PLAN — 四站点构建统一 + pay UI 边界（T5 / task-6）

> 只读调研。本次唯一写入是本文件（`refactor/` 不在 git 仓库内，git 根 = `mengbot/`）；`apps/` 与 `server/pay/` 未改一行。
> 口径：行数 `Get-Content <f> | Measure-Object -Line`；文件数 `git ls-files <dir> | wc -l`。命令均在 `F:\MyApp\eternal\mengbot\mengbot` 执行。

## 0. 结论先说

1. 四站点 = **三套构建 + 一套无构建**。可以收成一条 `pnpm build:web`，但只该收零依赖的三个，docs 必须留独立入口（产物形态不同）。
2. pay 的 19 个 UI **不是静态托管**：`server/pay/server.ts` 里没有 static root，页面在模块加载时 `readFileSync` 进内存，请求时 `res.end(html)`。迁 `web/pay-ui/` 要改的是**镜像 COPY 图 + `import.meta.dirname` 基准**，不是 Caddy root。
3. **CODEOWNERS 现在没把 pay UI 切给 Web**：`/server/pay/`（L31，@mengbot-cloud）匹配所有子文件并覆盖 L19-22 的文件级 glob（CODEOWNERS 语义是最后匹配生效）。这份要主管改，见 §5。

## 1. 四站点：构建命令 / 产物目录 / 部署单元

| hosts.yaml unit | 站点 | 构建命令 | 产物 | 部署落点（证据） |
|---|---|---|---|---|
| `sites/www`（L22） | `apps/www` 零依赖 Node 脚本静态站 | `node apps/www/scripts/build.mjs` | `apps/www/dist/`（14 文件，含 `data/plans.json`） | `deploy/release-www.sh:13` TARGET 默认 `/srv/www/www.mengbot.com.cn`；`deploy/edge/publish-www.sh` 同步到宿主 `/opt/mengbot/www` → edge 只读挂 `/srv/www`（`deploy/edge/compose.yaml:22`） |
| `sites/market`（L32） | `apps/market` 零依赖静态生成器 | `cd apps/market && pnpm build`（= sync-client-files → extract → build） | `apps/market/dist/cn`+`/global`（`scripts/build.mjs:12,510`） | 宿主 systemd 跑 `deploy/market-rebuild.sh` → `/opt/mengbot/market` → edge `/srv/market/{cn,global,uploads,teams-files}`（`deploy/edge/Caddyfile:194-220`） |
| `sites/docs`（L40） | `apps/docs` Next 16 + fumadocs | `pnpm --filter @mengbot/docs build`（根 `docs:build`；`prebuild` 先 `assets:sync`） | `apps/docs/.next/`，镜像用 `.next/standalone`（`Dockerfile:16,21`，`next.config.mjs:8`） | docker service `docs` → `docs:3000`（`deploy/edge/compose.yaml:30-38`）；CI 仅 `.github/workflows/docs.yml` |
| `sites/prompt`（L92） | `apps/prompt-mall` 无构建 | 无 build；`pnpm check` = `node --check web/market.js && node --check server/server.mjs` | 无产物，源码即产物（`web/` + `server/data/`） | 百度云源站 nginx 同域（`apps/prompt-mall/server/deploy/nginx.conf`，/api 反代 127.0.0.1:8790）；edge 回源 `http://<origin-ip>:80`（`Caddyfile:227-236`） |

### 1.1 实测与需要留意的不一致

- 文件规模（tracked）：`apps/www` 16 / `apps/market` 783 / `apps/docs` 143 / `apps/prompt-mall` 48 / `server/pay` 101 —— 任务书里的「www 2 文件 / market 15 文件」是只数了源码根文件。
- `apps/market` **不在 pnpm workspace**（`pnpm-workspace.yaml` 的 packages 只有 `.`、`apps/docs`、`apps/prompt-mall`、`cloudflare/control-plane`），所以对它只能 `cd` 进去跑，不能 `--filter`。
- `apps/www/dist`、`apps/market/dist` 都**不进 git**（`.gitignore` 的 `dist`）。但 `apps/market/dist/cn/files` 与 `apps/market/data/*.json` 会被 **pay 镜像** COPY（`server/pay/Dockerfile:6,9`）—— 市场产物是 pay 的输入，不是纯前端产物。
- `hosts.yaml:22` 与 `deploy/edge/Caddyfile:248` 都把 app.mengbot.com.cn 写成 Next.js + `SITE_BACKEND`，而仓库里的 `apps/www` 是静态站、Caddyfile 里没有任何活动 block 用 `/srv/www`。**这条要先定真身**（§5）。

## 2. pay 的 19 个 Web 资产怎么切给 Web

### 2.1 实测清单（`server/pay/`，19 个，合计 7574 行）

```
admin.html 2750 | account.html 1303 | subscribe.html 914 | buy.html 556 | pricing.html 491
users-admin.js 369 | site-admin.js 294 | market-admin.js 163 | register.html 152 | merchant.html 147
device.html 122 | totp.html 98 | api-admin.js 57 | oidc-login.html 40 | oidc-authorize.html 38
oidc-success.html 24 | oidc-device-confirm.html 14 | oidc-pages.ts 18 | brand-icon.ts 24
```

- `totp.html` **零引用**：`git grep -n "totp.html"` 无结果，`server/pay` 里也没有 `/totp` 路由 → 迁移时按废弃件处理，别再养。
- `oidc-pages.ts` 是**生成物**（`scripts/build-oidc-pages.mjs`），4 个 oidc html 是它的输入，不是运行期读的文件。

### 2.2 短期：CODEOWNERS 文件级 glob —— 已写好但**被后置规则吃掉**

- 现有：`CODEOWNERS:19-22` 给了 `/server/pay/*.html`、`*-admin.js`、`oidc-pages.ts`、`brand-icon.ts` → `@mengbot-web`。
- 问题：`CODEOWNERS:31` `/server/pay/  @mengbot-cloud` 在**后面**，按 GitHub「最后匹配的规则优先」，这 19 个文件实际归 Cloud。
- 修法（lead 所有权，`/CODEOWNERS`）：把 L19-22 的四个 glob 挪到 L31 之后，或把 L31 改成 `/server/pay/*` 之外、显式不覆盖这些后缀。改完用 GitHub 文件页的 owner 提示或 `git ls-files server/pay | ...` 抽样复核。
- 复核命令：`git ls-files 'server/pay/*.html' 'server/pay/*-admin.js' server/pay/oidc-pages.ts server/pay/brand-icon.ts`（应 19 行）。

### 2.3 中期：迁 `web/pay-ui/` 要同步改的路径（全部硬编码，tsc 不报）

1. `server/pay/server.ts:69` `const here = import.meta.dirname;` —— 需要引入 `uiDir`（默认 `join(here,"..","..","web","pay-ui")`，可用 `PAY_UI_DIR` 覆盖）。
2. `server/pay/server.ts` 的 15 处读取全走 `join(here, …)`：`850`（buy.html）、`851`（subscribe.html）、`852`（merchant.html）、`869`/`902`（subscribe-views.json）、`911`（icon.png）、`912-915`（4 个 admin js）、`919-923`（account/pricing/register/device/admin.html）。
3. `server/pay/brand-icon.ts:14,17` `here` + 默认 `icon.png` —— 同一 `uiDir` 迁移。
4. `server/pay/Dockerfile:4` `COPY server/pay server/pay` → 追加 `COPY web/pay-ui web/pay-ui`（context 是仓库根：`deploy/release-pay.sh:75` `docker build -f server/pay/Dockerfile … "$HERE"`；运行时 `WORKDIR /app/server/pay`，`Dockerfile:10`）。
5. `scripts/build-oidc-pages.mjs:9` `const pay = join(here,"..","server","pay")` → 改成新目录，否则生成器找不到 4 个模板；`build-oidc-pages --check` 会直接红（⚠ `/scripts/` 归 @mengbot-lead）。
6. 5 个测试直接按 `import.meta.dirname` 读页面：`account-page.test.ts:5`、`admin-partners.test.ts:5`、`register-page.test.ts:5-6`、`subscribe-page.test.ts:5`、`brand-icon.test.ts:24,35,49-52`。
7. 不用改：`server/pay/tsconfig.json` include 只有 `*.ts`；Caddyfile / hosts.yaml 一个字符都不用动（cloud.* 全量代理到 pay，没有页面级 static 路由）。

### 2.4 前提纠正：不存在「静态托管路径」

`server/pay/server.ts` 里没有 static root / publicDir / 静态目录变量（`grep -n "static\|staticRoot\|publicDir" server/pay/server.ts` 只有注释命中）。所有页面在**模块加载时**一次性读进内存（L850-923），响应时 `res.end(page)`。因此「迁目录」的风险面是 **镜像里文件是否被 COPY + `import.meta.dirname` 指向哪**，本地 `node server.ts` 与镜像两条路径必须都验。

## 3. 统一构建：能不能一条 `pnpm build:web`

现状是四种形态：Next（docs）、零依赖 Node 脚本（www / market）、无构建（prompt-mall）、运行时读文件的生成式（pay 的 oidc-pages）。**能收，但要分级**。

```jsonc
// 根 package.json scripts 建议（不改 workspace、不碰 lockfile）
"build:web":      "pnpm build:web:www && pnpm build:web:market && pnpm build:web:prompt",
"build:web:www":  "node apps/www/scripts/build.mjs",
"build:web:market": "cd apps/market && node scripts/sync-client-files.mjs && node scripts/extract.mjs && node scripts/build.mjs",
"build:web:prompt": "node --check apps/prompt-mall/web/market.js && node --check apps/prompt-mall/server/server.mjs",
"build:web:docs": "pnpm --filter @mengbot/docs build",
"build:web:pay":  "node scripts/build-oidc-pages.mjs"
```

代价与坑（按优先级）：

1. **不能靠 `--filter` 统一**：www 没有 `package.json`，market 不在 workspace。要统一到 `--filter` 就得加两个包 + 改 `pnpm-workspace.yaml` + 重生成 lockfile —— 触碰 lead 红线，收益只是写法好看。
2. **docs 不能进默认链**：next build 分钟级、需要 `apps/docs/node_modules`、产物是 `.next/standalone`；串进去会让秒级三站等它，且失败原因互相掩盖。保持 `build:web:docs` 独立。
3. **prompt-mall 没有产物**：只能做 `node --check`，叫 build 名不副实。真要对齐得加「web/ → dist/ 复制」层，但现网 nginx 直出源码目录（`server/deploy/nginx.conf` root 指 web/），加产物层等于改部署面，不划算。
4. **产物不可共用目录**：www/market 是宿主同步的静态目录，docs 是容器镜像，pay 是镜像内 TS —— 一个 outdir 会把三种发布方式搅在一起。
5. **收完必须进 CI**：现在只有 `.github/workflows/docs.yml` 覆盖 docs；www / market / prompt / `build-oidc-pages --check` 都没有守卫。否则这条命令只是"人记得跑"。
6. **不带来类型门禁**：三个静态站的 JS 不在 `tsc` 覆盖面（根 tsconfig 不含 apps/），`node --check` 只查语法 —— 统一构建≠统一质量门，别当成收益吹。

## 4. 复跑验收（本次实际执行过的标 ✅）

```bash
node scripts/build-oidc-pages.mjs --check      # ✅ 输出「oidc-pages.ts 与模板一致」，exit 0（生成物未漂移）
node --check apps/www/scripts/build.mjs        # ✅ exit 0
node --check apps/market/scripts/build.mjs     # ✅ exit 0
git grep -n "totp.html"                        # ✅ 无匹配 → 孤儿件
grep -n "static\|staticRoot\|publicDir" server/pay/server.ts   # ✅ 无静态托管变量
git ls-files apps/www apps/market apps/docs apps/prompt-mall server/pay | wc -l
Get-Content server/pay/admin.html | Measure-Object -Line        # 2750（19 件合计 7574）
node apps/www/scripts/build.mjs && ls apps/www/dist            # 产物=14 文件（会写 dist/，见 .gitignore）
```

本次未跑（改动为零，跑它就是给别人正在搬的树添噪音）：仓库级 `pnpm typecheck` / `pnpm test`。**注意**：当前 git 工作树有大量他人进行中的改动（task-5 在搬 `server/`），所以 `git status` 不干净不能当作"我改了东西"的证据；本任务的写入只有这一个 md。

## 5. 需要主管裁决（我按红线没动）

1. **CODEOWNERS 顺序 bug**（§2.2）：L19-22 被 L31 覆盖，pay UI 实际仍归 Cloud。改 `/CODEOWNERS` 是 lead 权限。
2. **app.mengbot.com.cn 的真身**（§1.1）：Caddyfile 说 Next + SITE_BACKEND，仓库里 apps/www 是静态站且 `/srv/www` 无活动 block。定不下来，「www 的构建命令」在现网就没有承载体。
3. **`scripts/build-oidc-pages.mjs` 的归属**：pay UI 一旦搬到 `web/pay-ui/`，这个生成器的路径常量必须同步改，但它在 `/scripts/`（@mengbot-lead）—— 需要一张跨域变更单，我这边不越界。
4. **`totp.html`（98 行，零引用）**：删还是留，谁来决定。
