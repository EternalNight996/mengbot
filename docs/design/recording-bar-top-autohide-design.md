# 录屏控制条：顶部居中 + 录像自动隐藏 + 鼠标到顶部才显示（设计记录）

> 用户最终指示（2026-12-29）：「放顶部居中倒计时3秒 开始录像时隐藏，鼠标只有到了顶部才显示出来」。取代底部居中（beta.12）与右侧居中（未发布）。已实施于 0.1.95-beta.13。

## 规格
- **位置**：控制条固定在选区所在显示器工作区**顶部水平居中**，距工作区上沿 16px。1920×1080（workArea 1920×1040）下控制条 840×52，左上角 `x=(1920-840)/2=540`、`y=16`。
- **倒计时**：沿用 `DEFAULT_COUNTDOWN_MS = 3000`；准备采集完成后控制条显示「即将开始 3s → 2s → 1s」，倒计时期间控制条可见。
- **开始录像时隐藏**：渲染端进入 `recording` 阶段时上报主进程，主进程立即 `control.hide()`，录制全程隐藏控制条（不再出现在屏幕/捕获画面中，也不会被录进视频）。
- **鼠标到顶部才显示**：录制中主进程每 100ms 读取系统鼠标位置（`screen.getCursorScreenPoint()`）。当鼠标进入**录制所在显示器的顶部感应带**（该显示器横向全宽，从显示器顶边到控制条底部 + 24px，即 1920×1080 下 y ≤ 92px）时，控制条 `showInactive()` + 置顶 + `moveTop()` 显示；鼠标移出感应带则再次隐藏。若开始录像时鼠标恰好停在顶部感应带内，控制条保持隐藏，鼠标在带内移动超过 3px 后才显示。
- **暂停/保存时保持可见**：点击「暂停」后控制条留在屏幕上（便于继续/停止/取消）；点击「继续」重新进入录像 → 再次隐藏；点击「停止并保存」进入保存/转换 → 保持可见直至「已保存」自动关闭。
- **重复触发录屏**：录制中再次点录屏，主进程把隐藏的控制条临时显示 4 秒（`manualHoldMs`）提示正在录制；鼠标不在顶部时 4 秒后自动隐藏。
- **隐藏期间录制不中断**：控制条窗口创建时已设 `backgroundThrottling: false`；实测 OS 窗口隐藏后页面不被节流，`requestAnimationFrame` 与 `drawImage` 持续运行，MediaRecorder 正常编码。渲染端另加保险：若 `document.hidden` 为真（某些平台/情况下），用 16ms 定时器继续 `drawFrame()`。

## 实现
- `electron/quick-record-core.cjs`：新增纯函数 `cursorInRevealZone(point, displayBounds, barRect, slack)` + 单元测试；`dockedControlPosition` 仍支持四边，主进程使用 `edge: "top"`。
- `electron/main.mjs`：`QUICK_RECORD_BAR_DOCK = { edge: "top", margin: 16 }`；新增 `QUICK_RECORD_REVEAL = { pollMs: 100, bottomSlack: 24, manualHoldMs: 4000 }`、`QUICK_RECORD_PHASES`；新增 `showQuickRecordBar`、`hideQuickRecordBarForRecording`、`handleQuickRecordPhase`、`revealQuickRecordBar` 手动兜底与 `quick-record-window:phase` IPC（校验发送者必须是当前控制条）。关闭控制条时清理轮询。
- `electron/quick-record-preload.cjs`：`quickRecordNative.phase(phase)` → `quick-record-window:phase`。
- `electron/quick-record-renderer.js`：`render()` 在阶段变化时上报一次 phase；`startDrawing` 增加 `document.hidden` 时的定时绘制兜底，`stopDrawing` 清理。
- `electron/fixtures/quick-record-smoke-probe.cjs`：接收并记录 phase 上报，原冒烟测试照常运行。
- `electron/fixtures/quick-record-autohide-probe.cjs` + `electron/quick-record-autohide.node-test.mjs`：真实 Electron 隐藏窗口录屏回归。

## 验证口径
- 核心单测（含顶部感应带与四边停靠）；真实 Electron 自动隐藏探针：倒计时→录像时窗口立即隐藏；隐藏期间页面保持不节流、`drawImage`/rAF 持续触发；随后显示并点击停止，保存出的 WebM 含真实帧（>20KB）；无渲染崩溃。
- 原有真实录屏冒烟（系统声音/麦克风/MP4 导出/暂停恢复）/设置冒烟回归。
- 实际机器人工验收：点录屏→顶部出现「即将开始 3s」→开始后消失→鼠标移到屏幕顶部→控制条出现，可暂停/停止；鼠标移开→再次消失；暂停时保持可见。
