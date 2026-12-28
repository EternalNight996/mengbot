# 工作台 UGC 使用与运维指南

> 适用版本：MengBot 0.1.95-beta.3 及之后的 v2 社区工作台能力。对应设计稿 v0.2 与推荐默认项。

## 1. 能力概览

| 角色 | 做什么 | 入口 |
|---|---|---|
| 作者 | 新建 / 编辑本机社区工作台（纯声明式数据），实时校验与预览，保存后立即使用 | 工作台页 →「新建工作台」 |
| 作者 | 把已通过宿主校验的工作台上传到 market 审核队列，查看审核状态 | 工作台页 / 草稿 / 编辑器 →「提交审核」；页头「我的投稿」 |
| 审核员 | 审核工作台投稿，通过后由平台代签上架，或填写理由驳回 | market 后台 `/admin/#submissions` |
| 消费者 | 在工作台市集看到「社区 · 作者」徽标，安装 / 更新 / 回滚验签后的社区版本 | 应用商城 → 工作台页签 |

工作台仍由宿主内置渲染器按 manifest 渲染，不接受自定义 HTML / JS / 远程入口 URL。

## 2. 作者操作

1. **新建**：工作台页点「新建工作台」，填写基本信息、Hero、快捷分组与任务卡、专家角色；权限 / 能力 / 工具只能从宿主当前白名单勾选，默认最小权限（`chat.prefill` + `script.plan`）。
2. **校验**：编辑时宿主自动校验并显示问题列表；点击问题会聚焦到对应区块。必须为「校验通过 · 0 个问题」才能提交审核。
3. **保存与立即使用**：★「保存草稿」写入本机（`origin: local`）；「立即使用 / 保存并立即使用」在保存成功后加入工作区并打开该工作台首页。草稿上限 50 份，单份 manifest ≤ 64 KiB。
4. **版本锁定**：草稿一旦被任务绑定，该版本内容不可再改；修改内容时点「升补丁版本」（如 1.0.0 → 1.0.1）再保存。已被绑定的版本不能删除。
5. **导出**：可复制或下载纯数据 JSON（不含任何密钥）；本版不提供本机 JSON 导入。
6. **投稿**：在已保存且通过校验的草稿上点「提交审核」，确认校验清单后填写商城资料（标题、摘要、分类、标签、详细说明）。提交的是未签名 manifest，签名私钥只在 market 后台。
7. **我的投稿**：显示草稿 / 待审核 / 已通过（已上架 vX）/ 已驳回（理由）。被驳回时点「编辑重投」回到编辑器，建议先升版本再提交；同一账号同一 id + version 已有待审记录会被拒绝重复提交。

## 3. 审核员操作（market 后台）

- 入口：`https://market.mengbot.com.cn/admin/#submissions`（本地预览见 market 仓库 `docs/WORKFLOW.md`）。
- 工作台投稿卡片展示：社区版本、作者名与 https 主页、兼容宿主范围、专家 / 任务卡 / 工具 / 能力计数、manifest 摘要，并可展开 manifest 全文核对提示词与工具。
- **通过**：
  - 先按发布目标 facts 与共享契约复验 manifest（官方冒充、保留 ID、宿主不兼容等直接拒绝，投稿保持待审）；
  - 校验归属：工作台 `id` 首次通过登记归属账号，之后只接受原作者的新版本；
  - 用平台 Ed25519 私钥按现有 release 信封格式代签，写不可变文件 `<MARKET_FILES_DIR>/workbenches/<id>/<version>/<rawSha256>.json`，原子更新 `<MARKET_FILES_DIR>/workbenches/index.json`（版本必须严格递增，不写普通 `added`）；
  - 投稿记录写发布凭证并置 `approved`；重复通过同一投稿幂等；
  - 缺签名私钥 / keyId / facts 返回 `503 workbench_signing_unconfigured`，不会产生上架。
- **驳回**：填写原因（≤200 字），原因回传作者「我的投稿」。已通过的工作台投稿不能驳回。

