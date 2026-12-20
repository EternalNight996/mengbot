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
- 🎙️ **Voice, unbundled** — The public baseline already has multi-engine speech synthesis, voice messages and basic realtime calls. Independent TTS / ASR slots are 🧪 next-release. The model that writes your copy needn’t be the voice that reads it.
- 🧠 **Local-first memory and tools** — `MEMORY.md` / workspace stay local-first. Composio connectors, MCP / skills, routines and Webhooks plug in. Tighten approvals per task — **the source default is `full`, not the strictest mode**.

## 🔵 How it compares

> **Not who’s strongest — who fits.**

| Product | Form | Open source · Deployment | Multi-role team | Bring your models | Hands-on | Voice |
|:--|:--|:--|:--|:--|:--|:--|
| 🟣 **MengBot** | Open-source desktop workbench (Electron) | ✅ Apache-2.0; local-first + self-host | ✅ Persistent role bots; delegate / relay / rework / acceptance receipt | ✅ CLI / key / compatible endpoints + optional aggregation | ✅ Files / terminal / browser / computer; local control off by default | ✅ Multi-engine TTS / call basics; independent TTS·ASR slots 🧪 |
| **OpenClaw** | Self-hosted personal assistant / gateway | ✅ MIT; self-hosted, local state | ✅ Native multi-agent + Team preset; sub-agents return results for review | ✅ Many providers / OAuth / Ollama / vLLM | ✅ Files / exec / browser / sandbox; configure sandboxing | ✅ TTS / STT / Talk; full-duplex calls via official Voice Call plugin |
| **Claude Cowork** | Knowledge work in Claude; unified experience varies by plan / admin | Closed-source commercial; not self-hostable | ◐ Subagents / parallel workflows + Projects; not independent role bots | ◐ Official docs show Claude models only; BYOK unverified | ✅ Local folders, browser, computer use; Chrome works independently | ◐ Bidirectional voice in unified experience; Legacy only guarantees dictation |
| **Manus** | Cloud-hosted general agent + Studio for local runs | Closed-source commercial; cloud sandbox by default, not self-hostable | ◐ Parallel Tasks / Wide Research; tasks, not fixed-role bots | ✅ Built-in models use credits; Flex beta is main-reasoning BYOK only | ✅ Studio: local files / terminal / hardware + Computer Use | ◐ TTS / STT / meeting transcription; full-duplex realtime calls unverified |
| **CrewAI** | Python multi-agent framework (Crews + Flows) | ✅ Core MIT; runs on your Python / infra; AMP separate | ✅ Role-based Crews + manager delegation; Memory must be explicitly enabled | ✅ Native multi-provider + LiteLLM; BYOK | ◐ Tool-driven execution (E2B / Daytona / Stagehand etc.) | Unverified native TTS / ASR / Realtime; needs external tools |

<p><sub><strong>Legend:</strong> ✅ first-class native capability per official docs　◐ partial / needs config, plugins or a specific plan　Unverified ≠ unsupported　🧪 developed, awaiting release.<br /><strong>Qualitative comparison only, not a ranking. Official docs as of 2026-12-20.</strong> <strong><a href="docs/COMPARISON.md">Full boundaries, Dify note and official sources →</a></strong></sub></p>

**Pick your lane**

- 🟣 **Open-source finished product, your own model accounts, local data** → MengBot
- 🟠 **Drive your own hardware or assistant from Telegram / Slack** → OpenClaw
- 🔵 **Already use Claude for research / docs and are fine with closed source** → Cowork
- 🟢 **Want results with less agent babysitting, cloud and credits are okay** → Manus
- 🟡 **Want to code production multi-agent flows** → CrewAI (or adjacent Dify)

**When not to pick MengBot**

- **All data must never leave the device / fully offline** → local-first is not offline-only.
- **You need a public macOS / Linux installer today** → public assets are Windows x64 only; use source or Docker, or wait for a later release.
- **You need ready-made full-duplex phone calls** → OpenClaw’s official Voice Call plugin fits better (third-party voice accounts required); MengBot’s independent voice slots and more self-configured adapters are still next-release work.

## 🟢 Feature status

> **Three states, never blurred.** ✅ usable today; 🧪 built and waiting for release; 🗓 still ahead.

### ✅ Shipped｜usable now (public `v0.1.36-beta.14`)

