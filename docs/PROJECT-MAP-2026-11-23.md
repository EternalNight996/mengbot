# PROJECT-MAP 2026-11-23

> MengBot 产品与平台部项目分组与隔离规则。生效日期 2026-11-23。

## 仓库与根目录

| 仓库 | 路径 | 当前分支 |
|---|---|---|
| 客户端/主仓库 | `F:\MengBotJob\mengbot\mengbot` | `release/v0.1.0` |
| APIKey 独立仓 | `F:\MengBotJob\mengbot-apikey` | `main` |

## 分组与代码范围

| 组 | 负责人 | 仓库 | 可写目录 |
|---|---|---|---|
| 客户端组 | 产品经理（主管）+ 客户端与发版 | mengbot | `src/`、`electron/`、`public/` |
| 服务端组 | MengBot 后端架构师 | mengbot | `server/`、`apps/www/`、`deploy/`、`cloudflare/` |
| APIKey 组 | MengBot APIKey 负责人 | mengbot-apikey | 全仓 |
| 质量组 | MengBot QA | mengbot（只读） | 仅写 `reports/` |

## 共享文件（归客户端组，服务端组不得直接改）

- `src/locales/*.json`
- `src/state/store.tsx`
- `shared/`

服务端组若需改动以上共享文件，须先在 `docs/` 立契约，由客户端组执行改动。

## 跨组接口契约

- 一律先写 `docs/` 契约，再实现。
- 本轮关键契约：
  - **P0 run registry**：服务端组提供「真实存活 run 为唯一真源」的接口（状态 + 当前任务 + 心跳/超时回收），客户端组消费；P1 指挥中心同源。
  - **P0-c 订阅套餐目录**：服务端组提供单一套餐数据源接口（≥3 档：价格/权益/周期），客户端组读取，不写死第二份；与 APIKey 组捆绑售卖口径对齐。

## 环境铁律

- 用户正在运行的 MengBot 客户端不重启、不杀掉；UI 验证另起 dev 实例、另用端口。
- 工作区已有 157 个已暂存改动，属用户现状：禁止 `git reset` / `checkout` / `stash` / `clean` / `rebase` / 切分支；不提交不属于本组的文件。
- 不伪造验证；没跑通就如实记录卡点。

## 本轮交付顺序

P0 → P0-b → P0-c → P1 群组 → P1 指挥中心 → P1 热更新（仅方案）→ 部门分组。
