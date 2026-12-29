# MengBot 0.1.96

正式发布（经业主明文批准加入「工作模式」）。在 0.1.95 正式版基础上，新增机器人三档工作模式：**标准 / 纯聊天 / 极简**；其余功能与 0.1.95 保持一致。

## 工作模式（标准 / 纯聊天 / 极简）

在机器人设置中新增「工作模式」分区，三选一，直选直存（直接 `PATCH /api/bots/:id` 提交 `{ workMode }`，服务端拒绝时保留原模式并显示原因，不会假装已切换）：

| 模式 | 工作方式 | 提示词与加载内容 | 工具 | 引擎支持 |
|---|---|---|---|---|
| **标准** `standard`（缺省，旧机器人无需迁移） | 终端编码 agent：读写文件、执行终端命令、联网检索并验证结果 | 自带编码人设的引擎只追加短增量；无原生编码人设的引擎注入完整基线。默认加载标准包技能与 3 条内建工作流 | 保持用户原有工具范围不变（六项核心能力：读/改/写文件、终端、联网搜索/抓取） | 所有引擎 |
| **纯聊天** `chat` | 轻量问答助手，只通过联网搜索与网页阅读回答问题 | 固定纯聊天提示词；不注入 soul/记忆/技能/工作流/装备/电脑等段落，不加载任何技能或工作流 | 只保留联网搜索 + 网页阅读（native 工具与用户授权取交集，用户显式 deny 永远优先） | Claude Agent（claudeAgent） |
| **极简** `minimal` | 固定极简工程师，只保留终端与读图，适合对照与测试 | 固定极简提示词；同样不加载 soul/记忆/技能/工作流/装备/电脑等 | 只保留终端 + 读图（与用户授权取交集） | Claude Agent、Pi Agent（piAgent） |

- **只收窄、不放权**：模式只在用户 `toolScope` 允许的范围内再收窄 native 工具，不放宽任何用户限制；标准模式不改动现有工具范围。
- **不支持就明确拒绝**：在不支持的引擎上选择纯聊天/极简，服务端返回 `409 work_mode_unsupported` 与可读提示（界面显示服务端原文，不显示为已切换）；回合开始前同样拒绝，绝不降级为全工具运行。
- **标准包技能**（`skills/`，技能清单带 `workMode: "standard"`）：`modern-web-guidance`、`mb-code-review`、`mb-debugging`、`mb-git-pr`、`mb-testing-verification`；纯聊天/极简不加载任何 bundled 或私有技能。
- **内建工作流**（只标准模式按触发词注入，不写入 `bot.playbooks`）：`feature-dev`（新功能开发）、`bug-fix`（缺陷修复）、`pre-delivery-check`（交付前检查）。
- **提示词**：工作模式段 `id: work-mode` 位于 persona 之后、soul 之前，属于稳定可缓存段；未传工作模式时提示词与旧版逐字节一致。
- **数据与接口**：`WireBot.workMode?: "standard" | "chat" | "minimal"`，缺省/非法存量按标准；`Store.createBot/patchBot` 校验并持久化；`PATCH /api/bots/:id` 与新建机器人接口校验取值与所选引擎是否支持；`botDefaultsProfileSchema` 接受 `workMode`。

## 主要实现位置
- 共享：`shared/work-mode.ts`（模式/能力集/解析）、`shared/work-mode-tools.ts`（引擎 native 工具映射、与用户 toolScope 取交集、拒绝文案）、`shared/work-mode.test.ts`、`shared/wire.ts`。
- 服务端：`server/work-modes/prompt.ts`、`server/work-modes/playbooks.ts`、`server/system-prompt.ts`、`server/runtime/skills.ts`（`toolScopeForTurn` / `workModeToolsForTurn`）、`server/runtime/chat.ts`（单聊与群聊回合）、`server/drivers/claude.ts`（`--tools` 收窄、访客交集）、`server/store.ts`、`server/routes/bot-patch.ts`、`server/routes/bots-create.ts`、`server/new-bot-defaults.ts`、`server/index.ts`（预览/创建路由依赖）、`server/skill/skill-library.ts`。
- 前端：`src/components/bot-settings/WorkModeSection.tsx`（三档单选卡片 + 直存 + 错误提示）、`src/components/BotSettingsDialog.tsx`、`src/components/bot-settings/sections.ts`、`src/lib/last-bot-section.ts`、`src/components/bot-panel/page-registry.ts`、`src/state/store.tsx`、`src/locales/zh.json` / `en.json`。
- 技能与文档：`skills/{modern-web-guidance,mb-code-review,mb-debugging,mb-git-pr,mb-testing-verification}/`、`docs/work-modes-implementation-plan.md`、`docs/work-modes-standard-playbooks.md`。
- 测试：`shared/work-mode.test.ts`、`server/work-modes/work-modes.test.ts`、`server/routes/bot-patch-work-mode.test.ts`、`src/components/bot-settings/WorkModeSection.test.ts`。

## 验证
- `pnpm typecheck` 通过。
- 工作模式专属测试 4 个文件 35 项全部通过：提示词基线/增量与分段、三档能力映射、Claude/Pi 工具收窄、与用户 toolScope 交集、拒绝路径、内建工作流触发、技能清单解析与标准包/非标准模式筛选、创建/修改接口校验、UI 三选一直存与拒绝回显。
- 受影响的设置界面/面板/上次分区测试 5 个文件 139 项通过。
- `server/drivers/claude.test.ts` 238 项通过（3 项既有跳过）。
- 相关服务端测试 6 个文件 326 项通过；其中 `server/store.test.ts` 与 `server/system-prompt.test.ts` 各有 1 项与工作模式无关的既有基线失败（问候语姓名期望、My Cloud 提示词文案），未在本次改动范围内。
- 改动源文件 oxlint 0 警告 0 错误。
- 正式版从干净标签 `v0.1.96` 工作树构建，通过 `scripts/verify-release.mjs` 发布门禁；Windows x64 安装包与免安装压缩包校验值见 `SHA256SUMS.txt` 与 GitHub Release。

## 说明
- 本次仅把主工作树中属于工作模式的实现（三档模式、技能包、提示词、界面与测试）移植到发布分支 `release/0.1.96` 并提交；主工作树里其它未完成的改动（自配置模型、国内实时通话、APIKEY 校准等）未包含在正式版中。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
