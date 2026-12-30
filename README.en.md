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
  <img src="assets/readme/hero-en.png" width="100%" alt="MengBot original brand artwork: Your AI team. Not another chat box. The deer emblem sits at the center, orbited by five roles." />
</p>

<p align="center"><sub>Original brand artwork, not a product screenshot. Real development-build UI is below ↓</sub></p>

<p align="center">
  <img src="https://img.shields.io/badge/Multi%20Role%20Team-7C5CFF?style=for-the-badge" alt="Multi Role Team" />
  <img src="https://img.shields.io/badge/Real%20Actions-22C55E?style=for-the-badge" alt="Real Actions" />
  <img src="https://img.shields.io/badge/Model%20Freedom-F59E0B?style=for-the-badge" alt="Model Freedom" />
  <img src="https://img.shields.io/badge/Local%20First-06B6D4?style=for-the-badge" alt="Local First" />
  <img src="https://img.shields.io/badge/Independent%20Voice-EC4899?style=for-the-badge" alt="Independent Voice" />
  <img src="https://img.shields.io/badge/China--Friendly-EF4444?style=for-the-badge" alt="China Friendly" />
</p>

<p align="center"><a href="https://github.com/EternalNight996/mengbot/releases/latest"><strong>⬇ Download latest</strong></a> (Windows x64) · <a href="https://docs.mengbot.com.cn/docs"><strong>Docs</strong></a> · <a href="#quick-start"><strong>Source / Docker</strong></a> · <a href="README.md"><strong>中文</strong></a> · <a href="https://github.com/EternalNight996/mengbot/stargazers"><strong>⭐ Star</strong></a> · <a href="https://github.com/EternalNight996/mengbot/fork"><strong>🍴 Fork</strong></a></p>

## 🟣 See it running

> **Look first.** These four screens are from the current development build’s AI settings. Click any one for the full 1600×900 original.

<p align="center">
  <a href="assets/readme/screenshots/model-routing.png"><img src="assets/readme/screenshots/model-routing.png" width="100%" alt="Dev-build UI screenshot: the AI settings page with a self-configured model entry and seven capability cards pinned to models, sourced from MengBot aggregation and BYO." /></a>
</p>

<p align="center"><sub><strong>🧪 Dev build live · Model freedom</strong>　Seven capabilities, each pinned to a model. MengBot aggregation and BYO on one screen.</sub></p>

| 🗂️ Self-configured models · Unified registry | 🎙️ Independent voice · Three live routes |
|:--:|:--:|
| <a href="assets/readme/screenshots/self-models.png"><img src="assets/readme/screenshots/self-models.png" width="100%" alt="Dev-build UI screenshot: a read-only unified self-configured model registry with seven category counters and demo models, sources, adapter types and readiness." /></a> | <a href="assets/readme/screenshots/voice-settings.png"><img src="assets/readme/screenshots/voice-settings.png" width="100%" alt="Dev-build UI screenshot: active voice routes for speech synthesis, speech input and realtime calls shown as three separate rows with demo models and readiness." /></a> |
| <sub><strong>🧪 Unified registry</strong>　Every self-configured model, source, type and readiness state at a glance.</sub> | <sub><strong>🧪 Independent voice</strong>　Speech synthesis, speech input and realtime calls live on separate rows.</sub> |

<p align="center">
  <a href="assets/readme/screenshots/voice-pricing.png"><img src="assets/readme/screenshots/voice-pricing.png" width="82%" alt="Dev-build UI screenshot: speech synthesis detail page with auto-fit or pinned-model choices and a demo list of speech models from different sources and billing modes." /></a>
</p>

<p align="center"><sub><strong>🧪 Dev build live · Speech selection</strong>　Auto-fit or pin one model. Demo prices are not vendor quotes.</sub></p>

