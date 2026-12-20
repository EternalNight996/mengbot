# MengBot README 视觉资产

这里是 MengBot README、GitHub 仓库封面与社交分享预览使用的原创视觉资产。整体概念是 **「极光下的 AI 团队」**：墨夜紫底、极光紫/薄荷青/暖琥珀/柔粉的角色色、克制的点阵与轨道线条。品牌标志统一使用仓库真实的紫底白鹿标（`public/app-icon.svg`），不包含旧橙标、黑底水母或任何虚构业务指标。其中 `screenshots/` 六张是真实构建界面的实机截图，带独立演示标注；其数据边界见下文「实机截图资产」。

## 资产清单

| 资产 | 尺寸 | 体积 | 用途 |
| --- | --- | --- | --- |
| [hero-zh.png](hero-zh.png) / [hero-zh.svg](hero-zh.svg) | 1600 × 560 | PNG 169,963 B · SVG 29,928 B | 中文 README 首屏主视觉。主标题「一个人干不完的活，交给一支机器人团队。」；英文副标 `MengBot · Open-source AI agent workforce`；胶囊「本地优先 / 多模型自配 / 桌面+自托管」。 |
| [hero-en.png](hero-en.png) / [hero-en.svg](hero-en.svg) | 1600 × 560 | PNG 163,537 B · SVG 29,492 B | 英文 README 首屏主视觉。主标题 `Your AI team.` / `Not another chat box.`；副标 `MengBot · The open-source AI agent workforce`；胶囊 `Local-first` / `Bring your own models` / `Desktop + self-hosted`。 |
| [social-preview.png](social-preview.png) / [social-preview.jpg](social-preview.jpg) / [social-preview.svg](social-preview.svg) | 1280 × 640 | PNG 169,923 B · JPG 156,430 B · SVG 24,973 B | GitHub Social Preview / OpenGraph 封面。三行大字、英文与中文副标；缩略图下仍可读。**推荐上传 PNG（165.9 KiB，全彩无损、sRGB，远低于 1 MB）；JPG 为同尺寸高质量备用（152.8 KiB）。** |
| [architecture.png](architecture.png) / [architecture.svg](architecture.svg) | 1400 × 760 | PNG 99,450 B · SVG 34,135 B | README 架构图「MengBot 架构一览 / How MengBot fits together」。 |
| [workflow.png](workflow.png) / [workflow.svg](workflow.svg) | 1400 × 480 | PNG 59,671 B · SVG 16,779 B | 可选流程图「从一句话到交付」：拆需求 → 分工 → 调用工具执行 → 接力 / 验收 → 产出与沉淀。第 04 步英文小标 `RELAY & ACCEPT`，不暗示自动互审。无任何虚构数字。 |
| [screenshots/team-chat.png](screenshots/team-chat.png) | 1600 × 900 | PNG 59,345 B | **实机截图 · 推荐主视觉**。真实多机器人房间「新品发布作战室」简洁模式：左侧五位演示角色的头像与对话预览，右侧是派活、各岗位同步、统一验收的演示对话。适合放在功能总览或团队协作章节首图。 |
| [screenshots/team-room-advanced.png](screenshots/team-room-advanced.png) | 1600 × 900 | PNG 73,786 B | **实机截图 · 可选备用**。同一房间的高级模式：侧栏显示指挥官／工程师／运营／客服／研究员与工具区，顶部有演示公告条、成员头像与回复策略控件。适合展示“工位／团队空间”；若只选一张团队图，优先用上一张。 |
| [screenshots/model-routing.png](screenshots/model-routing.png) | 1600 × 900 | PNG 68,914 B | **实机截图 · 下版本能力**。设置 → AI 的真实滚动构图：完整显示「自配模型」入口与七项能力卡，七行均为「固定一个模型」，其中对话、图片、视频、通话、判断走 MengBot 聚合（演示目录），朗读与语音输入走自配模型。适合“统一模型路由／七类能力槽”章节。 |
| [screenshots/voice-settings.png](screenshots/voice-settings.png) | 1600 × 900 | PNG 60,062 B | **实机截图 · 下版本能力**。AI → 朗读／语音合成详情下半屏：当前生效 ElevenLabs（自配、固定不自动切换）；展开的「语音实际路由」展示朗读 ElevenLabs／音色 Rachel、语音输入 OpenAI 兼容／whisper-1、实时通话 MengBot 聚合／moss-live-1.0。适合“独立 TTS／ASR 语音槽”章节。 |
| [screenshots/voice-pricing.png](screenshots/voice-pricing.png) | 1600 × 900 | PNG 56,595 B | **实机截图 · 可选补充**。同一 TTS 详情的上半屏：固定模型模式、已连接模型及来源徽标、演示价格（MiniMax Speech 2.8 HD、ElevenLabs、MOSS TTS 1.5 Flash）。与 `voice-settings.png` 配套使用；价格为演示数据，不是供应商报价。 |
| [screenshots/self-models.png](screenshots/self-models.png) | 1600 × 900 | PNG 67,255 B | **实机截图 · 下版本能力**。AI → 自配模型 →「自配模型 · 统一注册表」只读总览（真实内嵌滚动位置）：9 个演示模型均已就绪，按用途分为对话 3、图片生成 1、视频生成 1、朗读 1、语音输入 1、实时通话 1、判断与提取 1。适合“统一自配模型注册表”章节。 |
| [tools/capture-app-screenshots.mjs](tools/capture-app-screenshots.mjs) | — | 41,195 B | 重跑六张实机截图的脚本：启动本地演示网关、隔离后端与无头浏览器，经真实 API 创建演示角色与房间、注入演示对话、截图并加外部演示标注，退出时清理临时进程与目录。 |

