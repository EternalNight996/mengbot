# MengBot 0.1.100

正式发布（体验改进版）。在 0.1.99 基础上把已接入的长期记忆服务 `memory-eternal` 加入工作空间 Hub 的「内置工具」，其余功能与 0.1.99 保持一致。

## 工作台新增「记忆库（Memory Eternal）」内置工具
- **入口位置**：工作空间 Hub →「内置工具」第二张卡片（「视频组装工作台」之后）。紫罗兰色圆角图标 + BrainCircuit 脑图标，名称「记忆库」，沿用「内置工具」徽章，描述「长期记忆 · Memory Eternal：查看、检索与审核助手沉淀的知识卡。」
- **交互**：沿用现有内置工具卡的完整交互——未加入时显示「加入工作空间 / 进入」，加入后显示「进入 / 移出」与「已加入 · 显示在顶部下拉里」。加入后以 `tool:memory-eternal` 出现在左上角工作空间下拉与左栏当前工作空间行，成员持久化沿用现有 workspace-preferences，不预置、不暗中改用户成员列表。
- **进入后**：复用现有 `WebPanelPage` 内嵌打开本机 `http://127.0.0.1:7999/`（记忆核心 · Memory Eternal：统计、搜索、知识图谱、审核）；首次打开按现有本地网页规则提示授权并记住该 origin；服务不可达或拒绝嵌入时沿用现有回退（说明 +「在浏览器打开」）；不传任何 token/密钥，不改后端接口与 MCP 配置。
- **内置面板防遮蔽**：`memory-eternal` 作为内置网页面板（与 `mall` 同列）由 `webPanelEntries` 优先返回，用户存储的固定网页不能顶替它、不占自定义固定网页的 6 个上限；`showWebPanel` 动作与 `workspaceActiveIdForWebPanel("memory-eternal")` 都映射为 `tool:memory-eternal`，不会重复出现在固定网页面板。
- **实现位置**：`src/lib/web-panels.ts`（新增 `MEMORY_ETERNAL_WEB_PANEL_ID` / `MEMORY_ETERNAL_WEB_PANEL` / `isBuiltinWebPanelId`，`webPanelEntries` 返回商城 + 记忆库 + 用户固定网页）、`src/lib/workspace-entries.ts`（`BuiltinToolId`、`WorkspaceIconName` 增加项，`BUILTIN_TOOLS` 新增 `memory-eternal` 项，内置面板的 activeId/成员映射）、`src/components/WorkspaceIcon.tsx`（新增 `brain` → lucide `BrainCircuit`）、`src/locales/zh.json` / `en.json`（新增 `workspace.tool.memoryEternal` 与 `.description`）；同步更新 `web-panels.test.ts`、`workspace-entries.test.ts`、`WorkspaceHub.test.ts`、`AiVoiceEntry.test.ts`。
- **验证**：核心 5 个测试文件 71 项通过（web-panels、workspace-entries、WorkspaceHub、AiVoiceEntry、WebPanelPage）；相关回归 7 个测试文件 76 项通过（桌面工作区切换、SidebarFooterNav、SidebarPhoneBar、Workbench 流程、builtin-apps 等）；`pnpm typecheck` 通过；改动源文件 `oxlint --deny-warnings` 0 警告 0 错误。

## 说明
- memory-eternal 的 MCP 服务器已在本机接入（`~/.mengbot/config.json` 的 `mcpServers.memory-eternal`，五个机器人均继承启用），本版只新增工作台入口，不改动 MCP 配置本身。
- 本地记忆面板与 MCP 工具共用 `C:\Users\eternal\.dsh\memory-vault` 知识库；若本机未安装/未启动 memory-eternal Web 服务（默认 127.0.0.1:7999），卡片仍在，进入后按不可达回退。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
