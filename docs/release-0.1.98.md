# MengBot 0.1.98

正式发布（体验改进版）。在 0.1.97 基础上统一美化 `#插件` / `/技能` 引用的显示，其余功能与 0.1.97 保持一致。

## `#插件` token 统一美化显示
- **已发送用户气泡 / 排队条**：`#jianying` 等插件引用从朴素的琥珀色高亮块升级为统一「插件胶囊」：全圆角琥珀描边浅底胶囊 + Plug 图标 + 友好名「剪映」；内部标识 `#jianying` 保留在悬停提示与无障碍标签（`插件 · 剪映（#jianying）`）中，不再直接暴露在气泡主视觉里。未知/未安装插件仍套用同款胶囊，但文字保留原始 `#name`，不冒充已安装。
- **技能 token**：`/skill` 同步升级为紫罗兰胶囊（Sparkles 图标），与插件胶囊保持同一版式，颜色 + 图标 + 文字三重区分。
- **输入框**：镜像层高亮块由 3px 小色块升级为全圆角胶囊底色 + 描边（琥珀/紫罗兰）；为保持 textarea 光标逐字对齐，镜像层不改字宽、不加图标，文字仍保留实际输入的 `#jianying`；行首引用芯片保持现状（已是目标样式）。
- **`#` / `/` 菜单**：插件行主标题显示友好名「剪映」，旁边保留轻量 `#jianying` 副标（`data-command-alias`）；`#` 触发后的查询支持中文等任意文字按友好名/内部 id 过滤，选中后仍插入规范 token `#jianying`（发送语义不变）。
- **实现位置**：新增 `src/lib/plugin-labels.ts`（插件 id → 友好名映射，当前收录 `jianying → 剪映`，未命中回落原始 `#name`）、`src/lib/plugin-labels.test.ts`、`src/components/KeywordText.test.ts`；修改 `src/components/KeywordText.tsx`（新增 `KeywordTokenPill`）、`src/components/MentionText.tsx`、`src/components/SlashCommandMenu.tsx`、`src/components/Composer.tsx`、`src/lib/composer-commands.ts`、`src/lib/use-slash-plugins.ts`、`src/styles.css`、`src/locales/zh.json` / `en.json`（新增 `composer.token.pluginTitle`、`pluginIdTitle`、`skillTitle`）及对应测试 `ComposerQueuedMessages.test.ts`、`Composer.slash.test.ts`、`ChatView.user-bubble.test.ts`。
- **验证**：定向 vitest 覆盖 token 胶囊渲染（已知插件友好名/未知插件原 id/技能紫罗兰胶囊/代码块不转换/输入框镜像保持逐字文本）、排队条、已发送用户气泡、菜单友好名与 `#jianying` 插入；受影响测试 7 个文件 65 项通过，随后追加用户气泡胶囊用例后 4 个文件 34 项通过。

## 剪映官方对接现状（本次未改连接器）
- MengBot 对接的是剪映官方发布的 MCP 连接器 npm 包 `@capcut/jianying-mcp`（由 MengBot 通过 `npx -y` 启动为名为 `jianying` 的本地 MCP 服务，再由它与本机剪映专业版原生 MCP bridge 通信），不是自研剪映 CLI。
- 本机排查结论：当前安装的剪映专业版为 8.9.0.13361，缺少连接器要求的 `app-server.mjs`、`vebun.exe`，连接器日志返回 `client_upgrade_required` / `runtime_incompatible`；两张 `show_client_update` 官方更新卡片（10:07:09、10:10:04）仍处于 pending，连接器日志中没有收到卡片动作或下载/安装记录，因此升级尚未真正执行，需要用户在卡片内点击「更新」或手动将剪映升级到 11.9.1+。
- 为避免未经真实剪映客户端（11.9.1+）只读冒烟就更换版本，本版**仍固定连接器 `0.8.120`**（npm 最新 0.8.123）；待剪映客户端升级完成并通过只读冒烟后再评估升到 0.8.123。

## 验证汇总
- `pnpm typecheck` 通过；改动源文件 `oxlint --deny-warnings` 0 警告 0 错误。
- 定向 vitest：7 个文件 65 项通过；追加用户气泡胶囊用例后 4 个文件 34 项通过。
- 正式版从干净标签 `v0.1.98` 工作树构建，通过 `scripts/verify-release.mjs` 发布门禁；Windows x64 安装包与免安装压缩包校验值见 `SHA256SUMS.txt` 与 GitHub Release。

## 说明
- 本次只包含 `#插件` / `/技能` token 的统一显示与菜单友好名，不改变发送给模型的消息文本（仍是 `#jianying`），不改变权限与审批。
- 助手 Markdown 回复正文中的 `#插件` 文本保持原样（不渲染为胶囊），本次仅统一用户侧：输入框、排队条、已发送用户气泡与 `#`/`/` 菜单。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
