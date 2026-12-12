# 客户端 Bug 核实与最优解（对 upstream 报告的复核）

> 2026-11-17 17:3x · 逐条读**当前工作树**代码核实，不采信报告结论
> 报告：`reports/UPSTREAM-COMPARISON-2026-11-17.md`（77 行，A 16 / B 2 / C 9）

## 0. 一句话结论

**报告已经过期。** 客户端 8 条里：**5 条已被并行改动修好、1 条误报、1 条降级，只剩 2 条真问题**（B1 判断逻辑、C4 剪贴板）。
按报告直接开工，会白做 5–7 条。

## 1. 逐条核实（客户端相关 8 条）

| 报告条目 | 核实结果 | 证据 |
|---|---|---|
| **C1 EngineCard 条件 Hook（报告称“致命”）** | ❌ **误报** | `EngineLibrary.tsx` 里 `EngineCard` 只有 1 个 Hook（L35 `useDisabledEngines`），`if (bare) return` 在 L37——在该 Hook 之后。L129/130/132 的 3 个 Hook 属于**另一个组件** `RefreshEngines`（L128 起）。组件内提前返回在所有 Hook 之后，不违规 |
| **C2 VoiceNoteBubble 条件 Hook** | ⚠️ **降级为“规范债”** | `useStoreIfAny()`（L24-31）在 `try { return useStore() } catch {}` 里调 Hook，违反 Hooks 规则，但已加 `oxlint-disable` + 注释说明“每次渲染都调用”；组件内 `if (!url) return null` 在 L68，位于全部 9 个 Hook 之后 ✓ |
| **C3 CallSheet 直接写剪贴板** | ✅ **已修** | 全仓 `navigator.clipboard.writeText` 只剩两处：`src/lib/copy-text.ts:23`（helper 本身，合规）与 `UnlockSettingsCard.tsx:55` |
| **C4 UnlockSettingsCard 直接写剪贴板** | 🔴 **真** | `UnlockSettingsCard.tsx:55 await navigator.clipboard.writeText(text)`；且有守卫测试 `src/lib/copy-text.guard.test.ts` 正在报警（前端测试里它就是红的） |
| **C8 手机 back() 深链退出整站** | ✅ **已修** | `use-mobile-route.ts` 现在有 `pushed` 计数器 + popstate 归零（L21 注释：“A popstate means the browser took an entry back”） |
| **A13 PostizCard 无请求代次** | ✅ **已修** | `PostizCard.tsx:67 const generation = ++loadGeneration.current` + `current()` 守卫（L68/71/77/81） |
| **A14 CloudAddDialog 倒计时 effect 缺依赖** | ✅ **已修** | `CloudAddDialog.tsx:227` 注释“`now` and `tick` are the only things that should re-arm it”，依赖已收敛 |
| **B1 admin 权限拒绝被误判为会话失效** | 🔴 **真，且影响判断不止文案** | 见下节 |

> 那 5 条“已修”正是那 19 处**并行改动**动过的文件（`PostizCard` / `CloudAddDialog` / `VoiceNoteBubble` / `use-mobile-route` / `lazy-screens`）。
> **说明另一个会话已经在修客户端 bug**——这与分工冲突，见第 4 节。

## 2. B1 为什么是真问题（最该修的一条）

链路是这样的：

```
服务端返回: "forbidden: this session lacks the admin scope"
  ↓ src/state/api.ts:51   const message = apiErrorCopy(raw)
  ↓ src/lib/api-error-copy.ts:14  规则 /^forbidden: this session lacks the (.+) scope/i 命中
  ↓ 翻译成  api.error.missingScope = "This sign-in lacks the {scope} permission."
  ↓ src/lib/admin-scope.ts:3   error.message.includes("lacks the admin scope")  → 永远 false
```

后果**不是文案错，是逻辑错**：

| 受影响处 | 后果 |
|---|---|
| `api.ts:53` `res.status === 403 && !lacksAdminScope(refused)` | admin 权限拒绝被当成“会话失效”→ 触发 `noteRefusedRequest()`，可能误报登录过期 |
| `admin-scope.ts:unlessRefused()` | “被拒后不再请求”失效 → 每个隐藏页面都会重复打 403 |
| `PluginsPanel.tsx`（2 处） | 同上 |

