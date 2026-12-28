# MengBot 0.1.95-beta.3 测试版

> 测试版（beta）说明：本包为本地 Windows x64 测试安装包，未做代码签名，未把 updater 的 latest 渠道指向本预发布版本（latest 仍为 0.1.94 正式版）。
> 生效前提：客户端内置的工作台编辑器、草稿列表与投稿界面可直接使用；把投稿提交到商城需要部署端配置工作台投稿通道，审核通过代签上架需要 market 后台配置签名私钥、keyId 与发布目标 facts（见 docs/workbench-ugc.md 与 market 仓库 docs/workbench-ugc-deployment.md）。

## 本次更新：工作台 UGC（用户自建 / 自助更换 / 投稿审核上架）

### 作者：本机自建与使用
- 工作台首页新增「新建工作台」「我的投稿」入口与「我的工作台（本机自建）」草稿列表（打开 / 编辑 / 提交审核 / 两步确认删除）。
- 两栏工作台编辑器：基本信息（名称 / ID / 版本 / 兼容宿主范围 / 图标 / 作者名与可选 https 主页 / 标语）、首页 Hero、快捷分组与任务卡（增删、上下移动、指定指导专家、继承或关闭工具）、专家角色（增删/移动、角色指令）、权限 / 能力 / 工具白名单勾选；右侧实时预览。
- 实时校验：输入停顿后调用宿主校验接口，按当前宿主真实能力与目标宿主 facts 给出问题列表，可点击定位到对应区块；支持保存草稿、升补丁版本、复制 / 导出纯数据 JSON、保存并立即使用（保存成功后加入工作区并打开工作台首页）。
- 草稿保存后以 `origin: local` 进入本机工作台目录，沿用现有顶部切换器、启停开关、任务预检与每轮门控；被任务绑定过的版本锁定，改动需升版本，绑定版本不可删除。

### 投稿与审核
- 客户端「投稿工作台」对话框：步骤 1/2 展示宿主校验清单（版本、兼容范围、作者），步骤 2/2 填写商城资料（标题、摘要、分类、标签、详细说明）；「我的投稿」展示草稿 / 待审核 / 已通过（已上架 vX）/ 已驳回（附理由），驳回项可「编辑重投」。
- 桌面端经 Electron main 进程的受控投稿通道提交，Cloud token 与账号身份不暴露给渲染端；通道未配置时返回明确的未配置提示，不伪造提交。
- market 后台 `/admin/#submissions` 新增工作台投稿卡片：展示社区版本、作者与主页、兼容范围、专家/任务卡/工具/能力计数、manifest 摘要，可展开 manifest 全文；「通过」由平台代签并写入不可变 release 文件与签名市场索引（不写普通 `added` 资产），「驳回」保留原因回传作者。
- 投稿入队时即按共享契约与发布目标 facts 校验；审核通过代签时再次复验契约、归属与版本递增；重复通过幂等，冲突以明确 409 返回并保持待审。

### 市集消费侧
- 工作台市集卡片按**验签后的 manifest** 显示来源：社区条目显示绿色「社区 · 作者名」徽标（作者信息来自签名负载，不信任索引展示文案）；验签失败或无法验证时不显示社区徽标。
- 中英文案从「仅官方工作台」更新为「官方与审核通过的社区工作台」。

### 契约与共享签名
- `mengbot.workbench` 契约扩展至 formatVersion 2：仅社区来源 `source.kind: "community"`，新增 `author { name, url? }`（name ≤ 40 字，url 仅无内嵌凭据的 https）；`official-` 前缀保留；v1 官方内置保持原样，旧宿主会明确拒绝 v2。
- 纯契约校验与 Ed25519 签发 / 验签实现收口到共享模块，market 后台以同源 vendored 模块校验与代签，并用同一测试向量做跨仓一致性测试。

## 验证
- workbench-host：`pnpm exec tsc -b --force` 通过；工作台相关渲染端测试 8 个文件 109 项通过；`shared/workbench` 契约与社区签发向量 31 项、草稿存储与目录 6 项、工作台市场 e2e 15 项、原有工作台路由/策略/门控/市场相关 90 项通过（前序轮次记录）。
- market：workbench-ugc-smoke 12/12、workbench-submission-smoke 7/7、workbench-submit-channel-smoke 17/17（含 提交→待审→管理端登录→通过→代签→索引写入→我的投稿 approved 的完整路由链路，使用仅测试用向量密钥）、workbench-contract-smoke 9/9；回归 market-v1-smoke 53/53、smoke 78/78、agent-smoke 51/51。

## 下载说明
- `MengBot-0.1.95-beta.3-setup.exe`：Windows x64 安装包（未代码签名，SmartScreen 可能提示“未知发布者”）。
- `MengBot-0.1.95-beta.3-x64.zip`：Windows x64 免安装压缩包。
- `MengBot-0.1.95-beta.3-setup.exe.blockmap`、`latest.yml`：本次构建的差分更新与测试更新清单（不用于覆盖正式 latest）。
- `SHA256SUMS.txt`：本次产物的 SHA-256 校验清单。

## 已知限制 / 上线前提
- 生产签名私钥、keyId、发布目标 facts、受信公钥与投稿通道共享密钥不属于本安装包，也不会由构建过程生成；未配置前投稿/审核代签保持 fail-closed。
- market 管理端代码已提交并推送至 `EternalNight996/mengbot-market` main，并已部署到生产管理端（`market.mengbot.com.cn/admin/`，健康检查通过）；但生产尚未注入工作台签名私钥 / keyId / facts / 投稿通道密钥，工作台投稿通道当前返回 `503 workbench_submit_unconfigured`（fail-closed），注入配置并重启后才具备投稿入队与审核代签能力。
- 未在真实打包桌面端中执行 Electron IPC 端到端手工验收（组件与路由两端已分别测试）。
