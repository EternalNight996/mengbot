# MengBot × OpenMausBot × Grok Bot × WorkBuddy × DSH：同类对比、边界与官方来源

> 对比日期：**2026-12-21**。只比较让 AI 队友直接动手交付的桌面/托管/开源同类。本文是定性产品对照，不是独立跑分或排名；软件变化快，以各项目官方最新页面为准。表中官方图标仅用于识别，商标归各自权利人，不代表合作或背书；图标来源与处理见 [assets/readme/icons/SOURCES.md](../assets/readme/icons/SOURCES.md)。

## 五个参照是谁

- **[OpenMausBot](https://github.com/milind-soni/OpenMausBot)（MausBot）**：开源、本地优先、聊天式 AI 团队桌面，独立 Grok Bot 替代品，不附属 xAI / Meta / OpenAI。
- **[Grok Bot](https://x.ai/bot)**：xAI / Cursor 的闭源商业托管 AI 队友，每人持久云电脑，desktop + mobile 同步。
- **[WorkBuddy](https://www.workbuddy.cn/)**：腾讯云 CodeBuddy 团队推出的闭源商业办公 AI Agent 桌面工作台，主打文档 / 表格 / PPT / 分析等可验收成果；有中国大陆版与国际版。
- **[DSH / DeepSeek Harness](https://www.deepseek.com/harness/)**：DeepSeek 的开源 Agent Harness，MIT、Cordis「一切皆插件」架构，当前 developer preview；桌面 macOS / Windows 与本地 Web UI。它也是 MengBot 当前开发构建已接入（🧪）的桌面引擎之一。
- **MengBot**：本仓库，开源、中文优先、本地优先的成品 AI 机器人团队工作台。

## 详细对照

| 评估维度 | 🟣 MengBot | OpenMausBot | Grok Bot | WorkBuddy | DSH（DeepSeek Harness） |
|:--|:--|:--|:--|:--|:--|
| **定位 / 形态** | 开源、中文优先、本地优先的成品 AI 团队桌面（Electron）；可自托管、可选 MengBot Cloud / 聚合。 | 开源、本地优先的聊天式 bot 团队桌面；官方定位 open-source Grok Bot alternative。 | xAI / Cursor 闭源商业托管 AI teammates；desktop + mobile 客户端为同一账号的 Bots/对话服务。 | 腾讯云 CodeBuddy 团队的闭源商业办公 Agent 桌面工作台；Work / Coding 等模式，面向文档、数据、PPT、研究、邮件等办公交付。 | DeepSeek 的开源 MIT Agent Harness，不是单一成品应用：Cordis 插件化，桌面 app 或 `npx` 本地 Web UI；官方标 developer preview。 |
| **开源 / 许可** | 主程序 Apache-2.0；可审计、修改、自托管。第三方组件/素材/商标另列 NOTICE / LICENSING / TRADEMARKS。 | Apache-2.0；源码公开。 | 闭源商业，无公开源码/自托管版本。 | 闭源商业（腾讯）；未见开源客户端仓库；免费/付费套餐与积分以官网为准。 | MIT；GitHub 官方仓库 `deepseek-ai/deepseek-harness`，可读可改可写插件。 |
| **部署 / 数据位置** | 本地优先 `~/.mengbot/`；Electron 桌面 + Docker 自托管；调外部模型、连接器或可选云时必要数据出机。 | `127.0.0.1` 小 harness 管 agent 进程，数据 `~/.openmausbot`；自带本地 CLI 订阅账号；云电脑用 Boat 等第三方，或 Local VM；同样不是“绝不出机”。 | 运行在厂商托管云上的持久云电脑；关闭 app/合上笔记本/手机关机不停止后台 turn/routine；不可自托管。可选本地电脑命令是另一能力，默认每次询问。 | 本地客户端 Windows / macOS + Web；本地授权文件夹 + 云端沙箱双模式；企业版/私有化、数据驻留与审计以腾讯云官方为准。闭源商业。 | 本地运行 app 或 Web UI（默认本机 `127.0.0.1:3080`）；模型推理主要走 DeepSeek 云模型；本地工作区 + 插件运行时，开源可自行审计/改造。 |
| **多角色 / 团队协作** | ✅ 持久岗位 bot，各有角色、指令、模型、记忆、工具、工作目录；群组 / 部门 / 团队；`coordinate_bots` 派活 1–4 队友，咨询、接力、返工、验收回执，用户最终验收。 | ✅ 每个 bot 独立人格、线程记忆、模型、电脑与 connected apps；Rooms / Channels / Departments、房间内 @ 其他 bot 协作、团队模板可导入/导出分享。 | ✅ 多个有名字、职责、持续累积 context 的 Bots，可并行、协作与按 routines 运行；官方称 AI teammates that finish work。 | ✅ 多 Agent / 多任务并行，多 Agent 协同处理项目，每个任务/子任务有 workspace；偏任务与项目工作台，不是以“多个持久岗位 bot 的团队聊天”为核心。 | ◐ 官方页有 Agent teams（Experimental）、Subagents、Scheduled tasks（Experimental）、Automation 与大量插件；属开放底座，不提供 MengBot 式开箱即用的岗位团队流程。 |
| **真实动手 / computer** | ✅ 文件、终端、浏览器、授权操作电脑；后端本机 / 隔离 VM / 云桌面 / VPS；依引擎、模型、授权；本机控制默认关。 | ✅ 云 Linux 桌面（Boat）、隔离 Local VM、本机电脑（macOS / Win x64 host control；Ubuntu Xorg opt-in，Wayland disabled）+ 500+ Composio apps。 | ✅ 每人持久云电脑（浏览器/文件系统/终端），Bot 可登录你的工具；可选本机命令权限默认逐次询问，本地执行不改变托管主体。 | ✅ 授权本地文件夹读取/批量处理，任务需要时可运行脚本；交付 Word/Excel/PPT/PDF/报告/数据可视化/代码/网页等成品；Coding Mode 可开发；另有云端沙箱。 | ✅ 本地文件/数据/文档/代码/研究，能跑后台脚本、批处理、终端、检查工具调用 trace；插件可加工具、技能、UI。 |
| **模型接入 / BYO** | ✅ `mb:` MengBot 聚合或 `own:` 自带 CLI 登录、API Key、OpenAI 兼容、本地端点；`auto` / `fixed`；固定不可用明确报错。实际可用看安装、登录、Key、配额。 | ✅ 自带 Claude / Codex 本地 CLI、Grok Build、自定义 CLI；官方 README 也列 OpenRouter / Fireworks / DeepSeek / Cline / 自有兼容 provider，仓库驱动含 DeepSeek、Qwen、Kimi、MiniMax Code 等。 | 托管能力随 SuperGrok / Cursor 等付费生态提供，具体以官方为准；第三方模型 / BYOK 本次未查证。 | ✅ 国内站官方资料：内置 Kimi、MiniMax、智谱 GLM、DeepSeek、混元等国产模型，并支持自定义 API Key；国际站按套餐/credits 提供模型；具体可选与额度以官网/控制台为准。 | 官方产品页以 DeepSeek 模型为主；开源插件可扩展工具/界面，第三方模型或 BYOK 本次未查证，不写成不支持。 |
| **🇨🇳 国内友好** | 开源可自持路线里的差异化：简中默认、16 语言资源、完整中文文档；实际 MengBot 聚合目录覆盖国产文本/图片/视频/语音/判断（见下节实测），无需逐家配 Key；也可自配国内 CLI / 兼容端点。 | 有中文/繁中及多套语言；也有 DeepSeek/Qwen/Kimi/MiniMax 驱动并可 BYO，**不是没有中文或国内支持**。官方 README 主推 Claude / Codex / Grok Build；国内语音、账号/网络与组合需自行配置。 | 官方资料主打全球 Grok / Cursor 付费生态；简体中文界面、国产模型接入、国内支付/网络可用性本次未查证。 | 国内办公强项：腾讯本土产品，中文文档，国产模型内置，企业微信/腾讯文档/腾讯会议生态，手机可通过国内常用消息 App 远程下任务；对国内办公用户非常直接。 | DeepSeek 国产底座，官方提供中英双语资料，开源社区活跃，中文开发文档友好；偏底座/预览态，具体国内应用生态需靠插件。 |
| **语音 / 通话** | ✅ 公开基线多引擎朗读、语音消息、实时通话基础（部分需配置，豆包 realtime 未接）。🧪 下一版本独立 TTS / ASR / Realtime 槽与统一路由；本机运行构建默认 TTS=minimax-speech-2.8-hd、ASR=wand-asr-v1、call=moss-vl-realtime-1.0。 | ✅ 每 bot 自己的声音/语音提醒/通话；TTS：ElevenLabs、Fish Audio、Grok(xAI)、Mac voices、本地 Chatterbox；转写/麦克风 macOS 用 Apple on-device，Win/Linux 用 Fish Audio STT；部分需 key。 | 本次未查证。 | 本次未查证独立 TTS / ASR / Realtime 槽；不要把远程消息控制当成实时语音通话。 | 官方页列 Voice input（Experimental，实验性）；独立 TTS / ASR / 实时通话本次未查证。 |
| **公开平台 / 费用** | 主程序开源免费；模型/第三方/可选聚合/Cloud 另计。公开桌面目前仅 Windows x64 安装器 + zip；macOS/Linux 有打包配置，原生移动端尚在规划。 | Apache-2.0 免费 + BYO 自付；公开包更广：macOS Apple Silicon/Intel 签名公证 dmg、Windows x64、Ubuntu 24.04 deb/AppImage beta、Fedora rpm；另有手机 companion/Tailscale 等。 | 没有免费档；随 SuperGrok / Cursor 等付费计划提供（usage 规则、地区、税费以官方为准）。官方 desktop macOS/Win/Linux + mobile iOS/Android。 | Windows / macOS + Web；Assistant 远程控制可让手机从 Slack / Telegram / Discord / 钉钉 / 飞书 / 企业微信 / QQ 等发任务，在电脑执行并回传；免费/专业/企业套餐与积分以官网为准。 | MIT 开源免费；官方下载 macOS Apple silicon / Windows 64，Web `npx @deepseek-ai/dsh web`；模型使用/额度以 DeepSeek 官方为准；developer preview 功能会变化。 |

## MengBot「国内用户友好」的实证

### 界面与文档

- 简体中文默认；仓库 `src/locales` 共 16 套界面语言资源，中文文档、官网、安装/贡献说明完整维护。
- 对比：OpenMausBot、WorkBuddy、DSH 都各有中文友好之处；Grok Bot 未查证。MengBot 的差异不是“只有我们有中文”，而是 **开源可自持 × 中文优先 × 国产全栈一站式** 的组合。

### 实际聚合目录：国内文本、图片、视频、语音一起给

以下是 2026-12-21 本机 `GET http://127.0.0.1:8799/api/ai-models` 的实际脱敏摘要（只列模型 id/vendor；目录动态变化，以运行时为准）：

| 能力 | 实际目录中可见的国内模型代表 |
|:--|:--|
| 对话 | DeepSeek（v4-pro / v4.1-flash / flash 等）、豆包 Seed（2.1-pro / 2.0-mini / Turbo / Evolving）、Kimi K3.1 Pro、智谱 GLM 5.3/5.4、MOSS nex 等 |
| 图片 | 豆包 Seedream 5.5（与 OpenAI GPT Image 并存） |
| 视频 | 豆包 Seedance 2.0 Fast / 2.5 / 2.5 Flash |
| 实时通话 Realtime | MOSS VL Realtime 1.0、豆包 Seed Duplex 1.2.6.1 |
| 判断 Judge | MOSS nex 2.6 |
| 语音合成 TTS | MiniMax Speech 2.8 HD / Turbo |
| 语音输入 ASR | `wand-asr-v1` |

本机 `GET /api/speech/routing` 同时实测默认聚合路由为 TTS `minimax-speech-2.8-hd`、ASR `wand-asr-v1`、call `moss-vl-realtime-1.0`。

### 对国内用户意味着什么

- **少折腾账号与网络**：一个 MengBot 聚合入口覆盖国产文本、生图、生视频、语音合成、转写、实时语音，无需逐家 key、账单和接口。
- **保留 BYO 自由**：自有 DeepSeek / Kimi / Qwen / GLM 等 CLI 登录或其他兼容端点可走 `own:`。
- **中文工作流更自然**：中文界面/文档/模型、国产语音与人民币计费语境，更低依赖海外 CLI / 账号体系。
- **边界**：聚合额度、可用模型、价格随服务变化；独立 TTS/ASR 槽、统一路由等属于 🧪 开发完成待发布，不在公开 beta.14；WorkBuddy 等国产成品同样强，不能把“国内友好”说成独占。

## 各家最值得 respect 的能力

### OpenMausBot
- 直接开源对手。本地优先 + 自带 Claude/Codex/Grok、每 bot 独立人格/记忆/模型/电脑/Apps、Rooms/Channels/Departments、审批卡、跨平台发行都做得很完整。
- 多语言含中文，驱动含 DeepSeek/Qwen/Kimi/MiniMax，不能贬低。MengBot 要学习它更广的公开安装包和社区增长；差异是中文优先 + 国产全栈聚合 + 本地自持/自托管。

### Grok Bot
- xAI/Cursor 官方商业托管；持久云电脑、合上电脑后台继续、手机 App/多端同步、团队/企业隔离体验成熟。
- 闭源付费、不自托管。BYOK/第三方模型、中文界面、国产模型/支付、语音本次未查证。适合零运维、接受托管云付费的人。

### WorkBuddy（腾讯）
- 它不是弱小竞品：腾讯云 CodeBuddy 团队、国产办公场景强、中文优先、内置多家国产模型与自定义 Key，且有企业微信/腾讯文档/腾讯会议生态、Skills/MCP、多 Agent 并行、云端沙箱。
- 手机消息（国内常用 IM 与海外 IM）远程给电脑下任务已经可用，这是 MengBot 移动端路线要认真追赶的体验。
- 若你主要要 PPT/Excel/报告、企业办公闭环、免费/积分低门槛，WorkBuddy 更直接。MengBot 的差异是开源、自托管/本地数据自主、BYO CLI/端点、开放可改的岗位 bot 团队；不把 WorkBuddy 说成“不本地/不稳定/不能用国产模型”。

### DSH / DeepSeek Harness
- DeepSeek 官方开源 MIT，插件化「一切皆插件」；开发/日常/研究/后台任务、终端、trace、插件 Creator mode都强；开源社区巨大。
- 当前是 developer preview；Agent teams、Scheduled tasks、Voice input 等标实验性；更偏底座/可扩展 harness，不是开箱即用的岗位团队聊天工作台。模型以 DeepSeek 为主，第三方/BYOK未查证。
- MengBot 当前开发构建已把 DeepSeek Harness 桌面端作为引擎/受控会话集成（🧪，不在公开 beta.14）；Codex Desktop 集成在未来待办。两者可集成而非只能二选一。

## 怎么选

| 你更看重 | 更合身的选择 |
|:--|:--|
| 开源可自持、中文优先、国产文本/图像/视频/语音一站式、本地数据与岗位团队 | **MengBot** |
| 开源本地优先 AI 团队、已有 Claude/Codex/Grok 订阅、要最全 macOS/Linux 发行包 | **OpenMausBot** |
| 付费即可、零运维、云端常驻、现成原生手机 App | **Grok Bot** |
| 腾讯办公生态、PPT/Excel/报告交付、手机消息远程电脑、国产模型内置 | **WorkBuddy** |
| DeepSeek 开源底座、写插件/深度扩展、做可组合 Agent Harness | **DSH**（或将 DSH 桌面作为 MengBot 引擎 🧪） |
| 今天必须 macOS/Linux 成品包或移动端原生入口 | OpenMausBot / Grok Bot / WorkBuddy；MengBot 移动端在追赶 |
| 数据绝不离开本机/全离线 | 调用云模型的方案都不满足；需真正本地离线模型与工具，不能把本地优先等同离线 |

## 官方来源与核查日期（2026-12-21）

### OpenMausBot
- 仓库与 README：https://github.com/milind-soni/OpenMausBot ；原始 README https://raw.githubusercontent.com/milind-soni/OpenMausBot/main/README.md
- GitHub API（Apache-2.0 / TypeScript）：https://api.github.com/repos/milind-soni/OpenMausBot
- 本地化与引擎：repo main `src/locales/index.ts`、`src/locales/zh.json`、`src/locales/zh-tw.json`；`server/drivers/builtIn.ts`、`server/drivers/acp/{deepseek,qwen,kimi,minimax-code,grok}.ts`。
- 自持 `~/.openmausbot`、Claude/Codex/Grok Build、自定义 CLI、TTS/STT provider、平台包与 Rooms/Departments 均取官方 README Why/Features/Voice/Quick start/Drivers。
- 官方图标：repo `build/icon-1024.png`。

### Grok Bot（xAI / Cursor）
- 官方产品页：https://x.ai/bot
- 官方 FAQ：https://docs.x.ai/grok-bot/faq.md （不是 Grok 聊天 app；持久云电脑；合上设备后台仍继续）
- 官方 Cursor 文档：https://cursor.com/docs/grok-bot （持久云电脑含浏览器/文件系统/终端；平台；付费计划）
- 移动端：https://docs.x.ai/grok-bot/mobile.md ；企业隔离：https://docs.x.ai/grok-bot/teams-and-enterprises.md
- 本地电脑执行策略：https://docs.x.ai/llms.txt 的 Control access to your local computer 段；付费计划：https://grok.com/news/grok-bot-more-plans 。
- 图标：xAI 官方 GitHub 组织头像 https://github.com/xai-org.png?size=256 ，用作 xAI 生态标识。

### WorkBuddy（Tencent）
- 国际站官方概览（llms.txt）：https://www.workbuddy.ai/llms.txt ；区域：https://www.workbuddy.ai/ ；中国大陆站：https://www.workbuddy.cn/llms.txt
- 官方中文简介：https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Product-Guide （同一内容的官方 overview 亦见 workbuddy.ai/docs/zh/workbuddy/Overview）
- 事实来源：桌面 workstation 定位；Windows/macOS+Web；任务/多 Agent 并行；本地授权文件+云端沙箱；文档/表格/PPT/报告/代码等交付；Skills/MCP；Default/Full permissions；Assistant 手机消息远程控制（Slack/Telegram/Discord/钉钉/飞书/企业微信/QQ）；国产模型内置与自定义API Key、套餐/积分均见官方 llms/概览。
- 图标：官方站 https://www.workbuddy.cn/ `<link rel="icon">` 的官方 `assets/.../logo.svg`。

### DSH / DeepSeek Harness
- 官方产品页：https://www.deepseek.com/en/harness/ （public preview、open source、Desktop macOS Apple silicon/Windows64、every plugin、Agent teams/voice input/scheduled 实验标签、MIT）
- 官方仓库：https://github.com/deepseek-ai/deepseek-harness ；README https://raw.githubusercontent.com/deepseek-ai/deepseek-harness/master/README.md （Cordis 插件架构、developer preview、npx 本地 Web UI 127.0.0.1:3080）
- GitHub API 元数据：https://api.github.com/repos/deepseek-ai/deepseek-harness （MIT / TypeScript）。
- 图标：官方站 `/harness/favicon.svg`（官方 DeepSeek 鲸鱼标识）。

### MengBot
- 仓库/Release：https://github.com/EternalNight996/mengbot/releases/latest ；许可/打包/安装边界：README、LICENSE、NOTICE、LICENSING.md、TRADEMARKS.md、package.json、electron-builder.yml 与 docs。
- 国内模型/语音实证：2026-12-21 本机运行 `GET /api/ai-models`、`GET /api/speech/routing` 的脱敏字段；动态目录以运行时为准。
- 独立 TTS/ASR/Realtime 槽、统一自配注册表、DSH 桌面引擎集成等只在当前开发构建验证，不在公开 v0.1.36-beta.14，README 用 🧪 区分。

## English summary

MengBot’s direct open-source local-first peer is **OpenMausBot** (Apache-2.0, broad macOS/Windows/Linux packages, BYO Claude/Codex/Grok Build plus domestic drivers, strong rooms/voice/computer features). **Grok Bot** is the closed, paid xAI/Cursor hosted reference with always-on cloud computers and native mobile apps. **WorkBuddy** is Tencent’s serious closed-source, China-first office workbench: domestic models, WeCom/Tencent Docs/Tencent Meeting, multi-agent/task execution and already-working phone-to-PC messaging remote control. **DSH (DeepSeek Harness)** is DeepSeek’s MIT open-source plugin-first agent harness under developer preview; MengBot can even use the DSH desktop client as an engine in the next release.

Fair credit: OpenMausBot, WorkBuddy and DSH all have genuine Chinese/domestic strengths. MengBot’s chosen edge is the combination: **open-source ownership + Chinese-first docs/UI + one-stop domestic full-stack aggregation (DeepSeek, Doubao/Seedream/Seedance, Kimi, Zhipu GLM, MiniMax Speech, MOSS, wand-asr-v1) + a finished role-based team that delegates, reworks and accepts work.** Public MengBot desktop is currently Windows x64 only; native mobile, phone↔desktop/cloud control, and Codex Desktop integration are future priorities. Qualitative comparison only, official public sources as of 2026-12-21.