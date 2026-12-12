# 团队架构：方案设计 + 评分 + 骨架 + 分工

> 2026-11-17 16:2x · 评分依据全部来自实测（端级耦合矩阵 `refactor/out/side-matrix.json`）

## 1. 先给结论

| 方案 | 分数 | 一句话 |
|---|---|---|
| **P3+（推荐）** | **85** | 三端 + 主管，**先把反向依赖清掉**再分工 |
| P2 | 77 | 三端 + 主管 + 契约官（多一个角色治共享层） |
| P1（你的原方案） | 61 | 三端 + 主管，共享层无人认领 |

## 2. 实测：三端到底有多独立

| 端 | 脚本文件 | 干的事情 |
|---|---|---|
| 服务端 | 2,712 | `server/` + `cloudflare/` + `deploy/` |
| 客户端 | 2,353 | `electron/` + `companion/` + `connector/` + `src/` |
| Web | 60 + pay 的 19 个 UI | `apps/*` + `server/pay/*.html|*-admin.js` |
| 共享 | 215 | `shared/` + `packages/contracts` |
| 工具 | 306 | `scripts/` + `refactor/` |

**跨端依赖实测：**

```
server → shared   982        client → shared   570      →  任何 → shared 合计 1,578
server → tools    293        tools → server    236      →  工具层与三端双向耦合
tools → client    191
server → client    99   ← 关键问题：服务端反向依赖客户端 56 个文件
client → server     9
web ↔ server        0   ← Web 与任何一端都零依赖
client ↔ web        0
```

**三条硬结论：**

1. **Web 前端最独立**（零跨端 TS 依赖，只吃 `shared`）→ 最适合第一个交给外人干；
2. **`shared/` 是绝对中心**（1,578 次引用）→ 必须有独立治理，不能塞给任何一端；
3. **服务端反向依赖客户端 99 处 / 56 个文件** → 这是分工前必须清掉的结构债，否则“服务端 owner”得进客户端目录改东西。

`server → client` 的具体目标（前几名）：

| 次数 | 目标文件 | 性质 |
|---|---|---|
| 9 | `electron/cloud-send-parts.mjs` | 纯协议/纯函数 |
| 9 | `electron/computer-sharing.mjs` | 纯逻辑 |
| 6 | `src/lib/composer-attachments.ts` | 纯工具 |
| 5 | `electron/device-link-protocol.mjs` | 协议常量 |
| 5 | `electron/cloud-sync-rules.mjs` | 规则表 |

**这些都是纯逻辑，本该在 `shared/`，不该在客户端目录。**

## 3. 三个方案与评分

权重与依据：**边界清晰度 25 / 并行度 20 / 契约冲突面 20 / 验收可判定 15 / 落地成本 10 / 风险 10**

| 维度 | P1 三端+主管 | P2 +契约官 | **P3+ 清反向依赖** |
|---|---|---|---|
| 边界清晰度（25） | **14**：`shared`+`tools` 无主，`server/pay` 混合 | **20**：契约官兜住共享层 | **24**：反向依赖清零 + 契约官 |
| 并行度（20） | **14**：三端可开工，但共享层改动互相等 | **16** | **17** |
| 契约冲突面（20） | **8**：1,578 次引用无人认领 | **15**：单人口径统一 | **16**：口径统一 + 调用点减少 |
| 验收可判定（15） | **11**：三端能各跑，但共享层改动无门 | **13** | **14** |
| 落地成本（10） | **9**：半天 | **6**：多一人协调 | **5**：需先迁 56 个文件 |
| 风险（10） | **5**：AI 越界改共享层无人拦 | **7** | **8** |
| **合计** | **61** | **77** | **85** |

**P1 的致命点**：`shared/` 1,578 次引用没有主人。三个 AI 谁都能改，谁改都可能静默打断另外两端——
这正是你说的“私下约定打破架构”最容易发生的地方。

## 4. 推荐方案 P3+：骨架

```
                    主管（产品设计 / 架构审批 / 最终验收）
                     ├─ 直接汇报：你
                     ├─ 兼任契约官（shared/ + contracts/ 唯一改动权）
                     └─ 日跑 audit：谁改了什么 & 有没有对应沟通记录
                              │
        ┌─────────────────────┼─────────────────────┐
   客户端 owner           服务端 owner           Web 前端 owner
   electron/ 358        server/** 2,712        apps/* 4 站点
   companion/ 45        （除 pay 的 19 个 UI）  + server/pay 19 个 UI
   connector/           cloudflare/ 38         （7,587 行）
   src/ 1,769           deploy/**
                              │
        ┌─────────────────────┴─────────────────────┐
        │            共享层（只读，主管批才能改）      │
        │  shared/ 215  ·  packages/contracts       │
        │  server/testing 76  ·  scripts/ 306       │
        └───────────────────────────────────────────┘
                     ↑ 第一阶段先做：把 server 复用的
                       56 个客户端纯逻辑文件上移到 shared/
```