<p><sub><strong>About these screenshots:</strong> All four are <strong>real development-build UI</strong> (real dist frontend + dist-server artifacts from the current workspace) captured in an isolated demo workspace. <strong>They are not a test of the public v0.1.36-beta.14 installer.</strong> Roles, model catalogs, prices / quota and readiness states are local-stub demo data — not real model output, real billing or vendor quotes. All four show capabilities built for the next release, not included in public beta.14. The footer label “演示工作区 · 演示数据” is an external annotation added to the screenshot, not product UI or a button.</sub></p>

> **In one line: choose models freely, configure voice separately.**

## 🟠 Why MengBot

> **Not another chat box. A team with roles, memory and hands that can take the work.**

Models can already write, research and call tools. What you lack isn’t a cleverer answer — it’s someone to take the work, finish it and hand it back.

- 🧑‍💼 **A team with real roles** — Every bot gets a persistent role, memory, tools and workstation. `coordinate_bots` delegates to 1–4 teammates for consults, relay, rework and an acceptance receipt. **You sign off.**
- 🛠️ **Hands, not just advice** — With authorization, bots read and write files, run terminals, use a browser and control a computer. Backends range from your machine to an isolated VM, cloud desktop or VPS, depending on engine, model and permission; local control is off by default.
- 🎛️ **Models on your terms** — Bring CLI logins, API keys, OpenAI-compatible or local endpoints, or use MengBot aggregation. `auto` / `fixed` routing; availability depends on installed engines, signed-in accounts, keys and quota.
- 🇨🇳 **Built with Chinese users first** — rare on the open-source, self-hostable side: Chinese-first + full domestic stack. Simplified Chinese is the default UI, with complete Chinese docs. MengBot’s aggregated catalog directly offers domestic text, image, video and voice models such as DeepSeek, Doubao / Seedream / Seedance, Kimi, Zhipu GLM, MiniMax Speech, MOSS realtime voice and `wand-asr-v1` (subject to the live catalog) — no need to wire up a key for every vendor. You can also bring domestic CLIs and compatible endpoints.
- 🎙️ **Voice, unbundled** — The public baseline already has multi-engine speech synthesis, voice messages and basic realtime calls. Independent TTS / ASR slots are 🧪 next-release. The model that writes your copy needn’t be the voice that reads it.
- 🧠 **Local-first memory and tools** — `MEMORY.md` / workspace stay local-first. Composio connectors, MCP / skills, routines and Webhooks plug in. Tighten approvals per task — **the source default is `full`, not the strictest mode**.

## 🔵 How it compares

> **Not who’s strongest — who fits.** Five direct references: **OpenMausBot** is the open-source, local-first rival in the same lane; **Grok Bot** is the xAI / Cursor commercial hosted reference; **WorkBuddy** is Tencent’s closed-source, China-first office-agent workstation; **DSH (DeepSeek Harness)** is DeepSeek’s open-source, plugin-first agent harness. All five can act; they differ in openness and ownership, team shape, China experience and delivery focus.

