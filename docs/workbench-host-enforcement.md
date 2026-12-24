# 工作台：宿主权威绑定、工具策略与引擎证据

本说明对应 workbench-host 分支第二阶段：官方工作台从“把引导写进草稿”升级为“宿主创建并执行真实绑定会话”。

## 1. 绑定与持久化

- `WorkbenchTaskBinding v1`（`shared/workbench/binding.ts`）字段固定为 `schemaVersion=1, workbenchId, workbenchVersion, taskId, taskTitle, role?{id,name,title,instructions}, tools[], boundAt`，未知字段、错误版本、非数据形状一律拒绝。
- 绑定只由宿主写入。`Store.createBoundWorkbenchTask` 把 `workbench` 与真实任务放在同一次 bots.json 原子提交里。只有**未归档**且持久化绑定与本次官方 plan 语义完全一致（`schemaVersion/workbenchId/workbenchVersion/taskId/taskTitle/role{id,name,title,instructions}/tools`，不含 `boundAt`）的旧任务才会被复用（幂等重开）；版本、角色指引、工具或任务标题任一变化、绑定损坏/带未知字段、任务已归档时都**新建**绑定任务，旧任务不被静默改绑，继续按自身旧绑定在每轮 fail-closed。
- 绑定不在 `TASK_PATCH_FIELDS` 里，`patchTask`/`patchBot` 以及客户端消息都无法修改或清除它。`WireTask.workbench` 随任务快照下发给客户端，工作台横幅只读这个字段。
- 绑定内容是启动时的官方清单快照（角色、任务标题、工具选择器）。每轮执行前重新对已安装官方清单核对 `workbenchId/version/taskId/role/tools`；清单升级、角色指引被改、任务被删、字段被篡改都会拒绝该轮（409 `code=workbench`），不会沿用旧快照。
- 宿主使用的英文官方文案（角色指引、任务标题、提示词）由 `server/workbench/official-copy.ts` 以纯数据持有，不读取 `src/locales/en.json`：打包后的服务端只保留 `server.*` 语言键，读语言包会让宿主文案在打包版丢失，同时会触发 locale 守卫测试。`workbench-policy.test.ts` 校验该副本与 `en.json` 的英文原文逐键一致；浏览器端仍按当前语言显示，宿主策略文本不依赖客户端翻译。

## 2. API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/workbenches/prefs` | 返回已安装工作台的宿主开关 `{enabled:{id:boolean}}`，缺省为启用。 |
| PUT | `/api/workbenches/prefs` | 严格 `{workbenchId:string, enabled:boolean}`，原子写入 `DATA_DIR/workbench-prefs.json`，返回新的完整映射。 |
| GET | `/api/workbenches/tasks?workbenchId=&botId=` | 启动预检（只读）：用与启动完全相同的判定（含语义复用判断、同一引擎投影与同一 `resolveWorkbenchTurnPolicy`），逐任务返回 `{ok:true}` 或 `{ok:false, code, error, engine?, missing?}`。 |
| POST | `/api/workbenches/tasks` | 严格 `{workbenchId, taskId, botId?}`；客户端不能传 `role/tools/system/scope/version`。成功返回 `{botId, threadId, task}`，任务已带宿主绑定。 |

启动判定顺序：工作台已安装 → 宿主开关启用 → 官方任务存在 → 助手可承载（存在、未迁移、非云客户端、有线程）→ 引擎在下方白名单内 → 官方工具表可编译 → 助手持久化的 `toolScope` 合法且与任务策略可合取 → 任务声明的 `mcp:agents:*` 工具当前确实可用（供应商/语音已配置，且未被助手自己的选择排除）。

失败码：`bad_request`、`workbench_unknown`、`task_unknown`、`workbench_disabled`、`bot_unavailable`、`engine_unsupported`（带 `engine`）、`tool_policy_invalid`、`tools_unavailable`（带 `missing`）、`binding_invalid`。不支持的引擎（含 `dshGui`、`copilotAgent`、未知/未加载实例）在宿主侧直接拒绝，不会以 prompt-only 方式退化。

## 3. 每轮执行

`server/runtime/chat.ts` 的 `beginTurn`：

