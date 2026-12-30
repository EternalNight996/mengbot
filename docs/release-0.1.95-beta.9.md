# MengBot 0.1.95-beta.9 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次更新：移除两个工作台入口

- 从左侧栏/工作台 Hub 的「内置工具」中移除 **豆包工作（网页版）** 与 **画布工作流** 两个入口卡片。
- 仅移除工作台入口，不卸载已安装的 MXAI Skill / MCP 或其他外部应用；`CanvasWorkflowPage` 页面组件与 `showCanvasWorkflow` 路由代码保留但不再有入口，便于回滚。
- 旧偏好/成员记录里残留的 `tool:doubao-work`、`tool:canvas-workflow` 会被自动忽略，不会生成卡片或工作区选项，也不影响其它侧栏项；`showCanvasWorkflow` 也不再加入工作区成员。
- 清理对应文案 key：`workspace.tool.doubaoWork*`、`workspace.tool.canvas-workflow.description`、`sidebar.nav.canvasWorkflow`（中 / 英 / 繁中）。
- 内置工具保留：视频组装工作台、自动化、开箱商城、指挥中心、云端管理台、市场、文件、应用。

### 实现位置
- `src/lib/workspace-entries.ts`、`src/lib/workspace-entries.test.ts`、`src/components/WorkspaceHub.test.ts`、`src/components/AiVoiceEntry.test.ts`、`src/state/workspace-navigation.test.ts`、`src/locales/*.json`。

## 验证
- `workspace-entries.test.ts`、`WorkspaceHub.test.ts`、`AiVoiceEntry.test.ts`、`workspace-navigation.test.ts`、`store.test.ts` 共 5 个文件 300 项通过。
- 改动文件 oxlint 0 警告 0 错误；`pnpm typecheck` 通过。

## 下载说明
- `MengBot-0.1.95-beta.9-setup.exe`：Windows x64 安装包（未代码签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.9-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.9-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
