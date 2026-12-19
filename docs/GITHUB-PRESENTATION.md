# MengBot · GitHub 展示与增长维护清单

> 面向维护者。本文是**执行清单与文案模板**，不是已完成状态报告。GitHub About、Topics、Social Preview 的后台设置，以及真实 Demo GIF 与产品截图，仍需按本文另行采集或操作。
>
> 事实基线：2026-12-20 核验。公开最新 Release 为 `v0.1.36-beta.14`，GitHub 公开附件实际只有 Windows x64 安装器与 zip。价格、套餐与可选 Cloud 服务以官网为准。

## 本轮已落盘 / 尚待完成

| 项目 | 位置 | 状态与口径 |
|:--|:--|:--|
| 中文主 README | [README.md](../README.md) | 已重做；首屏、能力、模型与语音、架构、Quick Start、场景、FAQ、贡献与许可 |
| 英文 README | [README.en.md](../README.en.md) | 已重做；native 表达，行数约为中文的 71%，不是逐句机翻 |
| 中文 / 英文 hero | [hero-zh.png](../assets/readme/hero-zh.png) / [hero-en.png](../assets/readme/hero-en.png) | 已产出；1600×560，原创品牌视觉，**不是产品截图** |
| 架构图 | [architecture.png](../assets/readme/architecture.png) | 已产出；1400×760，单向主流程 + 右侧边界注释 |
| 五步工作流 | [workflow.png](../assets/readme/workflow.png) | 已产出；1400×480，协作示意，不是性能或效果证明 |
| Social Preview 源图 | [social-preview.png](../assets/readme/social-preview.png) | 已产出；1280×640 PNG，**尚未上传到 GitHub** |
| GitHub About / Topics | 本仓库设置页 | **尚未由本轮设置**；使用下方 A、F |
| 真实 Demo GIF / 产品截图 | 尚无 | **待真实录制与脱敏**；分镜见 C，截图清单见 D，严禁用 hero 或示意图冒充 |

本轮只负责文档与展示素材，不改源码、`package.json`、git 历史或远程设置，也不部署。PNG 旁有配套 SVG 源文件，README 只引用 PNG。

## A. GitHub About：一次设置，长期一致

### A1. Description：推荐与备选

**推荐（英文，144 字符）：**

```text
Your AI team, not another chat box. Open-source, local-first AI agent workforce with roles, memory and tools. Chinese-first, built for everyone.
```

- 第一句就是 hero 英文主标，先给态度；第二句给品类、开源与本地优先；第三句把「中文优先、面向所有人」说清楚。
- 不写 Star 数、用户数、性能倍数或「第一」。推荐语里没有词是需要靠未来版本才能兑现的。

**备选 1 · 英文搜索导向（153 字符）：**

```text
Open-source, local-first multi-agent workspace: role-based bots with memory, tools and workstations delegate, act and report back. Bring your own models.
```

适合希望 About 更偏关键词与机制说明时使用；比推荐语少了一点品牌态度，多了 multi-agent、workstation、BYOK 的语义。

**备选 2 · 中文（56 字符）：**

```text
一个人干不完的活，交给一支机器人团队。开源、中文优先、本地优先的 AI 多机器人工作台：有岗位、有记忆、能动手。
```

适合以中文用户为主的阶段。若采用中文 About，英文首屏仍通过 [README.en.md](../README.en.md) 承接全球访问者。

### A2. Homepage、Docs 与 Releases

| 入口 | 固定值 | 放在哪里 |
|:--|:--|:--|
| 官网 Homepage | `https://www.mengbot.com.cn/` | GitHub About 的 Website 字段；README 顶部官网链接 |
| 文档 Docs | `https://docs.mengbot.com.cn/docs` | README 顶部 Docs 徽章与导航、英文版导航；GitHub About 只有一个 Website，不要用它替换官网 |
| 下载 Releases | `https://github.com/EternalNight996/mengbot/releases/latest` | README 下载徽章、首屏 CTA、Quick Start；始终指向动态 latest |
| 问题反馈 | `https://github.com/EternalNight996/mengbot/issues` | README 贡献与结尾 CTA |

