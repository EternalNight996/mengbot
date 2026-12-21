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
  <img src="assets/readme/hero-zh.png" width="100%" alt="MengBot 原创品牌视觉：一个人干不完的活，交给一支机器人团队。鹿标居中，五个角色环绕。" />
</p>

<p align="center"><sub>原创品牌视觉，不是产品截图。真实开发构建界面见下方 ↓</sub></p>

<p align="center">
  <img src="https://img.shields.io/badge/%E5%A4%9A%E5%B2%97%E4%BD%8D%E5%9B%A2%E9%98%9F-7C5CFF?style=for-the-badge" alt="多岗位团队" />
  <img src="https://img.shields.io/badge/%E7%9C%9F%E6%AD%A3%E4%BC%9A%E5%8A%A8%E6%89%8B-22C55E?style=for-the-badge" alt="真正会动手" />
  <img src="https://img.shields.io/badge/%E6%A8%A1%E5%9E%8B%E8%87%AA%E7%94%B1-F59E0B?style=for-the-badge" alt="模型自由" />
  <img src="https://img.shields.io/badge/%E6%9C%AC%E5%9C%B0%E4%BC%98%E5%85%88-06B6D4?style=for-the-badge" alt="本地优先" />
  <img src="https://img.shields.io/badge/%E8%AF%AD%E9%9F%B3%E7%8B%AC%E7%AB%8B-EC4899?style=for-the-badge" alt="语音独立" />
  <img src="https://img.shields.io/badge/%E5%9B%BD%E5%86%85%E5%8F%8B%E5%A5%BD-EF4444?style=for-the-badge" alt="国内友好" />
</p>

<p align="center"><a href="https://github.com/EternalNight996/mengbot/releases/latest"><strong>⬇ 下载最新版</strong></a>（Windows x64） · <a href="https://docs.mengbot.com.cn/docs"><strong>文档</strong></a> · <a href="#quick-start"><strong>源码 / Docker</strong></a> · <a href="README.en.md"><strong>English</strong></a> · <a href="https://github.com/EternalNight996/mengbot/stargazers"><strong>⭐ Star</strong></a> · <a href="https://github.com/EternalNight996/mengbot/fork"><strong>🍴 Fork</strong></a></p>

## 🟣 实机截图 · See it running

> **先看真的。** 四张都来自当前开发构建的 AI 设置界面，点击可看 1600×900 原图。

<p align="center">
  <a href="assets/readme/screenshots/model-routing.png"><img src="assets/readme/screenshots/model-routing.png" width="100%" alt="开发构建实机截图：设置中的 AI 首页，显示自配模型入口与七类能力固定模型卡，来源含 MengBot 聚合和自配模型。" /></a>
</p>

<p align="center"><sub><strong>🧪 开发构建实机 · 模型自由</strong>　七类能力各有固定模型，MengBot 聚合与自配同屏。</sub></p>

| 🗂️ 自配模型 · 统一注册表 | 🎙️ 声音独立 · 三路实际路由 |
|:--:|:--:|
| <a href="assets/readme/screenshots/self-models.png"><img src="assets/readme/screenshots/self-models.png" width="100%" alt="开发构建实机截图：自配模型统一注册表只读总览，按七类展示演示模型、来源、适配器类型与就绪状态。" /></a> | <a href="assets/readme/screenshots/voice-settings.png"><img src="assets/readme/screenshots/voice-settings.png" width="100%" alt="开发构建实机截图：声音设置当前生效区域，朗读、语音输入、实时通话三行分别显示演示模型与就绪状态。" /></a> |
| <sub><strong>🧪 统一注册表</strong>　一屏看清自配模型、来源、类型与就绪状态。</sub> | <sub><strong>🧪 声音独立</strong>　朗读、语音输入、实时通话三行分别生效。</sub> |

<p align="center">
  <a href="assets/readme/screenshots/voice-pricing.png"><img src="assets/readme/screenshots/voice-pricing.png" width="82%" alt="开发构建实机截图：朗读语音合成详情页，可选择自动适配或固定模型，演示列表包含不同来源与计费方式的语音模型。" /></a>
</p>

<p align="center"><sub><strong>🧪 开发构建实机 · 朗读选型</strong>　自动适配或固定一个模型；演示价格不是供应商报价。</sub></p>

