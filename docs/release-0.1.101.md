# MengBot 0.1.101

正式发布（内置集成版）。在 0.1.100 基础上把 Memory Eternal（memory-eternal）真正做进安装包：随包附带运行文件、自启动本机记忆服务、自动注册 MCP 服务器，不再依赖本机 DSH 配置或手动添加 MCP。

## Memory Eternal 内置
- **随包运行文件**：`third_party/memory-eternal/` 收录已发布的 `@mengbot/mem@0.62.0` 官方构建（`bin/`、`lib/`、`web/`、`package.json`、MIT `LICENSE`，约 6.3 MB）；`electron-builder.yml` 通过 extraResources 打进 `resources/memory-eternal`，并附 `licenses/memory-eternal-LICENSE.txt`。
- **本机记忆服务自启动**：新增 `electron/memory-eternal.mjs`，Electron 主进程启动时：
  - 若 `127.0.0.1:7999` 已有健康的 memory-eternal（如 DSH/Chatbot 已启动的实例）→ 直接复用，不重复拉起；
  - 否则用 Electron 自带 Node 运行时（`MengBot.exe` + `ELECTRON_RUN_AS_NODE=1`）启动随包的 `resources/memory-eternal/lib/web.js --port 7999 --vault <共享记忆库>`；日志写到 `<vault>/logs/web-out.log` 与 `web-err.log`；
  - 端口被其它程序占用时跳过并记录，不杀进程；主进程退出时停止自己拉起的子进程。
  - 默认共享记忆库为 `~/.dsh/memory-vault`（与 DSH / Chatbot 的 memory-eternal 共用同一份知识卡）；可用环境变量 `MB_MEMORY_ETERNAL_VAULT` 覆盖库路径、`MB_MEMORY_ETERNAL_PORT` 覆盖端口（默认 7999，与工作台「记忆库」页面地址一致）。
- **MCP 服务器内置**：新增 `server/mcp/builtin-memory-eternal.ts`，服务启动时在 `mcpServersHost.boot()` 之前确保配置里有 `memory-eternal`：
  - 配置缺少该项 → 自动写入 `{ command: <当前 MengBot 可执行文件>, args: [<resources>/memory-eternal/bin/dsh-memory.mjs, "mcp"], env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: <共享记忆库> }, enabled: true }`；
  - 已有手动配置的 stdio 旧条目（DSH profile 里的 `dsh-memory.mjs` 或文档里的 `npx -p @mengbot/mem dsh-memory mcp`）→ 自动迁移为随包运行时，保留用户原来的 `MEMORY_VAULT_DIR` 与 `enabled: false` 开关；
  - 远程 URL 或其它自定义 server 不动；非桌面包（没有 `MB_RESOURCES_PATH`/随包运行时）不写入，保持原行为。
- **工作台入口**：0.1.100 的「工作空间 Hub → 内置工具 → 记忆库」卡片保持不变，现在在全新安装上也能直接打开（服务由 MengBot 自己拉起）。

## 主要改动文件
- 新增：`electron/memory-eternal.mjs`、`electron/memory-eternal.node-test.mjs`、`server/mcp/builtin-memory-eternal.ts`、`server/mcp/builtin-memory-eternal.test.ts`、`third_party/memory-eternal/**`。
- 修改：`electron/main.mjs`（启动/退出时管理内置记忆服务）、`server/index.ts`（启动时确保内置 memory-eternal MCP）、`electron-builder.yml`（打包运行时与许可证）。

## 验证
- `server/mcp/builtin-memory-eternal.test.ts` 5 项通过：内置条目生成、缺省自动写入、DSH 手动配置迁移（保留 vault 与禁用开关）、npx 旧写法迁移、远程/无关条目不动及无运行时跳过。
- `electron/memory-eternal.node-test.mjs` 3 项通过：随包运行时能真实启动 web/API 服务并健康、再次启动复用健康实例、随包 MCP stdio 入口 `tools/list` 返回 `memory_recall / memory_capture / memory_stats / memory_audit_list / memory_revise`。
- 额外探针：用已安装的 `MengBot.exe`（`ELECTRON_RUN_AS_NODE=1`）直接启动随包 `third_party/memory-eternal/lib/web.js` 成功并通过健康检查。
- `pnpm typecheck` 通过；改动文件 `oxlint --deny-warnings` 0 警告 0 错误；正式版从干净标签 `v0.1.101` 工作树构建并通过 `scripts/verify-release.mjs` 发布门禁。

## 说明
- 本机若已有 DSH 的 memory-eternal 服务占用 7999，MengBot 会复用该健康实例；配置中此前手动添加的 `memory-eternal` MCP 条目会在新版本首次启动时自动迁移到随包运行时，无需手动改配置。
- memory-eternal 数据仍保存在共享 vault（默认 `~/.dsh/memory-vault`），升级/卸载 MengBot 不会删除记忆库；首次运行会在 vault 下创建 `logs/`。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
