<p align="center">
  <img src="public/app-icon-512.png" width="64" alt="MengBot 应用图标" />
</p>

<h1 align="center">MengBot · 你的开源 AI 机器人团队</h1>

<p align="center"><strong>一个人干不完的活，交给一支机器人团队。</strong><br />不是另一个聊天框：有岗位、有记忆、会动手的开源 AI 团队工作台。</p>

<p align="center">
  <a href="https://github.com/EternalNight996/mengbot/stargazers"><img src="https://img.shields.io/github/stars/EternalNight996/mengbot?style=flat-square&amp;label=stars&amp;color=7C5CFF" alt="GitHub stars" /></a>
  <a href="https://github.com/EternalNight996/mengbot/releases/latest"><img src="https://img.shields.io/github/v/release/EternalNight996/mengbot?style=flat-square&amp;label=release&amp;color=22D3EE" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-34D399?style=flat-square" alt="License: Apache-2.0" /></a>
  <a href="https://www.mengbot.com.cn/"><img src="https://img.shields.io/badge/website-mengbot.com.cn-F59E0B?style=flat-square" alt="Website" /></a>
  <a href="https://docs.mengbot.com.cn/docs"><img src="https://img.shields.io/badge/docs-Read%20the%20docs-60A5FA?style=flat-square" alt="Documentation" /></a>
</p>

<p align="center">
  <img src="assets/readme/hero-zh.png" width="100%" alt="MengBot 原创品牌视觉：一个人干不完的活，交给一支机器人团队。鹿标居中，指挥官、研究、工程师、客服、运营五个角色环绕。" />
</p>

<p align="center"><sub>原创品牌视觉，不是产品截图——真实界面往下看。</sub></p>

<p align="center"><a href="https://github.com/EternalNight996/mengbot/releases/latest"><strong>下载最新版</strong></a>（当前公开 Windows x64） · <a href="https://docs.mengbot.com.cn/docs"><strong>阅读文档</strong></a> · <a href="https://www.mengbot.com.cn/"><strong>官网</strong></a> · <a href="#quick-start"><strong>源码 / Docker</strong></a> · <a href="README.en.md"><strong>English</strong></a></p>

## 🖥️ 实机截图 · See it running

**先别读介绍，先看它真的长什么样。** 以下六张都是从真实构建产物采集的界面截图，演示数据与版本口径见每张图注及 gallery 末尾。点击可看 1600×900 原图。

<p align="center">
  <a href="assets/readme/screenshots/team-chat.png"><img src="assets/readme/screenshots/team-chat.png" width="100%" alt="实机界面截图（演示对话）：MengBot「新品发布作战室」团队群聊简洁模式，左侧五个角色标识，右侧为演示工作区种子对白，非真实模型输出。" /></a>
</p>

<p align="center"><sub><strong>实机界面 · 演示对话（演示工作区种子对白，非真实模型输出）</strong>　团队群聊简洁模式：一句发布任务，五个岗位角色围绕它排列；谁负责什么，界面布局一眼看清。</sub></p>

<p align="center">
  <a href="assets/readme/screenshots/team-room-advanced.png"><img src="assets/readme/screenshots/team-room-advanced.png" width="100%" alt="实机界面截图（演示对话）：MengBot 团队群聊高级模式，侧栏显示小梦指挥官、阿码工程师、小满运营、知夏客服、明理研究员及工具区，顶部有本周目标条；对白为演示工作区种子内容，非真实模型输出。" /></a>
</p>

<p align="center"><sub><strong>实机界面 · 演示对话（演示工作区种子对白，非真实模型输出）</strong>　团队群聊高级模式：同一间作战室切到高级视图，侧栏常驻岗位角色与工具区，顶部钉住本周目标。</sub></p>

| 模型路由 · 聚合 + 自配 | 自配模型 · 统一注册表 |
|:--:|:--:|
| <a href="assets/readme/screenshots/model-routing.png"><img src="assets/readme/screenshots/model-routing.png" width="100%" alt="开发构建实机截图：设置中的 AI 首页，显示自配模型入口，以及按能力区分、标有固定模型标签的七类能力卡；来源含 MengBot 聚合与自配模型，底部有演示工作区标记。" /></a> | <a href="assets/readme/screenshots/self-models.png"><img src="assets/readme/screenshots/self-models.png" width="100%" alt="开发构建实机截图：自配模型统一注册表只读总览，顶部按七类显示计数，下方列出模型来源、适配器类型与演示就绪状态。" /></a> |
| <sub><strong>🧪 开发构建 · 模型路由</strong>（下个版本能力）<br />自配入口 + 七类能力卡，各卡展示固定模型，来源含 MengBot 聚合与自配模型；演示配置不代表真实可用性或计费。</sub> | <sub><strong>🧪 开发构建 · 自配模型注册表</strong>（下个版本能力）<br />一屏总览模型、来源、类型与就绪原因；演示目录不代表真实可用型号。</sub> |

| 声音路由 · 说 / 听 / 通话各自生效 | 朗读模型 · 自动适配或固定选择 |
|:--:|:--:|
| <a href="assets/readme/screenshots/voice-settings.png"><img src="assets/readme/screenshots/voice-settings.png" width="100%" alt="开发构建实机截图：AI 声音详情页的当前生效区域，朗读合成、语音输入转写、实时通话三行独立显示模型、来源与演示就绪状态。" /></a> | <a href="assets/readme/screenshots/voice-pricing.png"><img src="assets/readme/screenshots/voice-pricing.png" width="100%" alt="开发构建实机截图：朗读合成详情页上半部，可选择自动适配或固定模型，演示列表包含不同来源与计费方式的语音模型。" /></a> |
| <sub><strong>🧪 开发构建 · 当前生效的声音路由</strong>（下个版本能力）<br />TTS、ASR、Realtime 三行独立就绪；演示配置不代表真实供应商可用性。</sub> | <sub><strong>🧪 开发构建 · TTS 模型与计费方式</strong>（下个版本能力）<br />自动适配或固定一个模型，不同来源同屏可选；演示价格不是供应商报价。</sub> |

