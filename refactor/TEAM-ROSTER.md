# 团队组建与分工（2026-11-17 17:4x）

## 编制

| 角色 | target | 写作用域 | 首个任务 |
|---|---|---|---|
| **主管（Lead，我）** | `lead` | `shared/` `packages/contracts/` `server/testing/` `scripts/` `refactor/` `CODEOWNERS` | T0 裁决、验收、审计 |
| **客户端 owner** | `client-owner` | `electron/` `src/` `companion/` `connector/` | T1 → T2 →（T3 待解锁） |
| **服务端 owner** | `server-owner` | `server/**`（除 pay 的 UI）、`cloudflare/`、`deploy/` | T4 收目录（495 文件） |
| **Web owner** | `web-owner` | `apps/*`、`server/pay` 的 19 个 UI、`refactor/` 文档 | T5 构建统一方案 |

## 任务板

| id | 主题 | owner | 状态 |
|---|---|---|---|
| task-1 (T0) | 落定 src/ 32 项并行改动归属 | lead | 已裁决：T1/T2 解锁，T3 仍等 |
| task-2 (T1) | 客户端 P0：B1 admin 403 误判会话失效 | client-owner | 进行中 |
| task-3 (T2) | 客户端 P1：UnlockSettingsCard 改用 copyText | client-owner | 排队 |
| task-4 (T3) | 客户端 P2：useStoreIfAny 去 try/catch Hook | client-owner | **blocked by T0** |
| task-5 (T4) | 服务端：server/ 顶层 495 文件按域收子目录 | server-owner | 进行中（分批） |
| task-6 (T5) | Web：四站点构建统一 + pay UI 归属路径 | web-owner | 进行中 |

## 沟通纪律（已写进每个 owner 的简报）

1. 任务必须上板（`team_task_*`），开工先 claim、完成才 complete；
2. 跨角色沟通走 relay（`http://127.0.0.1:4319`，主管实时可看）；
3. 交接必须双签（`handoff` + `ack`）；
4. 越界（改别人目录 / 动契约 / 想提交）→ 停手，写 relay（to=lead），结束本轮。

## 共同红线

- 不执行 `git commit/add/push/checkout --`；
- 不装依赖、不改 lockfile、不改 `pnpm-workspace.yaml`；
- 类型导入必须 `type`（否则 strip-types 启动即崩而 tsc 不报）；
- 搬文件要同步 `bundle-server.mjs` ENTRY_POINTS、`proxy-paths.ts` resolveProxy、`join(import.meta.dirname, ...)` 三处硬编码；
- 不放宽测试基线来"做完"。

## 验收口径

| 角色 | 验收命令 |
|---|---|
| 客户端 | `pnpm exec tsc -p tsconfig.json --noEmit` + 定向 vitest |
| 服务端 | `node refactor/verify-all.mjs --repo mengbot`（7 门）+ 定向 vitest |
| Web | 文档证据（命令 + 路径）+ 不改进产品代码 |
| 主管 | 全量 7 门 + `relay/audit.mjs` 审计 |
