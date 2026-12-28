# MengBot 0.1.95-beta.8 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本。

## 本次更新：输入框关键词索引 `#` 插件 / `/` 技能与插件

### 触发与菜单
- 输入框新增 `#` 关键词：在消息开头或空白后输入 `#`，只列出当前 Bot 已启用的 MCP 插件（如 `#剪映`、`#automata-playwright`）；代码块内、路径/单词中间不触发。
- `/` 菜单保留内置命令（`/goal`、`/learn`、`/setup`，仅消息开头），并加入当前 Bot 技能与插件：按「命令 / 技能 / 插件」分组展示，支持原有的 ↑↓ / Enter / Tab / Esc。
- 从 `/` 菜单选择插件时统一插入 `#插件名 `；选择技能沿用 `/技能名 `。

### 颜色区分
- **插件 = 琥珀橙**（`#FBBF24` 文字、插头图标、`插件` 标签）；**技能 = 紫罗兰**（`#C4B5FD` 文字、星芒图标、`技能` 标签）；内置命令保持原有强调色。
- 选中后输入框镜像层保持对应颜色高亮：`#插件名` 琥珀橙、`/技能名` 紫罗兰；只在名称真实可用时高亮，未知、禁用、代码块内或词中出现的 token 保持普通文字。
- 颜色之外同时有图标与文字标签，不只靠颜色区分；高亮不改变输入框字体度量与光标位置。

### 数据与实现
- 插件列表来自 `/api/mcp/servers`，按当前 Bot 过滤启用状态、归属与 `offFor`；技能列表沿用现有 `/api/bots/:id/skills`。
- `src/lib/composer-commands.ts`（`#`/`/` 触发器、`pluginSlashCommands`、`composerTokenRanges`）、`src/lib/use-slash-plugins.ts`、`src/lib/mcp-servers.ts`（按需加载）、`src/components/Composer.tsx`、`SlashCommandMenu.tsx`、`MentionText.tsx`、`MentionTextarea.tsx`、`src/styles.css`、`src/locales/zh.json`、`src/locales/en.json`。

## 验证
- `composer-commands.test.ts`（12 项）、`Composer.slash.test.ts`（7 项）通过；`MentionText*`、`MentionTextarea*`、`Composer.mentions`、`Composer.topSlot`、`VideoAssemblyPage` 等 6 个文件 31 项通过。
- `pnpm typecheck` 通过；改动源文件 oxlint 0 警告 0 错误。

## 下载说明
- `MengBot-0.1.95-beta.8-setup.exe`：Windows x64 安装包（未代码签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.8-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.8-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。