<p><sub><strong>截图口径：</strong>四张均为<strong>真实开发构建 UI</strong>（当前工作区真实 dist 前端 + dist-server 的构建产物），在隔离演示工作区采集；<strong>不是公开 v0.1.36-beta.14 实测</strong>。角色、模型目录、价格 / 额度、就绪状态均为本地 stub 演示数据，不是实际模型生成、真实付费或供应商报价；四张都展示下一版本开发能力，公开 beta.14 不包含。图底部「演示工作区 · 演示数据」是截图外加声明，不是产品 UI 或按钮。</sub></p>

> **一句话：模型自由选，声音分开配。**

## 🟠 为什么是 MengBot

> **不是另一个聊天框。是一支有岗位、有记忆、会动手的 AI 团队。**

模型已经会写、会查、会调用工具。你缺的不是更聪明的回答，而是能把活接过去、做完、交回来的人手。

- 🧑‍💼 **多岗位团队** — 每个 bot 有持久角色、记忆、工具和工位；`coordinate_bots` 可派活给 1–4 名队友，咨询、接力、返工并带回验收回执，**你验收**。
- 🛠️ **真的会动手** — 在授权范围内读写文件、跑终端、用浏览器、操作电脑；后端可选本机 / 隔离 VM / 云桌面 / VPS，取决于引擎、模型与授权，本机控制默认关。
- 🎛️ **模型自由** — 自带 CLI 登录、API Key、OpenAI 兼容或本地端点，也可选 MengBot 聚合；`auto` / `fixed` 路由，可用性看安装、登录与配额。
- 🇨🇳 **对国内用户更友好** — 开源可自持路线里少有的中文优先 + 国产全栈：简体中文默认、完整中文文档；MengBot 聚合目录直接提供 DeepSeek、豆包 / Seedream / Seedance、Kimi、智谱 GLM、MiniMax Speech、MOSS 实时语音、`wand-asr-v1` 等国产文本、图片、视频与语音模型（以实际目录为准），不必逐家配 Key；也支持自配国内 CLI 与兼容端点。
- 🎙️ **声音独立** — 公开基线已有多引擎朗读、语音消息、实时通话基础；独立 TTS / ASR 槽是下一版本能力 🧪。写文案的模型不必同时是朗读它的那个。
- 🧠 **本地优先的记忆与工具箱** — `MEMORY.md` / workspace 本地优先；Composio 连接器、MCP / 技能、例程与 Webhook 都能接。审批可逐项收紧——**源码默认 `full`，不是最严档**。

## 🔵 同台对比

> **不是谁最强，而是谁更合身。** 五个直接参照：**OpenMausBot** 是同赛道开源本地优先对手；**Grok Bot** 是 xAI / Cursor 的商业托管云参考；**WorkBuddy** 是腾讯面向办公交付的国产闭源成品；**DSH（DeepSeek Harness）** 是 DeepSeek 的开源插件式 Agent Harness。都能让 AI 动手；区别在开放与自持、团队形态、国内体验和交付侧重。

