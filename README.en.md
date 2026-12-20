<p align="center">
  <img src="public/app-icon-512.png" width="64" alt="MengBot app icon" />
</p>

<h1 align="center">MengBot — Your AI team. Not another chat box.</h1>

<p align="center"><strong>One person can’t do it all. Hand the work to a team.</strong><br />Open-source, Chinese-first, local-first. Bots with roles, memory, tools and a workstation — built to ship work, not just replies.</p>

<p align="center">
  <a href="https://github.com/EternalNight996/mengbot/stargazers"><img src="https://img.shields.io/github/stars/EternalNight996/mengbot?style=flat-square&amp;label=stars&amp;color=7C5CFF" alt="GitHub stars" /></a>
  <a href="https://github.com/EternalNight996/mengbot/releases/latest"><img src="https://img.shields.io/github/v/release/EternalNight996/mengbot?style=flat-square&amp;label=release&amp;color=22D3EE" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-34D399?style=flat-square" alt="License: Apache-2.0" /></a>
  <a href="https://www.mengbot.com.cn/"><img src="https://img.shields.io/badge/website-mengbot.com.cn-F59E0B?style=flat-square" alt="Website" /></a>
  <a href="https://docs.mengbot.com.cn/docs"><img src="https://img.shields.io/badge/docs-Read%20the%20docs-60A5FA?style=flat-square" alt="Documentation" /></a>
</p>

<p align="center">
  <img src="assets/readme/hero-en.png" width="100%" alt="MengBot original brand artwork: Your AI team. Not another chat box. The MengBot deer emblem sits at the center, orbited by five roles: commander, research, engineer, support and operations." />
</p>

<p align="center"><sub>Original brand artwork, not a product screenshot. The real UI is right below.</sub></p>

<p align="center"><a href="https://github.com/EternalNight996/mengbot/releases/latest"><strong>Download latest</strong></a> (Windows x64 today) · <a href="https://docs.mengbot.com.cn/docs"><strong>Docs</strong></a> · <a href="https://www.mengbot.com.cn/"><strong>Website</strong></a> · <a href="#quick-start"><strong>Source / Docker</strong></a> · <a href="README.md"><strong>中文</strong></a></p>

## 🖥️ See it running

**Skip the pitch. Look at the actual UI.** All six images below are real UI captures from real build artifacts, with demo data and version scope noted in each caption and at the end of the gallery. Click any one for the full 1600×900 original.

<p align="center">
  <a href="assets/readme/screenshots/team-chat.png"><img src="assets/readme/screenshots/team-chat.png" width="100%" alt="Real UI capture with demo dialogue: MengBot team group chat in compact mode, showing five role markers on the left and seed dialogue on the right; the conversation is not real model output." /></a>
</p>

<p align="center"><sub><strong>Actual UI · Demo conversation (seed dialogue in the demo workspace, not real model output)</strong>　Team group chat, compact mode: one launch brief with five role labels around it; the layout makes who owns what easy to scan.</sub></p>

<p align="center">
  <a href="assets/readme/screenshots/team-room-advanced.png"><img src="assets/readme/screenshots/team-room-advanced.png" width="100%" alt="Real UI capture with demo dialogue: MengBot team group chat in advanced mode, with named role bots and tools in the sidebar and a pinned weekly goal above the conversation; the dialogue is seed content, not real model output." /></a>
</p>

<p align="center"><sub><strong>Actual UI · Demo conversation (seed dialogue in the demo workspace, not real model output)</strong>　Team group chat, advanced mode: the same room in the advanced view, with role bots and tools kept in the sidebar and this week’s goal pinned on top.</sub></p>

| Model routing · aggregated + bring your own | Self-configured models · unified registry |
|:--:|:--:|
| <a href="assets/readme/screenshots/model-routing.png"><img src="assets/readme/screenshots/model-routing.png" width="100%" alt="Dev-build UI screenshot: the AI settings home shows a self-configured model entry and seven capability cards, each with a pinned-model label; sources include MengBot aggregation and self-configured models, with a demo-workspace marker in the footer." /></a> | <a href="assets/readme/screenshots/self-models.png"><img src="assets/readme/screenshots/self-models.png" width="100%" alt="Dev-build UI screenshot: a read-only self-configured model registry overview with seven category counters and rows showing model source, adapter type and demo readiness." /></a> |
| <sub><strong>🧪 Dev build · Model routing</strong> (next-release capability)<br />A BYO entry plus seven capability cards, each showing its pinned model, with sources spanning MengBot aggregation and self-configured models. Demo configuration is not a claim of real availability or billing.</sub> | <sub><strong>🧪 Dev build · Self-model registry</strong> (next-release capability)<br />Models, source, type and readiness reasons in one overview. The demo catalog is not a claim of real availability.</sub> |