| Dimension | <img src="assets/readme/icons/mengbot.png" width="24" height="24" alt="MengBot"> 🟣 **MengBot** | <img src="assets/readme/icons/openmausbot.png" width="24" height="24" alt="OpenMausBot"> **OpenMausBot** (MausBot) | <img src="assets/readme/icons/grokbot.png" width="24" height="24" alt="Grok Bot"> **Grok Bot** | <img src="assets/readme/icons/workbuddy.png" width="24" height="24" alt="WorkBuddy"> **WorkBuddy** | <img src="assets/readme/icons/dsh.png" width="24" height="24" alt="DeepSeek Harness"> **DSH** (DeepSeek Harness) |
|:--|:--|:--|:--|:--|:--|
| **What it is** | Open-source, Chinese-first, local-first finished desktop workbench for an AI bot team. | Open-source, local-first team-of-bots chat desktop; an independent Grok Bot alternative. | Commercial hosted AI teammates from xAI / Cursor; desktop + mobile sync. | Closed-source commercial office AI-agent workstation from Tencent Cloud’s CodeBuddy team: reports, spreadsheets, slides, analysis. | DeepSeek’s open-source agent harness (developer preview): “everything is a plugin”, desktop + local Web UI. |
| **Open source / license** | ✅ Main app Apache-2.0. | ✅ Apache-2.0. | Closed-source commercial; not self-hostable. | Closed-source commercial (Tencent); no open-source client found. | ✅ MIT; source public, modifiable and extensible. |
| **Deployment / data** | Electron desktop + self-hosting + local-first; optional MengBot aggregation / Cloud; external calls send required data out. | Local harness on `127.0.0.1`; data in `~/.openmausbot`; your CLI accounts; cloud computers via third parties such as Boat. | Vendor-hosted cloud; persistent per-user cloud computer; work continues after the laptop closes; not self-hostable. | Windows / macOS desktop + Web; authorized local files plus cloud sandbox dual mode; closed commercial, enterprise terms per official docs. | MIT open source; desktop on macOS (Apple silicon) / Windows 64, or `npx` local Web UI at `127.0.0.1:3080`; runs locally, model inference mainly through DeepSeek cloud models. |
| **Multi-role team** | ✅ Persistent role bots with their own instructions / model / memory / tools / working folder; groups / departments / teams; `coordinate_bots` delegates to 1–4 teammates for consults, relay, rework and acceptance receipts. | ✅ Every bot gets its own personality / memory / model / computer / apps; Rooms / Channels / departments / importable team templates. | ✅ Multiple named Bots with jobs and compounding context; parallel work, collaboration and routines. | ✅ Parallel multi-agent / multi-task collaboration, each with a workspace; task/project-oriented rather than a persistent role-bot chat team. | ◐ Experimental Agent teams, Subagents, Experimental Scheduled tasks and plugins; a general harness, not a finished role-team workflow. |
| **Real actions** | ✅ Files / terminal / browser / computer; local machine, isolated VM, cloud desktop or VPS; local control off by default. | ✅ Cloud Linux desktop / isolated Local VM / your own computer + Composio; host control on macOS / Windows x64, Ubuntu with conditions. | ✅ Persistent cloud computer with browser / filesystem / terminal; optional local-computer commands asked every time by default. | ✅ Authorized local folders, batch files, scripts; delivers reports / Excel / PPT / Word / PDF / code / webpages; cloud sandbox. | ✅ Local files / data / docs / code / research / background scripts / terminal; plugins extend tools and UI. |
| **Bring your models** | ✅ CLI logins / API keys / OpenAI-compatible or local endpoints + optional MengBot aggregation. | ✅ Claude / Codex local CLIs, Grok Build, custom CLIs; OpenRouter / Fireworks / DeepSeek / Cline / compatible endpoints and Qwen / Kimi / MiniMax drivers. | Hosted capabilities inside paid xAI / Cursor plans; third-party models / BYOK **not verified**. | ✅ Built-in Kimi, MiniMax, Zhipu GLM, DeepSeek, Hunyuan and other domestic models; custom API keys supported (China-site official material); plans/credits per official site. | Official product page centres on DeepSeek models; open plugins can extend it, third-party models / BYOK **not verified in this review**. |
| 🇨🇳 **China-friendly** ⭐ | 🟣 **Rare among open-source, self-hostable options: Chinese-first + full domestic stack** — Simplified Chinese default / Chinese docs; live aggregated catalog covers DeepSeek, Doubao / Seedream / Seedance, Kimi, Zhipu GLM, MiniMax Speech, MOSS and `wand-asr-v1` without wiring every vendor key; bring domestic endpoints too. | ✅ Ships Simplified / Traditional Chinese and other locales; DeepSeek / Qwen / Kimi / MiniMax drivers exist. Official README highlights Claude / Codex / Grok Build; domestic models and voice need assembling. | Official material centres on Grok / Cursor’s global hosted stack; Simplified Chinese UI, domestic models, mainland payment / availability **not verified**. | ✅ **Strong home-market office player**: Chinese-first, several domestic models built in, WeCom / Tencent Docs / Tencent Meeting ecosystem and local support. | ✅ DeepSeek’s domestic foundation; bilingual official material and an active open-source community; open but lower-level and in preview. |
| **Voice** | ✅ Public baseline: multi-engine TTS, voice messages, basic realtime calls; 🧪 next release: independent TTS / ASR / Realtime slots and unified routing; aggregated defaults include a domestic stack such as MiniMax Speech / MOSS / `wand-asr-v1`. | ✅ Per-bot voice / alerts / calls; TTS: ElevenLabs, Fish Audio, Grok, Mac voices, Chatterbox; STT: Apple on macOS, Fish Audio on Windows / Linux. | **Not verified** in this review. | Independent TTS / ASR / Realtime slots **not verified**. | Official page lists **Voice input (experimental)**; independent TTS / realtime calls **not verified**. |
| **Platforms / cost** | Open-source app free; models / optional services extra. Public desktop currently **Windows x64**; macOS / Linux via source or Docker; mobile planned 🗓. | Open-source and free; BYO / third parties paid separately. Broader public packages: signed macOS Intel/ARM dmg, Windows x64, Ubuntu / Fedora. | Included with paid plans such as SuperGrok / Cursor (see official terms); desktop macOS/Win/Linux + mobile iOS/Android. | Windows / macOS + Web; phone can send tasks via Slack / Telegram / Discord / WeCom / Feishu / DingTalk / QQ to run on your computer; free / Pro / Enterprise plans per official site. | MIT, free; desktop macOS / Windows + Web; model usage and quota per DeepSeek official terms; currently a developer preview. |