| 维度 | <img src="assets/readme/icons/mengbot.png" width="24" height="24" alt="MengBot"> 🟣 **MengBot** | <img src="assets/readme/icons/openmausbot.png" width="24" height="24" alt="OpenMausBot"> **OpenMausBot**（MausBot） | <img src="assets/readme/icons/grokbot.png" width="24" height="24" alt="Grok Bot"> **Grok Bot** | <img src="assets/readme/icons/workbuddy.png" width="24" height="24" alt="WorkBuddy"> **WorkBuddy** | <img src="assets/readme/icons/dsh.png" width="24" height="24" alt="DeepSeek Harness"> **DSH**（DeepSeek Harness） |
|:--|:--|:--|:--|:--|:--|
| **定位 / 形态** | 开源、中文优先、本地优先的成品 AI 团队桌面工作台。 | 开源、本地优先的聊天式 AI 团队桌面；独立 Grok Bot 替代品。 | xAI / Cursor 的商业托管 AI 队友；桌面 + 手机同步。 | 腾讯云 CodeBuddy 团队的商业办公 AI Agent 桌面工作台，主打文档 / 表格 / PPT / 分析等交付。 | DeepSeek 的开源 Agent Harness（developer preview），「一切皆插件」，桌面 + 本地 Web。 |
| **开源 / 许可** | ✅ 主程序 Apache-2.0。 | ✅ Apache-2.0。 | 闭源商业；不可自托管。 | 闭源商业（腾讯）；未见开源客户端。 | ✅ MIT；源码公开，可改可扩展。 |
| **部署 / 数据** | Electron 桌面 + 自托管 + 本地优先；可选 MengBot 聚合 / Cloud；调外部服务时数据会出机。 | 本机 `127.0.0.1` harness，数据 `~/.openmausbot`；自带 CLI 账号；云电脑可经 Boat 等第三方。 | 厂商托管云，每用户持久云电脑；合上电脑后台仍继续；不可自托管。 | Windows / macOS 桌面 + Web；本地授权文件 + 云端沙箱双模；闭源商业，企业方案以官方为准。 | MIT 开源；桌面 macOS（Apple silicon）/ Windows 64，或 `npx` 本地 Web UI；运行本地，模型推理主要走 DeepSeek 云模型。 |
| **多角色团队** | ✅ 持久岗位 bot：角色 / 指令 / 模型 / 记忆 / 工具 / 工作目录；群组 / 部门 / 团队；`coordinate_bots` 派 1–4 队友、咨询 / 接力 / 返工 / 验收回执。 | ✅ 每 bot 独立人格 / 记忆 / 模型 / 电脑 / Apps；Rooms / Channels / 部门 / 团队模板导入分享。 | ✅ 多个有名字、职责与持续上下文的 Bot；并行、协作与 routines。 | ✅ 多 Agent / 多任务并行协同，各有 workspace；偏任务项目工作台，不是以持久岗位 bot 聊天团队为核心。 | ◐ Agent teams（实验性）、Subagents、Scheduled tasks（实验性）与插件；是通用 harness，不是成品岗位团队工作流。 |
| **真实动手** | ✅ 文件 / 终端 / 浏览器 / 电脑；本机 / 隔离 VM / 云桌面 / VPS；本机控制默认关。 | ✅ 云 Linux 桌面 / 隔离 Local VM / 本机电脑 + Composio；macOS / Win 支持 host control，Ubuntu 有条件。 | ✅ 持久云电脑：浏览器 / 文件 / 终端；可选本地电脑命令，默认每次询问。 | ✅ 授权本地文件夹读写、批量文件、运行脚本；交付报告 / Excel / PPT / Word / PDF / 代码 / 网页；云端沙箱。 | ✅ 本地文件 / 数据 / 文档 / 代码 / 研究 / 后台脚本 / 终端，插件可扩展工具与界面。 |
| **模型接入** | ✅ 自带 CLI 登录 / API Key / OpenAI 兼容 / 本地端点 + 可选 MengBot 聚合。 | ✅ Claude / Codex 本地 CLI、Grok Build、自定义 CLI；也可配 OpenRouter / Fireworks / DeepSeek / Cline / 兼容端点及 Qwen / Kimi / MiniMax 等驱动。 | 随 xAI / Cursor 付费生态提供托管能力；第三方模型 / BYOK **未查证**。 | ✅ 内置 Kimi、MiniMax、智谱 GLM、DeepSeek、混元等国产模型，支持自定义 API Key（国内站官方资料）；套餐与积分以官网为准。 | 官方产品页以 DeepSeek 模型为主；开源可写插件扩展，第三方模型 / BYOK **本次未查证**。 |
| 🇨🇳 **国内友好** ⭐ | 🟣 **开源可自持路线里少有的中文优先 + 国产全栈**：简中默认 / 中文文档；聚合目录实际覆盖 DeepSeek、豆包 / Seedream / Seedance、Kimi、智谱 GLM、MiniMax Speech、MOSS、`wand-asr-v1` 等，不必逐家配 Key；也能自配国内端点。 | ✅ 仓库含简中 / 繁中等多语言；也有 DeepSeek / Qwen / Kimi / MiniMax 驱动。官方 README 主推 Claude / Codex / Grok Build；国内模型与语音组合需自行配置。 | 官方资料主打 Grok / Cursor 全球托管；简中界面、国产模型、国内支付 / 可用性**未查证**。 | ✅ **国产办公强项**：中文优先、内置多家国产模型、企业微信 / 腾讯文档 / 腾讯会议生态与本地化支持。 | ✅ DeepSeek 国产底座；官方中英双语、开源社区活跃，中文开发资料友好；开放但偏底层与预览态。 |
| **语音** | ✅ 公开版多引擎朗读 / 语音消息 / 实时通话基础；🧪 下一版本独立 TTS / ASR / Realtime 槽与统一路由；聚合默认走 MiniMax Speech / MOSS / `wand-asr-v1` 等国产栈。 | ✅ 每 bot 自己的声音 / 提醒 / 通话；TTS：ElevenLabs / Fish Audio / Grok / Mac / Chatterbox；转写：macOS Apple、Win/Linux Fish Audio。 | 本次**未查证**。 | 本次**未查证**独立 TTS / ASR / Realtime 槽。 | 官方页列 **Voice input（实验性）**；独立 TTS / 实时通话**未查证**。 |
| **平台 / 费用** | 主程序开源免费，模型 / 可选服务另计；公开桌面目前 **Windows x64**，macOS / Linux 走源码或 Docker，移动端规划中 🗓。 | 开源免费，BYO / 第三方自付；公开包：macOS Intel/ARM 签名 dmg、Windows x64、Ubuntu / Fedora，跨平台更全。 | 随 SuperGrok / Cursor 等付费计划提供，具体以官方为准；desktop macOS/Win/Linux + 手机 iOS/Android。 | Windows / macOS + Web；支持手机通过 Slack / Telegram / Discord / 企微 / 飞书 / 钉钉 / QQ 等发任务给电脑端远程执行；有免费 / 专业 / 企业方案，以官网为准。 | MIT 开源免费；桌面 macOS / Windows + Web；模型使用与额度以 DeepSeek 官方为准；当前 developer preview。 |

