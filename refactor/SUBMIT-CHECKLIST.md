# 提交检查清单（血泪版）

> 来源：2026-11-17 我提交 `4262286` 时把别人正在改的半成品一起收进去了，导致 **HEAD 单独 checkout 编译失败**（`TS2305: no exported member 'useStoreOrNull'`）。
> 已由 `b43929b` 修复。以下是此后必须照做的流程。

## 为什么工作区绿不代表 HEAD 绿

```
工作区 = HEAD + 未提交改动
  ↑ 别人（或你）正在改但还没提交的文件，会掩盖 HEAD 的缺失
```

我当时执行的是：`tsc -p tsconfig.json` → `CLIENT_TSC=0` ✅
但那一刻工作区里有未提交的 `src/state/store.tsx`（含 `useStoreOrNull` 导出），
而 HEAD 里没有它 —— 所以**我验证的是「工作区」，不是「即将成为 HEAD 的东西」**。

## 正确的提交流程（五步）

```bash
# 1) 确认要提交哪些文件（排除别人正在改的）
git status --porcelain

# 2) 暂存，然后**把剩余未提交的全部收起来**
git add -A -- <目录或文件列表>
git stash push -u -m verify-head-temp      # 含未跟踪文件

# 3) 此刻工作区 == git add 之后的状态，验证它
pnpm exec tsc -p tsconfig.json --noEmit        # 必须 0
pnpm exec tsc -p tsconfig.server.json --noEmit # 必须 0

# 4) 提交
git commit -m "..."

# 5) 恢复别人的在途改动
git stash pop
```

**关键在第 2 步**：`git stash -u` 之前先 `git add`，这样 stash 收起的是「未暂存」部分，
暂存区里要提交的内容留在工作树里 —— 于是第 3 步验证的正是「提交后会变成 HEAD 的内容」。

## 提交后必做（30 秒）

```bash
git status --porcelain        # 确认只剩「别人在途」与「刻意不提交」的
pnpm exec tsc -p tsconfig.json --noEmit && pnpm exec tsc -p tsconfig.server.json --noEmit
```

如果提交后工作区仍残留大量未提交改动，这一步验证的**不是 HEAD** —— 要么先 stash，要么承认没验证。

## 这次的三个附加教训

| # | 教训 |
|---|---|
| 1 | **不要在有他人在途改动时提交同一批文件**。我把 `VoiceNoteBubble.tsx` 提交了，而它依赖的 `store.tsx` 还在别人工作区 → 半提交 |
| 2 | **提交前问一句「这些文件是否互相依赖且都已暂存」**。跨文件的新增依赖（A import B 的新导出）必须同 commit |
| 3 | **队友报告「HEAD 红了」时先复现再修**：`git stash -u` 后跑 tsc，把错误数量记下来（这次只有 1 条，证明其余 1,243 文件的搬迁是干净的） |

## 附：改 locale 文案时的 hash 坑（2026-11-17 踩到）

改 `src/locales/<lang>.json` 的**值**会让 `source-hashes.json` 里对应 key 的 hash 变旧，
`node scripts/generate-locale.mjs --check` 会报 `English source changed; refresh the translation`。

**不要**用 `node scripts/generate-locale.mjs zh --accept` 刷 —— 它按当前 `zh.json` 的 key 集合
**重建整个 zh hash 段**，实测一次带出 **1,059 行**改动（顺带补新 key、删陈旧记账），
混进一个文案修复里完全没法评审。

正确做法：只精确替换那一行 hash。

```bash
node -e "const c=require('node:crypto'),fs=require('node:fs');\
  const en=JSON.parse(fs.readFileSync('src/locales/en.json','utf8'));\
  const h=c.createHash('sha256').update(en['<key>']).digest('hex');\
  console.log(h)"   # 把新 hash 写进 source-hashes.json 的对应行
```

验收仍是 `node scripts/generate-locale.mjs --check` = exit 0，且 `git diff --stat` 只有你改的那几行。

## 附：测试的两种跑法别搞混（2026-11-17 我因此派错活）

| 文件模式 | 跑法 | 数量 |
|---|---|---|
| `electron/*.test.mjs`、`src/**/*.test.ts` | **vitest**（`vite.config.ts` 的 include 覆盖） | 902 |
| `electron/*.node-test.mjs` | **`node --test`** | 156 |

把 `.test.mjs` 交给 `node --test` 会红在 `Cannot read properties of undefined (reading 'config')` ——
那不是测试失败，是**跑法错了**（vitest runner 的 harness 不存在）。

```bash
pnpm exec vitest run electron/diagnostics.test.mjs        # 对
node --test electron/diagnostics.test.mjs                 # 错（会红，但错在跑法）
node --test "electron/*.node-test.mjs"                    # 对（node-test 家族）
```