## 4. 配置与部署（上线前）

完整的变量表、facts JSON 结构、密钥生成命令与验收步骤见 market 仓库 `docs/workbench-ugc-deployment.md`。要点：

| 位置 | 变量 | 作用 |
|---|---|---|
| market 后台 | `MARKET_WORKBENCH_SIGNING_KEY_FILE` | 平台 Ed25519 私钥（PKCS#8 PEM），默认 `/etc/mengbot/workbench-signing-key.pem` |
| market 后台 | `MARKET_WORKBENCH_KEY_ID` | 受信 keyId（`^[a-z0-9][a-z0-9._-]{0,63}$`） |
| market 后台 | `MARKET_WORKBENCH_FACTS_FILE` | 发布目标宿主版本 N 的 facts JSON；**投稿入队校验与审核代签都要用** |
| market 后台 | `MARKET_FILES_DIR` | 静态市场文件根，需可写 `workbenches/` 与 `index.json` |
| market 后台 | `MARKET_WORKBENCH_SUBMIT_TOKEN` | 桌面端投稿通道共享密钥；未配置时投稿通道 503，不影响原有功能 |
| MengBot 桌面 main 进程 | `MB_WORKBENCH_SUBMIT_TOKEN` | 与上一行相同的共享密钥 |
| MengBot 宿主 | `MB_WORKBENCH_MARKET_URL` / `MB_WORKBENCH_TRUSTED_KEYS` | 签名的市场地址与受信公钥（沿用现有配置） |

注意：`facts.appVersion` 必须是**发布目标宿主版本 N** 的真实版本，不是 market 服务版本；工具 / 能力 / 权限 / 图标白名单必须取该版本真实能力。生产私钥、facts、通道密钥由业主在受控环境生成并注入，仓库与构建产物中不包含生产密钥。

## 5. 信任与安全边界

- 审核 = 信任闸门：作者提交未签名 manifest；只有 market 后台持有平台私钥并在审核通过时签名。
- 来源判定只看**验签后的 manifest**：客户端市集对未安装条目拉取 release 并在内存验签预览，来源为 `community` 才显示社区徽标与作者；索引里的标题 / 摘要只作展示文本。
- 声明式数据：图标仅内置白名单，作者 URL 仅作展示外链且仅允许 https，宿主不会请求或加载它。
- 宿主继续执行任务强制绑定、工具白名单与每轮门控；本机草稿与市场版本均受版本不可变约束。
- 投稿通道要求受控共享密钥，并只按已验证的 Cloud 账号身份读写该账号自己的工作台投稿。

## 6. 自测

workbench-host（MengBot worktree）：

```powershell
pnpm exec tsc -b --force
pnpm exec vitest run src/components/WorkbenchEditor.test.ts src/components/WorkbenchSubmitDialog.test.ts src/components/Workbench.flow.test.ts src/components/WorkbenchMarket.flow.test.ts src/lib/workbench-catalog.test.ts src/lib/workbench-editor.test.ts src/lib/workbench-submission.test.ts src/lib/workbench-market.test.ts
```

market：

```bash
node admin/test/workbench-ugc-smoke.mjs
node admin/test/workbench-submission-smoke.mjs
node admin/test/workbench-submit-channel-smoke.mjs
node admin/test/workbench-contract-smoke.mjs
node admin/test/smoke.mjs
node admin/test/agent-smoke.mjs
node admin/test/market-v1-smoke.mjs
```

## 7. 已知限制

- 本版不做本机 JSON 导入、付费、云同步、评分评论、自定义 UI/脚本或作者自签。
- 客户端 Electron IPC 桥（`submitWorkbenchItem` / `workbenchSubmissions`）已通过类型检查与两端测试，但未在真实打包桌面端手工跑通完整往返。
- 本指南不替代生产上线：market 管理端工作台代码已部署，但生产仍需业主注入签名私钥 / keyId / facts / 受信公钥 / 投稿通道密钥后才具备投稿与代签能力，并按 market 部署文档完成真实验收。
