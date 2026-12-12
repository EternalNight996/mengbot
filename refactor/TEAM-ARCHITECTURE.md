# 团队架构设计（客户端 / 服务端 / Web + 主管）

> 2026-11-17 · 基于本仓实测（5,858 文件 / 2,497 对跨域依赖 / 14 host / CODEOWNERS 现状）

## 0. 先回答你的问题：做完，还是重估？

**先做团队架构，剩下的目录收拢不要现在做完。**

理由很实在：目录收拢（剩 495 个文件）是纯机械活，正好可以当作**服务端 owner 的第一个任务**——
用它来验证「分工是否真的可并行」。如果现在由我一个人做完了，团队架构落地时反而要按新分工重排一遍。
半天的架构落地 + 一个真实任务试跑，比多搬 200 个文件有价值。

## 1. 你的方案里做对的三件事

| # | 判断 | 为什么对 |
|---|---|---|
| 1 | 按**交付物**切三端（客户端 / 服务端 / Web） | 与仓库实际所有权基本对齐：`electron+companion+connector` / `server+cloudflare` / `apps/*` |
| 2 | 每个 owner 一名专职，**不交叉** | 实测证明交叉成本极高：`shared/` 被引 **1,572** 次，一人动全体疼 |
| 3 | 通信必须**留痕且你可查看** | AI 并行最大的坑不是代码冲突，是“私下约定”。可见的沟通通道是唯一解 |

## 2. 要改的四处（都有实测依据）

### 2.1 Web 前端的范围必须包含服务端目录里的页面资产

实测：`admin.mengbot.com.cn` 的 unit 是 `cloud/gateway`（pay 服务），而 admin 页面的代码在：

```
server/pay/admin.html        server/pay/admin-auth.ts
server/pay/account.html      server/pay/admin-inbox.ts
server/pay/*-admin.js        server/pay/admin-roles.ts
```

同理 `accounts.mengbot.com.cn` → `cloud/control-plane`（Cloudflare Worker），登录页代码在 `cloudflare/` 下。

**→ 若按「目录」分给服务端 owner，Web 前端就没有 admin 和登录页可管。** 两种解法：

| 解法 | 做法 | 代价 |
|---|---|---|
| 短期（推荐先做） | CODEOWNERS 用**文件级 glob**：`/server/pay/*.html`、`/server/pay/*-admin.js`、`/cloudflare/control-plane/web/**` 归 Web owner | 15 分钟 |
| 中期 | 物理迁移到 `apps/admin/`、`apps/accounts/`，pay 只做静态托管 | 2–3 天（要改托管路径 + 部署） |

### 2.2 共享层不能塞给任何一个人

| 共享物 | 被引用 | 若归某人 | 后果 |
|---|---|---|---|
| `shared/` | **1,572** | 客户端 owner 独占 | 服务端和 Web 每次要类型都得求人 |
| `packages/contracts/` | 三方 | 同上 | CODEOWNERS 已注明「发版需三方同步」，说明它天然是三方的 |
| `server/testing/` | 875 | 服务端 owner 独占 | 另两方的测试会被人卡住 |
| `scripts/` | 298 | 任何一人 | 构建脚本一改全局 |

**→ 这四样定义为「共享层」，规则：任何人都能读，改动走「契约提案 → 主管批 → 指定一人执行」。**

### 2.3 「禁止私自下线沟通」只能靠审计，不能靠技术禁止

AI 之间没有技术手段能阻止它绕开通道（它只要能写文件就能写笔记）。可行的是**让绕过必然被发现**：

1. 所有任务必须在**看板**上（有 owner、有验收标准）；
2. 所有交接必须写 **handoff 记录**（谁 → 谁、交了什么、对方确认）；
3. 主管每天跑一次**审计**：对比「当天改了哪些目录」与「看板/消息里有没有对应条目」，对不上的列为异常。

### 2.4 客户端里的 iOS/Android 目前没有原生工程

实测：客户端侧只有 `electron/`(358 文件)、`companion/`(45 文件, Node 伴侣)、`connector/`(独立包)。
**没有 iOS/Android 原生代码。** 如果目标是原生 App，那是新工程，不是「维护」——要先立项。

## 3. 修正后的架构