若 GitHub 个人主页或组织页面支持自定义链接，可把 Docs 与官网并列；仓库内则至少保证 README 第一屏可见、英文版同样可点。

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

分组理解：前 6 个是团队与代理品类，中间 4 个是形态与部署取向，`open-source`、`mcp`、`llm` 是生态与协议，后 6 个是语音 / 图像 / 视频能力，`productivity` 是使用动机。Topics 只是发现标签，不是「全部离线可用 / 全部免费」的承诺；具体能力边界以 README 与版本为准。

### A4. Social Preview：上传源图

1. 打开仓库 **Settings → General → Social preview → Edit → Upload an image**。
2. 上传 [social-preview.png](../assets/readme/social-preview.png)，尺寸 **1280×640**，PNG 小于 1 MB。不要上传 1600×560 的 hero，也不要用英文 hero 代替，两者画幅不同。
3. 源图内容：英文主标 `Your AI team. / Not another / chat box.`，中英双语副标，紫底白鹿主体与五个彩色角色图标。它是原创品牌图，不是产品截图，也没有虚构数据或二维码。
4. 上传后先在设置页确认预览，再把仓库链接粘贴到会生成预览卡的聊天工具检查实际裁切；若平台仍显示旧图，等待缓存刷新。GitHub 不提供稳定公开的 Social Preview `gh` 设置命令，按后台手动上传。

## B. 首屏转化逻辑：让对的人在三秒内继续读

### B1. 三秒测试

遮住首屏以下内容，问一个第一次听说 MengBot 的开发者四个问题。他应该能立刻答出：

| 用户心里的问题 | 首屏由什么回答 | 设计意图 |
|:--|:--|:--|
| **这是什么？** | 小鹿图标 + H1「MengBot · 开源 AI 机器人团队工作台」 | 一句话给品类：开源、AI、机器人团队、工作台。不是单模型、不是纯聊天壳。 |
| **为什么和我见过的聊天框不同？** | 中文主标「一个人干不完的活，交给一支机器人团队。」+ hero 中五个角色环绕鹿标 | 用「团队 / 岗位」而不是「更聪明的模型」占位；原创轨道视觉暗示协作，不用假界面或假数字。 |
| **凭什么信、现在活得好吗？** | Stars、最新 Release、Apache-2.0、官网、Docs 五枚徽章 | Stars 是真实社交证明；Stars 与 Release 动态更新，避免旧版号过期；许可证与官网提供信任与下一步。 |
| **我现在能做什么？** | 顶部官网 / 文档 / 下载 / English 导航 + 开场后的加粗 CTA | 想用的人点下载，想评估的人读文档或源码，非中文用户一眼看到 English。 |

### B2. 从好奇到行动的阅读顺序

1. **钩子先于功能。** hero 只放大想法，不塞参数。开场三句话完成「痛点 → 换个组织方式 → MengBot 是什么」，并把「中文优先、本地优先、开源」放在第一屏附近。
2. **早给 CTA，但不逼下载。** 开场后立刻给「下载最新版（当前公开为 Windows x64） · 阅读文档 · 从源码或 Docker 运行 · English」。明确 Windows x64 现状是降低预期落差，不是劝退：macOS / Linux 开发者可直接走源码或 Docker。
3. **能力表用收益做行标题。** 「有岗位的团队」「真的会动手」「模型你做主」先回答你能得到什么，再用 `coordinate_bots`、1–4 名队友、后端类型、`mb:` / `own:` 等硬事实支撑；没有「最强」「全自动」。
4. **模型与语音是记忆钩子。** 「七个槽位、TTS / ASR / Realtime 各自独立」是具体、可复述的差异点。紧接着写清费用、配额、离线与版本边界，让惊喜不变成误解。
5. **图和流程提供工程师式证据。** 架构图说明系统如何分层；工作流图说明一次派活如何从需求走到交付。两者都标明是示意，不冒充真实录屏或 benchmark。
6. **在高点请求 Star。** 工作流之后放第一次 Star 邀请：此时用户已经知道差异、看见证据，而不是一进页面就被要 Star。结尾再收一次，和官网 / 赞助 / 许可证放在一起。
7. **Quick Start 消除最后摩擦。** 三条路径对照表先帮用户选路；源码命令可直接复制，三个终端说清顺序；Docker 先 `docker build` 再 `docker compose up -d --build`，不写「只一条 compose 就行」。
8. **场景促发自我代入。** 独立创作者、开发者、运营 / 客服 / 研究各一段短场景，再加一张可改写的派活卡。示例只演示怎么提要求，不假装是产品输出或用户证言。
9. **FAQ 提前拆掉退款式失望。** 自备 Key、本地优先不等于不上云、关机不跑本地例程、公开附件只到 Windows x64、主程序免费但外部服务可能收费；还解释 `full` 是源码默认而非最严档。诚实边界换来更少误装与误判。
10. **给参与和信任一个落点。** 为什么开源、如何贡献、Roadmap 不给日期、许可证与商标声明齐全；结尾只放文字链接与 Star，不放二维码大图。

