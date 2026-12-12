# ADR：新员工自动分配 0-4 层策略

- 状态：已实现（P0-G 算法 + P0-F 默认开启 + fail-open + 决策日志 + 网关级健康/额度信号）
- 决策人：MengBot 后端架构师
- 日期：2026-11-23
- 相关文件：
  - 纯算法（可测）：`server/runtime/auto-assign.ts`
  - 健康信号记录：`server/runtime/model-health.ts`
  - 装配与接线：`server/runtime/context.ts`、`server/runtime/chat.ts`、`server/store.ts`、`server/index.ts`
  - 决策日志：`server/decision-log.ts`
  - 跨端契约：`shared/auto-assign.ts`、`shared/wire.ts`
  - 单元测试：`server/runtime/auto-assign.test.ts`、`server/runtime/auto-assign-acceptance.qa.test.ts`

## 背景与目标

旧实现 `autoNewBotSelection`（`server/runtime/context.ts:35-57`）只按「在用该厂商 bot 数最少优先、同数按 instanceId 字母序」排序，推荐池取自 `instance.models`。没有成本、质量、延迟、健康。本次重做按 0-4 层实现，输出候选清单 + 每项得分 + 排除原因 + assignmentReason，供 UI 展示，且默认开启。

## 决策：分档 + 档内排序 + 硬门槛，不做加权总分

便宜但坏的模型不能靠权重赢。因此：

- 第 0/1 层是**硬排除**（不进候选），不是降分。
- 第 2 层是**成本分档**（免费 < 订阅 < 按量），不是权重。
- 第 3 层是**门槛**（延迟/失败率超限则降权或垫底），不是权重。
- 第 4 层均衡只在**同档内降权**，永不跨档（不为均衡把新员工塞进更贵更差的模型）。

### 0 硬排除

- 厂商级：`enabled === false`、`hidden`、`state !== "available"`（含联不通/健康检查失败）、`authenticated === false`、`freeFallback === true`（无登录/订阅/密钥的兜底）。
- 模型级：`disabledModels` 命中、熔断中（连续失败 ≥3 次、冷却 10 分钟）、免费额度用尽且未订阅、能力档低于角色下限（见第 1 层）。
- 全排除时回退 `bootSelection`，并在结果里标 `noAvailableTarget: true`（UI 明示「自动分配暂无可用目标，已用默认模型」，不静默）。

### 1 角色能力下限

角色（bot 的 `title`）→ 最低能力档：

| 角色 | 最低档 | 典型 token 画像 |
|---|---|---|
| 代码 / 长任务 / 多步工具 | high | 8k in / 4k out |
| 研究 / 写作 | medium | 2k in / 2k out |
| 闲聊 / 摘要 | any | 1k in / 0.5k out |

模型能力档由 `capabilityTierOf()` 按已知模型族关键字归类（high > medium > any）。**候选池 = `seedModels ∪ offered`**（不再只盯默认模型），先按能力档筛 offered，再进 0-4 层排序——同厂商 offered 里有合格模型时不会被误判「无可用目标」。**数据缺口**：仓库暂无权威「模型→能力档」目录，这是启发式，后续应接真实目录（见「遗留项」）。

### 2 边际成本分档

- 免费池（`:free` 后缀或价=0，且免费额度未用尽）→ 档 0。
- 已付费订阅（`snapshot.billing === "subscription"`，额度未用完，边际成本 0）→ 档 1。
- 按量付费 → 档 2，档内按「单位任务成本 ÷ 质量系数」升序（质量系数 high=1.5 / medium=1.2 / any=1.0）。
- 免费/订阅余额 <15% 降权（`demoted:low-balance`）。额度耗尽（余额 0）由网关事件实时写入，订阅实例的非免费模型直接排除（`subscription-quota-exhausted`）；免费池模型的额度失败写 `free-quota-exhausted`。**部分余额（<15% 但 >0）仍需主动轮询 plan-usage，当前未接**，见遗留项。

### 3 质量与速度（同档内）

- 质量优先：质量序 `qualityRank` = 厂商档位（沿用 `shared/ai-ranking.ts` 的 TIERS）× 10 + 能力档位。
- 同质量看 P50 首字延迟：>8s 降权（`demoted:latency`）；>20s 或超时率 >20% 只在无更好选择时用（`last-resort:*`，垫底）。首字延迟由 `turn.started` → 第一条 `content.delta` 实测，按厂商+模型分别记录。
- 失败率按「厂商+模型」分别统计，>20% 降权（`demoted:failure-rate`），一个模型坏不废整个厂商。熔断、延迟、额度信号都由 `server/runtime/model-health.ts` 在运行时事件上落账，重启清零。

### 4 均衡（同档内）

单厂商占比 >40% 或 >8 个、单模型同理 → 降权（`demoted:provider-share` / `demoted:model-share`）。仅同档内生效。

### 兜底与可解释

- 模板自带模型（`profile.modelSelection`）永远优先，不覆盖。
- 用户手动改过模型的 bot 永不自动改回——`newBotSelection` 只在新建时调用。
- 全排除回退 `bootSelection` 并带 `noAvailableTarget` 标记。

## 默认值语义（P0-F 迁移）

`autoAssignEnabled(value)`：`undefined` → 开，仅显式 `false` → 关，`true` → 开。两处判断 `=== true` 改为 `!== false`：

- `server/runtime/context.ts`（`newBotSelection` 内）。
- `server/runtime/chat.ts:5908`（settings 摘要，向客户端报告 `autoAssign: true` 默认开）。

## fail-open（try/catch + 结果校验，绝不做异步预算）

