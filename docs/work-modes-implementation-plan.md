# MengBot 工作模式（Work Modes）实现清单

状态：**已完成并整合进 0.1.96 正式版**（由发布分支 `release/0.1.96` 从主工作树移植工作模式相关改动；设计稿 v3 已获「继续」确认，默认取值已定）
范围：红队装备 gear 不进模式体系；模式固定三档：`standard` / `chat` / `minimal`。

## 已定决策

| 议题 | 结论 |
|---|---|
| 模式取值 | `"standard" \| "chat" \| "minimal"`，字段 `workMode?: WorkMode`，缺省/非法存量值按 `standard` 读 |
| 红队装备 gear | 不进模式体系，现有 gear 功能不动 |
| git-pr | 保留在标准包 |
| 提示词注入 | 分级：引擎自带编码人设的只注入「增量段」；没有原生编码人设的注入「完整基线」 |
| 标准模式工具 | 六项核心工具契约：fs.read / fs.edit / fs.write / shell.exec / web.search / web.fetch |
| 模式与权限 | 模式只收窄，不放权；用户显式 toolScope 仍然生效；引擎无法强制收窄时明确拒绝，不假装生效 |

## 共享基础（已完成）

- `shared/work-mode.ts`：`WORK_MODES`、`parseWorkMode()`、`TOOL_CAPABILITIES`、三模式能力集。
- `shared/wire.ts`：`WireBot.workMode?: WorkMode`。
- `shared/work-mode.test.ts`：4 个单测通过。

## 模块 A：服务端核心（子智能体 wm-core）

1. **数据与接口**
   - `server/store.ts` 的 `BotRecord` 继承 `WireBot`，`createBot` 不写即缺省；`patchBot` 支持 `workMode`。
   - `server/routes/bot-patch.ts`（及创建入口）接受 `workMode`，只允许三值，其余 400；`wireBot` 原样带出。
2. **提示词层** `server/work-modes/prompt.ts`
   - `STANDARD_BASELINE_PROMPT`：完整「终端编码 agent」基线（读→改→写→终端→联网→验证→汇报，语言跟随、诚实报告、按权限执行），控制在约 600–900 汉字。
   - `STANDARD_DELTA_PROMPT`：给自带编码人设引擎的短增量段。
   - `CHAT_MODE_PROMPT`：轻量问答助手人设（只用联网搜索/抓取）。
   - `MINIMAL_MODE_PROMPT`：固定极简工程师提示词。
   - 导出 `workModePromptPart(mode, { nativeCodingPrompt })`，`PromptPart` 的 `id: "work-mode"`。
   - `buildSystemPrompt` 增加 `opts.workMode` / `opts.nativeCodingPrompt`，把该段插在 `persona` 之后、`soul` 之前（稳定段，可缓存）。
3. **调用点**
   - `server/runtime/chat.ts`（约 3996、4945）与 `server/index.ts`（约 1279）构造提示词时传入 bot 的 `workMode`。
   - `nativeCodingPrompt` 按引擎判定：CLI/ACP 类编码引擎为 true；无法判定时按 false（注入完整基线，保证新 bot 有指令可用）。
4. **非标准模式的内容屏蔽**
   - `chat` / `minimal`：不注入 soul/memory/技能/工作流/gear 等段（实现为模式过滤，不改各段生成逻辑）。
5. **工具收窄（真实执行）**
   - `chat`：只留 web.search / web.fetch。
   - `minimal`：只留 shell.exec / image.read。
   - 复用现有 `toolScope` 机制（`shared/tool-scope.ts`）：按引擎的 native 工具名映射生成有效 scope。
   - 引擎不支持 native 裁剪时，切换或执行该模式直接报「该引擎暂不支持此工作模式」，不得降级为全工具运行。
   - 标准模式不改现有工具范围（不新增收窄，也不放宽）。
6. **标准包挂载**
   - 标准模式：默认启用标准包 bundled 技能（见模块 C 的 id）与内建工作流（`feature-dev` / `bug-fix` / `pre-delivery-check`，按触发词注入）。
   - 纯聊天 / 极简：以上都不加载。
   - 现有 4 个内置技能（create-verification-skill / data-dashboards / phone-harness / social-posts）行为保持不变。
7. **测试**：提示词段顺序与内容、模式过滤、API 校验、缺省=standard、不支持引擎的拒绝路径。

## 模块 B：设置界面（子智能体 wm-ui）

- bot 设置里新增「工作模式」三选一（标准 / 纯聊天 / 极简），带一句话说明；读取 `bot.workMode ?? "standard"`，通过 `PATCH /api/bots/:id` 提交 `{ workMode }`。
- 三档说明文案（简中，其余语言同步）：
  - 标准：终端编码 agent，可读写文件、执行终端命令、联网检索，默认加载开发技能与工作流。
  - 纯聊天：只保留联网搜索与网页阅读，不读写文件、不运行命令、不加载技能。
  - 极简：只保留终端与读图，固定提示词，适合测试与对比。
- 若引擎不支持某档（接口报错/能力标记），界面要显示明确提示，不能显示为已切换成功。
- i18n 同步，`pnpm i18n:check` 通过；现有设置项布局不变。

## 模块 C：标准包内容（子智能体 wm-pack）

- 技能（`skills/<name>/SKILL.md` + `manifest.json`，沿用现有 bundled 技能格式）：
  - `modern-web-guidance`：UI/前端；来源 https://github.com/GoogleChrome/modern-web-guidance ，检索式用法（`npx -y modern-web-guidance@latest search/retrieve`），描述中文化，触发词覆盖 HTML/CSS/客户端 JS、弹窗、表格、暗色模式、表单、无障碍、性能指标等。
  - `mb-debugging`、`mb-code-review`、`mb-testing-verification`、`mb-git-pr`：四个开发技能，带 `mb-` 前缀避免与引擎原生捆绑技能重名。
- 工作流三条（`feature-dev` / `bug-fix` / `pre-delivery-check`），由模块 A 的内建 playbook 机制注入。
- 不纳入：`/batch`、`/loop`、`/claude-api`、`/doctor`、`$skill-creator`、`$skill-installer`、`$create-plan`、`dsh-doc`。

## 验收

- `pnpm typecheck`、`pnpm lint`、相关 vitest 用例通过；`pnpm i18n:check`（改 locales 时）通过。
- 功能回归：标准=默认无感；纯聊天/极简在支持的引擎上工具确实被收窄；在不支持的引擎上有明确拒绝。