### B3. 不要重新加回首屏的东西

- 旧版号 `v0.1.140`、旧三平台安装包表、`assets/screenshots/home.png` 占位、「待补」截图框。
- 微信群 / QQ 群或收款二维码大图、与产品无关的吉祥物或水母旧稿。
- `hero-console-v2` 一类带虚构指标的假控制台、假用户评价、假 Star 曲线、自制性能排名。
- 一串 emoji 标题或每句三个感叹号。工程师相信可验证的名词、动词和边界，不相信形容词堆叠。

### B4. 真实 Demo 到位后放哪里

当且仅当 C 的真实录屏已脱敏并产出 GIF，才在开场 CTA 之后、能力表之前放一段 `demo-zh.gif`，英文版放 `demo-en.gif` 或同一段配英文字幕版本。替换时保留 hero（品牌）与 Demo（真实产品）的角色区分，不把 GIF 截帧叫作原创品牌图。当前没有该文件，所以 README 没有写占位链接。

## C. 8–15 秒 Demo GIF：分镜规划（真实录屏待补）

> **状态：分镜规划，未录制、未产出 GIF。** 不得把 hero、architecture、workflow 或合成界面冒充真实 Demo。不要在 README 放未存在的 `assets/readme/demo-zh.gif` / `assets/readme/demo-en.gif` 链接。

### C1. 主分镜：14 秒，一次派活到验收闭环

只讲一个具体、低风险、可在演示环境真实完成的小任务。下面用「给演示仓库的新功能补一份发布说明或修复一条小问题并补测试」作示意；正式录制选能在 14 秒剪辑内展示清楚的最小真实任务，不预先写好假输出。

| 时间 | 节拍 | 画面必须真实出现什么 | 屏幕字幕（中文版示意） |
|:--|:--|:--|:--|
| 0.0–1.8s | **派活** | 真实团队工作区。用户输入一个具体目标与验收标准并发出；若当前界面有委派卡，让 `coordinate_bots` 把活派给 1–4 名队友的动作清楚可见。不要用旁白代替真实操作。 | 「给目标，也给验收标准。」 |
| 1.8–4.2s | **队友执行** | 被委派的队友开始工作。切到真实工具现场：终端跑测试、编辑器出现真实改动、浏览器执行操作，至少两种画面，让「会动手」可见。若实际耗时更长，剪掉等待或加速并在角落标注。 | 「队友各自动手，不是只会给建议。」 |
| 4.2–6.2s | **结果回执** | 结果回到工作区：真实交付摘要、改动文件或测试输出，以及**验收回执**。镜头推近最关键的 1–2 行证据，让观众看清不是一句「已完成」。 | 「交付，带验收回执。」 |
| 6.2–8.0s | **用户验收：退回返工** | 用户查看证据，指出一个具体不足或追加要求，例如「失败分支没覆盖，补一条边界测试后再交」，并真实发送。这里必须由真实缺口或真实追加要求触发；若首轮已无懈可击，不要为了戏剧性伪造 bug，换一条真实录屏或在文案里如实称为「追加验收要求」。 | 「验收不过？退回返工。」 |
| 8.0–10.8s | **返工与再次交付** | 加速或跳剪真实返工过程：队友修改、重跑验证，并交出更新后的回执。不能把之前的输出贴上来冒充新结果；画面里应能看出新的差异或测试证据。 | 「改到过线，再交一次。」 |
| 10.8–14.0s | **用户验收通过** | 用户检查修正后的证据，明确验收通过：若当前版本有真实验收 / 完成控件就拍控件；没有就用真实消息里用户回复「验收通过」或等价确认，字幕补充「用户在对话中确认」。最后 0.4–0.6 秒可留在真实完成态或干净品牌角标，不堆口号。 | 「你验收，才算交付。」 |

