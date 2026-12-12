# 第 3 件：chat.ts 5,979 行拆分的真实诊断

> 2026-11-17 · **我先推翻了自己之前的两个判断**，再给结论。

## 一、之前的判断是错的

| 我之前说 | 实测 | 错在哪 |
|---|---|---|
| `beginTurn` 1,113 行、`runClaimedGroupMemberTurn` 982 行是巨型函数 | **两者在 chat.ts 里都只有 2 行**（转发门面，真身早被前几轮重构搬走） | 我引用的是 index.ts 时代的历史数字 |
| 5 个候选切片共享同一闭包，机械拆分已穷尽 | 部分对：真零依赖函数还有 **59 个**，但合计只有 **313 行**（很多是 2 行门面） | 没算清「能拆多少」 |

## 二、chat.ts 的真实构成（5,979 行）

| 部分 | 行数 | 占比 |
|---|---|---|
| **函数体**（165 个） | **1,928** | 32% |
| **const 声明**（137 个） | **728** | 12% |
| 空行 + 注释 + 多行 import + 散句 | 3,323 | 56% |

**最大函数只有 99 行**（`configStatus`），其次 83 / 75 / 57 / 57 / 52 / 50 —— **一个巨型函数都没有**。

所以「chat.ts 太大」不是「函数太大」，是「**165 个短函数 + 137 个常量聚合在一个文件**」。

## 三、SCC 的实体找到了：L1725–1921

那 197 行不是常量表，是**服务装配（依赖注入接线板）**：

```ts
export const handoffTicks = createHandoffTicks(), coordinator: Coordinator = createCoordinator({
  dataDir: DATA_DIR,
  now: Date.now, wrote: handoffTicks.kick,
  legacyThreads: { standingThreadOf: botId => botMainThread(botId) ?? ..., botOfThread: ... },
  host: { holdReason: (node) => queuedStatus(node), statusReply: ..., ... },
  // …197 行，把本文件 100+ 个函数接进 coordinator
});
```

**这才是强连通分量的源头**：它引用了本文件几乎所有函数（`botMainThread`、`queuedStatus`、
`roomRootProblem`、`roomHandoffProblem`…），所以任何切片都会把它拖进闭包 —— 这就是之前
「5 个候选切片共享同一闭包」的真正原因。

## 四、结论：机械拆分到此为止，下一步是端口注入

| 路径 | 能减多少 | 代价 | 判断 |
|---|---|---|---|
| 抽 59 个零依赖函数到 `chat-leaves.ts` | **313 行（5%）** | chat.ts 还要 re-export 59 个名字 | ❌ 收益 < 风险 |
| 抽 L1725–1921 装配块到 `chat-wiring.ts` | 197 行（3%） | 它引用的 100+ 函数得一起搬 → 等于重构整个模块 | ❌ 假动作 |
| **端口注入**：coordinator/handoffTicks 的依赖改成参数传入 | chat.ts 可降到 ~3,000 行 | 改 index.ts 接线 + 全量回归（2,907 用例已在位） | ✅ **唯一正解，3–5 天** |

**精确坐标：L1725–1921，197 行的 `createCoordinator({...})` 装配块。**

## 五、为什么这轮不做

不是推不动，是**不该在「结构搬迁刚落地、7 道门刚全绿」的当口动**：

1. 端口注入要改 100+ 个函数的签名（自由函数 → 依赖参数）；
2. 每改一处都可能打断 2,907 个回合用例；
3. 而现在最大收益已经拿到：`index.ts` 15,938 → 8,494、`server/` 顶层 577 → 205、`server→client` 反向依赖 99 → 0。

**建议**：作为独立任务立项，有 2,907 用例 + 7 道门托着，一天一批地做。