> 以上字节数为本次生成结果。`hero-*`、`social-preview`、`architecture`、`workflow` 的 PNG 由 resvg 渲染后经 sharp 以 zlib 9 级无损重压缩，均为 sRGB、RGB 三通道、无透明通道；JPG 为原始无损渲染的高质量编码（quality 94、4:4:4、mozjpeg）。`screenshots/` 六张 PNG 由无头 Chrome 截取真实构建界面，再由 sharp 无损重压缩并合成外部演示标注，同样全部为 **1600 × 900、sRGB、RGB 三通道、无透明通道**。

## 实机截图资产（screenshots/）

### 来源与真实性边界

- **真实构建与隔离实例**：六张图全部由当前仓库工作区的开发构建 `dist`（真实前端）与 `dist-server`（真实打包后端）在临时隔离演示工作区中渲染；使用独立端口、临时 HOME／`MB_DATA_DIR` 和合成占位凭据，不是对公开 beta.14 安装包的实测，也没有读取或修改正式版的数据、配置或界面。
- **已发布基线 UI 与下版本能力分开看**：`team-chat.png`、`team-room-advanced.png` 展示已发布的基线团队聊天／群聊界面，但画面里的角色、房间、任务和对话是脚本注入的演示文案，**不是真实 agent 运行日志，也不是真实模型输出**。`model-routing.png`、`voice-settings.png`、`voice-pricing.png`、`self-models.png` 展示当前工作区里的下版本能力（统一模型路由、独立 TTS／ASR 语音槽、统一自配模型注册表）；是否进入正式发布以项目发布记录为准。
- **全部为演示数据**：演示角色和房间经隔离实例的真实 API 创建，对话历史直接写入该临时实例的 SQLite；模型目录、能力可用性、余额、额度与价格由脚本内置的本地环回 stub（`127.0.0.1:8796`）返回。`demo-*` 密钥／令牌只是合成占位值，不会调用真实付费模型、TTS 或 ASR。图中出现的价格、余额、模型就绪状态、演示账号名与角色均不代表真实账户、真实用量、供应商报价或承诺。
- **不伪造业务与研发证据**：演示对白及由它派生的侧栏预览仅表达中性的协作分工，不含测试通过数、通过率、覆盖率、性能提升、增长百分比、用户研究样本量或竞品统计。截图里仍会看到产品原生 UI 的数字（时间、群组计数、模型数量、能力计数）以及 stub 提供的演示价格／额度；这些是界面状态或明确标注的演示值，不是效果证据。
- **外部标注不是产品 UI**：每张 PNG 左下角的虚线小标签「演示工作区 · 演示数据」由截图脚本在 Chrome 截屏完成后用 sharp 合成，是防止裸图被断章取义的图外声明，不是应用按钮、原生徽标或可交互控件；位置避开团队名、导航、消息正文与设置卡片。
- **构图与已知文案边界**：`model-routing.png` 采用真实设置面板向下滚动后的构图，完整显示自配模型入口与七项固定能力行；首页顶部汇总里的开发构建占位文案 `已获取 {18} 个模型` 已滚出视口，**不在最终图中**。该图及 `self-models.png` 所在的真实构建仍会在部分入口显示「API 厂商已配置 0/28」等演示实例下的界面文案，不是真实厂商统计，也不应作为 README 正文数据引用。`self-models.png` 的内嵌注册表列表为真实滚动位置，底部行可继续滚动查看。

### 展示建议

