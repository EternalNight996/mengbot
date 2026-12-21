# MengBot 文档站界面示意图

本目录的 7 张 PNG 是 **原创矢量绘制的界面示意插画（Illustrative UI）**，用来解释 MengBot 的交互概念与功能区域；**它们不是真实产品录屏，也不是从运行中的客户端截取的屏幕**。图内没有真实用户、邮箱、账号、密钥、业务用量或私人文件；应用名称、模型列表、连接状态、日历日期与工作目录路径均为中性示意。界面示意中的模型、应用或连接是否可用，以你的实际安装、配置和账号为准。

文档站通过 [ProductScreenshot](../../apps/docs/components/product-screenshot.tsx) 在每张图右上角叠加可见的「界面示意 · Illustrative UI」徽标。该徽标是页面样式的一部分，不烘焙进 PNG，方便未来替换真实截图。

## 文件对应关系

| 文件名 | 尺寸 | 画面主题 |
| --- | --- | --- |
| `docs-fresh-bot.png` | 1600 × 900 | Bramble 新会话：干净的首屏问候、三枚中性建议胶囊与空白输入区。 |
| `docs-connected-apps.png` | 1600 × 900 | 应用市场：搜索框、探索 / 已连接标签、应用卡片与「连接 / 已连接」状态；仅用字母和简洁图形，不复制官方商标。 |
| `docs-computer-panel.png` | 1600 × 900 | 机器人计算机模式：关闭、此电脑、隔离虚拟机（当前选择）、云桌面、VPS 容器；说明每个机器人独立设置，切换计算机不改变模型。 |
| `docs-engine-detection.png` | 1600 × 900 | 欢迎页「连接 AI」步骤：Claude 登录排在首位的推荐按钮，下方为折叠的「其他方式」及预览标签；无需填写可执行文件路径。 |
| `docs-model-picker.png` | 1600 × 900 | 机器人会话中的模型选择下拉面板：云端模型与本地引擎分组，默认模型有「默认」徽标，Bramble 当前使用项高亮。 |
| `docs-automations.png` | 1600 × 900 | 例程 / 自动化日历：日、三日、周视图切换（周视图激活）、按机器人筛选、空态「还没有例程」与「新建例程」。 |
| `approval-card.png` | 1600 × 900 | 会话内审批卡片：用户请求 → 助手说明需要运行测试验证修复 →「请求运行命令」`npm test`、工作目录、请求范围、批准 / 拒绝按钮；旁注审批与上下文一起保留。 |

这些文件由 [render-docs-screenshots.mjs](../../assets/readme/tools/render-docs-screenshots.mjs) 生成，延续 MengBot 的深靛紫、极光紫 / 薄荷 / 暖琥珀品牌色与紫底白鹿标志。字体为 Windows 的 Microsoft YaHei、Segoe UI 与 Cascadia Mono（后者仅用于命令与路径）；在其它系统重建时需准备等价字体或直接使用已提交的 PNG。

## 为什么需要这个目录

`apps/docs/components/product-screenshot.tsx` 的图片地址是 `/screenshots/<name>.png`。构建 / 开发前，`apps/docs/scripts/sync-assets.mjs` 会把本目录中的图片复制到 `apps/docs/public/screenshots/`；该输出目录以及 `apps/docs/public/app-icon.svg` 是 **gitignored 的构建产物**，不要手工编辑或提交它们。源图应保留在本目录并由版本控制跟踪。

## 重新生成

在仓库根目录运行（需要仓库已有依赖与 Windows 字体）：

```powershell
# 重新渲染全部 7 张（输出到 docs/screenshots/<name>.png）
node assets/readme/tools/render-docs-screenshots.mjs

# 只重建指定几张
node assets/readme/tools/render-docs-screenshots.mjs docs-fresh-bot approval-card docs-model-picker

# 复制到文档站构建目录（7 张 PNG + public/app-icon.svg）
pnpm --dir apps/docs assets:sync
```

脚本使用已有 `@resvg/resvg-js` 渲染原创 SVG、`sharp` 做 PNG 无损重压缩；不下载素材、不联网、不启动服务、不接触真实产品数据。resvg 在 Windows 上加载字体时可能打印与产物无关的 `mstmc.ttf malformed` 警告，不影响输出。重新生成后请实际打开 PNG 检查中文、对齐、边界与体积；最终图应保持 1600 × 900、尽量小于 250 KB。

## 未来换成真实截图

当某个主题有了真实、已脱敏、经审核的产品截图时：

1. 按同名替换本目录对应 PNG（保持文档引用的 `name` 不变；建议同样约 1600 × 900，体积尽量 <250 KB）。
2. 在 [product-screenshot.tsx](../../apps/docs/components/product-screenshot.tsx) 移除该图上的 `mengbot-product-shot-badge`（若全部换成真实截图，可直接删除徽标 span 与 [global.css](../../apps/docs/app/global.css) 中对应样式；若只替换一部分，可给组件加 `illustrative` 开关，只对仍为示意的图显示）。
3. 不要运行生成脚本覆盖已替换的真实截图；脚本仅用于重建仍为原创示意的文件。
4. 运行 `pnpm --dir apps/docs assets:sync` 并预览页面，确认新截图已经复制、说明徽标与图一致。

在替换之前，这 7 张图都应继续带有「界面示意 · Illustrative UI」标识，避免读者把示意界面误认为真实录屏或已上线能力的承诺。
