# 目录能不能按角色命名？

> 2026-11-17 16:4x · 全部成本数据来自实测（全仓字面量检索）

## 0. 直接回答

**能，但四分之三不值得做。** 建议：**代码目录按技术分层保持现状，角色归属用 CODEOWNERS 表达**；
只把成本最低的两个目录（`companion/`、`connector/`）并进 `client/`，作为“角色名存在”的锚点。

## 1. 物理改名的实测成本

| 现有目录 | 全仓被提及 | 涉及文件 | 改名为角色目录的成本 |
|---|---|---|---|
| `shared/` | **1,662 处** | **1,008 文件** | ⛔ **禁止**：它是 1,578 次 import 的中心，改名＝全仓重写 |
| `src/` | **7,702 处** | 315 文件 | ⛔ 极高：vite / tsconfig / electron-builder / 三百多个文件里的字面量 |
| `scripts/` | 921 处 | 517 文件 | ⛔ 高：它被三端双向依赖（293 / 236 / 191） |
| `electron/` | 500 处 | 220 文件 | ⚠️ 中高：builder 配置 + 服务端 99 处 import |
| `apps/` | 211 处 | 96 文件 | ⚠️ 中：4 个包各自的 build + `pnpm-workspace.yaml` |
| `companion/` | **45 处** | 22 文件 | ✅ 低 |
| `connector/` | **17 处** | 10 文件 | ✅ 低 |

另外三个硬绑定点（改名会静默炸在这里）：

| 位置 | 绑了什么 |
|---|---|
| `package.json` | `main`/`build` 字段指向 `electron/`、`src/` |
| `electron-builder.yml`（278 行） | 引用 `electron/`、`server/`、`scripts/` |
| `scripts/bundle-server.mjs` | `ENTRY_POINTS` 按**相对 server/ 的路径**列入口（搬迁不改＝打包静默失败，tsc 不报） |
| `Dockerfile` / `deploy/*/compose.yaml` | `COPY apps/docs/package.json …`、构建上下文 `../..` |

## 2. 推荐做法：逻辑角色层（零风险，今天就能用）

不改目录，用一张**映射表 + CODEOWNERS** 把“角色”落到目录上：

| 角色 | 对应的现有目录 | 目标目录（渐进） |
|---|---|---|
| **客户端 owner** | `electron/` `companion/` `connector/` `src/` | `client/`（仅新代码） |
| **服务端 owner** | `server/**`（除 19 个 UI）、`cloudflare/**`、`deploy/**` | 不变（已按域分 28 个子目录） |
| **Web owner** | `apps/{www,market,prompt-mall,docs}`、`server/pay/*.html`、`*-admin.js`、`oidc-pages.ts` | `web/`（仅新代码） |
| **主管 / 共享层** | `shared/` `packages/contracts/` `server/testing/` `scripts/` | 不变 |

CODEOWNERS 直接写成这个样子（`/server/` 用文件级 glob 切 Web 与后端）：

```gitignore
# 客户端
/electron/            @mengbot-client
/companion/           @mengbot-client
/connector/           @mengbot-client
/src/                 @mengbot-client

# 服务端
/server/**            @mengbot-cloud
/cloudflare/**        @mengbot-cloud
/deploy/**            @mengbot-cloud

# Web（pay 里的页面先按文件切出来）
/apps/**              @mengbot-web
/server/pay/*.html    @mengbot-web
/server/pay/*-admin.js @mengbot-web
/server/pay/oidc-pages.ts @mengbot-web
/server/pay/brand-icon.ts @mengbot-web

# 共享层（只读，改动需主管批）
/shared/              @mengbot-lead
/packages/contracts/  @mengbot-lead
/server/testing/      @mengbot-lead
/scripts/             @mengbot-lead
```

**收益**：15 分钟落地，零构建风险，每个目录都有主人（现在 `/server/**` 90% 落 `*` 默认）。

## 3. 如果一定要物理对齐，按这个顺序（风险从低到高）

| 步 | 动作 | 引用量 | 风险 | 建议 |
|---|---|---|---|---|
| 1 | `companion/` + `connector/` → `client/` | 62 处 | 低 | ✅ 可做，作为角色锚点 |
| 2 | `apps/{www,market,prompt-mall,docs}` → `web/` | 211 处 + 4 个包配置 | 中 | ⚠️ 要先统一构建（现在 Next/静态/Node 三套） |
| 3 | `server/pay` 的 19 个 UI → `web/pay-ui/` | 需改 pay 静态托管路径 | 中高 | ⚠️ 要同时改 `server/pay/server.ts` 的静态根 |
| 4 | `src/` + `electron/` → `client/` | 8,202 处 | 高 | ❌ 不建议（builder/vite/tsconfig 三处硬绑） |
| 5 | `shared/` → `common/` 之类 | 1,662 处 / 1,008 文件 | 极高 | ⛔ 禁止 |

## 4. 结论

**目录按“技术分层”命名（现在这样）是对的，角色归属用 CODEOWNERS 表达。**

理由：角色会变（今天三端，明天可能拆五端），而目录结构一变就要全仓改路径；
把“谁负责”写在 CODEOWNERS 里，角色调整只改一个文件，不动一行代码。

唯一值得做的物理动作是第 1 步（`companion/`+`connector/` → `client/`，62 处引用），
它让 `client/` 这个角色名真实存在，而不只是一个标签。
