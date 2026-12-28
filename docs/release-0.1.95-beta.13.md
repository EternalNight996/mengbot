# MengBot 0.1.95-beta.13 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次更新：录屏控制条置于顶部居中，倒计时后自动隐藏、鼠标到顶部才显示

- 录屏控制条改为**顶部居中**（选区所在显示器工作区顶部，距上沿 16px；1920×1080 下左上角 `(540, 16)`）。
- **倒计时 3 秒**期间控制条可见，显示「即将开始 3s → 2s → 1s」及声音/规格选项。
- **开始录像时自动隐藏**：进入录制阶段后控制条窗口立即隐藏，整段录制期间不会出现在屏幕或录出的视频中。
- **鼠标到顶部才显示**：录制中鼠标进入录制显示器顶部感应带（显示屏横向全宽、从顶边到控制条底部再加 24px）时控制条浮现；鼠标移出感应带后再次隐藏。
- 暂停时控制条保持可见，可继续/停止/取消；点击继续后重新隐藏；停止保存/转换期间保持可见。
- 录制中重复触发录屏时，会把隐藏的控制条临时显示 4 秒提示正在录制。
- 隐藏期间录制不中断：实测 `backgroundThrottling:false` 下隐藏窗口的绘制与编码持续运行，并增加 `document.hidden` 时的定时绘制兜底。

### 实现位置
- `electron/quick-record-core.cjs`：新增 `cursorInRevealZone` 顶部感应带判断（`dockedControlPosition` 四边支持保留，当前 `edge: "top"`）。
- `electron/main.mjs`：`QUICK_RECORD_BAR_DOCK = { edge: "top", margin: 16 }`，新增 `quick-record-window:phase`、录制自动隐藏与鼠标到顶部揭示/移出隐藏的 100ms 轮询。
- `electron/quick-record-preload.cjs`：暴露 `quickRecordNative.phase(phase)`。
- `electron/quick-record-renderer.js`：阶段变化上报主进程；隐藏时定时绘制兜底。
- `electron/fixtures/quick-record-autohide-probe.cjs`、`electron/quick-record-autohide.node-test.mjs`：真实 Electron 隐藏窗口录屏回归。
- `docs/design/recording-bar-top-autohide-design.md`：设计记录；旧底部停靠稿已标注被取代。

## 验证
- `node --check`：main / renderer / preload / core / fixtures 全部通过。
- `electron/quick-record-core.node-test.mjs`：14 项通过（新增顶部感应带用例）。
- `electron/quick-record-autohide.node-test.mjs`：通过（真实 Electron：倒计时→录像时窗口立即隐藏；隐藏 1.3 秒期间 rAF/drawImage 持续触发；重新显示后停止保存的 WebM 含真实帧）。
- `electron/quick-record-smoke.node-test.mjs`、`electron/quick-record-settings-smoke.node-test.mjs`：见下方回归结果（4 个测试，含 23/23 检查）。
- `pnpm typecheck` 通过。
- 打包产物核对：安装包版本号 `0.1.95-beta.13`；asar 内含 `edge: "top", margin: 16`、`cursorInRevealZone`、`quick-record-window:phase`；`latest.yml` 的 sha512 与安装包一致；`SHA256SUMS.txt` 逐项复算通过。

## 下载与安装
- 运行 `MengBot-0.1.95-beta.13-setup.exe` 覆盖安装（本地测试包未签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.13-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.13-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
