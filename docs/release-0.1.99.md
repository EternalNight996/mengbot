# MengBot 0.1.99

正式发布（缺陷修复与下线版）。在 0.1.98 基础上移除官方「短视频创作」工作台，并对工作台插件引用发送链路补齐回归测试；其余功能与 0.1.98 保持一致。

## 移除「短视频创作」工作台
- **入口下线**：生产运行时不再注册官方工作台包 `official-short-video`（`server/workbench/runtime.ts` 以空内置注册表启动工作台运行时；`server/workbench/official.ts` 的 `workbenchRegistry` 也改为空注册表）。工作空间 Hub「全部工作台」画廊、左上角工作区下拉、市场货架都不再出现「短视频创作」卡片；「视频组装工作台」及其剪映/即梦/任务/API 全部保留，行为不变。
- **退休 id 防复活**：新增 `shared/workbench/retired.ts`（`RETIRED_WORKBENCH_IDS = ["official-short-video"]`）。`WorkbenchCatalog` 过滤旧安装记录与本地草稿中的退休 id，并拒绝旧版本绑定恢复；草稿保存保留该 id；`WorkbenchMarketService` 在浏览结果中隐藏它、安装时返回 `410 workbench_retired`；`scripts/workbench-market.ts build-official` 不再产出官方包（需发布请用 `build --manifest`）。不做破坏性删除，旧数据留在磁盘但不再显示或生效。
- **实现位置**：新增 `shared/workbench/retired.ts`、`server/workbench/workbench-retired.test.ts`；修改 `server/workbench/runtime.ts`、`server/workbench/runtime-core.ts`、`server/workbench/official.ts`、`server/workbench/catalog.ts`、`server/workbench/service.ts`、`scripts/workbench-market.ts`。
- **验证**：新增退休回归 4 项通过（默认空内置目录为空、旧绑定拒绝、旧安装记录/本地草稿隐藏、市场浏览隐藏且安装 410）；受影响服务端工作台测试 5 个文件 78 项通过，市场 e2e / 草稿 / 路由 3 个文件 45 项通过；客户端工作台宿主、工作区条目、工作台市场流程 3 个文件通过。

## 视频工作台插件引用发送到对话（回归确认）
- 0.1.97 起 `Composer` 发送时已通过 `withReferenceTokens(composeMessage(...), referenceTokens)` 把视频工作台挂上的引用 token（如 `#jianying`）前置进消息正文，排队条、用户气泡和模型都能收到；`#jianying 列出我的剪映草稿` 不会再变成仅「列出我的剪映草稿」。
- 本版新增真实 `Composer` 回归测试 `src/components/Composer.reference-tokens.test.ts`（2 项通过）：只输入「列出我的剪映草稿」+ 挂载引用时发出 `#jianying 列出我的剪映草稿`；用户已手输同 token 时不重复前置。
- 说明：0.1.96 及更早版本不含该修复；本机当前安装的仍是 0.1.96，需安装 0.1.99 后才会生效。

## 对话里插件/技能显示美化（沿用 0.1.98）
- 0.1.98 已统一：已发送用户气泡与排队条里的 `#插件` 为琥珀色胶囊（友好名「剪映」，`#jianying` 保留在 tooltip/无障碍标签）、`/技能` 为紫罗兰胶囊；输入框镜像高亮升级为全圆角胶囊底色+描边（不改字宽，光标对齐）；`#`/`/` 菜单插件行显示友好名「剪映」+ `#jianying` 副标并支持按友好名过滤，选中仍插入 `#jianying`。对话输入框与视频工作台共用同一 `Composer`/`SlashCommandMenu`，因此对话里同样生效。
- 发送给模型的消息文本与权限/审批完全不变。

## 剪映官方对接现状
- 本机剪映专业版已从 8.9.0.13361 升级到 12.1.0.15067，连接器 `@capcut/jianying-mcp@0.8.120` 已能正常调用 `list_projects` 并返回 18 个本地剪映草稿（日志 03:20:46），说明官方 MCP 对接链路正常。连接器版本本次未改动（仍固定 0.8.120，npm 最新 0.8.123，待只读冒烟后再评估升级）。

## 验证汇总
- `pnpm typecheck` 通过；改动源文件 `oxlint --deny-warnings` 0 警告 0 错误。
- 正式版从干净标签 `v0.1.99` 工作树构建，通过 `scripts/verify-release.mjs` 发布门禁；Windows x64 安装包与免安装压缩包校验值见 `SHA256SUMS.txt` 与 GitHub Release。

## 说明
- 本次未删除旧工作台的源码定义与 i18n 文案，仅从产品运行时下线并阻断所有入口；浏览器端仅保留用于旧条目本地化的文案字典，不会产生可见入口。
- 安装包未做代码签名，SmartScreen 可能提示“未知发布者”。
