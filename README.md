# 🤖 MengBot —— 中文优先的 AI 机器人团队

<p align="center"><img src="https://www.mengbot.com.cn/assets/favicon.png" width="92" height="92" alt="MengBot icon" /></p>

<p align="center"><img src="https://www.mengbot.com.cn/assets/screenshots/hero-promo.jpg" width="100%" alt="MengBot 桌面端与移动端：一个账号，五端同步" /></p>

<p align="center">
  <img src="https://img.shields.io/github/stars/EternalNight996/mengbot?style=flat" alt="stars" />
  <img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="license" />
  <a href="https://www.mengbot.com.cn/"><img src="https://img.shields.io/badge/website-mengbot.com.cn-2ea44f" alt="website" /></a>
</p>

**简体中文（默认）**

> **一个人干不完的活，交给一支机器人团队。**

MengBot 不是一个大聊天框，而是一支能接活的团队：按角色拆分机器人（指挥、工程师、运营、客服…），派活、接力、互相检查。桌面端 + 自托管服务端，中文优先，接入国内与海外主流模型；数据留在你自己的机器上。

## ✨ 核心能力

| 能力 | 你能得到 |
|---|---|
| **机器人团队** | 每个机器人有自己的角色、记忆、工具与工位；一条任务派下去，谁接手、做到哪一步都看得见 |
| **五端同步** | Windows / macOS / Linux 桌面端，iOS / Android 手机，Web —— 同一账号、同一会话、同一套机器人 |
| **远程访问** | 手机扫码或配对链接连回自己的电脑，不在同一 WiFi 也能查看对话、批准操作、派发新任务 |
| **本地优先** | 对话、文件、工作区都在本机数据目录；自带模型账号即可用 |
| **中文优先** | 默认中文界面与文档，模型接入覆盖国内与海外主流供应商 |

## 💻 支持的平台

| 平台 | 安装方式 |
|---|---|
| Windows | [安装版](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.0-setup.exe) · [便携版](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.0-x64.exe) · [zip](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.0-x64.zip) |
| macOS | [Apple Silicon](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.0-mac-arm64.zip) · [Intel](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.0-mac-x64.zip) |
| Linux | [AppImage](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.0-x86_64.AppImage) · [deb](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.0-amd64.deb) |
| iOS | [Web Clip 描述文件](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.0-ios.mobileconfig) · 或 Safari 打开 [下载页](https://app.mengbot.com.cn/download.html#ios) |
| Android | [下载 APK](https://github.com/EternalNight996/mengbot/releases/download/v0.1.0/MengBot-0.1.290-android.apk) |
| Web | https://app.mengbot.com.cn |

## 🪟 Windows 安装包签名状态

**当前发布的 Windows 安装包未做代码签名** —— `electron-builder.yml` 里没有任何签名配置，CI 也不带签名凭据。

- 因此首次运行时 Windows SmartScreen 可能提示「Windows 已保护你的电脑」，发布者显示为**未知发布者**；
- 继续安装：点提示里的「更多信息」→「仍要运行」。这只是"这款 exe 没有签名证书"，不代表安装包被改过；
- 签名上线后的变化：发布者会显示为证书主体（例如「惠州市梦游科技有限公司」），首次安装不再报未知发布者；但新证书仍需要一段时间积累信誉，刚开始几天偶发提示属于正常；
- **硬规则**：`app-update.yml` 里的 `publisherName` 一旦写入，就不能清空，也不能改主体（换证书时必须同时列出旧主体与新主体）。它是已安装用户校验更新包签名的唯一依据 —— 清掉或改掉就等于把老用户的自动更新判成不可信，他们会撞上 `ERR_UPDATER_INVALID_SIGNATURE` 并且再也升不上去。

证书从哪来、怎么在本地和 CI 里启用签名、如何验证与回滚，见 [docs/signing-windows.md](docs/signing-windows.md)。

## 🚀 快速开始

1. 打开 [www.mengbot.com.cn](https://www.mengbot.com.cn/) 或 [Releases](https://github.com/EternalNight996/mengbot/releases/tag/v0.1.0) 下载桌面端；
2. 登录同一 MengBot 账号（或使用配对码把手机接到这台电脑）；
3. 建一个机器人，给它角色与工具，开始派活。

## 📱 手机连接电脑

- **同一个 WiFi**：桌面端「设置 → 远程访问 → 配对设备」，手机扫码/打开局域网地址，输入配对码；
- **不在同一 WiFi**：同一入口复制「配对链接」，手机用流量打开即可；
- 连不上先看防火墙：Windows 当前 WiFi 设为「专用网络」，并允许 MengBot 通过防火墙。

## 🧩 架构

- **桌面端**：Electron + Vite/React；
- **服务端**：内置 Node harness，负责会话、机器人、工具与事件流；
- **共享内核**：客户端与服务端共用的类型与逻辑在 `shared/`、`packages/contracts`；
- **数据**：本地 SQLite 消息库与工作区目录，默认不出本机。

## 📄 License

Apache-2.0

## 💬 交流群 & 赞助

**MengBot 与 [memory-eternal](https://github.com/EternalNight996/memory-eternal) 共用同一个交流群 —— 遇到问题、想提需求、想聊聊 AI 机器人，欢迎进群：**

| QQ 交流群 | 微信交流群 |
|:---:|:---:|
| <img src="assets/support/group-qr.jpg" width="240" alt="QQ 群二维码" /> | <img src="assets/support/group-wechat.jpg" width="240" alt="微信群二维码" /> |

**如果 MengBot 帮你省下了时间，可以请作者喝杯咖啡（微信 / 支付宝任选其一）：**

| 微信收款码 | 微信赞赏码 | 支付宝 |
|:---:|:---:|:---:|
| <img src="assets/support/wechat-pay.jpg" width="200" alt="微信收款码" /> | <img src="assets/support/wechat-reward.jpg" width="200" alt="微信赞赏码" /> | <img src="assets/support/alipay.jpg" width="200" alt="支付宝收款码" /> |

> 打赏完全自愿，不影响任何功能；MengBot 始终开源（Apache-2.0）。详见 [SPONSOR.md](SPONSOR.md)。
