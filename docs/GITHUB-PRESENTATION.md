# MengBot · GitHub 展示与增长维护清单

> 面向维护者。本文是**执行清单与文案口径**，不是 GitHub 后台设置已完成报告。仓库 About、Topics、Social Preview 的后台设置仍待人工完成；真实 Demo GIF 仍待录制。
>
> 事实基线（日期不改）：**2026-12-20** 核验。公开最新 Release 为 `v0.1.36-beta.14`，GitHub 公开附件实际只有 Windows x64 安装器与 zip。价格、套餐与可选 Cloud 服务以官网为准。竞品对照为同日官方一手资料定性整理，不是独立跑分。

## 本轮已落盘 / 尚待完成

| 项目 | 位置 | 状态与口径 |
|:--|:--|:--|
| 中文主 README | [README.md](../README.md) | 已按 v2 大改；480 行，实机截图前置、短钩子、竞品同台表、三态功能进度、未来方向 |
| 英文 README | [README.en.md](../README.en.md) | 已同步重写；364 行，native 表达，较中文紧凑，含 gallery、简化对照表、三态进度与未来项 |
| 原创品牌视觉 | [hero-zh.png](../assets/readme/hero-zh.png) · [hero-en.png](../assets/readme/hero-en.png) · [social-preview.png](../assets/readme/social-preview.png) | 已产出；品牌图 / 分享封面，**不是产品截图，不含业务指标** |
| 实机截图 · 团队界面 | [team-chat.png](../assets/readme/screenshots/team-chat.png) · [team-room-advanced.png](../assets/readme/screenshots/team-room-advanced.png) | **已产出并接入 README**；当前工作区开发构建的真实 dist 前端 + 真实 dist-server（真实构建产物）在隔离演示工作区的 UI 渲染截图 + 脚本注入的演示工作区种子对白；只展示已提交基线团队界面视图，不证明真实多 Agent 接活 / 工具执行 / 模型回报 |
| 实机截图 · 下版本能力 | [model-routing.png](../assets/readme/screenshots/model-routing.png) · [self-models.png](../assets/readme/screenshots/self-models.png) · [voice-settings.png](../assets/readme/screenshots/voice-settings.png) · [voice-pricing.png](../assets/readme/screenshots/voice-pricing.png) | **已产出并接入 README**；同一当前工作区开发构建的真实构建产物，展示下个版本已开发能力，公开 `v0.1.36-beta.14` 不包含；模型目录、价格、就绪状态等均为本地 stub 演示数据；重生成后的六张新图底部均有「演示工作区 · 演示数据」标识；该标签是截图后在空白处合成的外部说明标注，不是产品 UI / 按钮 |
| 架构图 / 五步工作流 | [architecture.png](../assets/readme/architecture.png) · [workflow.png](../assets/readme/workflow.png) | 已产出；原创结构 / 流程示意，**不是实机、不是性能证明** |
| Social Preview 上传 | 本仓库 Settings | 源图已产出；**尚未上传 GitHub** |
| GitHub About / Topics | 本仓库设置页 | **尚未由本轮设置**；使用 A、F |
| 真实 Demo GIF | 尚无 | **仍待真实连续录屏与制作**；静态实机截图不等于 Demo GIF，不能用截图轮播或合成动画冒充 |
| 公开基线专项补拍 | 可选 | S07 审批 / 白名单 / 接管、S08 例程 / 连接器 / 技能及真实工具执行证据仍可另拍；见 D |

本轮只改文档，不改源码、`package.json`、git 历史或远程设置，也不部署。**六张截图全部来自当前工作区开发构建的真实 dist 前端 + 真实 dist-server（真实构建产物），在隔离演示工作区采集，不是对公开 `v0.1.36-beta.14` 安装包的实测。** 前两张只展示真实 UI 渲染的已提交基线团队界面 + 脚本注入的演示工作区种子对白，角色与对话是演示数据，不证明真实多 Agent 接活 / 工具执行 / 模型回报，也不是真实模型输出；后四张展示下个版本开发能力，模型目录、价格、就绪状态等为本地 stub 演示数据，不是实际模型生成或计费，未调用真实付费模型。**六张已重生成：前两张不再展示测试通过数、百分比或样本量等虚构指标；六张底部均带「演示工作区 · 演示数据」外部说明标签（截图后合成在空白处，不是产品 UI / 不是按钮）；旧 model-routing.png 的占位符瑕疵已随重拍消失。**不要把演示数据写成真实测试结果、增长数据、用户证言、供应商报价或实际扣费，也不要把这些图当作性能或协作效果证明。截图中的品牌/架构/流程 PNG 旁有 SVG 源文件；实机截图按原 PNG 使用。

## A. GitHub About：一次设置，长期一致

### A1. Description：推荐与备选

**推荐（英文，144 字符）：**

```text
Your AI team, not another chat box. Open-source, local-first AI agent workforce with roles, memory and tools. Chinese-first, built for everyone.
```

- 第一句就是英文主标，先给态度；第二句给品类、开源与本地优先；第三句说清「中文优先、面向所有人」。
- 不写 Star 数、用户数、性能倍数或排名。推荐语里没有需要靠未来版本才能兑现的承诺。

**备选 1 · 英文搜索导向（153 字符）：**

```text
Open-source, local-first multi-agent workspace: role-based bots with memory, tools and workstations delegate, act and report back. Bring your own models.
```

适合希望 About 更偏关键词与机制说明时使用；比推荐语多了 multi-agent、workstation、BYO 的语义，少了一点品牌态度。