| Voice routing · speak, listen and call separately | Speech models · auto or pinned |
|:--:|:--:|
| <a href="assets/readme/screenshots/voice-settings.png"><img src="assets/readme/screenshots/voice-settings.png" width="100%" alt="Dev-build UI screenshot: the active voice routing section lists speech synthesis, speech input transcription and realtime calls as three separate rows with demo models, sources and readiness." /></a> | <a href="assets/readme/screenshots/voice-pricing.png"><img src="assets/readme/screenshots/voice-pricing.png" width="100%" alt="Dev-build UI screenshot: upper part of the speech synthesis detail page with auto-fit or pinned-model choices and a demo list of speech models from different sources and billing modes." /></a> |
| <sub><strong>🧪 Dev build · Active voice routes</strong> (next-release capability)<br />TTS, ASR and Realtime each ready on their own row. Demo configuration is not a claim of real vendor availability.</sub> | <sub><strong>🧪 Dev build · TTS models and billing modes</strong> (next-release capability)<br />Auto-fit or pin one model, with sources side by side. Demo prices are not vendor quotes.</sub> |

<p><sub><strong>About these screenshots:</strong> All six were captured from the <strong>real dist frontend + real dist-server built from the current workspace development build</strong> (real build artifacts), clicked through in an isolated demo workspace by a headless browser. <strong>They are not tests of the public <code>v0.1.36-beta.14</code> installer.</strong><br /><strong>The first two</strong> show only the committed-baseline team UI (compact / advanced modes) rendered by real UI code, plus script-injected demo dialogue. Roles and conversation history are seed data in the demo workspace; they <strong>do not prove real multi-agent task pickup, tool execution or model reporting, and are not real model output</strong>.<br /><strong>The other four</strong> (model-routing, self-models, voice-settings, voice-pricing) come from the same development build and show capabilities built for the next release. Model catalogs, prices and readiness states are demo data (local stubs) — not real model generation or billing, and no paid model was called. Model names and prices are not vendor quotes or availability promises; these capabilities are not in the public beta.14 package, and dev-build details may change before release.<br /><strong>The “演示工作区 · 演示数据” label at the bottom of each image</strong> is an external annotation added to the screenshot, not product UI or a button.</sub></p>

**In one line:** brand artwork makes the idea memorable. Real UI captures prove only that the real interface can render these views; dialogue and tool results still need a real screen recording. These stills are not proof of performance or collaboration outcomes.

## ⚡ Not another chat box. A team that takes the work.

**You don’t need another clever answer. You need hands that get the job done.**

Models can already write, read and call tools. What still slows one person down is everything around the answer: tabs that don’t hand work to each other, context you re-explain every time, progress you have to chase and a cleanup you still own.

- **Plenty of tools, no crew.** A coding window, a research window and an image window don’t magically become a team.
- **Fast answers, slow deliverables.** Real work includes execution, handoffs, checking, rework and sign-off — not just a plausible paragraph.
- **You want real hands without closing your eyes.** You want agents that act, and you want to know which model they use, which files they can touch and when they must ask.

MengBot builds the team into the product: **every bot gets a role, memory, tools and a workstation.** Hand over a goal and a definition of done; bots can delegate, consult, relay work, send it back for rework and return with an acceptance receipt. **You stay the editor-in-chief instead of becoming the human message bus.**

## 🧩 What you actually get

| What you want | What MengBot gives you |
|:--|:--|
| **A team with real roles**<br />Not a row of identical tabs. | Every bot has its own role, memory, tools and workstation. Through `coordinate_bots`, a bot can delegate to **1–4 teammates**, consult them, relay work, request rework and bring back an acceptance receipt. You make the final call. |
| **Hands that do the work**<br />Deliverables, not suggestions. | Within granted permissions, bots read and write files, run terminal commands, use a browser and call configured tools. Execution can run on your computer, an isolated VM, a cloud desktop or a VPS container, depending on engine, model and authorization. Local computer control is off by default and requires permission; not every model supports it. |
| **Models on your terms**<br />Don’t weld your workflow to one model. | Use `mb:` for MengBot aggregation or `own:` for your accounts, keys or endpoints. Routing supports `auto` and `fixed`. What actually runs depends on installed engines, signed-in accounts, keys and quota. |
| **A workspace that remembers** | Roles, conversations, attachments, memory (`MEMORY.md`) and workspace files live together locally by default. Teammates become long-running colleagues, not one-off chats you brief from scratch. |
| **A toolbox that grows** | Gmail, GitHub, Slack, Notion and other connectors through Composio, plus MCP, skills and per-bot tool permissions. **Four skills ship in the repo**; the marketplace offers optional templates. Self-hosting means your own Composio key or your own integrations. |
| **Work that kicks itself off** | Routines run once, on an interval or on weekdays, with catch-up after startup. Webhooks bring outside events in. Local desktop routines stop when your machine powers off; only the optional, separate My Cloud can continue while your computer is offline. |
| **Permission to act. Permission to stop.** | Modes `ask` / `edits` / `auto` / `full` / `custom`, per-action approval, per-bot tool allowlists and mid-task takeover. **The source default is `full`, not the strictest mode** — tighten it for the job. |

## 📊 How MengBot compares

Credit where it’s due: **OpenClaw** is strong for self-hosted personal assistants, chat-app entry points and multi-provider voice, including an official Voice Call plugin for full-duplex calls. **Claude Cowork** wins on low-friction knowledge work inside Claude. **Manus** is built for handing over a general task and getting a result, with Studio for local execution. **CrewAI** is for engineering teams who want to code production multi-agent flows.

