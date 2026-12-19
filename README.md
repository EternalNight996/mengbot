<p align="center">
  <img src="public/app-icon-512.png" width="64" alt="MengBot 应用图标" />
</p>

<h1 align="center">MengBot · 开源 AI 机器人团队工作台</h1>

<p align="center"><strong>一个人干不完的活，交给一支机器人团队。</strong></p>

<p align="center">
  <a href="https://github.com/EternalNight996/mengbot/stargazers"><img src="https://img.shields.io/github/stars/EternalNight996/mengbot?style=flat-square&amp;label=stars&amp;color=7C5CFF" alt="GitHub stars" /></a>
  <a href="https://github.com/EternalNight996/mengbot/releases/latest"><img src="https://img.shields.io/github/v/release/EternalNight996/mengbot?style=flat-square&amp;label=release&amp;color=22D3EE" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-34D399?style=flat-square" alt="License: Apache-2.0" /></a>
  <a href="https://www.mengbot.com.cn/"><img src="https://img.shields.io/badge/website-mengbot.com.cn-F59E0B?style=flat-square" alt="Website" /></a>
  <a href="https://docs.mengbot.com.cn/docs"><img src="https://img.shields.io/badge/docs-Read%20the%20docs-60A5FA?style=flat-square" alt="Documentation" /></a>
</p>

<p align="center">
  <a href="https://www.mengbot.com.cn/"><strong>官网</strong></a> · <a href="https://docs.mengbot.com.cn/docs"><strong>文档</strong></a> · <a href="https://github.com/EternalNight996/mengbot/releases/latest"><strong>下载</strong></a> · <a href="README.en.md"><strong>English</strong></a>
</p>

<p align="center">
  <img src="assets/readme/hero-zh.png" width="100%" alt="MengBot 原创品牌视觉：一个人干不完的活，交给一支机器人团队。鹿标居中，指挥官、研究、工程师、客服、运营五个角色环绕。" />
</p>

<p align="center"><sub>原创品牌视觉，不是产品界面截图。</sub></p>

## 不是另一个聊天框。

**你缺的可能不是更聪明的回答，而是把事做完的人手。**

模型已经会写、会读、会调用工具。真正卡住一个人的，是事情一多，你还在窗口之间复制上下文、追进度、收拾残局。问题不是模型会不会，而是它有没有被组织成一支能接活的团队。

MengBot 换了一种组织方式：**给每个 bot 一个岗位、一份记忆、一套工具和一个工位。** 你给目标和验收标准；机器人可以派活、咨询队友、接力、返工，再带着验收回执回来。最终由你决定通过、退回还是接管。

它不是又一个套壳聊天框，而是中文优先、本地优先的开源 AI 机器人团队工作台：Electron 桌面端，加上可自托管的服务端。主程序 Apache-2.0；模型可走 MengBot 聚合，也可自带账号与密钥；配置、会话、记忆和工作区默认留在本地。界面默认简体中文，另附 15 种语言包——中文优先，不是中文限定。

