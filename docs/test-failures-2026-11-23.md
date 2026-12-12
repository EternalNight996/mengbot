# 全量测试失败清单（2026-11-23）

来源：`vitest run server src shared`（排除 `browser/**` 与 `*.e2e.test.ts`），耗时 98 分钟。

```
Test Files  85 failed | 1837 passed | 28 skipped (1950)
     Tests  135 failed | 26297 passed | 456 skipped | 3 todo (26891)
```

本轮改动引入的 3 条（`server/credential-request.test.ts`，`ttsCompatKey` 未同步）**已修复并验证通过**，不在下表。

## 按根因分组

| 根因 | 条数 | 文件数 |
|---|---:|---:|
| 其它期望不符（源码改动未同步测试） | 66 | 48 |
| 期望值漂移（源码已改：文案/默认值） | 18 | 14 |
| 品牌域名（.com.cn ↔ .vip） | 18 | 14 |
| fixture / 快照哈希变化 | 16 | 9 |
| locale 漂移（期望英文/实返中文） | 8 | 6 |
| i18n 镜像缺键/多键 | 7 | 7 |
| 无断言输出（子进程/折叠导致） | 1 | 1 |
| 源码重构后测试锚点失效 | 1 | 1 |

## 按文件（可派活）

| 文件 | 条数 | 根因 | 状态 |
|---|---:|---|---|
| `server/x-research.test.ts` | 8 | 其它期望不符（源码改动未同步测试）；期望值漂移（源码已改：文案/默认值） | 待办 |
| `server/index.test.ts` | 7 | locale 漂移（期望英文/实返中文）；i18n 镜像缺键/多键；其它期望不符（源码改动未同步测试） | 待办 |
| `shared/package-format.test.ts` | 6 | fixture / 快照哈希变化；无断言输出（子进程/折叠导致） | 待办 |
| `server/people-invite.test.ts` | 4 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/CloudAccountSettings.test.ts` | 4 | 品牌域名（.com.cn ↔ .vip）；期望值漂移（源码已改：文案/默认值） | 待办 |
| `server/drivers/agents-bridge-wire.test.ts` | 4 | fixture / 快照哈希变化；其它期望不符（源码改动未同步测试）；i18n 镜像缺键/多键 | 待办 |
| `server/bot-attachment.test.ts` | 3 | 其它期望不符（源码改动未同步测试）；i18n 镜像缺键/多键 | 待办 |
| `server/credential-request.test.ts` | 3 | 其它期望不符（源码改动未同步测试） | 已修 |
| `src/locales/vocabulary.test.ts` | 3 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/PeopleSection.test.ts` | 3 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `src/components/usage/units.test.ts` | 3 | i18n 镜像缺键/多键；其它期望不符（源码改动未同步测试）；期望值漂移（源码已改：文案/默认值） | 待办 |
| `shared/place-view.test.ts` | 2 | i18n 镜像缺键/多键；其它期望不符（源码改动未同步测试） | 待办 |
| `server/default-bot.test.ts` | 2 | 其它期望不符（源码改动未同步测试）；locale 漂移（期望英文/实返中文） | 待办 |
| `server/devs-report-send.test.ts` | 2 | 品牌域名（.com.cn ↔ .vip）；期望值漂移（源码已改：文案/默认值） | 待办 |
| `server/market-events.test.ts` | 2 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `server/sessions.test.ts` | 2 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/workspace-backup-worker.test.ts` | 2 | 其它期望不符（源码改动未同步测试）；fixture / 快照哈希变化 | 待办 |
| `src/components/AccountMenu.test.ts` | 2 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `src/components/AppNotices.test.ts` | 2 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `src/components/EngineCard.test.ts` | 2 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/ProfileSettings.test.ts` | 2 | fixture / 快照哈希变化 | 待办 |
| `src/components/Sidebar.simple-layout.test.ts` | 2 | fixture / 快照哈希变化 | 待办 |
| `src/components/UsageSection.test.ts` | 2 | 期望值漂移（源码已改：文案/默认值）；i18n 镜像缺键/多键 | 待办 |
| `server/drivers/agents-catalog-wire.test.ts` | 2 | 其它期望不符（源码改动未同步测试）；fixture / 快照哈希变化 | 待办 |
| `server/routes/market-icons.test.ts` | 2 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `shared/bot-body.test.ts` | 1 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `shared/computer-ask.test.ts` | 1 | i18n 镜像缺键/多键 | 待办 |
| `server/checkpoints-perf.test.ts` | 1 | fixture / 快照哈希变化 | 待办 |
| `server/cloud-team-policy.test.ts` | 1 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `server/control-mengbot.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/initial-greeting.test.ts` | 1 | locale 漂移（期望英文/实返中文） | 待办 |
| `server/legacy-migration.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/lent-computers.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/live-call-record.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/live-call.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/market-apps.test.ts` | 1 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `server/market-templates.test.ts` | 1 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `server/mcp-gate-config.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/mcp-remote-proxy.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/package-import.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/phone-secret.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/provider-key-flow.test.ts` | 1 | fixture / 快照哈希变化 | 待办 |
| `server/routines.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/store.test.ts` | 1 | locale 漂移（期望英文/实返中文） | 待办 |
| `server/system-prompt.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/team-memory.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/vendor-bundles.test.ts` | 1 | locale 漂移（期望英文/实返中文） | 待办 |
| `server/workspace-backup-workflow.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/workspace-backup.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `shared/app-frame/host-page.test.ts` | 1 | fixture / 快照哈希变化 | 待办 |
| `src/state/data-sheets.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/lib/analytics-allowlist.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/lib/boat-offer.test.ts` | 1 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `src/lib/color-utilities.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/lib/crisp-rendering.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/lib/fonts.test.ts` | 1 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `src/lib/glass-surface.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/lib/language-preference.test.ts` | 1 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `src/lib/thread-refs.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/lib/zh-hardcoded.test.ts` | 1 | locale 漂移（期望英文/实返中文） | 待办 |
| `src/components/ComputerAskCard.test.ts` | 1 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `src/components/EnginesSettings.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/OrganizationSettings.test.ts` | 1 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `src/components/provider-marks.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/rail-safe-fixed.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/RoomMoreMenu.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/Select.guard.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/SettingsSimplePages.member.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/SidebarConnectApps.dom.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/type-scale.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/UsageBudget.test.ts` | 1 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `src/components/VoiceSettings.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/WorkspacesSection.test.ts` | 1 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `server/bot-box/env.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/decider/decider-config.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/email/client.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/pages/published-pages.test.ts` | 1 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `server/runtime/envelope.test.ts` | 1 | 期望值漂移（源码已改：文案/默认值） | 待办 |
| `server/routes/desktop-viewer.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `server/routes/x-research.test.ts` | 1 | 其它期望不符（源码改动未同步测试） | 待办 |
| `src/components/cloud-console/CloudConsolePanel.test.ts` | 1 | 源码重构后测试锚点失效 | 待办 |
| `src/components/whats-new/WhatsNewPopup.test.ts` | 1 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `src/components/widget/WidgetMessage.test.ts` | 1 | 品牌域名（.com.cn ↔ .vip） | 待办 |
| `src/components/onboarding/beats/OrganisationRow.test.ts` | 1 | 品牌域名（.com.cn ↔ .vip） | 待办 |

