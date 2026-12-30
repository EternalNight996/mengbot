# MengBot 0.1.95-beta.6 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次更新：视频组装工作台 · 即梦AI工作台入口

### 专业应用
- 新增「即梦AI工作台」卡片：排在剪映之后，`梦` 字青蓝图标、蓝色 `网页版` 徽章、`↗ 打开网页` 状态；专业应用宽屏改为 6 列一行。
- 点击卡片不再跳到外部浏览器，而是在**应用内**切换到嵌入的即梦AI工作台（`https://jimeng.jianying.com/ai-tool/home`）：
  - 桌面端使用沙箱化 Electron `<webview>`（即梦页面返回 `X-Frame-Options: SAMEORIGIN`，普通 iframe 无法加载）；登录态保存在独立持久分区 `persist:jimeng`，不注入 preload、不开放 Node 集成。
  - 顶部工具栏：刷新、在浏览器打开、返回工作台；加载中有遮罩，失败/超时显示重试与浏览器打开入口；嵌入页期间隐藏底部对话输入框。
  - 纯浏览器/远程网页环境无法挂载 webview 时，显示说明并回退为「在浏览器打开」。
  - 仅允许 `https://jimeng.jianying.com/ai-tool/home` 作为 webview 入口挂载；页面内仅 http(s) 导航放行，仅即梦 origin 可使用 clipboard-write 与全屏；登录弹窗在本应用内同分区打开。
- 不修改剪映 / CLI 卡片原有的引用芯片与发送流程。

### 实现位置
- `src/components/video-assembly/catalog.ts`、`VideoAssemblyHome.tsx`、`JimengWorkbenchView.tsx`、`src/components/VideoAssemblyPage.tsx`、`src/locales/zh.json`、`src/locales/en.json`。
- `electron/main.mjs`（开启并约束 webviewTag）、`electron/jimeng-webview.mjs`（挂载/安全白名单）。

## 验证
- `VideoAssemblyPage.test.ts`、`JimengWorkbenchView.test.ts`、`Composer.topSlot.test.ts`、`drafts.test.ts` 共 55 项通过。
- Electron 主进程守卫测试 11 项通过（`jimeng-webview.node-test.mjs` + `app-frame-guard.node-test.mjs`）。
- `pnpm typecheck` 通过；改动源文件 oxlint 0 警告 0 错误；`node --check electron/main.mjs` 通过。

## 下载说明
- `MengBot-0.1.95-beta.6-setup.exe`：Windows x64 安装包（未代码签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.6-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.6-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
