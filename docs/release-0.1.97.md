# MengBot 0.1.97

正式发布（缺陷修复版）。在 0.1.96 基础上修复 3 个用户反馈的问题，其余功能与 0.1.96 保持一致。

## 修复内容

### 1. 机器人使用浏览器时弹出黑色 cmd 窗口（Windows）
- **根因**：Windows 上 ChromeLauncher 生成 `chrome-launcher.cmd` 批处理启动器；agent-browser 以 `cmd.exe` 执行它，机器人每次用浏览器都会闪出控制台窗口。
- **修复**：Windows 下不再生成/使用 `.cmd` 启动器，改由 `agent-browser` 直接启动真实 `chrome.exe`；浏览器身份伪装改走环境变量（`AGENT_BROWSER_EXECUTABLE_PATH` 指向真实 chrome.exe、`AGENT_BROWSER_USER_AGENT` 承载 UA、`AGENT_BROWSER_ARGS` 传入 `--disable-blink-features=AutomationControlled`、`--screen-info`、`--lang` 等标志）。
- **实现位置**：`server/browser/chrome/wrapper.ts`（新增 `agentBrowserDirectEnv`）、`server/browser/chrome/launcher.ts`（Windows 下 `prepareFor` 不写 `.cmd`，`env()` 返回直启环境，`uses()` 按真实 Chrome 判断）、`server/host/browser.ts`（在使用浏览器前先 `await chromeLauncher.prepare()` 确保启动器已就绪）。非 Windows 行为不变。
- **验证**：定向单测 190 项通过（18 项既有跳过）；真机用打包的 `agent-browser.exe` + 直启环境变量启动 headless Chrome，Chrome 主进程父进程为 agent-browser 守护进程，无 `cmd.exe` 父进程。

### 2. 视频工作台发送后插件引用丢失
- **根因**：视频工作台的插件引用 chip（如 `#剪映 应用`）只是输入框的视觉元素，发送时没有进入消息正文；排队条、已发送的用户气泡和模型都收不到引用。
- **修复**：发送时把插件引用 token（如 `#jianying`）前置进消息正文（用户已手输同 token 时自动去重）；排队条与已发送用户气泡把 `#plugin` / `/skill` 渲染为琥珀/紫罗兰 token，与输入框镜像一致。发送后 chip 清空，token 随消息保留。
- **实现位置**：`src/lib/composer-commands.ts`（新增 `keywordTokenRanges`、`withReferenceTokens`）、新增 `src/components/KeywordText.tsx`、`src/components/MentionText.tsx`、`src/components/ThreadRefs.tsx`、`src/components/ChatView.tsx`、`src/components/ComposerQueuedMessages.tsx`、`src/components/Composer.tsx`（新增 `referenceTokens` prop）、`src/components/VideoAssemblyPage.tsx`。
- **验证**：相关 UI/工具单测 74 项通过（4 项既有跳过），覆盖 token 注入/去重、排队行与用户气泡 token 渲染、剪映引用发送前后 chip 与 token 状态。

### 3. 录屏画质发糊
- **根因**：录屏分辨率本身正确（所选区域原生像素），但 MediaRecorder 的 WebM 中间文件再转 H.264 时档位过于保守：标准档 `CRF23 veryfast`、高清档 `CRF20 fast`，屏幕文字边缘二次有损压缩后发软、发糊。
- **修复**：提升最终 H.264 转码档位，降低压缩损失：
  - 标准（默认）：`CRF23 veryfast` → **`CRF19 fast`**（用户现有设置即标准档，升级后直接受益，无需迁移）
  - 高清：`CRF20 fast` → **`CRF17 medium`**（细节更清晰，高分辨率转码稍慢）
  - 小文件：保持 `CRF26 veryfast` 不变；录制中间码率、分辨率上限、帧率策略均保持不变，本次只改最终转码档位。
- **实现位置**：`electron/quick-record-settings.cjs`（`QUALITY_PROFILES` 与档位提示）、`electron/quick-record-export.cjs`（无有效参数时的默认回退同步为 `fast/CRF19`）、`electron/quick-shot.html` 悬浮面板提示、`src/locales/zh.json` / `en.json` 设置页文案，以及对应的 4 个测试文件。
- **验证**：录屏核心/设置/导出/自动隐藏相关 Node 单测 37 项中 36 项通过；唯一失败项为 `quick-record-autohide` Electron 集成冒烟：本会话环境里真实 `electron.exe` 主进程在任何目录（包括 `%TEMP%`）执行 `mkdir` 都被系统以 EPERM 拒绝（纯 Node 进程与普通子进程写入正常），属运行环境限制，与本次改动无关，未能在本机完成 Electron 真机冒烟；真实 ffmpeg 转码用例（使用新默认 `fast/CRF19`）通过，产物为 H.264 yuv420p + AAC faststart MP4。设置界面 UI 测试 15 项通过。

## 主要改动文件
- 浏览器：`server/browser/chrome/wrapper.ts`、`server/browser/chrome/launcher.ts`、`server/host/browser.ts`、`server/browser/chrome/wrapper.test.ts`。
- 插件引用：`src/lib/composer-commands.ts`、`src/components/KeywordText.tsx`（新增）、`src/components/MentionText.tsx`、`src/components/ThreadRefs.tsx`、`src/components/ChatView.tsx`、`src/components/ComposerQueuedMessages.tsx`、`src/components/Composer.tsx`、`src/components/VideoAssemblyPage.tsx` 及对应测试。
- 录屏：`electron/quick-record-settings.cjs`、`electron/quick-record-export.cjs`、`electron/quick-shot.html`、`src/locales/zh.json`、`src/locales/en.json`、`electron/quick-record-settings.node-test.mjs`、`electron/quick-record-settings-smoke.node-test.mjs`、`electron/quick-record-export.node-test.mjs`、`src/components/ScreenRecordingSettings.test.ts`、`src/components/Composer.quick-shot.test.ts`。

## 验证汇总
- `pnpm typecheck` 通过；改动源文件 `oxlint --deny-warnings` 0 警告 0 错误。
- 浏览器启动器与插件引用定向 vitest：8 个文件 190 项通过（18 项既有跳过），随后含用户气泡/排队条等 7 个文件 74 项通过（4 项既有跳过）。
- 录屏 Node 单测 36/37 通过（唯一失败为上述 Electron 冒烟环境 EPERM 限制）。
- 录屏设置与快速截图 UI 测试 2 个文件 15 项通过。
- 正式版从干净标签 `v0.1.97` 工作树构建，通过 `scripts/verify-release.mjs` 发布门禁；Windows x64 安装包与免安装压缩包校验值见 `SHA256SUMS.txt` 与 GitHub Release。

## 说明
- 本次只包含上述 3 项修复与配套测试/文案，未夹带主工作树与开发工作树中其它未提交改动。
- 录屏档位对升级后的新录屏生效；升级前已生成的旧 MP4 不会被重新编码。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
