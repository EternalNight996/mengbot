# ADR 0003：聚合数据面用 LiteLLM，不自研转接头

- 状态：已采纳（P1 首条链路）
- 日期：2026-11-19
- 背景：MengBot 聚合要把十几家模型厂商压成一个入口（见 reports/mengbot-aggregate/）。需要一个"转接头"：说 OpenAI 协议、能接国内各家、能重试/降级/记账。自研要半年才追上，所以先挑一个高 Star 项目接进来。

## 决策

数据面（协议转换、重试、渠道降级）用 **LiteLLM Proxy**（`ghcr.io/berriai/litellm:main-stable`），部署为独立容器，只绑回环；
控制面（谁的钱、什么价、剩多少）仍留在仓库自己的 config/usage/billing，不引入第二套账。

首期接五家（按优先级）：DeepSeek、Kimi、千问、腾讯混元、小米 MiMo —— 都是 OpenAI 兼容端点，别名统一 `mengbot-*`，模型名以 2026-11-19 官方文档为准（明细见 deploy/aggregate/litellm/README.md）。

MengBot 侧不改协议栈：用既有的 `openai-compat` 驱动 + `openaiCompat` 配置，把 `url` 指向网关 `http://127.0.0.1:4000/v1`，`key` 用网关的 `master_key`，模型名用网关别名（`mengbot-*`）。

## 备选方案

| 方案 | Star（2026-11-19） | 许可证 | 最近提交 | 结论 |
|---|---|---|---|---|
| **BerriAI/litellm** | 63,542 | MIT 主体 + 企业目录（GitHub 报 NOASSERTION） | 2026-11-19 | **选中**：协议覆盖最全、天天提交、Python 可嵌入 |
| Calcium-Ion/new-api | 52,225 | AGPL-3.0 | 2026-11-18 | 不选：改了要开源，账本/策略不能公开；只抄产品思路 |
| songquanpeng/one-api | 37,446 | MIT | 2026-01-09 | 不选：10 个月没更新 |
| maximhq/bifrost | 9,765 | Apache-2.0 | 2026-11-19 | 备选：Go 高性能，流量大了再换它当边缘 |
| Portkey-AI/gateway | 13,416 | MIT | 2026-05-25 | 不选：半年无大动静 |
| 自研转接头 | — | — | — | 不选：半年起步，且各家协议改版要持续跟 |

## 可信度依据

- GitHub 数据为 2026-11-19 现场查询（`api.github.com/repos/BerriAI/litellm`），非转述；
- 许可证：核心 MIT，仓库内 `enterprise/` 为商业授权目录 —— 我们只用核心，商业目录不碰；
- 最近提交 2026-11-19，未归档，Issue 5,311（体量大，说明使用面广，也说明上游会变）；
- 官方文档完整，Docker 镜像官方维护，配置即 YAML，无需改源码 → 与 AGPL 项目不同，不必开源我们的账本。

## 验收

`node deploy/aggregate/litellm/smoke.mjs <网关> <key>` 验网关；`node --experimental-strip-types deploy/aggregate/litellm/verify-mengbot.ts` 验产品链路（隔离验证服务器 → 网关 → 回复 + 用量）。2026-11-19 本机用假上游实测通过：`state=completed`、`reply=mock-reply`、`usage={input:9,output:5,turns:1}`。

## 后果

- 新增 `deploy/aggregate/litellm/`（compose + 配置 + 冒烟脚本），不改动现有数据面代码；
- MengBot 侧只是多一个"OpenAI 兼容"入口，模型列表由网关 `/v1/models` 动态给出；
- per-user 预算/虚拟钥匙需要 Postgres（LiteLLM 的 `store_model_in_db`），P2 再接，P1 只用 master_key；
- 风险：上游配置项随版本变（pin `main-stable` 或具体 tag）；网关成为单点 → 主备两份 + 健康检查；
- 计费口径：网关只做路由，价格与扣费仍以仓库 `server/config.ts` + 用量账本为准，避免"两本账"。

## 参考

- https://github.com/BerriAI/litellm
- deploy/aggregate/litellm/README.md
- reports/mengbot-aggregate/MengBot-聚合-大白话版.md