总时长 **14.0 秒**，落在 8–15 秒区间。若只剪「验收一次通过」的快路径，可压到 10–12 秒：派活 → 执行 → 回执 → 用户验收通过；但主版本优先保留一次真实返工，因为「派活 / 接力 / 返工 / 验收回执」正是产品差异点。

### C2. 剪辑与发布规格

- **真实性红线：** 全程使用真实 MengBot 界面与真实运行结果；允许裁切、跳剪、加速等待、放大证据与加字幕，不允许合成回复、替换测试输出、伪造按钮或验收印章。剪辑加速处用小字标注「部分等待已剪 / 加速」，不要暗示模型瞬间完成未加速的全过程。
- **语言版本：** 中文主 GIF 用简短中文字幕；英文版可用英文烧录字幕或重录英文界面。不要在一帧塞入两行以上长句。hero 的英文与中文是两套，GIF 也分开产出。
- **规格参考：** 宽度 960–1200px（README 里可 `width="100%"`），12–15 fps，扁平配色、减少抖动与鼠标涂抹，按调色板优化导出；以 GitHub 实际渲染流畅且文件尽量控制在约 10 MB 内为目标，若超出优先删减停顿帧而不是删掉验收 / 返工节拍。
- **首尾帧：** 第一帧就要看出是真实的团队工作界面与派活动作，不要 2 秒纯 logo；最后一帧停在真实结果或克制的品牌落款，不出现虚构提速倍数、Star 数或用户评价。
- **无障碍与说明：** 上线时写准确 alt，例如「真实产品演示：用户派活，队友调用工具执行并交付验收回执，用户退回返工后验收通过」。GIF 旁用一句说明标注真实产品版本与「部分等待已剪辑」。
- **落盘约定：** 将来真实产物放 `assets/readme/demo-zh.gif`、`assets/readme/demo-en.gif`（当前均不存在），原始录制放仓库外私有目录，不提交未脱敏原片。

## D. 真实截图清单与脱敏规范（全部待补）

> **当前没有可放入 README 的真实产品截图。** 下列是待真实采集的清单，不是已有文件。P0 是下一轮最值得优先补的信任素材；P1 视版本与时间补齐。任何一张都不得用示意图、合成 UI 或设计稿替代。

