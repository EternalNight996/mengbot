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
- 🇨🇳 **Built with Chinese users first** — Simplified Chinese is the default UI, with complete Chinese docs. MengBot’s aggregated catalog directly offers domestic text, image, video and voice models such as DeepSeek, Doubao / Seedream / Seedance, Kimi, Zhipu GLM, MiniMax Speech, MOSS realtime voice and `wand-asr-v1` (subject to the live catalog) — no need to wire up a key for every vendor. You can also bring domestic CLIs and compatible endpoints.
- 🎙️ **Voice, unbundled** — The public baseline already has multi-engine speech synthesis, voice messages and basic realtime calls. Independent TTS / ASR slots are 🧪 next-release. The model that writes your copy needn’t be the voice that reads it.
- 🧠 **Local-first memory and tools** — `MEMORY.md` / workspace stay local-first. Composio connectors, MCP / skills, routines and Webhooks plug in. Tighten approvals per task — **the source default is `full`, not the strictest mode**.

## 🔵 How it compares

> **Not who’s strongest — who fits.** Two direct peers only: **OpenMausBot** is the open-source, local-first rival in the same lane; **Grok Bot** is the commercial cloud reference from xAI / Cursor. All three give multiple AI teammates real tools. The difference is openness, where models and voice come from, and who understands Chinese users best.

| Dimension | 🟣 **MengBot** | **OpenMausBot** (MausBot) | **Grok Bot** |
|:--|:--|:--|:--|
| **What it is** | Open-source, Chinese-first, local-first desktop workbench for an AI bot team. | Open-source, local-first team-of-bots chat desktop; an independent Grok Bot alternative. | Commercial hosted AI teammates from xAI / Cursor; desktop + mobile sync. |
| **Open source / license** | ✅ Main app Apache-2.0. | ✅ Apache-2.0. | Closed-source commercial; not self-hostable. |
| **Deployment / data** | Electron desktop + self-hosting + local-first; optional MengBot aggregation / Cloud; data leaves the device when you call external services. | Local harness on `127.0.0.1`; data in `~/.openmausbot`; your own CLI accounts; cloud computers via third parties such as Boat. | Runs in the vendor’s hosted cloud on a persistent per-user cloud computer; work continues when your laptop closes; not self-hostable. |
| **Multi-role team** | ✅ Persistent role bots with their own instructions / model / memory / tools / working folder; groups / departments / teams; `coordinate_bots` delegates to 1–4 teammates for consults, relay, rework and acceptance receipts. | ✅ Each bot has its own personality, memory, model, computer and apps; Rooms / Channels / departments / importable team templates. | ✅ Multiple named Bots with jobs and compounding context; parallel work, collaboration and routines. |
| **Real actions** | ✅ Files / terminal / browser / computer; local machine, isolated VM, cloud desktop or VPS; local control off by default. | ✅ Cloud Linux desktop / isolated Local VM / your own computer + Composio; host control on macOS / Windows x64, Ubuntu with conditions. | ✅ Persistent cloud computer with browser / filesystem / terminal; optional local-computer commands, asked every time by default. |
| **Bring your models** | ✅ CLI logins / API keys / OpenAI-compatible or local endpoints + optional MengBot aggregation. | ✅ Claude / Codex CLIs, bundled Grok Build, custom CLIs; also OpenRouter / Fireworks / DeepSeek / Cline / compatible endpoints, etc. | Hosted models inside paid xAI / Cursor plans; third-party models / BYOK **not verified**. |
| 🇨🇳 **China-friendly** ⭐ | 🟣 **Simplified Chinese by default + full Chinese docs**; the live aggregated catalog covers DeepSeek, Doubao / Seedream / Seedance, Kimi, Zhipu GLM, MiniMax Speech, MOSS realtime voice and `wand-asr-v1`, among others — no key per vendor; bring domestic endpoints too. | ✅ Ships Simplified / Traditional Chinese and other locales; repo includes DeepSeek / Qwen / Kimi / MiniMax drivers and BYO is supported. Official README highlights Claude / Codex / Grok Build; domestic models and voice need assembling. | Official materials centre on Grok / Cursor’s global hosted stack; Simplified Chinese UI, domestic models and mainland payment / availability **not verified**. |
| **Voice** | ✅ Public baseline: multi-engine speech synthesis, voice messages and basic realtime calls; 🧪 next release: independent TTS / ASR / Realtime slots and unified routing; aggregated defaults use a domestic stack such as MiniMax Speech / MOSS / `wand-asr-v1`. | ✅ Per-bot voice / alerts / calls; TTS: ElevenLabs, Fish Audio, Grok, Mac voices or Chatterbox; STT: Apple on macOS, Fish Audio on Windows / Linux. | **Not verified** in this review. |
| **Platforms / cost** | Open-source app is free; models / optional services cost extra. Public desktop currently **Windows x64**; macOS / Linux via source or Docker; mobile planned 🗓. | Open-source and free; BYO and third parties paid separately. Broader public packages: signed macOS Intel/ARM dmg, Windows x64, Ubuntu / Fedora. | Included with paid plans such as SuperGrok / Cursor (see official terms); official desktop apps on macOS / Win / Linux + iOS / Android. |