<p><sub><strong>Legend:</strong> ✅ stated in official material　◐ partial / experimental / needs configuration　<strong>Unverified ≠ unsupported</strong>　🧪 developed, awaiting release　🗓 planned.<br /><strong>Official public sources as of 2026-12-21; qualitative comparison only — not an independent benchmark or ranking. Competitor strengths are stated fairly.</strong> Full boundaries, evidence and sources → <a href="docs/COMPARISON.md">docs/COMPARISON.md</a>. Icons are official product marks for identification only; trademarks belong to their owners.</sub></p>

> **Credit where due:** OpenMausBot has built an open-source local-first AI team with broader platform packages; Grok Bot sets the hosted bar for always-on cloud and mobile sync; WorkBuddy is a serious force in Chinese office deliverables, Tencent ecosystem and phone-to-PC messaging control; DSH has a strong open plugin architecture and DeepSeek foundation — and is already one of the desktop engines MengBot can drive (🧪). **MengBot’s difference: open-source ownership × Chinese-first × one-stop domestic text/image/video/voice aggregation × a finished role-based team that delegates and accepts work.**

**Pick your lane**

- 🟣 **Open-source ownership, Chinese-first polish, one-stop domestic models & voice, local data** → **MengBot**
- 🟠 **Open-source local team, existing Claude / Codex / Grok subscriptions, broadest desktop packaging** → OpenMausBot
- ⚫ **Happy to pay, want zero ops, always-on cloud and a native mobile app now** → Grok Bot
- 🟢 **Need Tencent office ecosystem, heavy PPT / Excel / report delivery, or phone-message remote control of your PC** → WorkBuddy
- 🔵 **Want DeepSeek’s open foundation for plugins / deep extension, or need DSH as an engine** → DSH (or plug the DSH desktop client into MengBot 🧪)

**When not to pick MengBot**

- **You need a public macOS / Linux desktop package or native mobile app today** → OpenMausBot / Grok Bot are more ready; phone-message remote office work points to WorkBuddy. MengBot mobile is catching up.
- **Your main job is PPT / Excel / reports inside Tencent’s office ecosystem** → WorkBuddy is the more direct fit.
- **You want to write plugins or only need a low-level open agent harness** → DSH is lower-level and freer; MengBot is a finished team workbench that can also use DSH as an engine.
- **No data may ever leave the device / fully offline** → local-first is not offline-only; external models and connectors still receive the data needed for a request.


## 🟢 Feature status

> **Three tables, three states, never blurred.** ✅ usable today; 🧪 built and waiting for release; 🗓 still ahead.