<p><sub><strong>符号：</strong>✅ 官方资料明确　◐ 部分支持 / 实验性 / 需配置　<strong>未查证 ≠ 不支持</strong>　🧪 已开发待发布　🗓 规划中。<br /><strong>截至 2026-12-21 官方公开资料；仅定性对照，不是独立实测、跑分或排名，竞品优势如实列出。</strong> 完整边界、证据与官方来源 → <a href="docs/COMPARISON.md">docs/COMPARISON.md</a>。图标为各产品官方标识，仅作识别；商标归各自权利人。</sub></p>

> **公道话：** OpenMausBot 把开源本地优先 AI 团队和跨平台发行做得很完整；Grok Bot 的云端常驻与手机同步是托管标杆；WorkBuddy 的国产办公交付、腾讯生态与手机消息远程很能打；DSH 的开放插件架构与 DeepSeek 底座很强，而且正是 MengBot 已集成（🧪）的桌面引擎之一。**MengBot 的差异化是：开源可自持 × 中文优先 × 国产文本/图像/视频/语音一站式聚合 × 有岗位、能派活验收的成品团队。**

**怎么选？**

- 🟣 **要开源可自持、中文优先、国产模型/语音一站式、本地数据** → **MengBot**
- 🟠 **要开源本地团队、已有 Claude / Codex / Grok 订阅、最看重跨平台安装包** → OpenMausBot
- ⚫ **愿意付费、不想运维，要云端常驻与现成手机 App** → Grok Bot
- 🟢 **要腾讯办公生态、大量 PPT / Excel / 报告交付，或想用手机消息控电脑干活** → WorkBuddy
- 🔵 **想用 DeepSeek 开源底座做插件开发/二次扩展，或把 DSH 当引擎** → DSH（也可将 DSH 桌面端接入 MengBot 🧪）

**什么时候别选 MengBot？**

- **今天就要 macOS / Linux 成品包或原生手机 App** → OpenMausBot / Grok Bot 更现成；手机消息远程办公可直接看 WorkBuddy。MengBot 移动端在追赶（见未来）。
- **主要做 PPT / Excel / 报告且深度依赖腾讯办公生态** → WorkBuddy 更对路。
- **想自己写插件或只想要一个开放 Agent 底座** → DSH 更底层、更自由；MengBot 是成品团队工作台，也可反过来把 DSH 当引擎。
- **要求所有数据绝不离机 / 全离线** → 本地优先 ≠ 全离线；调外部模型/连接器仍会发送所需数据。


## 🟢 功能进度

> **三张表，三种状态，不混写。** ✅ 今天能装；🧪 已做好等发版；🗓 还在路上。

