# MengBot · 同台对比与官方来源

> 返回：[中文 README](../README.md) · [English README](../README.en.md)

**调研日期：2026-12-20。** 本文只做定性对照，不是独立实测、跑分、评分或排名；竞品优势如实列出。信息来自各产品官方文档，官方随时可能更新。

## 符号与读法

| 符号 | 含义 |
|:--|:--|
| ✅ | 官方文档明确的原生 / 一等能力 |
| ◐ | 部分支持，或需要配置、插件、特定套餐 / 管理员开关 |
| 未查证 / Unverified | 本次未从官方文档确认，**不等于不支持，也不等于不存在** |
| 🧪 | 仅标注 MengBot 已开发完成、待下个版本发布的能力；不是公开 `v0.1.36-beta.14` 现有功能 |

**先说公道话：** OpenClaw 强在自托管个人助手、聊天 App 入口，以及可接入多 provider 的语音能力（含提供全双工电话的官方 Voice Call 插件）；Claude Cowork 胜在 Claude 内的低门槛知识工作体验；Manus 强在直接交付通用成果与 Studio 本机执行；CrewAI 适合工程团队写代码定制生产级多 Agent 流程。**MengBot 的赌注更集中：把「现成的团队工作台 × 多岗位持久队友 × 能选模型与数据边界 × 中文优先」放进一个开源桌面成品。**

## 详细对比