**MengBot’s bet is narrower and deliberate: a ready-made open-source team workbench × persistent role-based teammates × your choice of models and data boundaries × Chinese-first.**

| Dimension | MengBot | [OpenClaw](https://docs.openclaw.ai/concepts/multi-agent.md) | [Claude Cowork](https://claude.com/product/cowork) | [Manus](https://manus.im/docs/features/desktop.md) | [CrewAI](https://github.com/crewAIInc/crewAI) |
|:--|:--|:--|:--|:--|:--|
| **What it is** | Open-source, Chinese-first, local-first finished desktop workbench for AI teams (Electron) + self-hosting. | Self-hosted personal AI assistant / gateway entered through chat apps; Web, menu bar and mobile nodes. | Agentic knowledge work inside Claude. In the unified Claude experience it is merged into Chat (standard on Pro / Max / Ultra; on Team / Enterprise only when an admin enables it, and some organizations still have a separate Legacy entry); desktop / web / mobile / Chrome. | Cloud-hosted general autonomous agent + Studio desktop app for local execution. | Python multi-agent orchestration framework for developers (Crews + Flows), plus commercial AMP. |
| **License** | Main app **Apache-2.0**. | **MIT**. | Closed-source commercial. | Closed-source commercial. | Core **MIT**; commercial AMP separately. |
| **Deployment & data** | Electron desktop + self-host + local-first; data leaves the device when you call external models or connectors. | Self-hosted on your machine or server, local state; cloud or local models. | In the unified experience, Pro / Max / Ultra tasks always run in Anthropic’s cloud isolated environment; there is no official setting to choose the run location. For Team / Enterprise Legacy, admins can choose cloud sessions or local sessions on the member’s computer; Enterprise HIPAA configurations can use local mode. Not self-hostable. | Cloud sandbox by default; Studio can Work locally; not self-hostable. | Open-source library runs on your Python / infrastructure; AMP offers cloud, VPC or self-hosted options. |
| **Persistent multi-role team** | ✅ Persistent bots with their own role, instructions, model, memory, tools and working directory; groups, departments and teams. Delegate to 1–4 teammates, consult, relay, request rework and get acceptance receipts; you sign off. | ✅ Native multi-agent + Team preset: coordinator, researcher, writer and reviewer each get workspace, identity and memory. The coordinator assigns bounded work, checks artifacts and summarizes; sub-agents return their results (specialists return artifacts and evidence) to the requester for review — in the team preset, specialists report artifacts and evidence back to the coordinator. Single-agent by default; create teams explicitly. Rework / acceptance receipts unverified as a formal artifact. | ◐ Subagents, decomposition and parallel workflows; Projects hold files, instructions and memory. Not a team of independent persistent role bots. | ◐ Parallel Tasks split a main task, send revisions and collect results; Wide Research runs agents in parallel; Projects included. Task orchestration rather than fixed-role bots. | ✅ Role-based Crews and hierarchical manager delegation inside the framework. A unified Memory can be persisted, but it must be explicitly enabled (e.g. `Crew(memory=True)` or passing a Memory instance) and an embedder configured — not on by default out of the box. Requires development work. Within official docs for the open-source library, we found no ready-made interactive role workstations or acceptance-receipt flow; whether commercial AMP offers them was not verified in this review. |
| **Real hands-on execution** | ✅ Supported engines can read/write local files, run a terminal, drive a browser and use authorized computer control on your computer, an isolated VM, a cloud desktop or a VPS. Depends on engine, model and authorization; local control is off by default. | ✅ Native files, exec, browser and sandbox. The workspace is your cwd by default, not a hard sandbox; configure sandboxing yourself. | ✅ Connected local folders, built-in browser and computer use require Claude Desktop to be open and connected. Claude in Chrome can work independently; officially it can keep working with the desktop app closed. Computer use is macOS / Windows only (not Linux): available on Pro / Max / Ultra; on Team / Enterprise it is beta and requires an admin to enable it, and some organizations do not have it. Isolated-environment code / shell is also available. | ✅ Studio works with local files, terminal, hardware and Computer Use; plus cloud sandbox, cloud browser and Browser Operator. | ◐ Through tool integrations: file I/O, E2B / Daytona sandboxes, browser tools such as Stagehand. Official docs provide no first-party desktop computer-use; execution is handled by tool integrations (this review found no first-party desktop product). |
| **Models / BYO** | ✅ Bring CLI logins, API keys, OpenAI-compatible or local endpoints, or use MengBot aggregation; `auto` / `fixed`. | ✅ Multiple providers, OAuth, OpenAI / Anthropic-compatible APIs, Ollama, vLLM and more; your own accounts. | ◐ Official docs show Claude models and org defaults; BYOK or third-party non-Claude models **unverified**. | ✅ Built-in models consume credits. Manus Flex (beta) BYOK replaces only the main reasoning model that runs the agent: OpenAI, Anthropic, Google AI Studio, xAI, Meta, OpenRouter, Fireworks and Modal; usage of that model is billed by its provider. You still need a Manus account and credits: built-in media models (image / video / audio / 3D), Cloud Computer, Web App hosting and other paid features keep consuming credits. Flex does not replace credits, and third-party model quality and rate limits are not guaranteed. | ✅ Native OpenAI, Anthropic, Gemini, Azure, Bedrock, Snowflake Cortex and more; others via LiteLLM; bring your own keys. |
| **Voice** | ✅ Public baseline: multi-engine speech synthesis, voice messages and basic realtime calls (some adapters need configuration; Doubao not connected yet).<br />🧪 Developed for the next release: independent TTS / ASR slots, unified MengBot routing for speaking, listening and calls, more self-configured voice adapters. | ✅ Multi-provider TTS, STT and Talk continuous realtime voice. The official Voice Call plugin provides full-duplex phone calls through third-party voice accounts such as Twilio / Telnyx / Plivo; it requires webhook setup / configuration. | ◐ First-party bidirectional voice mode in the unified Claude experience; the Legacy Cowork entry only guarantees dictation. Independent TTS / ASR slots **unverified**. | ◐ TTS output, STT, real-time meeting transcription and voice commands. Full-duplex realtime calls **unverified**. | **Unverified** native TTS / ASR / Realtime; audio needs external adapters or tools. |
| **Best fit** | People and small teams who want a finished GUI product, Chinese-first, their own model accounts and local data — with open source for developers. | Developers and power users driving their own hardware or assistant from Telegram, Slack and other chat apps, willing to configure it. | Paying Claude users and teams who want low-code finished agents for research, documents and knowledge work. | People who want a general result delivered with less agent babysitting and accept cloud plus credits, with BYO when needed. | AI engineering teams who want to code and customize production multi-agent workflows themselves. |

<p><sub><strong>Legend:</strong> ✅ = first-class native capability stated in official documentation; ◐ = partial, or needs configuration / plugins / a specific plan; <strong>Unverified = not confirmed in official documentation during this review, not “unsupported.”</strong> 🧪 marks MengBot capabilities already developed and awaiting the next release, not features of the public package.<br /><strong>Qualitative comparison only — not an independent benchmark or ranking.</strong> Information as of 2026-12-20; official docs can change. Competitor strengths are included on purpose.</sub></p>

<p><sub><strong>Adjacent category · Dify:</strong> a workflow-style agent platform with its own sandbox, optional TTS / STT, and two-way live voice unverified. Its source is public under a modified Apache 2.0 license with multi-tenant / LOGO conditions, <strong>not a pure OSI license</strong>. It is not the same finished-product category as the table above. See <a href="https://github.com/langgenius/dify/blob/main/LICENSE">Dify LICENSE</a>.</sub></p>

### Pick your lane

- **“I want a finished GUI, my own model accounts and local data.”** → MengBot: open-source workbench, `mb:` / `own:`, Apache-2.0.
- **“I want to drive my own hardware or assistant from Telegram / Slack.”** → Look at OpenClaw: a self-hosted gateway and chat-app entry points, with an official Voice Call plugin that connects to third-party voice accounts.
- **“I already pay for Claude and mostly do research and docs.”** → Cowork is lower friction; it is closed-source commercial and not self-hostable.
- **“Just give me the result; I don’t want to manage agents.”** → Manus is more direct if cloud and credits are fine.
- **“I’m an engineering team and want to code the production flow.”** → CrewAI, or workflow platform Dify, fits better. MengBot is not a replacement for your orchestration framework.
- **You need ready-made full-duplex phone calls and are willing to connect third-party voice accounts.** OpenClaw’s official Voice Call plugin is the better fit; MengBot’s independent voice slots and more self-configured voice adapters are still on the next-release road.
- **Other cases where MengBot is not the fit:** one-line Q&A (use a lighter chat assistant), “nothing ever leaves my machine” mandates, or fully unattended operations.

<details>
<summary><strong>Official sources and research date (as of 2026-12-20)</strong></summary>

- **OpenClaw:** [Multi-agent](https://docs.openclaw.ai/concepts/multi-agent.md) · [TTS](https://docs.openclaw.ai/tools/tts.md) · [Voice Call](https://docs.openclaw.ai/plugins/voice-call.md) · [Features](https://docs.openclaw.ai/concepts/features.md)
- **Claude Cowork:** [Product](https://claude.com/product/cowork) · [Get started](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork) · [Unified experience](https://claude.com/docs/cowork/overview) · [Surfaces & requirements](https://claude.com/docs/cowork/surfaces.md) · [Team & Enterprise Legacy](https://claude.com/docs/cowork/team-enterprise-legacy.md) · [HIPAA setup](https://claude.com/docs/cowork/hipaa-setup.md) · [Default model for your org](https://support.claude.com/en/articles/15330088) · [Using voice mode](https://support.claude.com/en/articles/11101966-using-voice-mode)
- **Manus:** [Desktop](https://manus.im/docs/features/desktop.md) · [Manus Flex](https://manus.im/docs/models/manus-flex.md) · [Parallel Tasks](https://manus.im/docs/features/parallel-tasks.md) · [Multi-modal](https://manus.im/docs/features/multi-modal.md)
- **CrewAI:** [Repository](https://github.com/crewAIInc/crewAI) · [Processes](https://docs.crewai.com/edge/en/concepts/processes.md) · [LLMs](https://docs.crewai.com/edge/en/concepts/llms.md) · [Memory](https://docs.crewai.com/en/concepts/memory.md) · [E2B sandbox tools](https://docs.crewai.com/edge/en/tools/ai-ml/e2bsandboxtools.md) · [Daytona sandbox tools](https://docs.crewai.com/edge/en/tools/ai-ml/daytona.md) · [Stagehand tool](https://docs.crewai.com/edge/en/tools/web-scraping/stagehandtool.md)
- **Dify:** [New Agent overview](https://docs.dify.ai/en/cloud/use-dify/build/new-agent/overview.md) · [Additional features](https://docs.dify.ai/en/cloud/use-dify/build/additional-features.md) · [LICENSE](https://github.com/langgenius/dify/blob/main/LICENSE)

</details>

## 🚦 Feature status: shipped, built, and still ahead

Three states, never blurred: **✅ available now**, **🧪 developed and waiting for the next release**, **🗓 planned or exploring**. To know what you can use today, trust only the first table.

### ✅ Available now · public `v0.1.36-beta.14` / committed baseline

| Capability | What you get · honest boundary |
|:--|:--|
| **Multi-role bots and team groups** | Each bot can have its own role, instructions, model, memory, tools and working directory; groups, departments and teams. Not one assistant in different hats. |
| **`coordinate_bots` teamwork** | A bot delegates to 1–4 teammates, consults, relays, requests rework and returns an acceptance receipt. You sign off. |
| **Real computer work** | Supported engines read/write files, run terminals, use browsers and call authorized tools on your machine, an isolated VM, a cloud desktop or a VPS. Varies by engine, model and authorization; local computer control is off by default. |
| **Bring your models, route uniformly** | Use CLI logins, API keys, OpenAI-compatible or local endpoints, or MengBot aggregation; `auto` / `fixed`. Availability depends on installed engines, signed-in accounts, keys and quota. |
| **Multi-engine voice basics** | The public baseline supports multi-engine speech synthesis, voice messages and basic realtime calls. Some adapters need configuration; Doubao is not connected yet. Independent TTS / ASR slots belong to the next release (🧪). |
| **Image and short-video generation in chat** | Generate images and short videos in a conversation. Requires a configured model and service; not unlimited or free by default, and not every model supports it. |
| **Local-first memory and backup** | `MEMORY.md`, workspace files and the data directory are local-first, with encrypted export backup. External models or connectors still receive the data needed for a request. |
| **Usage, tokens and latency traces** | Inspect local usage, token counts, latency traces and a trace inspector. Know where a task spent its budget. |
| **Composio app connectors** | Gmail, GitHub, Slack, Notion and more through Composio authorization, with per-bot tool permissions. Self-hosting needs your own key or integrations. |
| **MCP, skills and template marketplace** | Connect MCP servers, skills and marketplace templates. The repo actually ships **four built-in skills**; marketplace templates are optional and not every app is wired in by default. |
| **Routines, startup catch-up and Webhooks** | Routines run once, on an interval or on weekdays, with catch-up after startup. Webhooks bring events in. Local desktop routines stop when your computer is off; only the optional, separate My Cloud keeps running offline. |
| **Approval modes and permissions** | `ask` / `edits` / `auto` / `full` / `custom`, per-action approval, per-bot tool allowlists and takeover. The source default is `full`, not the strictest mode — tighten it per task. |
| **Chinese-first, 16 interface languages** | Simplified Chinese by default, with 15 additional language packs. Chinese-first is not Chinese-only. |
| **Electron desktop + Docker self-hosting + optional Cloud** | A finished local desktop app, or run the server with Docker on your own box or NAS. Optional Cloud is a separate service, not a free bundle with the desktop app. |
| **Public Windows x64 package** | Latest public `v0.1.36-beta.14` offers a Windows x64 installer and zip. macOS and Linux packaging configs exist, but there are no public prebuilt assets for them yet. |

### 🧪 Developed, waiting for the next release

> These six items are verified in the current development build and **are not in the public `v0.1.36-beta.14` package**. The formal Release notes and the UI of the version you install are authoritative.

| Capability | What is already built |
|:--|:--|
| **Explicit self-configured model types** | On generic OpenAI-compatible API instances, each model can declare `chat` or `realtime`; only actually supported types are selectable. A mislabeled model won’t be treated as chat, and automatic default / fallback picks only `chat`. |
| **Unified self-model registry** | One screen shows every self-configured model by seven categories, with source, readiness state and reason; read-only and redacted. Not every model can be reassigned to any category: dedicated image / video / TTS / ASR models still come through dedicated adapters. |
| **Independent TTS and ASR slots** | Seven slots in total: Chat / Image / Video / TTS / ASR / Realtime / Judge. Legacy voice settings migrate automatically for compatibility; changing speech synthesis no longer affects transcription. |
| **Unified routing for speaking, listening and calls** | Speech synthesis, speech input and realtime calls use MengBot routing. Explicit self-configured models take priority; local voice is not forcibly taken over by the cloud; a pinned model that is unavailable returns a clear error. More self-configured voice adapters are being added. |
| **Native video playback and provenance** | Videos generated in chat play in a native player automatically. The actual generating model and source are recorded with the attachment / usage entry instead of being passed off as old settings. |
| **Scheduled reconciliation for MengBot account charges** | The usage page switches between “MengBot actual charges” and “local records.” Account-level charges and local estimates are accounted separately, never summed together; reconciliation is read-only and does not write back to the local ledger. |

### 🗓 Planned / exploring · direction, not a promise

> These directions have real engineering grounding, but **no dates, no delivery commitment and no guarantee they land in any particular release**. The two Direction items are product-owner-approved design directions and are not scheduled for any release; the rest are Exploring / Ongoing, not committed backlog.

| Horizon | Direction | Where it stands / boundary |
|:--|:--|:--|
| **Direction · Product direction (owner-approved design discussion; unscheduled)** | Protocol expansion for generic self-configured OpenAI-compatible endpoints | The current development build can execute only `chat` and `realtime` (the public `v0.1.36-beta.14` does not yet have these explicit types); other types need an adapter first. Adding a label is not enough. |
| **Direction · Product direction (owner-approved design discussion; unscheduled)** | Upgrade voice metadata for role voices | Let voices supported by new TTS / call models enter role selection dynamically per model. The current call voice list is still partly static. |
| **Exploring** | Use an installed desktop client as an engine | For example DSH Desktop; design is under review, no commitment to integrate. |
| **Exploring** | More native Chinese image models | Tongyi Wanxiang, Jimeng, Hunyuan and others are candidates; aggregation is also an option. |
| **Exploring** | More domestic realtime voice adapters | MiniMax, iFlytek and others need endpoint models; Doubao is not connected yet. |
| **Exploring** | More cloud desktop / cloud phone backends | Under evaluation, self-hosted options first. |
| **Ongoing** | Localization, multilingual polish, real examples and docs | Continuous improvement so more people and tasks can get started smoothly. |

**We show our cards face up:** ✅ is installable today, 🧪 is built and waiting for release, 🗓 is still on the road. Keeping them apart is the minimum honesty a README owes you.

## 🎛️ Your models. Your voices. Your call.

**Models should be swappable parts, not a subscription your workflow is welded to.**

- **`mb:` MengBot aggregation** — call models through MengBot’s service with fewer keys to wire up. Models, quota and billing follow the official site and console.
- **`own:` bring your own** — your accounts, keys, OpenAI-compatible or local endpoints. You pick the models and quota; you manage credentials and bills.

The public baseline already resolves multiple providers uniformly: `auto` lets the router choose, `fixed` pins the choice. Available instances include Claude, Codex, Cursor, Grok, Kimi, Qwen, Gemini, Copilot, OpenCode, Pi, Mistral, DeepSeek and OpenAI-compatible endpoints, among others. Each depends on what is installed, signed in, keyed and left in your quota.

### Seven slots. Seven independent choices. 🧪

The next release breaks the single “voice on/off” switch into seven capabilities, each choosing its own model. This is developed and awaiting release; it is **not part of the public `v0.1.36-beta.14` package**:

| Slot | What it powers |
|:--|:--|
| **Chat** | Everyday conversation and getting work done |
| **Image** | Image generation |
| **Video** | Video generation |
| **TTS** | Turning text into speech |
| **ASR** | Turning your speech into text |
| **Realtime** | Live voice conversation |
| **Judge** | Judgment tasks you want on a dedicated model |

The model that drafts your copy doesn’t have to be the voice that reads it aloud. **TTS, ASR and Realtime are three separate configurations, not one toggle**; changing speech synthesis no longer affects transcription. Self-configured models declare an explicit type: chat stays chat, only supported types can be chosen, and an endpoint isn’t drafted into chat duty just because it speaks the same API dialect.

**Let’s be straight about the fine print:** image, video, text-to-speech, speech input and live voice all need configured services. They may use an account, key or quota and cost money — not unlimited or free by default. Whether they work out of the box or offline depends on the provider and adapter; there is no blanket promise.

> **Version note:** Seven independent slots and explicit custom-model types are capabilities for upcoming releases; they are not part of the public `v0.1.36-beta.14` package. Check the latest Release notes and the actual interface after installation.

## 🗺️ How it all fits together

The diagrams below explain structure and process. They are **not product screenshots, and do not mean every capability shown is already in the public package** — check the feature status above and the latest Release.

<p align="center">
  <img src="assets/readme/architecture.png" width="100%" alt="MengBot architecture diagram: people and teams enter the MengBot workbench, then pass through the bot team workspace and model routing layer to model providers. Side notes show the local-first data directory, optional deployment and security boundary." />
</p>

- **People → workbench.** Desktop · Electron, Web, Browser · PWA and self-hosting are shown as entry forms. Browser · PWA is browser-installable, not a claim that an official native mobile app has shipped; public availability follows Releases and the official site.
- **Workbench → team workspace.** Roles and workstations, sessions and group chat, tasks and schedules, memory and workspace files, skills / tools / MCP, connectors. This is where the team works, not just where messages pile up.
- **Workspace → routing → providers.** Requests go by capability to MengBot aggregation, your own OpenAI-compatible instances or dedicated adapters, then to mainstream models or BYOK. The three cards on the right are boundary notes, not data flows: local-first data directory (SQLite, workspace, attachments, usage), optional deployment (Cloud or self-hosted), and security boundary (keys stay server-side; permissions and approvals shape what bots can do).

**Local-first is not “never leaves your machine.”** Configuration, conversations, attachments, memory (`MEMORY.md`) and workspaces default to `~/.mengbot/`. When you call an external model or connector, or enable My Cloud, a cloud desktop or a remote execution backend, the data needed for that action goes to the corresponding service. The data directory is yours; so is the choice of models, tools and approvals.

### From brief to finished work

<p align="center">
  <img src="assets/readme/workflow.png" width="100%" alt="MengBot five-step workflow diagram: Understand, Assign, Execute, Relay & Accept, Deliver & Retain." />
</p>

**Understand → Assign → Execute → Relay & Accept → Deliver & Retain.** This is a collaboration illustration, not a recording or performance claim. Bots can delegate through `coordinate_bots` (1–4 teammates), consult, relay, request rework and return acceptance receipts; **you decide what passes**. We do not claim automatic peer review. Real paths bend with the task.

> If this is how you want your AI to work — you set the bar, the team delivers — [give MengBot a star](https://github.com/EternalNight996/mengbot/stargazers). It helps more people who do everything alone find it.

## Quick Start

Three ways in: **download** for speed, **source** for development, **Docker** for a server or NAS.

### A · Download the desktop app

Get the latest public build from [GitHub Releases](https://github.com/EternalNight996/mengbot/releases/latest). The prebuilt desktop assets currently published are a **Windows x64 installer and zip**.

- **Official Releases only.** Builds may be unsigned, so Windows may warn about an unknown publisher. Confirm the source is `EternalNight996/mengbot` before running anything.
- **macOS and Linux.** Packaging configs live in the repo, but there are currently no public prebuilt assets for either platform. Trust the actual files on Releases.

### B · Run from source (developers)

**You’ll need:** Node.js ≥ 24, pnpm 10.33.0 (pinned in `packageManager`) and at least one supported agent CLI installed and signed in, such as Claude or Codex. Without a usable agent CLI, the source may start, but you won’t have a working agent to chat with.

```bash
git clone https://github.com/EternalNight996/mengbot.git
cd mengbot
corepack enable
pnpm install --frozen-lockfile
```

Then open three independent terminals, all in the repo root:

```bash
# Terminal 1 — local server at http://127.0.0.1:8799
pnpm dev:server
```

```bash
# Terminal 2 — Vite frontend at http://127.0.0.1:5199
pnpm dev
```

```bash
# Terminal 3 — Electron desktop shell
pnpm dev:desktop
```

The first install downloads Electron and other binaries, so it needs network and a little patience. The desktop shell needs the first two processes; leave them running.

### C · Self-host with Docker

**Build the base image first, then start Compose:**

```bash
docker build -t mengbot:latest .
docker compose up -d --build
```

Then open [http://localhost:8080](http://localhost:8080). Compose binds to `127.0.0.1:8080` by default: reachable on this machine, not automatically exposed to the internet.

Don’t skip `docker build`. The first build pulls dependencies and images over the network and uses real CPU, RAM, disk and time; smaller machines take longer. The defaults are enough to start. See [.env.example](.env.example) when you need to change ports, bind address or data volumes. After launch, check status and logs:

```bash
docker compose ps
docker compose logs -f mengbot
```

Self-hosting gives you a runtime, not free model credits. For sign-in pairing, engine and model setup and access control, see the [official docs](https://docs.mengbot.com.cn/docs).

## 🎯 Who it’s for, and how to start

| You are | Hand over | You keep |
|:--|:--|:--|
| **A solo creator** | One bot as research editor, one on copy and proofreading, one assembling launch assets. | Taste, trade-offs and the final publish button. |
| **A developer** | Engineering bots read code, implement and run tests in a chosen workspace; a teammate checks docs or API differences and drafts release notes. | Tighten tool permissions first, then judge by diff, test output and receipt. |
| **Ops, support and research** | Routines for repetitive work, connectors for email, Issues, Slack and Notion, webhooks for events; research synthesizes, ops drafts and follows up, support sorts questions and drafts replies. | Nothing goes to a customer until you confirm it. |

**A brief you can steal (example):**

```text
Goal: Draft release notes for the new feature.
Split: Research checks related issues and changes; Engineering lists what users will see and what to watch for when upgrading; Comms turns it into one sharp post in English and Chinese.
Deliver: Each role includes its sources and open questions. Finish with a merged draft and an acceptance checklist.
Hard stops: Don’t publish externally, don’t bump the version, and ask before anything touching accounts, payments or deletions.
```

Every good brief has the same DNA: **a testable outcome, clear ownership and hard stops.** You can shorten it to one sentence — just don’t drop the acceptance bar or the guardrails. Start with one concrete job, not “run my company.”

## ❓ FAQ: the fine print up front

### Do I need my own API keys?

It depends. `mb:` routes through MengBot aggregation; `own:` brings your own accounts, keys or endpoints. Models, quota and billing through aggregation follow the official site and console. Voice, image, video and some connectors need their services and credentials configured first. Self-hosting may mean supplying your own keys for third-party services.

### Does local-first mean my data never goes to the cloud?

No. Configuration, conversations, attachments, memory (`MEMORY.md`) and workspaces default to your device in `~/.mengbot/`. Calling an external model or connector, or using an optional cloud service, sends the data needed for that action to the corresponding service. For sensitive work, choose models, tools and approval policies with that in mind.

### Do routines keep running when my computer is off?

Not local desktop routines. They run on your machine and stop locally when it powers off. Only the optional, separate **My Cloud** service can continue while your computer is offline. It is not a free feature bundled with the desktop app; availability and pricing live on the official site.

### Which platforms actually have installers?

The Electron shell can be packaged for Windows, macOS and Linux, and those packaging configs are in the repo. Right now the latest public GitHub Release provides only a **Windows x64 installer and zip**. No public prebuilt macOS or Linux assets exist at the moment. Trust the actual files on Releases.

### Is MengBot free?

The main application is open source under Apache-2.0. You can use, modify and self-host it without paying a license fee, subject to the license. Model calls, third-party connectors, voice / image / video services and optional My Cloud can cost money; prices and plans live on the official site. Sponsorship is voluntary and never gates features.

### Why do some screenshots say “Dev build · next-release capability”? Can I use that today?

All six images were captured from real build artifacts (dist frontend + dist-server) of the current workspace development build in an isolated demo workspace; they are **not a test of the public `v0.1.36-beta.14` installer**. The first two only render the committed-baseline team UI with script-injected seed dialogue from the demo workspace — they do not prove real multi-agent task pickup, tool execution or model reporting, and the dialogue is not real model output. The other four come from the same development build and show capabilities built for the next release, not included in the public beta.14. Model catalogs, prices and readiness states are local-stub demo data — not real model output, real quotes or real charges. For what works today, read only the ✅ table above.

### Can I get unlimited free images, video and voice?

No such promise. Image, video, TTS, ASR and Realtime each need a configured model or service; they may consume quota and cost money. Free tiers, pricing and offline support depend on your provider and adapter. The public baseline includes multi-engine voice basics and image / short-video generation in chat; independent TTS / ASR slots are 🧪 next-release work.

## 🤝 Contributing: turn 🗓 into ✅

MengBot is still taking shape. The best way to improve it is unglamorous: do real work with it, name what got in your way, or fix it.

- **Report bugs and share workflows:** search existing [Issues](https://github.com/EternalNight996/mengbot/issues), then open one with the version, steps to reproduce and expected result.
- **Send code or docs:** read [CONTRIBUTING.md](CONTRIBUTING.md) first, and [AGENTS.md](AGENTS.md) before changing code. Docs fixes, usage examples, translations, tests and adapter improvements all count.
- **Big changes first:** open an Issue to agree on the problem and approach. Want to push a Next or Exploring direction? Start the discussion and claim it.

```text
Fork → create a branch → make a focused change → pnpm typecheck && pnpm lint && pnpm test → open a PR
```

Run `pnpm typecheck`, `pnpm lint` and `pnpm test` before opening a PR; run `pnpm i18n:check` too if you touch locale files. UI changes need before/after screenshots or a clip per the contributing guide. Explain what changed, why and how you verified it.

## 📄 Open source, sponsorship and license

Bots that read and write files, run commands and touch your accounts and projects shouldn’t be a box you simply trust. **The main app is Apache-2.0.** Inspect how models are routed, conversations stored and approvals requested; modify it, self-host it, or contribute just the adapter your team needs. Open source is not an automatic guarantee of security or quality, but it keeps the right to improve the tool with the people who use it.

Stuck, curious about a workflow, or holding an adapter we need? Come to [Issues](https://github.com/EternalNight996/mengbot/issues). Ways to connect and sponsor are in [SPONSOR.md](SPONSOR.md); sponsorship is voluntary and never gates features. Learn about the product and optional services at [mengbot.com.cn](https://www.mengbot.com.cn/).

**If MengBot is the team you’ve been looking for, [star the repo](https://github.com/EternalNight996/mengbot/stargazers).** Help the next person carrying a whole pile of work alone find a team they can hand it to — and help open-source AI teams grow into something worth switching to.

### License

- Main application: [LICENSE](LICENSE) (Apache-2.0). Commercial use, self-hosting and modification are permitted; keep the applicable copyright and license notices.
- Third-party components, assets, templates and trademarks: see [NOTICE](NOTICE), [LICENSING.md](LICENSING.md), [TRADEMARKS.md](TRADEMARKS.md) and the `licenses/` distributed with packages. Their attribution and terms are governed by those files.

<p align="center"><sub>© 2026 惠州市梦游科技有限公司 · MengBot · <a href="https://www.mengbot.com.cn/">mengbot.com.cn</a></sub></p>