- **精简四图**：`team-chat.png`（团队协作主视觉）→ `model-routing.png`（七类能力路由）→ `voice-settings.png`（独立语音槽实际路由）→ `self-models.png`（统一注册表）。
- **扩展六图**：把 `team-room-advanced.png` 放在团队协作章节作为高级模式／工位补充；把 `voice-pricing.png` 紧邻 `voice-settings.png`，先展示选型与演示价格，再展示实际生效路由。
- 根 README 的图注请保留「真实界面渲染 · 隔离演示工作区 · 对话与模型目录／价格为演示数据」；不要把演示余额、价格、模型就绪状态或对话内容写成产品实测结论、客户证言、性能数据或计费承诺。


## 设计说明

- **色彩**：墨夜紫底（`#080611`–`#0D0821`），电光紫 `#6C4CFF`，极光薄荷青 `#5EEAD4`，暖琥珀 `#FFB86B`，柔粉 `#FF9EC4`，补以极光淡紫 `#B9A6FF` 与天光蓝 `#8FD3FF`。文字使用近白 `#FAF8FF`，保证深色底上的高对比。
- **Hero / Social**：左侧强排版（Microsoft YaHei 粗体中文标题 + Segoe UI Bold 英文标题），关键短语用淡紫→天光→薄荷的极光渐变；右侧是原创的五角色轨道：真实的紫底白鹿应用图标置于玻璃核中央，五位不同颜色的小节点——暖琥珀「指挥官」、淡紫「工程师」、柔粉「运营」、薄荷「客服」、天蓝「研究」——沿轨道分布，并以逐渐收束的彩色光丝汇入核心。胶囊里的线形图标为脚本内手绘矢量，不使用 emoji；没有假数据、假指标或截图拼贴。
- **Social Preview**：在 480 × 240 缩略预览下，主标三行、英文副标、中文副标与 MengBot 品牌锁定仍清晰；右侧保留同一套鹿头核心和五色角色轨道以强化记忆点。
- **Architecture**：主流程只在左侧自上而下：`用户 / 团队` → `MengBot 工作台` → `机器人团队工作区` → `模型路由层` → `模型供应商`。工作台接入形态为 `Desktop · Electron`、`Web`、`Browser · PWA`（PWA 可由浏览器安装，不暗示官方原生手机端已上线）、`自托管`。工作区包含角色 / 工位、会话与群聊、任务与定时、记忆 / 工作区文件、技能 / 工具 / MCP、连接器；路由层包含 MengBot 聚合、自配 OpenAI 兼容实例、专用适配器七能力槽（Chat · TTS · ASR · Realtime · Image · Video · Judge）；供应商为国内外主流模型与 BYOK。右侧三张注释卡片无箭头：本地优先数据目录（SQLite / 工作区 / 附件 / 用量）、可选部署（Cloud / 自托管）、安全边界（密钥留在服务端；权限 / 审批）。只陈述给定边界，不宣称 E2E 加密或未核实承诺。
- **Workflow**：五张不同角色色的步骤卡与向右箭头，细线图标 + 大号序号 + 中文步骤名 + 英文小标 + 一句短说明。五步为「拆需求 → 分工 → 调用工具执行 → 接力 / 验收 → 产出与沉淀」；第 04 步英文小标为 `RELAY & ACCEPT`，短说明为「接力推进，验收把关」，表达接力后的验收，不暗示机器人自动互审。只表达流程，不含假数字、时间节省或效果承诺。
- **品牌资产复用**：生成脚本读取仓库现有 `public/app-icon.svg`，把原始矢量内容原样内联进 SVG（不重画鹿头、不改颜色、不拉伸变形）。所有成品均为自包含 SVG：无外部链接、无重复 id，文字保留为可编辑的 `<text>`。

## 在 README 中使用

```md
<!-- 中文 README 顶部 -->
<p align="center"><img src="assets/readme/hero-zh.png" width="100%" alt="一个人干不完的活，交给一支机器人团队。MengBot 开源 AI 机器人团队工作台" /></p>

<!-- English README -->
<p align="center"><img src="assets/readme/hero-en.png" width="100%" alt="MengBot — Your AI team. Not another chat box." /></p>

<!-- 架构 / 流程 -->
<img src="assets/readme/architecture.png" width="100%" alt="MengBot 架构一览" />
<img src="assets/readme/workflow.png" width="100%" alt="从一句话到交付：五步协作流程" />
```

GitHub Social Preview 在仓库 **Settings → General → Social preview** 上传 [social-preview.png](social-preview.png)（或 [social-preview.jpg](social-preview.jpg)）。SVG 可直接用文本编辑器、Inkscape、Figma 或 VS Code 修改；渐变、角色色与文字均在源文件里。