### ✅ Shipped｜usable now (public `v0.1.36-beta.14`)

| Area | What works today | Key boundary |
|:--|:--|:--|
| 👥 **Teamwork** | Persistent role bots, groups / departments / teams; `coordinate_bots` delegates to 1–4 teammates for consults, relay, rework and acceptance receipts. | You sign off; no automatic peer approval claimed. |
| 🛠️ **Real execution** | Supported engines read/write files, run terminals, use browsers and authorized computer control; local machine / isolated VM / cloud desktop / VPS. | Depends on engine, model and permission; local control is off by default. |
| 🎛️ **Bring your models** | CLI logins, API keys, OpenAI-compatible or local endpoints, or MengBot aggregation; `auto` / `fixed`. | Availability depends on installed engines, accounts and quota. |
| 🎙️ **Multi-engine voice basics** | Multi-engine TTS, voice messages and basic realtime calls. | Some adapters need setup; Doubao not connected yet; independent slots are 🧪. |
| 🎨 **Images and short video** | Generate images and short videos right in chat. | Configured models and services required; not unlimited or free; not every model supports it. |
| 🧠 **Local memory and usage** | `MEMORY.md`, workspace, encrypted export backup; local usage, tokens, latency traces and inspector. | Local-first is not offline-only; external calls send necessary data. |
| 🔌 **Tools and ecosystem** | Composio (Gmail / GitHub / Slack / Notion etc.) with per-bot tool permissions; MCP, skills and template marketplace; 4 built-in skills. | Self-hosting needs your own Composio key / integrations; not every app works out of the box. |
| ⏰ **Routines and Webhooks** | Once / interval / weekdays + startup catch-up + Webhooks. | Local desktop routines stop at shutdown; only optional, separate My Cloud continues offline. |
| 🛡️ **Approvals and permissions** | `ask` / `edits` / `auto` / `full` / `custom`, per-action approval, per-bot allowlists and takeover. | **Source default is `full`, not the strictest mode** — tighten per task. |
| 🖥️ **Desktop, self-hosting and languages** | Electron desktop + Docker self-hosting + optional Cloud; Chinese-first with 16 UI languages. | Public assets: Windows x64 installer + zip only; macOS / Linux packaging configs exist, no public prebuilt assets yet. |

### 🧪 Built｜waiting for the next release

> Verified in the current development build, **not in the public `v0.1.36-beta.14` package**. Formal Release notes and the installed UI are authoritative.

| Capability | What has been built | Status / boundary |
|:--|:--|:--|
| 🧩 **Explicit self-configured model types** | On generic OpenAI-compatible instances each model may declare `chat` / `realtime`; automatic default / fallback chooses only `chat`. | Only actually supported types are selectable; other types need dedicated adapters. |
| 🗂️ **Unified self-model registry** | One read-only, redacted screen shows self-configured models by seven categories, source, readiness and reason. | Not arbitrary relabeling across seven types; dedicated image / video / TTS / ASR keep dedicated adapters. |
| 🎚️ **Independent TTS / ASR slots** | Seven slots: Chat / Image / Video / TTS / ASR / Realtime / Judge; legacy voice settings migrate automatically. | Changing TTS no longer affects transcription; the public package still uses the old voice slot. |
| 🧭 **Unified voice routing** | Speaking, listening and calls route through MengBot; explicit self-config wins; local voice is not forcibly taken over by cloud; unavailable pinned models return a clear error. | More self-configured voice adapters included; legacy ambiguous config has compatibility limits. |
| 🎬 **Native video playback and provenance** | Videos generated in chat play in a native player; actual generating model and source are written to the attachment / usage entry. | Never substitute current settings for historical model; missing fields in old attachments are not invented. |
| 🧾 **Scheduled actual-charge reconciliation** | Usage switches between “MengBot actual charges” and “local records”; account-level charges and local estimates are accounted separately. | Account-scoped, read-only, never writes back to the local ledger; estimates differ from final settlement. |
| 🖥️ **Desktop engine integration (DeepSeek Harness)** | Use an installed DeepSeek Harness desktop client as an engine / controlled session, reusing turn, tool and approval plumbing. | Current development-build capability, not in public beta.14; real screenshot awaits an authorized demo environment. |

