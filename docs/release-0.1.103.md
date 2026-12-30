# MengBot 0.1.103

正式发布（新功能版）。在 0.1.102 基础上，Workspace Hub 新增两个内置工具工作台：**编程开发**（`coding-dev`）与**视频工作流**（`video-workflow`）。两者只做编排与预填：点模板、阶段或工具只把技能/插件引用与提示词放进共享输入框，由用户确认后手动发送，不自动执行、不自动安装、不新增运行时。

## 新增内置工具
| 顺序 | id | 名称 | 图标 / 主色 | 视图 |
|---|---|---|---|---|
| 2 | `coding-dev` | 编程开发 | 新增 `code`（Code2）/ sky | `coding-dev` |
| 3 | `video-workflow` | 视频工作流 | `workflow` / violet | `video-workflow` |

- Workspace Hub「内置工具」按 video-assembly → coding-dev → video-workflow → memory-eternal → … 排列；可从 Hub 加入/打开，也会被工作区切换器与 Hub 卡片测试覆盖（Hub 内置工具数 9 → 11）。
- 左侧 Sidebar 在编程开发 / 视频工作流页面保持当前助手高亮，点击助手在当前页内切换（与视频组装工作台一致）。

## 编程开发工作台（`coding-dev`）
- **首页**：深色居中布局（与视频组装首页同宽 1240px、同滚动与 Composer 留白）。
- **5 个任务模板**：新功能开发（默认）、修 Bug、重构 / 迁移、代码评审、接手旧项目。模板卡显示一句说明、产物清单与内置技能徽标；支持 `role=tablist` 左右方向键切换并同步预填。
- **6 步流程条**：需求 → 规格 → 计划 → 实现 → 验证 → 交付；每步卡片带一句提示，点击只预填该阶段提示词与对应内置技能引用（`/coding-workflow`、`/mb-debugging`、`/mb-testing-verification`、`/mb-code-review`）。
- **3 个开发工具**：打开项目（调用现有 `window.ogb.pickFolder` 目录选择器，把选中路径写入提示词；无原生选择器时改为让用户提供路径的提示词）、规格驱动、工程纪律。引擎与模型沿用输入框自带的选择器，不再单列卡片。
- **最近开发任务**：只读扫描 `<DATA_DIR>/task-workspaces/<botId>/<threadId>/coding/<slug>/`；显示标题、项目/分支/引擎、已完成阶段数、产物数与更新时间；点击用现有 `switchTask` 打开对应会话；助手已被删除时给出提示。
- **内置技能**：新增 `skills/coding-workflow/SKILL.md`（六步流程、`coding/<task-slug>/` 产物约定 brief.md / spec.md / plan.md / tasks.md / notes.md / verification.md / delivery.md / meta.json、不自动 commit/push 等纪律）；流程思路来源注明 github/spec-kit、Fission-AI/OpenSpec、obra/superpowers（MIT），为随应用内置的精简版。

## 视频工作流工作台（`video-workflow`）
- **首页**：同风格深色布局，独立新 id（不使用已退休的 `official-short-video`）。
- **5 个视频模板**：口播 / 知识解说（默认，引用 `mxai-creative` + `#jianying`）、产品营销短片（`xyq-marketing-skill` + `#jianying`）、AI 短剧 / 漫剧（`xyq-short-drama-skill`）、二创解说（`mxai-creative` + `#jianying`，提示确认原视频授权）、图生视频（`mxapi`）。每张卡显示输入、产物与主技能名。
- **技能状态诚实显示**：读取当前助手 `/api/bots/<botId>/skills?threadId=…` 的已启用技能；已启用显示「已安装」，未启用显示「未安装 · 引导安装」，查询失败/加载中显示「状态未知」。点击未安装技能对应的模板或阶段不假装可用，而是预填安装并验证该技能的提示词；状态未知时仍可正常预填模板。
- **6 步流程**：选题定位 → 脚本分镜 → 角色与素材 → 配音与字幕 → 剪辑装配 → 导出交付；点击阶段按当前选中模板的技能/插件预填该阶段提示词。
- **专业应用行**：复用现有的剪映（插件引用，发送时若当前助手有 MCP 白名单则补入 `jianying`）、全能画布 CLI（即梦 CLI 安装引导）、短剧创作 CLI 安装引导；另有「去视频组装工作台」按钮切换到现有 `video-assembly` 视图。
- **最近项目**：只读扫描 `<DATA_DIR>/task-workspaces/<botId>/<threadId>/video-workflows/<slug>/`，读取 `project.json` 的 `title`/`template` 与产物；显示模板名、已完成阶段、产物数、更新时间；点击 `switchTask` 打开对应会话。

