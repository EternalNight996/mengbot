# 待办清单（backlog）

> 唯一事实来源：所有"说了要做但还没做"的事项记在这里，做完划掉并写明版本/提交。

## 一、等条件成熟再做

| # | 事项 | 为什么等 | 依赖 |
|---|---|---|---|
| 1 | **云服务外部对接文档站章节** | 版本未稳定、未过内测；接口形态还会变 | 内测结束 + API 形态冻结 |
| 1b | ~~公开 API 契约~~ | ✅ **已完成**：`https://api.mengbot.com.cn/openapi.json`（28 KB）与 `/openapi-oidc.json`（7.8 KB）已公网可拉（Caddy 放行） | — |
| 2 | **Gitee 多线路下载** | 需要 Gitee Release 上传与镜像同步流程 | Gitee token 已验证可用，等下载渠道定稿 |
| 3 | **mengbot-cloud 拆仓** | 要改部署脚本路径并重启 pay，需要窗口期 | 四仓方案已定（docs/repo-split-plan.md） |

### 第 1 项的具体范围（做的时候照这个来；契约暴露那半已完成）

- 在 `apps/docs`（docs.mengbot.com.cn，Fumadocs）新增「云端 API / 第三方接入」章节，中英双语：
  - 认证：OIDC（discovery→授权码）、`mbt_`/`mba_`/`mbz_` 三种凭据的用途
  - 接口清单：`/api/v1/*`（含 client/admin 权限差异）、商户接口
  - 快速开始：curl + JS 示例
  - webhook 契约：三个事件、签名格式、重试策略
  - 错误码与限流
- 把 `server/pay/openapi.cloud.json` 暴露成公网可读（如 `api.mengbot.com.cn/openapi.cloud.json`），文档站直接渲染
- Caddy 放行对应路径（现在 api 域只放 `/api/v1/*`、`/health`、`/files/*`）

## 二、被权限阻塞

| # | 事项 | 阻塞原因 | 解锁方式 |
|---|---|---|---|
| 4 | 主仓 CI 路径过滤（改 market 不跑全套桌面构建） | GitHub token 缺 `workflow` scope | 给 token 开 Workflows: Read and write |
| 5 | ③④ 两仓首次 CI 推送 | 同上（本地已提交，等权限） | 同上 |

本地待推送提交：

```
mengbot-market       61df6c4  ci: 首次加入工作流
mengbot-prompt-mall  2c06b98  ci: 首次加入工作流
```

## 三、已就绪待执行

| # | 事项 | 现状 |
|---|---|---|
| 6 | `mengbot-contracts` 建仓并发布 1.0.0 | 包已改好（`dist` 构建通过），只差建仓 + 发 GitHub Packages |
| 7 | 主仓删除已迁目录（`apps/market`、`apps/prompt-mall`） | ③④ 已建好且历史完整，等验证一轮后删 |
| 8 | `sync-client-files` 改成可选，让 ③ 能独立全量构建 | 现在 ③ 的 CI 只做语法/数据校验 |

## 五、新登记（待排期）

| # | 事项 | 需求与范围 | 状态 |
|---|---|---|---|
| 9 | **语音助手预留 GPT O4 / Claude 自助接入接口** | 用户 2026-12-28 提出：给语音助手预留 GPT O4 与 Claude 模型的接口，让用户自己填 API Key / 端点接入（应用不内置、不代管密钥）。范围：语音助手可选的对话/行动模型槽位（及可行的实时语音线路）、OpenAI 与 Anthropic 协议适配、密钥仅存本机、连通性测试、模型目录/可用性校验、与角色提示词和桌面控制的兼容、真实任务验收。 | 待排期（先做接口预留，不改默认线路） |

## 四、已完成（留档）

| 事项 | 完成 |
|---|---|
| 四仓方案 + 可见性定稿（仅客户端公开） | `5dc9475` |
| contracts 可独立发布 + CODEOWNERS | `51d8176` |
| ③ mengbot-market 建仓（私有，309 commits） | 2026-11-14 |
| ④ mengbot-prompt-mall 建仓（私有，309 commits） | 2026-11-14 |
| 商户体系 / 订阅 JSON 模板 / 后台分权 / 云端接入 | `648766d` |
