# 客户端 → Electron 直接依赖盘点（src/ → electron/）

只读盘点，未改任何 src/ 代码。基线测量于 HEAD `b43929b`；**P1 已于 task-10 落地**（见第四节），下表数字为 P1 前后对照。
复现：`node refactor/electron-coupling-scan.mjs`（本文件全部分类由它产出，加 `--json` 出机器可读版）。

## 一、先说结论

任务书里的「148 处」按本仓口径实测是 **172 条引用**（生产 124 / 测试 48，落在 **60 个生产文件** + 32 个测试文件、**18 个 electron 模块**）。但真正要紧的数字是第三个：

| 口径 | P1 前 | P1 后 | 含义 |
|---|---|---|---|
| 全部引用 | 172 | **167** | 字面匹配 `from "…electron/…"` + 类型位 `import("…electron/…")` |
| 生产引用 | 124 | **119** | 去掉 `src/**/*.test.ts(x)` |
| **生产运行时依赖** | **5** | **0** ✅ | 不是 `import type`，会被打包、会真的加载 electron/ 下的模块 |
| 生产纯类型依赖 | 119 | 119 | `import type` / 类型位，**构建期擦除，零运行时依赖** |

也就是说，这不是「148 处要改造」，而是：

1. **5 条运行时依赖**，只涉及 **2 个模块**（`cloud-team-plan` 17 行、`organization-branding` 26 行，两者零依赖纯函数）→ 搬 `shared/` 即可归零；
2. **119 条类型引用** → 是「类型归属」问题（渲染层的契约类型住在主进程树里），搬 `.d.mts` 里的纯类型段到 `shared/`，路径改向；
3. **一条守卫规则** → 防止新代码再把运行时依赖长回来。

## 二、18 个模块的体质（决定能不能搬）

`ipcMain` = 该模块里出现的 IPC 注册次数；`node` = 它 import 的 node 核心模块。

| 模块 | 生产引用 | 生产运行时 | ipcMain | node 核心 | 行数 | 分类 |
|---|---|---|---|---|---|---|
| cloud-account.mjs | 31 | 0 | 0 | — | 1034 | A 纯逻辑（类型大户） |
| cloud-home.mjs | 22 | 0 | 0 | — | 341 | A 纯逻辑 |
| cloud-list.mjs | 16 | 0 | 0 | — | 215 | A 纯逻辑 |
| cloud-rail.mjs | 8 | 0 | 4 | — | 255 | B IPC 工厂 |
| place-look.mjs | 9 | 0 | 4 | — | 107 | B IPC 工厂 |
| desktop-prefs.mjs | 7 | 0 | 11 | fs, crypto | 211 | B+C |
| managed-desktop.mjs | 5 | 0 | 0 | fs, path, crypto | 534 | C 碰盘 |
| cloud-buy.mjs | 5 | 0 | 2 | zlib | 177 | B+C |
| team-move.mjs | 3 | 0 | 0 | — | 260 | A 纯逻辑 |
| updates-consent.mjs | 2 | 0 | 3 | — | 153 | B IPC 工厂 |
| cloud-sync.mjs | 2 | 0 | 0 | fs, os, path, crypto | 447 | C 碰盘 |
| chrome-rail.mjs | 2 | 0 | 4 | — | 213 | B IPC 工厂 |
| home-window.mjs | 2 | 0 | 8 | — | 748 | B IPC 工厂 |
| company-backups.mjs | 2 | 0 | 0 | fs, path, crypto, stream | 258 | C 碰盘 |
| talk-shortcut.mjs | 2 | 0 | 0 | — | 62 | A 纯逻辑 |
| desktop-notifications.mjs | 1 | 0 | 3 | — | 96 | B IPC 工厂 |
| cloud-team-plan.mjs | 4 | **4** | 0 | — | 17 | **A 纯逻辑（全部运行时）** |
| organization-branding.mjs | 1 | **1** | 0 | — | 26 | **A 纯逻辑（全部运行时）** |

A 类可以搬（纯常量/纯函数），B 类天然属于主进程（注册 IPC），C 类碰文件系统（也只能在主进程）。

## 三、5 条生产运行时依赖明细（唯一真正危险的部分）

| 文件:行 | 引入 | 来自 |
|---|---|---|
| src/lib/cloud-plan.ts:3 | planTeam, teamPlan | electron/cloud-team-plan.mjs |
| src/components/CloudAccountSettings.tsx:4 | planTeam, teamPlan | electron/cloud-team-plan.mjs |
| src/lib/phone-pairing.ts:2 | teamPlan | electron/cloud-team-plan.mjs |
| src/lib/whats-new.ts:3 | CLOUD_TEAM_TIERS | electron/cloud-team-plan.mjs |
| src/lib/use-organization-branding.ts:3 | parseOrganizationBranding | electron/organization-branding.mjs |

危险在于：渲染层只要 value-import 了 `electron/cloud-team-plan.mjs`，bundler 就会顺着它的 import 图打包；今天它恰好是零依赖的纯函数，明天有人往里加一行 `import { app } from "electron"` 就会把主进程代码拖进渲染层，而 tsc 不会报。

**P1 后（task-10）**：这 5 条全部改指 `shared/runtime/cloud-team-plan.mjs` 与 `shared/runtime/organization-branding.mjs`，两个模块连同 `.d.mts` 一起搬走，`electron/` 下 11 处引用同步改写，生产运行时依赖归 0。

## 四、分批改法