**现在就开始：** [下载最新版](https://github.com/EternalNight996/mengbot/releases/latest)（当前公开为 Windows x64） · [阅读文档](https://docs.mengbot.com.cn/docs) · [从源码或 Docker 运行](#quick-start) · [English](README.en.md)

### 快速导航

- [为什么是现在](#为什么是现在) —— 模型会干活了，缺的是组织方式
- [你能得到什么](#你能得到什么) —— 七项核心能力
- [模型与语音](#模型你选声音也你选) —— `mb:` / `own:`，七个独立槽位
- [架构与边界](#一张图看懂它怎么运转) —— 五步工作流，什么留在本地
- [Quick Start](#quick-start) —— 直接下载、从源码运行、Docker 自托管
- [使用场景](#谁在用它怎么用) —— 创作者、开发者、运营与研究
- [常见问题与边界](#常见问题与边界) —— Key、上云、关机、平台与费用
- [为什么开源](#为什么开源) —— 开放的权利与责任
- [参与贡献](#参与贡献) —— 仓库地图、校验命令与 Roadmap

### 为什么是现在

模型能力已经足够强，个体却被留在了「指挥成本」里：

- **工具很多，编制没有。** 你会写代码的窗口、会查资料的窗口、会画图的窗口各干各的：不互相交接，也不记得上一棒做到哪。
- **回答问题容易，对结果负责难。** 真正的交付包含上下文、执行、检查、返工与验收，不是一段听起来合理的文字。
- **全交给黑盒，又不放心。** 你希望它真能动手，也希望知道它用了什么模型、能动哪些文件、什么时候该停下来问你。

MengBot 的答案是把「团队」做进产品：角色、记忆、工具、工位、协作方式与审批边界都在同一个工作台里。**不是让 AI 更像人，而是让一组 AI 更像一支能交付的队伍。**

## 你能得到什么

不是一个更长的功能清单，而是七件过去要拼好几个工具才能做到的事。

| 你得到的 | 具体意味着什么 |
|:--|:--|
| **有岗位的团队**<br>不是一排相同的对话框。 | 每个 bot 有自己的角色、记忆、工具与工位。通过 `coordinate_bots`，机器人可以把活派给 **1–4 名队友**，咨询、接力、要求返工，并带回验收回执。 |
| **真的会动手**<br>交付物，不是操作建议。 | 在授权范围内读写文件、运行终端命令、操作浏览器、调用已配置的工具。执行后端可以是本机、隔离 VM、云桌面或 VPS 容器，取决于引擎、模型与授权；本地电脑控制默认关闭，并非所有模型都支持。 |
| **模型你做主**<br>不为一个模型绑死整套工作流。 | 用 `mb:` 接入 MengBot 聚合，或用 `own:` 自带账号、密钥与端点。支持 `auto` / `fixed` 路由；实际可用的实例取决于安装的引擎、登录状态、密钥与配额。 |
| **记得住上下文的工作区** | 岗位、会话、附件、记忆（`MEMORY.md`）与 workspace 默认保存在本地，让队友成为长期同事，而不是每次从零开始的一次性对话。 |
| **会长出来的工具箱** | 通过 Composio 授权接入 Gmail、GitHub、Slack、Notion 等连接器，也支持 MCP、技能与按 bot 配置的工具权限。仓库实际内置 **4 个 skills**；技能市场另有可选模板。自托管时需自备 Composio Key 或使用自己的集成。 |
| **会自己开始的活** | 例程支持一次、固定间隔、工作日三种节奏；Webhook 把外部事件接进来。桌面本地例程依赖本机运行，关机后不会在本地继续；只有可选、独立的 My Cloud 能在电脑离线时接着执行。 |
| **敢放手，也收得回** | 审批档位 `ask` / `edits` / `auto` / `full` / `custom`，可逐项审批、为每个 bot 设置工具白名单，或中途接管。**源码默认档位是 `full`，不是最严档**；按你的任务收紧它。 |

## 模型你选，声音也你选

**模型应该是可替换的零件，不是绑死整套工作流的订阅。**

| 路线 | 怎么用 |
|:--|:--|
| **`mb:` MengBot 聚合** | 通过 MengBot 聚合服务调用模型，少自己配一圈密钥。可用模型、额度与计费以官网和控制台为准。 |
| **`own:` 自带** | 使用自己的账号、密钥或 OpenAI 兼容端点。你可以自己决定用哪个模型、哪份额度，也要自己管理凭证与账单。 |

路由支持 `auto` 与 `fixed`：可以自动选，也可以固定。可接入的实例包括 Claude、Codex、Cursor、Grok、Kimi、Qwen、Gemini、Copilot、OpenCode、Pi、Mistral、DeepSeek 及 OpenAI 兼容端点等。这不是一份「装完即全开」的清单，每一项都取决于安装、登录、Key 与配额。

### 七个槽位，七次独立选择

语音体验最别扭的地方，是把聊天、朗读、听写和通话捆成一个开关。MengBot 把它们拆开，让七类能力各自选择模型：

| 槽位 | 负责什么 |
|:--|:--|
| **Chat · 对话** | 日常对话与任务执行 |
| **Image · 图像** | 图像生成 |
| **Video · 视频** | 视频生成 |
| **TTS · 朗读** | 把文字读出来 |
| **ASR · 语音输入** | 把你的话转成文字 |
| **Realtime · 实时通话** | 实时语音通话 |
| **Judge · 判断** | 给判断类的调用单独选模型 |

写文案的模型，不必同时是朗读它的那个。**TTS、ASR、Realtime 是三个独立配置，不是「语音开 / 关」。** 你也可以为自配模型明确指定类型：聊天归聊天，图像、视频、语音各归其位，不会因为它兼容同一种 API 方言，就被误当成聊天模型。

**先把话说清楚：** 图像、视频、朗读、语音输入和实时通话都需要你配置相应服务，可能使用账号、密钥或额度，并产生费用。它们不是免费无限量；是否即开即用、能否离线，取决于你选择的供应商与适配器，不能一概而论。

> **版本说明：** 七类独立槽位与自配模型显式类型为后续版本能力，当前公开 `v0.1.36-beta.14` 安装包不包含；请以最新 Release 说明与安装后的实际界面为准。

## 一张图，看懂它怎么运转

<p align="center">
  <img src="assets/readme/architecture.png" width="100%" alt="MengBot 架构图：用户或团队进入 MengBot 工作台，经过机器人团队工作区、模型路由层，到模型供应商；右侧标注本地优先数据目录、可选部署与安全边界。" />
</p>

主流程自上而下，只有一条：

- **入口 → 工作台。** 用户或团队从 MengBot 工作台进入。图中列出的接入形态有 Desktop · Electron、Web、Browser · PWA 与自托管。Browser · PWA 指浏览器形态，不等于官方原生手机端；公开可用的形态与附件以 Releases 和官网为准。
- **工作台 → 团队工作区。** 这里有角色与工位、会话与群聊、任务与定时、记忆与工作区文件、技能 / 工具 / MCP、连接器。它们是团队干活的地方，不只是聊天记录。
- **工作区 → 模型路由层。** 请求按能力进入 MengBot 聚合、自配 OpenAI 兼容实例或专用适配器；七个槽位是 Chat、TTS、ASR、Realtime、Image、Video、Judge。
- **路由层 → 模型供应商。** 最终连接到国内外主流模型，或通过 BYOK（自带密钥）使用你的账号与额度。

右侧三张卡片是边界注释，不是新的数据流：**本地优先数据目录**（SQLite、工作区、附件、用量）、**可选部署**（Cloud 或自托管）与**安全边界**（密钥留在服务端；权限与审批决定机器人能做什么）。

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
  <img src="assets/readme/workflow.png" width="100%" alt="MengBot 五步工作流：拆需求、分工、调用工具执行、接力与验收、产出与沉淀。" />
</p>

**拆需求 → 分工 → 调用工具执行 → 接力 / 验收 → 产出与沉淀。** 这是一张协作示意的流程图，不是性能承诺；实际路径随任务变化。可以咨询、可以返工，最终是否通过由你验收。

| 步骤 | 在做什么 | 你保留的决定 |
|:--|:--|:--|
| **拆需求** | 把模糊目标变成可执行的任务与交付标准。 | 目标、约束，以及什么算完成。 |
| **分工** | 机器人通过 `coordinate_bots` 把活派给 1–4 名队友。 | 确认分工是否符合预期，必要时调整工具范围。 |
| **调用工具执行** | 队友在授权范围内读写文件、运行命令、使用浏览器或调用工具。 | 需要审批的动作由你放行或拒绝。 |
| **接力 / 验收** | 交接进度与产出，验收把关；发现问题可以咨询队友或要求返工。 | 看证据，决定通过、退回返工还是接管。 |
| **产出与沉淀** | 交付结果与验收回执，相关记录留在工作区。 | 确认最终结果，把这次的经验留给下一次。 |

> 如果这种「你验收，它交付」的方式正是你想要的，[点个 Star](https://github.com/EternalNight996/mengbot/stargazers)，让更多独自干活的人看见它。

## Quick Start

三条路：**直接下载**最快；**从源码运行**适合开发与改造；**Docker 自托管**适合把服务放到服务器或 NAS。按你的目标选一条。

| 你想做什么 | 选哪条路 | 先确认什么 |
|:--|:--|:--|
| 马上在 Windows 上使用 | **A · 直接下载** | 公开附件目前只有 Windows x64 |
| 读源码、改功能、参与开发 | **B · 从源码运行** | Node.js ≥ 24、pnpm 10.33.0、至少一个已登录的受支持智能体 CLI |
| 部署到自己的服务器或 NAS | **C · Docker 自托管** | 先 `docker build`，再 `docker compose up -d --build` |

### A · 直接下载

到 [GitHub Releases](https://github.com/EternalNight996/mengbot/releases/latest) 获取最新公开版。当前公开的预构建桌面附件是 **Windows x64 安装器与 zip**。

- **只从官方 Release 下载。** 安装包可能未签名，Windows 可能显示「未知发布者」；请先确认来源是 `EternalNight996/mengbot`，再决定是否运行。
- **macOS 与 Linux：** 仓库包含对应 Electron 打包配置，但当前公开 Release 暂无这两个平台的预构建附件。实际可下载内容以 Releases 页为准。

### B · 从源码运行（开发者）

**准备：** Node.js ≥ 24、pnpm 10.33.0（已由 `packageManager` 锁定），以及至少一个已安装并登录的受支持智能体 CLI（如 Claude 或 Codex）。没有可用的智能体 CLI，源码即使能启动，也还不能真正和机器人聊天。

先拉代码，按锁文件安装依赖：

```bash
git clone https://github.com/EternalNight996/mengbot.git
cd mengbot
corepack enable
pnpm install --frozen-lockfile
```

然后打开三个独立终端，都在仓库根目录运行：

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

第一次安装会下载 Electron 等二进制，需要网络与一点耐心。桌面端依赖前两个进程，请不要提前关掉它们。

### C · Docker 自托管

面向想把服务端放在服务器、NAS 或内网机器上的用户。**先构建基础镜像，再用 Compose 启动：**

```bash
docker build -t mengbot:latest .
docker compose up -d --build
```

完成后打开 [http://localhost:8080](http://localhost:8080)。Compose 默认绑定 `127.0.0.1:8080`，只在本机可达，不会自动暴露到公网。

不要跳过 `docker build`。第一次构建需要联网拉取依赖与镜像，并消耗 CPU、内存、磁盘与时间；机器越轻，准备越久。默认配置即可启动，需要改端口、绑定地址或数据卷时再参考 [.env.example](.env.example)。

自托管提供的是运行环境，不附赠模型额度。登录配对、引擎与模型配置、访问控制见[官方文档](https://docs.mengbot.com.cn/docs)。

启动后可以这样查看状态与日志：

```bash
docker compose ps
docker compose logs -f mengbot
```

数据默认保存在 Compose 管理的命名卷里。升级、备份或准备对外开放之前，先读文档里的部署与安全说明。

## 谁在用它，怎么用

不必先重构整家公司的工作方式。挑一件具体的活，交给一个具体的队友。

### 独立创作者：一个人，但不止一个岗位

你要做产品、写更新、回评论，还想按时发下一期内容。让一个 bot 当研究编辑，一个做文案与校对，一个整理发布素材。口味、取舍和最终发布权仍在你手里。

### 开发者：把仓库、测试和发布说明交出去

让工程 bot 在指定工作区里读代码、改实现、跑测试；让另一个队友查文档、比对接口差异，或整理发布说明。先收紧工具权限，再看 diff、测试输出和回执，决定是否接受。

### 运营、客服与研究：让重复的事找上门

用例程安排重复任务，用连接器接上邮件、Issue、Slack、Notion 等外部工作，用 Webhook 响应事件。研究 bot 收集和归纳资料，运营 bot 起草与跟进，客服 bot 整理问题与回复草稿，对外发送前由你确认。

**一张可以直接改写的派活卡（示例）：**

```text
目标：给新功能写一份发布说明。
分工：研究核对相关 Issue 与改动；工程列出用户可见的变化与升级注意事项；运营把它们写成中英双版。
交付：每个角色附上依据与未决问题，最后合并成一份稿子和验收清单。
红线：不要对外发布，不要改版本号；涉及账号、付款或删除的操作先问我。
```

这张卡把三件事写在了前面：

- **目标可验收。** 不是「帮我写点东西」，而是一份能照着检查的发布说明和清单。
- **分工有边界。** 谁核对事实、谁整理变化、谁负责表达，各自交付什么，一清二楚。
- **红线写明白。** 不对外发布、不改版本号、敏感操作先问。能动手不等于没有护栏。

你可以把它压缩成一句话，但别省掉验收标准和禁止项。

## 常见问题与边界

### 我要自备 API Key 吗？

不一定。`mb:` 走 MengBot 聚合，`own:` 自带账号、密钥或端点；聚合的可用模型、额度与计费以官网和控制台为准。语音、图像、视频以及部分连接器需要你先把对应服务和凭证配好；自托管时，第三方服务可能要求自备 Key。

### 本地优先，就是数据不上云吗？

不是。本地优先指配置、会话、附件、记忆（`MEMORY.md`）与 workspace 默认存在你的设备上（`~/.mengbot/`）。调用外部模型、连接器或可选的云服务时，完成该功能所需的数据会发送到相应服务。敏感项目请据此选择模型、工具与审批策略。

### 关掉电脑，例程还会继续跑吗？

桌面端本地例程不会。它依赖你的电脑保持运行，关机后在本地停止。只有可选的独立服务 **My Cloud** 能在电脑离线时继续执行；它不是桌面端自带的免费功能，可用性与价格以官网为准。

### 哪些平台有公开安装包？

Electron 桌面壳可按仓库配置打包到 Windows、macOS 与 Linux；但当前 GitHub 公开最新 Release 实际只提供 **Windows x64 安装器与 zip**。macOS 和 Linux 暂无公开预构建附件；请以 Releases 页的实际资产为准。

### 它免费吗？

主程序开源，采用 Apache-2.0，可按许可证使用、修改和自托管，不付授权费。模型调用、第三方连接器、语音 / 图像 / 视频服务及可选 My Cloud 可能另行收费，价格与套餐以官网为准。赞助完全自愿，不影响任何功能。

### 它和直接用一个聊天助手有什么不同？

聊天助手主要回答你当下的问题；MengBot 把多个有岗位、记忆、工具和工位的 bot 放进同一个工作区，让它们能接活、交接、返工并交付回执。它仍然会聊天，也仍然用模型来思考；区别在于工作有没有被组织起来。不必一次用满所有机器人，可以从一个 bot、一件小任务开始。

### 源码默认 `full`，这意味着什么？

`full` 是源码的默认审批档位，不是最严档。你不能把默认值当作安全边界：处理敏感仓库或账号时，应主动改用 `ask` / `edits` 等更严格档位，为 bot 收紧工具白名单，并在关键动作上审批或接管。工具和档位能帮你画线，但线画在哪里，仍要由你决定。

## 为什么开源

机器人能读写文件、运行命令、接触你的账号和项目。这样的工具不该只靠「相信它」：你应该能看见它怎么路由模型、怎么记录会话、在哪儿等待审批，以及数据默认去了哪里。

主程序采用 Apache-2.0。你可以检查、修改、自托管，也可以只为自己团队的需要补一个适配器。**开源不自动等于安全或好用，但它把改进的权利留在使用者手里。**

如果你认同这个方向，最有用的支持是：拿真实任务试用并反馈，把卡住的地方写成 Issue，把修好的部分提成 PR。Star 则让更多正在独自扛活的人有机会看到它。

## 参与贡献

MengBot 还在快速成形。让它变好的方式很朴素：拿它做真活，把卡住的地方说出来，或者直接改掉。

- **报问题、提场景：** 到 [Issues](https://github.com/EternalNight996/mengbot/issues) 搜索后开新 Issue，写清版本、复现步骤和预期。
- **提代码或文档：** 先读 [CONTRIBUTING.md](CONTRIBUTING.md)；写代码前还要读 [AGENTS.md](AGENTS.md) 的工程约定。文档纠错、使用示例、翻译、测试与适配器改进都欢迎。
- **大型改动先对齐：** 先开 Issue 说清问题和方案，再动手。

```text
Fork → 新建分支 → 小步修改 → pnpm typecheck && pnpm lint && pnpm test → 提交 PR
```

改动涉及语言包时，再跑 `pnpm i18n:check`。UI 改动按贡献指南附前后截图或录屏；PR 里说明改了什么、为什么、如何验证。

常用校验命令：

| 命令 | 检查什么 |
|:--|:--|
| `pnpm typecheck` | 前端与服务端的 TypeScript 类型检查 |
| `pnpm lint` | oxlint 静态检查，警告也按失败处理 |
| `pnpm test` | 单元测试及相关测试套件 |
| `pnpm i18n:check` | 语言包完整性；改动 locales 时运行 |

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

先读你关心的那一层，再顺着调用链向外看。比一次改动全仓库更有效的，是一次把一条真实路径读透。

### Roadmap：方向，不是日期

以下是正在推进的方向，不构成交付承诺，也没有时间表：

- **更统一的模型注册表**：让模型、能力、实例与限制更容易发现、配置和扩展。
- **更细的语音角色兼容**：让 TTS、ASR 与 Realtime 的适配边界更清楚，角色可替换得更细。
- **更好上手的公开示例**：用可复现的任务与文档，降低第一次成功的门槛。

优先级会随真实使用反馈和 Issues 调整。想一起推，欢迎从你关心的方向开 Issue 或 PR。

## 开源，也一起把它做得更好

遇到问题、想讨论工作流、想贡献一个适配器？来 [Issues](https://github.com/EternalNight996/mengbot/issues)。也欢迎通过 [官网](https://www.mengbot.com.cn/) 了解产品与可选服务；交流与赞助方式见 [SPONSOR.md](SPONSOR.md)，赞助完全自愿，不影响任何功能。

**如果 MengBot 正是你在找的那支团队，[点个 Star](https://github.com/EternalNight996/mengbot/stargazers)。** 让更多一个人扛着一整摊活的人，找到一支可以派活的队伍。

### License

- 主程序：[LICENSE](LICENSE)（Apache-2.0）。可商用、自托管与二次开发，需保留适用版权与许可声明。
- 第三方组件、素材、模板与商标：见 [NOTICE](NOTICE)、[LICENSING.md](LICENSING.md)、[TRADEMARKS.md](TRADEMARKS.md)，以及随包分发的 `licenses/`。各部分的归属与使用条件以对应文件为准。

<p align="center"><sub>© 2026 惠州市梦游科技有限公司 · MengBot · <a href="https://www.mengbot.com.cn/">mengbot.com.cn</a></sub></p>