| 编号 | 优先级 | 建议画面 | 必须真实显示 / 证明什么 | 状态 |
|:--|:--|:--|:--|:--|
| S01 | P0 | **团队工作台全景** | 真实桌面或 Web 主界面：多个不同岗位的 bot、角色 / 工位与一项正在进行的工作同屏。它将是第一张真实产品图，和原创 hero 明确分工。 | 待补 |
| S02 | P0 | **派活与协作现场** | 一个 bot 通过 `coordinate_bots` 向 1–4 名队友委派、咨询或接力的真实记录。不要用流程图替代，也不要声称「自动互审」。 | 待补 |
| S03 | P0 | **工具执行证据** | 队友在真实工具里干活：终端测试输出、文件 diff 或浏览器操作现场，至少一种。敏感路径与输出需脱敏。 | 待补 |
| S04 | P0 | **验收回执与返工闭环** | 交付摘要 / 回执、用户退回返工的真实消息、更新后的结果与验收确认。若界面没有专门「验收」按钮，就如实截真实对话，不伪造控件。 | 待补 |
| S05 | P0（受版本门控） | **七个能力槽的模型路由设置** | 同一个真实设置界面里能辨认 Chat、Image、Video、TTS、ASR、Realtime、Judge 的独立选择。七槽属尚未随公开包发布的后续能力，**只有实际具备该能力的后续构建才可拍摄**；当前公开 `v0.1.36-beta.14` 不包含，不得把内部构建截图写成该公开包功能，待正式发布并核对 Release 后方可放进主 README。 | 待补 |
| S06 | P1（自配类型受版本门控） | **自配模型类型与语音三件套** | TTS、ASR、Realtime 分别配置的证据，以及自配模型显式选择类型的界面。可使用不同服务作演示，但必须真实配置成功；其中自配模型显式类型属尚未随公开包发布的后续能力，只有实际具备的后续构建才可展示，不写成公开包已包含；密钥、余额、账号全部遮住，不宣传全离线或所有供应商即插即用。 | 待补 |
| S07 | P0 | **审批、白名单与接管入口** | 真实的审批提示或档位选择（`ask` / `edits` / `auto` / `full` / `custom`）、每 bot 工具白名单或接管动作。截图中的档位必须是当时真实设置，不能摆拍成比源码默认更严来误导。 | 待补 |
| S08 | P1 | **例程 / Webhook 或连接器与技能** | 二选一或各一张：真实例程（一次 / 间隔 / 工作日）与 Webhook 配置，或 Composio 授权后的连接器 / 技能市场模板界面。只展示真实已连上的服务，不把市场模板写成内置全部应用。 | 待补 |

建议落盘目录：`assets/readme/screenshots/`（当前未创建，不要把本文文件名当成已有链接）。截图文件名可用 `s01-team-workspace.png` 等语义名；上线前在 README 的 Demo 之后新增「真实产品截图」小节，逐张写清版本与演示任务，未脱敏原片永不入库。

### D1. 拍摄前：用专门的演示环境

- 建专用演示操作系统账户（例如 `demo`）与独立演示工作区，只放合成仓库、示例文档、虚构客户名与可公开的模型配置。不要在生产账号、真实客户群或私人项目上补拍后重手打码。
- 给机器人准备一份可公开的演示 `MEMORY.md` 与 workspace；不要把真实个人记忆、长短期偏好、私有笔记带进画面。
- 浏览器使用干净演示 profile：关闭通知、隐藏书签栏与扩展、关掉无关标签；演示连接器只用自己拥有或明确授权测试的账号。

### D2. 画面中：必须检查的泄露面

| 类别 | 具体要遮 / 要换的内容 |
|:--|:--|
| 凭证 | API Key、OAuth token、Cookie、密码框、`.env`、Authorization 头、SSH 私钥或指纹、二维码登录页、额度密钥名称。不要只靠缩小字号，直接遮或避免入镜。 |
| 个人与客户信息 | 真名、邮箱、手机号、微信号 / QQ、真人头像、会议链接、客户工单、私信、CRM 记录。演示数据一律虚构或明确授权。 |
| 路径与网络 | `C:\Users\<真名>`、macOS 主目录真名、主机名、内网 IP、公网 IP、VPS 供应商实例 ID、Tailscale / 远程桌面地址、代理地址、终端历史。 |
| 账号与商业数据 | 控制台账号 ID、余额、账单、发票、聚合额度余额、内部后台域名、未发布版本号或未公开路线图。 |
| 第三方内容 | 私有仓库名、git remote 中可能含 token 的 URL、其他用户 Issue 的隐私信息、受版权保护且未授权的素材。 |
| 系统层 | 通知横幅、任务栏其他窗口标题、剪贴板预览、录屏工具水印里的真名、同步盘路径。 |

### D3. 发布前：脱敏与真实性双签