## 共享交互与只读接口
- 新增共享 `ReferenceChip`（原视频工作台 `VideoReferenceChip` 改为复用其实现，保留 `data-video-ref*` 属性与原有测试）、`useWorkbenchComposer` 与 `WorkbenchComposerDock`：所有新工作台只向共享 Composer 挂引用 chip 与 token（`/技能`、`#插件`），发送时把缺失 token 前置进消息正文，不自动发送。
- 新增只读接口：`GET /api/coding-dev/tasks` 与 `GET /api/video-workflows/projects`；返回任务/项目摘要（不含文件内容），仅 GET，其余方法/路径交还路由表。
- 阶段状态完全由产物文件推导，无数据库、无写接口、无新增后台进程/端口/vault/安装标记：
  - 编程：`brief.md` → 需求；`spec.md` → 规格；`plan.md` 或 `tasks.md` → 计划；`notes.md` / `diff.patch` / `changes.md` → 实现；`verification.md` → 验证；`delivery.md` → 交付。
  - 视频：`brief.md` → 选题；`script.md` 或 `storyboard.md` → 脚本分镜；`assets/` 有文件 → 素材；`subtitles.srt`/`.vtt` 或 `voice/` 有文件 → 配音字幕；`assembly.md` 或 `draft/` 有文件 → 剪辑装配；`delivery.md` 或 `export/` 有文件 → 导出。
- 扫描只接受匹配白名单的 bot/thread 目录名与 `[a-z0-9][a-z0-9-]{0,63}` 的 slug，跳过符号链接，不跟随越界路径，不读取超过 16 KiB 的 meta；每次最多统计 500 个文件，返回最新 20 条。
- 不修改用户项目目录、剪映草稿、原始素材、记忆库与任何已有设置；打开任务/项目只通过现有会话切换完成。

## 主要改动文件
- 新增：`shared/workbench-artifacts.ts`、`server/workbench-artifacts.ts`、`server/routes/workbench-artifacts.ts`、`src/lib/workbench-artifacts.ts`、`src/components/workbench/ReferenceChip.tsx`、`src/components/workbench/use-workbench-composer.ts`、`src/components/workbench/WorkbenchComposerDock.tsx`、`src/components/coding-dev/{catalog.ts,CodingDevHome.tsx}`、`src/components/video-workflow/{catalog.ts,VideoWorkflowHome.tsx}`、`src/components/{CodingDevPage.tsx,VideoWorkflowPage.tsx}`、`skills/coding-workflow/SKILL.md`。
- 修改：`src/lib/workspace-entries.ts`（新增两个内置工具、视图与 `code` 图标名）、`src/components/WorkspaceIcon.tsx`、`src/state/store.tsx`（activeView 联合类型）、`src/App.tsx`（两个视图分支）、`src/components/Sidebar.tsx`（新视图保持选中与页内切换）、`src/components/video-assembly/VideoComposerReferences.tsx`（复用共享 chip）、`src/locales/{en.json,zh.json}`（新增 125 个键，其余语种回退英文）、`server/index.ts`（注册只读路由）。
- 测试：新增 `server/workbench-artifacts.test.ts`（4 项：编程阶段、排序限制、视频阶段、只读路由）、`src/components/CodingDevPage.test.ts`（5 项）、`src/components/VideoWorkflowPage.test.ts`（7 项）；更新 `src/lib/workspace-entries.test.ts`、`src/components/WorkspaceHub.test.ts`、`src/components/AiVoiceEntry.test.ts` 的内置工具清单。

## 验证
- 新增测试 16 项 + 受影响的既有测试（workspace-entries / WorkspaceHub / AiVoiceEntry / VideoAssemblyPage / video-assembly-navigation）全部通过：`7` 个测试文件 `77` 项通过；导航与 locale 数据键/服务端文案测试 `3` 个文件 `15` 项通过。
- 构建临时产物验证：`CodingDevPage` 模板/阶段/工具点选只调用 `fillEmptyComposerDraft` 与挂 chip，不触发 `dispatch`；发送后清空引用并 `select` 当前助手；`VideoWorkflowPage` 技能状态、未安装引导、发送时授予剪映 MCP 白名单、去视频组装工作台跳转、最近项目 `switchTask`、技能接口失败时状态未知均通过。
- 只读路由测试覆盖：GET 返回与扫描函数一致；POST 与未知路径交还路由表；重复读取不修改数据目录。
- `pnpm typecheck` 通过；26 个改动源文件 `oxlint --deny-warnings` 0 警告 0 错误。
- `node scripts/generate-locale.mjs --check` 仍因其他语种既有的英文源变更（如 de/es 的 `composer.dictation.stopHint`、`folder.settings`）返回 1；本次仅新增 en/zh 键（JSON 校验通过，zh 覆盖率 100%），未改动其他语种，新增键按机制回退英文。
- 正式版从干净标签 `v0.1.103` 工作树构建，并通过 `scripts/verify-release.mjs` 发布门禁。

## 说明
- P0 未引入任何外部运行时或第三方引擎：编程沿用本机现有引擎与技能，视频沿用本机已安装的 `mxai-creative`、`mxapi`、`xyq-marketing-skill`、`xyq-short-drama-skill` 与剪映/即梦连接器。
- 模板/阶段提示词为中文常量；界面文案中英双语，其他语种新键显示英文回退。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