| 维度 | MengBot | OpenClaw | Claude Cowork | Manus | CrewAI |
|:--|:--|:--|:--|:--|:--|
| **定位** | 开源、中文优先、本地优先的成品 AI 团队桌面工作台（Electron）+ 可自托管。 | 自托管个人 AI 助手 / 网关，从聊天 App 接入；有 Web、菜单栏与移动 nodes。 | Claude 内的 agentic 知识工作能力；统一 Claude 体验中与 Chat 融合（Pro / Max / Ultra 默认；Team / Enterprise 需管理员开启，部分组织仍是独立 Legacy 入口）；桌面 / Web / 移动 / Chrome。 | 云托管通用自主 Agent + Studio 桌面端，可本机执行。 | Python 多 Agent 编排开发框架（Crews + Flows），另有商业产品 AMP。 |
| **开源 / 许可** | 主程序 **Apache-2.0**。 | **MIT**。 | 闭源商业。 | 闭源商业。 | 核心 **MIT**；商业 AMP 另计。 |
| **部署与数据** | Electron 桌面 + 自托管 + 本地优先；调外部模型或连接器时数据会出机。 | 自托管在自己的电脑 / 服务器，状态本地；模型可选云端或本地。 | 统一体验下 Pro / Max / Ultra 任务固定运行在 Anthropic 云端隔离环境，官方无可选运行位置设置；Team / Enterprise Legacy 可由管理员选云端或成员电脑本地会话；Enterprise HIPAA 配置可 local mode；不可自托管。 | 默认云沙箱；Studio 可选 Work locally 在本机执行；不可自托管。 | 开源库跑在自有 Python / 基础设施；AMP 可云、VPC 或自有设施。 |
| **多角色持久团队** | ✅ 多岗位持久 bot，各有角色 / 指令 / 模型 / 记忆 / 工具 / 工作目录；群组 / 部门 / 团队；可派活给 1–4 名队友、咨询、接力、返工并带回验收回执，验收由你把关。 | ✅ 原生多 Agent + Team preset：coordinator / researcher / writer / reviewer 各有 workspace / identity / memory；协调员分派有边界的任务、检查产物并汇总；子代理把结果回传请求者审阅，团队预设中专家向协调员交回产物与证据。默认单 Agent，需创建团队；返工 / 验收回执未查证为正式产物。 | ◐ 子代理拆解 / 并行工作流 + Projects 的文件 / 指令 / 记忆；不是多个独立岗位的持久 bot 团队。 | ◐ Parallel Tasks 可拆并行任务、下发修改、收结果，Wide Research 多 Agent 并行，另有 Projects；核心是任务编排，不是固定角色 bot。 | ✅ 框架内角色化 Crews + 层级 manager 委派；可持久化的统一 Memory 需显式启用（如 `Crew(memory=True)` 或传入 Memory 实例）并配置 embedder，非默认开箱即启。需要开发配置；开源库官方文档范围内未见现成交互式岗位工位 / 验收回执流程，商业 AMP 是否提供本次未查证。 |
| **真实操作** | ✅ 受支持引擎可读写本地文件、跑终端、操作浏览器、授权 computer use；执行位置可选本机 / 隔离 VM / 云桌面 / VPS。依引擎、模型与授权，本机控制默认关。 | ✅ 原生文件、exec、浏览器、sandbox；workspace 默认是 cwd 而非硬沙箱，需自行配置 sandbox。 | ✅ 本地文件夹、内置浏览器与 computer use 需打开 Claude Desktop 并保持连接；Claude in Chrome 可独立工作，官方称桌面 App 关闭仍可用。computer use 仅 macOS / Windows（不支持 Linux）；Pro / Max / Ultra 可用，Team / Enterprise 为 beta、需管理员开启，部分组织没有。另有隔离环境内 code / shell。 | ✅ Studio 可操作本机文件 / 终端 / 硬件 + Computer Use；另有云沙箱、云浏览器、Browser Operator。 | ◐ 靠工具集成：文件读写、E2B / Daytona 沙箱、Stagehand 等浏览器工具；官方文档未提供第一方桌面 computer-use，执行由工具集成承担（本次未查证到第一方桌面成品）。 |
| **多模型 / BYO** | ✅ 可自带 CLI 登录、API Key、OpenAI 兼容或本地端点，也可选 MengBot 聚合；`auto` / `fixed` 路由。 | ✅ 多 providers、OAuth、OpenAI / Anthropic 兼容、Ollama、vLLM 等；自备账号。 | ◐ 官方只见 Claude 模型与组织默认；BYOK 或第三方非 Claude 模型**未查证**。 | ✅ 内置模型扣 credits；Manus Flex（beta）BYOK 仅替换运行 Agent 的主推理模型：OpenAI / Anthropic / Google AI Studio / xAI / Meta / OpenRouter / Fireworks / Modal，该模型用量由供应商计费。仍需 Manus 账号与 credits：内置媒体模型（图 / 视频 / 音频 / 3D）、Cloud Computer、Web App 托管等继续扣 credits；Flex 不替代 credits，第三方模型质量与限流不保证。 | ✅ 原生 OpenAI、Anthropic、Gemini、Azure、Bedrock、Snowflake Cortex 等，其余经 LiteLLM；自备 Key。 |
| **语音** | ✅ 公开基线：多引擎朗读、语音消息、实时通话基础（部分适配需配置，豆包未接）。<br>🧪 下一版本已开发待发布：独立 TTS / ASR 槽，朗读 / 转写 / 通话的统一 MengBot 路由与更多自配语音适配。 | ✅ TTS 多 provider、STT、Talk 连续实时语音；提供全双工电话能力的官方 Voice Call 插件（经 Twilio / Telnyx / Plivo 等第三方语音账号，需 webhook / 配置）。 | ◐ 统一 Claude 体验有第一方双向语音模式；Legacy Cowork 入口只保证听写；独立 TTS / ASR 槽**未查证**。 | ◐ TTS 输出、STT、会议实时转写、语音指令；全双工实时通话**未查证**。 | **未查证**原生 TTS / ASR / Realtime；语音音频需外部 adapter / 工具。 |
| **最适合** | 想立刻用现成 GUI 成品团队、中文优先、希望自带模型账号并重视本地数据的人与小团队；开发者也能改开源。 | 开发者 / power user，想从 Telegram、Slack 等聊天入口驱动自己的硬件或助手，并愿意做配置。 | 已付费使用 Claude 的知识工作者 / 团队，想用低代码成品代理做研究、文档等知识工作。 | 想直接交付通用成果、少管理 Agent，接受云与 credits，并可在需要时 BYO 的人。 | 想自己写代码定制生产级多 Agent 流程的 AI 工程师团队。 |