<p><sub><strong>截图口径：</strong>六张全部由<strong>当前工作区开发构建的真实 dist 前端 + 真实 dist-server</strong>（真实构建产物）在隔离演示工作区经无头浏览器实际点击采集；<strong>不是对公开 <code>v0.1.36-beta.14</code> 安装包的实测</strong>。<br /><strong>前两张</strong>只展示真实 UI 渲染的已提交基线团队界面（简洁 / 高级模式）+ 脚本注入的演示对白：角色、对话历史是演示工作区种子数据，<strong>不证明真实多 Agent 接活、工具执行或模型回报，不是真实模型输出</strong>。<br /><strong>后四张</strong>（model-routing、self-models、voice-settings、voice-pricing）来自同一开发构建，展示下个版本已开发能力；模型目录、价格 / 就绪状态等均为演示数据（本地 stub），不是实际模型生成或计费，未调用真实付费模型；型号 / 价格不是供应商报价或可用性承诺，公开 beta.14 不包含这些能力，界面细节以正式发布为准。<br /><strong>图底部「演示工作区 · 演示数据」标识</strong>是截图外加的说明标签，不是产品 UI 或按钮。</sub></p>

### 哪张是实机，哪张是示意？

| 证据类型 | 对应文件 | 它是什么 · 不是什么 |
|:--|:--|:--|
| **原创品牌视觉** | `hero-zh.png`、`hero-en.png`、`social-preview.png` | 品牌主视觉，**不是产品截图**，没有产品指标。 |
| **团队实机截图** | `team-chat.png`、`team-room-advanced.png` | 真实 UI 渲染的已提交基线团队界面（简洁 / 高级模式）+ 演示工作区种子对白；只展示界面视图，不是真实模型输出，也不证明真实协作效果。 |
| **开发构建实机** | `model-routing.png`、`self-models.png`、`voice-settings.png`、`voice-pricing.png` | 来自当前工作区开发构建的真实构建产物（dist 前端 + dist-server），真实开发界面展示下个版本已开发能力；模型目录、价格、就绪状态等均为演示数据，**公开 `v0.1.36-beta.14` 不包含**。 |
| **结构与流程示意** | `architecture.png`、`workflow.png` | 解释产品分层与协作方式，**不是实机录屏，也不是性能证明**。 |

**一句话：品牌图负责让人记住，实机图只证明真实界面能呈现这些视图；对话与工具效果仍需真实录屏，这些截图不构成性能或协作效果证明。**

## ⚡ 不是另一个聊天框。是能接活的团队。

**你缺的可能不是更聪明的回答，而是把事做完的人手。**

模型已经会写、会看、会调用工具。真正拖住一个人的，是窗口之间不交接、上下文每次重讲、进度要自己追、收尾还是你。

- **工具很多，编制没有。** 会写代码、会查资料、会画图的窗口各干各的，不会自动组成一支队伍。
- **答案来得快，交付仍然慢。** 真正的工作包含执行、接力、检查、返工与验收，不只是一段像样的文字。
- **想放手，又不想闭眼。** 你希望它真能动手，也希望知道它用什么模型、能碰哪些文件、何时停下来问你。

MengBot 把「团队」做进产品：**每个 bot 有岗位、记忆、工具和工位。** 你给目标与验收标准；机器人可以派活、咨询、接力、返工，再带着验收回执回来。**你负责验收，不必再做人肉消息总线。**

## 🧩 你能得到什么

| 你真正想要的 | MengBot 的答案 |
|:--|:--|
| **一支有岗位的团队**<br>不是一排相同的对话框。 | 每个 bot 有角色、记忆、工具与工位。通过 `coordinate_bots`，机器人可以把活派给 **1–4 名队友**，咨询、接力、要求返工，并带回验收回执；最终由你验收。 |
| **真的会动手**<br>交付物，不是操作建议。 | 在授权范围内读写文件、运行终端、操作浏览器、调用已配置工具。执行后端可选本机、隔离 VM、云桌面或 VPS 容器，取决于引擎、模型与授权；本地电脑控制默认关闭，并非所有模型支持。 |
| **模型你做主**<br>不把工作流焊死在一个模型上。 | `mb:` 走 MengBot 聚合，`own:` 自带账号、密钥或端点；支持 `auto` 自动与 `fixed` 固定路由。实际可用实例取决于安装的引擎、登录状态、密钥与配额。 |
| **有记忆的本地工作区** | 岗位、会话、附件、记忆（`MEMORY.md`）与 workspace 默认保存在本地，让队友成为长期同事，而不是每次从零介绍自己的一次性对话。 |
| **会长大的工具箱** | 通过 Composio 授权接入 Gmail、GitHub、Slack、Notion 等连接器，也支持 MCP、技能与按 bot 配置的工具权限。仓库实际内置 **4 个 skills**，市场另有可选模板；自托管需自备 Composio Key 或使用自己的集成。 |
| **会自己开工的活** | 例程支持一次、固定间隔、工作日，支持启动补跑；Webhook 把外部事件接进来。桌面本地例程关机后不会在本地继续，只有可选、独立的 My Cloud 能在电脑离线时接着跑。 |
| **敢放手，也收得回** | 审批档位 `ask` / `edits` / `auto` / `full` / `custom`，逐项审批、为每个 bot 设置工具白名单，或中途接管。**源码默认档位是 `full`，不是最严档**；按任务收紧它。 |

## 📊 同台对比：把 MengBot 和同类产品摆在一起

先说公道话：**OpenClaw** 强在自托管个人助手、聊天 App 入口，以及可接入多 provider 的语音能力（含提供全双工电话的官方 Voice Call 插件）；**Claude Cowork** 胜在 Claude 内的低门槛知识工作体验；**Manus** 强在直接交付通用成果与 Studio 本机执行；**CrewAI** 适合工程团队写代码定制生产级多 Agent 流程。

**MengBot 的赌注更集中：把「现成的团队工作台 × 多岗位持久队友 × 能选模型与数据边界 × 中文优先」放进一个开源桌面成品。**

