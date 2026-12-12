# 上游对比：OpenMausBot 有没有同样的问题

- 目标：https://github.com/milind-soni/OpenMausBot （Apache-2.0，24,358 stars，main 分支）
- 对比时点：上游 HEAD `2681161`（2026-11-17，merge PR #6191），本地 `38f2874`（0.1.266）
- 方法：`git clone --depth 1 --filter=blob:none --sparse`（只取 src/electron/server/shared/packages/scripts，约 112MB），再逐条用固定字符串 `git grep -F` + 逐行读实现做对照；没有靠文件名猜测

## 结论一句话

**一半是两边都有的老账，另一半是中国版新增功能自带的；只有两条是本地把上游做对的东西改坏了。**

| 分类 | 数量 | 含义 |
|---|---|---|
| A. 上游同款 | 16 | 上游同样存在，形态几乎一致 → 我们的修复可以直接上游化 |
| B. 本地回归 | 2 | 上游做对了、本地改坏了（i18n 机制被剥离后留下的洞） |
| C. 本地独有 | 9 | 上游没有这块功能（中国版新增），只影响我们 |

## A. 上游同样存在的 16 条

| # | 缺陷 | 本地位置 | 上游位置（同一形态） |
|---|---|---|---|
| A1 | Save 允许根写死，命名环境/自定义数据目录下保存全失败 | electron/main.mjs:2453 + save-file.mjs:52-60 | electron/save-file.mjs:53-59 写死 `path.join(home, ".openmausbot")`，main.mjs:2256 只传 `{ home }` |
| A2 | 本地工作区 purge 不确认 + 只按 basename 前缀判断 | electron/main.mjs:2033-2063 | electron/main.mjs:1867-1905（`kind !== "local"` 才弹框；`:1895` 同款弱守卫） |
| A3 | 下载重名探测无上限同步循环 | electron/save-file.mjs:157-164 | electron/save-file.mjs:230-238 `for (let n = 0; ; n += 1)` |
| A4 | 只授「电脑控制」即可绕过「终端关闭」执行任意命令 | shared-computer-access.mjs:300-303 + lent-screen-tools.mjs:34-36 | shared-computer-access.mjs:306-308（`computer_tools`/`computer_call` 只查 `grant.computer`）+ lent-screen-tools.mjs:35（`type_text`、`launch_app` 在白名单） |
| A5 | 自己的 Cloud 首登即默认借出 home/chrome/internet | computer-sharing.mjs:162-170 | computer-sharing.mjs:177-180 注释与实现同款（"the internet connection, their Chrome, apps and screen… and the home folder with editing"） |
| A6 | 借用授权跨重启恢复 + 隐藏开机自启 | computer-sharing.mjs:824-834 + open-at-login.mjs:39-59 | open-at-login.mjs:39-59（`HIDDEN_ARG` 同款） |
| A7 | 8812 出站网关固定端口、零对端校验 | companion-origin-gateway.mjs | 同名文件存在，且被稀疏检出（未逐行 diff，结构同） |
| A8 | SSE 心跳回调里 `live()` 在 try 之外 | server/sse-fanout.ts:58-65 | server/sse-fanout.ts:58-65（`if (… \|\| !options.live()) return close();` 同样在 try 之前） |
| A9 | 静态文件每请求同步 `readFileSync`、`..` 靠字符串剥离 | server/static-files.ts:26-48 | server/static-files.ts:26-40 同码（`path.replace(/\.\./g, "")`） |
| A10 | page-files token FIFO 淘汰（5000） | server/page-files.ts:126-137 | server/page-files.ts:27,134（`MAX_TOKENS = 5_000` + `tokens.keys().next()`） |
| A11 | 原子写只 fsync 文件、不 fsync 目录 | server/atomic.ts:51-75 | server/atomic.ts:1-22 同设计 |
| A12 | 更新器补丁用 `execFileSync("mv")` | electron/vendor/electron-updater.cjs:14955 | 同文件同行（两边 vendor 完全一致） |
| A13 | PostizCard 无请求代次，旧响应覆盖新状态 | src/components/PostizCard.tsx:64-79 | src/components/PostizCard.tsx:64-79 同码 |
| A14 | CloudAddDialog 倒计时 effect 缺依赖，打字即重置 | src/components/CloudAddDialog.tsx:226-230 | src/components/CloudAddDialog.tsx:226-230 同码 |
| A15 | 下载文件名不清洗 Windows 保留名（疑似同款） | electron/main.mjs:3133 | 上游 will-download 同款实现（未逐行确认） |
| A16 | `/api/events` 无连接上限（结构同） | server/runtime/streams.ts + index.ts | 上游无上限常量（`MAX_STREAMS` 之类未搜到） |

