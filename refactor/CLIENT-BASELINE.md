# 客户端测试基线（2026-11-17 20:00，HEAD b43929b）

## 一、命令与口径

任务书说客户端域 1,058 个测试文件，实际是两个跑法：

| 跑法 | 文件数 | 说明 |
|---|---|---|
| vitest（`src/` `electron/*.test.mjs` `companion/` `connector/`） | **902** | 本次基线主体 |
| `node --test "electron/*.node-test.mjs"`（`pnpm test:electron`） | **156** | vitest 域不含，另跑；**全绿** |
| 合计 | 1,058 | 与任务书一致 |

复现（`refactor/run-tests.mjs` 在 902 文件规模下会 ENAMETOOLONG 静默失败，已改用分块版）：

~~~bash
node refactor/run-tests-report.mjs --domain client --repo mengbot --chunk 150
node --test "electron/*.node-test.mjs"        # 在 mengbot/ 下
~~~

分块原因：Windows 命令行上限 32767 字符，900 条路径一次性传给 `spawnSync` 会崩且不报错（原脚本 stdout 为空 + exit 1）。

## 二、vitest 实测结果（902 文件，7 块，单 worker，默认配置）

| 块 | 文件 | passed | failed | skipped |
|---|---|---|---|---|
| 1 | 150 | 1,711 | 13 | 76 |
| 2 | 150 | 1,355 | 2 | 0 |
| 3 | 150 | 1,421 | 3 | 0 |
| 4 | 150 | 1,292 | 4 | 0 |
| 5 | 150 | 1,811 | 3 | 0 |
| 6 | 150 | 1,634 | 10 | 0 |
| 7 | 2 | 17 | 0 | 0 |
| **合计** | **902** | **9,241** | **35** | **76** |

- 明细：`refactor/out/baseline-client-2026-11-17T11-45-12-532Z-failures.json`（35 条，含用例全名与首段错误）。
- **确定性**：把 20 个失败文件单独重跑一遍 → 35 failed / 120 passed / 1 skipped，逐条复现，**不是 flaky**（`refactor/out/failing-rerun.log`）。

### electron 的 156 个 `*.node-test.mjs`（`node --test`）

```
tests 1728 | suites 7 | pass 1704 | fail 0 | skipped 24 | todo 0 | duration 68.99s | exit 0
```

**0 失败**。也就是说 1,058 个客户端测试文件里，35 条失败**全部集中在 vitest 域的 902 个文件上**，electron 的 node-test 面是干净的。

## 三、35 条逐条归类

判据：① 当日 09:22 的旧基线 `refactor/out/src-failures.txt`（今日 7 个 commit 是 19:03–19:23，早于它）；② `git log --since` 查失败用例与被它守护的文件今天是否被改；③ 报错性质（平台/环境 vs 内容守卫）。

### A. 既有问题：环境与平台（4 条）

| 文件 | 条数 | 证据 |
|---|---|---|
| src/lib/fonts.test.ts | 1 | `ukiyoe: expected '"Yu Mincho"' to be '"Geist Variable"'` —— Windows 字体栈，非代码问题 |
| src/lib/language-preference.test.ts | 1 | `expected 'zh' to be 'en'` —— 依赖机器 locale |
| electron/updater.test.mjs | 2/8 | `darwin: expected undefined to be true` —— macOS 分支在 Windows 上的期望 |

### B. 既有问题：测试与实现漂移 / 测试基础设施耦合（24 条）

| 文件 | 条数 | 证据 |
|---|---|---|
| electron/updater.test.mjs | 6 | `publishCloudEntitlement is not defined`（测试从源码切片 eval，切片漏了新函数）、`join(undefined)`（app 路径在测试里未给）—— 与 `server` 侧记录过的"切片耦合"同类 |
| electron/desktop-companion-client.test.mjs | 3 | `normalizeDesktopCompanionEndpoint` 对 `https://…www.mengbot.com.cn` 返回 `''` |
| src/components/EnginesSettings.app-copy.test.ts | 2 | `VendorBundleSettings.tsx:54` 读 undefined[0]；文件今日未改 |
| src/components/ProfileSettings.test.ts | 2 | 取不到元素后 `.click()`；文件今日未改 |
| src/components/{Select.guard,type-scale,rail-safe-fixed,VoiceSettings}.test.ts | 4 | 内容守卫（原生 `<select>`、整像素字号、rail 让位、语音服务两行布局）；文件与被守护内容今日均未改 |
| src/lib/{glass-surface,analytics-allowlist,thread-refs}.test.ts | 3 | 同上 |
| companion/test/devices.test.ts | 1 | `'mb_abc' vs 'mb_abc'` 前缀漂移 |
| connector/test/protocol.test.ts | 1 | `CONNECTOR` 常量带 `ghcr.io/` 前缀，`CONNECTOR_IMAGE` 正则只认裸名；实现上次改动 11-14，测试今日只改了 import 路径 |
| src/state/data-sheets.test.ts | 1 | 断言 `api` 收到 `'Not Found'`，实际调用形状不同 |