**备选 2 · 中文（56 字符）：**

```text
一个人干不完的活，交给一支机器人团队。开源、中文优先、本地优先的 AI 多机器人工作台：有岗位、有记忆、能动手。
```

适合以中文用户为主的阶段。若采用中文 About，英文首屏仍通过 [README.en.md](../README.en.md) 承接全球访问者。

### A2. Homepage、Docs 与 Releases

| 入口 | 固定值 | 放在哪里 |
|:--|:--|:--|
| 官网 Homepage | `https://www.mengbot.com.cn/` | GitHub About 的 Website 字段；README 顶部导航 |
| 文档 Docs | `https://docs.mengbot.com.cn/docs` | README 顶部 Docs 徽章与导航；GitHub About 只有一个 Website，不要用它替换官网 |
| 下载 Releases | `https://github.com/EternalNight996/mengbot/releases/latest` | README 下载徽章、首屏 CTA、Quick Start；始终指向动态 latest |
| 问题反馈 | `https://github.com/EternalNight996/mengbot/issues` | README 贡献与结尾 CTA |

若组织主页支持自定义链接，可把 Docs 与官网并列；仓库内至少保证 README 顶部可见，英文版同样可点。

### A3. Topics：20 个，一字不差

```text
ai-agents
multi-agent
ai-team
agent-orchestration
ai-assistant
ai-workspace
desktop-app
electron
local-first
self-hosted
open-source
mcp
llm
tts
text-to-speech
speech-to-text
realtime-voice
text-to-image
text-to-video
productivity
```

分组：前 6 个是团队与代理品类；`desktop-app`、`electron`、`local-first`、`self-hosted` 是形态与部署取向；`open-source`、`mcp`、`llm` 是生态与协议；后 6 个是语音 / 图像 / 视频能力；`productivity` 是使用动机。Topics 只是发现标签，不是「全部离线可用 / 全部免费」的承诺，具体边界以 README 与版本为准。

### A4. Social Preview：上传源图

1. 打开仓库 **Settings → General → Social preview → Edit → Upload an image**。
2. 上传 [social-preview.png](../assets/readme/social-preview.png)，尺寸 **1280×640**，PNG 小于 1 MB。不要上传 1600×560 的 hero，也不要用实机截图代替封面。
3. 源图内容：英文主标 `Your AI team. / Not another / chat box.`，中英双语副标，紫底白鹿主体与五个彩色角色图标。原创品牌图，不是产品截图，无虚构数据或二维码。
4. 上传后先在设置页确认预览，再把仓库链接粘贴到会生成预览卡的聊天工具检查实际裁切；若平台仍显示旧图，等待缓存刷新。Social Preview 没有稳定的官方 `gh repo edit` 参数，按后台手动上传。

## B. 首屏转化逻辑 v2：先让产品自己说话

### B1. 首屏要回答的四个问题

上一版的问题是「先讲太多、看到真东西太晚」。v2 的顺序是：**品牌钩子 → 立即看实机 → 再读短理由 → 用对比与进度证明诚实。**

| 用户心里的问题 | 首屏由什么回答 | 设计意图 |
|:--|:--|:--|
| **这是什么？** | 小鹿图标 + H1「MengBot · 你的开源 AI 机器人团队」+ 副标「有岗位、有记忆、会动手的开源 AI 团队工作台」 | 一句话给品类与所有权：开源、AI、机器人团队、工作台。比旧 H1 更直接、更有「这是我的团队」感。 |
| **凭什么和聊天框不同？** | 中文主标「一个人干不完的活，交给一支机器人团队。」+ hero 五角色轨道；紧接着 `实机截图 · See it running` | hero 负责记忆点；紧接着用真实「新品发布作战室」界面把「多岗位团队」从概念变成眼见为实。 |
| **这是真的产品，还是 PPT？** | Stars、Release、Apache-2.0、官网、Docs 徽章 + 六张可点开原图的真实构建界面截图 + 小字口径 | 动态徽章给活跃度与信任；真实 UI 渲染展示可验证的界面视图；小字口径主动说明真实构建产物、演示种子数据、开发构建边界，不把界面展示当真实模型执行或公开包实测。 |
| **我现在能做什么？** | 首屏加粗 CTA：下载最新版（当前公开 Windows x64）· 阅读文档 · 官网 · 源码 / Docker · English | 想用的人直接下载，想评估的人读文档或源码，全球用户一眼看到 English；不隐瞒当前公开平台。 |

### B2. v2 阅读顺序：十步把好奇变成行动

