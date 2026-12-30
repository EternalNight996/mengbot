# MengBot 0.1.95-beta.11 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次修复：悬浮录屏控制条在截屏/远程视图里看不见

### 根因
- 悬浮控制条 `MengBot 录屏` 一直在正常运行（系统层面置顶可见，UI Automation 能读到「录制中 03:xx」与暂停/停止并保存/取消按钮），但主进程对它启用了 `control.setContentProtection(true)`（Windows 上为 `WDA_EXCLUDEFROMCAPTURE`）。
- 该保护把窗口排除在所有屏幕捕获之外：远程桌面、投屏、VDI、截图等视图里完全看不到控制条，用户因此没有可见入口去停止或取消录屏；再次点录屏只会看到「已有录屏正在进行」。

### 修复（按用户选定的方案 C）
- 移除控制条窗口的 `setContentProtection(true)`：悬浮控制条现在在物理屏幕、截屏、远程/投屏视图里都可见、可点击。
- 控制条位置仍由 `clampControlPosition` 优先排布在选区外（下 → 上 → 右 → 左），普通选区录制不会把控制条录进视频。
- **已知代价**：当选区铺满屏幕或没有空位（全屏/近乎全屏录制）时，控制条会与选中的区域重叠并被录进视频。这是关闭防入镜后的预期取舍。
- 主窗口内状态条（方案 A）与托盘菜单兜底（方案 B）本次未实施。

### 实现位置
- `electron/main.mjs`：`openQuickRecordControl` 中移除 `control.setContentProtection(true)` 并写明取舍注释。
- `docs/design/recording-control-in-app-design.md`：记录评审结果。

## 验证
- `node --check electron/main.mjs` 通过。
- 真实 Electron 录屏冒烟测试 `electron/quick-record-smoke.node-test.mjs`、`electron/quick-record-settings-smoke.node-test.mjs` 全部通过（含系统声音、麦克风、MP4 导出、暂停/恢复）。
- `pnpm typecheck` 通过。
- 打包产物核对：安装包版本号 `0.1.95-beta.11`；asar 内控制条代码不再调用 `setContentProtection(true)`；`latest.yml` 的 sha512 与安装包一致；`SHA256SUMS.txt` 逐项复算通过。
- 说明：实际运行中的 0.1.95-beta.10 需要安装本包重启后生效。上一段卡住的 03:20 录屏已通过 UI Automation 的「停止并保存」完整存为 `Videos/MengBot/MengBot-录屏-20261229-060458.mp4`。

## 下载与安装
- 运行 `MengBot-0.1.95-beta.11-setup.exe` 覆盖安装（本地测试包未签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.11-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.11-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
