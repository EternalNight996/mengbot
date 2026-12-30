# ADR：视频组装工作台的对话与剪映接入

- 日期：2026-12-28
- 状态：已采纳（代码已实现，待真实剪映客户端手动冒烟）

## 背景
- 视频组装工作台底部的输入框原先只是页面自带的本地表单：按正则分流到三个本地工具或弹出「第二期」提示，与左侧栏选中的 Bot 无关。
- 「剪映 / 官方 MCP / 待连接」卡片原先只是静态提示，未实际连接。

## 决策
1. **对话框与左侧栏 Bot 对齐**：复用现有 `Composer`（与 `ChatView` 同一组件），以 `state.selectedId` 选中的 Bot 为唯一来源；视频工作台视图下，左侧栏点击 Bot 行只原地切换 `selectedId`（`selectBotInPlace`），不离开工作台；发送成功后进入该 Bot 的 `ChatView` 查看回复。
2. **剪映接入使用厂商官方连接器**：通过 MengBot 现有本地 MCP 注册表（`/api/mcp/servers` → `/test` → `PATCH enabled`）添加名为 `jianying` 的 STDIO 服务，命令为 `npx -y @capcut/jianying-mcp@0.8.120`。`src/lib/jianying-mcp.ts` 是唯一适配点，不重写协议。
3. **不保存令牌、不改草稿**：剪映 native bridge 的令牌与草稿文件由官方连接器自行处理；MengBot 只保存 MCP 服务配置（命令与参数）。写操作走现有 Bot 审批确认。

## 选型依据
- 官方接入指南：https://jianying.com/jianying-pc-mcp.md （节点/注册 `jianying` STDIO 服务、安装官方创作 Skill、以列出草稿验证）。
- 官方连接器 npm 包 `@capcut/jianying-mcp`（剪映/CapCut 发布，当前版本 0.8.120 已确认存在）。许可证与维护归发布方，MengBot 不重分发其代码。
- 社区 DSH 封装 `EastMG/dsh-jianying-mcp`（MIT）仅作参考：它面向 DSH Profile，内置 Windows WMI 补丁并锁定 0.8.85；MengBot 不依赖该包，避免把 DSH 专属安装形态带进来。若 Windows 上官方连接器出现 WMI 占用问题，再评估是否引入等价启动补丁并锁定版本。

## 影响与风险
- 连接器版本与剪映客户端版本成对演进：已锁定 0.8.120，不跟随 latest；升级前须在真实剪映专业版 11.9.1+ 上做只读冒烟（列草稿/状态）。
- 剪映未运行、版本不符或 Node/npx 不可用时，MCP 测试返回真实错误并保持连接器禁用，不会显示为已连接。
- 首次连接需从 npm 下载连接器，依赖外网；本机已安装并运行剪映是前提。
- 剪映连接器启用后不限于单个 Bot：`bot.mcpServers === null` 的 Bot 按现有产品语义继承所有已启用 MCP 服务；对使用显式 allow-list 的 Bot，连接成功后会把 `jianying` 追加进当前选中 Bot 的列表。