### C. 真回归：今日搬迁直接打穿守卫的硬编码路径（4 条，证据确凿）

| 文件 | 条数 | 证据 |
|---|---|---|
| src/locales/words.test.ts | 1 | `ENOENT: electron/computer-sharing.mjs` —— 该文件被 `2b14286` 移到 `shared/runtime/computer-sharing.mjs`（`git log -- electron/computer-sharing.mjs` 末次即 2b14286），守卫仍按旧路径读 |
| src/locales/server-lines.test.ts | 3 | 该测试的 `ALLOWED`/`PENDING` 是**硬编码 file+snippet 清单**，按路径匹配。`server/app-events.ts`、`server/cloud-credit-moves.ts`、`server/app-trigger-requests.ts` 等今日已进子目录（`Test-Path` 全部 False），于是：① 94 条"清单已失效"直接成立；② 原本躺在清单里的英文串因路径变了对不上，被计入 98 条"英文写进代码"；③ 导入顺序断言里读到的注释也随之位移。**同一个根因，三条一起红** |

### D. 状态未知：旧基线没覆盖 `src/locales/`（3 条）

| 文件 | 条数 | 说明 |
|---|---|---|
| src/locales/vocabulary.test.ts | 2 | 3 条 + 1 条词汇违规 |
| src/locales/everyday-words.test.ts | 1 | 1 条内部行话 |

证据边界：09:22 那次只跑了 838 个 src 文件，`src/locales/*` **整目录不在清单里**（`refactor/out/src-tests.txt` 里 MISSING），所以"以前绿不绿"没有证据。它们违规的多半是 `4c3a4bb`（云迁移/续费/团队）新增的文案，但**需要 owner 在上一提交上验一次**才能定性。判定方法：`git stash -u → git checkout 4c3a4bb~1 → 单跑这两个文件 → 恢复`（我没执行，越界）。

### E. 合计核对

| 类别 | 条数 |
|---|---|
| A 平台/环境 | 4 |
| B 既有漂移 + 测试基础设施耦合 | 24 |
| C 真回归（今日搬迁打穿硬编码路径） | 4 |
| D 待定（旧基线未覆盖 `src/locales/`） | 3 |
| **合计** | **35** ✅ |

**结论**：35 条里 **0 条是渲染逻辑回归**。真正需要今天修的只有 4 条（C 组：把守卫里写死的 `electron/computer-sharing.mjs` 与 `server/*.ts` 清单换成从当前目录结构派生）；D 组 3 条要先定性再动；A/B 两组 28 条是历史债，建议单独立卡、不要混进本轮。

## 四、给下一轮的建议

1. `words.test.ts` 的 `electron/computer-sharing.mjs` 硬编码路径必须改成从 `shared/runtime` 解析（一行）。
2. `server-lines.test.ts` / `vocabulary.test.ts` / `everyday-words.test.ts`：先跑一次把违规条目落盘，再决定是改文案还是改守卫白名单——**不要**直接放宽断言。
3. 守卫类测试（`Select.guard`/`type-scale`/`rail-safe-fixed`/`glass-surface`/`analytics-allowlist`）长期靠"扫描全仓源码"，搬迁/新增文件都会误报，建议统一改成扫描 `git ls-files` 或从 tsconfig 的 include 派生文件清单。
4. `refactor/arch-guard.mjs` 可顺手加一条：守卫里不得出现指向 `electron/`、`server/` 的具体文件路径（只允许目录或从清单派生）。