- 原始录屏 / 原图留在仓库外的私有位置；入库的只是派生产物，派生文件不得携带可恢复原件。
- 导出后用**实色块或裁剪**做不可逆遮盖，不用可调模糊；GIF 与视频逐帧或抽帧成联系表复查，避免脱敏只在第一帧生效。
- 用 OCR 或人工放大扫描一遍文本区域，重点查字幕外遗漏的标题栏、终端路径、通知和侧栏账号。
- 第二个人复核：既查隐私，也查真实性——界面、版本、回执与用户操作是否都是真实发生的；禁止后期合成输出、添加假指标、伪造验收控件。
- 导出图片清掉 EXIF / 作者等元数据；新增素材后在 README 的候选位置试渲染，确认不会拖慢首屏或撑破版式。

## E. 发布前检查清单

### E1. 事实与版本口径

- [ ] 重新查看 GitHub latest：公开版本号、实际附件是否仍只有 Windows x64 安装器与 zip；若已新增 macOS / Linux 附件，再改平台表述，绝不预先写「三平台已发布」。
- [ ] 七个独立能力槽、统一自配模型类型、显式类型防误判属于尚未随公开包发布的后续能力，README 仅作产品方向说明，不声称已发布；保留版本说明，不把后续能力写成 `beta.14` 已上线。
- [ ] 多机器人协作只写派活、咨询、接力、返工、验收回执；不写自动互审、自动交叉审核或全自动验收。
- [ ] 语音写清 TTS / ASR / Realtime 独立配置、需自配或已配置服务、可能消耗额度与费用；不写全离线、免费无限量、所有厂商即开即用。图像 / 视频同样保留配置与费用边界。
- [ ] 连接器口径正确：Gmail / GitHub / Slack / Notion 等经 Composio 授权，自托管自备 Key 或自有集成；内置 skills 是 4 个，市场是可选模板。
- [ ] 例程只写一次 / 间隔 / 工作日；桌面本地例程关机不继续，只有可选独立 My Cloud 能在电脑离线时继续，且不是桌面自带免费功能。
- [ ] 审批档位列全 `ask` / `edits` / `auto` / `full` / `custom`；保留「源码默认 `full`，不是最严档」提示与逐项审批 / 白名单 / 接管说明，不写万无一失。
- [ ] 本地优先写清默认 `~/.mengbot/` 的数据与外部调用会出机的边界；不写绝不上云或 100% 隐私。
- [ ] 接入形态若提到 PWA，只写 `Browser · PWA`，不写成官方原生手机端或移动 App 已上线；架构图与 README 一致。
- [ ] 工作流第 04 步是「接力 / 验收」（RELAY & ACCEPT），README 与图一致；搜一遍「复核」是否残留到流程描述。
- [ ] 价格、套餐、可选 Cloud 以官网为准；README 不硬编码金额或「永久免费」。

### E2. 文案与信任红线

- [ ] 搜索并人工复核绝对化与虚假承诺：第一、最强、唯一、碾压、效率提升 N 倍、替代 N 员工、100% 隐私、永久免费、零配置、关机也在上班、五端同步已上线、替代所有员工、全面碾压竞品等。
- [ ] 没有虚构用户、Star、好评、Logo 墙、性能数字、自制 benchmark 排名或「已审计 25+ 厂商」之类扩写。现有徽章全部来自真实 GitHub / shields 动态或静态许可证事实。
- [ ] 不踩踏竞品；只描述自己的类别与取舍。赞助与社群只放文字链接，不放首屏二维码大图。
- [ ] hero、architecture、workflow、social preview 被正确称为原创品牌视觉 / 架构或流程示意，不被写成真实产品截图、真实用户界面或实测结果。
- [ ] 英文是 native copy，不是机翻：标题与 hero 英文一致，无中式英语；`Chinese-first` 没有写成 Chinese-only，已说明 16 种界面语言（简中默认 + 15 语言包）。

### E3. 素材、链接与渲染