- 👥 **Teamwork** — Persistent role bots, groups / departments / teams; `coordinate_bots` delegates to 1–4 teammates for consults, relay, rework and acceptance receipts. You sign off.
- 🛠️ **Real execution** — Supported engines read/write files, run terminals, use browsers and authorized computer control; backends include your machine, an isolated VM, cloud desktop or VPS; local control is off by default.
- 🎛️ **Bring your models** — CLI logins, API keys, OpenAI-compatible or local endpoints, or MengBot aggregation; `auto` / `fixed`; availability depends on install and quota.
- 🎙️ **Multi-engine voice basics** — Public baseline supports multi-engine speech synthesis, voice messages and basic realtime calls; some adapters need configuration, Doubao not connected yet.
- 🎨 **Images and short video** — Generate in chat; needs configured models and services, not unlimited or free, and not every model supports it.
- 🧠 **Local memory and usage** — `MEMORY.md`, workspace and encrypted export backup; local usage, tokens, latency traces and a trace inspector.
- 🔌 **Connectors, MCP and skills** — Composio (Gmail / GitHub / Slack / Notion etc.) with per-bot tool permissions; MCP, skills and template marketplace; four built-in skills ship in the repo.
- ⏰ **Routines and Webhooks** — Once / interval / weekdays + startup catch-up + Webhooks; local desktop routines stop on shutdown; only optional, separate My Cloud continues offline.
- 🛡️ **Approvals and permissions** — `ask` / `edits` / `auto` / `full` / `custom`, per-action approval, per-bot allowlists, takeover; **source default is `full`, not the strictest mode**.
- 🖥️ **Desktop, self-hosting and languages** — Electron desktop + Docker self-hosting + optional Cloud (separate service); Chinese-first with 16 UI languages; public assets currently Windows x64 installer + zip only, macOS / Linux packaging configs exist without public prebuilt assets.

### 🧪 Built｜waiting for the next release

> Verified in the current development build, **not in the public `v0.1.36-beta.14` package**. The formal Release notes and installed UI are authoritative.

- 🧩 **Explicit self-configured model types** — On generic OpenAI-compatible instances, models can declare `chat` / `realtime`; only supported types are selectable. Mislabeled models are not treated as chat; automatic default / fallback picks only `chat`.
- 🗂️ **Unified self-model registry** — One read-only, redacted screen shows self-configured models by seven categories with source, readiness and reason; dedicated image / video / TTS / ASR still use dedicated adapters, not arbitrary relabeling.
- 🎚️ **Independent TTS / ASR slots** — Seven slots: Chat / Image / Video / TTS / ASR / Realtime / Judge; legacy voice settings migrate automatically; changing speech synthesis no longer affects transcription.
- 🧭 **Unified voice routing** — Speaking, listening and calls route through MengBot; explicit self-configuration takes priority; local voice is not forcibly taken over by the cloud; an unavailable pinned model returns a clear error, plus more self-configured voice adapters.
- 🎬 **Native video playback and provenance** — Videos generated in chat play in a native player; the actual generating model and source are recorded in the attachment / usage entry instead of being passed off as old settings.
- 🧾 **Scheduled actual-charge reconciliation** — Usage switches between “MengBot actual charges” and “local records”; account-level charges and local estimates are accounted separately, never summed; read-only, no write-back to the local ledger.
- 🖥️ **Desktop engine integration (DeepSeek Harness)** — Use an installed DeepSeek Harness desktop client as an engine / controlled session. A current development-build capability, not in public beta.14.

### 🗓 Future｜no dates promised

> Directions come from owner-approved design or the repo backlog. Unscheduled, no dates, subject to change.

**Direction · approved design direction** (owner agreed; unscheduled)

- **Protocol expansion for generic self-configured OpenAI-compatible endpoints** — The current development build can execute only `chat` / `realtime`; public beta.14 lacks these explicit types. Other types need an adapter first; a label is not enough.
- **Role voice metadata upgrade** — Voices supported by new TTS / call models can enter role selection dynamically per model; the current call voice list is still partly static.

**Exploring · repo backlog** (unscheduled)

- Further productization of installed desktop clients as engines (DSH etc.): design under review / not formally released.
- More native Chinese image models: Tongyi Wanxiang / Jimeng / Hunyuan candidates; aggregation is also an option.
- More domestic realtime voice adapters: MiniMax / iFlytek etc. need endpoint models; Doubao not connected yet.
- Evaluate more cloud desktop / cloud phone backends: self-hosted options first.

**Ongoing** — localization, multilingual polish, docs and real examples.

<details>
<summary><strong>🗺️ Architecture and five-step workflow (expand)</strong></summary>

<p align="center"><img src="assets/readme/architecture.png" width="100%" alt="MengBot architecture illustration: people / teams → workbench → bot team workspace → model routing → model providers; side notes for local data, optional deployment and security boundary." /></p>

<p align="center"><img src="assets/readme/workflow.png" width="100%" alt="MengBot five-step collaboration illustration: Understand, Assign, Execute, Relay &amp; Accept, Deliver &amp; Retain." /></p>

These are product structure and collaboration illustrations, **not live screenshots, recordings or performance claims**; next-release items shown follow the status above. **Local-first is not “never leaves your machine”:** configuration, conversations, attachments, `MEMORY.md` and workspaces default to `~/.mengbot/`; external models or connectors receive the data needed for the request. The flow is Understand → Assign → Execute → Relay &amp; Accept → Deliver &amp; Retain. You decide what passes; we do not claim automatic peer review.

</details>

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