1. 任务带 `task.workbench` 时调用 `resolveWorkbenchTurnPolicy`（`shared/workbench/enforcement.ts`）重算：校验绑定 → 引擎白名单 → 已安装官方清单 → 任务标题/角色/工具一致 → `compileWorkbenchToolScope` → `conjoinToolScopes(bot.toolScope, required)`（含 native 收窄在仅 MCP 引擎上不可执行时的拒绝）。任何一步失败抛 409 `code=workbench`，本轮不启动。
2. 成功的 `prompt` 来自宿主绑定的官方角色**和已安装官方 `task.prompt`（任务真正的操作要求）**，放在 `buildSystemPrompt` 的稳定区（`{ id: "workbench", label: "Workbench" }`），不读草稿、不读客户端文本。提示词包含官方任务标题、角色快照、逐字官方任务指令，以及优先规则：具体任务启用某工具时，任务指令优先于角色里“仅文字/仅规划”之类的通用措辞，只在任务要求的确认之后按任务描述使用该工具；未启用任何媒体工具的任务则明确不得声称生成。工具不可用/被拒时仍须如实说明，不虚构结果。普通任务没有这个 part，提示词与派发输入保持原样。
3. 生效的 `toolScope` 只放进本次 `SendTurnInput`，不回写 `bot.toolScope`。
4. 运行中的 steer 走 `steerThread → loopingEngine(threadId)?.steer`，进入已经挂载好本次门控的运行中回合/会话，不会以原始 bot 选择另起一轮。

**受限回合**：`confined` 类回合（guest-driven、read-and-draft/主动任务 fence、bot API 线程）的系统提示词只保留各自 allow-list。若一个带 workbench 绑定的任务落到这类回合，`beginTurn` 在过滤之前显式拒绝（409 `code=workbench`，`workbenchConfinementRefusal`），不会静默丢掉宿主任务指令后继续跑；普通任务的受限策略不变，也未把 `workbench` 加入任何 fence allow-list。

### 预检与回合的引擎投影一致

`server/turn-engine-projection.ts::projectTurnEngine` 是 `beginTurn` 与工作台启动 API/预检共用的唯一引擎投影：先取任务自己的 `modelSelection`（如有，且仅当该任务会被重开），再应用强制聊天接管 `forcedChatSelection`，最后是客户端员工固定到其桌面客户端引擎的规则（保留客户端仍提供的模型）。`beginTurn` 直接调用它；`server/index.ts` 的 `engineOf(bot, reusableTask)` 也调用它并取 `registry.get(projected.modelSelection.instanceId)?.driverKind`，未加载/未知实例得到 `undefined` → `engine_unsupported`。预检与 POST 还直接调用与回合相同的 `resolveWorkbenchTurnPolicy`，因此 native 收窄被拒、非法/过期的 bot 工具选择、清单不一致都会在预检阶段如实拒绝（`tool_policy_invalid`）；预检 ok 的引擎/工具策略部分不会在首轮被同一 resolver 再拒。

仍未纳入启动预检的回合级拒绝（与引擎/工作台策略无关的既有安全与运行时检查）：线程/助手忙碌、线程或预算上限、审批授权确认中、`managed policy` 模型拒绝、模型类型不可聊天、供应商实例正在更新、运行时工具配置在预检之后发生变化等。这些由 `beginTurn` 在真正派发时按原逻辑拒绝（非 workbench 成功路径），不构成静默降级。

### 工具合取（`shared/workbench/policy.ts`）

- 官方任务只可声明宿主 `WORKBENCH_HOST_TOOLS` 中的三个动作：`mcp:agents:send_voice_note`、`mcp:agents:generate_image`、`mcp:agents:generate_video`；其他选择器（含 `mcp:agents:*`、其他 server、`native:bash`、非字符串）fail-closed。
- 编译结果：`{ allow: ["native:*", ...任务声明的 agents 动作] }`。`agents` MCP 只列出声明的动作，其他动作与其他 MCP server 都不在允许集内；对 `agents` 的调用按具体动作名判定。
- 与 `bot.toolScope` 合取：`undefined` 不额外限制；allow 取交集、deny 取并集且 deny 优先；任一侧存在但非法则拒绝本轮，不回退到“继承全部”。助手自己的 allow/deny 更窄时结果更窄。
- `native:*` 是保留的“引擎原生工具按助手原策略”占位：若助手选择收窄了 `native:*` 或加了 `native:*` 的 deny，只有 `native-and-mcp` 能力的引擎可执行该收窄；`claudeAgent`/`codex` 等仅 MCP 能力的引擎会拒绝该轮。

