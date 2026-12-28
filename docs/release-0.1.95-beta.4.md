# MengBot 0.1.95-beta.4 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本（latest 仍为正式版）。

## 本次更新：语音助手角色名称默认统一为「小梦」
- 语音助手所有角色（温柔助理 / 专业顾问 / 元气伙伴 / 冷静军师 / 自定义）的角色名称默认统一为「小梦」，不再跟随所选机器人名称或回落到「您的智能助手」。
- 生效范围覆盖角色名称输入框默认值、来电预览、开场白里的 `{name}`、Seeduplex 与 MOSS 的系统提示词、首句主动问候，以及 SeedRealtime 视频线路；已手动保存的自定义角色名保持不变。
- 角色名称提示文案同步更新（简体中文 / 繁体中文 / 英文）。

## 验证
- 相关单测 105 项通过（角色模型、通话设置弹窗、LiveCallBar、服务端问候与指令构建等）；`pnpm typecheck` 通过；改动文件单独 lint 0 警告 0 错误。
- 全仓库 `pnpm lint` 仍有 2 个既有报错（`device-signin.test.ts`、`public/canvas-workflow/runtime.js`），`pnpm i18n:check` 仍有既有英文源哈希告警，均与本次改动无关。

## 下载说明
- `MengBot-0.1.95-beta.4-setup.exe`：Windows x64 安装包（未代码签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.4-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.4-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
