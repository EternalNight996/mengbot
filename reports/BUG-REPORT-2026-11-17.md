# MengBot 客户端缺陷审计 · 汇总报告

- 日期：2026-11-17
- 范围：桌面客户端 = Electron 主进程/preload（`electron/`）+ 渲染层（`src/`、`shared/` 被引用部分）+ 客户端内置的本地服务接口（仅在与客户端对接处）
- 方法：三名审计员并行只读分析（主进程层 / 渲染层 / 门禁与运行时证据），全部结论落到 `文件:行号` 与可复现命令；未改动任何源码
- 明细报告：[audit-electron.md](audit-electron.md)（24 条）、[audit-renderer.md](audit-renderer.md)（20 条）、本文件的「门禁与运行时证据」一节（7 条）

## 一、结论

**存在 BUG，且不是"风格问题"级别。**

| 分级 | 数量 | 说明 |
|---|---|---|
| 致命 | 1 | 条件调用 Hook，点引擎开关即抛 "Rendered fewer hooks than expected"，引擎列表整块崩溃 |
| 高 | 9 | 保存功能在命名环境下全废、可被连调 IPC 静默 rm -rf 目录、主进程可被卡死、密钥残留明文、并发状态覆盖等 |
| 中 | 20 | 见两份明细报告 |
| 低 | 14 | 见两份明细报告 |
| 门禁 | 4 项红 | `pnpm lint` 失败、`node --test electron/*.node-test.mjs` 失败、`npx vitest run src` 失败（至少 2 文件）、`pnpm typecheck` 不稳定（幻影错误） |

## 二、门禁与运行时证据（实测，可复现）

| 命令 | 结果 | 判定 |
|---|---|---|
| `pnpm lint` | exit 1，85 warnings（`--deny-warnings`） | **红**。分布：apps/prompt-mall 67、server/pay 10、scripts 6、apps/market 1、server/drivers 1。客户端核心（`src`、`electron`）为 0 |
| `node --test "electron/*.node-test.mjs"` | exit 1，2 组失败 | **红**，见 F1/F2 |
| `pnpm typecheck` | 首次 exit 1（3 个错误，位置指向已不存在的符号），重跑 exit 0 | **不稳定**，见 F3 |
| `node scripts/check-electron.mjs` | 通过（373 个模块语法检查） | 绿 |
| `pnpm i18n:check` | 通过（16 语言，8404 条） | 绿（但 de/fr/hi/uk 覆盖率 34–39%，见 F4） |

### F1（高）`tts.mossKey` 没有 tombstone：密钥明文留在 config.json，删掉的密钥下次启动复活

- 证据：`electron/workspace-credentials-save.node-test.mjs:24` 失败，理由 `tts.mossKey has no tombstone in the secretStorage=external save`
- 代码：`server/routes/config.ts:522-541` 的 external secret 保存分支逐字段写空墓碑，`tts.key/fishKey/geminiKey` 都有，**唯独缺 `tts.mossKey`**；而 `electron/credential-patch.mjs:16` 的 `mossTtsKey` 与 `electron/workspace-credentials.mjs:7` 的迁移清单都包含它
- 后果：① 走 external 密钥存储时，Moss 语音密钥仍以明文留在 `config.json`，与"密钥只进 OS 加密存储"的承诺不符；② 用户清空该密钥后，config 侧没有墓碑，下次启动的迁移会把凭据库里的旧值重新注入 → 清不掉
- 修复：在 `config.ts:531` 后补 `if (persisted.tts?.mossKey !== undefined) persisted.tts.mossKey = "";`，并加一条"清单与墓碑一一对应"的守卫测试

### F2（中）vendored 更新器用 `execFileSync("mv")`，Windows 上必失败且把原始错误抛给用户

- 证据：`electron/vendor-updater.node-test.mjs` 两个用例失败（`spawnSync mv ENOENT`；期望 "Could not schedule the updated AppImage to restart"，实际拿到 `spawnSync mv ENOENT`）
- 代码：`electron/vendor/electron-updater.cjs:14955` `execFileSync("mv", ["-f", installerPath, stagedDestination])` 后紧跟 `renameSync`
- 附加缺陷：`14949-14953` 的 `if/else` 两支都赋 `destination = appImageFile`，是**死分支**（`appimage-filename-updated` 分支因此永不可达）
- 后果：无 `mv` 的环境（Windows 开发/测试机、精简 Linux 镜像）安装更新直接失败，且错误文案是 `spawnSync mv ENOENT` 这种原始 errno；同目录移动本可用 `renameSync` 完成
- 修复：删除 `execFileSync("mv")`，改为 `renameSync`（跨设备时再 fallback），并删掉死 `if/else`