## 逐条明细

### `server/bot-attachment.test.ts`（3）

- **saveBotAttachment for a file a turn saved outside its folders > copies it into t** — 其它期望不符（源码改动未同步测试）
  ```
  he attachment store and leaves the original where it is
  Error: files in hidden folders or in the app's own data can't be attached
  ❯ statusError server/message/message-file.ts:37:24
  35|
  ```
- **saveBotAttachment for a file a turn saved outside its folders > refuses a file t** — 其它期望不符（源码改动未同步测试）
  ```
  hat was not written during this turn
  AssertionError: expected Error: files in hidden folders or in the … { …(2) } to match object { status: 403, …(1) }
  (1 matching property omitted from actual)
  - Expected
  ```
- **saveBotAttachment for a file a turn saved outside its folders > keeps every othe** — i18n 镜像缺键/多键
  ```
  r check: folders, types, the size cap and a missing file in the roots
  AssertionError: expected Error: files in hidden folders or in the … { …(2) } to match object { status: 400 }
  (1 matching property omitted from actual)
  - Expected
  ```

### `server/bot-box/env.test.ts`（1）

- **the box's environment allow-list > keeps what an engine needs and drops the server'** — 其它期望不符（源码改动未同步测试）
  ```
  s own settings and the control plane
  AssertionError: expected [ 'ANTHROPIC_API_KEY', …(16) ] to deeply equal [ 'ANTHROPIC_API_KEY', …(16) ]
  - Expected
  + Received
  ```

### `server/checkpoints-perf.test.ts`（1）

- **incremental shadow index > re-snapshots an unchanged 3,000-file tree without r** — fixture / 快照哈希变化
  ```
  ebuilding the index or collecting
  TypeError: .toMatch() expects to receive a string, but got object
  ❯ server/checkpoints-perf.test.ts:121:19
  119|     }
  ```

### `server/cloud-team-policy.test.ts`（1）

- **the document > computes the fingerprint and signature exactly as mengbot-clou** — 期望值漂移（源码已改：文案/默认值）
  ```
  d's server/cloud-team-policy.ts does
  AssertionError: expected 'G8sRTpnGGXyZ4_AowG1EzP9w7L9RpxvSEIL4D…' to be 'ZNkIYIIuPldLp7gQ4cy7s1zQJpBiWkyP8DOyR…' // Obj
  ect.is equality
  Expected: "ZNkIYIIuPldLp7gQ4cy7s1zQJpBiWkyP8DOyRtRz03w"
  ```

### `server/control-mengbot.test.ts`（1）

- **control-mengbot isolated verification loop > launches, drives a real fake-engin** — 其它期望不符（源码改动未同步测试）
  ```
  e turn, and removes only its test data
  AssertionError: expected [ 'claude', 'chatgpt' ] to deeply equal [ 'claude' ]
  - Expected
  + Received
  ```

### `server/credential-request.test.ts`（3）