| 维度 | MengBot | [OpenClaw](https://docs.openclaw.ai/concepts/multi-agent.md) | [Claude Cowork](https://claude.com/product/cowork) | [Manus](https://manus.im/docs/features/desktop.md) | [CrewAI](https://github.com/crewAIInc/crewAI) |
|:--|:--|:--|:--|:--|:--|
| **定位** | 开源、中文优先、本地优先的成品 AI 团队桌面工作台（Electron）+ 可自托管。 | 自托管个人 AI 助手 / 网关，从聊天 App 接入；有 Web、菜单栏与移动 nodes。 | Claude 内的 agentic 知识工作能力；统一 Claude 体验中与 Chat 融合（Pro / Max / Ultra 默认；Team / Enterprise 需管理员开启，部分组织仍是独立 Legacy 入口）；桌面 / Web / 移动 / Chrome。 | 云托管通用自主 Agent + Studio 桌面端，可本机执行。 | Python 多 Agent 编排开发框架（Crews + Flows），另有商业产品 AMP。 |
| **开源 / 许可** | 主程序 **Apache-2.0**。 | **MIT**。 | 闭源商业。 | 闭源商业。 | 核心 **MIT**；商业 AMP 另计。 |
| **部署与数据** | Electron 桌面 + 自托管 + 本地优先；调外部模型或连接器时数据会出机。 | 自托管在自己的电脑 / 服务器，状态本地；模型可选云端或本地。 | 统一体验下 Pro / Max / Ultra 任务固定运行在 Anthropic 云端隔离环境，官方无可选运行位置设置；Team / Enterprise Legacy 可由管理员选云端或成员电脑本地会话；Enterprise HIPAA 配置可 local mode；不可自托管。 | 默认云沙箱；Studio 可选 Work locally 在本机执行；不可自托管。 | 开源库跑在自有 Python / 基础设施；AMP 可云、VPC 或自有设施。 |
| **多角色持久团队** | ✅ 多岗位持久 bot，各有角色 / 指令 / 模型 / 记忆 / 工具 / 工作目录；群组 / 部门 / 团队；可派活给 1–4 名队友、咨询、接力、返工并带回验收回执，验收由你把关。 | ✅ 原生多 Agent + Team preset：coordinator / researcher / writer / reviewer 各有 workspace / identity / memory；协调员分派有边界的任务、检查产物并汇总；子代理把结果回传请求者审阅，团队预设中专家向协调员交回产物与证据。默认单 Agent，需创建团队；返工 / 验收回执未查证为正式产物。 | ◐ 子代理拆解 / 并行工作流 + Projects 的文件 / 指令 / 记忆；不是多个独立岗位的持久 bot 团队。 | ◐ Parallel Tasks 可拆并行任务、下发修改、收结果，Wide Research 多 Agent 并行，另有 Projects；核心是任务编排，不是固定角色 bot。 | ✅ 框架内角色化 Crews + 层级 manager 委派；可持久化的统一 Memory 需显式启用（如 `Crew(memory=True)` 或传入 Memory 实例）并配置 embedder，非默认开箱即启。需要开发配置；开源库官方文档范围内未见现成交互式岗位工位 / 验收回执流程，商业 AMP 是否提供本次未查证。 |
| **真实操作** | ✅ 受支持引擎可读写本地文件、跑终端、操作浏览器、授权 computer use；执行位置可选本机 / 隔离 VM / 云桌面 / VPS。依引擎、模型与授权，本机控制默认关。 | ✅ 原生文件、exec、浏览器、sandbox；workspace 默认是 cwd 而非硬沙箱，需自行配置 sandbox。 | ✅ 本地文件夹、内置浏览器与 computer use 需打开 Claude Desktop 并保持连接；Claude in Chrome 可独立工作，官方称桌面 App 关闭仍可用。computer use 仅 macOS / Windows（不支持 Linux）；Pro / Max / Ultra 可用，Team / Enterprise 为 beta、需管理员开启，部分组织没有。另有隔离环境内 code / shell。 | ✅ Studio 可操作本机文件 / 终端 / 硬件 + Computer Use；另有云沙箱、云浏览器、Browser Operator。 | ◐ 靠工具集成：文件读写、E2B / Daytona 沙箱、Stagehand 等浏览器工具；官方文档未提供第一方桌面 computer-use，执行由工具集成承担（本次未查证到第一方桌面成品）。 |
| **多模型 / BYO** | ✅ 可自带 CLI 登录、API Key、OpenAI 兼容或本地端点，也可选 MengBot 聚合；`auto` / `fixed` 路由。 | ✅ 多 providers、OAuth、OpenAI / Anthropic 兼容、Ollama、vLLM 等；自备账号。 | ◐ 官方只见 Claude 模型与组织默认；BYOK 或第三方非 Claude 模型**未查证**。 | ✅ 内置模型扣 credits；Manus Flex（beta）BYOK 仅替换运行 Agent 的主推理模型：OpenAI / Anthropic / Google AI Studio / xAI / Meta / OpenRouter / Fireworks / Modal，该模型用量由供应商计费。仍需 Manus 账号与 credits：内置媒体模型（图 / 视频 / 音频 / 3D）、Cloud Computer、Web App 托管等继续扣 credits；Flex 不替代 credits，第三方模型质量与限流不保证。 | ✅ 原生 OpenAI、Anthropic、Gemini、Azure、Bedrock、Snowflake Cortex 等，其余经 LiteLLM；自备 Key。 |
| **语音** | ✅ 公开基线：多引擎朗读、语音消息、实时通话基础（部分适配需配置，豆包未接）。<br>🧪 下一版本已开发待发布：独立 TTS / ASR 槽，朗读 / 转写 / 通话的统一 MengBot 路由与更多自配语音适配。 | ✅ TTS 多 provider、STT、Talk 连续实时语音；提供全双工电话能力的官方 Voice Call 插件（经 Twilio / Telnyx / Plivo 等第三方语音账号，需 webhook / 配置）。 | ◐ 统一 Claude 体验有第一方双向语音模式；Legacy Cowork 入口只保证听写；独立 TTS / ASR 槽**未查证**。 | ◐ TTS 输出、STT、会议实时转写、语音指令；全双工实时通话**未查证**。 | **未查证**原生 TTS / ASR / Realtime；语音音频需外部 adapter / 工具。 |
| **最适合** | 想立刻用现成 GUI 成品团队、中文优先、希望自带模型账号并重视本地数据的人与小团队；开发者也能改开源。 | 开发者 / power user，想从 Telegram、Slack 等聊天入口驱动自己的硬件或助手，并愿意做配置。 | 已付费使用 Claude 的知识工作者 / 团队，想用低代码成品代理做研究、文档等知识工作。 | 想直接交付通用成果、少管理 Agent，接受云与 credits，并可在需要时 BYO 的人。 | 想自己写代码定制生产级多 Agent 流程的 AI 工程师团队。 |

<p><sub><strong>符号口径：</strong>✅ = 官方文档明确的原生 / 一等能力；◐ = 部分支持，或需要配置 / 插件 / 特定套餐；<strong>未查证 = 本次调研未从官方文档确认，不等于不支持</strong>。🧪 只标注 MengBot 已开发完成、待下个版本发布的能力，不是公开包现有功能。<br /><strong>仅作定性对照，不是独立跑分或排名</strong>；信息截至 2026-12-20，官方文档可能更新，竞品优势也如实列出。</sub></p>

<p><sub><strong>相邻品类小注 · Dify：</strong>工作流型 Agent 平台，自有沙箱，TTS / STT 为可选能力，实时双向通话未查证。源码公开，但采用附带多租户 / LOGO 条件的修改版 Apache 2.0，<strong>并非纯 OSI 许可</strong>；与上表同形态成品不在同一赛道。详见 <a href="https://github.com/langgenius/dify/blob/main/LICENSE">Dify LICENSE</a>。</sub></p>

### 一眼选型：你更像哪一种？

- **「我要现成 GUI，还要握住模型账号与本地数据」** → MengBot 最贴近：开源成品工作台，`mb:` / `own:` 任选，Apache-2.0。
- **「我要从 Telegram / Slack 驱动自己的硬件或个人助手」** → 看 OpenClaw：自托管网关与聊天入口，也有官方 Voice Call 插件可接第三方语音账号。
- **「我已经为 Claude 付费，主要做研究与文档」** → Cowork 更低门槛；但它是闭源商业产品，不能自托管。
- **「我只想拿到结果，不想管理 Agent」** → Manus 的云托管 + Studio 更直接；接受 credits 与云优先即可。
- **「我是工程团队，要写代码定制生产流程」** → CrewAI（或相邻的工作流平台 Dify）更对路；MengBot 不替代你的编排框架。

### 什么时候别选 MengBot？

- **你只想问两句就关掉。** 普通聊天助手更轻；MengBot 的价值在把一件多步骤的活交出去并验收。
- **你要求所有数据绝不离开设备。** 本地优先不等于全离线：调用外部模型、连接器或云服务时，必要数据会出机。
- **你今天就要 macOS / Linux 公开安装包。** 当前公开附件只有 Windows x64；其他平台可用源码或 Docker，或等后续发布。
- **你需要现成的全双工电话能力并愿意接入第三方语音账号。** OpenClaw 官方 Voice Call 插件更合适；MengBot 的独立声音槽与更多自配语音适配仍在下一版本路上。
- **你要完全无人值守。** 桌面本地例程关机停止，验收也需要你把关；可选 My Cloud 是独立服务，不是桌面端免费附赠。

<details>
<summary><strong>官方来源与调研日期（截至 2026-12-20）</strong></summary>

- **OpenClaw：** [Multi-agent](https://docs.openclaw.ai/concepts/multi-agent.md) · [TTS](https://docs.openclaw.ai/tools/tts.md) · [Voice Call](https://docs.openclaw.ai/plugins/voice-call.md) · [Features](https://docs.openclaw.ai/concepts/features.md)
- **Claude Cowork：** [Product](https://claude.com/product/cowork) · [Get started](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork) · [Unified experience](https://claude.com/docs/cowork/overview) · [Surfaces & requirements](https://claude.com/docs/cowork/surfaces.md) · [Team & Enterprise Legacy](https://claude.com/docs/cowork/team-enterprise-legacy.md) · [HIPAA setup](https://claude.com/docs/cowork/hipaa-setup.md) · [Default model for your org](https://support.claude.com/en/articles/15330088) · [Using voice mode](https://support.claude.com/en/articles/11101966-using-voice-mode)
- **Manus：** [Desktop](https://manus.im/docs/features/desktop.md) · [Manus Flex](https://manus.im/docs/models/manus-flex.md) · [Parallel Tasks](https://manus.im/docs/features/parallel-tasks.md) · [Multi-modal](https://manus.im/docs/features/multi-modal.md)
- **CrewAI：** [Repository](https://github.com/crewAIInc/crewAI) · [Processes](https://docs.crewai.com/edge/en/concepts/processes.md) · [LLMs](https://docs.crewai.com/edge/en/concepts/llms.md) · [Memory](https://docs.crewai.com/en/concepts/memory.md) · [E2B sandbox tools](https://docs.crewai.com/edge/en/tools/ai-ml/e2bsandboxtools.md) · [Daytona sandbox tools](https://docs.crewai.com/edge/en/tools/ai-ml/daytona.md) · [Stagehand tool](https://docs.crewai.com/edge/en/tools/web-scraping/stagehandtool.md)
- **Dify：** [New Agent overview](https://docs.dify.ai/en/cloud/use-dify/build/new-agent/overview.md) · [Additional features](https://docs.dify.ai/en/cloud/use-dify/build/additional-features.md) · [LICENSE](https://github.com/langgenius/dify/blob/main/LICENSE)

</details>

## 🚦 功能进度：不把「在做」说成「已上线」

三种状态分开写：**✅ 已发布可用**、**🧪 已开发完成待发布**、**🗓 规划 / 探索中**。判断现在能不能用，只认第一栏。

### ✅ 已发布可用（公开 `v0.1.36-beta.14` / 已提交基线）

| 能力 | 你能得到什么 · 必要边界 |
|:--|:--|
| **多岗位 bot 与群组团队** | 每个 bot 可有独立的角色、指令、模型、记忆、工具与工作目录；支持群组 / 部门 / 团队，不是同一个助手换皮。 |
| **`coordinate_bots` 团队协作** | 一个 bot 可把活派给 1–4 名队友，咨询、接力、要求返工，并带回验收回执；最终由你验收。 |
| **真实操作电脑** | 受支持引擎可读写文件、运行终端、操作浏览器、调用已授权工具；可选本机 / 隔离 VM / 云桌面 / VPS。依引擎、模型与授权而变，本机电脑控制默认关闭。 |
| **多模型自带与统一路由** | 自带 CLI 登录、API Key、OpenAI 兼容或本地端点，也可用 MengBot 聚合；支持 `auto` / `fixed`。实例可用性取决于安装、登录、Key 与配额。 |
| **多引擎语音基础** | 公开基线支持多引擎朗读、语音消息与实时通话基础；部分适配需配置，豆包尚未接入。独立 TTS / ASR 槽属于下一版本，见 🧪。 |
| **聊天里生成图片与短视频** | 在对话里直接生成图片、短视频；需先配置可用模型与服务，不是免费无限量，也不保证所有模型都支持。 |
| **本地优先记忆与备份** | `MEMORY.md`、workspace 与数据目录本地优先，支持加密导出备份。调用外部模型或连接器时，相关数据仍会出机。 |
| **用量、token 与耗时 trace** | 本机查看用量、token、耗时 trace 与检查器，知道一次任务消耗在哪里。 |
| **Composio 应用连接器** | Gmail、GitHub、Slack、Notion 等通过 Composio 授权，可配置每个 bot 的工具权限；自托管需自备 Key 或使用自己的集成。 |
| **MCP、技能与模板市场** | 接入 MCP、技能与市场模板；仓库实际内置 4 个 skills，市场提供可选模板，不等于开箱即接所有应用。 |
| **例程、启动补跑与 Webhook** | 例程支持一次 / 间隔 / 工作日，支持启动补跑；Webhook 接外部事件。桌面本地例程关机停止，仅可选独立 My Cloud 能在电脑离线时继续。 |
| **审批档位与权限** | `ask` / `edits` / `auto` / `full` / `custom`，支持逐项审批、每 bot 工具白名单与接管。源码默认 `full`，不是最严档，请按任务收紧。 |
| **中文优先，16 种界面语言** | 默认简体中文，附 15 套语言包；中文优先，不是中文限定。 |
| **Electron 桌面 + Docker 自托管 + 可选 Cloud** | 本地桌面成品，也可用 Docker 把服务端放在自己的服务器或 NAS；可选 Cloud 是独立服务，不是桌面自带的免费功能。 |
| **公开 Windows x64 安装包** | 最新公开 `v0.1.36-beta.14` 提供 Windows x64 安装器与 zip；macOS / Linux 有打包配置，暂无公开预构建资产。 |

### 🧪 已开发完成，待随下一版本发布

> 以下六项已在当前开发构建验证，**不在公开 `v0.1.36-beta.14` 包内**；最终以正式 Release 说明与安装后的实际界面为准。

| 能力 | 已完成什么 |
|:--|:--|
| **自配模型显式类型** | 通用 OpenAI 兼容 API 实例的每个模型可声明 `chat` / `realtime`；只有实际支持的类型可选。模型误标不会被当成聊天模型，自动默认与回落只选择 `chat`。 |
| **统一自配模型注册表** | 一屏按七类查看全部自配模型、来源、就绪状态与原因，只读脱敏。不是任意模型任改七类：专用图像 / 视频 / TTS / ASR 仍走专用适配器。 |
| **TTS、ASR 独立配置槽** | 总算七槽：Chat / Image / Video / TTS / ASR / Realtime / Judge。旧 voice 配置自动兼容迁移，改朗读不再影响转写。 |
| **说、听、通话统一路由** | 朗读、语音输入、实时通话统一 MengBot 路由；显式自配优先，本机语音不会被云端强制接管；固定模型不可用时明确报错；并扩展更多自配语音适配。 |
| **视频生成原生播放与来源落库** | 聊天里生成的视频自动使用原生播放器；实际生成模型与来源写入附件 / 用量记录，不冒充历史设置。 |
| **MengBot 官方账号实扣定时校准** | 用量页可切换「MengBot 实扣 / 本机记录」；账号维度实扣与本地估算分账、不混加；只读校准，不回写本机账本。 |

### 🗓 规划 / 探索中 · 方向不是承诺

> 下面方向有真实工程依据，但**没有日期承诺，可能调整，也不代表一定进入某个版本**。其中两项 Direction 来自产品负责人（owner）已批准的设计方向（未进入版本排期）；其余为 Exploring / Ongoing，不是已排期 backlog。

| 阶段 | 方向 | 目前的边界 / 状态 |
|:--|:--|:--|
| **Direction · 产品方向（已批准设计讨论，未进入版本排期）** | 通用自配 OpenAI 兼容端点的协议扩展 | 当前开发构建仅 `chat` / `realtime` 可执行（公开 `v0.1.36-beta.14` 尚无此显式类型）；其他类型必须先有适配器，不能只加标签。 |
| **Direction · 产品方向（已批准设计讨论，未进入版本排期）** | 角色音色元数据升级 | 让新 TTS / 通话模型支持的新音色可按模型动态进入角色选择；现通话音色表仍部分静态。 |
| **Exploring · 探索** | 把已安装桌面客户端作为引擎 | 例如 DSH Desktop；设计待评审，不承诺接入。 |
| **Exploring · 探索** | 更多国产图片模型原生适配 | 通义万相、即梦、混元等为候选；也可走聚合。 |
| **Exploring · 探索** | 补齐更多国内实时语音适配 | MiniMax、讯飞等需端点模型；豆包尚未接入。 |
| **Exploring · 探索** | 评估更多云电脑 / 云手机后端 | 自建优先，评估中。 |
| **Ongoing · 持续** | 本地化、多语言、真实示例与文档 | 持续补全，让更多人和更多任务能顺利上手。 |

**把底牌分开亮：** ✅ 是今天能装上的，🧪 是已做好、等正式发版的，🗓 是还在路上的。三者不混写，是对 README 最基本的诚实。

## 🎛️ 模型自由，声音也自由

**模型应该是可替换的零件，不是绑死整套工作流的订阅。**

| 路线 | 你怎么用 |
|:--|:--|
| **`mb:` MengBot 聚合** | 通过 MengBot 聚合服务调用模型，少自己配一圈密钥；可用模型、额度与计费以官网和控制台为准。 |
| **`own:` 自带** | 用你自己的账号、密钥、本地端点或 OpenAI 兼容端点；模型与额度自己选，凭证与账单自己管。 |

公开基线已支持自带多模型账号并统一解析：`auto` 自动选路，`fixed` 固定选择。可接入实例包括 Claude、Codex、Cursor、Grok、Kimi、Qwen、Gemini、Copilot、OpenCode、Pi、Mistral、DeepSeek 及 OpenAI 兼容端点等，具体取决于安装、登录、Key 与配额。

### 七个槽位，七次独立选择 🧪

下一版本把「语音只有一个开关」拆成七类能力，**各自选择模型**。这是已开发完成、待随下一版本发布的能力，不在公开 `v0.1.36-beta.14` 内：

| 槽位 | 负责什么 |
|:--|:--|
| **Chat · 对话** | 日常对话与任务执行 |
| **Image · 图像** | 图像生成 |
| **Video · 视频** | 视频生成 |
| **TTS · 朗读** | 把文字读出来 |
| **ASR · 语音输入** | 把你的话转成文字 |
| **Realtime · 实时通话** | 实时语音通话 |
| **Judge · 判断** | 给判断类调用单独选模型 |

写文案的模型，不必同时是朗读它的那个。**TTS、ASR、Realtime 是三个独立配置，不是「语音开 / 关」**；改朗读不再影响转写。自配模型也要显式声明类型：聊天归聊天，只有实际支持的类型可选，不会因为兼容同一种 API 方言就被误当聊天模型。

**先把费用和边界说清楚：** 图像、视频、朗读、语音输入与实时通话都需要配置相应服务，可能使用账号、密钥或额度并产生费用，不是免费无限量；是否开箱即用、能否离线取决于供应商与适配器，不能一概而论。

> **版本说明：** 七类独立槽位与自配模型显式类型为后续版本能力，当前公开 `v0.1.36-beta.14` 安装包不包含；请以最新 Release 说明与安装后的实际界面为准。

## 🗺️ 它怎么运转

下图是产品结构示意，**不是实机截图，也不代表图中每项能力都已包含在公开包内**；能不能用以下载到的最新版本与下方功能进度为准。

<p align="center">
  <img src="assets/readme/architecture.png" width="100%" alt="MengBot 架构图：用户或团队进入 MengBot 工作台，经过机器人团队工作区、模型路由层，到模型供应商；右侧标注本地优先数据目录、可选部署与安全边界。" />
</p>

主流程自上而下只有一条：

- **入口 → 工作台。** 图中列出的接入形态有 Desktop · Electron、Web、Browser · PWA 与自托管。Browser · PWA 指浏览器形态，不等于官方原生手机端；公开可用形态与附件以 Releases 和官网为准。
- **工作台 → 团队工作区。** 角色与工位、会话与群聊、任务与定时、记忆与工作区文件、技能 / 工具 / MCP、连接器，都是团队干活的地方，不只是聊天记录。
- **工作区 → 模型路由层。** MengBot 聚合、自配 OpenAI 兼容实例或专用适配器；七个槽位是 Chat、TTS、ASR、Realtime、Image、Video、Judge。
- **路由层 → 模型供应商。** 国内外主流模型，或通过 BYOK（自带密钥）使用你的账号与额度。右侧三张卡片是边界注释，不是数据流：本地优先数据目录、可选部署、安全边界（密钥留在服务端；权限与审批）。

### 本地优先，边界在哪

**本地优先 ≠ 绝不上云。** 它首先回答的是：你的工作数据默认放在哪。

| 默认保存在本地 `~/.mengbot/` | 什么时候会离开设备 |
|:--|:--|
| 配置、会话、附件 | 调用外部模型，需要把提示、上下文或附件作为输入发送时 |
| 记忆（`MEMORY.md`）、workspace 文件 | 模型、连接器或工具需要读取其中内容时，相应部分会随请求发往对应服务 |
| 岗位与工具设置 | 启用可选 My Cloud、云桌面或远端执行后端时，相关任务与数据交给该服务 |

数据目录在你手里；选择用哪个模型、开放哪些工具、何时批准或接管，也在你手里。

### 一次协作，五步走完

<p align="center">
  <img src="assets/readme/workflow.png" width="100%" alt="MengBot 五步工作流示意图：拆需求、分工、调用工具执行、接力与验收、产出与沉淀。" />
</p>

**拆需求 → 分工 → 调用工具执行 → 接力 / 验收 → 产出与沉淀。** 这是协作示意，不是实机录屏或性能承诺。机器人可以派活、咨询、接力、要求返工并带回验收回执；是否通过由你验收，不宣称自动互审。

| 步骤 | 在做什么 | 你保留的决定 |
|:--|:--|:--|
| **拆需求** | 把模糊目标变成可执行任务与交付标准。 | 目标、约束，以及什么算完成。 |
| **分工** | 机器人通过 `coordinate_bots` 把活派给 1–4 名队友。 | 确认分工是否符合预期，必要时调整工具范围。 |
| **调用工具执行** | 队友在授权范围内读写文件、运行命令、使用浏览器或调用工具。 | 需要审批的动作由你放行或拒绝。 |
| **接力 / 验收** | 交接进度与产出，验收把关；发现问题可以咨询队友或要求返工。 | 看证据，决定通过、退回返工还是接管。 |
| **产出与沉淀** | 交付结果与验收回执，相关记录留在工作区。 | 确认最终结果，把这次的经验留给下一次。 |

> 如果这种「你验收，它交付」的方式正是你想要的，[点个 Star](https://github.com/EternalNight996/mengbot/stargazers)，让更多独自扛活的人看见它。

## Quick Start

三条路：**直接下载**最快；**从源码运行**适合开发与改造；**Docker 自托管**适合放到服务器或 NAS。

| 你想做什么 | 选哪条路 | 先确认什么 |
|:--|:--|:--|
| 马上在 Windows 上使用 | **A · 直接下载** | 公开附件目前只有 Windows x64 |
| 读源码、改功能、参与开发 | **B · 从源码运行** | Node.js ≥ 24、pnpm 10.33.0、至少一个已登录的受支持智能体 CLI |
| 部署到自己的服务器或 NAS | **C · Docker 自托管** | 先 `docker build`，再 `docker compose up -d --build` |

### A · 直接下载

到 [GitHub Releases](https://github.com/EternalNight996/mengbot/releases/latest) 获取最新公开版。当前公开的预构建桌面附件是 **Windows x64 安装器与 zip**。

- **只从官方 Release 下载。** 安装包可能未签名，Windows 可能提示「未知发布者」；请确认来源是 `EternalNight996/mengbot` 再运行。
- **macOS 与 Linux：** 仓库包含对应打包配置，但当前公开 Release 暂无这两个平台的预构建附件；以 Releases 页实际资产为准。

### B · 从源码运行（开发者）

**准备：** Node.js ≥ 24、pnpm 10.33.0（`packageManager` 已锁定），以及至少一个已安装并登录的受支持智能体 CLI（如 Claude 或 Codex）。没有可用的智能体 CLI，源码即使能启动，也还不能真正和机器人聊天。

```bash
git clone https://github.com/EternalNight996/mengbot.git
cd mengbot
corepack enable
pnpm install --frozen-lockfile
```

然后在三个独立终端中、都在仓库根目录运行：

```bash
# 终端 1：本地服务端 → http://127.0.0.1:8799
pnpm dev:server
```

```bash
# 终端 2：前端（Vite）→ http://127.0.0.1:5199
pnpm dev
```

```bash
# 终端 3：Electron 桌面端
pnpm dev:desktop
```

第一次安装会下载 Electron 等二进制，需要网络与一点耐心。桌面端依赖前两个进程，请不要提前关掉。

### C · Docker 自托管

**先构建基础镜像，再用 Compose 启动：**

```bash
docker build -t mengbot:latest .
docker compose up -d --build
```

完成后打开 [http://localhost:8080](http://localhost:8080)。Compose 默认绑定 `127.0.0.1:8080`，只在本机可达，不会自动暴露到公网。

不要跳过 `docker build`。第一次构建需要联网拉取依赖与镜像，并消耗 CPU、内存、磁盘与时间；默认配置即可启动，需要改端口、绑定地址或数据卷时再参考 [.env.example](.env.example)。启动后可查看状态与日志：

```bash
docker compose ps
docker compose logs -f mengbot
```

自托管提供运行环境，不附赠模型额度。登录配对、引擎与模型配置、访问控制见[官方文档](https://docs.mengbot.com.cn/docs)。

## 🎯 谁在用它，怎么用

| 你是谁 | 把什么交给团队 | 你保留什么 |
|:--|:--|:--|
| **独立创作者** | 一个 bot 当研究编辑，一个做文案与校对，一个整理发布素材。 | 口味、取舍与最终发布权。 |
| **开发者** | 工程 bot 在指定工作区读代码、改实现、跑测试；另一个队友查文档、比对接口差异或整理发布说明。 | 先收紧工具权限，再看 diff、测试输出与回执决定是否接受。 |
| **运营 / 客服 / 研究** | 例程安排重复任务，连接器接邮件、Issue、Slack、Notion，Webhook 接事件；研究 bot 归纳资料，运营 bot 起草跟进，客服 bot 整理问题与回复草稿。 | 对外发送前由你确认。 |

**一张可以直接改写的派活卡（示例）：**

```text
目标：给新功能写一份发布说明。
分工：研究核对相关 Issue 与改动；工程列出用户可见的变化与升级注意事项；运营把它们写成中英双版。
交付：每个角色附上依据与未决问题，最后合并成一份稿子和验收清单。
红线：不要对外发布，不要改版本号；涉及账号、付款或删除的操作先问我。
```

好派活卡只写清三件事：**可验收的结果、各自负责的边界、不能碰的红线。** 可以压缩成一句话，但别省掉验收标准和禁止项。

**再抄两张不同岗位的起手卡（示例，可按需改写）：**

**开发者 · 修复并补测试**

```text
任务：修复登录校验的并发问题，补一条能复现旧问题的回归用例。
边界：只改认证模块与对应测试；不升级依赖、不改版本号、不提交或推送。
交付：根因说明、最小 diff、测试命令与真实输出；环境跑不了就直说，不要猜结果。
验收：新增用例修复后通过，既有测试不退化。
```

**运营 / 客服 · 从反馈里找信号**

```text
任务：把本周用户反馈整理成 Top 5 高频问题，每类附一条回复草稿。
输入：只读我指定的反馈文档；不要访问其他邮箱、群聊或客户数据。
交付：每类给出频次、代表性原话、建议回复，以及需要人工升级的情况。
红线：不要发送消息、不承诺退款或价格、不带真实客户隐私。
```

**三张卡的共同点：**

- **成果写得像验收单。** 不说「帮我看看」，而说交什么、什么算完成。
- **边界写到工具、目录、账号与外部动作。** 能读什么、不能发什么、哪些操作先问，越具体越省心。
- **要证据，不要保证。** diff、测试输出、来源与未决问题，比一句「已完成」有用得多。
- **最后一道验收永远留给人。** 可以退回返工，也可以收回权限自己接管。

### 第一次派活，照着四步走

1. **挑一件小但完整的活。** 别一上来「帮我运营公司」；从「给这个功能写发布说明，并核对相关 Issue」开始。
2. **给它身份、边界和交付物。** 告诉它是什么岗位、能碰哪些文件或工具、最后要交什么，以及什么算完成。
3. **要证据，不只要结论。** diff、测试输出、资料来源、未决问题，都是比「已完成」更值得看的回执。
4. **验收、退回或接管。** 通过就沉淀结果；不过就具体指出差在哪，让它返工；风险高时收紧权限或自己接管。

## ❓ FAQ：先把边界说清楚

### 我要自备 API Key 吗？

不一定。`mb:` 走 MengBot 聚合，`own:` 自带账号、密钥或端点；聚合的可用模型、额度与计费以官网和控制台为准。语音、图像、视频以及部分连接器需要先配置对应服务和凭证；自托管时，第三方服务可能要求自备 Key。

### 本地优先，就是数据不上云吗？

不是。本地优先指配置、会话、附件、记忆（`MEMORY.md`）与 workspace 默认存在你的设备上（`~/.mengbot/`）。调用外部模型、连接器或可选云服务时，完成该功能所需的数据会发送到相应服务。敏感项目请据此选择模型、工具与审批策略。

### 关掉电脑，例程还会继续跑吗？

桌面端本地例程不会。它依赖你的电脑保持运行，关机后在本地停止。只有可选的独立服务 **My Cloud** 能在电脑离线时继续执行；它不是桌面端自带的免费功能，可用性与价格以官网为准。

### 哪些平台有公开安装包？

Electron 桌面壳可按仓库配置打包到 Windows、macOS 与 Linux；但当前 GitHub 公开最新 Release 实际只提供 **Windows x64 安装器与 zip**。macOS 和 Linux 暂无公开预构建附件，请以 Releases 实际资产为准。

### 它免费吗？

主程序开源，采用 Apache-2.0，可按许可证使用、修改和自托管，不付授权费。模型调用、第三方连接器、语音 / 图像 / 视频服务及可选 My Cloud 可能另行收费，价格与套餐以官网为准。赞助完全自愿，不影响任何功能。

### 为什么截图里有「开发构建 · 下个版本能力」？现在能用吗？

六张截图全部来自当前工作区开发构建的真实构建产物（dist 前端 + dist-server），在隔离演示工作区采集，**不是对公开 `v0.1.36-beta.14` 安装包的实测**。前两张只是真实 UI 渲染已提交基线的团队界面 + 脚本注入的演示工作区种子对白，不证明真实多 Agent 接活、工具执行或模型回报；对白不是真实模型输出。后四张来自同一开发构建，展示下个版本已开发能力，不在公开 beta.14 中；模型目录、价格与就绪状态均为本地 stub 演示数据，不是真实模型输出、报价或实际扣费。今天能用的功能以进度表 ✅ 栏为准。

### 它和直接用一个聊天助手有什么不同？

聊天助手主要回答你当下的问题；MengBot 把多个有岗位、记忆、工具和工位的 bot 放进同一个工作区，让它们能接活、交接、返工并交付验收回执。它仍然聊天，也仍然用模型思考；区别在于工作有没有被组织起来。从一个小任务开始，不必一次用满所有机器人。

### 源码默认 `full`，这意味着什么？

`full` 是源码的默认审批档位，不是最严档。默认值不能当作安全边界：处理敏感仓库或账号时，应主动改用 `ask` / `edits` 等更严格档位，为 bot 收紧工具白名单，并在关键动作上审批或接管。工具和档位能帮你画线，但线画在哪里，由你决定。

### 图片、视频、语音能免费无限用吗？

不能。图像、视频、朗读、语音输入、实时通话都需要先配置可用模型或服务，可能消耗账号额度并产生费用；免费额度、价格、是否支持离线取决于你选的供应商与适配器。公开 `v0.1.36-beta.14` 已有多引擎语音基础与聊天内生图 / 短视频；独立 TTS / ASR 槽等属于 🧪 下一版本。

### 它会自动互审、自动验收吗？

不这样宣称。MengBot 提供的是派活、咨询、接力、返工与验收回执：机器人可以按角色协作、对产物负责并交回证据，**是否通过由你验收**。流程中的「接力 / 验收」是明确的验收关口，不是「机器人互相审完就自动放行」。

### 🧪 的能力什么时候能用？🗓 的方向有日期吗？

🧪 六项已在当前开发构建验证，待随下一版本发布，不在公开 `v0.1.36-beta.14` 内，确切时间与内容以正式 Release 为准。🗓 是规划 / 探索方向，没有日期承诺，可能调整；请不要按路线图做采购或上线排期。

## 🤝 参与贡献：把 🗓 变成 ✅

MengBot 还在快速成形。让它变好的方式很朴素：拿它做真活，把卡住的地方说出来，或者直接改掉。

- **报问题、提场景：** 到 [Issues](https://github.com/EternalNight996/mengbot/issues) 搜索后开新 Issue，写清版本、复现步骤和预期。
- **提代码或文档：** 先读 [CONTRIBUTING.md](CONTRIBUTING.md)；写代码前还要读 [AGENTS.md](AGENTS.md) 的工程约定。文档纠错、使用示例、翻译、测试与适配器改进都欢迎。
- **大型改动先对齐：** 先开 Issue 说清问题和方案，再动手；想推 Next / Exploring 里的方向，也欢迎先来认领讨论。

```text
Fork → 新建分支 → 小步修改 → pnpm typecheck && pnpm lint && pnpm test → 提交 PR
```

常用校验命令：

| 命令 | 检查什么 |
|:--|:--|
| `pnpm typecheck` | 前端与服务端 TypeScript 类型检查 |
| `pnpm lint` | oxlint 静态检查，警告也按失败处理 |
| `pnpm test` | 单元测试及相关测试套件 |
| `pnpm i18n:check` | 语言包完整性；改动 locales 时运行 |

改动涉及语言包时再跑 `pnpm i18n:check`。UI 改动按贡献指南附前后截图或录屏；PR 里说明改了什么、为什么、如何验证。

### 想读代码？先看这张地图

```text
electron/     Electron 桌面壳：主进程、预加载、更新与打包资源
server/       HTTP / WS 服务端：会话、任务、连接器、模型路由等
src/          React + Vite 前端
shared/       前后端共享类型与工具
skills/       内置技能包
connector/    自托管连接器
apps/docs/    文档站
scripts/      构建、验证与发布脚本
```

## 📄 开源、赞助与许可

机器人能读写文件、运行命令、接触你的账号和项目。这样的工具不该只靠「相信它」：**主程序采用 Apache-2.0**，你可以检查它如何路由模型、记录会话、等待审批，也可以修改、自托管，或只为自己团队补一个适配器。开源不自动等于安全或好用，但它把改进的权利留在使用者手里。

遇到问题、想讨论工作流、想贡献一个适配器？来 [Issues](https://github.com/EternalNight996/mengbot/issues)。交流与赞助方式见 [SPONSOR.md](SPONSOR.md)，赞助完全自愿，不影响功能；也欢迎访问[官网](https://www.mengbot.com.cn/)了解产品与可选服务。

**如果 MengBot 正是你在找的那支团队，[点个 Star](https://github.com/EternalNight996/mengbot/stargazers)。** 让更多一个人扛着一整摊活的人，找到一支可以派活的队伍——也让更多和你一样的独立开发者，看见开源 AI 团队还能长成什么样。

### License

- 主程序：[LICENSE](LICENSE)（Apache-2.0）。可商用、自托管与二次开发，需保留适用版权与许可声明。
- 第三方组件、素材、模板与商标：见 [NOTICE](NOTICE)、[LICENSING.md](LICENSING.md)、[TRADEMARKS.md](TRADEMARKS.md)，以及随包分发的 `licenses/`。各部分的归属与使用条件以对应文件为准。

<p align="center"><sub>© 2026 惠州市梦游科技有限公司 · MengBot · <a href="https://www.mengbot.com.cn/">mengbot.com.cn</a></sub></p>