### ✅ 已上线｜现在就能用（公开 `v0.1.36-beta.14`）

| 领域 | 已上线能力 | 关键边界 |
|:--|:--|:--|
| 👥 **团队协作** | 多岗位持久 bot、群组 / 部门 / 团队；`coordinate_bots` 派活给 1–4 名队友，咨询、接力、返工、验收回执。 | 你验收；不宣称自动互审。 |
| 🛠️ **真实执行** | 受支持引擎读写文件、跑终端、用浏览器、授权操作电脑；后端本机 / 隔离 VM / 云桌面 / VPS。 | 依引擎、模型与授权；本机控制默认关。 |
| 🎛️ **模型自带** | 自带 CLI 登录、API Key、OpenAI 兼容或本地端点，也可选 MengBot 聚合；`auto` / `fixed`。 | 可用性看安装、登录与配额。 |
| 🎙️ **多引擎语音基础** | 多引擎朗读、语音消息、实时通话基础。 | 部分适配需配置，豆包未接；独立槽见 🧪。 |
| 🎨 **图片与短视频** | 对话里直接生成图片、短视频。 | 需配置模型与服务；非免费无限量，非所有模型支持。 |
| 🧠 **本地记忆与用量** | `MEMORY.md`、workspace、加密导出备份；本机用量、token、耗时 trace 与检查器。 | 本地优先 ≠ 绝不上云；外部调用会发必要数据。 |
| 🔌 **工具与生态** | Composio（Gmail / GitHub / Slack / Notion 等）+ 每 bot 工具权限；MCP、技能与模板市场；内置 4 个 skills。 | 自托管需自备 Composio Key / 集成；不是开箱接所有应用。 |
| ⏰ **例程与 Webhook** | 一次 / 间隔 / 工作日 + 启动补跑 + Webhook。 | 桌面本地例程关机停止；仅可选独立 My Cloud 可离线续跑。 |
| 🛡️ **审批与权限** | `ask` / `edits` / `auto` / `full` / `custom`，逐项审批、每 bot 白名单、接管。 | **源码默认 `full`，不是最严档**，请按任务收紧。 |
| 🖥️ **桌面、自托管与语言** | Electron 桌面 + Docker 自托管 + 可选 Cloud；中文优先，16 种界面语言。 | 公开附件仅 Windows x64 安装器 + zip；macOS / Linux 有打包配置、暂无公开资产。 |

### 🧪 已开发完成｜待下一版本

> 已在当前开发构建验证，**不在公开 `v0.1.36-beta.14` 包内**；以正式 Release 说明与实际界面为准。

| 能力 | 已完成什么 | 状态 / 边界 |
|:--|:--|:--|
| 🧩 **自配模型显式类型** | 通用 OpenAI 兼容实例可逐模型声明 `chat` / `realtime`；自动默认 / 回落只选 `chat`。 | 仅实际支持的类型可选；其他类型需专用适配器。 |
| 🗂️ **统一自配模型注册表** | 一屏按七类查看自配模型、来源、就绪状态与原因，只读脱敏。 | 不是任意模型任改七类；专用图像 / 视频 / TTS / ASR 仍走专用适配器。 |
| 🎚️ **TTS / ASR 独立槽** | 共七槽：Chat / Image / Video / TTS / ASR / Realtime / Judge；旧 voice 自动兼容迁移。 | 改朗读不再影响转写；公开包仍是旧语音槽。 |
| 🧭 **统一语音路由** | 说 / 听 / 通话统一 MengBot 路由；显式自配优先，本机语音不被云端强制接管；固定不可用明确报错。 | 并扩展更多自配语音适配；旧模糊配置兼容有边界。 |
| 🎬 **视频原生播放与来源落库** | 聊天生成的视频自动用原生播放器；实际生成模型与来源写入附件 / 用量。 | 不拿当前设置冒充历史模型；旧附件缺字段不编造。 |
| 🧾 **实扣定时校准** | 用量页切「MengBot 实扣 / 本机记录」；账号实扣与本地估算分账不混加。 | 账号维度、只读不回写本机账本；估算与最终结算不同。 |
| 🖥️ **桌面端引擎集成（DeepSeek Harness）** | 把已安装的 DeepSeek Harness 桌面端作为引擎 / 受控会话，复用回合、工具与审批框架。 | 当前开发构建能力，不在公开 beta.14；真实截图待授权演示环境补。 |