1. **品牌承诺压缩在第一屏。** 图标、H1、中文钩子、五枚徽章、hero-zh、CTA 都在最上方；hero 明确标注原创品牌视觉，不是产品截图。
2. **第一屏后立刻上界面实机。** `实机截图 · See it running` 先放 `team-chat.png` 全宽：简洁模式展示五个角色与种子对白布局；再放 `team-room-advanced.png` 全宽：高级模式侧栏角色 / 工具与顶部本周目标。图注写明「实机界面 · 演示对话（演示工作区种子对白，非真实模型输出）」。**先看见真实界面，再解释。**
3. **两列 grid 展示硬差异。** 模型路由 × 自配注册表并排；声音路由 × TTS 多模型并排。四张标「🧪 开发构建 · 下个版本能力」，让读者知道这是已开发待发布，不是公开包已有。
4. **小字口径建立可信度。** gallery 末尾说明六张全部来自当前工作区开发构建的真实 dist 前端 + 真实 dist-server，在隔离演示工作区由无头浏览器点击采集，不是公开 beta.14 安装包实测；前两张是已提交基线团队 UI + 脚本注入种子对白，只证明真实界面能呈现这些视图，不证明真实多 Agent 接活 / 工具执行 / 模型回报；后四张是下个版本开发能力，目录 / 价格 / 就绪等为本地 stub 演示，不是实际生成 / 计费。再用「哪张是实机，哪张是示意」表和一句话总结：实机图只证明界面能呈现视图，对话与工具效果需真实录屏，不构成性能或协作效果证明。
5. **开场只留短钩子。** 实机之后才写「不是另一个聊天框。是能接活的团队。」：一句痛点、三条 bullet、一个团队答案。删除上一版大段「为什么是现在」散文。
6. **收益表快速对号入座。** 七行「你真正想要的 × MengBot 的答案」先讲团队、动手、模型自由、记忆、工具箱、例程、审批，紧凑一句边界。
7. **同台对比不吹成碾压。** 先如实写 OpenClaw / Cowork / Manus / CrewAI 各自强项，再给 6 列 8 维主表；✅ / ◐ / 未查证三档，未查证不写不支持；Dify 仅作相邻品类小注；表下折叠官方来源。用「一眼选型」和「什么时候别选 MengBot」主动劝退不匹配用户，反而提高信任。
8. **把底牌翻出来。** 三态进度：✅ 15 项已发布可用（公开 beta.14 / 已提交基线）、🧪 6 项已开发完成待随下一版本发布（明确不在公开包）、🗓 7 行：**2 项 Direction（owner 已批准设计方向，未进入版本排期）+ 4 项 Exploring + 1 项 Ongoing**（无日期、可能调整）。两项 Direction 来自 owner 在对话中明确同意的设计方向，不是 repo backlog 已排期项。这是 v2 的信任核心，也是与常见「Roadmap 画饼」的差异。
9. **模型声音亮点与架构放后面。** 七槽表简短，并明示是 🧪 后续版本；架构图、五步工作流明确是示意，不是实机或性能承诺。Quick Start / 场景 / FAQ / 贡献 / 许可保留并校正。
10. **两处 Star 邀请 + 实用收尾。** 工作流之后一处、结尾一处；场景给出三张可抄的派活卡（发布说明、修 bug 补测试、客服反馈归纳）与四步上手建议；FAQ 继续把 Key、上云、关机、平台、费用、自动互审传言说清。

### B3. 不要重新加回的东西

- 旧版号 `v0.1.140`、旧三平台安装包表、`assets/screenshots/home.png` 占位、「待补」截图框、首屏二维码大图。
- `hero-console-v2` 等带虚构指标的假控制台、假用户评价、假 Star 曲线、自制性能排名、假真实账户 / 真实扣费 / 真实模型输出。
- 把 hero、architecture、workflow 或开发构建截图说成公开 `beta.14` 已发布能力；把当前工作区开发构建说成公开包实测；把前两张的种子对白剪成真实模型输出或真实协作效果证明；把演示目录中的价格、模型数量或就绪状态当真实指标或真实执行证明。
- 把 🧪 写成已发布；把「派活 / 接力 / 返工 / 验收回执」写成自动互审或自动放行；把「未查证」写成竞品不支持或 ❌。
- emoji 堆砌；只保留统一的章节图标与 🧪 等状态标记，让版式服务扫读。

### B4. 真实 Demo GIF 到位后放哪里

当前只有静态实机截图，没有真实 Demo GIF。等 C 的真实连续录屏、脱敏与压缩完成，把 GIF 放在 `实机截图 · See it running` 区域开头、`team-chat.png` 之前，并在下方补一句「真实产品录屏 · 部分等待已剪」。静态截图继续保留；不要把截图轮播、自动平移缩放或合成输出称为真实 Demo GIF。

### B5. 竞品对照维护规则与来源

- **性质：** README 主对比表是截至 **2026-12-20** 的官方一手资料定性整理，不是独立实测、benchmark、评分或排名；表中必须继续如实写竞品优势。
- **符号：** ✅ = 官方文档明确的原生 / 一等能力；◐ = 部分支持 / 需配置 / 插件 / 特定套餐；**未查证 = 本次调研未从官方文档确认，不等于不支持**，不要改成 ❌。「未查证为正式产物 / 流程」同样不是断言不存在。
- **自家状态：** MengBot 语音一格同时写公开基线 ✅ 与下一版本 🧪；不要把独立 TTS / ASR 槽、七类统一注册表等写进公开 beta.14 或竞品对比的已发布一栏。
- **更新：** 发版前或至少每季度复核官方文档；能力 / 套餐可能变化，无法确认就保留「未查证」并更新调研日期，不靠猜。
- **Dify：** 仅作相邻品类小注；它是工作流型 Agent 平台，不是同一形态的成品桌面团队。源码公开但为附加多租户 / LOGO 条件的修改版 Apache 2.0，非纯 OSI 许可；实时双向语音未查证。

README 对比表下方已有可折叠官方来源；维护时同步核对：

