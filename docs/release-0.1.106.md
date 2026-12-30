# MengBot 0.1.106

修复「memory-eternal 无法自动沉淀」：内置记忆库此前只随包提供了记忆服务（18799 端口）与 MCP 工具（`memory_recall` / `memory_capture` / `memory_stats` 等），从来没有把「对话结束」接到沉淀管线，所以即使配置和 vault 都正常，也不会有任何卡片自动写入。0.1.106 在 MengBot 侧补上了这条链路。

## 根因
- memory-eternal 在 DeepSeek Harness 里的自动沉淀由 `@mengbot/mem` 插件的会话结束 hook 触发。MengBot 内置的是同一个 runtime 的独立 Web 服务（`lib/web.js --port 18799 --vault ~/.mengbot/memory-vault`）和 MCP stdio 入口（`dsh-memory.mjs mcp`），二者都不会在对话结束后自动调用 `runStandaloneCapture`；MengBot 的 `server/memory/*`（memory upkeep）是另一套自己的笔记记忆，不写 memory-eternal 的 vault。
- 结果：0.1.105 及以前，只有显式调用 MCP `memory_capture` / CLI 才会写卡，自动沉淀从未发生。

## 改动
- **新增 `server/memory/memory-eternal-capture.ts`**：回合自动沉淀 worker。串行队列执行，可测试注入捕获函数与时钟，懒加载随包的 `resources/memory-eternal/lib/capture-run.js`（`runStandaloneCapture`）和 `lib/capture-log.js`（`appendCaptureLog`）。
- **接入 `server/index.ts`**：在 `turn.completed` 事件（`ok` 且带 `turnId`）后，只对 1:1 主人对话触发，且满足：
  - 不是群聊/房间；
  - 不是内部线程（`isInternalTurn`）、不是无人值守回合（`isUnattended`）、不是定时 routine 触发的回合；
  - 云端个人版只处理主人独占线程；
  - 有 bot 且该回合是主人本人发的（`captureTurnFor(...).owner`），个人/助手文本非空；
  - `config.json` 的 `mcpServers["memory-eternal"]` 仍存在且未被禁用（用户删除或关闭了内置记忆 MCP 就不再沉淀）。
- **写入内容**：该回合的最后一个交换，格式 `用户：<内容>` + `助手（<bot 名>）：<回复>`，交给 memory-eternal 自己的 `runStandaloneCapture` 清洗、生成标题、去重与写卡；来源标记 `source: "mengbot"`。
- **遵守 `~/.mengbot/memory-eternal-config.json`**：`enabled:false` 或 `autoCapture:false` 跳过；文本长度小于 `captureMinChars`（默认 120）跳过；同一线程 `captureCooldownMs`（默认 60 秒）内只沉淀一次；滚动 24 小时内最多成功写入 `maxCardsPerDay`（默认 1000）张卡（只统计 `created` / `appended`，跳过与失败不占配额）；`distillEnabled:false` 强制走原文卡。
- **成本**：默认不调用任何 LLM，直接把对话写成原文卡（tags 含 `raw`，零 token 成本）。只有在环境中配置了 `MEMORY_LLM_*`（OpenAI 兼容蒸馏模型）时，runtime 才会蒸馏成知识卡；蒸馏失败时 runtime 自动降级为原文卡并强制进待审核。
- **审核**：沿用 memory-eternal 的 `auditMode`，默认 `all`，自动沉淀的卡进入待审核（审核中心 / `memory_audit_list` / CLI `dsh-memory audit approve` 批准后才进主库并被召回）。想免审可直接写入主库，把配置设为 `"auditMode": "none"`，或加 `"auditExemptAgents": ["mengbot"]`（本次来源标记就是 `mengbot`，须经人工确认放行）。
- **诊断日志**：每次成功/跳过/失败写入 `~/.mengbot/memory-eternal-capture.jsonl`（与 vault 同级，和内置服务共用 `DSH_HOME=~/.mengbot`，不写 `~/.dsh`）。
- **不改动**：不放宽 memory-eternal 任何权限或审核默认值；不读取/修改 DSH 的配置或 vault；原有 `server/memory/*` 的 memory upkeep 逻辑不变。

## 验证
- 新增 `server/memory/memory-eternal-capture.test.ts`（12 项）：
  - 文本格式（含 bot 无名回退）；
  - `enabled:false` / `autoCapture:false` 不调用沉淀；
  - 传给管线的 vault、文本、`source`、`DSH_HOME`（指向 vault 的上级目录）、`minChars`、`llm:false` 正确；
  - `distillEnabled` 非 false 时不强制关闭蒸馏；
  - 不足 `captureMinChars` 跳过并写日志；
  - `captureCooldownMs` 按线程冷却但另一线程仍可沉淀，冷却过后再次沉淀；
  - `maxCardsPerDay` 滚动 24 小时配额，跳过/失败不占配额；
  - 捕获抛错后队列继续工作并记录日志；
  - 用随包真实 runtime 在临时 vault 写入：`llm:false` 时无 LLM，SQLite `cards` 表出现 `source='mengbot'` 的原文卡（正文含对话、`status='approved'` 当 `auditMode:none`）；
  - 默认 `auditMode=all` 时同一张卡落在待审核（`status='pending'`），不进主库。
- 测试全部使用临时目录与注入的环境变量，不触碰本机真实 `~/.mengbot` vault/config 与 `~/.dsh`。
- `pnpm typecheck` 通过；改动文件 `oxlint --deny-warnings` 0 警告 0 错误；正式版从干净标签工作树构建并通过发布门禁。

## 升级后说明
- 升级到 0.1.106 并重启后，新的 1:1 对话回合结束会自动沉淀；升级之前的对话不会补抓（如需补抓可另行明确要求）。
- 当前默认配置（仅 `{"theme":"spider"}`）下：自动沉淀开启、原文卡、进入待审核。在 MengBot 的 memory-eternal 审核中心批准后即可被正常召回。
