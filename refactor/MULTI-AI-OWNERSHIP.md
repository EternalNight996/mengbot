> 说明：本文中 `<hk-edge-ip>` 为地址占位符，实际地址见私有运维手册。

# 多 AI 并行分工：边界、对接点、主管审批清单

> 2026-11-17 · 基于实测的跨域 import 矩阵（5,858 个代码文件，2,497 对跨域依赖）
> 全部数据来自 `refactor/out/domain-matrix-full.json`，不是估计。

## 0. 一句话结论

**能拆给不同 AI 独立干的是「叶子域」；真正的成本在 4 个共享层 + 1 个打包层，这 5 处必须由主管（人）统一变更。**

## 1. 耦合实测：谁被谁拽着

| 共享/被依赖方 | 被依赖次数 | 性质 |
|---|---|---|
| `shared/` | **1,572** | 前后端公共契约（类型 + 常量） |
| `server/testing/` | **875** | 测试夹具与清理工具 |
| `server/config.ts` | 333 | 配置单例 |
| `server/store.ts` | 331 | 数据层单例 |
| `server/contracts.ts` | 320 | 领域契约 |
| `electron/` | 304 | **前端 `src/` 直接依赖 electron（105 + 43）——这是要修的耦合** |
| `scripts/` | 298 | 构建/验证脚本，横跨所有域 |

## 2. 分工建议（8 个包 + 1 个主管）

| 包 | 范围 | 代码文件 | 出/入耦合 | 可独立度 |
|---|---|---|---|---|
| **A 前端** | `src/**`（components 1,129 / lib 584 / state 56） | 1,769 | 出 shared 325+168、electron 148 | 中（需先解 electron 依赖） |
| **B 设备与浏览器** | `server/browser`(133) + `server/phones`(18) + `server/bot-box`(31) + `server/local-*` | ~200 | 出 testing 26、入 scripts 91 + host 34 | 中高 |
| **C 连接与模型** | `server/mcp`(24) + `server/drivers`(276) + `server/engine-homes`(5) | ~305 | 入 mcp 158、drivers 121 | 中 |
| **D 云端与计费** | `server/cloud`(39) + `server/pay`(71) + `cloudflare/*`(34) | ~144 | **pay 只依赖 packages/contracts，入 0 → 最独立** | 高 |
| **E 邮件与外部通道** | `server/email`(12) + `server/postiz` + `server/webhook-*` | ~20 | 出 shared 6；入 cloud 2 / runtime 2 / routes 1 | **高（12 个文件，末端消费方）** |
| **F 运行时与回合** | `server/runtime`(57) + `server/routes`(179) + `server/index.ts` | ~240 | 出 host 72、入 routes 161 | 低（核） |
| **G 桌面与伴侣** | `electron/`(358) + `companion/`(45) | 403 | 出 server/testing 2 | 高 |
| **H 构建与验证** | `scripts/`(297) + `refactor/`(13 工具) + `deploy/` | ~300 | 入所有域 | 中（被所有人依赖） |

**推荐优先级**：先给 **E（邮件）** 和 **D 的 pay** 和 **G（桌面/伴侣）**，这三个几乎不碰共享层；
`server/runtime` + `server/routes` + `index.ts`（F）是核，**只能一个 AI 独占，且变更要过主管**。

## 3. 对接点（必须共同维护的东西）

### 3.1 契约层（影响面最大）

| 文件/目录 | 消费者 | 规则 |
|---|---|---|
| `shared/` | 1,572 | **只加不改**：新增类型/常量随便；改已有字段必须过主管 + 全量跑测试 |
| `server/contracts.ts` | 320 | 同上；这是跨 AI 的唯一“协议文件” |
| `packages/contracts/` | pay + 外部 | 改它等于改 `server/pay` 的 API，需同步版本 |

### 3.2 单例层

| 文件 | 消费者 | 规则 |
|---|---|---|
| `server/config.ts` | 333 | 新增配置项要同时改：类型、默认值、`.env.example`、`deploy/**/.env.example` |
| `server/store.ts` | 331 | 数据模型改动要迁移脚本 + 备份恢复测试 |
| `server/runtime/state.ts` | 48 字段 | **新增字段必须过主管**（`arch-guard` 会检查形态） |

### 3.3 测试基础设施

| 文件 | 消费者 | 规则 |
|---|---|---|
| `server/testing/*` | 875 | 夹具/清理工具的签名变更会同时打断所有 AI 的测试 → 只能追加 |
| `server/testing/cleanup.ts` | 多处 | 同上 |