### 最小修法（不碰服务端）

`ApiError` 加一个原文槽，判断永远读原文，显示继续用译文：

```ts
// src/state/api.ts:9  —— 类上多一个字段
export class ApiError extends Error {
  readonly status: number;
  readonly body?: Record<string, unknown>;
  /** 服务端原文：判断用（apiErrorCopy 之后 message 已是译文，不能再拿它做匹配）。 */
  readonly rawMessage?: string;
  constructor(message: string, status: number, body?: Record<string, unknown>, rawMessage?: string) {
    super(message); this.name = "ApiError"; this.status = status; this.body = body; this.rawMessage = rawMessage;
  }
}

// src/state/api.ts:51-52
const message = apiErrorCopy(raw);
const refused = new ApiError(message, res.status, body, raw);   // ← 多传一个原文
```

```ts
// src/lib/admin-scope.ts:3  —— 判断读原文
export function lacksAdminScope(cause: unknown): boolean {
  const error = Object(cause) as { status?: unknown; message?: unknown; rawMessage?: unknown };
  const text = typeof error.rawMessage === "string" ? error.rawMessage : error.message;
  return error.status === 403 && typeof text === "string" && text.includes("lacks the admin scope");
}
```

**改动面**：2 个文件、约 8 行。**不动服务端**，不改任何文案。

## 3. C4 是最便宜的一条

```ts
// src/components/UnlockSettingsCard.tsx:55
- await navigator.clipboard.writeText(text);
+ await copyText(text);          // import { copyText } from "@/lib/copy-text"
```

改 1 行，守卫测试 `copy-text.guard.test.ts` 立刻转绿。

## 4. 分工冲突：这批文件现在不归我动

| 事实 | 含义 |
|---|---|
| `PostizCard` / `CloudAddDialog` / `VoiceNoteBubble` / `EngineLibrary` / `lazy-screens` / `use-mobile-route` 都是 `M` 状态 | 另一个会话正在改这些文件 |
| 那 5 条“已修”正是这些文件 | 对方已经在修同一批 bug |
| 按 P3+ 分工，客户端目录属 **客户端 owner** | 我改 = 越界，违反刚立的 CODEOWNERS |

**所以我不动手，只给方案。** 这也符合你说的“我来决定是否改动”。

## 5. 最优解：三批 + 一个流程修正

| 批次 | 内容 | 改动面 | 风险 | 验证 |
|---|---|---|---|---|
| **P0** | B1：`ApiError.rawMessage` + `lacksAdminScope` 读原文 | 2 文件 / 8 行 | 低 | `tsc -p tsconfig.json` + `api-error-copy.test.ts` + `admin-scope` 相关 |
| **P1** | C4：`UnlockSettingsCard` 改用 `copyText()` | 1 文件 / 2 行 | 极低 | `copy-text.guard.test.ts` 转绿 |
| **P2** | C2：`useStoreIfAny` 改成 context 默认值（去掉 try/catch Hook） | 1 文件 / ~10 行 | 中 | `VoiceNoteBubble.transcript.test.ts` + 该组件 dom 测试 |
| **P3** | 报告加“当前状态”列（把这份核实结果写回 `reports/`） | 文档 | 零 | 人工审阅 |

**顺序理由**：P0 修的是判断逻辑（会误报会话失效），P1 是合规且一分钟的事，P2 是规范债（有防护、不紧急），P3 防止下一个 AI 白做。

**不建议做的**：C1（误报）、C3/C8/A13/A14（已修）。

## 6. 如果要我动手，需要你定两件事

1. **谁改**：我改（越过客户端 owner 边界），还是让当前在改 `src/` 的那个会话顺手做 P0+P1？
2. **要不要先提交**：现在 `src/` 有 19 处未提交改动 + 2 个未跟踪测试文件。在这上面改 B1，会和对方的工作缠在一起，出问题不好二分定位。

我的建议：**先让对方把手上的客户端改动提交掉**，再单独一个 commit 做 P0+P1（2 个文件 10 行），这样历史干净、可回滚。
