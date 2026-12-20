# MengBot × OpenMausBot × Grok Bot：同类对比、边界与官方来源

> 对比日期：**2026-12-21**。仅比较同一类产品——让多个 AI 队友在聊天/工作台里用工具交付的成品或开源方案。本文是定性产品对照，不是独立跑分或排名；软件变化很快，以各项目官方最新页面为准。

## 对比对象与口径

只对照两个最贴近的参照：

- **[OpenMausBot](https://github.com/milind-soni/OpenMausBot)（又名 MausBot）**：开源、本地优先、聊天式的 AI 团队桌面，官方定位为独立的 **open-source Grok Bot alternative**。它不是 xAI / Meta / OpenAI 等任何大厂的官方产品。
- **[Grok Bot](https://x.ai/bot)**：xAI / Cursor 的商业托管 AI 队友，云端持久电脑、桌面与移动端同步。闭源、不自托管，是“全托管成品”的参照。

## 一眼看重点

| 评估维度 | 🟣 MengBot | OpenMausBot | Grok Bot |
|:--|:--|:--|:--|
| **一句话** | 开源、中文优先、本地优先的成品 AI 团队桌面工作台。 | 开源、本地优先的聊天式 AI 团队桌面；自带 Claude / Codex / Grok Build 等本地引擎。 | xAI / Cursor 的商业云端 AI 队友；每个 Bot 有持久云电脑。 |
| **许可 / 开放性** | 主程序 Apache-2.0；可审计、自托管、二次开发。第三方组件/素材/商标另见 NOTICE / LICENSING / TRADEMARKS。 | Apache-2.0；源码公开，可自建/改。 | 闭源商业，不自托管；不能自行部署服务端。 |
| **形态与平台** | Electron 桌面成品；另有 Docker 自托管与可选 Cloud / 伴侣端。当前 GitHub 公开桌面资产为 Windows x64 安装器 + zip；macOS / Linux 有打包配置，移动端尚在规划。 | Electron 桌面；公开包覆盖 macOS（Apple Silicon / Intel，签名公证 dmg）、Windows x64、Ubuntu 24.04（deb / AppImage beta）、Fedora x64 rpm；官方 README 还提到手机 companion / Tailscale 远程等。 | 官方桌面 macOS / Windows / Linux + 移动 iOS / Android，同账号的 Bots 与对话跨设备同步。 |
| **部署与数据位置** | 本地优先：配置/会话/附件/`MEMORY.md`/workspace 默认 `~/.mengbot/`。可选 MengBot 聚合或自有模型账号；调用外部模型、连接器或云服务时必要数据会出机。可自托管服务端，也可选 MengBot Cloud（独立服务）。 | 本地优先：本机 `127.0.0.1` 小 harness 管所有 agent 进程，transcripts / keys / events 存 `~/.openmausbot`。Cloud computer 通过 Boat 等第三方或自有 VPS；Local VM 在本机。使用哪家模型/连接器，数据仍会发给对应服务。 | 托管云优先：每个用户有持久云电脑，任务/例程在云端继续，关闭 app、合上笔记本或手机不会停止后台工作。官方另提供可选的本机电脑访问，是独立能力，不等于可自托管。 |
| **多角色 / 团队协作** | 每个 bot 有持久角色、指令、模型、记忆、工具、工作目录；支持群组、部门、团队。`coordinate_bots` 可把任务派给 1–4 名队友，支持咨询、接力、返工与验收回执；最终由用户验收。 | 每个 bot 有独立 personality、线程记忆、模型、电脑、connected apps。有 Rooms / Channels / Departments；可在房间 @ 其他 bot 协作；团队模板可从 Markdown 导入/导出分享。 | 官方称多个 Bots 有名字、工作职责和持续累积的 context；可并行、协作和按例程运行。托管体验成熟，适合不想自己搭。 |
| **真实动手 / computer** | 受支持引擎可读写文件、执行终端、用浏览器、经授权控制电脑；执行后端可为本机、隔离 VM、托管云桌面或自有 VPS。依赖引擎/模型/授权，本机电脑控制默认关闭，Ubuntu 24.04 GNOME 本机控制暂禁。 | 每个 bot 可用云端 Linux 桌面（Boat）、隔离 Local VM，或在平台安全边界支持时操作本机电脑：macOS 与 Windows x64 host control 可用；Ubuntu Xorg 需显式 opt-in，Wayland 仍禁用；通过 Composio 接 500+ apps。 | 每个 Bot 有持久云电脑，含浏览器、文件系统和终端，可登录你的工具并执行。可选本地电脑命令默认 “Ask every time”，也可设总允许/永不允许；本地访问不改变云端托管主体。 |
| **模型接入 / BYO** | `mb:` 使用 MengBot 聚合，`own:` 自带 CLI 登录、API Key、OpenAI 兼容或本地端点。`auto` / `fixed`；固定不可用会明确报错。实际可用看安装、登录、Key、配额。 | 自带 agents：本机 Claude / Codex CLI，随 app 的 Grok Build，自定义 CLI；官方 README 也说明可 run bots on OpenRouter / Fireworks / DeepSeek / Cline / 自有 OpenAI/Anthropic 兼容 provider。仓库驱动包含 DeepSeek / Qwen / Kimi / MiniMax Code 等。用你的登录订阅，不自建新账号体系。 | 随官方付费生态提供；官方公开资料将其与 SuperGrok / Cursor 计划绑定。第三方模型或自带 API key（BYOK）本次未从官方资料确认，不能写成不支持，也不能写成已支持。 |
| **🇨🇳 中文 / 国内友好** | **主要差异化。** 默认简体中文、完整中文文档/官网；共 16 套界面语言。MengBot 聚合实际目录直接包含国内主流文本、图片、视频与语音模型；同时可自配国内 CLI或兼容端点。详见下节实测。 | repo `src/locales` 明确有 `zh.json`、`zh-tw.json` 等多套语言；驱动也覆盖 DeepSeek / Qwen / Kimi / MiniMax Code 等国内引擎，并可通过兼容 provider 自配，**不是不支持中文或国内模型**。区别是官方 README 默认主推 Claude / Codex / Grok Build；国内语音、账号/网络、模型与转写组合需要用户自行按官方文档配置。 | 官方资料面向全球 Grok / Cursor 付费生态；本次未查证简体中文界面、国产模型接入、国内支付/网络便捷性或本地化支持。未查证 ≠ 不支持，以官方支持列表为准。 |
| **语音 / 通话** | ✅ 公开基线已有多种语音合成引擎、语音消息、实时通话基础（部分适配需配置，豆包 realtime 未接）。🧪 下一版本开发完成：TTS / ASR / Realtime（及其它能力）各自独立槽、统一 MengBot 路由、自配音色/本机语音优先。本机运行构建默认 TTS=`minimax-speech-2.8-hd`、ASR=`wand-asr-v1`、call=`moss-vl-realtime-1.0`，均 MengBot 聚合。 | ✅ 官方 README：每个 bot 可配自己的声音、语音提醒/通话；TTS 可用 ElevenLabs、Fish Audio、Grok(xAI)、内置 Mac voices、本地 Chatterbox server；转写/麦克风在 macOS 用 Apple on-device，Windows/Linux desktop 用 Fish Audio STT；部分需 key，语言质量视供应商。 | 本次未查证 Grok Bot 的 TTS / ASR / Realtime 独立能力，不纳入排名。 |
| **费用** | 主程序开源免费；模型调用、第三方连接器、语音/图像/视频、聚合额度与可选 My Cloud 可能收费，以官网为准。赞助自愿不影响功能。 | Apache-2.0 免费；自带账号/CLI/第三方（Boat 云电脑、Composio、ElevenLabs/Fish 等）费用自付，具体以官方为准。 | 无免费档（官方为付费计划）；Grok Bot 随 SuperGrok / Cursor 等付费计划提供，含各自 usage 规则，价格与地区以官方为准。 |

## MengBot「对国内用户更友好」的实证

### 1. 界面与文档

- 简体中文是默认第一语言；仓库 `src/locales` 共 16 套界面语言资源，中文文档、官网、安装/贡献说明均完整维护。
- 对比：OpenMausBot 同样已有中文等多语言与国内引擎适配，值得肯定；Grok Bot 的中文与国内适配本次未查证。MengBot 的差异不是“别人没有中文”，而是**把中文和国内模型/语音当成主体验，而非附加项**。

### 2. 实际聚合目录：国内文本、图片、视频、语音一起给

以下是 2026-12-21 本机 `GET http://127.0.0.1:8799/api/ai-models` 的实际脱敏摘要（仅模型 id/vendor；目录与服务会变化，以你运行时的实际列表为准）：

| 能力 | 实际目录中可见的国内模型代表 |
|:--|:--|
| 对话 | DeepSeek（v4-pro / v4.1-flash / flash 等）、豆包 Seed（2.1-pro / 2.0-mini / Turbo / Evolving）、Kimi K3.1 Pro、智谱 GLM 5.3/5.4、MOSS nex 等 |
| 图片 | 豆包 Seedream 5.5（与 OpenAI GPT Image 并存） |
| 视频 | 豆包 Seedance 2.0 Fast / 2.5 / 2.5 Flash |
| 实时通话 Realtime | MOSS VL Realtime 1.0、豆包 Seed Duplex 1.2.6.1 |
| 判断 Judge | MOSS nex 2.6 |
| 语音合成 TTS | MiniMax Speech 2.8 HD / Turbo |
| 语音输入 ASR | `wand-asr-v1` |

本机 `/api/speech/routing` 同时实测默认聚合路由为 TTS `minimax-speech-2.8-hd`、ASR `wand-asr-v1`、call `moss-vl-realtime-1.0`。

### 3. 这对国内用户意味着什么

- **少折腾账号与网络**：一个 MengBot 聚合入口直接覆盖国产文本、生图、生视频、语音合成、转写、实时语音等能力，不必逐家申请 key、处理不同账单与接口。
- **也保留 BYO 自由**：想自带 DeepSeek / Kimi / Qwen / GLM 等 CLI 登录，或其他 OpenAI 兼容端点，可走 `own:`。
- **中文工作流更自然**：中文界面、中文文档、中文模型、国产语音与人民币计费语境；对海外 CLI/账号体系依赖更低。
- **边界**：聚合额度、可用模型、价格可随服务变化；独立 TTS/ASR 槽属于 🧪 开发完成待发布能力，公开 `v0.1.36-beta.14` 仍为旧语音槽。不能把开发构建能力写成已发布。

## OpenMausBot 值得尊重的地方

- 它是直接开源对手，把 **local-first + 自带 Claude/Codex/Grok 订阅 + 每 bot 独立电脑/记忆/Apps + 审批卡 + 房间/部门/模板分享** 做得很完整。
- 发行覆盖更广：macOS 签名公证、Windows、Ubuntu、Fedora；还有 companion/Tailscale 等远程方案。
- 多语言含中文/繁中，且有 DeepSeek / Qwen / Kimi / MiniMax 等驱动。**所以不能靠贬低它来卖 MengBot。**
- MengBot 与它相比的清晰差异：**中文优先 + MengBot 一站式国内全栈聚合（特别是 TTS/ASR/Realtime 国产栈）+ 本地优先/自托管 + 独立语音槽方向**。MengBot 要学习它的跨平台发行与社区运营。

## Grok Bot 的强项与边界

- **强项**：官方背后 xAI / Cursor；每个 Bot 有持久云电脑；关电脑仍云端后台执行；官方桌面+手机客户端同步；团队/企业隔离与托管体验成熟；适合愿意付费、不想运维的用户。
- **边界**：闭源、不自托管；以 SuperGrok / Cursor 等付费计划提供；可选本地电脑执行不等于本地部署。BYOK/第三方模型、中文界面、国内模型与本地支付本次均未查证，不写成“没有”。
- **MengBot 的差异**：开源、可自持、可选自有模型、Chinese-first + 国产模型语音一体化；但不能因此说 Grok Bot 不稳定或不好用——它的托管成品体验是我们要追赶的方向。

## 怎么选

| 你更看重 | 更合身的选择 |
|:--|:--|
| 开源成品、中文/国产模型语音最省心、本地数据与可自托管 | **MengBot** |
| 最全跨平台公开安装包、已有 Claude/Codex/Grok 订阅、愿意自己组合国内模型 | **OpenMausBot** |
| 付费即可、零运维、云端常驻、现成手机 App | **Grok Bot** |
| 今天必须 macOS/Linux 公开包或原生手机 App | OpenMausBot / Grok Bot；MengBot 仍在追赶，移动端见未来路线 |
| 完全离线、数据绝不离开本机 | 三者若调用云模型都不满足；需要真正本地模型与离线方案，不能把本地优先等同离线 |

## 官方来源与核查日期（2026-12-21）

### OpenMausBot
- 仓库与 README：https://github.com/milind-soni/OpenMausBot ；原始 README https://raw.githubusercontent.com/milind-soni/OpenMausBot/main/README.md
- GitHub API 元数据（Apache-2.0 / TypeScript / 项目描述）：https://api.github.com/repos/milind-soni/OpenMausBot
- 本地化与国内引擎驱动的仓库路径（main）：`src/locales/index.ts`、`src/locales/zh.json`、`src/locales/zh-tw.json`；`server/drivers/builtIn.ts`、`server/drivers/acp/{deepseek,qwen,kimi,minimax-code}.ts`、`server/drivers/acp/grok.ts`
- 关键事实均取 README 的 Why / Features / Voice / Quick start / Drivers 段：自持 `~/.openmausbot`、Claude/Codex/Grok Build、TTS/STT provider、平台包。

### Grok Bot（xAI / Cursor）
- 官方产品页：https://x.ai/bot
- 官方 FAQ：https://docs.x.ai/grok-bot/faq.md （Grok Bot 与 Grok app 区别、持久云电脑、合上笔记本继续后台）
- 官方 Cursor 文档：https://cursor.com/docs/grok-bot （持久云电脑 browser/filesystem/terminal、平台、付费计划）
- 官方移动端：https://docs.x.ai/grok-bot/mobile.md （iOS/Android、同账号跨端同步、付费计划）
- 企业/隔离：https://docs.x.ai/grok-bot/teams-and-enterprises.md （每用户 dedicated cloud computer、Cursor cloud 运行）
- 本地电脑执行政策：https://docs.x.ai/llms.txt 的 Control access to your local computer 段（默认 Ask every time，与云电脑分离）
- 付费计划报道（官方 Grok 新闻）：https://grok.com/news/grok-bot-more-plans （SuperGrok / Cursor 等计划包含；实际以官方为准）

### MengBot
- 仓库与版本：https://github.com/EternalNight996/mengbot ；发布 https://github.com/EternalNight996/mengbot/releases/latest
- 能力/许可/安装边界：仓库 README、LICENSE、NOTICE、LICENSING.md、TRADEMARKS.md、package.json、electron-builder.yml、docs 及对应测试。
- 国内模型/语音实证：2026-12-21 本机实际运行 `GET /api/ai-models`、`GET /api/speech/routing` 的脱敏字段；目录动态变化，以运行时为准。
- 独立 TTS/ASR/Realtime 槽、统一自配注册表等只在当前开发构建验证，不在公开 `v0.1.36-beta.14`；README 已用 🧪 区分。

## English summary

MengBot is an open-source, Chinese-first, local-first desktop workbench for teams of AI bots. Its direct open-source peer is **OpenMausBot** (Apache-2.0, local harness in `~/.openmausbot`, BYO Claude/Codex/Grok Build and domestic drivers, broad macOS/Windows/Linux packages, strong rooms/voice/computer features). **Grok Bot** (xAI/Cursor) is the closed, paid, hosted reference with always-on cloud computers and native desktop/mobile apps.

Fair credit: OpenMausBot is not English-only and is not without Chinese-model drivers; Grok Bot is strong at zero-ops cloud execution. MengBot’s chosen edge is **China-friendly defaults**: Simplified Chinese first, full Chinese docs, a single aggregated catalog that directly offers DeepSeek, Doubao/Seedream/Seedance, Kimi, Zhipu GLM, MiniMax Speech, MOSS realtime voice and `wand-asr-v1` alongside other models, plus BYO/self-hosting. Public MengBot desktop is currently Windows x64 only; mobile and Codex Desktop integration are future work. Qualitative comparison only, official sources as of 2026-12-21.