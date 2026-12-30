# 录屏控制条固定停靠设计记录

> 后续变更：用户先后要求改为「最右边竖向居中」，最终确定为「放顶部居中，倒计时 3 秒，开始录像时隐藏，鼠标只有到了顶部才显示出来」。0.1.95-beta.13 采用最终方案，见 `recording-bar-top-autohide-design.md`；本稿的底部居中位置已被取代，保留备查。

> 用户指示（2026-12-29）：控制条「要固定在屏幕顶部或底部并居中」。本稿为按该指示确定的最小改动说明，已实施于 0.1.95-beta.12。

## 需求
- 控制条不再跟随选区位置浮动（旧逻辑 `clampControlPosition`：选区下方/上方/左右），改为每次录制都出现在固定位置。
- 固定为**底部居中**（用户给出的「顶部或底部并居中」两个可接受选项之一，沿用此前「屏幕底部悬浮控制条」的位置习惯）；距任务栏上沿留 16px 间距，避免遮住任务栏或贴边。

## 规格
- 位置：`x = workArea.x + (workArea.width - 840) / 2`，`y = workArea.y + workArea.height - 52 - 16`。
- 1920×1080、任务栏 40px（workArea 1920×1040）时：控制条左上角 `(540, 972)`，宽 840 × 高 52。
- 多显示器：跟随本次选区所在的显示器，使用该显示器的 `workArea`（排除任务栏）；支持负坐标副屏。
- 工作区比控制条窄时，x 贴着工作区左缘；工作区比控制条矮时，y 贴着工作区上缘。
- 不改尺寸、外观、按钮、计时与防入镜取舍（仍为可捕获，见方案 C）。

## 实现
- `electron/quick-record-core.cjs`：新增纯函数 `dockedControlPosition(workArea, barSize, edge = 底部, margin = 16)` 并导出；保留旧 `clampControlPosition` 不删（兼容旧调用与既有测试）。
- `electron/main.mjs`：`openQuickRecordControl` 改用 `dockedControlPosition`，新增常量 `QUICK_RECORD_BAR_DOCK = { edge: "bottom", margin: 16 }`；若要改为顶部居中，把 `edge` 改成 `"top"` 即可。
- `electron/quick-record-core.node-test.mjs`：新增停靠定位测试（主屏底部/顶部、默认值、副屏负坐标、过窄工作区、非法输入）。

## 取舍
- 固定底部居中后，如果选区覆盖了底部中央（尤其全屏录制），可捕获的控制条会出现在录出的视频里；用户已选择方案 C 接受可捕获优先。录屏时可避开底部中央区域，或暂停后移开选区重录（当前版本不支持录制中拖动控制条）。
