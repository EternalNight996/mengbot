# MengBot 0.1.95-beta.12 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次更新：录屏控制条固定停靠在屏幕底部居中

- 悬浮录屏控制条不再贴着选区上下左右浮动；每次开始录制都固定在**选区所在屏幕的底部居中**，位于任务栏上方 16px。
- 1920×1080（任务栏 40px）屏幕上控制条左上角为 `(540, 972)`；多显示器跟随选区所在显示器，支持负坐标副屏。
- 工作区窄于/矮于控制条时贴住工作区对应边缘，不会跑出屏幕。
- 控制条仍保持可被捕获（方案 C），在截屏/远程视图可见；固定底部中央后，若选区覆盖底部中央（如全屏录制），控制条会出现在录出的视频中。
- 想要顶部居中时只需把 `electron/main.mjs` 中 `QUICK_RECORD_BAR_DOCK.edge` 由 `"bottom"` 改为 `"top"`。

### 实现位置
- `electron/quick-record-core.cjs`：新增并导出纯函数 `dockedControlPosition(workArea, barSize, edge, margin)`。
- `electron/main.mjs`：`openQuickRecordControl` 改用 `dockedControlPosition`，新增 `QUICK_RECORD_BAR_DOCK = { edge: "bottom", margin: 16 }`。
- `electron/quick-record-core.node-test.mjs`：新增停靠定位回归用例。
- `docs/design/recording-bar-docked-bottom-design.md`：设计记录。

## 验证
- `node --check electron/main.mjs`、`node --check electron/quick-record-core.cjs` 通过。
- `electron/quick-record-core.node-test.mjs`、`electron/quick-record-smoke.node-test.mjs`、`electron/quick-record-settings-smoke.node-test.mjs` 全部通过（详见构建日志）。
- `pnpm typecheck` 通过。
- 打包产物核对：安装包版本号 `0.1.95-beta.12`；asar 内包含 `dockedControlPosition` 调用与停靠逻辑；`latest.yml` 的 sha512 与安装包一致；`SHA256SUMS.txt` 逐项复算通过。

## 下载与安装
- 运行 `MengBot-0.1.95-beta.12-setup.exe` 覆盖安装（本地测试包未签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.12-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.12-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
