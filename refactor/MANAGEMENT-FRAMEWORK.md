# 管理框架：骨架与进度

> 2026-11-17 15:4x · 全部状态基于实测（文件计数、门运行结果、CODEOWNERS/CI 实际内容）

## 0. 一句话

**护栏层（机器强制）7/7 建成并生效；治理层（组织强制）3 项有文档，5 项没落地。**
换句话说：代码现在**改不坏**（有门挡着），但**人/AI 之间怎么分工**还只写在纸上。

## 1. 骨架总览

```
管理框架
├─ A 护栏层（机器强制，已生效）
│  ├─ A1 状态集中 ......................... ✅ state.ts 48 字段 / index.ts 顶层 let = 0
│  ├─ A2 七道验收门 ....................... ✅ verify-all.mjs
│  ├─ A3 架构不变量守卫 ................... ✅ arch-guard.mjs（5 条断言）
│  ├─ A4 加载冒烟 ......................... ✅ load-smoke.mjs（12 入口）
│  ├─ A5 网关离线契约 ..................... ✅ contract-offline.mjs（14 host / 41 route）
│  ├─ A6 回归网 ........................... ✅ 全量 1,404 文件 / 回合网 2,907 用例
│  └─ A7 搬迁工具（含断链兜底） ........... ✅ move-modules.mjs
│
└─ B 治理层（组织强制）
   ├─ B1 分工矩阵（8 包） ................ ✅ 文档；❌ 无机器落实
   ├─ B2 对接点清单 ...................... ✅ 文档（4 层：契约/单例/测试/构建）
   ├─ B3 主管审批 6 类 ................... ✅ 文档；❌ 无审批载体
   ├─ B4 CODEOWNERS 边界 ................. ⚠️ 存在但已过时（新目录无归属）
   ├─ B5 CI 集成 ......................... ❌ 16 个 workflow 无一跑 verify-all
   ├─ B6 按域验收脚本 .................... ❌ 只有通用 run-tests.mjs
   ├─ B7 契约变更检查 .................... ❌ 无
   └─ B8 每域失败基线 .................... ❌ 无
```

## 2. A 护栏层：逐项证据

| # | 能力 | 命令 | 实测结果 |
|---|---|---|---|
| A1 | 状态集中 | `arch-guard` 断言 #1/#2/#5 | `index.ts` 8,491 行 / 顶层 let **0**；`runtime/` 无模块级 let（1 处惰性缓存白名单） |
| A2 | 七道门 | `node refactor/verify-all.mjs --repo mengbot` | typecheck / verbatim / lint / load-smoke / 网关契约 / 架构不变量 / 定向 2,020 用例 —— **全绿** |
| A3 | 架构不变量 | `node refactor/arch-guard.mjs` | 5 条：顶层 let=0、模块 ≤400 行（chat.ts ≤6,000）、不许反向依赖、不许裸赋值 state、模块级 let 白名单 |
| A4 | 加载冒烟 | `node refactor/load-smoke.mjs` | 12 入口真实 import（抓类型导入未擦除 / 循环 TDZ / 构造期空引用） |
| A5 | 网关契约 | `node refactor/contract-offline.mjs` | 14 host / 41 route / 25 条「不许掉兜底壳」 |
| A6 | 回归网 | `run-tests.mjs <清单>` | 全仓 1,404 文件 ≈19,800 用例；回合网 86 文件 2,907 用例 |
| A7 | 搬迁工具 | `move-modules.mjs --to --prefix` | 4 步：移动+引用重写 / 内部 +1 层 / 断链兜底 / 打包清单提醒 |

## 3. B 治理层：文档已备，落地缺 5 项

### B1–B3 已有文档

`refactor/MULTI-AI-OWNERSHIP.md`（114 行）写了三件事：
- **8 个包的分工**（A 前端 / B 设备浏览器 / C 连接模型 / D 云计费 / E 邮件通道 / F 运行时核 / G 桌面伴侣 / H 构建验证），带文件数与出/入耦合度；
- **4 类对接点**：契约层（`shared` 1,572 / `contracts.ts` 320）、单例层（config 333 / store 331 / state 48）、测试设施（`server/testing` 875）、构建打包（`bundle-server.mjs` / `proxy-paths.ts` / `hosts.yaml` / workspace）；
- **6 类必须过主管**：契约变更、state 字段增删、跨域搬迁、线上部署、依赖增删、放宽测试基线。

### B4 CODEOWNERS：**存在但已过时**（最该补的一条）

现状 28 行，6 个 owner 组（client / cloud / market / prompt-mall / contracts / maintainers）。问题：

| 本次新建/搬动的目录 | CODEOWNERS 里有吗 |
|---|---|
| `server/runtime/`（46 模块 / 10,879 行） | ❌ 落进 `*` 默认 |
| `server/cloud/`（39 文件） | ❌ |
| `server/mcp/`（24 文件） | ❌ |
| `server/browser/`（52 文件） | ❌ |
| `server/email/`、`server/drivers/`、`server/host/`、`server/routes/` | ❌ 全部落 `*` |

→ 现在仓里 **`/server/**` 绝大部分没有归属人**，只有 `/server/pay/` 有。

### B5 CI：16 个 workflow，**没有一个跑我们的门**

现有：`ci.yml`、`docker.yml`、`docs.yml`、`npm-package.yml`、`package-linux/win.yml`、`release.yml` 等。
`verify-all.mjs`、`arch-guard.mjs`、`load-smoke.mjs`、`contract-offline.mjs` **都不在 CI 里**——也就是说：

> 护栏只在“有人手动跑”时生效。这是目前管理框架最大的洞。

### B6–B8 其它缺口

| # | 缺什么 | 影响 |
|---|---|---|
| B6 | 按域跑测试的脚本（`run-tests.mjs` 只吃清单） | 各 AI 无法快速验证“只跑我的域” |
| B7 | 契约变更检查（改 `shared/` 时自动列出受影响域） | 契约变更靠人肉判断影响面 |
| B8 | 每域“允许既有失败”基线 | 现在只有一个全局 `≤2` |

## 4. 补齐顺序（建议）

| 顺序 | 动作 | 代价 | 收益 |
|---|---|---|---|
| 1 | **把 `verify-all` + `arch-guard` 接进 `ci.yml`** | 10 分钟（加一步） | 护栏从“手动”变“强制”，B5 闭合 |
| 2 | **补 CODEOWNERS 的 `/server/**` 归属** | 15 分钟 | 每个目录有主人，B4 闭合 |
| 3 | 加 `--domain <name>` 到 `run-tests.mjs` | 30 分钟 | 各 AI 能只跑自己的域 |
| 4 | 契约变更检查（`shared/` 改动 → 列受影响域） | 半天 | 契约变更可见，B7 闭合 |
| 5 | 每域失败基线（`verify-all --domain`） | 半天 | B8 闭合 |

**第 1、2 项是 25 分钟的事，但它们是“框架是否真的在运行”的分水岭。**
