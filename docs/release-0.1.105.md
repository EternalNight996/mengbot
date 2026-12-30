# MengBot 0.1.105

正式发布（团队组建成本优化）。修复 Chief（如小梦）通过 `propose_team_setup` 组建团队时容易把多个新 bot 都固定成同一个高价模型的问题：新建成员现在可以省略 `modelSelection`，由 MengBot 现有的角色感知自动分配按成本与能力选型；只有用户明确指定模型时才会写死。

## 改动：团队组建的新成员按角色与成本自动选模型
- **根因回顾**：`propose_team_setup` 原先强制每个新 bot 必填 `modelSelection`；只要传了模型，`server/store.ts` 的 `newBotSelection()` 就直接采用，完全跳过 `runAutoAssign()`。于是小梦在创建「贪吃蛇游戏小组」时凭自己的判断给策划、前端、测试三名新成员统一填了 `mengbotAccount / deepseek-v4-pro`。
- **可选 `modelSelection`**：新 bot 的校验只要求 `name`、`title`、`soul`（`server/team/team-setup-requests.ts`、`server/store.ts` applyTeamSetup 同步）；省略 `modelSelection` 时走 `newBotSelection(undefined, title)` → `runAutoAssign(title)`，沿用现有 0-4 层选型策略：
  - 角色能力下限（开发/工程类需 high，策划/设计/分析/写作类 medium，其余 any）；
  - 边际成本分档（免费 > 已订阅 > 按量付费），按角色预估 token 用量计算单任务成本；
  - 同成本档内按质量/健康度/延迟/均衡排序（同厂商或同模型占比超 40% 只在本档内降权）；
  - 结果落在新 bot 的 `modelSelection` 与 `modelAssignment`（`assignmentReason` / `candidates` / `excluded` / `noAvailableTarget` / 回退原因），可追溯；全排除或异常时回退默认模型并标注 `fallbackReason`，不阻塞创建。
- **显式指定仍然尊重**：创建时若传了 `modelSelection`（如用户点名要某个模型），仍按传入值完成，不调用自动分配、不写 `modelAssignment`。
- **审批/预览卡**：新 bot 未带 `modelSelection` 时，团队方案卡片会显示 `Default AI and model: auto-assigned for this role by cost (you can change it later in the bot's settings).`；应用结果里每个新 bot 返回实际分配到的 `modelSelection`，方便 Chief/用户查看，之后仍可在机器人设置里单独改。
- **关闭自动分配时**：若配置 `newBots.autoAssign: false`，省略 `modelSelection` 会按原有逻辑回退到工作区默认模型（`bootSelection`），不写 `modelAssignment`。

## 提示词与工具说明（让 Chief 默认不写死模型）
- `server/chief/chief-of-staff.ts` 的团队组建指引新增：新 bot 省略 `modelSelection`，除非用户明确要求某个模型；省略后 MengBot 按角色分配成本合适的模型（能力要求低的角色用更便宜的模型）；只有用户点名时才用目录里的精确 ID。
- `server/drivers/agents-catalog.ts`：`propose_team_setup`、`create_bot` 的说明与 `fields.modelSelection` / `fields.soul` 描述同步更新（`modelSelection` 对新 bot 可选；更新时用于修改默认模型；`soul` 不再声称需要跟 `modelSelection` 一起提供）。
- 重新生成了 `server/drivers/agents-catalog-goldens/` 下 4 个快照（`full.tools-list.json`、`profiles.json`、`bridged.tools-list.json`、`bridged.profiles.json`），并按工具目录提示手动更新了 `agents-catalog-wire.test.ts` 与 `agents-bridge-wire.test.ts` 的 `BUDGET_BASELINE`。

## 主要改动文件
- `server/team/team-setup-requests.ts`（新 bot 不再要求 `modelSelection`；方案卡注明按角色与成本自动分配）。
- `server/store.ts`（`applyTeamSetup` 新 bot 校验去掉 `modelSelection` 必填，交由 `newBotSelection` 自动分配并写入 `modelAssignment`）。
- `server/chief/chief-of-staff.ts`（Chief 提示词：默认省略 `modelSelection`，按角色成本分配）。
- `server/drivers/agents-catalog.ts` 与 `server/drivers/agents-catalog-goldens/**`、`server/drivers/agents-catalog-wire.test.ts`、`server/drivers/agents-bridge-wire.test.ts`（工具说明与快照/预算基线）。
- `shared/team-setup.ts`（`modelSelection` 注释说明可选与自动分配语义）。
- 测试：`server/team-setup-requests.test.ts`（新增 2 项：省略 `modelSelection` 被接受且卡片提示按角色成本自动分配；`name/title/soul` 仍必填）、`server/store.test.ts`（新增 1 项：省略时按角色调用自动分配并记录 `modelAssignment`、显式模型仍被尊重）、`server/chief-of-staff.test.ts`（更新钉住的团队组建提示词期望）。

## 验证
- 新增测试全部通过：
  - `server/team-setup-requests.test.ts` 新增 2 项通过（含原有用例共 74 项通过）。
  - `server/store.test.ts` 新增用例 `auto-assigns new bots by role when modelSelection is omitted and keeps an explicit choice` 通过；完整文件中 165 项通过、1 项跳过、仅 1 项既有无关失败 `greets the person by the first name they have given by the time the bot is created`（期望英文转写 `Mengyou`，当前离线环境返回 `梦游`；已在干净标签 `v0.1.104` 上复现为既有环境问题，与本次改动无关）。
  - `server/team-setup.e2e.test.ts`、`server/tool-schema-profile.test.ts`、`server/chief-of-staff.test.ts` 通过。
  - `server/drivers/agents-catalog-wire.test.ts` 与 `server/drivers/agents-bridge-wire.test.ts` 共 88 项通过（重生成快照后）；`server/team-setup-requests.test.ts` + 其他受影响测试通过。
- `pnpm typecheck` 通过；改动 TS 文件 `oxlint --deny-warnings` 0 警告 0 错误。
- 正式版从干净标签 `v0.1.105` 工作树构建并通过 `scripts/verify-release.mjs` 发布门禁；打包后 `resources/server/index.js` 含新校验逻辑与提示词文本，`resources/server` 内 agents 工具说明已为更新后的版本。

## 使用说明
- 安装 0.1.105 后，对小梦说「组建一个游戏小组」这类请求时，她默认不会再给新成员写死同一个 pro，而是省略模型让 MengBot 按角色成本分配；如果希望某角色用指定模型，直接说「前端用 deepseek-v4-pro，其余用 deepseek-flash」即可，她会带精确 `modelSelection` 提交。
- 已有机器人（包括阿游/阿码/阿测）的模型不会被升级改动；需要调整请继续在机器人设置里改，或让小梦用团队组建更新。
- 自动分配的候选与理由保存在新 bot 的 `modelAssignment` 中，可在机器人设置/模型说明中查看。

## 说明
- 本次不修改自动分配算法本身（`server/runtime/auto-assign.ts` 保持不变），只是让团队组建的新成员能走它；显式指定的模型始终优先。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
