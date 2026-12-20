# MengBot · GitHub 展示与增长维护清单（v5）

> 面向维护者。本文是**执行清单与口径**，不代表 GitHub 后台设置已完成。竞品调研截至 **2026-12-21**（直接同类：OpenMausBot、Grok Bot、腾讯 WorkBuddy、DeepSeek Harness DSH；突出开源自持 × 中文优先 × 国产全栈）；公开最新 Release 为 `v0.1.36-beta.14`，公开附件只有 Windows x64 安装器与 zip。价格、套餐、可选 Cloud 以官网为准。

## 本轮落盘状态（v5）

| 项目 | 位置 | 状态与口径 |
|:--|:--|:--|
| 中文 README v5 | [README.md](../README.md) | 首屏 6 枚彩色价值徽章 → 四张真实开发构建设置图 → 六条卖点 → **5 产品同台对比（MengBot / OpenMausBot / Grok Bot / WorkBuddy / DSH，含官方图标）** → **三态功能进度全部表格化** → 未来优先移动端/手机连接/Codex 桌面端 → **架构与流程默认展开** → Quick Start → FAQ → Star/Fork |
| 英文 README v5 | [README.en.md](../README.en.md) | 已同步：native；六枚彩色徽章、四图、五产品对照（官方图标）、三态表格、mobile-first 未来项、默认展开架构流程。 |
| 详细对比与来源 | [COMPARISON.md](COMPARISON.md) | 五产品详细对照：MengBot × OpenMausBot × Grok Bot × WorkBuddy × DSH；含国产友好实测、各家强项/边界、英文摘要、官方来源（2026-12-21）。 |
| 官方图标 | [assets/readme/icons/](../assets/readme/icons/) | 5 个 96×96 PNG：MengBot、OpenMausBot、Grok Bot(xAI 官方标识)、WorkBuddy、DSH(DeepSeek 鲸标)；来源/商标说明见 SOURCES.md；对比表表头内嵌 24×24。 |
| 资产说明 | [assets/readme/README.md](../assets/readme/README.md) | 已同步：四张设置界面为 README 实际使用；两张团队种子对白标为演示素材、当前 README 未使用；DeepSeek Harness 真实截图待授权环境补 |
| 原创品牌视觉 | [hero-zh.png](../assets/readme/hero-zh.png) · [hero-en.png](../assets/readme/hero-en.png) · [social-preview.png](../assets/readme/social-preview.png) | 已产出；品牌图 / 分享封面，**不是产品截图**；hero 仍用于 README，social 尚未上传 GitHub |
| README 实际使用的四张截图 | [model-routing.png](../assets/readme/screenshots/model-routing.png) · [self-models.png](../assets/readme/screenshots/self-models.png) · [voice-settings.png](../assets/readme/screenshots/voice-settings.png) · [voice-pricing.png](../assets/readme/screenshots/voice-pricing.png) | 真实开发构建 UI + 隔离演示工作区 + 本地 stub 演示数据；均展示下一版本开发能力，**公开 beta.14 不包含，不是公开包实测** |
| 已撤出 README 的团队演示图 | [team-chat.png](../assets/readme/screenshots/team-chat.png) · [team-room-advanced.png](../assets/readme/screenshots/team-room-advanced.png) | 资产保留，**当前 README 未使用**；只是已提交基线团队 UI 渲染 + 脚本注入种子对白，不得作真实运行、真实模型输出或 DSH 桌面控制证据 |
| DeepSeek Harness 桌面控制真实截图 | 无 | **待补**：需用户明确授权的独立演示环境；当前无可复用真实截图。README 只以文字列入 🧪 开发构建能力，不放任何假图 / 占位 / 裂图，也不用团队种子图代替；不在 README 显示 TODO |
| 真实 Demo GIF | 无 | **仍待真实连续录屏**；静态设置图不是 GIF，不能用截图轮播 / 合成动画冒充 |
| GitHub About / Topics / Social Preview 上传 | 仓库设置页 | **尚未设置**；使用 A、F |

