# MengBot 0.1.2

0.1.1 之后的一轮：厂商目录成形、模型种子对齐当前平台、聚合网关成为一等公民，外加发布链路本身的修补。

## 厂商目录（设置 → API 密钥 → 厂商）

- **21 家国内厂商**，每家都有：公司标记（品牌色的字母标，DeepSeek / Kimi / Qwen 用官方 SVG）、类型（模型厂商 / 云平台 / 聚合网关 / 订阅）、价格入口（官方价格页）、核验日期。
- **免费档明确标出**：10 家带「免费」徽章，并写明免费的是什么（免费模型 / 新用户额度 / 限时 0 积分），列表可按「全部 / 免费」筛选。
- **推荐位**：MengBot 聚合打头，其后 6 家推荐厂商，其余按中文名排序。
- **新增**：模思智能 MOSS（platform.moss.cn，网关 api.mosi.cn，4 个模型限时 0 积分）、派欧云 PPIO、百川智能；同名旧条目「蚂蚁 MOSS」修正为模思智能。
- **模型种子对齐当前平台**：DeepSeek v4.1/v4-pro、Kimi k3.1/k3/k2.7-code、Qwen 3.8、腾讯 hy3/hy4-preview、小米 mimo-v2.6、智谱 glm-5.3、MiniMax m3.1/m3、阶跃 step-5、火山方舟豆包 Seed 1.6。

## MengBot 聚合网关

- 卡片带自有图标（深紫底 + 桃色环 + 奶油脸），展开可见 Base URL、`POST /chat/completions`、`GET /models`、`GET /health` 四行端点。
- 已验证能力（用真实 Key 跑过）：`models`、`chat`、`stream`（SSE 到 `[DONE]`）、`tools`（tool_calls）、`responses`、`messages`（Anthropic 协议，Bearer 与 x-api-key 均可）、`health`。

## 手机端（0.1.1 已含，此处一并列出）

- 底部安全区不再留白；商城窄屏排版不再一字一行；更多菜单不再出现旧版应用入口。
- 随构建发布的只读验收页 `/debug/mobile.html`。

## 发布链路

- 新增 `pnpm verify:release`（`scripts/verify-release.mjs`）：HEAD 必须是 `vX.Y.Z` 标签、标签与 `package.json` 一致、工作树干净，并打印每个产物的 SHA-256。
- 修掉打包工作流里硬编码的 `v0.1.0`（补丁见 `docs/patches/release-workflows.patch`，推 CI 需要带 `workflow` scope 的 token）。
- 旧更新源 `market.mengbot.com.cn/files/releases/latest/latest.yml` 从 0.1.285（已退役的内部线）改为指向公开发布线。
- 手机/网页的隧道改为开机自启的计划任务，掉线自动重连。

## 已知限制

- **只出 Windows**：macOS / Linux 的构建仍卡在 GitHub Actions 账单；安装包未做代码签名，首次运行有 SmartScreen 提示。
- Android 仍是 0.1.290 的轻量 WebView 壳；iOS 是主屏 Web Clip 描述文件。
- 价格只给了官方价格页入口，没有填具体数字（未逐家核对到可引用的价目）。