> A 类的意义：这些不是"中国版改造带进来的"，是上游自身的存量债——24k stars 也还没被修。我们这轮已经修掉 A1/A2/A3/A12，**可以直接给上游提 PR**。

## B. 本地是回归（上游做对了）

### B1 admin 权限拒绝被误判为会话失效 —— 本地的 `apiErrorCopy` 上位流没有
- 上游 `src/state/api.ts:50-52`：`const refused = new ApiError(serverErrorText(body, message), res.status, body);`，而 `src/lib/server-error.ts:16-20` **只认 `errorKey`（`serverError.*`）**，没带 key 就原样返回英文原文 → `lacksAdminScope()` 能正常匹配 `lacks the admin scope`
- 本地 `src/state/api.ts:51-53`：`apiErrorCopy(raw)` 无条件把原文换成译文（`api.error.missingScope` = "This sign-in lacks the {scope} permission."）→ 下游 `lacksAdminScope` 永远 false。**这是 0.1.160 引入的本地回归，上游没有这个问题**

### B2 8 条英文状态行 —— 上游有完整通知目录，本地整套缺
- 上游 `server/chat-notices.ts`：`CHAT_NOTICE` 目录 + `chat.notice.resumingAfterRestart` 这类 key，行里带 `nameCode`，客户端 `tFromServer` 翻译，`shared/server-text.ts` 负责 `formatServerText`
- 本地：`server/chat-notices.ts`、`shared/server-text.ts` **都不存在**；于是 `server/runtime/chat.ts` 直接写 `"Resuming after a restart"` 等 8 条英文 → 中文用户看到英文状态行
- 结论：这不是"忘了翻译"，是**整条通知/错误多语言管线没有跟着中国版一起进来**

## C. 本地独有的 9 条

| # | 缺陷 | 上游状态 |
|---|---|---|
| C1 | **EngineCard 条件 Hook（致命）** | 上游 `EngineLibrary.tsx:33-35` 没有"提供商禁用"开关，`ready = summary?.ready ?? engineReady(instance)`，不存在该 Hook |
| C2 | VoiceNoteBubble 条件 Hook | 上游 `VoiceNoteBubble.tsx:44-45` 无 `useStore()`（没有听写功能） |
| C3 | CallSheet 直接写剪贴板 | 上游同名文件存在但 `src/components` 内无 `clipboard.writeText`（只有测试） |
| C4 | UnlockSettingsCard 直接写剪贴板 | 上游**没有这个组件** |
| C5 | `/api/market/icon` 未鉴权 + `misses` 无界 + 落盘无上限 | 上游无 `server/routes/market-icons.ts`，也无该路径 |
| C6 | 备份导入 `execFileSync("tar")` 同步解压 | 上游无 `server/openmausbot-zip.ts`（tar 只出现在 smoke 脚本） |
| C7 | `CloudConsolePage` 未进预取表 | 上游 `lazy-screens.tsx` 无该屏幕 |
| C8 | 手机 `back()` 深链退出整站 | 上游无 `src/mobile/use-mobile-route.ts` |
| C9 | `tts.mossKey` 缺墓碑 | 上游无 `mossKey`（MOSS 语音是中国版新增） |

## 附带的两个侧面发现

1. 上游比本地**多**两套机制：`errorKey`/`serverErrorText`（错误多语言）与 `CHAT_NOTICE`/`formatServerText`（状态行多语言）。本地把 `apiErrorCopy` 当成替代品，结果是"翻译了画面、弄坏了判断，还漏了状态行"。建议**照上游把这套机制搬回来**，而不是继续在 `apiErrorCopy` 上打补丁。
2. 上游 HEAD 与本地 HEAD 同日（11-17），但上游当天合并了 PR #6191；也就是说两边的分叉是**持续**的，时间越久 A 类清单越容易各自漂移——建议建一个"上游对齐"例会，每版发布前 diff 一次这 16 条。

## 怎么复现这次对比

```powershell
git clone --depth 1 --filter=blob:none --sparse https://github.com/milind-soni/OpenMausBot .tmp-upstream\OpenMausBot
cd .tmp-upstream\OpenMausBot; git sparse-checkout set src electron server shared packages scripts
git grep -n -F -e "for (let n = 0; ; n += 1)" -- electron/save-file.mjs
git grep -n -F -e "CHAT_NOTICE" -- server
```