```
                    主管（产品设计 / 架构审批 / 验收）
                     ├─ 直接汇报人：你
                     └─ 每日：审计沟通 + 合并验收 + 契约审批
                              │
        ┌─────────────────────┼─────────────────────┐
        │                     │                     │
  客户端 owner          服务端 owner          Web 前端 owner
  electron/ 358        server/** 2,682        apps/www 官网
  companion/ 45         （除 pay 的 web 资产） apps/market 应用商城
  connector/            cloudflare/ 34        apps/prompt-mall 开箱城
  src/ 1,769            deploy/**              apps/docs 文档
                        refactor/**            server/pay/*.html（短期）
                                               cloudflare/control-plane 页面
        └────────── 共享层（只读，改需审批）──────────┘
             shared/ 1,572 · packages/contracts · server/testing 875 · scripts/
```

## 4. 每个人的边界与验收（可直接执行）

| 角色 | 写作用域 | 自己的验收门 | 禁止 |
|---|---|---|---|
| **客户端** | `electron/`, `companion/`, `connector/`, `src/` | `tsc` + `vitest run src electron companion connector` + `electron/*.node-test.mjs` | 改 `shared/`、服务端接口 |
| **服务端** | `server/**`（除 pay web 资产）、`cloudflare/**`、`deploy/**` | `node refactor/verify-all.mjs --repo mengbot` + `vitest run server` | 改 `apps/`、`src/` |
| **Web 前端** | `apps/**`、`server/pay/*.html`、`cloudflare/control-plane` 页面 | 各站点 `build` + 站点 e2e（`scripts/testing/*.ui.e2e`） | 改服务端 TS 逻辑 |
| **主管** | 全仓（只做审批与合并） | 全量 `verify-all` + 网关契约 + 审计报告 | 不长期占写作用域 |

## 5. 通信机制（你要的「中转站」）

### 5.1 通道

```
POST /messages {from, to, kind, task, body}   → 落盘 messages.jsonl + 返回 id
GET  /messages?since=<id>                     → 增量拉取
GET  /board                                   → 任务看板（谁在做什么）
GET  /                                        → 网页，你能实时看
```

实现：一个 Node HTTP 服务（无依赖、单文件），消息存 `relay/messages.jsonl`（**纯文本，你能直接读、能 grep、能备份**）。
三端 owner 只能通过它沟通；主管是唯一能直接 @ 任意人的人。

### 5.2 强制留痕的三条规矩

| 规矩 | 落地 |
|---|---|
| 任务必须上板 | 每条新工作先 `POST /messages kind=task`，含验收标准 |
| 交接必须双签 | 交出方 `kind=handoff`，接手方 `kind=ack`，缺一不算交接 |
| 每日审计 | 主管跑 `node relay/audit.mjs`：列出「改了但没登记」的目录 |

## 6. 冲突点清单（谁碰谁流血）

| # | 冲突点 | 实测 | 规则 |
|---|---|---|---|
| 1 | `shared/` | 被引 1,572 | 只加不改；改已有成员 → 契约提案 |
| 2 | `packages/contracts/` | 三方同步 | 版本号 + 三方各跑一次验收 |
| 3 | `server/pay/*.html` | Web 与服务的物理交叉 | 短期文件级归属，中期迁 `apps/admin/` |
| 4 | `src/` → `electron/` | 148 处直接依赖 | 客户端 owner 内部先解耦，别甩给别人 |
| 5 | `scripts/bundle-server.mjs` | 按路径列打包入口 | 任何搬迁必须先通知，否则打包静默失败 |
| 6 | `server/runtime/state.ts` | 48 字段全局状态 | 增删字段 → 主管批 |
| 7 | `refactor/hosts.yaml` | 14 host / 41 route 唯一源 | 改网关只改这里，改完跑离线契约 |

## 7. 落地顺序（我的建议）

| # | 动作 | 谁 | 代价 |
|---|---|---|---|
| 1 | 搭 relay 服务（HTTP + 网页 + JSONL + 审计脚本） | 我 | 1 小时 |
| 2 | 补 CODEOWNERS：`/server/**` 三层归属 + 共享层 + pay 页面 glob | 我（你批） | 15 分钟 |
| 3 | 把 `verify-all` + `arch-guard` 接进 `ci.yml` | 我（你批） | 10 分钟 |
| 4 | 给 `run-tests.mjs` 加 `--domain`，三端各自一条命令 | 我 | 30 分钟 |
| 5 | **服务端 owner 接手「剩余 495 个顶层文件收目录」** 作为试跑任务 | AI | 2–3 天 |
| 6 | 客户端 owner 解 `src/ → electron/` 148 处耦合 | AI | 1–2 天 |
| 7 | Web 前端 owner 把 `apps/*` 四站点纳入统一构建 | AI | 1–2 天 |