- **OpenClaw：** [Multi-agent](https://docs.openclaw.ai/concepts/multi-agent.md) · [TTS](https://docs.openclaw.ai/tools/tts.md) · [Voice Call](https://docs.openclaw.ai/plugins/voice-call.md) · [Features](https://docs.openclaw.ai/concepts/features.md)
- **Claude Cowork：** [Product](https://claude.com/product/cowork) · [Get started](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork) · [Unified experience](https://claude.com/docs/cowork/overview) · [Surfaces & requirements](https://claude.com/docs/cowork/surfaces.md) · [Team & Enterprise Legacy](https://claude.com/docs/cowork/team-enterprise-legacy.md) · [HIPAA setup](https://claude.com/docs/cowork/hipaa-setup.md) · [Default model for your org](https://support.claude.com/en/articles/15330088) · [Voice mode](https://support.claude.com/en/articles/11101966-using-voice-mode)
- **Manus：** [Desktop](https://manus.im/docs/features/desktop.md) · [Manus Flex](https://manus.im/docs/models/manus-flex.md) · [Parallel Tasks](https://manus.im/docs/features/parallel-tasks.md) · [Multi-modal](https://manus.im/docs/features/multi-modal.md)
- **CrewAI：** [Repository](https://github.com/crewAIInc/crewAI) · [Processes](https://docs.crewai.com/edge/en/concepts/processes.md) · [LLMs](https://docs.crewai.com/edge/en/concepts/llms.md) · [Memory](https://docs.crewai.com/en/concepts/memory.md) · [E2B sandbox tools](https://docs.crewai.com/edge/en/tools/ai-ml/e2bsandboxtools.md) · [Daytona sandbox tools](https://docs.crewai.com/edge/en/tools/ai-ml/daytona.md) · [Stagehand tool](https://docs.crewai.com/edge/en/tools/web-scraping/stagehandtool.md)
- **Dify：** [New Agent overview](https://docs.dify.ai/en/cloud/use-dify/build/new-agent/overview.md) · [Additional features](https://docs.dify.ai/en/cloud/use-dify/build/additional-features.md) · [LICENSE](https://github.com/langgenius/dify/blob/main/LICENSE)

## C. 8–15 秒 Demo GIF：分镜规划（真实录屏仍待补）

> **状态更新：** 六张实机截图已产出并进入 README；**真实 Demo GIF 仍未录制、未产出**。静态截图可作分镜参考，但不是 GIF 帧，更不是连续录屏。不得用截图轮播 / Ken Burns / 合成界面冒充真实操作。

### C1. 主分镜：14 秒，一次派活到验收闭环

只讲一个具体、低风险、可在演示环境真实完成的小任务。正式录制选能在 14 秒剪辑内展示清楚的最小真实任务；若界面中的历史对话使用本地 stub，需在片尾或文案注明，不能把预置对白剪成真实模型输出。

| 时间 | 节拍 | 画面必须真实出现什么 | 屏幕字幕（中文版示意） |
|:--|:--|:--|:--|
| 0.0–1.8s | **派活** | 真实团队工作区。用户输入一个具体目标与验收标准并发出；若当前界面有委派卡，让 `coordinate_bots` 把活派给 1–4 名队友的动作清楚可见。不要用旁白代替真实操作。 | 「给目标，也给验收标准。」 |
| 1.8–4.2s | **队友执行** | 被委派的队友开始工作。切到真实工具现场：终端跑测试、编辑器出现真实改动、浏览器执行操作，至少两种画面，让「会动手」可见。若实际耗时更长，剪掉等待或加速并在角落标注。 | 「队友各自动手，不是只会给建议。」 |
| 4.2–6.2s | **结果回执** | 结果回到工作区：真实交付摘要、改动文件或测试输出，以及**验收回执**。镜头推近最关键的 1–2 行证据，让观众看清不是一句「已完成」。 | 「交付，带验收回执。」 |
| 6.2–8.0s | **用户验收：退回返工** | 用户查看证据，指出一个具体不足或追加要求，例如「失败分支没覆盖，补一条边界测试后再交」，并真实发送。必须由真实缺口或真实追加要求触发；若首轮已无懈可击，不要伪造 bug，换一条真实录屏或如实称为「追加验收要求」。 | 「验收不过？退回返工。」 |
| 8.0–10.8s | **返工与再次交付** | 加速或跳剪真实返工过程：队友修改、重跑验证，并交出更新后的回执。不能把之前的输出贴上来冒充新结果；画面应能看出新的差异或测试证据。 | 「改到过线，再交一次。」 |
| 10.8–14.0s | **用户验收通过** | 用户检查修正后的证据，明确验收通过：若当前版本有真实控件就拍控件；没有就用真实消息里用户回复「验收通过」或等价确认。最后 0.4–0.6 秒可停在真实完成态或克制的品牌角标，不堆口号。 | 「你验收，才算交付。」 |

总时长 **14.0 秒**，落在 8–15 秒区间。若只剪「一次通过」快路径，可压到 10–12 秒：派活 → 执行 → 回执 → 验收通过；主版本优先保留一次真实返工，因为派活 / 接力 / 返工 / 验收回执正是产品差异点。

### C2. 剪辑与发布规格

- **真实性红线：** 全程真实 MengBot 界面与真实运行结果；允许裁切、跳剪、加速等待、放大证据与加字幕，不允许合成回复、替换测试输出、伪造按钮或验收印章。加速处用小字标注「部分等待已剪 / 加速」。若使用演示数据或本地 stub，必须在片尾或说明中写明。
- **语言版本：** 中文主 GIF 用简短中文字幕；英文版用英文烧录字幕或重录英文界面。hero 的中英文是两套，GIF 也分开产出。
- **规格参考：** 宽度 960–1200px（README 可 `width="100%"`），12–15 fps，减少抖动与鼠标涂抹，按调色板优化；以 GitHub 实际渲染流畅且尽量控制在约 10 MB 内为目标，若超出优先删减停顿帧而不是删掉验收 / 返工节拍。
- **首尾帧：** 第一帧就看出真实的团队工作界面与派活动作；最后一帧停在真实结果或克制的品牌落款，不出现虚构提速倍数、Star 数或用户评价。
- **无障碍与说明：** 上线时写准确 alt，例如「真实产品演示：用户派活，队友调用工具执行并交付验收回执，用户退回返工后验收通过」。GIF 旁标注真实产品版本与「部分等待已剪辑」。
- **落盘约定：** 将来真实产物放 `assets/readme/demo-zh.gif`、`assets/readme/demo-en.gif`（当前均不存在）；原始录制放仓库外私有位置，不提交未脱敏原片。

## D. 实机截图：已有资产、口径与覆盖清单

六张 **1600×900** 截图已在 `assets/readme/screenshots/` 并接入中英文 README。**采集口径：六张全部由当前工作区开发构建的真实 dist 前端 + 真实 dist-server（真实构建产物），在隔离演示工作区经无头浏览器实际点击采集；不是对公开 `v0.1.36-beta.14` 安装包的实测。**

- **前两张（团队界面）**：只展示真实 UI 渲染的**已提交基线**团队界面简洁 / 高级模式 + **脚本注入的演示工作区种子对白**。角色与对话是演示数据，不是真实模型输出或真实用户；**只证明真实界面能呈现这些视图，不证明真实多 Agent 接活、工具执行或模型回报，也不构成性能或协作效果证明**。对话 / 工具效果需要真实录屏。
- **后四张（下版本能力）**：同一当前工作区开发构建，展示下个版本已开发能力。模型目录、价格 / 就绪状态等为本地 stub 演示数据，不是实际模型生成或计费，未调用真实付费模型；型号 / 价格不是供应商报价或可用性承诺。**公开 `v0.1.36-beta.14` 不包含这些能力**，开发构建细节以正式发布为准。

| 文件 | README 位置 | 画面真实内容 | 证据边界 |
|:--|:--|:--|:--|
| `team-chat.png` | gallery 首张，全宽 | 已提交基线团队界面「新品发布作战室」简洁模式：左侧五个演示角色标识，右侧围绕一条发布任务的回复布局。 | 真实 UI 渲染 + 脚本注入的演示工作区种子对白；非真实模型输出，不证明真实协作效果。 |
| `team-room-advanced.png` | gallery 第二张，全宽 | 同一群聊高级模式：侧栏小梦指挥官、阿码工程师、小满运营、知夏客服、明理研究员与工具区，顶部本周目标条。 | 真实 UI 渲染 + 演示工作区种子对白；不是真实员工、真实客户群或真实模型生成。 |
| `model-routing.png` | 两列 grid 第一行左 | 设置 → AI（向下滚动构图）：完整自配模型入口 + 七类「固定一个模型」能力卡；对话 / 图片 / 视频 / 通话 / 判断展示 MengBot 聚合来源，朗读 ElevenLabs、语音输入 OpenAI 兼容展示自配来源；底部另有外部说明标签。 | **开发构建，下个版本能力，不在 beta.14。** 型号与配置为演示数据，不代表真实报价、可用性或计费；旧「已获取模型数」占位行已消失。**新图仍可见「API 厂商已配置」计数副标题，是演示自定义实例 ID 导致的界面显示，不是真实统计；图注只讲演示数据，不引用该计数。** 不把演示模型名写成真实接入证明。 |
| `self-models.png` | grid 第一行右 | 自配模型 · 统一注册表只读总览：七类计数、模型来源 / 适配器类型 / 就绪标识。 | **开发构建，下个版本能力。** 演示模型目录、型号、数量与就绪状态不是真实接入证明或可用性清单。 |
| `voice-settings.png` | grid 第二行左 | AI 声音详情下半屏「当前生效」：TTS ElevenLabs、ASR OpenAI 兼容、Realtime MengBot 聚合三行独立展示。 | **开发构建，下个版本能力。** 供应商、型号、就绪状态、资费均为演示数据，不代表真实可用或免费 / 付费结论。 |
| `voice-pricing.png` | grid 第二行右 | 朗读 / 语音合成详情上半屏：自动适配 / 固定模型、多个演示语音模型与按量计费展示。 | **开发构建，下个版本能力。** 价格、模型列表与计费方式均为演示数据，不是真实供应商报价或产品计费承诺。 |

**已修复记录：** 旧 `model-routing.png` 的「已获取模型数」花括号占位未插值问题，已随 2026-12-20 重拍解决：产品源码未改；新图取真实设置面板向下滚动后的构图，旧占位行已隐藏，改为完整「自配模型入口 + 七类固定模型卡」，不再显示旧占位数值或聚合余额 / 单价条。**新图仍有「API 厂商已配置」计数副标题，其显示值是演示自定义实例 ID 所致，不是真实统计；assets/readme/README.md 已登记该边界，README 与维护文案不引用该计数。** 六张新图底部都有「演示工作区 · 演示数据」标识，它是截图后在空白处合成的外部说明标签，不是产品 UI / 按钮，也未遮挡团队名、对白或设置卡。前两张团队截图的种子对白已去掉一切虚构测试指标 / 百分比 / 样本量，仅剩原生 UI 数字（时间、默认时长、计数等）。

### D1. 既有 S01–S08 清单的覆盖状态

| 编号 | 建议画面 | 当前状态 |
|:--|:--|:--|
| S01 | 团队工作台全景 | **已有界面素材：** `team-chat.png`、`team-room-advanced.png` 展示已提交基线团队 UI 的简洁 / 高级模式渲染；对白为脚本注入种子数据，不是真实模型输出。 |
| S02 | 派活与协作现场 | **已有界面展示，真实协作证据另计：** 种子对白只展示多岗位回复布局，不是真实模型协作日志，不证明真实接活、工具执行或效果，也不能当作自动互审证据。真实任务录屏可另补。 |
| S03 | 工具执行证据 | **仍待补：** 需真实终端测试、diff 或浏览器操作现场；现有团队图的种子对白不可冒充真实工具执行输出。 |
| S04 | 验收回执与返工闭环 | **真实闭环仍待补：** 现有种子对白不是真实验收控件、真实返工或真实模型回执；可结合未来 Demo GIF 录制。 |
| S05 | 七槽模型路由设置 | **已有开发构建界面：** `model-routing.png`、`self-models.png`。属下一版本能力、演示数据；公开 beta.14 不包含；不是公开包实测。 |
| S06 | 自配模型类型与 TTS / ASR / Realtime 独立配置 | **已有开发构建界面：** `self-models.png`、`voice-settings.png`、`voice-pricing.png`。展示统一注册表、显式类型与三路独立就绪；均演示数据、下个版本能力。 |
| S07 | 审批档位、白名单与接管入口 | **仍待补：** 真实审批提示 / 档位选择 / 每 bot 白名单；不能用文案或演示对白替代截图。 |
| S08 | 例程 / Webhook 或连接器与技能 | **仍待补：** 真实已配置的例程、连接器授权或技能市场界面；只展示真实已连上的服务。 |

**公开发布版 / 真实执行素材仍可另拍：** 六张现有截图均来自当前工作区开发构建采集，不是公开 beta.14 实测；两张展示基线团队 UI 的演示对白，四张展示下版本开发能力。若要做「公开 beta.14 实测」广告素材或证明真实模型接活、工具执行、验收回环，应使用对应真实环境另录 / 另拍，并写清版本与数据来源。

### D2. 后续补拍与脱敏规则

**拍摄前：用专门的演示环境。**

- 建专用演示系统账户（如 `demo`）与独立演示工作区，只放合成仓库、示例文档、虚构客户名与可公开配置；不要在真实客户群或私人项目上补拍后重手打码。
- 给机器人准备可公开的演示 `MEMORY.md` 与 workspace；不要把真实记忆、偏好、私有笔记带进画面。
- 浏览器用干净演示 profile：关闭通知、隐藏书签栏与扩展、关掉无关标签；连接器只用自有或明确授权测试的账号。

**画面中：逐项检查泄露面。**

| 类别 | 要遮 / 要换的内容 |
|:--|:--|
| 凭证 | API Key、OAuth token、Cookie、密码框、`.env`、Authorization 头、SSH 私钥或指纹、二维码登录页、密钥名称。不要只缩小字号，直接遮或避免入镜。 |
| 个人与客户信息 | 真名、邮箱、手机号、微信号 / QQ、真人头像、会议链接、客户工单、私信、CRM 记录。演示数据虚构或明确授权。 |
| 路径与网络 | `C:\Users\<真名>`、macOS 主目录真名、主机名、内网 / 公网 IP、VPS 实例 ID、Tailscale / 远程桌面地址、代理地址、终端历史。 |
| 账号与商业数据 | 控制台账号 ID、余额、账单、发票、聚合额度、内部后台域名、未发布版本号或未公开路线图。 |
| 第三方内容 | 私有仓库名、git remote 中可能含 token 的 URL、其他用户 Issue 隐私、未授权版权素材。 |
| 系统层 | 通知横幅、任务栏窗口标题、剪贴板预览、录屏工具水印里的真名、同步盘路径。 |

**发布前：脱敏与真实性双签。**

- 原始录屏 / 原图留在仓库外私有位置；入库的只是派生产物，派生文件不得携带可恢复原件。
- 导出后用实色块或裁剪做不可逆遮盖，不用可调模糊；GIF / 视频逐帧或抽帧成联系表复查，避免脱敏只在第一帧生效。
- 用 OCR 或人工放大扫描文本区域，重点查标题栏、终端路径、通知、侧栏账号等字幕外遗漏。
- 第二个人复核：既查隐私，也查真实性——界面、版本、对白来源与操作是否真实；禁止后期合成输出、添加假指标、伪造验收控件。真实界面渲染、种子对白、开发构建能力、公开包实测必须严格区分，图注与正文口径一致。
- 导出图片清理 EXIF / 作者元数据；新增素材后在 README 实际试渲染，确认不影响首屏速度或撑破表格。

## E. 发布前检查清单

### E1. 事实与版本口径

- [ ] 复查 GitHub latest：版本号、公开附件是否仍只有 Windows x64 安装器与 zip；若新增 macOS / Linux 附件再改平台表述，绝不预先写「三平台已发布」。
- [ ] 六张截图口径正确：全部来自**当前工作区开发构建的真实 dist 前端 + 真实 dist-server**、隔离演示工作区、无头浏览器采集，**不是公开 beta.14 安装包实测**。前两张 `team-chat.png`、`team-room-advanced.png` 图注必须写「实机界面 · 演示对话（演示工作区种子对白，非真实模型输出）」，只展示已提交基线团队 UI 渲染，不证明真实多 Agent 接活 / 工具执行 / 模型回报；后四张明确标「🧪 开发构建 · 下个版本能力」，公开 `v0.1.36-beta.14` 不包含。
- [ ] 七个独立能力槽、统一自配注册表、显式类型防误判等 🧪 项只写「已开发完成，待随下一版本发布；已验证于当前开发构建」；不写成公开 beta.14 已上线，也不写「当前工作区源码已具备」式内部口径。
- [ ] 多机器人协作只写派活、咨询、接力、返工、验收回执；不写自动互审、自动交叉审核或自动放行。工作流第 04 步仍是「接力 / 验收 / RELAY & ACCEPT」。
- [ ] 语音写清：公开基线有多引擎朗读 / 语音消息 / 实时通话基础（部分需配置，豆包未接）；独立 TTS / ASR 槽与统一路由是 🧪 下一版本。费用、额度、离线与即插即用边界保留。图像 / 视频需配置，非免费无限。
- [ ] 连接器口径正确：Gmail / GitHub / Slack / Notion 等经 Composio 授权；自托管自备 Key 或自有集成；内置 skills 是 4 个，市场是可选模板。
- [ ] 例程只写一次 / 间隔 / 工作日 + 启动补跑；Webhook；桌面本地例程关机停止，仅可选独立 My Cloud 能在电脑离线时继续，且不是桌面自带免费功能。
- [ ] 审批档位列全 `ask` / `edits` / `auto` / `full` / `custom`，保留「源码默认 `full` 不是最严档」、逐项审批 / 白名单 / 接管；不写万无一失。
- [ ] 本地优先写清默认 `~/.mengbot/` 的数据、加密导出备份与外部调用出机边界；不写绝不上云或 100% 隐私。
- [ ] PWA 只写 `Browser · PWA`，不写官方原生手机端 / 移动 App 已上线。
- [ ] 未来项按 Direction / Exploring / Ongoing 呈现：两项 Direction（通用自配端点协议扩展、角色音色元数据升级）来自 owner 已批准的设计方向，不是 repo backlog 已排期项；标注「方向非承诺、无时间表、可能调整」，不写确定日期。第一项边界写「当前开发构建仅 `chat` / `realtime` 可执行；公开 beta.14 尚无此显式类型」。价格 / 套餐 / Cloud 以官网为准，不硬编码金额或永久免费。

### E2. 文案与信任红线

- [ ] 搜索并人工复核绝对化与虚假承诺：第一、最强、唯一、碾压、效率提升 N 倍、替代 N 员工、100% 隐私、永久免费、零配置、关机也在上班、五端同步已上线、替代所有员工、全面碾压竞品等。
- [ ] 不虚构用户、Star、好评、Logo 墙、性能数字、自制 benchmark 排名或「已审计 25+ 厂商」扩写。徽章来自真实 GitHub / shields 动态或静态许可证事实。
- [ ] **界面展示不写成真实执行证明：** 前两张是已提交基线团队 UI 的真实渲染 + 脚本注入种子对白，只能说明界面能呈现这些视图；不证明真实多 Agent 接活、工具执行、模型回报或协作效果，不构成性能证明。后四张的模型目录、价格、模型数量、就绪状态是本地 stub 演示数据，不引用为真实报价、扣费、模型输出或可用性。
- [ ] **真实构建产物 ≠ 公开包实测：** 可写当前工作区开发构建的真实 dist 前端 + 真实 dist-server 在隔离演示工作区由无头浏览器实际点击采集；不要写「真实打包后端」以免被理解为发布包。必须同时写前两张种子对白 / 非真实模型输出、后四张为下版本开发能力且目录 / 价格 / 就绪等为本地 stub，不是实际生成或计费，未调用真实付费模型；不是公开 beta.14 实测。
- [ ] **品牌图 / 示意图 / 界面截图不混用：** hero、social 是原创品牌视觉；architecture、workflow 是结构与流程示意；前两张是基线团队 UI 演示对话；后四张是下个版本开发能力，不是公开包现状。对话与工具效果需真实录屏，不用这些静图替代真实执行证据。
- [ ] **竞品表不变味：** 截至 2026-12-20 官方一手资料，仅定性、非跑分、非排名；✅ / ◐ / 未查证口径不歪曲，未查证不写成不支持，不删掉竞品优势；Dify 仅相邻品类注。保留已复核细节：Cowork 统一体验的套餐 / 管理员开关与运行位置差异；Manus Flex 仅替换主推理模型、仍需账号 credits；CrewAI 的 Memory 需显式启用 / embedder，AMP 是否提供工位与回执未查证；OpenClaw 子代理结果回传请求者审阅，Voice Call 需第三方语音账号 / webhook，不写「生态成熟」。
- [ ] 不踩踏竞品；赞助与社群只放文字链接，不放首屏二维码大图；emoji 标题克制统一。
- [ ] 英文 native：H1 与 hero-en 一致，`Chinese-first` 不写成 Chinese-only；16 种界面语言事实正确；对照表与状态口径和中文一致，无夸大翻译。

### E3. 素材、链接与渲染

- [ ] README 相对链接逐个存在且大小写正确：`public/app-icon-512.png`、`assets/readme/hero-zh.png` / `hero-en.png` / `architecture.png` / `workflow.png`、六张 `assets/readme/screenshots/*.png`、`README.en.md` / `README.md`、`.env.example`、`CONTRIBUTING.md`、`AGENTS.md`、`SPONSOR.md`、`LICENSE`、`NOTICE`、`LICENSING.md`、`TRADEMARKS.md`。
- [ ] 六张图文件名精确：`team-chat.png`、`team-room-advanced.png`、`model-routing.png`、`self-models.png`、`voice-settings.png`、`voice-pricing.png`；全部 1600×900，README 中可点击原图。
- [ ] 外部固定链接：官网 `https://www.mengbot.com.cn/`、文档 `https://docs.mengbot.com.cn/docs`、Releases latest、Issues；官方来源链接可用；徽章可加载，release 标签与公开 latest 一致。
- [ ] 素材最新口径：architecture 为 `Browser · PWA`；workflow 为「接力 / 验收 / RELAY & ACCEPT」；六张均为当前工作区开发构建采集、不是公开包实测；前两张图注明确「演示对话 / 种子对白 / 非真实模型输出」；model-routing 等四张不冒充 beta.14，不引用演示数值。
- [ ] social-preview.png 为 **1280×640**；hero 1600×560；所有图有准确 alt；移动端与 GitHub 浅色 / 深色背景清楚。
- [ ] 旧占位、假指标 `hero-console-v2`、旧版号与三平台包表、首屏二维码大图均已从 README 清除。
- [ ] 在 GitHub 实际预览中英文 README：桌面宽屏与窄屏各一遍；两列 gallery 表格不撑破、图片可点原图、小字口径完整、代码块可复制、`#quick-start` 正常。
- [ ] 行数 / 字节复核：中文主稿约 480 行（目标 480–600，当前约 49 KB）；英文约 364 行（约为中文 76%，稍紧凑），约 46 KB。若明显偏离，优先压缩英文冗余而不是删掉诚实边界或证据。
- [ ] 运行 Markdown / 链接检查（本地已有 linter 即可，无需为文档引入新依赖），确认无坏链、未闭合标签或表格列错位。

### E4. GitHub 设置与后续真实素材

- [ ] About 的 Description、Website、20 Topics 已按 A 设置并回读确认；Social Preview 已手动上传 1280×640 PNG 并检查预览卡。
- [ ] README 已含六张真实 UI 实机截图；不要再写「暂无截图」。真实 Demo GIF 仍待录，按 C 完成后才加入 README 并在说明标注真实版本 / 剪辑。
- [ ] 公开 beta.14 的「实际模型执行 / 审批 / 例程」等专项截图可按 D1 另补 S03、S04、S07、S08；版本门控的 S05 / S06 现有开发构建实机，不在公开包缺失时冒充已有。
- [ ] 下个版本正式发布后：更新 Release 链接与功能进度，把已发布项从 🧪 移入 ✅；用正式发布构建与真实运行重拍需要的证据图；核对 README 版本说明、截图版本口径与竞品调研日期。
- [ ] 发版说明、官网与 README 的版本、模型 / 语音能力口径一致；任何新卖点仍按「事实 → 门槛 → 费用 / 边界」三件套写。

## F. `gh` 命令模板（仅模板，不要在本轮执行）

> 以下命令本轮**均未运行**。它们会改 GitHub 远程仓库元数据，必须由维护者确认后另行执行。先手动完成 Social Preview 上传；`gh repo edit` 与 `gh release view` 的字段支持随 gh 版本变化，执行前可先看 `gh repo edit --help`。

### F1. 只读预检

```bash
# 模板：查看当前 About 元数据，不修改任何内容
gh repo view EternalNight996/mengbot \
  --json nameWithOwner,description,homepageUrl,repositoryTopics

# 模板：核对公开 latest、预发布状态与实际附件
gh release view --repo EternalNight996/mengbot \
  --json tagName,isLatest,isPrerelease,assets
```

### F2. 写入 About（description、homepage、20 topics）

```bash
# 模板：仅在维护者确认后执行。description 为 A1 推荐稿（144 字符）。
gh repo edit EternalNight996/mengbot \
  --description "Your AI team, not another chat box. Open-source, local-first AI agent workforce with roles, memory and tools. Chinese-first, built for everyone." \
  --homepage "https://www.mengbot.com.cn/" \
  --add-topic ai-agents \
  --add-topic multi-agent \
  --add-topic ai-team \
  --add-topic agent-orchestration \
  --add-topic ai-assistant \
  --add-topic ai-workspace \
  --add-topic desktop-app \
  --add-topic electron \
  --add-topic local-first \
  --add-topic self-hosted \
  --add-topic open-source \
  --add-topic mcp \
  --add-topic llm \
  --add-topic tts \
  --add-topic text-to-speech \
  --add-topic speech-to-text \
  --add-topic realtime-voice \
  --add-topic text-to-image \
  --add-topic text-to-video \
  --add-topic productivity
```

- 若仓库已有不在清单内的旧 topic，先看 F1 输出，再按需追加 `--remove-topic <旧标签>`；不要误删仍有意义的标签。
- 想换成中文或搜索导向备选 About，只替换 `--description` 的值；Homepage 始终是官网。Docs 不能通过第二个 `--homepage` 设置，它在 README 顶部徽章与导航中。
- Topics 也可在仓库首页 About 设置界面逐项添加。GitHub 可能对新建 topic 有短暂传播延迟，稍后刷新确认 20 个齐全。

### F3. Social Preview 与验证

Social Preview 没有稳定的官方 `gh repo edit` 参数：按 A4 在网页后台手动上传 [social-preview.png](../assets/readme/social-preview.png)。设置完成后再运行 F1 的只读命令回读 description、homepage 与 topics；预览卡以 GitHub 网页与聊天工具实际抓取结果为准。

---

**最短落地顺序：** 复核 E1–E3（尤其六张实机截图的口径与链接）→ 人工完成 A（About、Topics、Social Preview）→ 记录真实 Demo GIF（按 C 的完整闭环）→ 按需补拍公开版真实执行 / 审批 / 例程素材并脱敏 → 每次发版更新三态进度、Release 口径与竞品调研日期。增长的前提不是把话说满：**先让真实产品说话，再让边界感成为品牌的一部分。**
