# MengBot 0.1.1

v0.1.0 之后的一轮修正：手机端三处实机问题、聚合网关发钥匙，以及账号侧的密码策略。

## 手机端（Web / 主屏 App）

- **底部留白**：`#root` 不再吃底部安全区，改由底栏自己撑满，两层 padding 不再叠出一条空白。
- **商城排版**：窄屏下商城头部改为纵向堆叠，标题不再被右侧按钮组挤成一字一行。
- **更多菜单**：没有商店链接也没有 APK 时不再显示「获取手机应用」——那行点开是一张空表，指向的是旧的 0.1.290 壳。
- **手机端验收页**：随构建发布的只读页 `/debug/mobile.html`，页面自检 + App 内检查一键跑完，报告可复制。

## 聚合额度（桌面端）

- 发钥匙 / 查用量改走主进程：Cloud 令牌只留在 main，渲染层通过 IPC 拿到 `{ ok, status, message }`，不再自己发请求。
- 设置里的 preset 首位是 MengBot 聚合网关（`https://apikey.mengbot.com.cn/v1`，`mengbot-*` 别名）。
- 失败原因可区分：未登录 / 无套餐 / 未开通 / 网关异常 / 未连接。

## 账号与部署

- `server/pay` 增加密码策略与按用户的频率限制（`password-policy.ts`）。
- `deploy/aggregate/`：litellm + Caddy + gpt-load 品牌代理 + 账户/管理服务，全部只带占位 `.env.example`。

## 已知限制

- 桌面端未做代码签名：Windows 首次运行有 SmartScreen 提示，macOS 需右键打开。
- Android 仍是 0.1.290 的轻量 WebView 壳；iOS 是主屏 Web Clip 描述文件，不是 App Store 包。
- macOS 包未公证。
