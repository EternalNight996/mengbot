# BUILD-WEB-PROPOSAL — www/market/prompt 收成一条 `pnpm build:web`（待批）

> 只出方案，未落地。红线遵守：不改 `pnpm-workspace.yaml`、不碰 lockfile、不装依赖；唯一点改动是根 `package.json` 的 scripts。

## 0. 决策摘要

1. `pnpm build:web` = **www + market + prompt**，三条全部 `node` 直调（不经 pnpm 子目录调用，理由 §4.1）。
2. docs 独立：`pnpm build:web:docs`（= 现有 `docs:build` 等价），**不进主链**。
3. pay 只挂**只读校验**：`build:web:pay` = `node scripts/build-oidc-pages.mjs --check`；会写 `server/pay/oidc-pages.ts` 的生成模式仍手动执行。
4. 不做聚合 `build:web:all`（docs 慢，隐性串行只会让失败点变模糊）。

## 1. 落地（根 package.json，scripts 新增 8 行，已实施）

主链只放**幂等**的部分；会重写 tracked 文件的生成动作单独成命令，名字里就写着它是目录生成。

```jsonc
"docs:build":          "pnpm --filter @mengbot/docs build",        // 已有，保持
"build:web":           "pnpm build:web:www && pnpm build:web:market && pnpm build:web:prompt",
"build:web:www":       "node apps/www/scripts/build.mjs --no-plans",  // 幂等：只出 dist，不重写 data/plans.json
"build:web:www:plans": "node apps/www/scripts/build.mjs",           // 会写 tracked 的 data/plans.json（带 generatedAt）
"build:web:market":    "node apps/market/scripts/build.mjs",        // 幂等：data/*.json -> dist
"build:web:catalog":   "node apps/market/scripts/sync-client-files.mjs && node apps/market/scripts/extract.mjs",  // 会重写 95+80 个 tracked
"build:web:prompt":    "node --check apps/prompt-mall/web/market.js && node --check apps/prompt-mall/server/server.mjs",
"build:web:docs":      "pnpm --filter @mengbot/docs build",
"build:web:pay":       "node scripts/build-oidc-pages.mjs --check",  // 只读校验，不写 server/pay
```

> 漂移守卫：`build:web:market` 与 `apps/market/package.json` 的 `build` 是同一套脚本的两处登记；
> package.json 是严格 JSON 不能写注释，所以这条记录在这里。动市场构建时两处一起改。

## 2. exit 语义

| 命令 | 成功 | 失败 | 说明 |
|---|---|---|---|
| `pnpm build:web` | 0 | 第一个失败站的码 | 全程 `&&`，第一个非 0 立即中止并原样向上返回 → CI 只看这个码就能定位到「哪个站先炸」 |
| `build:web:www` | 0 | 1 | node 未捕获异常 = 1；脚本内部会自检页面引用的本地资源是否真实存在（build.mjs:10） |
| `build:web:market` | 0 | 1 | 三段 `&&`：sync-client-files → extract → build，任一失败即停 |
| `build:web:prompt` | 0 | 1 | 只做语法门（`node --check`）；不启动服务、不占端口 |
| `build:web:docs` | 0 | next 的码 | 分钟级，单独触发 |
| `build:web:pay` | 0 | 1 | `--check` 不一致时打印「oidc-pages.ts 与模板不一致」并 exit 1 |

**不吞错**：全链不用 `|| true`、不用 `;` 连接、不用 `--silent`，失败原样冒泡。

## 3. 副作用（跑一次会动哪些文件）

| 子命令 | 写盘 | 进 git？ |
|---|---|---|
| www | `apps/www/dist/`（14 文件） | 不进（`.gitignore` 的 `dist`） |
| market | `apps/market/dist/{cn,global}` | 不进 |
| market（同上） | **`apps/market/data/` 95 个 tracked + `data/client-files/` 80 个 tracked** | **进**（extract / sync-client-files 重写派生数据） |
| prompt | 不写盘 | — |
| pay（`--check`） | 不写盘 | — |

→ `pnpm build:web` **不是零副作用**：market 那段会重写 175 个 tracked 派生文件（见 §4.2）。

## 4. 三条风险与处置

### 4.1 market 用 pnpm 子目录调用会带 workspace 上下文（所以改 node 直调）
实测 `pnpm -C apps/market run` 打出 `../.. | WARN Unsupported engine: wanted {"node":">=24"} (current v22.23.2)` —— pnpm 一路向上认出根 workspace 并做 engine 校验（pnpm 自身 runtime 是 v22.23.2，而脚本实际用 PATH 的 v24.19.0：`node -v` = v24.19.0，`pnpm exec node -v` = v24.19.0，`apps/market` 也没有 lockfile）。避开上下文与噪音 → 根脚本用 `node` 直调。
代价：市场那三条命令与 `apps/market/package.json` 的 `build` 定义重复一次 → **漂移守卫**：动市场构建时两处一起改（`grep -n '"build"' apps/market/package.json`）。

