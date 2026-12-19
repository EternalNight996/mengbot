<p align="center">
  <img src="public/app-icon-512.png" width="64" alt="MengBot app icon" />
</p>

<h1 align="center">MengBot — Your AI team. Not another chat box.</h1>

<p align="center"><strong>Open-source, local-first AI agent workforce. Chinese-first, built for everyone.</strong></p>

<p align="center">
  <a href="https://github.com/EternalNight996/mengbot/stargazers"><img src="https://img.shields.io/github/stars/EternalNight996/mengbot?style=flat-square&amp;label=stars&amp;color=7C5CFF" alt="GitHub stars" /></a>
  <a href="https://github.com/EternalNight996/mengbot/releases/latest"><img src="https://img.shields.io/github/v/release/EternalNight996/mengbot?style=flat-square&amp;label=release&amp;color=22D3EE" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-34D399?style=flat-square" alt="License: Apache-2.0" /></a>
  <a href="https://www.mengbot.com.cn/"><img src="https://img.shields.io/badge/website-mengbot.com.cn-F59E0B?style=flat-square" alt="Website" /></a>
  <a href="https://docs.mengbot.com.cn/docs"><img src="https://img.shields.io/badge/docs-Read%20the%20docs-60A5FA?style=flat-square" alt="Documentation" /></a>
</p>

<p align="center">
  <a href="https://www.mengbot.com.cn/"><strong>Website</strong></a> · <a href="https://docs.mengbot.com.cn/docs"><strong>Docs</strong></a> · <a href="https://github.com/EternalNight996/mengbot/releases/latest"><strong>Download</strong></a> · <a href="README.md"><strong>中文</strong></a>
</p>

<p align="center">
  <img src="assets/readme/hero-en.png" width="100%" alt="MengBot original brand artwork: Your AI team. Not another chat box. The MengBot deer emblem sits at the center, orbited by five roles: commander, research, engineer, support and operations." />
</p>

<p align="center"><sub>Original brand artwork — not a product screenshot.</sub></p>

**You don’t need another clever answer. You need someone to pick up the work.**

Models can already write code, read files and drive a browser. What slows one person down is everything around the answer: copying context between tabs, chasing status, cleaning up what fell through. The bottleneck isn’t whether a model can do the task. It’s whether it’s organized into a team that can take the work off your hands.

MengBot organizes AI around that gap. **Every bot gets a role, memory, a toolset and a workstation.** Give the team a goal and a definition of done; a bot can delegate, consult teammates, hand off work, send it back for rework and return with an acceptance receipt. You decide what passes, what goes back and when to take over.

Not another wrapper around a chat box. MengBot is an open-source, Chinese-first, local-first workspace for AI teams: an Electron desktop app plus a server you can self-host. The main application is Apache-2.0. Use MengBot’s aggregation or bring your own accounts and keys. Configuration, conversations, memory and workspaces stay local by default. The UI defaults to Simplified Chinese and ships with 15 additional language packs — Chinese-first is not Chinese-only.