### 🗓 未来方向｜不承诺日期

> **未排期、无日期承诺、可能调整**；是否上线以正式 Release 为准。

| 阶段 | 方向 | 说明 / 边界 |
|:--|:--|:--|
| 🚀 **Priority · 尽快推进** | 📱 **移动端化（优先）** | 尽快让手机成为正式入口：派活、看进度、审批、接管、收结果，不再只靠桌面/浏览器；原生移动端尚未发布。 |
| 🚀 **Priority · 尽快推进** | 🔗 **手机连接电脑端与云端** | 手机远程连接自己的电脑端工作区，也能连可选 MengBot Cloud；外面也能派活、审批、验收、续聊（方向，细节未定）。 |
| 🚀 **Priority · 尽快推进** | 🧩 **接入 Codex 桌面端** | 继 DeepSeek Harness 桌面引擎集成后，推进 Codex 桌面端接入/连接，让更多已安装客户端成为可调用引擎（未发布）。 |
| 🟣 **Direction · 已批准设计** | 通用自配端点协议扩展 | 当前开发构建仅 `chat` / `realtime` 可执行；公开 beta.14 尚无显式类型，其他类型须先有适配器，不能只加标签。 |
| 🟣 **Direction · 已批准设计** | 角色音色元数据升级 | 新 TTS / 通话模型支持的新音色可按模型动态进入角色选择；现通话音色表仍部分静态。 |
| 🔵 **Exploring · 探索** | 更多国产图片模型原生适配 | 通义万相 / 即梦 / 混元等候选，也可走聚合。 |
| 🔵 **Exploring · 探索** | 补齐国内实时语音适配 | MiniMax / 讯飞等需端点模型；豆包尚未接入。 |
| 🔵 **Exploring · 探索** | 更多云电脑 / 云手机后端 | 自建优先，第三方评估中。 |
| 🟢 **Ongoing · 持续** | 本地化、多语言、文档与真实示例 | 持续改进，让更多人和任务顺利上手。 |


## 🗺️ 架构与五步协作示意

<p align="center"><img src="assets/readme/architecture.png" width="100%" alt="MengBot 架构示意：用户 / 团队 → 工作台 → 机器人团队工作区 → 模型路由层 → 模型供应商；右侧为本地数据、可选部署与安全边界注释。" /></p>

<p align="center"><img src="assets/readme/workflow.png" width="100%" alt="MengBot 五步协作示意：拆需求、分工、调用工具执行、接力与验收、产出与沉淀。" /></p>

以上是产品结构与协作示意，**不是实机截图、录屏或性能承诺**；图中下版本能力以进度表为准。**本地优先 ≠ 绝不上云：** 配置、会话、附件、`MEMORY.md` 与 workspace 默认落在 `~/.mengbot/`；调用外部模型或连接器时，必要数据会发送给对应服务。协作流程是拆需求 → 分工 → 调用工具执行 → 接力 / 验收 → 产出与沉淀，是否通过由你验收，不宣称自动互审。


<a id="quick-start"></a>

## 🟡 Quick Start

> **想马上用？下载 Windows x64 最新版。** 源码与 Docker 放在下面，按需点开。

### ⬇️ 直接下载（最快）