## 4. 引擎白名单与证据边界

白名单在 `shared/workbench/enforcement.ts` 的 `WORKBENCH_ENGINE_EVIDENCE`。**`TOOL_SCOPE_SUPPORT` 矩阵不是证据**，只作辅助校验；白名单是严格子集。

| 运行时族 | 引擎 `driverKind` | 同一回合 `turn.toolScope` 的真实去向 | 自动化证据 |
|---|---|---|---|
| OpenAI Chat 运行时 | `grok` `openai-compat` `mistral` `minimax` `cerebras` `groq` `greenference` `meta` | `server/drivers/*` 的 `createOpenAIChatRuntime` → `openai-chat.ts:686-690` 解析并传 `mountChatTools(..., scope)`；列工具按 `allowsTool` 过滤，`validate()` 对注册名/目录/别名再判一次，未广告的工具与越权调用直接被拒。 | `server/workbench/workbench-enforcement.test.ts`（真实 `mountChatTools` 广告与 `validate` 负向）；`server/drivers/openai-chat.test.ts` scoped-api；`server/agents-bridge-gates.test.ts` |
| Claude | `claudeAgent` | `claude.ts:974` `assertToolScopeSupported`；`:1128-1131` 所有 MCP server 经 `canUseMcpServer` 过滤并 `gateServer({toolScope})`；`:1037` 无法确认 `--strict-mcp-config` 时拒绝。 | `server/drivers/claude.test.ts` `scope-mcp`/`scope-inherited-mcp`；本分支 gate 实测 |
| Codex | `codex` | `codex.ts:487`；`:589-602` `scopedServer` 过滤并 `gateServer({toolScope})`；`:638-645` 有 scope 时禁用 config.toml 中的 MCP。 | `server/drivers/codex.test.ts` `scope-*`；本分支 gate 实测 |
| Pi | `piAgent` | `pi.ts:440-474` 解析 scope 写入回合 MCP 配置；`pi-mcp-servers.ts:38-46` 过滤并 `gateServer`；`pi-mcp-extension.ts:585-645` 在 `tool_call`/before-provider-request 再阻断。 | `server/drivers/pi.test.ts`、`pi-mcp-servers`/`pi-mcp-extension.test.ts`；本分支 `buildMcpServers` 断言 |
| Grok ACP | `grokAgent` | `acp/core.ts:1135-1137,1193` → `acpMcpServers` → `turnStdioMcpServers`；`acp/grok.ts:427-455` 额外核对 Grok 自己的 MCP 目录，发现范围外连接即拒绝发送 prompt。 | `server/drivers/acp/tool-scope.test.ts`（gates eligible ACP servers）；`server/drivers/turn-mcp.test.ts` |
| 通用 ACP 族 | `geminiAgent` `kimiAgent` `droidAgent` `cursorAgent` `opencodeGo` `qwenAgent` `hermesAgent` `clineAgent` `deepseekAgent` `customAcp` `antigravityAgent` `dshDesktop` | 均由 `createAcpDriver` 生成并在同一 `sendTurn` 中把 `turn.toolScope` 交给 `acpMcpServers` → `turnStdioMcpServers`（`turn-mcp.ts:55-60`）：过滤 server 且对每个保留的 server 包 `mcp-gate`。`clineAgent` 额外把已门控的 stdio 列表写入隔离的 Cline 设置文件；`opencodeGo` 的 `ownMcpOverHttp` 对已包 gate 的 server 返回 null，不会绕过门控。 | `server/drivers/acp/tool-scope.test.ts`、`server/drivers/turn-mcp.test.ts`、`server/workbench/workbench-enforcement.test.ts`（`turnStdioMcpServers` 产出 `mcp-gate`） |
| Muse Code | `museCode` | `muse-code.ts:547` `turnStdioMcpServers(turn)`，结果以 stdio `mcpServers` 交给 session/start 或 session/resume；旧版不支持 MCP 授权时只是不挂载任何服务（fail-closed，不会无门控放行）。 | `server/workbench/workbench-enforcement.test.ts`（共享 `turnStdioMcpServers` 门控）；`muse-code` 驱动自身测试 |

明确不支持：

- `dshGui`：只向另一个桌面助手转发文本，不能执行本轮 MCP 策略 → 启动预检/启动/回合均拒绝。
- `copilotAgent`：MCP 配置由启动器持有（`mcpServersFromLaunch`），不走本回合 scope → 拒绝。
- 任何未列入白名单、未加载（shadow）、缺失、动态未知的引擎 → 拒绝。

