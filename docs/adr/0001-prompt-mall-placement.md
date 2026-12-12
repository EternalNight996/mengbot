# ADR 0001：提示词商城放在 apps/prompt-mall，不进 apps/market

- 状态：已采纳（2026-11-13）
- 决策人：YG / MengBot

## 背景

提示词商城需要：作品展示、云端注册登录、用户投稿（文件上传）、管理端审核、审核实时推送。
`apps/market` 是资产中枢：构建期把技能/应用/MCP/团队模板抽成静态 HTML + JSON，由 Caddy 直出，无服务端与数据库。

## 决策

1. 商城作为独立 app：`apps/prompt-mall`，加入 pnpm workspace，独立构建与部署。
2. 域名 `prompt.mengbot.com.cn`，与 `market.mengbot.com.cn` 并列。
3. `apps/market` 只加导航与页脚入口（一行链接），不引入后端代码。
4. 商城自带账号，预留与 MengBot 账号体系的兼容扩展点（见 docs/prompt-mall.md「账号演进」）。

## 备选方案与放弃原因

| 方案 | 放弃原因 |
| --- | --- |
| 塞进 apps/market 作为子路径 | market 是纯静态中枢，会引入常驻进程与写入型存储，破坏「可整套重建」的发布链路 |
| 做成静态页（投稿走 GitHub PR） | 没有审核后台与实时推送，投稿门槛高，且与「管理端审核」需求冲突 |
| 独立仓库、不进 monorepo | 版本与部署分散，违背「复用优先、改动同步」的仓库规矩 |

## 影响

- 新增 workspace 成员，`pnpm install` 会多识别一个包（无依赖，不增安装体积）。
- market 的构建产物多一条导航链接，需下次 `pnpm --filter @mengbot/market build` 生效。
- 部署多一个 systemd 单元与一个 Caddy 站点块，互不影响。