## 怎么选，什么时候别选 MengBot

- 🟣 **要现成开源成品、自带模型账号、本地数据** → MengBot。
- 🟠 **要从 Telegram / Slack 驱动自己的硬件或助手** → OpenClaw。
- 🔵 **已用 Claude，主要做研究 / 文档，不介意闭源** → Cowork。
- 🟢 **想直接拿结果、少管 Agent，接受云与 credits** → Manus。
- 🟡 **要写代码定制生产级多 Agent 流程** → CrewAI（或相邻的 Dify）。

**MengBot 不适合：** 要求所有数据绝不离开设备 / 全离线（本地优先 ≠ 绝不上云）；今天就要 macOS / Linux 公开安装包（目前只有 Windows x64 公开附件，其他平台走源码或 Docker）；要现成的全双工电话能力（OpenClaw 官方 Voice Call 插件更合适，MengBot 独立声音槽与更多自配语音适配仍在下一版本路上）。

## 相邻品类小注 · Dify

**Dify** 是工作流型 Agent 平台，不是上表同形态的成品桌面团队。新 Agent 在自有沙箱中运行，可执行命令、安装程序、读写文件；TTS / STT 是可选应用能力，需配置默认模型；实时双向语音本次未查证。源码公开，但采用附带多租户 / LOGO 条件的修改版 Apache 2.0，**并非纯 OSI 许可**。

## 官方来源（截至 2026-12-20）