### F3（中）`pnpm typecheck` 会因陈旧 `tsconfig.tsbuildinfo` 报幻影错误

- 证据：同一命令两次运行结果相反。首次报 `server/index.ts(51,15)`、`server/runtime/answers.ts(6,1) 'json'`、`(8,1) 'turnStartedAt'`；而 `answers.ts` 第 6/8 行分别是 `LocalVmTarget` 与 `store, registry, cfg` 的 import，**不存在这些符号**；单跑 `tsc -p tsconfig.server.json` 与重跑 `pnpm typecheck` 均 exit 0
- 后果：AGENTS.md 把 `pnpm typecheck` 列为提交前必过门禁，这个门禁会随机变红（备份/还原、zip 解包保留了 mtime 时会触发），排查成本高
- 修复：`typecheck` 脚本改为 `tsc -b --force && tsc -p tsconfig.server.json`，或在 `clean` 里带上 `*.tsbuildinfo`

### F4（低）小语种翻译覆盖率低

- `de 37% / hi 34% / fr 36% / uk 39% / zh-tw 56%`（相对 8404 条英文），其余语言 63–100%。i18n 检查通过（缺项回退英文），但德语/印地语/法语用户界面会有成片英文

### F5（低）测试环境缺 `IS_REACT_ACT_ENVIRONMENT` 与 doctype

- `src/components/Reactions.test.ts` 没有设置该全局（其余上百个测试文件都设了），导致整轮 vitest 刷 `The current testing environment is not configured to support act(...)`；同类还有 `KaTeX doesn't work in quirks mode`（测试页缺 doctype）。会淹没真实告警

### F6（中）仓库自带 lint 没有启用 react-hooks 规则

- `pnpm lint`（oxlint 默认规则集）报 0 条 react 相关问题，但手动启用 `react-hooks` 规则后 `src/` 出现 145 条（`exhaustive-deps 93 / no-array-index-key 47 / react:hooks 5`），其中 5 条正是本报告里的条件 Hook 缺陷。**门禁绿≠没有 Hook 缺陷**，建议把 `react-hooks/rules-of-hooks` 设为 deny

### F8（高）渲染层测试有两个真实失败，其中一条断言自相矛盾（该用例永远不可能通过）

- 复现：`npx vitest run src/components/ProIntroduction.test.ts src/components/ModelPicker.usage.test.ts` → `Failed Tests 3`
- `src/components/ProIntroduction.test.ts:53-54`：53 行要求 HTML **必须包含** `"MengBot on this computer stays free and open source."`，54 行又要求 HTML **不得包含** `"MengBot"` —— 前者成立则后者必然失败，**这是一条不可能通过的断言**（改文案时漏改约束）
- `src/components/ModelPicker.usage.test.ts:86`：断言 `textContent` 里 `"Claude: 38% used, resets 3:40 PM"` 的位置在模型名之后，实测 `indexOf === -1`（该无障碍用量文案根本没进 textContent）→ 用量条的读屏文案缺失，或组件与测试的文案契约已漂移
- 后果：`pnpm test` 必红；两条都属于"测试与实现各改了一半"的典型漂移，掩盖真正的回归

### F7（中）条件调用 Hook 的完整清单（全仓 grep 复核，仅 2 处）

- `src/components/EngineLibrary.tsx:35`、`src/components/VoiceNoteBubble.tsx:51`
- 复核方式：`(&&||||?)s*[^=]*use[A-Z]w*(` 全量匹配后人工排除 2 处合法调用（`use-presence.ts:28`、`PlaceTint.tsx:25` 的参数位置无条件求值）

## 三、致命 + 高 合并清单