- [ ] README 相对链接逐个存在且大小写正确：`public/app-icon-512.png`、`assets/readme/hero-zh.png`、`hero-en.png`、`architecture.png`、`workflow.png`、`README.en.md` / `README.md`、`.env.example`、`CONTRIBUTING.md`、`AGENTS.md`、`SPONSOR.md`、`LICENSE`、`NOTICE`、`LICENSING.md`、`TRADEMARKS.md`。
- [ ] 外部固定链接为官网 `https://www.mengbot.com.cn/`、文档 `https://docs.mengbot.com.cn/docs`、Releases latest、Issues；徽章可加载，release 徽章显示的标签与公开 latest 一致。
- [ ] 素材是最新口径：architecture 为 `Browser · PWA`（不含 Mobile PWA），workflow 为「接力 / 验收 / RELAY & ACCEPT」（不含复核）。重渲染素材后重新打开 PNG 核对，而不只看 SVG 或脚本。
- [ ] hero / social 英文两行主标与中文主标一致；social-preview.png 为 1280×640；所有图有准确 alt，移动端与 GitHub 浅色 / 深色背景都清楚。
- [ ] 旧占位 `assets/screenshots/home.png`、假指标 `hero-console-v2`、旧版号与三平台包表、二维码大图均已从 README 清除。
- [ ] 在 GitHub 实际预览中文与英文 README：桌面宽屏与窄屏各一遍，表格不截断关键列、代码块可复制、首屏图片不过大、中文目录锚点与 `#quick-start` 正常跳转。
- [ ] 行数复核：中文约 354 行（350–500 内）；英文约 251 行，约为中文的 71%。后续增删若明显偏离，优先压缩英文冗余而不是删掉诚实边界。
- [ ] 运行一遍 Markdown / 链接检查（例如维护者本地已有的 linter；本轮无需为文档引入新依赖），确认没有坏链、未闭合标签或裸露 HTML。

### E4. GitHub 设置与后续真实素材

- [ ] About 的 Description、Website、20 个 Topics 已按 A 设置并回读确认；Social Preview 已手动上传 1280×640 PNG 并检查预览卡。
- [ ] 真实 Demo GIF 按 C 录制、剪辑、脱敏并通过 E3 的渲染检查后，才加进 README；不要先把代码路径写成链接。
- [ ] 真实截图按 D 采集完成后再新增截图墙；优先 P0，尚未随公开包发布的 S05 / S06 仅在真实具备该能力的后续构建中拍摄，不在公开包缺失时冒充已有。
- [ ] 发版说明、官网与 README 的当前版本、模型 / 语音能力口径一致；任何新卖点仍按「事实 → 门槛 → 费用 / 边界」三件套写。

## F. `gh` 命令模板（仅模板，不要在本轮执行）

> 以下命令本轮**均未运行**。它们会改 GitHub 远程仓库元数据，必须由维护者确认后另行执行。先手动完成 Social Preview 上传；`gh repo edit` 与 `gh release view` 的具体字段支持随 gh 版本变化，执行前可先看 `gh repo edit --help`。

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
- 想换成中文或搜索导向备选 About，只替换 `--description` 的值；Homepage 始终是官网。Docs 不需要也不能通过第二个 `--homepage` 设置，它在 README 顶部徽章与导航中。
- Topics 也可在仓库首页 About 铅笔 / 齿轮界面逐项添加。GitHub 可能对新建 topic 有短暂传播延迟，稍后刷新确认 20 个齐全。

### F3. Social Preview 与验证

Social Preview 没有稳定的官方 `gh repo edit` 参数：按 A4 在网页后台手动上传 [social-preview.png](../assets/readme/social-preview.png)。设置完成后再运行 F1 的只读命令回读 description、homepage 与 topics；预览卡以 GitHub 网页与聊天工具实际抓取结果为准。

---

**最短落地顺序：** 先做 E1–E3 的文档与素材复核 → 人工完成 A（About、Topics、Social Preview）→ 录真实 Demo，按 C / D / E 脱敏并补充真实素材 → 每次发版重新核对版本、平台与能力口径。增长的前提不是把话说满，而是让每个点进来的人都能快速确认：这里说的，和产品里能发生的，是同一件事。
