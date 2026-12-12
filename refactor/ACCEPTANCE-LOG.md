# 主管验收记录

## 2026-11-17 18:0x — 第一批交付验收

### T1（客户端 P0：B1 admin 403 误判）✅ 通过

| 项 | 实测 |
|---|---|
| 独立跑 `tsc -p tsconfig.json --noEmit` | **TSC_EXIT=0** |
| 6 个定向测试文件 | **22 passed / 0 failed**（8.48s） |
| 改动面 | 2 文件：`ApiError` 加 `rawMessage`；`lacksAdminScope` 优先读原文（仍要求 status===403） |
| 越界检查 | 只动 client-owner 作用域内文件 |

真实复现点由 client-owner 找到：`src/lib/session-ended.test.ts:25` 基线 FAIL（403 被翻译后多发一次 `/api/auth/session`），修后 PASS。

### T2（客户端 P1：剪贴板守卫）✅ 通过

| 项 | 实测 |
|---|---|
| `copy-text.guard.test.ts` | 基线 **2 failed → 2 passed** |
| 额外改动 | `CallSheet.tsx:160` 的 `navigator.clipboard?.writeText`（守卫要求，文件当时干净、属客户端作用域） |
| 判断 | 合理，不算越界 |

> 注意到一个细节：我之前的排查用 `navigator.clipboard.writeText` 精确匹配，**漏了 `navigator.clipboard?.writeText` 可选链形式**，所以报告里说 CallSheet 已修是错的。client-owner 用守卫测试兜住了这类漏网。

### T5（Web：构建统一方案）✅ 通过（文档）

产出 `refactor/WEB-BUILD-PLAN.md`（106 行）。三条关键纠正：

1. **我把 pay 的 UI 机制说错了**：不是「静态托管根」，而是 `server/pay/server.ts:69` 的 `import.meta.dirname` + 15 处模块加载期 `readFileSync` 读进内存后 `res.end(html)`。迁 `web/pay-ui/` 要改的是 Dockerfile COPY、uiDir 基准、brand-icon.ts、build-oidc-pages.mjs、5 个测试，**Caddyfile/hosts.yaml 一个字不用动**。
2. **四站点不是一套构建**：www（`node scripts/build.mjs` → dist）、market（`pnpm build` → dist/{cn,global}）、docs（`next build` → standalone）、prompt（无构建，源码即产物）。
3. **能收一条 `build:web` 但要分级**：只收 www/market/prompt，docs 单独，pay 的 oidc 生成器单独挂。

### T6（主管自查）：CODEOWNERS 顺序 bug 已修 ⚠️ 我自己的错

web-owner 报「pay 的 web glob 被 `/server/pay/ @mengbot-cloud` 覆盖」是对的，但我实测发现**更严重**：

```
`*` 写在最后一行 → 按 CODEOWNERS「最后匹配生效」规则
→ 它覆盖了前面全部 24 条规则 → 整张表实际全归 @mengbot-maintainers
```

**已修**：`*` 移到最前作 fallback，规则改为「从宽到窄」，`/server/testing/` 与 `/scripts/` 移到 `/server/` 之后，pay 的 5 条 web 规则移到最后。

归属自测：**20/20 通过**（含 `server/pay/admin.html → @mengbot-web`、`server/pay/server.ts → @mengbot-cloud`、`server/testing/cleanup.ts → @mengbot-lead`、`README.md → @mengbot-maintainers`）。

## 待用户裁决（2 项）

| # | 事项 | 事实 |
|---|---|---|
| B | `app.mengbot.com.cn` 的承载体 | `hosts.yaml` 说 unit=sites/www「Next.js 站点，SITE_BACKEND」，`Caddyfile:248` 说「有 SSR、有 Route Handler（/admin-gateway），不能 file_server」；但仓库里 `apps/www` 是**静态站**（index.html/app.js/dist，**无 package.json**）。→ 线上 Next 站代码不在本仓库，www 的构建命令在现网没有承载体 |
| C | `server/pay/totp.html`（98 行） | 零引用（`git grep` 无匹配）。删还是留 |

## 审计现状（主管每日跑）

```
改动：672 个文件 / 438 个目录
今日沟通：14 条 {task:7, handoff:3, done:4}
有沟通记录的目录：6 / 438
```

这个比例低是因为**前面 30 轮的历史改动**（`server/browser` 43、`scripts/testing` 41、`server/runtime` 34 等）都没走 relay。从今天起的新改动才在审计范围内——基线本来就高，不是今天的违规。