分配决策绝不影响建员工：`selectAutoAssignment` 是同步纯函数，不存在「等分配 300ms」，因此不做 AbortSignal / Promise.race。fail-open 分两层：

- `context.ts` 的 `autoNewBotAssignment` 把「装配 + 纯函数 + 结果校验」整段包 try/catch：任何异常 / 非法结果 / 全排除都回退 `bootSelection`（经 `newBotSelection` 校验），并在 `modelAssignment.fallbackReason` 写原因 token（`exception` / `invalid-selection` / `no-available-target` 三选一）。
- `store.ts` 的 `runAutoAssign` 是建员工边界的兜底：异常 → `exception`，`null`（开关关闭）→ 默认模型且不写 assignment，空 selection + `noAvailableTarget` → `no-available-target`，空 selection → `invalid-selection`。绝不抛出、绝不阻塞、绝不把空 selection 落成有效模型。

结果校验口径：`instanceId/model` 非空、实例 `enabled !== false`、模型未被 `disabledModels` 移除。

## 决策日志（替代影子门禁，只审计、不改变生效行为）

每次新建（自动分配开启时）都落一条**不含对话内容**的记录到 `server/decision-log.ts` 的 `appendAutoAssignDecision`：

- 落盘：`<data>/decisions/auto-assign/YYYY-MM.ndjson`，与授权决策日志分文件、分队列、fire-and-forget（绝不拖垮建员工）。
- 记录内容：`stateHash`（角色 + 厂商/模型装配 + 用量分布的 sha256 前 16 位）、`roleTier`（角色分类 high/medium/any，**不含角色原文**）、`latencyMs`（耗时 ms）、`selection`（最终选择）、`noAvailableTarget`、`fallbackReason?`、`candidates`（每项得分）、`excluded`（排除原因）。**绝不记对话内容**。
- 决策日志默认开启、只作日志，**不改变任何生效行为**（不再有「先影子后生效」的 record-only 两周观察期）。

## 函数签名与输出结构（QA 按此写单测）

```ts
// server/runtime/auto-assign.ts
selectAutoAssignment(input: AutoAssignInput): AutoAssignOutput

interface AutoAssignInput {
  role: string;                                   // bot 的 title
  instances: readonly AutoAssignInstance[];
  usedByProvider: Readonly<Record<string, number>>; // instanceId -> bot 数
  usedByModel: Readonly<Record<string, number>>;     // "instanceId/model" -> bot 数
  health?: (instanceId, model) => AutoAssignHealth | undefined; // 缺省=中性
  priceOf?: (model) => UnitTaskPrice | null;             // listPriceFor 结构
  now?: number;
}

interface AutoAssignOutput {
  candidates: AutoAssignCandidateView[];  // 全部候选，最优在前（含选中者）
  excluded: AutoAssignExclusionView[];    // 0-1 层排除（model=null 表示整厂商）
  selection: ModelSelection | null;       // 选中者；全排除为 null
  assignmentReason: string[];             // 命中规则 token，如 ["cost:free","balanced"]
  noAvailableTarget: boolean;             // 全排除 true
}

interface AutoAssignCandidateView {
  instanceId: string; model: string;
  capabilityTier: "high" | "medium" | "any";
  costTier: "free" | "subscription" | "metered";
  unitTaskCostUsd: number | null;   // 未知 null，从不把未知当免费
  qualityRank: number;              // 越小越好
  latencyP50Ms: number | null;
  failureRate: number | null;
  demoted: boolean;                 // 被 3/4 层降权（仍在候选，排序靠后）
  reasons: string[];                // 命中规则 token
}

interface AutoAssignExclusionView {
  instanceId: string; model: string | null; reasons: string[];
}
```

持久化视图 `ModelAssignment`（挂在 `bot.modelAssignment`，`shared/wire.ts` 的 `WireBot`）：

```ts
interface ModelAssignment {
  assignmentReason: string[];
  candidates: AutoAssignCandidateView[];
  excluded: AutoAssignExclusionView[];
  noAvailableTarget: boolean;
  fallbackReason?: string; // 回退默认模型的原因 token：exception / invalid-selection / no-available-target；正常分配时缺省
}
```

## 测试矩阵

`server/runtime/auto-assign.test.ts` 覆盖：六类场景（只有免费 / 只有付费订阅 / 免费额度见底 / 全部不可用 / 高延迟且有更好选择 / 联不通厂商 / 单厂商占比超阈值）+ 迁移语义 + 能力下限 + 边际成本排序 + 熔断。运行：`npx vitest run server/runtime/auto-assign.test.ts`（18 项全过）。

`server/runtime/model-health.test.ts` 覆盖网关级真实信号：单模型连续失败只冷却它自己、冷却到期恢复、首字延迟按回合测量、免费额度只标记对应模型、订阅 engine/model 额度耗尽的作用范围、按量 402 不算订阅余额。运行：`npx vitest run server/runtime/model-health.test.ts`。

## 遗留项（后续收敛，不阻塞本次）

1. **能力档目录**：`capabilityTierOf` 是关键字启发式，缺权威「模型→能力档」数据源。待产品侧给出目录后替换。
2. **部分余额（<15%）**：额度耗尽（0）已由运行时事件实时接通；但「还剩 15% 以下」需要主动轮询 `plan-usage`（Claude/Codex/Grok 的订阅窗口），当前没有后台轮询，`demoted:low-balance` 在生产只会由「已耗尽」触发。后续接 plan-usage 定时刷新即可。
3. **熔断与额度状态重启即清**：`model-health.ts` 为内存记录，重启后连续失败计数与额度标记清零（可接受，已文档化）。