### 3.4 构建与打包（最容易漏）

| 位置 | 坑 |
|---|---|
| `scripts/bundle-server.mjs` 的 `ENTRY_POINTS` | **按相对路径列入口**；搬文件不改它就打不出包（tsc 不报） |
| `server/proxy-paths.ts` 的 `resolveProxy()` | 按名字拼 `.ts`/`.js`；搬目录要同步 |
| `refactor/hosts.yaml` | 14 host / 41 route 的唯一声明源；改网关只能改这里 |
| `pnpm-workspace.yaml` + `pnpm-lock.yaml` | 改其一必须同时改另一个 |

## 4. 必须经过主管（人）的 6 类变更

| # | 变更 | 触发条件 | 为什么不能由 AI 自主 |
|---|---|---|---|
| 1 | **契约变更** | 改 `shared/`、`contracts.ts`、`packages/contracts` 的**已有**成员 | 影响 1,572 / 320 个引用点，跨所有 AI |
| 2 | **状态字段新增/删除** | `server/runtime/state.ts` | `arch-guard` 断言 + 全局可变状态是所有分支的共享内存 |
| 3 | **跨域搬迁/重命名** | 移动文件到别的目录、改模块名 | 先例：82 个文件搬迁需 229 处引用重写 + 3 处硬编码清单，**必须原子提交** |
| 4 | **线上部署** | `ops-switch --apply`、`deploy/**` 生效 | 改真实边缘节点（HK `<hk-edge-ip>`） |
| 5 | **依赖增删** | `package.json` / `pnpm-workspace.yaml` | 会改 lockfile，且 `allowBuilds: electron` 会触发下载 |
| 6 | **测试基线放宽** | 提高 `verify-all` 里“允许既有失败 ≤N” | 等于降低质量门 |

## 5. 落到你问的两个域

### 5.1 「硬件 / 设备」= B 包

| 子域 | 文件 | 依赖谁 | 谁依赖它 |
|---|---|---|---|
| `server/browser/` | 133 | testing 26、shared 11、atomic 5、electron 5、procs 4 | **scripts 91**、host 34、routes 22、index 7 |
| `server/bot-box/` | 31 | engine 4、**mcp 4**、proxy 2、procs 2、contracts 2 | drivers 7、routes 4、**email 3**、engine-homes 3 |
| `server/phones/` | 18 | shared 11、decision 3、store 3、testing 3 | host 7、routes 5、harness 3 |

**对接点**：
1. **`scripts/` 里 91 处引用 `server/browser`** —— 打包与 e2e 脚本都在这，B 包改接口要先通知 H 包；
2. `server/host/`（34 + 7 处调用）—— 设备能力由 host 层调度，B 包不能自己改 host；
3. `server/mcp/` 与 `bot-box` 互相依赖（4 处）—— 盒子里的 MCP 桥，**C 包与 B 包必须约定接口**；
4. `server/email/` 依赖 `bot-box` 3 处（邮件里的盒子附件）—— **E 包与 B 包的对接点在 `bot-box/` 的导出面**。

### 5.2 「邮件」= E 包

`server/email/` **只有 12 个文件**，出边：`shared`(6)、`bot-box`(3)、`browser`(2)、`host`(1)、`connector`(1)；
入边：`cloud`(2)、`index`(2)、`runtime`(2)、`routes`(1)。

**它是最适合单独交给一个 AI 的域**：只消费别人的接口，别人只轻量依赖它 7 处。
对接点只有 3 个：`shared/`（邮件类型）、`bot-box/`（盒子附件读取）、`host/`+`routes/`（谁触发发信）。

## 6. 协作机制（不写清楚一定打架）

1. **写作用域**：每个 AI 只在自己的目录写；共享层只读。用 `team_task_create` 的 `write_scopes` 标注；
2. **契约变更流程**：提「契约变更单」→ 主管批准 → 由主管或指定一个 AI 统一改 → 所有 AI 同步最新代码后各自跑 `verify-all`；
3. **每 AI 的验收门**：`node refactor/verify-all.mjs --repo mengbot` 必须 7 门全绿 + 自己域的定向测试绿；
4. **提交粒度**：一次提交只做一件事（搬迁 / 重构 / 契约 / 功能），便于二分定位；
5. **禁止**：跨域顺手改（先例：`bundle-server.mjs` 这种只有打包才炸的耦合，会在合并日爆出来）。