### 🗓 Future｜no dates promised

> **Unscheduled, no dates, subject to change**; what ships is defined by formal Releases.

| Stage | Direction | Notes / boundary |
|:--|:--|:--|
| 🚀 **Priority · move fast** | 📱 **Mobile-first, as soon as possible** | Make the phone a first-class entry point for delegation, progress, approvals, takeover and results — not only desktop/browser. Native mobile has not shipped yet. |
| 🚀 **Priority · move fast** | 🔗 **Phone ↔ desktop and cloud** | Connect your phone remotely to your desktop workspace and optionally MengBot Cloud; delegate, approve, accept or continue anytime (direction, details not fixed). |
| 🚀 **Priority · move fast** | 🧩 **Codex Desktop integration** | After the DeepSeek Harness desktop engine integration, connect Codex Desktop too so more installed clients become callable engines (unreleased). |
| 🟣 **Direction · approved design** | Generic self-configured endpoint protocols | Current dev build executes only `chat` / `realtime`; public beta.14 lacks explicit types. Other types need an adapter first; a label is not enough. |
| 🟣 **Direction · approved design** | Role voice metadata upgrade | New voices from TTS / call models can enter role selection dynamically per model; the current call voice list is partly static. |
| 🔵 **Exploring** | More native domestic image models | Tongyi Wanxiang / Jimeng / Hunyuan candidates; aggregation is also an option. |
| 🔵 **Exploring** | More domestic realtime voice adapters | MiniMax / iFlytek etc. need endpoint models; Doubao not connected yet. |
| 🔵 **Exploring** | More cloud desktop / cloud phone backends | Self-hosted first; evaluating third parties. |
| 🟢 **Ongoing** | Localization, multilingual polish, docs and real examples | Continuous improvement so more people and tasks can get started. |


## 🗺️ Architecture and five-step workflow

<p align="center"><img src="assets/readme/architecture.png" width="100%" alt="MengBot architecture illustration: people / teams → workbench → bot team workspace → model routing → model providers; side notes for local data, optional deployment and security boundary." /></p>

<p align="center"><img src="assets/readme/workflow.png" width="100%" alt="MengBot five-step collaboration illustration: Understand, Assign, Execute, Relay &amp; Accept, Deliver &amp; Retain." /></p>

These are product structure and collaboration illustrations, **not live screenshots, recordings or performance claims**; next-release items shown follow the status above. **Local-first is not “never leaves your machine”:** configuration, conversations, attachments, `MEMORY.md` and workspaces default to `~/.mengbot/`; external models or connectors receive the data needed for the request. The flow is Understand → Assign → Execute → Relay &amp; Accept → Deliver &amp; Retain. You decide what passes; we do not claim automatic peer review.


<a id="quick-start"></a>

## 🟡 Quick Start

> **Want to use it now? Download the latest Windows x64 build.** Source and Docker are below — expand when needed.

### ⬇️ Download (fastest)