本轮文档：README.md、README.en.md、docs/GITHUB-PRESENTATION.md、docs/COMPARISON.md、assets/readme/README.md、assets/readme/icons/**；不改产品源码/package；未 push/部署由 lead 最终执行。

## A. GitHub About：一次设置，长期一致

### A1. Description 推荐与备选

**推荐（英文，144 字符）：**

```text
Your AI team, not another chat box. Open-source, local-first AI agent workforce with roles, memory and tools. Chinese-first, built for everyone.
```

**备选 1 · 英文搜索导向（153 字符）：**

```text
Open-source, local-first multi-agent workspace: role-based bots with memory, tools and workstations delegate, act and report back. Bring your own models.
```

**备选 2 · 中文（56 字符）：**

```text
一个人干不完的活，交给一支机器人团队。开源、中文优先、本地优先的 AI 多机器人工作台：有岗位、有记忆、能动手。
```

不写 Star 数、用户数、性能倍数或排名；不写需要靠未来版本才能兑现的承诺。若采用中文 About，英文入口仍由 [README.en.md](../README.en.md) 承接。

### A2. Homepage、Docs 与 Releases

| 入口 | 固定值 | 放在哪里 |
|:--|:--|:--|
| 官网 Homepage | `https://www.mengbot.com.cn/` | GitHub About 的 Website；README 顶部官网徽章 / 结尾 |
| 文档 Docs | `https://docs.mengbot.com.cn/docs` | README 顶部 Docs 徽章、CTA；GitHub About 只有一个 Website，不要替换官网 |
| 下载 Releases | `https://github.com/EternalNight996/mengbot/releases/latest` | README 顶部 CTA、Quick Start；始终动态 latest |
| Star / Fork | `https://github.com/EternalNight996/mengbot/stargazers` / `/fork` | README 顶部 CTA 与结尾 CTA；两处都保留 |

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

前 6 个是团队 / 代理品类；`desktop-app`、`electron`、`local-first`、`self-hosted` 是形态与部署；`open-source`、`mcp`、`llm` 是生态与协议；后 6 个是语音 / 图像 / 视频能力；`productivity` 是使用动机。Topics 是发现标签，不是「全部离线可用 / 全部免费」承诺。

### A4. Social Preview

1. **Settings → General → Social preview → Edit → Upload an image**。
2. 上传 [social-preview.png](../assets/readme/social-preview.png)：**1280×640**，PNG 小于 1 MB。不要用 1600×560 的 hero 或实机截图代替。
3. 内容为原创品牌图：英文主标 `Your AI team. / Not another / chat box.`、中英副标、紫底白鹿与五色角色图标；不是产品截图、无虚构数据或二维码。
4. 上传后检查预览卡裁切；平台缓存旧图时稍后刷新。没有稳定的官方 `gh repo edit` 参数，手动上传。

## B. 首屏转化逻辑 v3：短、有色、有证据

### B1. 第一屏到第一次行动

v5 在 v4 基础上：**同台对比加入 WorkBuddy 与 DSH 并给五列配官方图标；三态功能进度全部表格化；继续突出国内友好、移动端优先与默认展开架构**。

| 用户问题 | v3 回答 | 设计意图 |
|:--|:--|:--|
| 这是什么？ | 图标 + H1「MengBot · 你的开源 AI 机器人团队」+ 中文钩子 / 副标 + hero-zh + CTA | 保留品牌记忆点，一句话给品类与所有权。 |
| 有什么不一样？ | hero 后一排 **6 枚静态彩色 for-the-badge**：多岗位团队 `7C5CFF`、真正会动手 `22C55E`、模型自由 `F59E0B`、本地优先 `06B6D4`、语音独立 `EC4899`、**国内友好 `EF4444`** | 用颜色与短词建立层级；中文 URL percent-encode，6 枚均须实测 HTTP 200、`image/svg+xml`。 |
| 凭什么信？ | 紧接 hero 的 `🟣 实机截图 · See it running`：只放四张真实开发构建 UI 设置图；统一小字口径 | 不再用种子演示对话当第一张「实机」；真实开发构建界面可核对，演示数据边界不松。 |
| 下一步做什么？ | 顶部 CTA：⬇ 下载最新版（Windows x64）· 文档 · 源码 / Docker · English · ⭐ Star · 🍴 Fork | 下载 / 阅读 / 参与三条路都清楚，Star/Fork CTA 顶部与结尾各一次。 |

### B2. v3 阅读节奏

1. **品牌区不拉长。** icon、H1、钩子、五枚动态徽章、hero-zh、一句「原创品牌视觉不是截图」、六枚彩色价值徽章（新增红色「国内友好」）、CTA。
2. **四图 gallery 取代六图。** `model-routing.png` 首张全宽，caption「🧪 开发构建实机 · 模型自由」；两列 grid `self-models.png` × `voice-settings.png`；`voice-pricing.png` 较小补充（82% 宽）；四张可点原图。每张 caption 只留一句彩色重点。**不引用 team-chat / team-room-advanced。**
3. **统一口径压成一段小字。** 四张均为真实开发构建 UI（当前工作区真实 dist 前端 + dist-server 构建产物），隔离演示工作区采集，不是公开 beta.14 实测；角色、模型目录、价格 / 额度、就绪状态为本地 stub 演示数据，不是实际生成、付费或供应商报价；四张都是下一版本能力，公开 beta.14 不包含；底部标签是外部声明非产品 UI。
4. **为什么是 MengBot：开场 + 6 条彩色 bullet。** 🧑‍💼 多岗位团队、🛠️ 真的会动手、🎛️ 模型自由、🇨🇳 **对国内用户更友好**（简中默认 + 聚合目录直接提供 DeepSeek/豆包 Seedream·Seedance/Kimi/智谱/MiniMax Speech/MOSS/`wand-asr-v1`等）、🎙️ 声音独立、🧠 本地优先记忆与工具箱；删除重复能力表和长散文。
5. **对比扩为五产品，带官方图标。** 表头 `维度｜<img mengbot> MengBot｜<img openmausbot> OpenMausBot｜<img grokbot> Grok Bot｜<img workbuddy> WorkBuddy｜<img dsh> DSH`，约 9 行（定位/许可/部署/多角色/动手/模型/🇨🇳国内友好/语音/平台费用），每格短句+✅◐未查证；表头官方图标 24×24；图标来源/商标见 `assets/readme/icons/SOURCES.md`。公平写法：OpenMausBot 有中文和国内驱动；WorkBuddy 是腾讯闭源国产办公强手（中文优先/国产模型/企微生态/手机消息远程）；DSH 是 DeepSeek MIT 开源插件底座、MengBot 已集成其桌面端为引擎🧪；Grok 为闭源付费托管云。MengBot 差异突出「开源可自持 × 中文优先 × 国产文本/图像/视频/语音一站式 × 成品岗位团队」。公道话/怎么选/别选MengBot同步五家。详细→COMPARISON。
6. **功能进度三组全部表格化（用户明确要求）。** ✅ 已上线表：领域｜已上线能力｜关键边界（10行）；🧪 已开发完成表：能力｜已完成什么｜状态/边界（7行，含 DSH 桌面端引擎集成🧪）；🗓 未来表：阶段｜方向｜说明/边界（Priority 移动端化/手机连接电脑与云端/Codex 桌面端；Direction；Exploring；Ongoing），未排期不承诺日期。
7. **架构与五步协作示意默认展开（用户明确要求）。** 普通 `## 🗺️ 架构与五步协作示意` 直接展示 architecture.png + workflow.png + 简短边界解释，不在 `<details>` 里，不显示「点开」。
8. **Quick Start 突出下载。** 公开 Windows x64 Releases 可见；源码与 Docker 放两个 `<details>`，源码用一块 bash 注释列清 clone / install / 三终端；Docker 明确先 `docker build` 再 compose。FAQ 用 `<details>` 7 问短答。
9. **结尾 Star + Fork 双 CTA。** 「⭐ Star 让更多人看到；🍴 Fork 改成你自己的 AI 团队」；Contributing 一行流程，License 简洁，无二维码。

### B3. 不再放回 README 的内容

- `team-chat.png`、`team-room-advanced.png`：种子对白演示素材，当前 README 未使用；不得作真实运行 / 真实模型输出 / DSH 控制证据。
- 任何假 DSH 桌面控制截图、合成 UI、占位裂图或在 README 中显示「截图待补 TODO」。待补只在本文与资产清单登记。
- 480 行长文、重复收益表、三张超长进度表；旧版泛平台竞品不再出现于同台对比；直接同类为 OpenMausBot、Grok Bot、WorkBuddy、DSH，详细口径移入 COMPARISON。
- 把架构与五步协作示意重新折叠、把功能进度改回长 bullet、或把移动端/Codex 桌面端写成已上线。
- 旧版号 `v0.1.140`、旧三平台安装包表、`assets/screenshots/home.png` 占位、`hero-console-v2` 假指标、首屏二维码、虚构用户 / Star / 性能 / 评测排名。

### B4. Demo GIF 与 DSH 截图的区别

- **Demo GIF 仍待录**：将来真实连续录屏到位，放在 gallery 开头、model-routing 之前，标注真实版本与剪辑；四张静态开发构建设置图继续保留。不能用截图轮播冒充。
- **DeepSeek Harness 桌面端控制真实截图待补**：CUA 访问 MengBot / DSH 未获用户授权超时，bridge 会作用于用户真实 DSH GUI / 会话，禁止读取真实 token / 投任务；当前没有可复用真实截图。只能在有用户明确授权的独立演示环境补拍，禁止假图、拼图、把团队种子图说成 DSH 实机。

### B5. 竞品对照维护规则（五产品）

- 直接同类：**MengBot × [OpenMausBot](https://github.com/milind-soni/OpenMausBot) × [Grok Bot](https://x.ai/bot) × [WorkBuddy](https://www.workbuddy.cn/) × [DSH / DeepSeek Harness](https://www.deepseek.com/harness/)**。README 用 6 列（维度 + 5 产品）横向紧凑表，表头含 24×24 官方图标；详细边界、英文摘要、官方来源放 [COMPARISON.md](COMPARISON.md)。
- 截至 **2026-12-21** 官方公开资料；仅定性对照，不实测、不跑分、不排名；竞品强项如实写。✅ 官方资料明确；◐ 部分/实验性/需配置；**未查证 ≠ 不支持**；🧪 仅用于 MengBot 待发布。
- **OpenMausBot**：Apache-2.0 独立开源，不隶属 xAI；本机 127.0.0.1 harness、数据 `~/.openmausbot`；自带 Claude/Codex 本地 CLI + Grok Build + 自定义 CLI；repo 有中文/繁中等多语言和 DeepSeek/Qwen/Kimi/MiniMax Code 等驱动，也有 OpenRouter/Fireworks/DeepSeek/Cline/兼容端点；不能说它不支持中文或国内模型。官方主推 Claude/Codex/Grok Build，国内语音/账号/网络需自行组合。公开包 macOS Intel/ARM 签名公证、Windows x64、Ubuntu/Fedora 更全。
- **Grok Bot**：xAI/Cursor 闭源商业，仅付费计划（SuperGrok/Cursor 等，以官方为准）；每用户持久云电脑，关闭 app/合上笔记本后后台 turn/routine 继续；desktop macOS/Win/Linux + mobile iOS/Android 同账号同步；可选本地电脑命令默认每次 Ask。不可自托管；第三方模型/BYOK、中文界面、国产模型/国内支付、语音本次未查证。
- **WorkBuddy（腾讯云 CodeBuddy 团队）**：闭源商业办公 AI Agent 桌面工作台；Windows/macOS+Web；本地授权文件夹+云沙箱双模；多 Agent/多任务并行、每任务 workspace、报告/Excel/PPT/Word/PDF/代码/网页交付、Skills/MCP、国产模型 Kimi/MiniMax/GLM/DeepSeek/混元内置+自定义 API Key（国内站资料）；Default/Full 权限；Assistant 手机通过 Slack/Telegram/Discord/企微/飞书/钉钉/QQ 向电脑发任务并回传；免费/专业/企业方案与积分以官网为准。**它是国产办公强手，不能贬低成不本地/不稳定/没国产模型；MengBot 差异是开源自持+成品岗位团队+BYOK/聚合自由。**语音独立槽未查证。
- **DSH / DeepSeek Harness**：DeepSeek 官方 MIT 开源 harness，Cordis「一切皆插件」，developer preview；desktop macOS Apple silicon/Win64 或 npx 本地 Web UI 127.0.0.1:3080；文件/数据/文档/代码/研究/后台脚本/终端/trace/插件 Creator；Agent teams、Scheduled tasks、Voice input 标 Experimental；偏开放底层/可扩展，不是开箱即用岗位团队成品。模型主页以 DeepSeek 为主，第三方/BYOK 未查证。MengBot 当前开发构建把 DSH 桌面端作为引擎/受控会话（🧪，不在公开 beta.14）；Codex Desktop 是未来待办。
- **国内友好核心叙事**：MengBot 是「开源可自持 × 中文优先 × 国产全栈一站式」的组合：简中默认+16 语言资源+中文文档；实际聚合目录/路由提供 DeepSeek、豆包 Seedream/Seedance、Kimi、智谱 GLM、MiniMax Speech、MOSS、`wand-asr-v1` 等。承认 OpenMausBot 有中文/国内驱动、WorkBuddy 是国产办公强手、DSH 是国产开源底座；绝不写“只有 MengBot 支持中文/国产”。Grok 中文/国内适配只写未查证。


## C. 8–15 秒 Demo GIF：分镜规划（真实录屏仍待补）

> **状态：仍未录制、未产出 GIF。** 六张静态截图（含当前 README 的四张设置图）都不是 GIF 或连续录屏。不得用截图轮播 / 合成动画冒充。

| 时间 | 节拍 | 真实画面 | 字幕示意 |
|:--|:--|:--|:--|
| 0.0–1.8s | 派活 | 真实团队工作区输入目标与验收标准；有委派卡则展示 `coordinate_bots` 派给 1–4 名队友。 | 「给目标，也给验收标准。」 |
| 1.8–4.2s | 队友执行 | 真实终端测试 / 编辑器改动 / 浏览器操作，至少两种；剪等待或加速需标注。 | 「队友各自动手，不是只会给建议。」 |
| 4.2–6.2s | 结果回执 | 真实交付摘要、改动或测试输出与验收回执，推近关键证据。 | 「交付，带验收回执。」 |
| 6.2–8.0s | 退回返工 | 用户指出真实不足或追加要求；无真实缺口不要伪造 bug，如实称追加验收要求。 | 「验收不过？退回返工。」 |
| 8.0–10.8s | 返工再交付 | 真实修改、重跑验证与更新回执；不能拿旧输出冒充新结果。 | 「改到过线，再交一次。」 |
| 10.8–14.0s | 验收通过 | 有真实控件拍控件；没有就拍用户真实回复确认。最后可留干净品牌角标。 | 「你验收，才算交付。」 |

- **真实性：** 真实界面与真实运行结果；允许裁切、跳剪、加速、放大与字幕，不允许合成回复、替换输出、伪造控件。若使用本地 stub / 演示数据必须标注。
- **规格参考：** 宽 960–1200px、12–15 fps、调色板优化，目标约 10 MB 内；超出先删停顿帧不删验收 / 返工节拍。中英文分开；alt 与版本、剪辑说明随 GIF 上线。
- **落盘：** 将来 `assets/readme/demo-zh.gif` / `demo-en.gif`（当前不存在），原片放仓库外私有位置。

## D. 截图资产：README 实际使用 / 撤下素材 / 待补

### D1. 当前 README 只使用四张设置界面

共同口径：真实开发构建 UI（当前工作区真实 dist 前端 + dist-server 构建产物），隔离演示工作区、无头浏览器采集；不是公开 beta.14 实测。角色、模型目录、价格 / 额度、就绪状态是本地 stub 演示数据，不是实际模型生成、真实付费或供应商报价；四张均展示下个版本能力，公开 beta.14 不包含。每张底部「演示工作区 · 演示数据」是截图后合成在空白处的外部说明标签，不是产品 UI / 按钮。

| 文件 | README 位置 | 画面与用途 | 口径 |
|:--|:--|:--|:--|
| `model-routing.png` | 首张全宽，caption「🧪 开发构建实机 · 模型自由」 | 设置 → AI 向下滚动构图：完整自配模型入口 + 七类「固定一个模型」卡；五类展示 MengBot 聚合来源、朗读 ElevenLabs 与语音输入 OpenAI 兼容展示自配来源。 | 开发构建下版本能力，演示数据；旧「已获取模型数」占位行已不在图内，不引用演示数值 / 型号作真实报价或接入证明。界面仍可见的厂商已配置计数副标题为演示实例显示，不引用该计数。 |
| `self-models.png` | 两列 grid，caption「🧪 统一注册表」 | 自配模型 · 统一注册表只读总览：演示模型、来源、适配器类型、七类计数与就绪标识。 | 开发构建下版本能力；目录、数量、就绪均为演示数据，不是真实可用性清单。 |
| `voice-settings.png` | 两列 grid，caption「🧪 声音独立」 | 声音设置「当前生效」：TTS ElevenLabs、ASR OpenAI 兼容、Realtime MengBot 聚合三行独立展示。 | 开发构建下版本能力；供应商、型号、就绪、资费为演示数据。 |
| `voice-pricing.png` | 较小补充（82% 宽），caption「🧪 开发构建实机 · 朗读选型」 | 朗读合成详情上半屏：自动适配 / 固定模型与演示语音模型、计费方式。 | 开发构建下版本能力；价格与列表为演示数据，不是供应商报价或计费承诺。 |

### D2. 已撤出 README 的演示素材（资产保留）

| 文件 | 状态 | 边界 |
|:--|:--|:--|
| `team-chat.png` | **演示素材，当前 README 未使用**；PNG 保留不删。 | 已提交基线团队界面简洁模式的真实 UI 渲染 + 脚本注入的演示工作区种子对白。不得作真实运行、真实模型输出、真实协作效果或 DSH 控制证据。 |
| `team-room-advanced.png` | **演示素材，当前 README 未使用**；PNG 保留不删。 | 同一房间高级模式 UI 渲染 + 脚本注入种子对白。同样不得作真实运行 / 真实模型输出 / DSH 控制证据。 |

**DeepSeek Harness 桌面端控制真实截图：待补。** 只能在用户明确授权的独立演示环境获取；当前 CUA 未获授权，bridge 禁止作用于真实 DSH GUI / 会话或读取真实 token / 投任务。根 README 只在 🧪 进度列「桌面端引擎集成（DeepSeek Harness）：把已安装的 DSH 桌面端作为引擎 / 受控会话；开发构建能力，不在公开 beta.14」，不写未经证实的操作细节 / 性能，不放图、不放占位、不显示 TODO。

### D3. 原 S01–S08 补拍清单的现状

| 编号 | 画面 | 当前状态 |
|:--|:--|:--|
| S01 / S02 | 团队工作台全景、真实派活协作 | **无当前 README 素材。** 两张团队种子图仅历史演示素材，不证明真实多 Agent 接活 / 工具执行 / 模型回报；真实任务录屏可另补。 |
| S03 / S04 | 真实工具执行证据、验收回执与返工闭环 | **待补真实运行素材**（真实终端 / diff / 浏览器现场、真实验收与返工）。 |
| S05 / S06 | 七槽路由、自配类型与独立声音配置 | **已有开发构建界面 4 张**（D1），仅展示下版本 UI + 演示数据，不是公开包实测。 |
| S07 / S08 | 审批 / 白名单 / 接管、例程 / 连接器 / 技能 | **仍待补**真实配置截图。 |
| DSH 桌面控制 | 把已安装 DSH 桌面端作为引擎 / 受控会话 | **待授权演示环境补拍**，当前无可复用真实截图；禁止假图或团队种子图替代。 |

### D4. 后续拍摄与脱敏要点

- 用专用演示账户（如 `demo`）、合成仓库 / 文档 / 客户名、干净浏览器 profile；不用真实客户群或私人项目。
- 遮凭证（API Key、token、Cookie、`.env`、SSH、登录码）、个人 / 客户信息、真实路径 / 主机名 / IP / VPS ID、账号余额账单、私有仓库与未发布信息、通知横幅等。
- 原片放仓库外；导出用实色块或裁剪不可逆脱敏，GIF 逐帧复查；OCR + 第二人复核隐私与真实性；清理 EXIF。演示 / 开发构建 / 真实运行 / 公开包实测必须严格区分。

## E. 发布前检查清单

### E1. 事实与版本口径

- [ ] 复查 GitHub latest 与附件：当前公开仍仅 Windows x64 安装器 + zip；新增平台才改表述，不预先写三平台已发布。
- [ ] README gallery 只含四张设置图 `model-routing.png`、`self-models.png`、`voice-settings.png`、`voice-pricing.png`；grep 确认中英文 README **不含** `team-chat` / `team-room-advanced`。
- [ ] 四张均为当前工作区开发构建真实构建产物、隔离演示工作区采集，**不是公开 beta.14 实测**；均标下版本开发能力 + 本地 stub 演示数据 + 底部外部标签说明。
- [ ] 🧪 七项（含 DeepSeek Harness 桌面端引擎集成）只写当前开发构建能力、不在公开 beta.14；DSH 不写未证实操作细节 / 性能，不在 README 放图 / 占位 / TODO。
- [ ] 多机器人只写派活、咨询、接力、返工、验收回执；不写自动互审 / 自动放行；工作流仍是「接力 / 验收 / RELAY & ACCEPT」。
- [ ] 公开基线语音：多引擎朗读 / 语音消息 / 实时通话基础（部分需配置，豆包未接）；独立 TTS / ASR 槽与统一路由为 🧪。图像 / 视频需配置，非免费无限。
- [ ] 连接器：Composio 授权、自托管自备 Key / 集成；内置 skills 4 个，市场模板可选。例程一次 / 间隔 / 工作日 + 启动补跑 + Webhook；桌面本地关机停止，仅可选独立 My Cloud 离线续跑。
- [ ] 审批档位 `ask` / `edits` / `auto` / `full` / `custom`；源码默认 `full` 不是最严档；逐项审批 / 白名单 / 接管保留。本地优先 ≠ 绝不上云；不写 100% 隐私。
- [ ] PWA 只写 Browser · PWA，不写官方原生手机端已上线。未来第一优先级写：**尽快推进移动端化、手机连接电脑端与云端、接入 Codex 桌面端**，全部标未来待办/未排期不承诺日期；其后其他 Direction + Exploring + Ongoing。DeepSeek Harness 桌面集成是 🧪 开发完成待发布，Codex 桌面端是 🗓 未来待办，不混淆；公开 beta.14 尚无自配显式类型。

### E2. 文案与信任红线

- [ ] 无虚构用户 / Star / 好评 / Logo 墙 / 性能数字 / 自制 benchmark 排名 / 已审计厂商数；不写「第一、最强、唯一、碾压、效率提升 N 倍、替代 N 员工、100% 隐私、永久免费、零配置、关机也在上班、五端同步已上线」等。
- [ ] 截图口径不松：真实开发构建 UI ≠ 真实模型调用 ≠ 公开 beta.14 实测；四张设置图的角色、目录、价格 / 额度、就绪状态为演示数据，不写成真实账户、真实报价、真实扣费或真实可用性。
- [ ] 不引用图中演示模型数量 / 配置计数 / 价格作为真实指标；底部「演示工作区 · 演示数据」是外部声明非产品 UI。
- [ ] 竞品只按 [COMPARISON.md](COMPARISON.md) 已复核口径：**只比 OpenMausBot、Grok Bot、WorkBuddy、DSH**；未查证不写不支持/❌、不写成熟褒扬、不删竞品优势；如实写 OpenMausBot 有中文/国内驱动、WorkBuddy 国产办公强、DSH 开源底座；不虚构 MengBot 独占中文；日期/来源保留；5 个官方图标来源归权利人。
- [ ] 英文 native，与中文事实 / 状态 / 口径一致；Chinese-first 不是 Chinese-only；emoji / 色彩服务层级不过量。

### E3. 素材、链接与渲染

- [ ] 相对链接全部存在：`public/app-icon-512.png`、`assets/readme/hero-zh.png` / `hero-en.png` / `architecture.png` / `workflow.png`、四张 `assets/readme/screenshots/{model-routing,self-models,voice-settings,voice-pricing}.png`、`README.en.md` / `README.md`、`docs/COMPARISON.md`、`.env.example`、`CONTRIBUTING.md`、`AGENTS.md`、`SPONSOR.md`、`LICENSE`、`NOTICE`、`LICENSING.md`、`TRADEMARKS.md`。
- [ ] **6 枚中文 + 6 枚英文**静态彩色 for-the-badge（新增 国内友好/China-Friendly `EF4444`）实测 HTTP 200、`image/svg+xml`；五枚动态徽章正常；无裂图。
- [ ] 锚点、表格列数、代码围栏、HTML details 闭合正确；**架构与五步协作示意为普通可见 H2，不在 `<details>` 中，默认展开**；Quick Start/FAQ 仍可折叠；`docs/COMPARISON.md` 为长内容唯一来源。
- [ ] 行数 / 字节：以最终实测为准（v5 对比增加 WorkBuddy/DSH 两列，进度改为三张表；COMPARISON 与维护清单同步更新）；回归检查链接、表头列数、图标路径、无旧版竞品名。
- [ ] 在 GitHub 桌面 / 移动实际预览：hero 与 **6 枚彩色徽章**换行美观、四图 gallery 两列不挤、**6 列五产品对比表（表头含官方图标）可读**、**功能进度三组均为 Markdown 表格**、**架构/流程默认展开显示**、Quick Start/FAQ 可展开、下载 CTA 醒目。

### E4. GitHub 设置与后续素材

- [ ] About / 20 Topics / Social Preview 按 A 手动设置并回读；Social Preview 上传 1280×640 PNG。
- [ ] 真实 Demo GIF 仍待录，按 C 完成后才加入 README；不把静态图或轮播当 GIF。
- [ ] DeepSeek Harness 桌面端控制真实截图待用户授权独立演示环境后补；当前无图，维护文档已登记，README 不放 TODO / 假图 / 占位。
- [ ] 下版本正式发布后：把已发布项从 🧪 移入 ✅，更新 README 版本说明、徽章与截图口径；若补新图同步更新资产清单与脱敏复核。

## F. `gh` 命令模板（仅模板，本轮未执行）

> 以下会改远程仓库元数据，本轮未运行；由维护者确认后执行。先看 `gh repo edit --help` 确认当前 gh 字段支持。Social Preview 手动上传。

### F1. 只读预检

```bash
gh repo view EternalNight996/mengbot \
  --json nameWithOwner,description,homepageUrl,repositoryTopics

gh release view --repo EternalNight996/mengbot \
  --json tagName,isLatest,isPrerelease,assets
```

### F2. 写入 About（description、homepage、20 topics）

```bash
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

旧 topic 不在清单内先看 F1 输出，再按需 `--remove-topic <旧标签>`；备选 About 只替换 `--description`；Docs 通过 README 导航，不占第二个 homepage。Topics 也可在 About 界面逐项添加。

### F3. Social Preview 与验证

在网页后台手动上传 [social-preview.png](../assets/readme/social-preview.png)，随后运行 F1 只读回读；预览卡以 GitHub 与聊天工具实际抓取为准。

---

**落地顺序：** 复核 E1–E3 → 人工完成 A → 真实 Demo GIF / 授权环境 DSH 截图到位后再补 → 每次发版更新状态、版本与口径。**先让真实产品说话，再让边界感成为品牌的一部分。**