## 8. 一句话评价你的方案

**方向对，边界要动三处：把 admin/登录页划给 Web（现在物理在服务端目录里）、共享层独立出来、
iOS/Android 当新立项而不是维护项。** 通信用可查看的中转站 + 每日审计，是这套架构里最关键的一根梁——
AI 之间不会因为技术冲突翻车，只会因为私下约定翻车。

## 9. `accounts` 到底归谁（补充）

`accounts.mengbot.com.cn` **不是一个“站点项目”，而是一条跨三端的链路**。实测构成：

| 组成 | 位置 | 规模 | 归属 |
|---|---|---|---|
| 认证 API（Better Auth）+ Tunnel 管理 + 推送 + HighLevel | `cloudflare/control-plane/src/` | 38 文件 / 12458 行（含测试） | **服务端** |
| D1 数据库 schema | `cloudflare/control-plane/migrations/` | 11 个 SQL 迁移 | **服务端** |
| 边缘回退代理 | `deploy/edge/Caddyfile`（*:  proxy → baidu_api） | 1 条 route | 服务端（网关） |
| 账号/支付/OIDC/管理台 UI | `server/pay/` 下的 19 个文件 | **7587 行**（见下表） | **Web 前端**（文件级） |
| 登录交互与令牌换取 | `src/` + `electron/control-plane-client.mjs` | — | **客户端** |

关键事实：

1. **control-plane 里 0 个 HTML/CSS** —— 它是纯 API Worker，不含登录页。登录界面实际在**客户端（Electron 渲染层）**里。
2. 边缘 Caddy 对 accounts 只有一条**回退**路由（真正服务由 Cloudflare custom domain 直接指向 Worker）。
3. Web 侧的账号/支付/管理 UI **全部在 `server/pay/` 里**，共 19 个文件 / 7587 行：
   - `admin.html` 2751 行
   - `account.html` 1303 行
   - `subscribe.html` 915 行
   - `buy.html` 557 行
   - `pricing.html` 492 行
   - `users-admin.js` 370 行
   - `site-admin.js` 294 行
   - `market-admin.js` 164 行
   - `register.html` 153 行
   - `merchant.html` 148 行
   - `device.html` 123 行
   - `totp.html` 99 行
   - `api-admin.js` 58 行
   - `oidc-login.html` 40 行
   - `oidc-authorize.html` 38 行
   - `brand-icon.ts` 25 行
   - `oidc-success.html` 24 行
   - `oidc-pages.ts` 19 行
   - `oidc-device-confirm.html` 14 行
4. `apps/prompt-mall` 通过 OIDC 接 accounts（`server/lib/oidc.mjs`），`server/pay/oidc.ts` 也接——**Web 与 pay 都消费 accounts 的认证契约**。

### 因此 accounts 的边界规则

```
服务端 owner     cloudflare/control-plane/**            （API + D1 + migrations）
                 deploy/edge/Caddyfile 里的 accounts 段  （回退代理）
Web owner        server/pay/*.html + *-admin.js + oidc-pages.ts （账号/支付/OIDC/管理台 UI）
                 server/pay/*.js 里的账号页脚本
客户端 owner     src/ 的登录流程 + electron/control-plane-client.mjs
共享层           accounts 的 API 契约（docs/openapi/mengbot-cloud-api.yaml）
                 ↓ 改它等于改三端，走契约审批
```

**如果按“站点”把 accounts 整块分给某一个人，三端都会打架**：
服务端要改 D1 迁移、Web 要改账号页、客户端要改登录交互，谁都得进同一个目录。
按上面的“层”切，每人在自己那条线上独立。

### 还有一个隐藏负担

`control-plane/test/managed-endpoints.test.ts` **3,623 行**（比源码 `endpoints.ts` 1,448 行还大一倍），
`test/control-plane.test.ts` 1,009 行。这是服务端 owner 的真实维护成本，排期时要算进去。