- **credential request allowlist > maps each id to a fixed config location** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected [ Array(17) ] to deeply equal [ Array(18) ]
  - Expected
  + Received
  @@ -12,9 +12,8 @@
  ```
- **credential request allowlist > checks configured state without exposing valu** — 其它期望不符（源码改动未同步测试）
  ```
  es
  AssertionError: expected [ 'xaiApiKey', 'boxToken', …(16) ] to have a length of 17 but got 18
  - Expected
  + Received
  ```
- **credential request allowlist > names the desktop slot a key is saved in, and** — 其它期望不符（源码改动未同步测试）
  ```
  none for a provider key
  AssertionError: expected [ 'boxToken', 'composioApiKey', …(7) ] to deeply equal [ 'boxToken', 'composioApiKey', …(6) ]
  - Expected
  + Received
  ```

### `server/decider/decider-config.test.ts`（1）

- **decider config > validates the OpenRouter fields: a model id is vendor/m** — 其它期望不符（源码改动未同步测试）
  ```
  odel, the address http(s), the provider known
  AssertionError: gpt-4o: expected [Function] to throw an error
  ❯ server/decider/decider-config.test.ts:149:82
  147|     expect(parseConfigPatch({ decider: { openrouterModel: "qwen/qwen3-…
  ```

### `server/default-bot.test.ts`（2）

- **MengBot, every person's helper > gives a fresh install one MengBot, its Chief, in c** — 其它期望不符（源码改动未同步测试）
  ```
  hrome, introduced once
  AssertionError: expected { …(21) } to match object { name: '小梦', color: 'chrome', …(2) }
  (19 matching properties omitted from actual)
  - Expected
  ```
- **MengBot, every person's helper > is hidden, never deleted or archived, and a hidden** — locale 漂移（期望英文/实返中文）
  ```
  MengBot is never made again
  AssertionError: expected 'Only the default bot is hidden this w…' to match /Only 小梦/
  - Expected:
  /Only 小梦/
  ```

### `server/devs-report-send.test.ts`（2）

- **where reports go > is a fixture's loopback or https address, else a Cloud home** — 品牌域名（.com.cn ↔ .vip）
  ```
  's own origin, else the staging or production Cloud
  AssertionError: expected 'https://cloud.mengbot.com.cn/api/bug-rep…' to be 'https://cloud.mengbot.com.cn/api/bug-…' // Obj
  ect.is equality
  Expected: "https://cloud.mengbot.com.cn/api/bug-reports"
  ```
- **asking what became of the reports this app sent > signs exactly as the Admin c** — 期望值漂移（源码已改：文案/默认值）
  ```
  hecks it
  AssertionError: expected 'dMPt8DZBfpxXE5DBuXf43CRlq8XKN9_4rfF0C…' to be 'yk4dl82CpryMBfCaT18e_sJ6uihfo3dPHVP4p…' // Obj
  ect.is equality
  Expected: "yk4dl82CpryMBfCaT18e_sJ6uihfo3dPHVP4prToXL8"
  ```

### `server/drivers/agents-bridge-wire.test.ts`（4）

- **agents proxy tools/list golden with the tool bridge on > has a bridg** — fixture / 快照哈希变化
  ```
  ed twin for every profile the unbridged goldens pin, of exactly that catalog
  AssertionError: default: expected { bytes: 59268, …(1) } to deeply equal { bytes: 59253, …(1) }
  - Expected
  + Received
  ```
- **agents proxy tools/list golden with the tool bridge on > the fullest** — 其它期望不符（源码改动未同步测试）
  ```
  bridged profile is byte-identical to its golden
  AssertionError: expected { Object (tools) } to deeply equal { Object (tools) }
  - Expected
  + Received
  ```
- **agents proxy tools/list golden with the tool bridge on > every bridg** — fixture / 快照哈希变化
  ```
  ed profile matches its pinned tool names, byte count and sha256
  AssertionError: expected { …(27) } to deeply equal { …(27) }
  - Expected
  + Received
  ```
- **agents proxy tools/list golden with the tool bridge on > serves the ** — i18n 镜像缺键/多键
  ```
  unbridged goldens unless the switch is exactly 1
  AssertionError: expected '{"tools":[{"name":"tool_result_read",…' to be '{"tools":[{"name":"tool_result_read",…' // Obj
  ect.is equality
  - Expected
  ```

### `server/drivers/agents-catalog-wire.test.ts`（2）

- **agents proxy tools/list golden > the fullest profile is byte-identi** — 其它期望不符（源码改动未同步测试）
  ```
  cal to its golden
  AssertionError: expected { Object (tools) } to deeply equal { Object (tools) }
  - Expected
  + Received
  ```
- **agents proxy tools/list golden > every profile matches its pinned t** — fixture / 快照哈希变化
  ```
  ool names, byte count and sha256
  AssertionError: expected { …(27) } to deeply equal { …(27) }
  - Expected
  + Received
  ```

### `server/email/client.test.ts`（1）

- **an attachment's file > is only ever made new: never over a file, and never through** — 其它期望不符（源码改动未同步测试）
  ```
  a link planted there
  Error: spawnSync sh ENOENT
  ❯ server/email/client.test.ts:120:5
  118|     if (process.platform !== "win32") expect(statSync(first).mode & 0o…
  ```

### `server/index.test.ts`（7）

- **harness HTTP API > searches transcripts and exports a conversation** — locale 漂移（期望英文/实返中文）
  ```
  AssertionError: expected undefined to match object { …(5) }
  - Expected:
  {
  "botId": "67342040-a4a3-4717-9b4e-fc410ef0f68b",
  ```
- **harness HTTP API > a new bot opens with one greeting and no quiz card** — locale 漂移（期望英文/实返中文）
  ```
  AssertionError: expected '嗨，我是 Fresh。你想让我做什么？' to be 'Hi, I\'m Fresh. What would you like m…' // Object.is equality
  Expected: "Hi, I'm Fresh. What would you like me to do?"
  Received: "嗨，我是 Fresh。你想让我做什么？"
  ❯ server/index.test.ts:7854:36
  ```
- **harness HTTP API > a new bot greets its person by first name and is announced in its chos** — locale 漂移（期望英文/实返中文）
  ```
  en look, or a fresh one, from the first frame
  AssertionError: expected '嗨 梦游，我是 Scout。你想让我做什么？' to be 'Hi Mengyou, I\'m Scout. What would yo…' // Object.is equality
  Expected: "Hi Mengyou, I'm Scout. What would you like me to do?"
  Received: "嗨 梦游，我是 Scout。你想让我做什么？"
  ```
- **harness HTTP API > writes a new bot's setup answers with its own engine on Haiku 5.5 with** — i18n 镜像缺键/多键
  ```
  out thinking, and keeps the fixed ones when that fails
  AssertionError: expected [ '调研和深挖各种主题', '帮我盯着一些事情', …(3) ] to deeply equal [ 'Sort my receipts', …(4) ]
  - Expected
  + Received
  ```
- **harness HTTP API > writes a new bot's setup answers again when it is renamed before anyon** — 其它期望不符（源码改动未同步测试）
  ```
  e answers, and without the name for a picked one
  AssertionError: expected [ '调研和深挖各种主题', '帮我盯着一些事情', …(3) ] to deeply equal [ 'Screen my new candidates', …(4) ]
  - Expected
  + Received
  ```
- **harness HTTP API > keeps avatar providers and externally stored image credentials separat** — 其它期望不符（源码改动未同步测试）
  ```
  e
  AssertionError: expected { provider: 'custom', …(9) } to deeply equal { provider: 'custom', …(7) }
  - Expected
  + Received
  ```
- **bot memory API > delivers a file a host engine's turn saved outside its folders by copy, ** — 其它期望不符（源码改动未同步测试）
  ```
  and nothing else from there
  AssertionError: expected 403 to be 200 // Object.is equality
  - Expected
  + Received
  ```

### `server/initial-greeting.test.ts`（1）

- **a new bot's greeting > names the person by their first name, in the app's lang** — locale 漂移（期望英文/实返中文）
  ```
  uage
  AssertionError: expected 'Hi 梦游, I\'m Scout. What would you lik…' to be 'Hi Mengyou, I\'m Scout. What would yo…' // Obj
  ect.is equality
  Expected: "Hi Mengyou, I'm Scout. What would you like me to do?"
  ```

### `server/legacy-migration.test.ts`（1）

- **legacy data dir > is renamed to the new name on first boot, with its contents ** — 其它期望不符（源码改动未同步测试）
  ```
  and a fresh environment id
  AssertionError: expected true to be false // Object.is equality
  - Expected
  + Received
  ```

### `server/lent-computers.test.ts`（1）

- **what a server remembers about computers lent to it > says PC on Windows, Mac onl** — 其它期望不符（源码改动未同步测试）
  ```
  y on a Mac, and computer otherwise
  AssertionError: expected 'Their PC ASH-PC no longer shares itse…' not to match /this Mac|MengBot Cloud|MengBot Cloud/u
  - Expected:
  /this Mac|MengBot Cloud|MengBot Cloud/u
  ```

### `server/live-call-record.test.ts`（1）

- **live-call-record.ts > imports nothing but a pure shared leaf at runtime** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected [ '../../shared/live-call.ts' ] to deeply equal [ './live/live-call.ts' ]
  - Expected
  + Received
  [
  ```

### `server/live-call.test.ts`（1）

- **live startup context > on a Cloud, says the voice runs on the user's My Cloud, not th** — 其它期望不符（源码改动未同步测试）
  ```
  eir own computer
  AssertionError: expected 'You are Rigel, QA, an AI agent that r…' not to contain 'MengBot'
  - Expected
  + Received
  ```

### `server/market-apps.test.ts`（1）

- **the market app catalog > defaults to the unified API and honours MB_MARKET_API_BASE** — 品牌域名（.com.cn ↔ .vip）
  ```
  AssertionError: expected 'https://api.mengbot.com.cn/api/v1/market…' to be 'https://api.mengbot.com.cn/api/v1/mar…' // Obj
  ect.is equality
  Expected: "https://api.mengbot.com.cn/api/v1/market/items?type=apps&pageSize=100&region=cn"
  Received: "https://api.mengbot.com.cn/api/v1/market/items?type=apps&pageSize=100&region=cn"
  ```

### `server/market-events.test.ts`（2）

- **the market event reporter > posts to the unified API and honours MB_MARKET_API_BA** — 品牌域名（.com.cn ↔ .vip）
  ```
  SE
  AssertionError: expected 'https://api.mengbot.com.cn/api/v1/market…' to be 'https://api.mengbot.com.cn/api/v1/mar…' // Obj
  ect.is equality
  Expected: "https://api.mengbot.com.cn/api/v1/market/events"
  ```
- **the market event reporter > reports a view with the actor, the desktop client and** — 品牌域名（.com.cn ↔ .vip）
  ```
  the version
  AssertionError: expected 'https://api.mengbot.com.cn/api/v1/market…' to be 'https://api.mengbot.com.cn/api/v1/mar…' // Obj
  ect.is equality
  Expected: "https://api.mengbot.com.cn/api/v1/market/events"
  ```

### `server/market-templates.test.ts`（1）

- **the market's template libraries > defaults to the unified API and honours MB_M** — 品牌域名（.com.cn ↔ .vip）
  ```
  ARKET_API_BASE
  AssertionError: expected 'https://api.mengbot.com.cn/api/v1/market…' to be 'https://api.mengbot.com.cn/api/v1/mar…' // Obj
  ect.is equality
  Expected: "https://api.mengbot.com.cn/api/v1/market/items?type=workflows&pageSize=100&page=1&region=cn"
  ```

### `server/mcp-gate-config.test.ts`（1）

- **tool directory configuration > keeps a shared environment's settings in one pri** — 其它期望不符（源码改动未同步测试）
  ```
  vate record
  AssertionError: expected [ 'ELECTRON_RUN_AS_NODE', …(2) ] to deeply equal [ 'ELECTRON_RUN_AS_NODE', …(1) ]
  - Expected
  + Received
  ```

### `server/mcp-remote-proxy.test.ts`（1）

- **remote MCP tool directory > reads its settings from a private record when moun** — 其它期望不符（源码改动未同步测试）
  ```
  ts share one environment
  AssertionError: expected [ 'NODE_EXTRA_CA_CERTS', …(1) ] to deeply equal [ Array(1) ]
  - Expected
  + Received
  ```

### `server/package-import.test.ts`（1）

- **importing a whole team > brings a new install's chrome 小梦 back in chrome from it** — 其它期望不符（源码改动未同步测试）
  ```
  s own export
  AssertionError: expected [ [ 'MengBot', 'chrome' ] ] to deeply equal [ [ '小梦', 'chrome' ] ]
  - Expected
  + Received
  ```

### `server/pages/published-pages.test.ts`（1）

- **pages access > signs a home's request exactly as the Admin checks it** — 期望值漂移（源码已改：文案/默认值）
  ```
  AssertionError: expected 'V8A64q-mMCcB7naDlGFG55l_NeYkWTjDKsLL7…' to be 'smys7kDYS99REKsdwsd9OaXv6pH_hP1Wajaq3…' // Obj
  ect.is equality
  Expected: "smys7kDYS99REKsdwsd9OaXv6pH_hP1Wajaq3KrTiVo"
  Received: "V8A64q-mMCcB7naDlGFG55l_NeYkWTjDKsLL7G0I4tA"
  ```

### `server/people-invite.test.ts`（4）

- **adding people to a hosted workspace > offers no email sign-in until the owner nam** — 其它期望不符（源码改动未同步测试）
  ```
  es the first admin
  AssertionError: expected { Object (admins, members, ...) } to deeply equal { Object (admins, members) }
  - Expected
  + Received
  ```
- **adding people to a hosted workspace > lets that admin sign in and invite a member** — 其它期望不符（源码改动未同步测试）
  ```
  the way the People card does
  AssertionError: expected { Object (admins, members, ...) } to deeply equal { Object (admins, members) }
  - Expected
  + Received
  ```
- **adding people to a hosted workspace > applies a promotion to the next sign-in, an** — 其它期望不符（源码改动未同步测试）
  ```
  d refuses new sign-ins after removal
  AssertionError: expected 403 to be 200 // Object.is equality
  - Expected
  + Received
  ```
- **adding people to a hosted workspace > immediately revokes every removed account d** — 其它期望不符（源码改动未同步测试）
  ```
  evice and its tickets, without reviving them on reinvitation
  AssertionError: expected 403 to be 401 // Object.is equality
  - Expected
  + Received
  ```

### `server/phone-secret.test.ts`（1）

- **PhoneSecretBridge > opens an envelope produced by Apple's CryptoKit HPKE implement** — 其它期望不符（源码改动未同步测试）
  ```
  ation
  AssertionError: promise rejected "PhoneSecretError: The encrypted credentia… { status: … }" instead of resolving
  ❯ server/phone-secret.test.ts:109:7
  107|       encapsulatedKey: "BDhy_5hMSvVIy3zGSmBwBECAedYBAwwFLvbWoXCGTJyLRH…
  ```

### `server/provider-key-flow.test.ts`（1）

- **switching the workspace endpoint moves discovery and existing chats without c** — fixture / 快照哈希变化
  ```
  hanging a private connection
  AssertionError: expected [ { …(4) }, { …(4) } ] to deeply equal [ { …(3) }, { …(3) } ]
  - Expected
  + Received
  ```

### `server/routes/desktop-viewer.test.ts`（1）

- **protects HTTP and upgrade requests with the existing session and scope ch** — 其它期望不符（源码改动未同步测试）
  ```
  ecks
  AssertionError: expected 401 to be 403 // Object.is equality
  - Expected
  + Received
  ```

### `server/routes/market-icons.test.ts`（2）

- **GET /api/market/icon > uses the community avatar a workflow or staff templa** — 品牌域名（.com.cn ↔ .vip）
  ```
  te shows on its page
  AssertionError: expected "vi.fn()" to be called with arguments: [ …(2) ]
  Received:
  1st vi.fn() call:
  ```
- **GET /api/market/icon > folds an MCP id into the market's asset name** — 品牌域名（.com.cn ↔ .vip）
  ```
  AssertionError: expected "vi.fn()" to be called with arguments: [ …(2) ]
  Received:
  1st vi.fn() call:
  [
  ```

### `server/routes/x-research.test.ts`（1）

- **X research internal routes > hands the client normalized input with defaults ** — 其它期望不符（源码改动未同步测试）
  ```
  filled in
  AssertionError: expected "vi.fn()" to be called with arguments: [ { id: '42', handle: 'meng', …(1) } ]
  Number of calls: 0
  ❯ server/routes/x-research.test.ts:89:25
  ```

### `server/routines.test.ts`（1）

- **turning a schedule back on, and a deleted bot's schedules > turns a paused schedule ba** — 其它期望不符（源码改动未同步测试）
  ```
  ck on with its next occurrence
  AssertionError: expected { …(16) } to match object { enabled: true, …(1) }
  (17 matching properties omitted from actual)
  - Expected
  ```

### `server/runtime/envelope.test.ts`（1）

- **escapeEnvelope > turns an imitation of the opening marker into a parenthesis, ** — 期望值漂移（源码已改：文案/默认值）
  ```
  in any bracket form or case
  AssertionError: expected '[​ОМВ assignment as_x]' to be '(​ОМВ assignment as_x]' // Object.is equality
  Expected: "(​ОМВ assignment as_x]"
  Received: "[​ОМВ assignment as_x]"
  ```

### `server/sessions.test.ts`（2）

- **the native-app encoding of a pairing window > redeems the same window as the typed cod** — 其它期望不符（源码改动未同步测试）
  ```
  e, and consumes it
  AssertionError: expected 51 to be 52 // Object.is equality
  - Expected
  + Received
  ```
- **the native-app encoding of a pairing window > never normalizes a credential** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected 51 to be 52 // Object.is equality
  - Expected
  + Received
  - 52
  ```

### `server/store.test.ts`（1）

- **Store > greets the person by the first name they have given by the time the bot is create** — locale 漂移（期望英文/实返中文）
  ```
  d
  AssertionError: expected 'Hi 梦游, I\'m Scout. What would you lik…' to be 'Hi Mengyou, I\'m Scout. What would yo…' // Obj
  ect.is equality
  Expected: "Hi Mengyou, I'm Scout. What would you like me to do?"
  ```

### `server/system-prompt.test.ts`（1）

- **cloudHomePrompt > names the person's computer by its platform, never a Mac unless** — 其它期望不符（源码改动未同步测试）
  ```
  it is one, and the product by its name
  AssertionError: expected ' You run on the user\'s My Cloud, the…' not to match /this Mac|MengBot Cloud|MengBot Cloud…/u
  - Expected:
  /this Mac|MengBot Cloud|MengBot Cloud|Mac or PC/u
  ```

### `server/team-memory.test.ts`（1）

- **resolve, update, remove > lets the person edit and delete, and keeps the file priva** — 其它期望不符（源码改动未同步测试）
  ```
  te
  AssertionError: expected [] to deeply equal [ 'MengBot' ]
  - Expected
  + Received
  ```

### `server/vendor-bundles.test.ts`（1）

- **what a vendor bundle fills in > adds live calls only from the gateway's catalogu** — locale 漂移（期望英文/实返中文）
  ```
  e, and explains why filling it waits
  AssertionError: expected '网关的实时语音还没上线：apikey 侧要先补 WebSocket upg…' to match /probe-channels|openai-ws|协议/
  - Expected:
  /probe-channels|openai-ws|协议/
  ```

### `server/workspace-backup-worker.test.ts`（2）

- **keeps the request loop running during the snapshot copy, not just encry** — 其它期望不符（源码改动未同步测试）
  ```
  ption
  Error: The backup worker stopped before completing: worker exited with code 0. Try again.
  ❯ failed server/workspace/workspace-backup.ts:315:63
  313|       // is too short, the disk is full, or something else. Keep whate…
  ```
- **removes only the failed worker's partial snapshot after an abrupt exit** — fixture / 快照哈希变化
  ```
  AssertionError: expected Error: The backup worker stopped before c… to match object { Object (message) }
  - Expected
  + Received
  - {
  ```

### `server/workspace-backup-workflow.test.ts`（1）

- **restores an encrypted workspace through the real server and continues** — 其它期望不符（源码改动未同步测试）
  ```
  its original chat
  AssertionError: {"error":"The backup worker stopped before completing: worker exited with code 0. Try again."}
  400 !== 200
  - Expected
  ```

### `server/workspace-backup.test.ts`（1）

- **encrypted full workspace backups > rejects authenticated credential metadata, ** — 其它期望不符（源码改动未同步测试）
  ```
  saved auth paths, and connection-bearing config
  AssertionError: promise resolved "{ …(2) }" instead of rejecting
  - Expected
  + Received
  ```

### `server/x-research.test.ts`（8）

- **parsePostRef > reads a bare id, and an x.com or twitter.com link with its handle** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected null to deeply equal { id: '42', handle: 'meng' }
  - Expected:
  {
  "handle": "meng",
  ```
- **parsePostRef > accepts a status link typed without https://** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected null to deeply equal { id: '123', handle: 'meng' }
  - Expected:
  {
  "handle": "meng",
  ```
- **normalizeHandle > accepts @name, name and an x.com profile link** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected null to be 'meng' // Object.is equality
  - Expected:
  "meng"
  + Received:
  ```
- **normalizeHandle > accepts links typed without https://** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected null to be 'meng' // Object.is equality
  - Expected:
  "meng"
  + Received:
  ```
- **toPost > reads anyapi's search row** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected { id: '7', …(12) } to deeply equal { id: '7', …(11) }
  - Expected
  + Received
  @@ -3,12 +3,13 @@
  ```
- **toPost > links to the author's own post page whenever the author is known, so a bot ** — 期望值漂移（源码已改：文案/默认值）
  ```
  never needs its browser to find it
  AssertionError: expected 'https://x.com/meng/status/21' to be 'https://github.com/EternalNight996/st…' // Object.is equ
  ality
  Expected: "https://github.com/EternalNight996/status/21"
  ```
- **post > returns one post, and its first page of replies when asked** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected { url: 'https://x.com/meng/status/42' } to deeply equal { Object (url) }
  - Expected
  + Received
  {
  ```
- **profile > maps treg's normalized profile** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected { handle: '@meng', name: 'Meng', …(9) } to deeply equal { handle: '@meng', name: 'Meng', …(6)
  }
  - Expected
  + Received
  ```

### `shared/app-frame/host-page.test.ts`（1）

- **app-host.html > is what the build script makes, and carries the hash of its** — fixture / 快照哈希变化
  ```
  body on its first line
  AssertionError: run: node --experimental-strip-types scripts/build-app-host.ts: expected '<!-- mengbot app-host v1 sha2
  56:c8ebd…' to be '<!-- mengbot app-host v1 sha256:6ef88…' // Object.is equality
  - Expected
  ```

### `shared/bot-body.test.ts`（1）

- **bot bodies > falls back to the cursor for anything it does not know** — 期望值漂移（源码已改：文案/默认值）
  ```
  AssertionError: expected 'squircle' to be 'cursor' // Object.is equality
  Expected: "cursor"
  Received: "squircle"
  ❯ shared/bot-body.test.ts:17:35
  ```

### `shared/computer-ask.test.ts`（1）

- **a bot's ask to turn on what it needs from the person's computer > matches the word** — i18n 镜像缺键/多键
  ```
  s the app shows, key for key
  AssertionError: computerAsk.reason.never: expected '{app} isn\'t on your computer yet. In…' to be '{app} isn\'t on your
  computer yet. In…' // Object.is equality
  Expected: "{app} isn't on your computer yet. Install it, sign in to MengBot Cloud there, and {name} carries on."
  ```

### `shared/package-format.test.ts`（6）

- **package fixtures > full-team.v2.json matches manifest.json** — fixture / 快照哈希变化
  ```
  AssertionError: {"sha256":"281a86cb35e6cd9e25876775b6ddf21b1f70437b24ee088e83a4d785fcfffbcc","keys":["agents:lead","age
  nts:scout","agents:writer","rooms:desk","routines:daily-digest","routines:weekly-review","skills:pricing-policy","skill
  s:research-brief","skills:objection-handling","presets:support","connections:crm","playbooks:qualify"],"summary":{"kind
  ":"team","name":"Sales desk","tagline":"Qualify leads, research prospects and write outreach.","counts":{"bots":3,"skil
  ```
- **package fixtures > library-only.v2.json matches manifest.json** — fixture / 快照哈希变化
  ```
  AssertionError: {"sha256":"178f3b268ae0a817278502337dd83c9598f4045efa9f09145cf742e7f098b8d7","keys":["skills:objection-
  handling","skills:follow-up","presets:support"],"summary":{"kind":"library","name":"Sales skills","tagline":"Skills and
  a preset bot for any sales team.","counts":{"bots":0,"skills":2,"presets":1,"rooms":0,"routines":0,"connections":0,"pl
  aybooks":0},"botNames":[],"skillNames":["objection-handling","follow-up"],"presetNames":["Support agent"],"connectionLa
  ```
- **package fixtures > legacy-team.v1.json matches manifest.json** — 无断言输出（子进程/折叠导致）
- **package fixtures > legacy-botmrr.v1.md matches manifest.json** — fixture / 快照哈希变化
  ```
  AssertionError: {"sha256":"7eb3995d83970071ba1ff3edacaaca90a9e82eeff94d9cfd60bcf78ca64ae4d0","keys":["agents:scout","ag
  ents:editor","rooms:signals","routines:morning-signals","skills:source-check","playbooks:signal-check"],"summary":{"kin
  d":"team","name":"Signal Desk","tagline":"Find and explain the signal.","counts":{"bots":2,"skills":1,"presets":0,"room
  s":1,"routines":1,"connections":0,"playbooks":1},"botNames":["Package Scout","Package Editor"],"skillNames":["source-ch
  ```
- **package fixtures > secret-in-soul.v2.json matches manifest.json** — fixture / 快照哈希变化
  ```
  AssertionError: {"sha256":"e0452fed54174c412e4600d81d7d5879ad18de6d6c96ca9f9c72d3dbe7411295","keys":["agents:scout"],"s
  ummary":{"kind":"team","name":"Leaky desk","tagline":"A team whose instructions contain a key.","counts":{"bots":1,"ski
  lls":0,"presets":0,"rooms":0,"routines":0,"connections":0,"playbooks":0},"botNames":["Scout"],"skillNames":[],"presetNa
  mes":[],"connectionLabels":[],"apps":[]},"secretFindings":["agents[scout].soul"],"downgrade":{"dropped":[]}}: expected
  ```
- **canonical form > is stable under key order, omits undefined and keeps array orde** — fixture / 快照哈希变化
  ```
  r
  AssertionError: expected '0aa369e499bb19fc2a6147572f5edef0c30aa…' to be 'd0f97247bb7b678c5545bbabae763ba624f64…' // Obj
  ect.is equality
  Expected: "d0f97247bb7b678c5545bbabae763ba624f64cccfa910dff7767b3baf1fcdc19"
  ```

### `shared/place-view.test.ts`（2）

- **U1: one line and at most one action for every state > mirrors en.json exactly, key f** — i18n 镜像缺键/多键
  ```
  or key
  AssertionError: place.view.ccEnded.line: expected 'Your Cloud plan has ended, so cloud d…' to be 'Your MengBot Cloud pl
  an has ended, so…' // Object.is equality
  Expected: "Your MengBot Cloud plan has ended, so cloud desktops are off."
  ```
- **U1: one line and at most one action for every state > keeps jargon out of what subsc** — 其它期望不符（源码改动未同步测试）
  ```
  ribers read
  AssertionError: cc-ended: expected 'Plan ended Your MengBot Cloud plan ha…' not to match /\bbox\b|MengBot|Hosted deskto
  p|Cloud…/i
  - Expected:
  ```

### `src/components/AccountMenu.test.ts`（2）

- **when the device sign-in cannot start, the account page opens instead** — 品牌域名（.com.cn ↔ .vip）
  ```
  AssertionError: expected "vi.fn()" to be called with arguments: [ Array(1) ]
  Received:
  1st vi.fn() call:
  [
  ```
- **a browser build has no device bridge, so the account page opens** — 品牌域名（.com.cn ↔ .vip）
  ```
  AssertionError: expected "vi.fn()" to be called with arguments: [ Array(1) ]
  Received:
  1st vi.fn() call:
  [
  ```

### `src/components/AppNotices.test.ts`（2）

- **the MengBot website offer > Open website opens the official site in the brow** — 品牌域名（.com.cn ↔ .vip）
  ```
  ser and ends it for good
  AssertionError: expected "vi.fn()" to be called with arguments: [ 'https://www.mengbot.com.cn' ]
  Received:
  1st vi.fn() call:
  ```
- **What's new after the update > See the new Cloud and Start a Team open the Cl** — 品牌域名（.com.cn ↔ .vip）
  ```
  oud website with their slide's tag, and end it for good
  AssertionError: expected "vi.fn()" to be called with arguments: [ Array(1) ]
  Received:
  1st vi.fn() call:
  ```

### `src/components/cloud-console/CloudConsolePanel.test.ts`（1）

- **the Cloud console > shows the plan, the machine, the mo** — 源码重构后测试锚点失效
  ```
  nth and every Cloud, and opens My Cloud
  TypeError: Cannot read properties of undefined (reading 'click')
  ❯ src/components/cloud-console/CloudConsolePanel.test.ts:69:125
  67|     expect(text).toContain("This month's allowances");
  ```

### `src/components/CloudAccountSettings.test.ts`（4）

- **a free account is offered the unlock purchase links, and only a ve** — 品牌域名（.com.cn ↔ .vip）
  ```
  rified native update displays Pro; unavailable/revoked states remove it
  AssertionError: expected '<p class="text-[13px] leading-relaxed…' to contain 'href="https://pay.mengbot.com.cn/subs…'
  Expected: "href="https://pay.mengbot.com.cn/subscribe?source=client.app_settings""
  Received: "<p class="text-[13px] leading-relaxed text-ink-secondary">Cloud is optional. Free local use, your chats and
  ```
- **while the bots move to My Cloud, says how the move goes, with noth** — 期望值漂移（源码已改：文案/默认值）
  ```
  ing to open or switch back to; Open the Cloud comes back after
  AssertionError: expected '<p class="text-[13px] leading-relaxed…' not to contain '>Open the Cloud</button>'
  Expected: ">Open the Cloud</button>"
  Received: "<p class="text-[13px] leading-relaxed text-ink-secondary">Cloud is optional. Free local use, your chats and
  ```
- **says why a ready Cloud can't be reached when the Admin knows, with** — 期望值漂移（源码已改：文案/默认值）
  ```
  no button that can't reach it
  AssertionError: expected '<p class="text-[13px] leading-relaxed…' not to contain '>Open the Cloud</button>'
  Expected: ">Open the Cloud</button>"
  Received: "<p class="text-[13px] leading-relaxed text-ink-secondary">Cloud is optional. Free local use, your chats and
  ```
- **reports a failed connection as its own message** — 期望值漂移（源码已改：文案/默认值）
  ```
  AssertionError: expected '<p class="text-[13px] leading-relaxed…' to contain 'Could not open the Cloud'
  Expected: "Could not open the Cloud"
  Received: "<p class="text-[13px] leading-relaxed text-ink-secondary">Cloud is optional. Free local use, your chats and
  your own model accounts remain available without signing in.</p><div class="rounded-xl bg-card p-4 max-md:rounded-2xl i
  ```

### `src/components/ComputerAskCard.test.ts`（1）

- **a bot's ask to turn on what it needs from the person's computer > when ** — 品牌域名（.com.cn ↔ .vip）
  ```
  the app there is the fix, links to it instead of a Turn on that can't work
  AssertionError: expected '<div role="region" aria-label="Pendin…' to contain 'href="https://www.mengbot.com.cn/down…'
  Expected: "href="https://www.mengbot.com.cn/download""
  Received: "<div role="region" aria-label="Pending approval" data-ask-card="approval" class="px-4 pb-3.5 pt-3"><div clas
  ```

### `src/components/EngineCard.test.ts`（2）

- **the engine card's switch > survives the server reporting the engine disabled** — 其它期望不符（源码改动未同步测试）
  ```
  after the switch was used
  ```
- **the engine card's switch > sends the server the opposite of what the card no** — 其它期望不符（源码改动未同步测试）
  ```
  w shows
  Error: [vitest] No "useStore" export is defined on the "@/state/store" mock. Did you forget to return it from "vi.mock"
  ?
  If you need to partially mock a module, you can use "importOriginal" helper inside:
  ```

### `src/components/EnginesSettings.test.ts`（1）

- **Settings → Engines → provider order and domestic vendors > lists the do** — 其它期望不符（源码改动未同步测试）
  ```
  mestic vendor accounts on the same page, named in Chinese and English
  AssertionError: expected '<div class="flex min-w-0 flex-col gap…' to contain '字节火山方舟（ByteDance Doubao）'
  - Expected
  + Received
  ```

### `src/components/onboarding/beats/OrganisationRow.test.ts`（1）

- **organisation sign-in row in the welcome flow > signs i** — 品牌域名（.com.cn ↔ .vip）
  ```
  n to the default Admin once, then follows the browser step to connected
  AssertionError: expected "vi.fn()" to be called once with arguments: [ Array(1) ]
  Received:
  1st vi.fn() call:
  ```

### `src/components/OrganizationSettings.test.ts`（1）

- **optional desktop Organisation settings > uses the default portal f** — 品牌域名（.com.cn ↔ .vip）
  ```
  rom one sign-in action and keeps custom setup advanced
  AssertionError: expected '<p class="text-[13px] leading-relaxed…' to contain 'https://admin.mengbot.com.cn'
  Expected: "https://admin.mengbot.com.cn"
  Received: "<p class="text-[13px] leading-relaxed text-ink-secondary">Company models are added alongside your existing p
  ```

### `src/components/PeopleSection.test.ts`（3）

- **people helpers > joins the sign-in list with devices and this month's usa** — 期望值漂移（源码已改：文案/默认值）
  ```
  ge, by address
  AssertionError: expected '<div class="flex flex-col"><div class…' to contain '~$1.50'
  Expected: "~$1.50"
  Received: "<div class="flex flex-col"><div class="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-x-4 border-
  ```
- **people table > shows role chips, devices, spend, and the actions that fit** — 期望值漂移（源码已改：文案/默认值）
  ```
  each row
  AssertionError: expected '<div class="flex flex-col"><div class…' to contain '$3.50'
  Expected: "$3.50"
  Received: "<div class="flex flex-col"><div class="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-x-4 border-
  ```
- **people on a workspace the organisation's Admin manages > says where peopl** — 期望值漂移（源码已改：文案/默认值）
  ```
  e are managed, links there safely, and offers nothing to edit
  AssertionError: expected '<div class="rounded-xl bg-card p-4 ma…' to contain '$1.25'
  Expected: "$1.25"
  Received: "<div class="rounded-xl bg-card p-4 max-md:rounded-2xl in-data-[settings-look=simple]:rounded-[12px] in-data-
  ```

### `src/components/ProfileSettings.test.ts`（2）

- **the profile photo > shows the saved photo and removes it with an empty ** — fixture / 快照哈希变化
  ```
  address
  TypeError: Cannot read properties of undefined (reading 'click')
  ❯ src/components/ProfileSettings.test.ts:58:34
  56|     expect(host.querySelector(`img[src="${photo}"]`)).not.toBeNull();
  ```
- **the profile photo > saves only the signed-in person's own profile on a ** — fixture / 快照哈希变化
  ```
  team, never the server's, and keeps their sign-in address
  TypeError: Cannot read properties of undefined (reading 'click')
  ❯ src/components/ProfileSettings.test.ts:95:36
  93|       expect(fixture.dispatch).toHaveBeenCalledWith({ type: "profileSa…
  ```

### `src/components/provider-marks.test.ts`（1）

- **provider marks > paints no mark in a colour a light skin cannot show** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected { file: 'MengBotMark.tsx', …(1) } to deeply equal { file: 'MengBotMark.tsx', …(1) }
  - Expected
  + Received
  {
  ```

### `src/components/rail-safe-fixed.test.ts`（1）

- **fixed elements and the desktop rail > make room for the rail when they ** — 其它期望不符（源码改动未同步测试）
  ```
  are pinned to the left edge
  AssertionError: expected [ Array(1) ] to deeply equal []
  - Expected
  + Received
  ```

### `src/components/RoomMoreMenu.test.ts`（1）

- **RoomMoreMenu, the Room panel's round ⋯ > shows the room's usage with the s** — 其它期望不符（源码改动未同步测试）
  ```
  ame short text as the header chip
  AssertionError: expected '<div><span title="This thread: 1.2k i…' to contain '>$0.42</span>'
  - Expected
  + Received
  ```

### `src/components/Select.guard.test.ts`（1）

- **dropdowns > use <Select> rather than a native <select>** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected [ …(4) ] to deeply equal []
  - Expected
  + Received
  - []
  ```

### `src/components/SettingsSimplePages.member.test.ts`（1）

- **keeps them for an admin** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected '<section data-settings-disclosure="ai…' to contain 'KEYS'
  - Expected
  + Received
  - KEYS
  ```

### `src/components/Sidebar.simple-layout.test.ts`（2）

- **Simple-mode sidebar layout > puts round search and the same + men** — fixture / 快照哈希变化
  ```
  u at the top of the rail, and dragging its edge out opens it again
  AssertionError: expected undefined to be defined
  ❯ src/components/Sidebar.simple-layout.test.ts:325:33
  323|     expect(item("New bot")).toBeDefined();
  ```
- **Simple-mode sidebar layout > New Bot makes a bot at once in both ** — fixture / 快照哈希变化
  ```
  modes, Chief of Staff or not; Advanced keeps Create department and the app market
  AssertionError: expected undefined to be defined
  ❯ src/components/Sidebar.simple-layout.test.ts:346:33
  344|     const item = openMenu();
  ```

### `src/components/SidebarConnectApps.dom.test.ts`（1）

- **asks to connect apps until one is connected, then is simply the ** — 其它期望不符（源码改动未同步测试）
  ```
  way into Apps
  AssertionError: expected { label: 'Store', glyphs: 1 } to deeply equal { label: 'Apps', glyphs: 1 }
  - Expected
  + Received
  ```

### `src/components/type-scale.test.ts`（1）

- **type scale > sizes text in whole pixels, so neighbouring steps stay distinct** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected [ …(24) ] to deeply equal []
  - Expected
  + Received
  - []
  ```

### `src/components/usage/units.test.ts`（3）

- **a quantity measured by its own unit > works out what one unit cost, and inv** — i18n 镜像缺键/多键
  ```
  ents no rate when the money or the quantity is missing
  AssertionError: expected '¥0.144/second' to be '$0.02/second' // Object.is equality
  Expected: "$0.02/second"
  Received: "¥0.144/second"
  ```
- **a quantity measured by its own unit > keeps every meter on its own line, ne** — 其它期望不符（源码改动未同步测试）
  ```
  ver summed into one number
  AssertionError: expected [ '12m 30s · ¥0.144/second', …(1) ] to deeply equal [ '12m 30s · $0.02/second', …(1) ]
  - Expected
  + Received
  ```
- **a quantity measured by its own unit > draws a call-only group with its dura** — 期望值漂移（源码已改：文案/默认值）
  ```
  tion and rate instead of claiming nothing was spent
  AssertionError: expected '<ul class="flex flex-col gap-2.5"><li…' to contain '$0.02/second'
  Expected: "$0.02/second"
  Received: "<ul class="flex flex-col gap-2.5"><li class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 tex
  ```

### `src/components/UsageBudget.test.ts`（1）

- **usage budget and prices cards > show the cap, its warning state, and the pr** — 期望值漂移（源码已改：文案/默认值）
  ```
  ice list only with their entitlements
  AssertionError: expected '<div class="rounded-xl bg-card p-4 ma…' to contain '$42.50 of $50.00 (85%)'
  Expected: "$42.50 of $50.00 (85%)"
  Received: "<div class="rounded-xl bg-card p-4 max-md:rounded-2xl in-data-[settings-look=simple]:rounded-[12px] in-data-
  ```

### `src/components/UsageSection.test.ts`（2）

- **what the usage page shows for unpriced and unmeasured turns > shows a pric** — 期望值漂移（源码已改：文案/默认值）
  ```
  ed group's cost, with ~ when the figure came from a price list
  AssertionError: expected '<ul class="flex flex-col gap-2.5"><li…' to contain '~$0.45'
  Expected: "~$0.45"
  Received: "<ul class="flex flex-col gap-2.5"><li class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 tex
  ```
- **what the usage page shows for unpriced and unmeasured turns > names a cost** — i18n 镜像缺键/多键
  ```
  as missing rather than $0 when the run reported no tokens
  AssertionError: expected '¥3.21' to be '$0.45' // Object.is equality
  Expected: "$0.45"
  Received: "¥3.21"
  ```

### `src/components/VoiceSettings.test.ts`（1）

- **VoiceSettings > lays the six voice services out in two rows** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected [ 'ElevenLabs', 'Fish Audio', …(5) ] to deeply equal [ 'ElevenLabs', 'Fish Audio', …(4) ]
  - Expected
  + Received
  @@ -2,7 +2,8 @@
  ```

### `src/components/whats-new/WhatsNewPopup.test.ts`（1）

- **the What's new popup > Get Pro opens the buy flow; See the new ** — 品牌域名（.com.cn ↔ .vip）
  ```
  Cloud and Start a Team open the Cloud website with the slide's tag; each ends it
  AssertionError: expected "vi.fn()" to be called with arguments: [ Array(1) ]
  Received:
  1st vi.fn() call:
  ```

### `src/components/widget/WidgetMessage.test.ts`（1）

- **drawing a widget > keeps a remote image behind a click, as a bot's** — 品牌域名（.com.cn ↔ .vip）
  ```
  Markdown does, then draws it lazily with no referrer
  AssertionError: expected 'https://mengbot.com.cn/og.png' to be 'https://mengbot.com.cn/og.png' // Object.is equality
  Expected: "https://mengbot.com.cn/og.png"
  Received: "https://mengbot.com.cn/og.png"
  ```

### `src/components/WorkspacesSection.test.ts`（1）

- **workspaces section > lists workspaces with their state, this month's ** — 期望值漂移（源码已改：文案/默认值）
  ```
  cost and billable, and the actions that fit
  AssertionError: expected '<div class="flex flex-col"><div class…' to contain '$3.50'
  Expected: "$3.50"
  Received: "<div class="flex flex-col"><div class="grid grid-cols-[1fr_auto_auto_auto] gap-x-5 border-b border-hairline/
  ```

### `src/lib/analytics-allowlist.test.ts`（1）

- **app, role and key lists > names a provider for every Settings key row** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected { openai: 'openai', …(22) } to deeply equal { openai: 'openai', …(24) }
  - Expected
  + Received
  @@ -7,21 +7,19 @@
  ```

### `src/lib/boat-offer.test.ts`（1）

- **the MengBot website offer > goes to the official site and writes to our support add** — 品牌域名（.com.cn ↔ .vip）
  ```
  ress, with no end date
  AssertionError: expected 'https://mengbot.com.cn' to be 'https://www.mengbot.com.cn' // Object.is equality
  Expected: "https://www.mengbot.com.cn"
  Received: "https://mengbot.com.cn"
  ```

### `src/lib/color-utilities.test.ts`（1）

- **colour utilities > only names colour tokens the theme defines** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected [ …(8) ] to deeply equal []
  - Expected
  + Received
  - []
  ```

### `src/lib/crisp-rendering.test.ts`（1）

- **crisp rendering > uses greyscale font smoothing** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected '\r\n    overscroll-behavior-y: none;\…' to match /-webkit-font-smoothing:\s*antialiased/
  - Expected:
  /-webkit-font-smoothing:\s*antialiased/
  + Received:
  ```

### `src/lib/fonts.test.ts`（1）

- **fonts > leads every skin with the bundled Geist face, except the paper skins and Pop** — 期望值漂移（源码已改：文案/默认值）
  ```
  AssertionError: ukiyoe: expected '"Yu Mincho"' to be '"Geist Variable"' // Object.is equality
  Expected: ""Geist Variable""
  Received: ""Yu Mincho""
  ❯ src/lib/fonts.test.ts:46:32
  ```

### `src/lib/glass-surface.test.ts`（1）

- **glass surface > lives outside every skin block, and every skin still defines the** — 其它期望不符（源码改动未同步测试）
  ```
  tokens it reads
  AssertionError: expected [ …(12) ] to have a length of 11 but got 12
  - Expected
  + Received
  ```

### `src/lib/language-preference.test.ts`（1）

- **a fresh install's language > is Chinese first, English on an English syste** — 期望值漂移（源码已改：文案/默认值）
  ```
  m, zh-tw on a traditional Chinese one
  AssertionError: expected 'zh' to be 'en' // Object.is equality
  Expected: "en"
  Received: "zh"
  ```

### `src/lib/thread-refs.test.ts`（1）

- **canonical thread links > copies and parses one spelling, and rejects near-misses** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected { …(2) } to be null
  - Expected:
  null
  + Received:
  ```

### `src/lib/zh-hardcoded.test.ts`（1）

- **localize > leaves Chinese, unknown and empty text alone** — locale 漂移（期望英文/实返中文）
  ```
  AssertionError: expected '商城' to be '应用' // Object.is equality
  Expected: "应用"
  Received: "商城"
  ❯ src/lib/zh-hardcoded.test.ts:31:36
  ```

### `src/locales/vocabulary.test.ts`（3）

- **one name per thing > English copy uses MengBot Cloud, the Cloud, Cloud desktop,** — 其它期望不符（源码改动未同步测试）
  ```
  This computer and Plan page
  AssertionError: expected [ …(15) ] to deeply equal []
  - Expected
  + Received
  ```
- **one name per thing > translations never show MB, T3 or an old name for MengBot ** — 其它期望不符（源码改动未同步测试）
  ```
  Cloud, keep its name as it is, and say Boat only where the English does
  AssertionError: expected [ 'de: chat.activity.sizeMb', …(131) ] to deeply equal []
  - Expected
  + Received
  ```
- **one name per thing > hard-coded strings in src, server, electron and shared use** — 其它期望不符（源码改动未同步测试）
  ```
  the same words
  AssertionError: expected [ …(57) ] to deeply equal []
  - Expected
  + Received
  ```

### `src/state/data-sheets.test.ts`（1）

- **data sheets in the store > tell the panel, not the app, when the route refuses** — 其它期望不符（源码改动未同步测试）
  ```
  AssertionError: expected "vi.fn()" to be called with arguments: [ 'Not Found' ]
  Received:
  1st vi.fn() call:
  [
  ```

