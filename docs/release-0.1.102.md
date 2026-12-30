# MengBot 0.1.102

正式发布（修复版）。在 0.1.101 内置 memory-eternal 的基础上，修好工作空间「记忆库」卡片在应用内打开被拒绝的问题（`127.0.0.1:7999 不允许其他应用显示它`），并把内置记忆服务的**安装、接入、移除**与**数据隔离**补完整。

## 修复：应用内「记忆库」无法显示
- 原因：memory-eternal 的页面响应头 `Content-Security-Policy` 里 `frame-ancestors 'self' dsh-app:` 只放行自身与 DSH 桌面端，不含 MengBot 渲染进程的 origin（打包版 `http://127.0.0.1:<端口>`、开发版 `http://localhost:5173`），所以 iframe 被浏览器拒绝；同时 0.1.101 复用的本机 7999 是 DSH 的实例，无法带补丁。
- 修复：对随包运行时 `third_party/memory-eternal/lib/api.js` 的 `SECURITY_HEADERS` 打一行本地补丁：`frame-ancestors 'self' dsh-app: http://127.0.0.1:* http://localhost:*`（只放行本机回环 HTTP origin，远程 origin 仍被拒绝）；页面、API 与静态资源共用这份头。补丁说明见 `third_party/memory-eternal/MENGBOT-PATCH.md`。

## 安装（随包运行，自管端口与独立记忆库）
- 随包运行文件保持不变：`resources/memory-eternal` 来自已发布的 `@mengbot/mem@0.62.0` 构建（MIT），附 `licenses/memory-eternal-LICENSE.txt`。
- **独立端口 18799**：内置 Web/API 服务不再使用也不会复用 DSH / Chatbot 的 7999，改为 `127.0.0.1:18799`（`MB_MEMORY_ETERNAL_PORT` 仍可覆盖）。已有的 18799 健康实例才会被复用；端口被其它程序占用时跳过并记录，不杀进程。
- **独立记忆库**：默认 vault 从 `~/.dsh/memory-vault` 改为 **`~/.mengbot/memory-vault`**（Electron 服务与 MCP 条目一致），日志写到 `<vault>/logs/web-out.log`、`web-err.log`。`MB_MEMORY_ETERNAL_VAULT` 仍可覆盖。
- Electron 用自带的 Node 运行时（`MengBot.exe` + `ELECTRON_RUN_AS_NODE=1`）启动随包 `lib/web.js`；主进程退出时停止自己拉起的子进程。

## 接入（首次自动，之后不接管）
- 工作空间 Hub → 内置工具 →「记忆库」卡片（id `memory-eternal`）指向 `http://127.0.0.1:18799/`，在 0.1.102 下可被应用内嵌（已通过 MengBot 的 `web-panel-framing` 校验规则验证）。
- MCP 条目只在**全新状态**下自动写入：配置里没有 `memory-eternal` 且安装标记不存在时，写入指向随包 `resources/memory-eternal/bin/dsh-memory.mjs mcp` 的内置条目（`ELECTRON_RUN_AS_NODE=1`、`MEMORY_VAULT_DIR=~/.mengbot/memory-vault`、`enabled: true`），随后在数据目录写入标记文件 `memory-eternal-state.json`。

## 移除（尊重用户删除，不再自动装回）
- 在 MCP 设置里删除 `memory-eternal` 条目后，安装标记仍在 → 之后每次启动都不会再自动写入或改回；退出 MengBot 时自启的记忆服务子进程随之停止。
- 已存在的**手动条目**（DSH profile 的 `dsh-memory.mjs`、`npx -p @mengbot/mem dsh-memory mcp`）、远程 URL 与其它自定义条目一律不改写，只记录安装标记；之后删除也不会被内置条目顶替。
- 想重新自动接入：删除数据目录下的 `memory-eternal-state.json` 后重启，或直接在 MCP 设置里手动添加条目。

## 避免污染数据
- MengBot 的记忆读写全部落在自己的 `~/.mengbot/memory-vault`，不读、不改、不删 DSH 的 `~/.dsh/memory-vault`；DSH 的 7999 服务与配置完全不受影响；升级/卸载 MengBot 不会删除 MengBot 的 vault。
- 升级自 0.1.101：0.1.101 写入的**内置形态**条目（参数指向 `memory-eternal/bin/dsh-memory.mjs mcp`）会在首次启动时规范化——命令/参数更新为当前随包运行时；若其 `MEMORY_VAULT_DIR` 是旧默认 `~/.dsh/memory-vault` 则改为 `~/.mengbot/memory-vault`；自定义 vault、其它 env 与 `enabled: false` 开关保留。旧 DSH 库里的数据原样留在 DSH 库，不复制、不删除。
- 高级用户若想显式共用 DSH 的记忆库：把 `MB_MEMORY_ETERNAL_VAULT` 设为 `~/.dsh/memory-vault`（用于内置服务），并把 MCP 条目 `env.MEMORY_VAULT_DIR` 指向同一路径（自定义 vault 会被保留）。

## 主要改动文件
- `third_party/memory-eternal/lib/api.js`（CSP `frame-ancestors` 本地补丁）、`third_party/memory-eternal/MENGBOT-PATCH.md`（补丁说明）。
- `electron/memory-eternal.mjs`（默认端口 18799、默认 vault `~/.mengbot/memory-vault`）、`electron/memory-eternal.node-test.mjs`。
- `server/mcp/builtin-memory-eternal.ts`（首次安装 + 标记 + 仅规范化内置形态条目 + 保留自定义/手动/远程条目 + 新默认 vault）、`server/mcp/builtin-memory-eternal.test.ts`。
- `server/index.ts`（启动时把 `DATA_DIR` 传给安装标记逻辑）。
- `src/lib/web-panels.ts`、`src/lib/web-panels.test.ts`（「记忆库」地址改为 `http://127.0.0.1:18799/`）。

## 验证
- `server/mcp/builtin-memory-eternal.test.ts` 7 项通过：内置条目与默认 vault、首次写入与标记、删除后不重装、手动/远程/无关条目不动、0.1.101 内置条目规范化（旧默认 vault 改新默认、保留 env 与禁用开关）、自定义 vault 保留、无随包运行时跳过、随包 CSP 放行本机回环 origin 且拒绝远程 origin。
- `src/lib/web-panels.test.ts` 通过（含「记忆库」URL 为 18799 且属于本地页面）。
- `electron/memory-eternal.node-test.mjs` 3 项通过：随包运行时在空闲端口启动并健康、首页响应头包含新的 `frame-ancestors`、健康实例复用、随包 MCP `tools/list` 返回 5 个记忆工具。
- `pnpm typecheck` 通过；改动文件 `oxlint --deny-warnings` 0 警告 0 错误；正式版从干净标签 `v0.1.102` 工作树构建并通过 `scripts/verify-release.mjs` 发布门禁。

## 说明
- 从 0.1.101 升级后首次启动会在 18799 启动 MengBot 自己的记忆服务（旧 DSH 7999 服务保持不变，也不会被复用）；配置里的内置条目自动切到 `~/.mengbot/memory-vault`。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