## 5. 分工表（可直接执行）

| 角色 | 写作用域（CODEOWNERS） | 自己的验收命令 | 交付物 | 禁止 |
|---|---|---|---|---|
| **主管** | `shared/` `packages/contracts/` `server/testing/` `scripts/` `deploy/edge/Caddyfile` | 全量 `verify-all` + `contract-offline` + `audit` | 契约变更、验收报告、排期 | 长期占业务目录 |
| **客户端 owner** | `electron/` `companion/` `connector/` `src/` | `tsc` + `vitest run src electron companion connector` + `electron/*.node-test.mjs` | 客户端版本、桌面/伴侣/连接器 | 改 `shared/`、改服务端 API |
| **服务端 owner** | `server/**`（除 `*.html`/`*-admin.js`/`oidc-pages.ts`）、`cloudflare/**`、`deploy/**` | `node refactor/verify-all.mjs --repo mengbot` | 服务端版本、D1 迁移、部署 | 改 `apps/`、`src/` |
| **Web owner** | `apps/www` `apps/market` `apps/prompt-mall` `apps/docs`、`server/pay/*.html`、`server/pay/*-admin.js`、`server/pay/oidc-pages.ts` | 各站点 build + `scripts/testing/*.ui.e2e.test.ts` | 四站点 + 账号/支付/管理台 UI | 改服务端 TS 逻辑 |

### 每人的第一条任务（用来验证分工能不能跑起来）

| 角色 | 首任务 | 为什么是它 |
|---|---|---|
| 服务端 owner | 继续搬 `server/` 顶层剩余 **495 个文件**收进子域目录 | 纯机械、可验证、正好清掉“平铺 1,370 个文件” |
| 客户端 owner | 解 **`src/` → `electron/` 148 处**直接依赖 | 客户端内部自己的债，别人帮不了 |
| Web owner | 把 `apps/*` 四站点 + pay 的 19 个 UI 纳入统一构建 | 现在是两套构建（Next/静态/Node） |
| 主管 | ① 迁 56 个共享逻辑到 `shared/`；② 补 CODEOWNERS；③ 接 CI | 三件事都不许下放，因为都改边界 |

## 6. 沟通与审计（你要求的“中转站”）

```
POST /messages {from,to,kind,task,body}   → relay/messages.jsonl（纯文本，你可 grep/备份）
GET  /messages?since=<id>                 增量拉取
GET  /board                               看板（谁在做什么）
GET  /                                    网页，你实时看
```

**三条强制规矩：**
1. 新工作必须先上板（含验收标准），否则不算开工；
2. 交接必须双签（`handoff` + `ack`）；
3. 主管每日 `node relay/audit.mjs`：对比“今天改了哪些目录”与“看板有无对应条目”，对不上即告警。

## 7. 落地五步（我今天能做完前四步，约 3 小时）

| # | 动作 | 谁 | 代价 |
|---|---|---|---|
| 1 | 搭 relay（HTTP + 网页 + JSONL + audit） | 我 | 1 小时 |
| 2 | 迁 56 个共享逻辑 `electron/`→`shared/`（清反向依赖） | 我 | 1 小时（有 move-modules 工具，已验证 3 批） |
| 3 | 补 CODEOWNERS：三端 + 共享层 + pay 文件级 glob | 我（你批） | 15 分钟 |
| 4 | `verify-all`/`arch-guard` 接进 `ci.yml` + `run-tests.mjs --domain` | 我（你批） | 40 分钟 |
| 5 | 三个 owner 各接首任务 | AI | 2–3 天 |

## 8. 风险与对策

| 风险 | 对策 |
|---|---|
| 主管成为瓶颈（共享层所有改动都要过他） | 契约窗口固定（每天一次），其余时间只读；改共享层走模板化提案 |
| AI 越界改别人的目录 | CODEOWNERS + `arch-guard` 加一条“跨端 import 白名单”，越界即 CI 红 |
| 静默失败（如 `bundle-server.mjs` 入口清单） | 打包测试纳入每端验收门 |
| Web 前端只有 60 个文件，活太少 | 把 pay 的 19 个 UI（7,587 行）明确划进来，工作量才平衡 |
