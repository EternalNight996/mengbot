# MengBot 0.1.95-beta.10 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次修复：内置录屏误报「录屏失败，请重试」

### 根因
- 内置录屏正在录制时（屏幕底部悬浮录屏控制条仍存在），再次触发录屏会走主进程的 `busy` 保护分支并返回 `{ ok: false, code: "busy" }`。
- 输入框只识别 `unsupported-platform` 与 `invalid-size`，其余所有错误码（包括 `busy`）都被渲染成笼统的「录屏失败，请重试。」，让人误以为录屏失败，实际第一个录屏仍在正常运行。
- 渲染端上报的失败码与错误详情此前没有写入主进程日志，事后无法定位真实失败原因。

### 修复
- **输入框明确区分「已有录屏在进行」**：`busy` 现在显示「已有录屏正在进行：请先在屏幕上的悬浮控制条停止或取消，再重新录屏。」（英文同步）；真正的采集/保存失败仍显示「录屏失败，请重试。」。
- **重复触发时把现有控制条带回前台**：主进程在 `launchQuickRecordControl` / `startQuickRecord` 检测到已有活动录屏时，会 `showInactive` + 置顶 + `moveTop` 现有的悬浮控制条，而不是静默拒绝；不会启动第二个录屏，也不会中断正在进行的录制。
- **失败详情进日志**：控制条渲染端把失败码与简短错误详情（`describeError`：错误名 + 消息，如 `NotAllowedError: ...`）经 preload 传给主进程，主进程写入 `%APPDATA%\MengBot\logs\server.log`：`quick record failed in recorder: <code> (<detail>)`（详情截断 240 字符，仅进日志，不直接展示给用户）。覆盖 `getDisplayMedia` 采集失败、MediaRecorder 启动/运行错误、保存失败等路径。
- 兼容性：`fail` 仍是可选第二参数，未传时行为与原有一致；`quick-record-window:fail` 仍返回布尔值，`quick-record:failed` 事件结构不变。

### 实现位置
- `src/components/Composer.tsx`（`busy` → `composer.quickRecord.busy`）
- `src/locales/zh.json`、`src/locales/en.json`（新增 `composer.quickRecord.busy`）
- `electron/main.mjs`（`revealQuickRecordBar`、`launchQuickRecordControl` / `startQuickRecord` 的 busy 分支、失败日志）
- `electron/quick-record-renderer.js`、`electron/quick-record-preload.cjs`（失败详情透传）
- `src/components/Composer.quick-shot.test.ts`（`busy` 不再显示笼统失败、真实失败仍显示原提示的回归用例）

## 验证
- `node --test electron/quick-record-smoke.node-test.mjs electron/quick-record-settings-smoke.node-test.mjs`：4 个测试全部通过，真实 Electron 录屏 23/23 检查通过（含系统声音 + 麦克风 + MP4 导出）。
- `Composer.quick-shot.test.ts`：7 项通过（含新增的 `busy` 区分断言）。
- `pnpm typecheck` 通过；改动的 JS 文件 `node --check` 通过。
- 本机现场核对：复现时 `MengBot 录屏` 控制条窗口与录屏渲染进程正在持续运行（CPU/内存随时间增长），证明当时并非录屏失败，而是重复触发命中了 busy 保护。
- 说明：`pnpm i18n:check` 当前工作树仍有失败项，均来自其它未提交改动涉及的 `folder.*`、`composer.dictation.*`、`settings.ai.*`、`voice.mac*` 等英文源文案变化，与本次新增的 `composer.quickRecord.busy` 无关。

## 下载与安装
- 运行 `MengBot-0.1.95-beta.10-setup.exe` 覆盖安装（本地测试包未签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.10-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.10-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
