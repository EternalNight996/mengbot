# MengBot 0.1.0

首个 v0.1.0 桌面版。旧 GitHub Release 已清理，本页为当前唯一版本。

## Windows x64

- `MengBot-0.1.0-x64.exe`：免安装便携版，222,671,599 bytes
- SHA-256 见 `SHA256SUMS-windows.txt`

## Linux x64

- `MengBot-0.1.0-amd64.deb`
- `MengBot-0.1.0-x86_64.AppImage`
- 同时保留 `MengBot-amd64.deb` / `MengBot.AppImage` 固定文件名
- 校验见 `SHA256SUMS-linux-macos.txt`

## macOS（未签名）

- `MengBot-0.1.0-arm64.zip`
- `MengBot-0.1.0-x64.zip`

当前没有 Apple Developer 签名/公证，首次打开会被 Gatekeeper 拦截；需要手动允许。

## 移动端临时包

不是 v0.1.0 正式桌面版的一部分：

- `mengbot.apk`：Android 临时包 0.1.290
- `MengBot.mobileconfig`：iOS 未签名 Web Clip 描述文件

正式 iOS / Android 包会在域名和商店资质准备好后单独发布。

## 已知限制

- macOS 包未签名、未公证
- Windows 只有 portable，没有 NSIS 安装器
- 移动端仍为临时方案