- **OpenClaw：** [Multi-agent](https://docs.openclaw.ai/concepts/multi-agent.md) · [TTS](https://docs.openclaw.ai/tools/tts.md) · [Voice Call](https://docs.openclaw.ai/plugins/voice-call.md) · [Features](https://docs.openclaw.ai/concepts/features.md)
- **Claude Cowork：** [Product](https://claude.com/product/cowork) · [Get started](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork) · [Unified experience](https://claude.com/docs/cowork/overview) · [Surfaces & requirements](https://claude.com/docs/cowork/surfaces.md) · [Team & Enterprise Legacy](https://claude.com/docs/cowork/team-enterprise-legacy.md) · [HIPAA setup](https://claude.com/docs/cowork/hipaa-setup.md) · [Default model for your org](https://support.claude.com/en/articles/15330088) · [Using voice mode](https://support.claude.com/en/articles/11101966-using-voice-mode)
- **Manus：** [Desktop](https://manus.im/docs/features/desktop.md) · [Manus Flex](https://manus.im/docs/models/manus-flex.md) · [Parallel Tasks](https://manus.im/docs/features/parallel-tasks.md) · [Multi-modal](https://manus.im/docs/features/multi-modal.md)
- **CrewAI：** [Repository](https://github.com/crewAIInc/crewAI) · [Processes](https://docs.crewai.com/edge/en/concepts/processes.md) · [LLMs](https://docs.crewai.com/edge/en/concepts/llms.md) · [Memory](https://docs.crewai.com/en/concepts/memory.md) · [E2B sandbox tools](https://docs.crewai.com/edge/en/tools/ai-ml/e2bsandboxtools.md) · [Daytona sandbox tools](https://docs.crewai.com/edge/en/tools/ai-ml/daytona.md) · [Stagehand tool](https://docs.crewai.com/edge/en/tools/web-scraping/stagehandtool.md)
- **Dify：** [New Agent overview](https://docs.dify.ai/en/cloud/use-dify/build/new-agent/overview.md) · [Additional features](https://docs.dify.ai/en/cloud/use-dify/build/additional-features.md) · [LICENSE](https://github.com/langgenius/dify/blob/main/LICENSE)

## English summary · boundaries that matter most

The detailed table above is in Chinese; the English README carries the compact comparison. Key caveats, verified against the official sources listed above as of **2026-12-20**:

- **MengBot:** Open-source, Chinese-first, local-first Electron workbench with self-hosting. Public `v0.1.36-beta.14` baseline includes multi-role persistent bots, `coordinate_bots` delegation to 1–4 teammates with consults, relay, rework and acceptance receipts (you sign off), real tool use within granted permissions, bring-your-own models plus optional aggregation, multi-engine voice basics, and local-first memory. Independent TTS / ASR slots and unified voice routing are 🧪 developed for the next release, not in the public package. Local-first is not offline-only: external models or connectors receive necessary data.
- **OpenClaw:** MIT self-hosted personal assistant / gateway. Native multi-agent plus a Team preset where coordinator, researcher, writer and reviewer each have workspace, identity and memory. The coordinator assigns bounded work, checks artifacts and summarizes; sub-agents return their results (specialists return artifacts and evidence) to the requester for review. Single-agent by default; teams must be created. Rework / acceptance receipts were not verified as a formal artifact. The workspace defaults to cwd, not a hard sandbox; sandboxing needs configuration. Voice includes multi-provider TTS, STT and Talk; the official Voice Call plugin provides full-duplex phone calls through third-party voice accounts such as Twilio / Telnyx / Plivo and requires webhook setup / configuration.
- **Claude Cowork:** Closed-source commercial, not self-hostable. In the unified Claude experience it is merged into Chat: standard on Pro / Max / Ultra; on Team / Enterprise only when an admin enables it; some organizations still have a separate Legacy entry. Unified Pro / Max / Ultra tasks always run in Anthropic’s cloud isolated environment, with no official setting to choose run location. Team / Enterprise Legacy admins can choose cloud sessions or local sessions on the member’s computer; Enterprise HIPAA configurations can use local mode. Connected local folders, built-in browser and computer use require Claude Desktop to be open and connected; Claude in Chrome can work independently, officially with the desktop app closed. Computer use is macOS / Windows only (not Linux), available on Pro / Max / Ultra; on Team / Enterprise it is beta, requires an admin to enable, and some organizations do not have it. Official docs show Claude models and org defaults; BYOK / third-party models are unverified. First-party bidirectional voice exists in the unified experience; the Legacy entry only guarantees dictation; independent TTS / ASR slots are unverified.
- **Manus:** Closed-source commercial, cloud sandbox by default, with Studio for local execution; not self-hostable. Manus Flex (beta) BYOK replaces only the main reasoning model that runs the agent, across OpenAI, Anthropic, Google AI Studio, xAI, Meta, OpenRouter, Fireworks and Modal; usage of that model is billed by its provider. A Manus account and credits are still required: built-in media models (image / video / audio / 3D), Cloud Computer, Web App hosting and other paid features keep consuming credits. Flex does not replace credits; third-party model quality and rate limits are not guaranteed. Full-duplex realtime calls are unverified.
- **CrewAI:** Python multi-agent framework (Crews + Flows); core MIT, commercial AMP separate. A unified Memory can be persisted but must be explicitly enabled (e.g. `Crew(memory=True)` or passing a Memory instance) and an embedder configured — not on by default out of the box. Within official docs for the open-source library, no ready-made interactive role workstations or acceptance-receipt flow were found; whether commercial AMP offers them was not verified. Official docs provide no first-party desktop computer-use; execution is handled through tool integrations such as E2B, Daytona and Stagehand (this review found no first-party desktop product). Native TTS / ASR / Realtime were unverified.
- **Dify (adjacent category):** Workflow-style agent platform with its own sandbox and optional TTS / STT features that require configured default models; two-way live voice unverified. Source is public under a modified Apache 2.0 license with multi-tenant / LOGO conditions, not a pure OSI license.