### 4.2 market 的幂等性必须先测（批下来第一件事）
`extract.mjs` 有 `published: mtime(apps-cn.ts)` 这类跟文件 mtime 相关的字段，重跑是否产生 git 噪声**还没验证**。受控测量（不用 git checkout，全程可回滚）：
```bash
cp -r apps/market/data refactor/.bak-market-data        # 备份（不碰仓库）
node apps/market/scripts/sync-client-files.mjs && node apps/market/scripts/extract.mjs && node apps/market/scripts/build.mjs
git status --porcelain apps/market/data                 # 期望空
# 有噪声 → 从 refactor/.bak-market-data 还原，并把非确定性字段报给你
```
若确认非幂等：`build:web:market` 退化成只跑 `node scripts/build.mjs`（构建 dist，不改 data），extract 留给发布流程。

### 4.3 docs 不进主链
next build 分钟级、依赖 `apps/docs/node_modules`、产物是 `.next/standalone`；串进主链会让秒级三站等它，且两个失败点混在一个码里。保持两条命令，CI 分开调度。

## 5. 改完后我会跑的验收

```bash
pnpm build:web; echo "exit=$?"                            # 期望 exit=0
node --check apps/market/scripts/server-paths.mjs apps/market/scripts/sync-ao.mjs apps/market/scripts/extract.mjs
git status --porcelain apps/market/data apps/www/dist      # 期望空
pnpm build:web:pay                                        # 期望「oidc-pages.ts 与模板一致」exit 0
pnpm build:web:docs                                       # 单独跑（分钟级），期望 exit 0
```
另加一条功能回归：`node apps/market/scripts/verify-client-files.mjs`（市场发布链的既有校验）。

## 6. 不做

- 不引 turbo / nx / npm-run-all 之类编排依赖（零新依赖是这次前提）。
- 不把 www / market 塞进 workspace（要动 `pnpm-workspace.yaml` + lockfile，红线）。
- 不共用一个 outdir（www/market 是宿主静态目录、docs 是容器镜像、pay 是镜像内 TS，三种发布方式）。
- 不改 www 的部署与 `app.mengbot.com.cn` 路由（上轮「按不改推进」不变）：`build:web:www` 只跑现成的 `apps/www/scripts/build.mjs`，产物仍走 `deploy/release-www.sh`。

## 7. 一处口径冲突，请确认

上一条指令是「只做 market / docs / prompt，官网跳过」；这一条是「先收 www / market / prompt 三站」。我按**收构建命令算、部署一字不动**理解：www 进 `build:web`（它本来就有零依赖构建脚本，收进来只是省一条命令），`app.mengbot.com.cn` 继续 Next + `SITE_BACKEND`。
若你的意思是 www 连构建都不进 → 删 `build:web:www` 一行、`build:web` 去掉第一段即可，其余不变。

（已定：www 保留，部署一字不动；§7 关闭。）

## 8. 实施记录（实测，已落地）

- **www 也踩到同一个坑**：`apps/www/scripts/build.mjs:171` 的 `generatedAt: new Date().toISOString()` 写进 **tracked** 的 `apps/www/data/plans.json` —— 每跑一次脏一次，与你给 market 定的问题是同一类。处置对称：`--no-plans` 让主链沿用现有 plans.json（dist 与仓库逐字节一致，`scripts/verify-official-site.mjs:557` 的 sha1 比对不受影响）；要更新价格才跑 `build:web:www:plans`。另加 `plansContent()` 忽略 `generatedAt` 比对契约：契约变了会**告警并指命令**，不会静默发旧价。
- `pnpm build:web` → **exit 0，9.7s**（www ≈2s、market ≈7s、prompt ≈0.2s）。
- 幂等硬指标：连跑两遍后 `git status --porcelain apps/market apps/www` 只有我一处源码改动 `M apps/www/scripts/build.mjs`；`apps/market/data`、`apps/www/data/plans.json` 零变化。
- `build:web:pay` → 「oidc-pages.ts 与模板一致」exit 0，`server/pay/oidc-pages.ts` 未被写。
- `verify-client-files.mjs` → `all checks passed`（9 apps / 8 teams / 341 install links / 426 files / 7,953,343 bytes）。