<p><sub><strong>Legend:</strong> ✅ stated in official docs / repo　◐ partial or needs configuration　<strong>Unverified ≠ unsupported</strong>　🧪 developed, awaiting release　🗓 planned.<br /><strong>Official public sources as of 2026-12-21; qualitative comparison only — not an independent benchmark or ranking. Competitor strengths are stated fairly.</strong> Full boundaries, evidence and sources → <a href="docs/COMPARISON.md">docs/COMPARISON.md</a></sub></p>

> **Credit where due:** OpenMausBot has built the open-source, local-first, bring-your-own-subscription AI team remarkably well, with broader platform packages; Grok Bot sets the bar for always-on cloud teammates and multi-device sync. **MengBot’s difference: Chinese-first polish, a one-stop domestic model / voice experience for China-based users, and local-first ownership with BYO and self-hosting.**

**Pick your lane**

- 🟣 **Open-source finished product, Chinese-first, easier domestic models & voice, local data** → MengBot
- 🟠 **Need macOS / Linux packages today, already pay for Claude / Codex / Grok, happy to wire domestic models yourself** → OpenMausBot
- ⚫ **Happy to pay, want zero ops, always-on cloud and a native mobile app now** → Grok Bot

**When not to pick MengBot**

- **You need a public macOS / Linux installer or native mobile app today** → Windows x64 is our only public desktop build; mobile is still catching up (see the roadmap).
- **You want fully managed cloud and don’t care about open source or local ownership** → Grok Bot is the more direct fit.
- **No data may ever leave the device / fully offline** → local-first is not offline-only; external models and connectors still receive the data needed for a request.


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

> These are the directions users are asking for plus approved design explorations. **Unscheduled, no dates, subject to change**; what ships is defined by formal Releases.

**🚀 Moving fast · what users ask for most**

- 📱 **Mobile-first, as soon as possible** — Make the phone a first-class entry point: delegate work, check progress, approve, take over and collect results anytime — not only from desktop or a browser. A native mobile app has not shipped yet and is being planned.
- 🔗 **Phone ↔ desktop and cloud** — Let your phone connect remotely to your desktop workspace and optionally to MengBot Cloud, so you can check tasks, delegate, approve, accept or continue a conversation away from your desk (direction; details not fixed).
- 🧩 **Codex Desktop integration** — After the DeepSeek Harness desktop engine integration, connect Codex Desktop as well so more installed desktop clients can become teammates MengBot can drive (future work, unreleased).

**Direction · other approved design directions** (owner agreed; unscheduled)

- **Generic self-configured OpenAI-compatible endpoint protocol expansion** — The current development build executes only `chat` / `realtime`; public beta.14 has no explicit self-model types. Other types need an adapter first; a label is not enough.
- **Role voice metadata upgrade** — Voices from new TTS / call models can enter role selection dynamically per model; the current call-voice list is still partly static.

**Exploring** — More native domestic image models (Tongyi Wanxiang / Jimeng / Hunyuan candidates); more domestic realtime voice adapters (MiniMax / iFlytek etc. need endpoint models; Doubao not connected yet); evaluate more cloud desktop / cloud phone backends (self-hosted first).

**Ongoing** — localization, multilingual polish, docs and real examples.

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
