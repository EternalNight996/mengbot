# refactor/ 工具索引

> 23 轮重构留下的工具。按「先跑哪个」排序。

## 日常三件套

```bash
node refactor/verify-all.mjs --repo mengbot     # 7 道门
node refactor/load-smoke.mjs --repo mengbot    # 加载冒烟
node refactor/arch-guard.mjs --repo mengbot    # 架构不变量
```

## 全部工具

| 文件 | 作用 |
|---|---|
| `repoclinic/repoclinic.mjs` | 只读扫描仓库：规模指标、上帝文件、候选方案打分（`--target/--out/--rules`） |
| `repoclinic/rules.json` | 打分权重与方案定义（维护性 25 / 部署 20 / 清晰 15 / 回归 15 / 迁移 15 / 演进 10，封顶 92） |
| `refactor/hosts.yaml` | 10 个站点的声明式网关定义（14 host / 41 route / snippets / 强制断言） |
| `refactor/ops-render.mjs` | `hosts.yaml` → 生成 Caddyfile 与 routes.json（`--check` 校验产物是否最新） |
| `refactor/contract-offline.mjs` | 离线契约自检：host 块、路由片段、api.* 404 兜底（CI 可跑） |
| `refactor/gateway-contract.mjs` | 线上探测矩阵（65 条 / 14 host），`--base` 存基线、`--compare` 比对；需要网络 |
| `refactor/ops-switch.mjs` | 把手写 Caddyfile 切到生成版；默认 dry-run，`--apply` 才写（带备份） |
| `refactor/leaf-extract.mjs` | 把任意源文件里的声明搬进 `server/runtime/<module>.ts`：闭包提取 + import 重写 + 剪枝（`--src/--reexport`） |
| `refactor/chat-autosplit.mjs` | 按名字前缀自动找叶子簇并批量搬（`--limit/--max-closure/--min-lines`） |
| `refactor/facade-plan.mjs / facade-extract.mjs / facade-freevars.mjs` | 早期尝试：按 hub 规划 + 自由变量分析（结论：枢纽闭包=整核，已停用但保留证据） |
| `refactor/load-smoke.mjs` | 真实模块加载冒烟（12 入口）：抓类型导入未擦除、循环 TDZ、构造期空引用——tsc 抓不到的三类 |
| `refactor/arch-guard.mjs` | 架构不变量守卫（第 7 道门）：顶层 let=0、模块 ≤400 行、不许反向依赖、不许裸赋值 state |
| `refactor/verify-all.mjs` | 一条命令跑完 7 道门；任何一门失败即非零退出 |
| `refactor/run-tests.mjs` | 从清单文件跑 vitest（绕开 PowerShell 传参陷阱） |
| `refactor/route-snapshot.mjs` | （已删除）路由文本快照——实测只有 3/105 命中，路由面不是字面量写的 |

## 文档

| 文件 | 内容 |
|---|---|
| `DELIVERY.md` | 交付说明：结果、验收、待决事项 |
| `HANDOFF.md` | 5 分钟接手（33 模块职责表 + 5 类坑） |
| `refactor/BLOB-PLAN.md` | chat.ts 剩余 SCC 的拆分方案（端口注入 / EventBus） |
| `refactor/BEGIN-TURN-TESTS.md` | beginTurn 的回归网（86 文件 / 2,907 用例） |
| `refactor/RETROSPECTIVE.md` | 25 轮复盘：什么有效、什么白干、判断错的代价、重来一次的顺序 |
| `refactor/metrics.md` | 23 轮完整记录：每轮改了什么、失败与修法 |
| `refactor/arch-baseline.json` | 架构基线快照 |