**Start here:** [Download the latest release](https://github.com/EternalNight996/mengbot/releases/latest) (Windows x64 today) · [Read the docs](https://docs.mengbot.com.cn/docs) · [Run from source or Docker](#quick-start) · [中文](README.md)

## What you get

Not a longer feature list. Seven things that used to take a pile of stitched-together tools to pull off.

| What you get | What it means in practice |
|:--|:--|
| **A team with actual roles**<br>Not a row of lookalike tabs. | Each bot has its own role, memory, tools and workstation. Through `coordinate_bots`, a bot can delegate to **1–4 teammates**, consult them, hand off work, request rework and return with an acceptance receipt. |
| **Hands that do the work**<br>Deliverables, not suggestions. | Within granted permissions, bots can read and write files, run terminal commands, use a browser and call configured tools. Execution can run on your computer, an isolated VM, a cloud desktop or a VPS container, depending on engine, model and authorization. Local computer control is off by default and requires permission; not every model supports it. |
| **Models on your terms**<br>Don’t weld your workflow to one model. | Use `mb:` for MengBot aggregation or `own:` for your own accounts, keys and endpoints. Routing supports `auto` / `fixed`. What you can actually run depends on installed engines, signed-in accounts, keys and quota. |
| **Memory that stays with the work** | Roles, conversations, attachments, memory (`MEMORY.md`) and workspace files live together locally by default. Teammates become long-running colleagues, not one-off sessions you have to brief again. |
| **A toolbox that grows** | Connectors such as Gmail, GitHub, Slack and Notion through Composio, plus MCP, skills and per-bot tool permissions. **Four skills ship in the repo**; the skills marketplace offers optional templates. Self-hosting means bringing your own Composio key or using your own integrations. |
| **Work that kicks itself off** | Routines run once, at a fixed interval or on weekdays. Webhooks bring outside events in. Local desktop routines need your machine and stop locally when it’s powered off. Only the optional, separate My Cloud service can keep going while your computer is offline. |
| **Permission to act. Permission to stop.** | Approval modes `ask` / `edits` / `auto` / `full` / `custom`. Approve individual actions, set per-bot tool allowlists or take over mid-task. **The source default is `full`, not the strictest mode** — tighten it for the job. |

## Your models. Your voices. Your call.

**Models should be swappable parts, not a subscription your workflow is welded to.**

| Route | What it gives you |
|:--|:--|
| **`mb:` MengBot aggregation** | Call models through MengBot’s aggregated service without wiring up a ring of keys yourself. Available models, quotas and billing follow the official site and your console. |
| **`own:` bring your own** | Use your own accounts, keys or OpenAI-compatible endpoints. You choose the models and the quota behind them; you also manage the credentials and the bill. |

Routing supports `auto` and `fixed`: let the router choose, or pin the choice. Available instances include Claude, Codex, Cursor, Grok, Kimi, Qwen, Gemini, Copilot, OpenCode, Pi, Mistral, DeepSeek and OpenAI-compatible endpoints, among others. This is not a “flip a switch and get everything” list. Each depends on what’s installed, signed in, keyed and left in your quota.

### Seven slots. Seven independent choices.

The most awkward thing about voice is when chat, reading aloud, dictation and live calls are bolted to one switch. MengBot pulls them apart and lets each of seven capabilities choose its own model:

| Slot | What it powers |
|:--|:--|
| **Chat** | Everyday conversation and getting work done |
| **Image** | Image generation |
| **Video** | Video generation |
| **TTS** | Turning text into speech |
| **ASR** | Turning your speech into text |
| **Realtime** | Live voice conversation |
| **Judge** | Judgment tasks you want on a dedicated model |

The model that drafts your copy doesn’t have to be the voice that reads it aloud. **TTS, ASR and Realtime are three separate configurations, not one “voice on/off” toggle.** Custom models also declare an explicit type: chat stays chat; image, video and speech stay in their lanes. An endpoint isn’t drafted into chat duty just because it speaks the same API dialect.

**Let’s be straight about the fine print:** image, video, text-to-speech, speech input and live voice all need you to configure a service. They may use an account, key or quota and cost money. None of this is unlimited or free by default. Whether it works out of the box or offline depends on your provider and adapter; there is no blanket promise.

> **Version note:** Seven independent capability slots and explicit custom-model types are capabilities for upcoming releases; they are not part of the public `v0.1.36-beta.14` package. Check the latest Release notes and the actual interface after installation.

## How it all fits together

<p align="center">
  <img src="assets/readme/architecture.png" width="100%" alt="MengBot architecture: people and teams enter the MengBot workbench, then pass through the bot team workspace and model routing layer to model providers. Side notes show the local-first data directory, optional deployment and security boundary." />
</p>

The main flow runs one way, top to bottom:

- **People → workbench.** You enter through the MengBot workbench. The diagram lists Desktop · Electron, Web, Browser · PWA and self-hosted as ways in. Browser · PWA is a browser-installable form, not a claim that an official native mobile app has shipped; public availability and downloadable assets are governed by Releases and the official site.
- **Workbench → team workspace.** Roles and workstations, sessions and group chat, tasks and schedules, memory and workspace files, skills / tools / MCP, connectors. This is where the team works, not just where messages pile up.
- **Workspace → model routing.** Requests go by capability to MengBot aggregation, your own OpenAI-compatible instances or dedicated adapters, across seven slots: Chat, TTS, ASR, Realtime, Image, Video and Judge.
- **Routing → model providers.** Mainstream models from China and abroad, or BYOK (bring your own key) using your accounts and quota.

The three cards on the right are boundary notes, not extra data flows: a **local-first data directory** (SQLite, workspace, attachments, usage), **optional deployment** (Cloud or self-hosted), and the **security boundary** (keys stay server-side; permissions and approvals shape what bots can do).

**Local-first is not “never leaves your machine.”** Configuration, conversations, attachments, memory (`MEMORY.md`) and workspaces default to `~/.mengbot/` on your device. When you call an external model or connector, or use an optional cloud service, the data needed for that action goes to the corresponding service. The data directory is yours; so is the choice of models, tools and approvals.

### From brief to finished work

<p align="center">
  <img src="assets/readme/workflow.png" width="100%" alt="MengBot five-step workflow: Understand, Assign, Execute, Relay & Accept, Deliver & Retain." />
</p>

**Understand → Assign → Execute → Relay & Accept → Deliver & Retain.** It’s an illustration of how the team collaborates, not a performance claim; real paths bend with the task. Work passes through relay and acceptance, with room to consult and rework. You make the final call.

> If this is how you want your AI to work — you set the bar, the team delivers — [give MengBot a star](https://github.com/EternalNight996/mengbot/stargazers). It helps more people who do everything alone find it.

## Quick Start

Three ways in: **download** for speed, **source** for development and **Docker** for a server or NAS. Pick what matches your goal.

### A · Download the desktop app

Head to [GitHub Releases](https://github.com/EternalNight996/mengbot/releases/latest) for the latest public build. The prebuilt desktop assets currently published are a **Windows x64 installer and zip**.

- **Official Releases only.** Builds may be unsigned, so Windows may warn about an unknown publisher. Confirm the source is `EternalNight996/mengbot` before you run anything.
- **macOS and Linux.** The repo contains their Electron packaging configuration, but there are currently no public prebuilt assets for either platform. Check the actual files on Releases.

### B · Run from source (developers)

**You’ll need:** Node.js ≥ 24, pnpm 10.33.0 (pinned in `packageManager`) and at least one supported agent CLI installed and signed in, such as Claude or Codex. Without a usable agent CLI, the source will run, but you won’t have a working agent to chat with.

Clone the repo and install from the lockfile:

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

For a server, NAS or intranet box. **Build the base image first, then start Compose:**

```bash
docker build -t mengbot:latest .
docker compose up -d --build
```

Then open [http://localhost:8080](http://localhost:8080). Compose binds to `127.0.0.1:8080` by default: reachable on this machine, not automatically exposed to the internet.

Don’t skip `docker build`. The first build pulls dependencies and images over the network and uses real CPU, RAM, disk and time; smaller machines take longer. The defaults are enough to start. See [.env.example](.env.example) when you need to change ports, the bind address or data volumes.

Self-hosting gives you a runtime, not free model credits. For sign-in pairing, engine and model setup and access control, see the [official docs](https://docs.mengbot.com.cn/docs).

## Who it’s for

Skip the grand redesign of how you work. Pick one real job and hand it to one real teammate.

### Solo creators: one person, more than one role

You ship the product, write the update, answer comments and somehow still owe people a newsletter. Give research and editing to one bot, drafting and proofreading to another, launch assets to a third. The taste, the trade-offs and the final publish button stay with you.

### Developers: hand over the repo, the tests and the release notes

Have engineering bots work in a chosen workspace to read code, implement changes and run tests. Give another teammate the docs, an API diff or the release notes. Tighten tool permissions first; then judge by the diff, the test output and the receipt.

### Ops, support and research: let recurring work come to you

Put repeated jobs on routines. Connect the Gmail, GitHub Issues, Slack or Notion side of the work through connectors. React to events with webhooks. Research bots gather and synthesize; ops bots draft and follow up; support bots sort issues and draft replies. Nothing goes out to a customer until you’ve reviewed it.

**A brief worth stealing (example):**

```text
Goal: Draft release notes for the new feature.
Split: Research checks related issues and changes; Engineering lists what users will see and what to watch for when upgrading; Comms turns it into one sharp post in English and Chinese.
Deliver: Each role includes its sources and open questions. Finish with a merged draft and a checklist I can accept against.
Hard stops: Don’t publish externally, don’t bump the version, and ask before anything touching accounts, payments or deletions.
```

A good brief names a testable outcome, clear ownership and hard stops. Shorten it if you like; don’t drop the acceptance bar or the guardrails.

## FAQ and honest limits

### Do I need my own API keys?

It depends. `mb:` routes through MengBot aggregation; `own:` brings your own accounts, keys or endpoints. The models, quota and billing available through aggregation follow the official site and console. Voice, image, video and some connectors need their services and credentials configured first. Self-hosting may mean supplying your own keys for third-party services.

### Does local-first mean my data never goes to the cloud?

No. It means configuration, conversations, attachments, memory (`MEMORY.md`) and workspaces default to your own device in `~/.mengbot/`. When you call an external model or connector, or use an optional cloud service, the data needed for that action goes to the corresponding service. For sensitive work, choose models, tools and approval policies with that in mind.

### Do routines keep running when my computer is off?

Not local desktop routines. They run on your machine and stop locally when it powers off. Only the optional, separate **My Cloud** service can continue while your computer is offline. It is not a free feature bundled with the desktop app; availability and pricing are on the official site.

### Which platforms actually have installers?

The Electron shell can be packaged for Windows, macOS and Linux, and those packaging configs are in the repo. Right now, the latest public GitHub Release provides only a **Windows x64 installer and zip**. There are no public prebuilt macOS or Linux assets at the moment. Trust the actual files on Releases.

### Is MengBot free?

The main application is open source under Apache-2.0. You can use, modify and self-host it without paying a license fee, subject to the license. Model calls, third-party connectors, voice / image / video services and optional My Cloud can cost money; prices and plans live on the official site. Sponsorship is entirely voluntary and never gates features.

## Contributing

MengBot is still taking shape. The best way to improve it is unglamorous: do real work with it, name what got in your way, or fix it.

- **Report bugs and share workflows:** search existing [Issues](https://github.com/EternalNight996/mengbot/issues), then open one with the version, steps to reproduce and expected result.
- **Send code or docs:** read [CONTRIBUTING.md](CONTRIBUTING.md) first, and [AGENTS.md](AGENTS.md) before changing code. Docs fixes, usage examples, translations, tests and adapter improvements all count.
- **Align early on big changes:** open an Issue to agree on the problem and approach before you build.

```text
Fork → create a branch → make a focused change → pnpm typecheck && pnpm lint && pnpm test → open a PR
```

If you touch locale files, run `pnpm i18n:check` too. UI changes need before/after screenshots or a clip per the contributing guide. In the PR, explain what changed, why and how you verified it.

### Roadmap: direction, not dates

These are the directions we’re actively pulling toward. They are not delivery commitments and they have no deadlines:

- **A more unified model registry** — make models, capabilities, instances and limits easier to discover, configure and extend.
- **Finer-grained voice-role compatibility** — clearer boundaries and more swappable TTS, ASR and Realtime adapters.
- **Better public examples to get started** — reproducible tasks and docs that lower the cost of a first win.

Priorities will move with real usage and Issues. If one of these is yours to push, start an Issue or a PR.

## Open source, and better together

Stuck, curious about a workflow, or holding an adapter we need? Come to [Issues](https://github.com/EternalNight996/mengbot/issues). Learn about the product and optional services at [mengbot.com.cn](https://www.mengbot.com.cn/); ways to connect and sponsor are in [SPONSOR.md](SPONSOR.md). Sponsorship is voluntary and never gates features.

**If MengBot is the team you’ve been looking for, [star the repo](https://github.com/EternalNight996/mengbot/stargazers).** Help the next person who’s carrying a whole pile of work alone find a team they can hand it to.

### License

- Main application: [LICENSE](LICENSE) (Apache-2.0). Commercial use, self-hosting and modification are permitted; keep the applicable copyright and license notices.
- Third-party components, assets, templates and trademarks: see [NOTICE](NOTICE), [LICENSING.md](LICENSING.md), [TRADEMARKS.md](TRADEMARKS.md) and the `licenses/` distributed with packages. Their attribution and terms are governed by those files.

<p align="center"><sub>© 2026 惠州市梦游科技有限公司 · MengBot · <a href="https://www.mengbot.com.cn/">mengbot.com.cn</a></sub></p>