**P1 — 两个纯模块搬 shared/ ✅ 已完成（task-10）**
- 实际动了 15 个文件：4 个搬移（两个 `.mjs` + 两个 `.d.mts`）、11 处引用改写（src 5 + electron 6）。
- 踩到的工具坑：`move-modules.mjs` 对"被移动文件内部、指向未搬移目标"的引用只加了 1 层（`./cloud-account.mjs` → `../cloud-account.mjs`，解析到不存在的 `shared/cloud-account.mjs`），正确应为 `../../electron/cloud-account.mjs`；`shared/runtime/cloud-team-plan.d.mts` 的两处已手工修正。
- 遗留（不影响指标）：该 `.d.mts` 仍以 `import type` 引 `electron/cloud-account.d.mts` / `cloud-home.d.mts` 的 `CloudAccountState`/`CloudTeam`（全仓 `shared/runtime → electron` 共 33 处同类类型引用，`cloud-send.d.mts` 等已有先例）。等 P2/P3 把这些类型搬进 `shared/` 后自然消失，不复制类型定义以免漂移。
- 验收实测：生产运行时依赖 **5 → 0**；`tsc -p tsconfig.json` 0；`tsc -p tsconfig.server.json` 0；定向 vitest 4 文件 117 passed；`node --test "electron/*.node-test.mjs"` 1,728 tests / 0 fail。

**原始方案（保留备查）**
- 新建 `shared/cloud-team-plan.ts`：搬 `CLOUD_TEAM_TIERS` / `teamPlan` / `planTeam`；入参从 `CloudAccountState` 收窄成结构化 `TeamPlanState`（只声明 `status`/`machine`/`entitlement`/`teams`），从而**不依赖** `electron/cloud-account.d.mts`。
- 新建 `shared/organization-branding.ts`：原样搬（零依赖）。
- 改 5 处生产引用（上表）+ electron 侧 5 处（`cloud-account.mjs`、`one-home-main.mjs`、`move-status.mjs`、`managed-desktop.mjs` 及其 `.d.mts` 的类型位引用）+ 1 个 node-test（`organization-branding.node-test.mjs`）；全仓无 server 侧引用。共约 11 个文件。
- 删 `electron/cloud-team-plan.{mjs,d.mts}`、`electron/organization-branding.{mjs,d.mts}`。
- 判据：`node refactor/electron-coupling-scan.mjs` → 生产运行时 **5 → 0**；tsc 0；定向 vitest（cloud-plan / phone-pairing / whats-new / CloudAccountSettings / use-organization-branding + electron 对应 node-test）。

**P2 — cloud 簇类型归位（0.5–1 人日）**
- 新建 `shared/cloud-bridge.ts`（或 `packages/contracts/cloud.ts`）：把 `cloud-account`(31)、`cloud-home`(22)、`cloud-list`(16)、`cloud-rail`(8)、`cloud-buy`(5)、`team-move`(3)、`cloud-sync`(2) 的纯类型段搬过去，共 **87 条**。
- 一次一个模块、每批 ≤40 条引用；`electron/*.d.mts` 保留薄壳 `export type { … } from "…/shared/cloud-bridge"`，主进程调用面不动（`AGENTS.md` 第 12 条：公共接口稳定优先）。
- 判据：tsc 0 + `vitest src/lib/cloud-* src/components/cloud-*` + electron 对应 node-test。

**P3 — desktop 簇类型 + ogb.d.ts（0.5–1 人日）**
- 新建 `shared/desktop-bridge.ts`：`place-look`(9)、`desktop-prefs`(7)、`managed-desktop`(5)、`updates-consent`(2)、`chrome-rail`(2)、`home-window`(2)、`talk-shortcut`(2)、`company-backups`(2)、`desktop-notifications`(1)，共 **32 条**。
- `src/types/ogb.d.ts` 的 32 条类型位引用随 P2/P3 改指向这两份 shared 契约；长期这份文件本身应进 `packages/contracts`。
- 判据：tsc 0 + 上述组件定向 vitest。

**P4 — 守卫固化（0.5 小时，必须做，否则债会回来）**
- 在 `refactor/arch-guard.mjs` 加一条：`src/**` 里 `from "…electron/…"` 且不是 `import type` → fail；类型位 `import("…electron/…")` 也 fail。
- 过渡期先 ratchet：P1 后运行时上限 0；P2/P3 每批把类型引用上限下调到该批实测值，只许降。
- 计数直接复用 `refactor/electron-coupling-scan.mjs --json`（已就绪），不靠人肉 grep。

## 五、明确不做

- 不搬 B 类 IPC 工厂（`desktop-prefs`/`chrome-rail`/`home-window`/`cloud-rail`/`cloud-buy`/`place-look`/`updates-consent`/`desktop-notifications`）：注册 IPC 是主进程职责，搬了就变成「渲染层持有 IPC 注册代码」。
- 不动 preload 契约 `window.ogb`、不动 `electron-builder.yml`、不装新依赖。
- P1–P3 期间不新增任何 `src/ → electron/` 运行时依赖（P4 守卫先落，或人工把关）。

## 六、每批验收口径

~~~bash
node refactor/electron-coupling-scan.mjs                 # 生产运行时依赖数：P1 后必须 0
cd mengbot && pnpm exec tsc -p tsconfig.json --noEmit     # 0 error
cd mengbot && pnpm exec vitest run <该批定向用例>
node refactor/arch-guard.mjs --repo mengbot              # P4 之后必须绿
~~~