边界与残余风险：

- `native:*` 表示工作台不额外收窄引擎原生工具；原生工具仍由各引擎自己的审批/权限策略管理。**这不是完整沙箱**：例如原生 shell/文件工具不在工作台策略范围内。
- 工作台只保证 `agents` MCP 的 `generate_image`/`generate_video`/`send_voice_note` 三选一（或零工具），不提供拼接、合成、成片、项目引擎或第三方市场。
- 门控依赖引擎确实遵守传入的 MCP 配置与本仓库的 `mcp-gate`；Grok ACP 有额外的目录确认，其他 ACP 引擎沿用仓库既有 toolScope 的可信边界（CLI 自身的环境/配置继承由对应驱动既有逻辑处理）。
- 助手若在回合外包办/自动补全/群聊等非 `beginTurn` 通路调用模型，不属于本轮工作台绑定范围；绑定会话的直聊每轮都走上述校验。

## 5. 启用开关（prefs）

- 文件：`<DATA_DIR>/workbench-prefs.json`，`writeFileAtomic` 原子写；缺失或损坏按默认“启用”处理，非布尔值与原型键被忽略。
- 缺省启用；`PUT enabled:false` 后，宿主 `POST /api/workbenches/tasks` 与预检返回 `workbench_disabled`，UI 卡片禁用并显示原因。**已绑定的会话不因停用而失效**，仍按每轮重算的策略运行，直到被删除；这是有意的产品语义，路由文案与界面一致。
- 客户端不再用 localStorage 保存或决定执行开关；唯一开关来源是上面的宿主 API。旧 `localStorage` 键被忽略（不再读写），无需迁移；旧的草稿引导（`<!-- mengbot-workbench -->`）不再由界面生成或解释，残留草稿只是普通文本。`shared/workbench/state-store.ts` 与 envelope 纯函数保留给契约测试，不被 UI 调用。

## 6. 旧任务兼容

- 没有 `workbench` 字段的普通任务与旧会话行为不变：`toolScopeForTurn(bot.id)` 原样传入，系统提示词不多任何 part，任务卡片/横幅不出现。
- 带绑定的任务即使升级自旧版本也只能由宿主绑定；旧代码写出的非法绑定在新版本首次回合被拒（409 `workbench`），不会静默降级。
- 旧的第一阶段草稿引导没有服务端绑定，因此不会获得宿主执行；它只是用户可见文本。

## 7. 回滚

- 代码回滚：`git revert <本阶段提交>`。新增的 `server/workbench/`、`server/routes/workbenches.ts`、`shared/workbench/{binding,enforcement,policy}.ts`、`src/lib/workbench-api.ts` 随提交移除；修改过的 `server/store.ts`（新增方法）、`server/runtime/chat.ts`、`server/index.ts`、`shared/wire.ts`、客户端页面与 store 一并还原。
- 数据回滚：删除 `DATA_DIR/workbench-prefs.json` 即恢复默认启用。`bots.json` 中已写入的 `task.workbench` 字段在旧代码里是未知任务字段，不会被执行；如需彻底清理可删除对应绑定任务或手工移除该字段。
- 旧 localStorage 键不参与执行，无需回滚；需要时可手工清除 `mengbot` 相关本地存储。

## 8. 前端行为

- 画廊与主页的开关读宿主 prefs：加载中显示“读取中”，失败显示错误与重试，保存中禁用控件且不做乐观翻转，宿主拒绝时保留旧值并显示原因。
- 任务卡先经 `GET /api/workbenches/tasks` 预检；不满足条件（工作台停用、引擎不支持、工具未配置、被助手自身选择排除、无助手）时卡片禁用并逐卡显示原因。点击后异步防重复，失败可见且不跳转；成功后用宿主返回的 `botId/threadId` 走既有的 `switchTask` 打开真实线程。
- 会话横幅 `WorkbenchSessionBar` 读服务端任务快照的 `task.workbench`，显示角色、任务、允许的助手工具与“宿主强制执行”说明，**没有关闭按钮**；普通新对话/切换线程的出口保持不变。
- en/zh 已更新；其他语言缺新 key 时由 `t()` 回退英文（`activePack[key] ?? en[key]`）。