到 [GitHub Releases](https://github.com/EternalNight996/mengbot/releases/latest) 获取最新公开版。当前预构建附件：**Windows x64 安装器 + zip**。

> **只从官方 Release 下载。** 安装包可能未签名，Windows 可能提示「未知发布者」。macOS / Linux 目前走源码或 Docker；公开附件以 Releases 为准。

<details>
<summary><strong>🛠️ 从源码运行（开发者）</strong></summary>

需要 **Node.js ≥ 24**、**pnpm 10.33.0**（已由 `packageManager` 锁定），以及至少一个已安装并登录的受支持智能体 CLI（如 Claude 或 Codex）。

```bash
git clone https://github.com/EternalNight996/mengbot.git
cd mengbot
corepack enable
pnpm install --frozen-lockfile

# 再开三个独立终端，均在仓库根目录运行：
pnpm dev:server    # 本地服务端 → http://127.0.0.1:8799
pnpm dev           # Vite 前端 → http://127.0.0.1:5199
pnpm dev:desktop   # Electron 桌面端（依赖前两个进程）
```

首次安装会下载 Electron 等二进制，需要网络。没有可用智能体 CLI，源码即使能启动也还不能真正和机器人聊天。

</details>

<details>
<summary><strong>🐳 Docker 自托管（服务器 / NAS）</strong></summary>

**先构建基础镜像，再用 Compose 启动：**

```bash
docker build -t mengbot:latest .
docker compose up -d --build
```

完成后打开 [http://localhost:8080](http://localhost:8080)。Compose 默认只绑定 `127.0.0.1:8080`，不会自动暴露到公网。不要跳过 `docker build`：首次构建需联网拉取依赖与镜像，并消耗 CPU、内存、磁盘与时间。默认配置即可启动，需要改端口 / 绑定地址 / 数据卷时看 [.env.example](.env.example)。自托管不附赠模型额度；登录配对、引擎与模型配置见[官方文档](https://docs.mengbot.com.cn/docs)。

</details>

## 🟣 FAQ · 先把边界说清楚

<details>
<summary><strong>点开看 7 个常见问题</strong></summary>

- **要自备 API Key 吗？** 不一定。`mb:` 走 MengBot 聚合，`own:` 自带账号、密钥或端点；聚合可用模型、额度与计费以官网和控制台为准。语音 / 图像 / 视频及部分连接器需先配置服务；自托管可能需自备第三方 Key。
- **本地优先就是不上云吗？** 不是。配置、会话、附件、`MEMORY.md` 与 workspace 默认在 `~/.mengbot/`；调用外部模型、连接器或可选云服务时，完成请求所需的数据会出机。
- **关掉电脑，例程还会跑吗？** 桌面本地例程不会，关机后在本地停止；只有可选的独立 My Cloud 能在电脑离线时继续，不是桌面端自带免费功能，可用性与价格以官网为准。
- **哪些平台有公开安装包？** 目前只有 Windows x64 安装器与 zip；macOS / Linux 有 Electron 打包配置但暂无公开预构建资产，以 Releases 为准。
- **免费吗？** 主程序 Apache-2.0，使用、修改、自托管不付授权费；模型调用、第三方连接器、语音 / 图像 / 视频服务与可选 My Cloud 可能收费，价格以官网为准，赞助自愿。
- **截图都是真实吗？** 四张都是真实开发构建 UI（真实构建产物，不是设计稿或合成界面），在隔离演示工作区采集；角色、模型目录、价格 / 额度、就绪状态为本地 stub 演示数据，不是实际付费、真实模型输出或供应商报价。它们展示下一版本能力，公开 beta.14 不包含，也不是公开包实测。
- **会自动互审或自动验收吗？** 不这样宣称。MengBot 提供派活、咨询、接力、返工与验收回执；是否通过由你验收。流程里的「接力 / 验收」是验收关口，不是机器人互审完自动放行。

</details>

## 🟣 一起把它做得更好

> **⭐ Star 让更多人看到；🍴 Fork 改成你自己的 AI 团队。**

**[⭐ Star MengBot](https://github.com/EternalNight996/mengbot/stargazers) · [🍴 Fork 开始你的版本](https://github.com/EternalNight996/mengbot/fork)**

遇到问题或想讨论工作流？来 [Issues](https://github.com/EternalNight996/mengbot/issues)。提代码或文档前先读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [AGENTS.md](AGENTS.md)：`Fork → 分支 → 小步修改 → pnpm typecheck && pnpm lint && pnpm test → PR`；改动语言包再跑 `pnpm i18n:check`。赞助完全自愿，见 [SPONSOR.md](SPONSOR.md)；也欢迎访问[官网](https://www.mengbot.com.cn/)了解产品与可选服务。

### License

- 主程序：[LICENSE](LICENSE)（Apache-2.0）。可商用、自托管与二次开发，需保留适用版权与许可声明。
- 第三方组件、素材、模板与商标：见 [NOTICE](NOTICE)、[LICENSING.md](LICENSING.md)、[TRADEMARKS.md](TRADEMARKS.md)，以及随包分发的 `licenses/`；归属与使用条件以对应文件为准。

<p align="center"><sub>© 2026 惠州市梦游科技有限公司 · MengBot · <a href="https://www.mengbot.com.cn/">mengbot.com.cn</a></sub></p>