Get the latest public build from [GitHub Releases](https://github.com/EternalNight996/mengbot/releases/latest). Current prebuilt assets: **Windows x64 installer + zip**.

> **Official Releases only.** Builds may be unsigned; Windows may warn about an unknown publisher. macOS / Linux use source or Docker for now; public assets follow Releases.

<details>
<summary><strong>🛠️ Run from source (developers)</strong></summary>

You’ll need **Node.js ≥ 24**, **pnpm 10.33.0** (pinned in `packageManager`) and at least one supported agent CLI installed and signed in, such as Claude or Codex.

```bash
git clone https://github.com/EternalNight996/mengbot.git
cd mengbot
corepack enable
pnpm install --frozen-lockfile

# Then open three independent terminals, all in the repo root:
pnpm dev:server    # local server → http://127.0.0.1:8799
pnpm dev           # Vite frontend → http://127.0.0.1:5199
pnpm dev:desktop   # Electron shell (needs the first two processes)
```

The first install downloads Electron and other binaries, so it needs network. Without a usable agent CLI, the source may start but you won’t have a working agent to chat with.

</details>

<details>
<summary><strong>🐳 Self-host with Docker (server / NAS)</strong></summary>

**Build the base image first, then start Compose:**

```bash
docker build -t mengbot:latest .
docker compose up -d --build
```

Then open [http://localhost:8080](http://localhost:8080). Compose binds to `127.0.0.1:8080` only by default and does not expose it to the internet. Don’t skip `docker build`: the first build pulls dependencies and images over the network and uses CPU, RAM, disk and time. Defaults are enough to start; see [.env.example](.env.example) for ports / bind address / volumes. Self-hosting does not include model credits; sign-in pairing, engine and model setup are in the [official docs](https://docs.mengbot.com.cn/docs).

</details>

## 🟣 FAQ · Straight answers

<details>
<summary><strong>Open the seven common questions</strong></summary>

- **Do I need my own API keys?** Not necessarily. `mb:` uses MengBot aggregation; `own:` brings your accounts, keys or endpoints. Models, quota and billing through aggregation follow the official site and console. Voice / image / video and some connectors need configured services; self-hosting may need your own third-party keys.
- **Does local-first mean my data never reaches the cloud?** No. Configuration, conversations, attachments, `MEMORY.md` and workspaces default to `~/.mengbot/`. Calling an external model or connector, or using an optional cloud service, sends the data needed for that request to the corresponding service.
- **Do routines keep running when my computer is off?** Not local desktop routines: they stop locally at shutdown. Only the optional, separate My Cloud continues while your computer is offline; it is not a free bundled desktop feature, and availability and pricing live on the official site.
- **Which platforms have public installers?** Currently only a Windows x64 installer and zip. macOS / Linux have Electron packaging configs but no public prebuilt assets yet; trust Releases.
- **Is it free?** The main app is Apache-2.0: use, modify and self-host without a license fee. Model calls, third-party connectors, voice / image / video services and optional My Cloud can cost money; prices live on the official site. Sponsorship is voluntary.
- **Are the screenshots real?** All four are real development-build UI (real build artifacts, not mockups or composited interfaces) captured in an isolated demo workspace. Roles, model catalogs, prices / quota and readiness states are local-stub demo data — not real billing, model output or vendor quotes. They show next-release capabilities not included in public beta.14, and are not a public-installer test.
- **Does it auto-review or auto-accept work?** We don’t claim that. MengBot provides delegation, consults, relay, rework and acceptance receipts; you decide what passes. “Relay / Accept” is an acceptance gate, not robots approving each other and shipping automatically.

</details>

## 🟣 Build it with us

> **⭐ Star helps more people find it; 🍴 Fork makes it your own AI team.**

**[⭐ Star MengBot](https://github.com/EternalNight996/mengbot/stargazers) · [🍴 Fork your version](https://github.com/EternalNight996/mengbot/fork)**

Questions or workflow ideas? Open an [Issue](https://github.com/EternalNight996/mengbot/issues). Before code or docs, read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md): `Fork → branch → focused change → pnpm typecheck && pnpm lint && pnpm test → PR`; run `pnpm i18n:check` too if you touch locales. Sponsorship is voluntary — see [SPONSOR.md](SPONSOR.md). Learn more at [mengbot.com.cn](https://www.mengbot.com.cn/).

### License

- Main application: [LICENSE](LICENSE) (Apache-2.0). Commercial use, self-hosting and modification are permitted; keep the applicable copyright and license notices.
- Third-party components, assets, templates and trademarks: see [NOTICE](NOTICE), [LICENSING.md](LICENSING.md), [TRADEMARKS.md](TRADEMARKS.md) and the `licenses/` distributed with packages. Their attribution and terms are governed by those files.

<p align="center"><sub>© 2026 惠州市梦游科技有限公司 · MengBot · <a href="https://www.mengbot.com.cn/">mengbot.com.cn</a></sub></p>