## 重新生成

在仓库根目录执行（Windows，已安装仓库依赖）：

```powershell
node assets/readme/tools/render-readme-assets.mjs
```

也可以只重建部分资产，名称任选：

```powershell
node assets/readme/tools/render-readme-assets.mjs hero-zh hero-en social-preview architecture workflow
```

- 脚本：[tools/render-readme-assets.mjs](tools/render-readme-assets.mjs)。单文件、无新增依赖：使用仓库已有的 `@resvg/resvg-js` 光栅化，使用现有 pnpm 安装里的 `sharp` 做 PNG 无损重压缩与 JPEG 编码。重新运行会覆盖本目录内同名生成物，不触碰 README、源码或 git。
- 输入：仓库内的 `public/app-icon.svg`（紫底白鹿/鹿角铃铛标）。脚本会直接内联该文件内容。
- 字体：栅格化环境为 Windows，使用系统字体 **Microsoft YaHei（微软雅黑，常规/粗体）**、**Segoe UI（常规/Semibold/Bold）**、**Cascadia Mono / Consolas**。SVG 的 `font-family` 已带跨平台回退（PingFang SC、Noto Sans CJK SC、Inter、Helvetica Neue、Arial、sans-serif 等）；若在其他系统重建，请先安装等价字体，或直接使用仓库随附的最终 PNG。
- 重建后请实际打开生成的 PNG 检查字体、换行、边界与裁剪；仅检查 SVG 不够。resvg 加载 Windows 字体目录时可能打印与本项目无关的 `mstmc.ttf malformed` 警告，不影响输出（本次全部成品已人工查看原图、缩略图及细节裁切）。

### 重跑实机截图（screenshots/）

脚本只读取当前工作区的构建产物，不会修改产品源码、根 README、正式安装版或用户真实数据。**先完成构建**，并确保仓库现有 pnpm 依赖已安装（脚本复用已有安装中的 `sharp` 做外部标注与无损重压缩）：

```powershell
pnpm install
pnpm build
node assets/readme/tools/capture-app-screenshots.mjs
```

若 Chrome／Edge 不在默认安装路径，通过 `CHROME_PATH` 指定可执行文件后再运行：

```powershell
$env:CHROME_PATH = "D:\Apps\Chrome\Application\chrome.exe"
node assets/readme/tools/capture-app-screenshots.mjs
```

- **依赖与前置条件**：需要 Node.js 24（使用内置 `node:sqlite`、WebSocket 等）、已构建的 `dist` 与 `dist-server`、现有 pnpm 安装里的 `sharp`，以及 Chrome 或 Edge（默认检查 `C:\Program Files\Google\Chrome\Application\chrome.exe`、`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`，否则读取 `CHROME_PATH`）。外部标注文字使用 Windows 系统字体 Microsoft YaHei；在其他系统重跑时请确保等价中文字体可用。需要本机演示端口 `8796`、`8797`、`8798` 与 CDP 端口 `9227` 空闲，不会占用正式版的 `8799`／`8800`。
- **脚本做什么**：启动脚本内置的本地演示模型目录／额度 stub；在仓库 `.tmp/readme-v2-capture/` 中创建临时 HOME 与 `MB_DATA_DIR`，只向该隔离后端注入演示配置；通过真实 `/api/bots`、`/api/groups` 接口创建演示角色和房间，再直接向临时 SQLite 写入中性演示对白；启动独立无头 Chrome，用一次性本机配对码登录后操作真实设置与聊天界面，以 CDP 截取六张 1600 × 900 PNG；最后用 sharp 合成虚线外部标签「演示工作区 · 演示数据」并无损重压缩。脚本自带对白守卫，若演示文案含数字、百分比或虚构测试／增长话术会中止；`model-routing.png` 会校验顶部占位行已滚出视口且七项能力行完整可见。
- **输出与清理**：仅覆盖 `assets/readme/screenshots/` 下六个同名 PNG；不 commit、不 push。无论成功或失败都会尝试结束自己启动的后端／浏览器进程树、关闭本地 stub 并删除 `.tmp/readme-v2-capture/`；不会清除或改写其他生成脚本的资产。脚本内只有 `demo-*` 合成占位凭据，不含任何真实 secret，也不调用真实付费模型、TTS 或 ASR。
- **重建后检查**：请实际打开六张 PNG，确认文字清晰、无乱码、外部演示标签未遮挡关键内容，并核对字节数与本页清单；若真实产品界面更新，界面文案或布局可能变化，应同步更新本资产说明与图注。
