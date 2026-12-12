# chat.ts 剩余部分的拆分方案（BLOB-PLAN）

> 生成时间：2026-11-17 03:2x · 对象：`server/runtime/chat.ts` 剩余部分

## 1. 事实（实测，不是估计）

| 指标 | 值 |
|---|---|
| chat.ts 当前行数 | 5,987 |
| 最大 4 个函数 | `beginTurn` 1,113 行 / `runClaimedGroupMemberTurn` 982 行 / `startGroupTurn` 252 行 / `handoffTicks` 197 行 |
| 这些函数的**提取闭包** | **各 374 个声明（完全相同的数字）** |
| 闭包 ≤45 且 ≥20 行的声明 | **仅 1 个**（`checkedTaskModelSwitch`，31 行） |

**结论：chat.ts 剩余部分是一个强连通分量（SCC）—— 374 个声明互相引用，任何单个函数都拽着全部分。**
机械拆分（搬文件）到此为止，再搬只是把它整体改名。

### 已用尽的机械手段

| 手段 | 结果 |
|---|---|
| 按域关键词分簇（streaming/threads/turns/rooms） | 闭包全部回到 ~493 |
| 按前缀 token 自动分簇（`chat-autosplit`，闭包 ≤6） | 已无候选 |
| 提高闭包预算到 ≤30、最小 40 行 | 已无候选 |
| 单独搬最大声明（闭包 ≤45） | 只剩 1 个 31 行小函数 |

## 2. SCC 内部按角色分组

| 角色 | 代表声明 | 大致行数 |
|---|---|---|
| 回合生命周期 | `beginTurn`(1113) / `runClaimedGroupMemberTurn`(982) / `startGroupTurn`(252) / `runGroupGoalStep`(83) | ~2,600 |
| 事件与广播 | `broadcast` / `notify` / `wants` / `streamFor` / `memberFrame` / `teamConfigFrame` | ~250 |
| 配置与状态快照 | `configStatus`(99) / `configForAccess` | ~200 |
| 看门狗与韧性 | `watchdog`(72) / `handoffTicks`(197) / `cacheKeepWarm`(36) | ~350 |
| 计算机/引擎绑定 | `bindTurnComputer`(75) / `readyLocalVmForTurn`(44) / `startScreenPoller`(40) | ~200 |
| 卡片与技能交互 | `respondToCard`(50) / `appendSkillRequestCard`(57) / `skillReview`(40) | ~200 |

## 3. 为什么只能改设计，不能再搬

这 374 个声明共享同一批模块级可变状态，以及同一批闭包捕获的局部变量。
搬走任何一个函数，都要把它引用的 12–40 个名字一起带走，而这些名字又被剩下的 300 多个函数引用——这就是 SCC。

### 路线 A：端口对象（推荐）

1. 为每个角色定义 `interface XxxPort`；
2. 大函数改成 `function beginTurn(deps: TurnDeps)`，`deps` 在装配处构造；
3. 角色函数逐步搬进独立模块，只依赖 Port 接口；
4. 每搬一个角色：`tsc` 绿 + 该角色定向单测绿。

工作量：`beginTurn` 一个函数要拆出约 15 个依赖方法，至少 3–5 天，且必须先有回归测试。

### 路线 B：事件总线对象化（建议先做）

把 `broadcast/notify/wants/streamFor` 做成 `EventBus` 类实例并注入。
它只有约 250 行，却被 300+ 处调用；解开后其余闭包预计从 374 降到 200 量级。

## 4. 建议顺序

1. EventBus 抽取（试点）；
2. `configStatus` 接受 `ConfigDeps`（46 处调用点机械替换）；
3. 看门狗/缓存组；
4. 卡片/技能组；
5. 最后才是 `beginTurn` / `runClaimedGroupMemberTurn`。

## 5. 明确不做

- 不为“看起来拆干净”而把 SCC 整体改名成另一个文件；
- 不在缺 `beginTurn` 回归测试的情况下动那 2,000 行核心；
- 不改线上 Caddy 配置（等人工确认）。
