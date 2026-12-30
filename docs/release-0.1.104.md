# MengBot 0.1.104

正式发布（内置记忆库状态修复）。在 0.1.103 基础上修复内置记忆库设置页「Agent MCP 挂载状态」把 MengBot 误报为未挂载的问题：面板现在会识别 MengBot 应用内的 `memory-eternal` MCP 配置并如实显示已挂载，不再要求用户在面板里重复挂载。

## 修复：内置记忆库的「MengBot（应用内 MCP）」挂载状态
- 现象：记忆库设置 → 实验性 → Agent MCP 挂载状态显示「MengBot（机器人项目）未安装/未挂载」，但 MengBot 的全部机器人其实已经通过应用内 MCP 配置（`~/.mengbot/config.json` → `mcpServers.memory-eternal`）拿到了记忆工具。
- 原因：memory-eternal 0.62.0 的 `mengbot` 宿主适配器只认项目级 `.mcp.json`，且只在设置了 `MEMORY_HOST_MENGBOT_PROJECT` 时才认为已安装；它不会读取 MengBot 应用自己的 MCP 配置。
- 修复（随包运行时本地补丁 `third_party/memory-eternal`，已记录到 `MENGBOT-PATCH.md` 第 2 节）：
  - `HOSTS.mengbot` 现在读取 `~/.mengbot/config.json`（可用 `MEMORY_HOST_MENGBOT_CONFIG` 覆盖）的 `mcpServers.memory-eternal`：条目存在且 `enabled !== false` → 已安装 + 已挂载，路径显示 `~/.mengbot/config.json`，名称为「MengBot（应用内 MCP）」；条目缺失或 `enabled: false` → 已安装但未挂载（如实反映）。
  - 此模式下面板对挂载/移除是**只读**的：已挂载时点击挂载为无操作成功（「全部挂载」不会因该行失败）；点击移除或在未挂载时点击挂载会提示「MengBot 应用内 MCP 由 MengBot 管理：请在 MengBot 的『应用 → MCP servers』里开启或移除」，不会改写 `~/.mengbot/config.json`，避免与运行中的 MengBot 同时写同一份配置。
  - `getMount()` 在 DSH 宿主未挂载时改用第一个已挂载 JSON 宿主的条目（即应用内 MCP 条目）做 `entry`、漂移检查与自检；未写挂载状态文件时从条目的 `MEMORY_VAULT_DIR` 推断本地目标库，面板概览与自检不再与「已挂载」状态矛盾。
  - 项目级模式保留：设置 `MEMORY_HOST_MENGBOT_PROJECT=<项目根>` 时该行仍切换为 `<项目根>/.mcp.json`，原有的读/写/移除行为不变。
- 边界不变：内置记忆服务仍以 `DSH_HOME=~/.mengbot` 隔离运行，面板里的 DSH 行指向 `~/.mengbot/mcp-servers.json`（不写 DSH 的 `~/.dsh/mcp-servers.json`）；DSH 宿主仍由 DSH 自己的记忆插件面板管理。

## 使用说明
- 本机 0.1.104 升级后打开 记忆库 → 设置 → 实验性 → Agent MCP 挂载：应看到「MengBot（应用内 MCP）」为已挂载（路径 `C:\Users\eternal\.mengbot\config.json`），MengBot 机器人无需额外关联即可使用记忆工具。
- 如需移除/重新启用 MengBot 的内置记忆 MCP：到 MengBot「应用 → MCP servers」里操作 `memory-eternal` 开关/添加；移除后安装标记 `~/.mengbot/memory-eternal-state.json` 仍会阻止自动装回。
- 如需把记忆同时挂到某个项目的 `.mcp.json`（供 Claude Code / Codex 在该项目内使用）：设置 `MEMORY_HOST_MENGBOT_PROJECT=<项目根>` 并重启 MengBot 后，在同一个面板点击「MengBot（应用内 MCP）」行的挂载（此时切换为项目模式）。
- 本次不修改你本机的 `~/.mengbot/config.json`、`~/.dsh` 或任何记忆库数据；修复只在随包运行时生效。

## 主要改动文件
- `third_party/memory-eternal/lib/mcp-hosts.js`（`mengbot` 宿主适配器：应用内 MCP 状态只读反映 + 项目模式保留）。
- `third_party/memory-eternal/lib/mcp-mount.js`（`getMount` 的入口回退与目标库推断）。
- `third_party/memory-eternal/MENGBOT-PATCH.md`（新增补丁第 2 节说明）。
- `electron/memory-eternal-mount.node-test.mjs`（新增 2 项测试）。

## 验证
- 新增 `electron/memory-eternal-mount.node-test.mjs` 2 项通过：
  - `mengbot` 适配器：应用内已启用 → installed+mounted，路径 `~/.mengbot/config.json`；已挂载时写入为无操作成功、移除被拒绝并提示去 MengBot MCP 设置；`enabled:false` → installed 但未挂载；`MEMORY_HOST_MENGBOT_PROJECT` 项目模式仍可读写 `.mcp.json`。
  - 真实启动随包 `lib/web.js` 服务并请求 `/memory-eternal/api/mcp/status`：`mounted: true`、`mountedIn` 含 `mengbot`、`entry` 指向应用内条目、目标库由 `MEMORY_VAULT_DIR` 推断；POST 卸载被拒绝且 `config.json` 内容不变、不生成 `.bak-mem`；配置改为 `enabled:false` 后面板如实显示未挂载。
- 既有 `electron/memory-eternal.node-test.mjs` 3 项仍通过（随包服务启动/复用、CSP、MCP 5 工具）。
- `node --check` 通过（`mcp-hosts.js`、`mcp-mount.js`）；改动文件 `oxlint --deny-warnings` 0 警告 0 错误。
- 正式版从干净标签 `v0.1.104` 工作树构建并通过 `scripts/verify-release.mjs` 发布门禁；打包后 `resources/memory-eternal/lib/mcp-hosts.js` 含补丁标记。

## 说明
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
- 本补丁不影响 memory-eternal 的其他宿主适配器、记忆读写、云端能力或已有数据。
