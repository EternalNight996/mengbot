# MengBot 0.1.95-beta.5 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次更新：视频组装工作台

### 专业应用卡片
- 移除「MXAI 创作」与「豆包工作（网页版）」两张入口卡片；工作台之外的其他页面入口与已安装 Skill 不受影响。
- 新增「全能画布 CLI」与「短剧创作 CLI」两张卡片（紫罗兰 `CLI · Skill` 徽章，状态「待安装 · 助手引导」），点击只挂技能引用并预填官方安装提示词，不直接执行任何命令。

### 输入框引用（应用 / 技能分色）
- 点击已连接的剪映：探活成功后不再立刻跳到对话，而是在工作台底部输入框行首挂上琥珀橙「剪映 · 应用」引用芯片，并在输入框为空时预填「列出我的剪映草稿」。
- 点击「全能画布 CLI」「短剧创作 CLI」：挂上紫罗兰「技能」引用芯片，输入框为空时原样预填对应安装提示词（含 macOS/Linux、Windows PowerShell、Windows CMD 命令与登录授权引导）。
- 引用芯片支持 `×` 移除；仅当输入框仍是该引用自动带出的原文时才清空，用户编辑过的内容会保留。
  - 重复点击同一卡片不会重复挂芯片；支持同时挂多个引用（不同机器人各自保留）。
- 点「发送」后才切换到该 Bot 的对话并执行；若发送时引用了剪映，此刻才确保该 Bot 的 MCP 白名单放行 `jianying`。

### 实现位置
- `src/components/VideoAssemblyPage.tsx`、`src/components/video-assembly/catalog.ts`、`src/components/video-assembly/VideoAssemblyHome.tsx`、`src/components/video-assembly/VideoComposerReferences.tsx`、`src/components/Composer.tsx`、`src/lib/drafts.ts`、`src/locales/zh.json`、`src/locales/en.json`。

## 验证
- `VideoAssemblyPage.test.ts`、`Composer.topSlot.test.ts`、`drafts.test.ts` 共 52 项通过；`pnpm typecheck` 通过；改动源文件 oxlint 0 警告 0 错误。
- 全仓库既有 `pnpm lint` 与 `pnpm i18n:check` 的历史告警/报错仍在，与本次改动无关。

## 下载说明
- `MengBot-0.1.95-beta.5-setup.exe`：Windows x64 安装包（未代码签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.5-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.5-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