| # | 级别 | 位置 | 缺陷 | 后果 |
|---|---|---|---|---|
| 1 | 致命 | src/components/EngineLibrary.tsx:35 | `instance.enabled === false || useDisabledEngines()`：Hook 在 `||` 右侧 | 点引擎开关 → Hook 数量变化 → React 抛 "Rendered fewer hooks than expected"，引擎列表整块崩溃 |
| 2 | 高 | src/components/VoiceNoteBubble.tsx:51 | `useStore()` 在 `&&` 右侧 | 转写回写使 `attachment.text` 变化时 Hook 顺序变化，语音气泡崩掉 |
| 3 | 高 | electron/main.mjs:2453-2455 + electron/save-file.mjs:52-60 | Save 允许根写死 `~/.mengbot`，而数据目录可以是 `~/.mengbot-<slug>`（main.mjs:1819）或 `MB_DATA_DIR`（main.mjs:364） | 命名环境/自定义目录下**所有「保存」按钮都报 "Only files created by your bots can be saved"** |
| 4 | 高 | electron/main.mjs:2043-2063（配 2910/2923） | `environments:create` 接受渲染进程给的任意 `dataDir`（只挡 `.`/`..`，不要求绝对路径/父目录白名单），`forget(purge=true)` 对 local 环境**跳过确认框**即 `rm -rf` | 本地页面（或被注入的脚本）连调两个 IPC 即可静默清空任意「以 .mengbot 开头、不在数据根下」的目录 |
| 5 | 高 | electron/save-file.mjs:157-164 + main.mjs:3091 | `collisionFreeDownloadPath` 是无上限同步 `existsSync` 循环（同文件 `defaultSaveName` 有 1000 上限），跑在 `will-download` 里 | 下载目录同名编号文件多 → 主进程事件循环卡死，IPC 全停、窗口未响应 |
| 6 | 高 | electron/main.mjs:2370/2374/2376 | 三处 `win.loadURL()` 无 `.catch`（2372 行同类有） | 加载失败 → 主进程未捕获 rejection，且绕开 `serverUnavailableWindows` 恢复路径 |
| 7 | 高 | electron/desktop-prefs.mjs:23-37 | 写 tmp 后无 `fsync` 就 rename，读失败被上层静默当"无记录" | "崩溃保留上一份完整记录"不成立；analytics opt-out、railHidden、cloud-sync 列表可能被重置 |
| 8 | 高 | src/components/PostizCard.tsx:64-79 | `load()` 只有 mounted 守卫，无请求代次；三处调用可并发 | 旧响应后到覆盖新状态 → 刚连上却显示"未连接"，用户重复建连 |
| 9 | 高 | src/components/CloudAddDialog.tsx:226-230 | 倒计时 effect 缺依赖数组，每次渲染重开 1s 定时器 | 组件在 1s 内有重渲染（输入验证码时每按一键）→ 倒计时永不推进 |
| 10 | 高 | src/mobile/use-mobile-route.ts:37-40 | `back()` 只判断 URL 里有没有 `?chat=`，深链进入时没有 `pushState` | 深链 `/?chat=x` 下点返回/左缘右滑 → 退出整站或什么都不做 |

## 四、中/低 汇总

- 主进程/preload 层 19 条（中 10 / 低 9）：见 [audit-electron.md](audit-electron.md) 摘要表 #6–#24（远端页面靠 `navigator.userActivation` 即可调 `workspaces:*`、`desktop:reveal-file` 任意绝对路径、退出清理链无 catch 导致退不出、`watch()` 在 fork 后抛错留下无人监管子进程、`setInterval` 永不 clear 等）
- 渲染层 15 条（中 10 / 低 5）：见 [audit-renderer.md](audit-renderer.md)（`useEffect` 缺依赖数组 11 处、`useEffect` 里无 AbortController 的 fetch、列表 index key 等）
- 两份报告都单列了「核对过但不构成缺陷」的排除项（IPC 无任意 channel 转发、无重复注册、`dangerouslySetInnerHTML` 的 5 处均来自受控 SVG/高亮器、37 处 `JSON.parse` 无可崩点、listener/observer/objectURL 无泄漏），避免噪音

## 五、建议修复顺序

1. **当天**：`EngineLibrary.tsx:35`（一行改动，致命）；`config.ts` 补 `tts.mossKey` 墓碑（一行 + 一条测试）
2. **本周**：`save-file` 允许根参数化（#3）、`environments` purge 收紧为白名单 + 强制确认（#4）、下载重名加 1000 上限（#5）、三处 `loadURL` 补 `.catch`（#6）
3. **随后**：`voice-note / postiz / cloud-add / mobile-route` 四处渲染层缺陷；`tsbuildinfo` 门禁稳定化（F3）；`react-hooks/rules-of-hooks` 进 lint 门禁（F6）
4. **清理**：vendored 更新器的 `mv` 与死分支（F2）、测试环境 act 配置（F5）、小语种翻译（F4）

---
只读审计：未修改任何源码；本目录三份 markdown 为唯一写入。
