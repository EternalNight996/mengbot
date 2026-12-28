# MengBot 0.1.95-beta.7 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次修复：自定义 MCP 的相对命令不再导致整轮对话失败

### 问题
- 当用户自定义的 MCP 服务器使用 PATH 命令（例如 `npx -y @automatalabs/mcp-server-playwright`）时，DeepSeek Harness 等严格 ACP 引擎在 `session/new` 阶段校验 `mcpServers[i].command` 必须是绝对路径，直接报错：`Invalid params: mcpServers[4].command must be an absolute path (session/new)`，整轮消息无法开始。

### 修复
- `server/drivers/turn-mcp.ts`：在下发 ACP `session/new` 的 MCP 列表前统一做安全兜底——任何非绝对路径的 stdio MCP `command` 都自动用 MengBot 自带的 `mcp-gate` 代理包装（代理命令是 `process.execPath` 绝对路径，内部由 `resolveCliSpawn` 安全解析 PATH 与 Windows `.cmd` shim）；原本已是绝对路径的服务器保持原样。
- 覆盖内置服务器与用户自定义服务器，覆盖全部 ACP 引擎与带工具预算/工具选择门控的路径；用户无需删除或改写 `automata-playwright` 等 MCP 配置即可继续使用。
- 若极端情况下仍无法得到绝对命令路径，会给出明确错误而不是把相对命令发给引擎。

### 实现位置
- `server/drivers/turn-mcp.ts`、`server/drivers/turn-mcp.test.ts`、`server/mcp-app-mounts.test.ts`。

## 验证
- `turn-mcp.test.ts`（10 项）、`mcp-app-mounts.test.ts`、`agents-bridge-gates.test.ts` 共 31 项通过；新增断言确保任意引擎下发给 `session/new` 的 stdio `command` 都是绝对路径。
- `pnpm typecheck` 通过；改动文件 oxlint 0 警告 0 错误。

## 下载说明
- `MengBot-0.1.95-beta.7-setup.exe`：Windows x64 安装包（未代码签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.7-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.7-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
