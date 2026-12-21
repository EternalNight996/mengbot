# iOS 上架准备清单（备案 + TestFlight）

> **落位决定（2026-12-15）**：移动端不再单开仓库（`mengbot-app` 已归档删除），Android / iOS 客户端统一在**本仓 `apps/mobile/`** 内实现（Capacitor 壳，复用 `src/` 的响应式手机 UI、`shared/pairing-link.ts` 的 `mengbot://pair` 契约、`shared/phone-apps.ts` 的能力白名单）。后端 `/api/phones/*`、`/api/events`、审批 `respond` / 中断 `interrupt`、Cloudflare 托管隧道与 `cloudflare/control-plane/src/push.ts` 的 APNs 中继均已就绪，不需要为新客户端改服务端。壳的初始地址必须与备案域名 `app.mengbot.com.cn` 一致（旧 APK 里写死的 `app.mengbot.vip` 已 NXDOMAIN）。

现状：App Store 上架前必须完成 **APP 备案**（工信部，2023-09 起强制，通过云服务商/接入商提交通道）。
在备案完成之前，先用两条不需要商店的路径：

1. **浏览器在线体验**（今天可用）：Safari 打开 `https://app.mengbot.com.cn/pair`；
2. **主屏图标**（备用）：描述文件安装，但 iOS 主屏图标（standalone）当前不会弹键盘，必须先 Safari 登录再添加。

## 一、备案（APP 备案，非网站 ICP）

| 项 | 说明 |
|---|---|
| 主体 | 营业执照、法人身份证、经办人授权书 |
| 应用信息 | 应用名称（MengBot）、包名 `vip.mengbot.app`、功能描述、服务内容分类（即时通讯 / 工具类，按实际填） |
| 域名与服务器 | 已备案域名、境内服务器（或接入商要求的接入证明） |
| 前置审批 | 若含即时通讯/内容生成，可能要求补充材料；生成式 AI 服务另需 **算法备案 / 大模型服务备案** |
| 提交通道 | 通过云服务商备案系统（腾讯云/阿里云）或 App 分发平台要求的通道提交 |
| 产出 | 备案号（形如 `粤ICP备XXXXXXXX号-XA`），上架时填在 App 信息里 |

> 企业主体 + 生成式 AI 功能，建议先跑通「APP 备案」，再单独推进「深度合成/生成式 AI 算法备案」，两者并行不冲突。

## 二、Apple 侧

| 项 | 说明 |
|---|---|
| Apple Developer Program | 企业账号（$99/年），需邓白氏编码（D-U-N-S） |
| App ID / 描述文件 | Bundle ID `vip.mengbot.app`；开启 Push（如需）与 Associated Domains（如需 Universal Link） |
| 构建工具 | 需要 macOS。两条路：① 自有/租用 Mac；② 修好 GitHub Actions 账单用 `macos-latest` |
| 原生外壳方案 | Capacitor（复用现有 Web 代码，最快）或原生 WKWebView 壳；壳里可设 `keyboardDisplayRequiresUserAction = false`，并把登录页做成原生表单，彻底绕开主屏图标缺陷 |
| 上架材料 | 隐私政策 URL、用户协议、App 隐私清单（Privacy Manifest）、截图（6.7"/6.1"/iPad 如需）、审核备注（提供测试账号） |
| 常见拒审点 | 缺少账号删除入口、无隐私政策、WebView 套壳（Guideline 4.2：需要有原生能力，例如推送、相机、离线缓存、分享扩展） |

## 三、TestFlight（备案期间也能分发，最多 10,000 外部测试者）

1. 用 Xcode Archive 出 `.ipa`，上传 App Store Connect；
2. 填「测试信息」：测试重点、反馈邮箱；
3. 内部测试（100 人，无需审核）→ 外部测试（需 Beta App Review，通常 1–2 天）；
4. 分批放量：先 20 人验证登录/推送，再扩。

## 四、原生壳里必须做的三件事（对应现在的痛点）

1. **键盘**：`WKWebViewConfiguration` 里让程序化聚焦可用；或登录页改用原生控件（账号/密码两个 `UITextField` + 一个按钮），登录成功后把 Cookie 注入 WebView；
2. **Cookie 共享**：`WKWebsiteDataStore.default()`，登录后 `document.cookie` 与 WebView 共用；
3. **图标/启动图**：原生 App 图标替代描述文件，主屏图标缺陷随之消失。

## 五、时间线（建议）

| 周 | 事项 |
|---|---|
| W1 | 提交 APP 备案（材料齐 + 域名/服务器证明） |
| W1–W2 | 并行：搭 Capacitor 壳 + 登录改原生控件（解决键盘） |
| W2–W3 | TestFlight 内测 20 人 |
| W3–W4 | 备案通过 → 填备案号 → 提审 App Store |
| W4+ | 全量发布；描述文件与「主屏图标」入口下线 |
