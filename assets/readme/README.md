# MengBot README 视觉资产

这里是 MengBot README、GitHub 仓库封面与社交分享预览使用的原创视觉资产。整体概念是 **「极光下的 AI 团队」**：墨夜紫底、极光紫/薄荷青/暖琥珀/柔粉的角色色、克制的点阵与轨道线条。品牌标志统一使用仓库真实的紫底白鹿标（`public/app-icon.svg`），不包含旧橙标、黑底水母或任何虚构业务指标。

## 资产清单

| 资产 | 尺寸 | 体积 | 用途 |
| --- | --- | --- | --- |
| [hero-zh.png](hero-zh.png) / [hero-zh.svg](hero-zh.svg) | 1600 × 560 | PNG 169,963 B · SVG 29,928 B | 中文 README 首屏主视觉。主标题「一个人干不完的活，交给一支机器人团队。」；英文副标 `MengBot · Open-source AI agent workforce`；胶囊「本地优先 / 多模型自配 / 桌面+自托管」。 |
| [hero-en.png](hero-en.png) / [hero-en.svg](hero-en.svg) | 1600 × 560 | PNG 163,537 B · SVG 29,492 B | 英文 README 首屏主视觉。主标题 `Your AI team.` / `Not another chat box.`；副标 `MengBot · The open-source AI agent workforce`；胶囊 `Local-first` / `Bring your own models` / `Desktop + self-hosted`。 |
| [social-preview.png](social-preview.png) / [social-preview.jpg](social-preview.jpg) / [social-preview.svg](social-preview.svg) | 1280 × 640 | PNG 169,923 B · JPG 156,430 B · SVG 24,973 B | GitHub Social Preview / OpenGraph 封面。三行大字、英文与中文副标；缩略图下仍可读。**推荐上传 PNG（165.9 KiB，全彩无损、sRGB，远低于 1 MB）；JPG 为同尺寸高质量备用（152.8 KiB）。** |
| [architecture.png](architecture.png) / [architecture.svg](architecture.svg) | 1400 × 760 | PNG 99,450 B · SVG 34,135 B | README 架构图「MengBot 架构一览 / How MengBot fits together」。 |
| [workflow.png](workflow.png) / [workflow.svg](workflow.svg) | 1400 × 480 | PNG 59,671 B · SVG 16,779 B | 可选流程图「从一句话到交付」：拆需求 → 分工 → 调用工具执行 → 接力 / 验收 → 产出与沉淀。第 04 步英文小标 `RELAY & ACCEPT`，不暗示自动互审。无任何虚构数字。 |

> 以上字节数为本次生成结果；PNG 由 resvg 渲染后经 sharp 以 zlib 9 级无损重压缩，均为 sRGB、RGB 三通道、无透明通道。JPG 为原始无损渲染的高质量编码（quality 94、4:4:4、mozjpeg）。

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
