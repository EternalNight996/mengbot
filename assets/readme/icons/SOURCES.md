# README 对比表官方图标来源

这些 96×96 PNG 仅用于 README 同台对比表中标识对应产品；产品名称、商标与图标归各自权利人所有，不代表合作、赞助或官方背书。

| 文件 | 产品 | 官方来源（2026-12-21） | 处理 |
|:--|:--|:--|:--|
| `mengbot.png` | MengBot | 本仓库 `public/app-icon-512.png` | sharp 等比缩至 96×96 |
| `openmausbot.png` | OpenMausBot（MausBot） | 官方仓库 `milind-soni/OpenMausBot` 的 `build/icon-1024.png`：https://raw.githubusercontent.com/milind-soni/OpenMausBot/main/build/icon-1024.png | sharp 等比缩至 96×96、PNG 重压缩 |
| `grokbot.png` | Grok Bot（xAI / Cursor 生态） | xAI 官方 GitHub 组织头像：https://github.com/xai-org.png?size=256 （xAI 官方标识，用作该列厂商标识） | 等比缩至 96×96、PNG 重压缩 |
| `workbuddy.png` | WorkBuddy（腾讯云 CodeBuddy 团队） | 官方站点 https://www.workbuddy.cn/ `<link rel="icon">` 指向 `https://assets.workbuddy.cn/web/workbuddy/7071fd0eac114633426ae85b231d4cb923ebc049/assets/logo.svg` | @resvg/resvg-js 由官方 SVG 光栅化后 sharp 缩至 96×96 |
| `dsh.png` | DeepSeek Harness（DSH） | 官方站点 https://www.deepseek.com/en/harness/ 的 `/harness/favicon.svg` 即 https://www.deepseek.com/harness/favicon.svg | @resvg/resvg-js 由官方 SVG 光栅化后 sharp 缩至 96×96 |

如后续更新产品图标，请从对应官方渠道重新获取并保持 96×96 PNG；不要使用第三方素材站或 AI 生成的仿标。
