# MengBot 主进程 / preload 层缺陷审计报告

- 审计范围：`mengbot/electron/*.mjs` 与 `mengbot/electron/preload.cjs`（不含 `*node-test*` / `*.test.mjs`；`.cjs` 模块仅在解释契约时引用）
- 仓库版本：`38f2874`（工作区有 17 个未提交改动，本报告基于磁盘上的当前内容）
- 方法：只读分析；read/grep/glob 定位 + pwsh 静态检索（统计 IPC 注册点 162 处、检查重复注册、IPC 面清单）。所有引用行号均来自实际读取的代码。
- 结论概述：**本范围内未发现「致命」级缺陷**——IPC 面基本已被 `localOnly` / `localWorkspaceOnly` / `workspaceOnly` / `homePage` 等集中守卫覆盖，未发现「任意 channel 转发」或「渲染进程直接起进程」的缺口（`engine:open-terminal` 只把文本写剪贴板，`terminal-launch.mjs` 不接受安装器文本）。真实缺陷集中在**路径根假设、同步阻塞、临时文件/原子性、生命周期兜底、平台分支不对称**五类。

## 摘要表

| # | 严重度 | 位置 | 一句话 |
|---|---|---|---|
| 1 | 高 | electron/main.mjs:2453-2455 + save-file.mjs:52-60 | Save 的根被写死 `~/.mengbot`，命名环境/自定义数据目录下所有「保存」都失败 |
| 2 | 高 | electron/main.mjs:2043-2063 (+2910,2923) | 命名环境 purge 用渲染进程给的路径 `rm -rf`，且本地环境跳过确认框 |
| 3 | 高 | electron/save-file.mjs:157-164 + main.mjs:3091 | 下载重名探测是无上限 `existsSync` 同步循环，可让主进程永久卡死 |
| 4 | 高 | electron/main.mjs:2369-2377 | `win.loadURL()` 三处未 catch → 主进程未捕获 rejection |
| 5 | 高 | electron/desktop-prefs.mjs:23-37（jsonFile 全体使用方） | 写临时文件后无 fsync 就 rename，"崩溃保留上一份"的承诺不成立 |
| 6 | 中 | electron/preload.cjs:151-167 + main.mjs:2681-2685 | 远端页面只需「任意点击」即可调动 workspaces:*（切站/加站/改色） |
| 7 | 中 | electron/save-file.mjs:157-164 + main.mjs:3090-3093 | 并发同名下载拿到同一目标路径，后者覆盖前者（TOCTOU） |
| 8 | 中 | electron/cloud-sync-rules.mjs:76-79 + cloud-sync-engine.mjs:153 | `clashPath` 无上限循环且每次迭代做同步 IO |
| 9 | 中 | electron/updater.mjs:36-45 | 更新静默记录用固定 `.tmp` 名 + 无 fsync（与 desktop-prefs 不一致） |
| 10 | 中 | electron/main.mjs:2437-2448 | 诊断包写入 Windows 分支缺少 POSIX 分支的 O_NOFOLLOW 与一致性校验 |
| 11 | 中 | electron/main.mjs:3394-3403 | 退出清理链无 `.catch`，已 `preventDefault()`，任一 rejects 即永久退不出 |
| 12 | 中 | electron/server-supervisor.mjs:57-59 + main.mjs:1249 | `watch()` 在 fork 之后抛错 → 已 fork 的子进程无人监管/无人 kill |
| 13 | 中 | electron/save-file.mjs:116-132 + main.mjs:2471-2474 | `desktop:reveal-file` 接受任意绝对路径：存在性预言机 + 打开任意目录 |
| 14 | 中 | electron/cloud-sync.mjs:38-40 | 设置文件固定 `.tmp` 名，并发写会互相踩踏并抛 ENOENT |
| 15 | 中 | electron/speech.mjs:214-221 | stopSpeech 只写标记，watcher/监听器要等 helper 自己退出才释放 |
| 16 | 低 | electron/preload.cjs:49-50 | 缺 `--mengbot-local-origin` 时 fail-open，整份 bridge 全暴露 |
| 17 | 低 | electron/preload.cjs:40-46 | 非法 section 会清空并吞掉一次真实的「打开设置」请求 |
| 18 | 低 | electron/preload.cjs:103-104,629 | preload 初始化期 3 次 `sendSync`，主进程一同步阻塞页面就卡加载 |
| 19 | 低 | electron/main.mjs:3090-3093 | 下载文件名未做 Windows 保留名/非法字符清洗 |
| 20 | 低 | electron/updater.mjs:195,201 | 两个 `setInterval` 永不 clear（macOS 关窗常驻时仍在跑） |
| 21 | 低 | electron/place-inbox-watch.mjs:53-57 | 轮询 interval 无 stop/close 出口 |
| 22 | 低 | electron/speech.mjs:107-113 | mkdtemp + 两次 writeFileSync 在 try 外，失败留残留目录 |
| 23 | 低 | electron/main.mjs:3343 vs 3345 | `.finally` 引用下方才声明的 `const`（依赖 whenReady 异步才不炸的隐式不变量） |
| 24 | 低 | electron/chrome-rail.mjs:99,146 | `contents.loadURL` 在 webContents 已销毁时同步抛出，`.catch` 兜不住 |

---

## 高

### 1. Save 的允许根被写死为 `~/.mengbot`，命名环境 / 自定义数据目录下「保存」全部失败

- 位置：`electron/main.mjs:2453-2455`、`electron/save-file.mjs:52-60`、`electron/main.mjs:362-365`、`electron/main.mjs:1810-1830`
- 代码：

```js
// main.mjs:2452-2455
// The path is renderer-controlled: it must resolve inside ~/.mengbot to a regular file, never a symlink escape.
ipcMain.handle("desktop:save-file", localOnly("desktop:save-file", async (event, rawPath) => {
  return withSavableFile(rawPath, { home: os.homedir() }, async ({ defaultName, copyTo }) => {
```

```js
// save-file.mjs:52-60
async function resolveSource(rawPath, { home, fsp, platform }) {
  const target = normalizeSourcePath(rawPath);
  const root = await canonicalPath(path.join(home, ".mengbot"), fsp,
    "Only files created by your bots can be saved");
  const filePath = await canonicalPath(target, fsp, "That file no longer exists");
  assertInside(root, filePath);            // target.startsWith(root + path.sep) 否则 throw
```

```js
// main.mjs:362-365   —— 真正在跑的数据目录
function desktopDataDir() {
  return process.env.MB_DATA_DIR || path.join(app.getPath("home"), ".mengbot");
}
// main.mjs:1188    —— 子进程的数据目录就是这个值
    MB_DATA_DIR: dataDir,
// main.mjs:1819    —— 命名环境默认落在 ~/.mengbot-<slug>
    candidateDir = path.join(os.homedir(), `.mengbot-${slug && slug !== "clean" ? slug : randomUUID().slice(0, 8)}`);
```

- 为什么是 bug：bot 产物写在 `MB_DATA_DIR` 下（子进程环境变量即其数据目录）；而 `desktop:save-file` 的允许根永远是 `os.homedir()/.mengbot`。一旦用户使用「命名环境」（`~/.mengbot-<slug>`，main.mjs:1819）或设了 `MB_DATA_DIR`（main.mjs:364），``~/.mengbot-<slug>/workspaces/...`` 不满足 `startsWith(root + path.sep)`，`assertInside` 直接抛 "Only files created by your bots can be saved"。后果：环境切换后**每一个文件的 Save 按钮都报同一句错**，功能整体失效，且错误信息把用户引向错误的排查方向（提示"不是 bot 建的文件"）。
- 状态：**已证实**（代码路径与路径拼接可逐行验证）。唯一推断环节是"bot 产物位于 MB_DATA_DIR 之下"，这由 main.mjs:1188 把 `MB_DATA_DIR: dataDir` 传给 server 子进程直接支撑。
- 最小修复方向：把根参数化为运行中的数据目录：`withSavableFile(rawPath, { home: os.homedir(), root: runningDataDir ?? desktopDataDir() })`，让 `resolveSource` 接受显式 `root`（默认仍为 `home/.mengbot`），并对根不存在时给出「该环境还没有文件」的专门错误。

### 2. 命名环境 purge：渲染进程给的路径 + 无确认框的 `rm -rf`

- 位置：`electron/main.mjs:2029`、`electron/main.mjs:2043-2063`、`electron/main.mjs:2910`、`electron/main.mjs:2923`
- 代码：

```js
// main.mjs:2025-2030
async function forgetEnvironment(id, purge = false, confirmed = false) {
  const env = environmentsState.environments.find((e) => e.id === id);
  if (!env) return;
  if (env.kind === "local" && environmentsState.activeId === id) return { ok: false, error: "active" };
  if (env.kind !== "local" && !confirmed) {        // ← 本地环境永远不弹确认
    ... dialog.showMessageBox({ buttons: ["Forget", "Cancel"], ... });
  }
// main.mjs:2043-2055
  if (purge === true && env.kind === "local") {
    if (localSwitchInFlight) return { ok: false, error: "busy" };
    const resolved = path.resolve(env.dataDir);          // ← dataDir 来自渲染进程
    const root = path.resolve(desktopDataDir());
    const canonical = (dir) => { try { return fs.realpathSync(dir); } catch { return dir; } };
    const resolvedCanon = canonical(resolved);
    const rootCanon = canonical(root);
    if (runningDataDir && canonical(runningDataDir) === resolvedCanon) return { ok: false, error: "active" };
    if (path.basename(resolved).startsWith(".mengbot") && resolvedCanon !== rootCanon && !resolvedCanon.startsWith(rootCanon + path.sep)) {
      await fs.promises.rm(resolved, { recursive: true, force: true });   // ← rm -rf
```

```js
// main.mjs:2910-2912 / 2923  —— 两者都接受渲染进程字符串
ipcMain.handle("environments:create", localWorkspaceOnly("environments:create", (_event, name, dataDir) => createLocalEnvironment(
  typeof name === "string" ? name : "",
  typeof dataDir === "string" ? dataDir : undefined,
)));
ipcMain.handle("environments:forget", localWorkspaceOnly("environments:forget", (_event, id, purge) => forgetEnvironment(typeof id === "string" ? id : "", purge === true)));
```

- 为什么是 bug：删除条件只有两条——「basename 以 `.mengbot` 开头」+「不在 data root 内」。而 `env.dataDir` 是渲染进程通过 `environments:create` 写进去的任意字符串（`createLocalEnvironment` 只校验没有 `.`/`..` 段和 `path.normalize` 稳定，不要求绝对路径、也不限定在家目录）。于是本地页面的一次调用链即可：`environments:create("x", "D:\\data\\.mengbot-scratch")` → `environments:forget(<新 id>, true)` → 递归删除该目录，**全程无任何确认对话框**（`kind === "local"` 时 main.mjs:2029 的确认分支被跳过）。触发条件：本地页面（或其 XSS / 被注入的脚本）能连调两个 IPC；不需要用户点任何「删除」。后果：任意「以 .mengbot 开头、且不在数据根下」的目录被静默清空（例如用户的 `~/.mengbot_backup` 或别的盘上的同名目录）。
- 状态：**已证实**（两个 handler 的入参来源、删除条件、跳过确认的分支都已逐行确认）。实际危害面取决于用户磁盘上是否存在此类目录。
- 最小修复方向：① `createLocalEnvironment` 要求 `path.isAbsolute(dataDir)` 且落在允许的父目录（家目录或用户经对话框选的目录）内；② purge 分支对 `kind === "local"` 也必须弹确认（把 `confirmed` 由 main 自己维护，例如要求先 `showMessageBox` 或二次 IPC 携带一次性 token）；③ 把可删除的目录收敛成白名单：只有当 `env.dataDir` 等于本机自己生成过的候选路径（main.mjs:1819 的 `~/.mengbot-<slug>`）或用户在家目录下经对话框选过的目录时才允许 purge。

### 3. `collisionFreeDownloadPath`：无上限同步循环，可把主进程永久卡死

- 位置：`electron/save-file.mjs:157-164`、调用点 `electron/main.mjs:3090-3093`
- 代码：

```js
// save-file.mjs:157-165
export function collisionFreeDownloadPath(dir, sourcePath, { existsSync = fs.existsSync } = {}) {
  const fileName = path.basename(sourcePath);
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext);
  for (let n = 0; ; n += 1) {                       // ← 无上限
    const candidate = path.join(dir, n === 0 ? fileName : `${stem} (${n})${ext}`);
    if (!existsSync(candidate)) return candidate;    // ← 同步 stat
  }
}
```

```js
// main.mjs:3090-3093
session.defaultSession.on("will-download", (_event, item) => {
  item.setSavePath(collisionFreeDownloadPath(app.getPath("downloads"), item.getFilename()));
  revealDownloadWhenDone(item, (filePath) => shell.showItemInFolder(filePath));
});
```

- 为什么是 bug：该函数运行在 **主进程** 的 `will-download` 回调里，且用的是同步 `existsSync`、循环无上界。对照同文件 `defaultSaveName`（save-file.mjs:146）明写 `for (let n = 1; n < 1000; n += 1)` 的上限，这里没有上限，属实现不一致。触发条件：下载目录里已存在 `report.pdf` 以及大量 `report (n).pdf`（例如某页面被反复下载同名的 `export.pdf`），n 需要遍历大量已存在名字；每轮一次同步 stat。后果：主进程事件循环被占满（IPC 全部停摆、窗口"未响应"），且没有中断途径——这正是渲染进程无法自救的位置。
- 状态：**已证实**（无上限 + 同步 IO + 位于主进程回调）。需要"目录内同名编号文件很多"才会明显卡住，属可被攻击者/自动化放大的资源耗尽。
- 最小修复方向：加上限（如 `n < 10_000` 后回退到 `stem-<randomUUID().slice(0,8)>${ext}`），或改成"先 `fs.open(path, 'wx')` 抢到唯一名字再交给 Chromium"，把 O(N) 探查换成 O(1) 原子占用。

### 4. `win.loadURL()` 三处未 catch（同函数内另一分支有 catch）

- 位置：`electron/main.mjs:2369-2377`（另见 2372 的对照）
- 代码：

```js
  if (desktopRemoteAccess) {
    win.loadURL(serverReady ? `http://127.0.0.1:${SERVER_PORT}` : buildErrorPage({ ... }));   // 2370 无 catch
  } else if (remote) {
    void win.loadURL(remote.origin).catch(() => {});                                          // 2372 有 catch
  } else if (app.isPackaged) {
    win.loadURL(serverReady ? `http://127.0.0.1:${SERVER_PORT}` : buildErrorPage({ ... }));   // 2374 无 catch
  } else {
    win.loadURL(DEV_URL);                                                                     // 2376 无 catch
  }
```

- 为什么是 bug：`BrowserWindow.loadURL()` 返回 Promise，加载失败（服务端在 `serverReady` 判定之后挂掉、dev 端口未起、`did-fail-load` 之外的 `ERR_CONNECTION_REFUSED`）会 reject；`createWindow` 是同步函数，没人 await，于是变成主进程的 unhandled rejection。同一函数内 2372 行明确 catch 了，说明这是遗漏而非取舍。后果：Electron 主进程走到未捕获异常路径（弹 "A JavaScript error occurred in the main process" 或直接终止），窗口停在空白页，且不会像 `serverUnavailableWindows`（main.mjs:336-343）那样自动恢复。
- 状态：**已证实**（代码面无 catch）。具体表现为对话框还是进程终止取决于 Electron/Node 版本策略，这一点未实测，标为"后果分支未实测"。
- 最小修复方向：三处统一 `void win.loadURL(url).catch((error) => { slog(...); if (!win.isDestroyed()) win.loadURL(buildErrorPage({ ... })); })`，或抽出 `loadMainWindowUrl()` 单入口，避免再次漏掉。

### 5. 所有 jsonFile store：写完不 fsync 就 rename，"崩溃保留上一份完整记录"的承诺不成立

- 位置：`electron/desktop-prefs.mjs:21-37`（被 `createDesktopPrefs`、`one-home-main.mjs:85`、`two-places.mjs`、`team-move-main.mjs:18`、`cloud-send-main.mjs:118`、`home-places`、`cloud-buy.mjs` 等共用同一形状）
- 代码：

```js
// desktop-prefs.mjs:21-37
/** Security: a write that fails (a full disk, a kill mid-write) leaves the last whole record, analytics opt-out included. */
export function jsonFile(file, files = fs) {
  return {
    read: () => JSON.parse(files.readFileSync(file, "utf8").replace(/^\uFEFF/, "")),
    write: value => {
      const temporary = `${file}.${process.pid}.tmp`;
      try {
        files.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
        files.renameSync(temporary, file);          // ← 缺 fd.sync()
      } catch (error) {
        try { files.rmSync(temporary, { force: true }); } catch {}
        throw error;
      }
    },
  };
}
```

- 为什么是 bug：rename 只替换目录项，不保证临时文件的内容已落盘。断电 / 强制关机 / `taskkill /F` 后 APFS/NTFS 上完全可能出现"新目录项 + 空或半截数据"的状态，此时 `read()` 抛 `SyntaxError`（`JSON.parse` 失败），而所有调用方都是 `try { read() } catch { return null / {} }`（例：`updater.mjs:37`、`one-home-main.mjs:85`、`open-at-login.mjs:29`、`team-move-main.mjs:18`），于是坏文件被静默当成"没有记录"。后果具体化：`analytics: false`（用户主动关闭的遥测）被重置为未选择；`railHidden`、`windowFrame`、`talkKey`、`quickAsks` 一并丢失；更糟的是 `cloud-sync.json`（`cloud-sync.mjs:36-40`）里 `settings.shared` 丢失等于共享文件夹全部消失并可能触发对 Cloud 的 unregister。这与注释里写的"Security: … leaves the last whole record"直接矛盾。
- 状态：**已证实**（缺 fsync 可逐行确认）。"断电后一定坏"不成立，但"崩溃保护承诺不成立"成立；实际损坏率未实测。
- 最小修复方向：`writeFileSync` 后对临时文件 `fsyncSync(fd)`（用 `openSync/writeSync/fsyncSync/closeSync`），rename 之后再 `fsync` 父目录（POSIX）；并且 `read()` 失败时把坏文件改名留档（`.corrupt-<ts>`）而不是静默丢弃，便于用户恢复。

---

## 中

### 6. 远端页面只需"任意一次点击"即可调动 `workspaces:*`

- 位置：`electron/preload.cjs:151-167`、`electron/main.mjs:2681-2685`、`electron/main.mjs:2840-2846`
- 代码：

```js
// preload.cjs:151-167（remote 页面也能拿到 workspaces，因为 REMOTE_SAFE 含 "workspaces"，line 77）
    open: (id) => isLocalPage || navigator.userActivation?.isActive === true
      ? ipcRenderer.invoke("workspaces:open", String(id)) : Promise.reject(new Error("Choose a place to open it.")),
    add: (choice, link) => isLocalPage || navigator.userActivation?.isActive === true
      ? ipcRenderer.invoke("workspaces:add", String(choice), ...(typeof link === "string" ? [link] : [])) : Promise.reject(new Error("Choose what to add.")),
```

```js
// main.mjs:2681-2685  —— main 侧只校验"是不是窗口里的某个 workspace 页"
const workspaceOnly = (handler) => (event, ...args) => {
  if (!workspaceSenderAllowed(event, mainWindow?.webContents, environmentsState, rendererOrigin())) throw new Error("These controls are only available in the main desktop window");
  return handler(event, ...args);
};
const localWorkspaceOnly = (channel, handler) => localOnly(channel, workspaceOnly(handler));
```

- 为什么是 bug：设计意图（注释 "only from their click"）是"用户点这个控件"；实际上门的实现是 `navigator.userActivation.isActive`，而它在页面内**任意输入事件后约 5 秒内都为 true**。一个被加进 Server 列表的远端服务器页面（或 My Cloud 的页面）只要 `document.addEventListener("mousedown", ...)`，就能在该窗口内调用 `workspaces:open`（把窗口切到另一个 place）、`workspaces:add("link", url)`、`workspaces:color/recolor`。`workspaces:make-home` / `workspaces:remove` 经核对是 `listed(...)`/`chromeRail.owns(event)`（cloud-rail.mjs:188、196），**仅 rail 页可调**，所以不在本条范围内。
- 状态：**已证实**（`userActivation` 的语义 + 缺 channel 级"具体控件"校验）。未实测"远端页面真的能触发到 main"，但 `workspaceSenderAllowed` 对 remote 页放行是它的既定行为（`workspaces:state` 也仅 `workspaceOnly` 无 `localOnly`）。
- 最小修复方向：把动作类 channel（open/add/color）从"全局 userActivation"改成 main 侧的一次性意图 token：preload 在控件自己的 click handler 里 `beginIntent()` 取 token，main 校验 token 与 channel/参数绑定并一次性消费（项目里 `displayMediaGuard`、`beginScreenPreviewIntent` 已是这个模式，可复用）。

### 7. 并发同名下载共用同一目标路径（TOCTOU）

- 位置：`electron/main.mjs:3090-3093` + `electron/save-file.mjs:157-164`
- 代码：见第 3 条的引用（`item.setSavePath(collisionFreeDownloadPath(...))`）。
- 为什么是 bug：`will-download` 对两个同时发起、文件名相同的下载，会在两者都还没落盘时各自用 `existsSync` 探测，得到**同一个** `.../report.pdf`，两次 `setSavePath` 指向同一路径。后果：两份文件互相覆盖（后完成者胜），用户只拿到一份，且 `revealDownloadWhenDone` 会对同一路径 showItemInFolder 两次。触发条件很常见：一个页面同时导出两份同名报表、或用户双击两次下载链接。
- 状态：**已证实**（检查-使用之间无原子占用）。未实测，但机制确定。
- 最小修复方向：与第 3 条同解——用 `O_EXCL` 抢占路径（`fs.openSync(candidate, 'wx')` 成功后关掉句柄、把该空文件交给下载器覆盖），或维护进程内 `Set<reservedPath>` 与磁盘状态一起判定。

### 8. `clashPath` 无上限循环 + 同步 IO

- 位置：`electron/cloud-sync-rules.mjs:76-79`，调用方 `electron/cloud-sync-engine.mjs:152-155`
- 代码：

```js
// cloud-sync-rules.mjs:76-79
  for (let n = 1; ; n++) {
    const candidate = `${dir}${stem} (${day}${n === 1 ? "" : ` ${n}`})${ext}`;
    if (!taken(candidate)) return candidate;
  }
// cloud-sync-engine.mjs:153
    const taken = (candidate) => ctx.pc.has(candidate) || ctx.cloud.has(candidate) || fs.existsSync(localFile(ctx, candidate));
```

- 为什么是 bug：`taken` 里既有两次 Map 查询也有一次 `existsSync`（每次还会走 `localFile` 的逐级 `lstatSync`），循环无上界。当目标目录里已存在大量同一天生成的 clash 文件（`report (PC copy, 15 Oct 2026 1).docx` … 到 N），单次同步会长期阻塞主进程（这些都在主进程里通过 `files:*` 触发）。与第 3 条同类，但因每次迭代成本高一个数量级，命中门槛更低。
- 状态：**已证实**（无上限 + 每次迭代同步 IO）。
- 最小修复方向：加上限（如 1000）后回退到 `${stem} (PC copy ${randomUUID().slice(0,8)})${ext}`；`existsSync` 换成一次 `fs.readdirSync(dir)` 得到的名字集合。

### 9. 更新静默记录：固定 `.tmp` 名 + 无 fsync

- 位置：`electron/updater.mjs:34-46`
- 代码：

```js
function quietRecord() {
  const file = join(app.getPath("userData"), "update-when-quiet.json");
  return {
    read: () => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } },
    write: (value) => {
      try {
        writeFileSync(`${file}.tmp`, JSON.stringify(value ?? null), { mode: 0o600 });
        renameSync(`${file}.tmp`, file);
      } catch {}
    },
  };
}
```

- 为什么是 bug：① 临时文件名固定为 `update-when-quiet.json.tmp`，不含 pid/随机段——与 `desktop-prefs.mjs:27`（`.${process.pid}.tmp`）、`routine-wake.mjs:29`（同）不一致；`quiet` 的定时器（updater.mjs:195）与 `installFailed`（updater.mjs:114，在 `setState` 里同步触发）可能在同一 tick 交叉写同一个 tmp：A 写、B 写、A rename 成功、B rename 抛 ENOENT —— 而错误被 `catch {}` 完全吞掉，记录静默丢失（`launchAfter` 依赖它判断"本次是静默安装后的重启"，丢了就不再静默，用户会被突然弹出窗口）。② 同第 5 条：无 fsync。
- 状态：**已证实**（固定名 + 吞异常）。交叉写的触发需要两个写者同 tick，属"窄但存在"；标为中。
- 最小修复方向：与 desktop-prefs 统一到一个 `jsonFile` 实现（带 pid 后缀 + fsync + 失败留痕），不要在 updater 里重复实现。

### 10. 诊断包写入：Windows 分支缺少 POSIX 分支的安全步骤

- 位置：`electron/main.mjs:2428-2450`
- 代码：

```js
  if (result.canceled || !result.filePath) return null;
  if (process.platform === "win32") {
    fs.writeFileSync(result.filePath, report, { mode: 0o600 });
  } else {
    const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_NOFOLLOW;
    const handle = fs.openSync(result.filePath, flags, 0o600);
    try {
      fs.fchmodSync(handle, 0o600);
      fs.writeFileSync(handle, report, "utf8");
    } finally {
      fs.closeSync(handle);
    }
  }
```

- 为什么是 bug：注释（"Secrets are never read, and the report is redacted again on the way out"）只保证了内容脱敏；两个平台分支的**打开方式**不对称——POSIX 用 `O_NOFOLLOW` 防符号链接并 `fchmod` 收紧权限，Windows 直接 `writeFileSync`（跟随重解析点、`mode: 0o600` 在 Windows 被忽略 → 生成的文件继承目录 ACL，可能被同机其他用户读到）。诊断包含日志路径、环境、版本等；虽然显示的是 save dialog 选的路径，但该路径上若已存在 junction/symlink（用户目录常被同步盘接管）就会被写到意外位置。
- 状态：**已证实**（分支不对称、Windows 无 `O_NOFOLLOW` 等价物、`mode` 在 win32 无效）。危害低，但属"只在某一平台崩/降级"的典型。
- 最小修复方向：Windows 上先 `fs.openSync(path, 'w')` 再校验 `fs.lstatSync(path).isSymbolicLink() === false` 与目标父目录，或用 `FILE_FLAG_OPEN_REPARSE_POINT` 等价物；并把内容写入改为在同一打开的 handle 上写（两个平台共用一条代码路径）。

### 11. 退出清理链无 `.catch`，而 `preventDefault()` 已经生效 → 任何 reject 都让 app 永久退不出

- 位置：`electron/main.mjs:3377-3404`
- 代码：

```js
  if (cuaCleanedUp) return;
  e.preventDefault();                            // ← 从这里起退出被接管
  const stoppingServer = serverSupervisor.shutdown();
  ...
  const cleanup = Promise.all([
    ownedHelperCleanup,
    stoppingServer.then((stopped) => {
      if (!stopped) slog("server child did not stop before desktop exit; retaining the data-directory lease");
    }),
  ]);
  cleanup.then(() => {                          // ← 没有 .catch，也没有超时
    cuaCleanedUp = true;
    app.quit();
  });
```

- 为什么是 bug：`e.preventDefault()` 之后退出完全依赖这条 Promise 链；`Promise.all` 首错即失败，且失败时 `cuaCleanedUp` 保持 false、`app.quit()` 永不发生，于是进程成为无法退出的僵尸（用户每次点关闭都会重跑一遍清理，可能重复 `talk.close()` / `accountRing.close()` / `cloudSync.close()`）。触发条件：任一清理依赖 reject 或永不 settle。
- 状态：**疑似**。缺的证据：我逐个检查了 `stopUtilityServer`（main.mjs:367-383，`try/catch` + 超时，永不 reject）与 `Promise.race` 包裹的 `ownedHelperCleanup`（main.mjs:3387-3393），当前实现下这条链**不会** reject；所以这是"缺少兜底"的潜在缺陷，不是当前可复现的 bug。同时 `serverSupervisor.shutdown()`（server-supervisor.mjs:84-95）里 `stop(proc)` 若**同步抛**，`shutdownPromise` 保持 null 且 `stopped` 已置 true，后续调用返回 undefined → `stoppingServer.then` 立刻 TypeError，同样卡死。
- 最小修复方向：`cleanup.finally(() => { cuaCleanedUp = true; app.quit(); })`（`finally` 不吞错，但保证 quit）+ `shutdown()` 内部用 `Promise.resolve().then(() => stop(proc))` 把同步抛转成 rejection；再加一个整体超时。

### 12. `serverSupervisor.watch()` 在 fork 之后抛错 → 已 fork 的子进程无人监管

- 位置：`electron/server-supervisor.mjs:57-59`、调用点 `electron/main.mjs:1210-1249`
- 代码：

```js
// server-supervisor.mjs:57-59
  function watch(proc) {
    if (stopped || current) throw new Error("Cannot replace an owned server child");
    current = proc;
```
```js
// main.mjs:1210-1213 先 fork
  const proc = utilityProcess.fork(entry, [], { env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
  ...
// main.mjs:1249 再 watch（未 try/catch）
  serverSupervisor.watch(proc);
```

- 为什么是 bug：`watch` 是 `startServerOn` 里唯一登记退出处理的地方（`proc.once("exit", …)` 在 watch 内部）。一旦它在 fork 之后抛错，刚才那个 utilityProcess 既没有 `exit` 监听也没人 kill，也没有进入 `utilityServerExits` 以外的任何表——**孤儿进程**：继续持有端口与数据目录写权限，而主进程认为没有子进程。触发条件：`current` 非空或 supervisor 已 `stopped` 时又调 `startServerOn`（并发恢复重试 + 环境切换 / `startServerPackaged` 的端口轮询 + `switchLocalEnvironmentTo` 里的 `startServerOn`）。
- 状态：**疑似**。缺的证据：`switchLocalEnvironmentTo` 先 `serverSupervisor.pause()`（main.mjs:1710），大幅降低了与恢复定时器并发；我没有构造出稳定复现路径。但 `onExhausted`（main.mjs:351-358）之后用户仍可触发一次环境切换，此时 `stopped` 为 false、`current` 为 null，watch 不抛——所以真正可达的那条很窄。
- 最小修复方向：把 `watch` 挪到 `utilityProcess.fork` 之前用 try/catch 包住：失败就 `proc.kill()` 再抛；或者让 `startServerOn` 在 fork 后立刻 `try { watch } catch { proc.kill(); throw }`。

### 13. `desktop:reveal-file` 接受任意绝对路径（存在性预言机 + 打开任意目录）

- 位置：`electron/main.mjs:2471-2474`、`electron/save-file.mjs:116-132`
- 代码：

```js
// main.mjs:2471-2474
ipcMain.handle("desktop:reveal-file", localOnly("desktop:reveal-file", async (_event, rawPath) => {
  if (desktopRemoteAccess) throw new Error("That file is on the computer this app is connected to");
  return revealInFolder(rawPath, { reveal: (target) => shell.showItemInFolder(target) });
}));
// save-file.mjs:116-131
export async function revealInFolder(rawPath, { reveal, fsp = fs.promises, pathApi = path }) {
  const local = (value) => !/^[\\/]{2}/.test(value) && pathApi.isAbsolute(value);
  if (typeof rawPath !== "string" || rawPath.includes("\0") || /^[a-z][a-z\d+.-]+:/i.test(rawPath) || !local(rawPath)) return "invalid";
  const target = pathApi.normalize(rawPath);
  ...
  try { stats = await fsp.stat(target); } catch { return "missing"; }      // ← 存在性可被探测
  if (!stats.isFile() && !stats.isDirectory()) return "invalid";
  reveal(target);                                                          // ← 任意路径都能打开 Finder/Explorer
  return "shown";
}
```

- 为什么是 bug：与同文件 `resolveSource`（要求落在 `~/.mengbot` 内且是普通文件）形成明显反差：这里的注释写"Untrusted path: nothing here opens, reads or runs it"，但它确实 `stat`（= 存在性/类型预言机：区分 `invalid`/`missing`/`shown`）并把资源管理器打开到任意目录。触发：本地页面（含 bot 渲染的 markdown 链接）传任意绝对路径。后果：可枚举本机文件布局（配合 `desktop:pick-folder` 的 `defaultPath` 可把对话框预置到已确认存在的路径），并让 Finder 窗口在任意位置弹出。
- 状态：**已证实**（无根约束、返回三种可区分状态）。危害等级低-中（仅本地页面，且不读内容）。
- 最小修复方向：`desktop:reveal-file` 复用 `withSavableFile` 的根校验（只允许 `~/.mengbot` / 运行数据目录内），或把返回值收敛成布尔（不区分 missing/invalid），并对目录额外确认。

### 14. cloud-sync 设置文件用固定 `.tmp` 名

- 位置：`electron/cloud-sync.mjs:36-41`
- 代码：

```js
function writeSettings(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.tmp`;                 // ← 无 pid / 无随机段
  fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(temporary, file);
```

- 为什么是 bug：`save()` 在 `share / adopt / stopSharing / answerDeletes / relocate / setOutputs` 以及 `reconcile`（cloud-sync.mjs:322）里被调用，其中 `reconcile` 在 `pass()` 内、与 IPC 触发的写入可以交错（都是 async）。两次交错写同一个 `.tmp` → 先 rename 者成功，后 rename 者拿到 `ENOENT` 并**抛出**（这里没有 `try/catch`，与 desktop-prefs 不同）→ 异常穿到 `pass()` 的调用者 / IPC handler。后果：共享文件夹操作偶发失败，且第二个写者的内容被第一个覆盖（后写者丢）。同文件也没有 fsync（第 5 条）。
- 状态：**已证实**（固定名 + 无 catch，与 desktop-prefs 的实现不一致）；交错窗口窄，未实测。
- 最小修复方向：改 `${file}.${process.pid}.${++seq}.tmp` 并加 fsync；更好的做法是把所有 store 收到一个 `jsonFile` 单入口（AGENTS.md 第九条"公共能力统一封装"）。

### 15. `stopSpeech` 只写标记文件，轮询 watcher 与窗口监听要等 helper 自己退出才释放

- 位置：`electron/speech.mjs:180-221`
- 代码：

```js
  watchFile(outputPath, { interval: 50, persistent: false }, drain);     // 180
  let cleaned = false;
  const cleanup = () => { if (cleaned) return; cleaned = true; forgetWindow(); unwatchFile(outputPath, drain); rmSync(sessionDir, { recursive: true, force: true }); };  // 183-189
  proc.on("close", (code) => { drain(); cleanup(); ... });               // 190
...
export function stopSpeech(owner) {
  if (!ownedBy(owner)) return;
  const speechSession = child;
  child = null;
  try { writeFileSync(speechSession.stopPath, "stop"); } catch {}        // 219 —— 只写标记
}
```

- 为什么是 bug：`cleanup()` 只挂在 `proc.on("close")`/`("error")` 上。`stopSpeech` 清掉 `child` 之后就不再有任何清理路径：如果 helper 没有按预期退出（`open -W` 卡住、`/usr/bin/open` 已返回但 app 没退、TCC 弹窗挂起），每调用一次 `speech:start` 就永久累积一个 50ms 的 `watchFile` 轮询 + 一个 `closed`/`render-process-gone`/`did-navigate` 监听 + 一个 temp 临时目录。`persistent: false` 让它不阻塞退出，但运行期持续消耗。
- 状态：**疑似**。"helper 不退出"这一前提未实测；代码层面"stop 路径不清理"已确证。
- 最小修复方向：`stopSpeech` 内 `stopSpeech` 之后启动一个上限（如 3s）的兜底 `cleanup()`，并让 `cleanup` 幂等（已是）；或在 `startSpeech` 开头先对上一个 session 强制执行 `cleanup`。

---

## 低

### 16. `preload.cjs` 的 localOrigin 判定是 fail-open

- 位置：`electron/preload.cjs:49-50`
- 代码：`const isLocalPage = !localOrigin || location.origin === localOrigin;`
- 为什么是 bug：缺 `--mengbot-local-origin=` 参数时 `localOrigin === null`，`isLocalPage` 直接为 **true**，第 686 行就会把**完整** bridge（含 `openExternal`、`saveFile`、`setCredential`、`environments:*`、`reload`…）暴露给当前页面。而 main 侧 `localOnly`（local-origin.cjs:28-31）是 fail-closed（`localOrigin !== null` 才放行），两侧策略相反。
- 状态：**已证实**（代码如此），但我核对了当前所有调用点都传了该参数（main.mjs:2133、2834 经 desktop-companion-client.mjs:17-22），所以**当前不可达**；属防御性缺陷。
- 最小修复方向：`const isLocalPage = Boolean(localOrigin) && location.origin === localOrigin;`，缺参数时退化为 remote 子集（与 main 的 fail-closed 对齐）。

### 17. `app:open-settings` 会把一次真实的设置跳转清掉

- 位置：`electron/preload.cjs:40-46`
- 代码：

```js
ipcRenderer.on("app:open-settings", (_event, section) => {
  const fixedSection = FIXED_SETTINGS_ACTIONS.has(section) ? section : undefined;
  if (fixedSection && !appSettingsListeners.size) pendingSettingsAction = fixedSection;
  if (!appSettingsListeners.size) return;
  pendingSettingsAction = null;                                  // ← 无论 fixedSection 是否有效都清
  for (const listener of appSettingsListeners) listener(fixedSection);
});
```

- 为什么是 bug：若页面已经有监听器、且收到的 `section` 不在 `FIXED_SETTINGS_ACTIONS`（或为 undefined，例如 main.mjs:1659 的 `webContents.send("app:open-settings")` 不带参数），第 44 行仍会把**之前挂起**的 `pendingSettingsAction` 清成 null，然后给监听器派发 `undefined`。触发：先无监听器时收到一次合法跳转（挂起），随后收到一次无参/非法参数的 `app:open-settings`（例如菜单里"Open Settings"那一项）→ 真正的跳转丢失，用户点了没反应。
- 状态：**已证实**（分支逻辑可静态判定）。
- 最小修复方向：`if (!fixedSection) return;` 放在第 43 行之前；只有拿到有效 section 才清 pending 并派发。

### 18. preload 初始化期同步 IPC，主进程一阻塞就卡住页面加载

- 位置：`electron/preload.cjs:103-104`、`electron/preload.cjs:629`、`electron/preload.cjs:275`
- 代码：

```js
const onHomePage = !isLocalPage && homePage();                    // sendSync "home:page"
const remoteKeys = isLocalPage ? REMOTE_SAFE : new Set([...REMOTE_SAFE, ...(updaterOffered() ? ["updater"] : []), ...(onHomePage ? HOME_PAGE : [])]);  // sendSync "update:offered"
...
  updating: onHomePage && reloadedForUpdate(),                    // sendSync "home:updating"
...
  beginScreenPreviewIntent: () => ipcRenderer.sendSync("screen:preview-intent"),
```

- 为什么是 bug：`sendSync` 会**阻塞渲染进程**直到主进程回答。这三个调用发生在 preload 顶层（页面脚本执行之前），任何让主进程事件循环变慢/停住的操作都会把首屏加载一起拖住——本报告第 3、8 条正是两类"主进程同步长时间占用"的路径（`collisionFreeDownloadPath`、`clashPath`），以及 `slog`/`jsonFile` 的同步写入。触发：下载/同步进行中打开新页面或导航。
- 状态：**已证实**（同步 IPC + 位于 preload 顶层）。组合效应未实测。
- 最小修复方向：这三个查询改成异步：bridge 里先给出保守默认值（`updater: false`），页面加载后用 `invoke` 音回填；或把需要的键在 main 侧一次性随 `additionalArguments` 传入（`--mengbot-home-page=1` 这类），彻底去掉初始化期 sendSync。

### 19. 下载文件名未做 Windows 保留名/非法字符清洗

- 位置：`electron/main.mjs:3090-3093` + `electron/save-file.mjs:157-164`
- 为什么是 bug：`collisionFreeDownloadPath` 只 `path.basename`，不检查 `CON/PRN/AUX/NUL/COM1…`、结尾点/空格、`<>``:\|?*`。而同一仓库在 `cloud-sync-rules.mjs:17,26,53-60` 明确实现了 `WINDOWS_RESERVED` 与 `windowsProblem`——下载路径没有复用。触发：远端 `Content-Disposition: filename="CON.txt"` 或含 `:` 的名字。后果：Windows 上 `setSavePath` 到非法路径，下载直接失败（用户看到"下载失败"且没有可用文件名提示），或文件名被系统静默改写；mac/linux 不受影响（平台差异）。
- 状态：**已证实**（缺清洗，且仓库内已有可复用实现）。
- 最小修复方向：调用 `windowsProblem()`/`safeFolderName()`（cloud-sync-rules.mjs）对 `name` 清洗后再拼路径。

### 20. 更新器两个 `setInterval` 永不清理

- 位置：`electron/updater.mjs:195`、`electron/updater.mjs:201`（另有 `signals.watch` 未注销，196）
- 代码：

```js
    setInterval(() => void quiet?.look(), LOOK_EVERY_MS).unref?.();
    signals.watch(() => quiet?.look());
...
  setTimeout(() => void updaterCoordinator?.check(), 15_000).unref?.();
  setInterval(() => void updaterCoordinator?.check(), 60 * 60 * 1000).unref?.();
```

- 为什么是 bug：`.unref()` 只让定时器不阻塞退出，不清除。macOS 上关窗后进程常驻（window-all-closed.mjs:6 对 darwin 直接 return），于是每小时一次 `check()` 与 `LOOK_EVERY_MS` 一次 `quiet.look()` 持续到进程结束，且 `startUpdater` 无对应 `stop`/`close`，main.mjs 的 `before-quit`（3365-3404）也没有清理它们。后果：退出竞态下（`before-quit` 里 `e.preventDefault()` 到 `cuaCleanedUp` 之间）仍可能发起一次更新检查并 `setState` → 往已销毁/即将销毁的 `win.webContents` 发送 `update:state`（`setState` 有 try/catch，所以不炸，但会白跑网络请求）。
- 状态：**已证实**（无清理出口）。危害小。
- 最小修复方向：`startUpdater` 返回 `{ stop() { clearInterval(...); ... } }`，在 `app.on("before-quit")` 里调用。

### 21. `place-inbox-watch` 的轮询没有停止入口

- 位置：`electron/place-inbox-watch.mjs:53-57`
- 代码：

```js
  function start() {
    if (started) return;
    started = true;
    setTimer(() => void look(), INBOX_WATCH_MS)?.unref?.();
    void look();
  }
```

- 为什么是 bug：模块只返回 `{ look, waiting }`，没有 `stop/close`；`install` 侧（main.mjs:2830）也没保存句柄。`waiting()` 每次被 rail 渲染调用都可能 `start()`。进程退出前每 120s 一次 `read()` 会对每个 place 发 `fetch`（`TIMEOUT_MS=10s`）；退出过程中主进程已关闭被依赖的对象（`session.defaultSession` 等）时，回调仍会尝试发起请求，异常被 `countOf(...).catch(() => undefined)` 或 `look()` 的 finally 吞掉，但属无意义网络活动。
- 状态：**已证实**（无清理出口）；实际危害为噪声级。
- 最小修复方向：返回 `stop()`，在 `before-quit` 里调用；`read()` 开头加 `if (closed) return;`。

### 22. `startSpeech` 的 temp 目录与首写不在 try 内

- 位置：`electron/speech.mjs:107-114`
- 代码：

```js
  const sessionDir = mkdtempSync(path.join(app.getPath("temp"), "mengbot-speech-"));
  const outputPath = path.join(sessionDir, "stdout.ndjson");
  ...
  writeFileSync(outputPath, "");
  writeFileSync(errorPath, "");
```

- 为什么是 bug：`mkdtempSync` 成功而 `writeFileSync` 失败（temp 分区满、被杀软锁文件）时，函数直接抛；`sessionDir` 无人删除（后续 `cleanup` 才删，但还没建立），并且 `talk-main.mjs:18-26` 的 `speech:start` handler 没有 try/catch，异常会以 `Error invoking remote method` 形式回给渲染页，用户看到的是技术错误而不是"语音不可用"。每次失败泄漏一个空目录。
- 状态：**已证实**（无 try 包裹）。触发需要磁盘/权限异常。
- 最小修复方向：把 `writeFileSync` 两行放进 try，失败时 `rmSync(sessionDir, {recursive:true, force:true})` 并 `sink.end({code:1, reason:"helper-start-failed"})`（沿用 137-141 行已有的失败路径）。

### 23. `.finally` 引用下方才声明的 `const`（隐式时序不变量）

- 位置：`electron/main.mjs:3343` 与 `electron/main.mjs:3345-3348`
- 代码：

```js
}).finally(() => allWindowsClosedQuit.settleStartup());      // 3343

const allWindowsClosedQuit = createAllWindowsClosedQuit({     // 3345
  app, allWindows: () => appWindows(), stayOpen: () => hiddenStart,
});
```

- 为什么是 bug：`3343` 的回调在模块求值时就被注册，但只有在 `app.whenReady()` 的 promise 结算后才执行；由于 `whenReady` 必然在 ready 事件后异步 resolve，`const` 届时已初始化，所以**当前不会**触发 TDZ。但这是"靠 Electron 一定异步"撑着的隐式不变量：只要有人把 `whenReady().then(...)` 改成 `await whenReady()` 后同步收尾，或把这块搬进已 ready 的路径（测试/冒烟），就会 `ReferenceError` 且 app 直接启动失败。
- 状态：**已证实**（声明顺序与引用关系）；**当前不可触发**。
- 最小修复方向：把 `const allWindowsClosedQuit = ...` 提到 `app.whenReady()` 之前（它只依赖 `app`/`appWindows`/`hiddenStart` 的惰性 getter，可以前移）。

### 24. `chrome-rail` 的 `load()` 在 webContents 已销毁时同步抛出

- 位置：`electron/chrome-rail.mjs:99`、`electron/chrome-rail.mjs:146`
- 代码：

```js
  const load = (contents) => { void contents.loadURL(url()).catch((error) => log(`chrome rail: ${error?.message ?? error}`)); };   // 99
...
      if (view && unloaded && on) { unloaded = false; load(view.webContents); }                                                   // 146
```

- 为什么是 bug：`loadURL` 在 `webContents` 已销毁时是**同步**抛出（`Object has been destroyed`），`void x().catch()` 只兜 rejection。`refresh()` 里 `view` 非空但 `view.webContents` 已销毁的窗口很窄（`closed` 处理器会把 `view` 置 null，chrome-rail.mjs:135-139），但 `render-process-gone` 之后的 reload（109 行同样的模式）与 `closed` 的时序差可以打开它。抛出点在事件回调/ IPC handler 里 → 变成未捕获异常。
- 状态：**疑似**。缺的证据：需要一个"view 存活、contents 已销毁"的实测时序；代码层面"同步 throw 不被 .catch 接住"已确证。
- 最小修复方向：`load` 里先判 `contents.isDestroyed()` 直接返回，并用 `try { void contents.loadURL(...).catch(...) } catch {}` 包住。

---

## 附：核对过但不构成缺陷的点（避免后续重复排查）

1. **IPC 面无任意 channel 转发**：162 处 `ipcMain.handle/on` 注册点逐项核对，未发现 `ipcMain.handle(ch, (e, ...a) => handler(...a))` 式转发；未发现重复注册（唯一模板化的是 `cloud-account:${method}`，main.mjs:2688 与 cloud-buy.mjs:145 的方法集不重叠）。
2. **`localOnly` 的 sender 校验**（local-origin.cjs:12-31）用 `senderFrame.url` 的 origin，并对"子帧空 URL"fail-closed；`isLocalSender` 在 `setLocalOrigin` 之前恒 false（fail-closed），与 preload 的 fail-open（本报告第 16 条）相反。
3. **`workspaces:make-home` / `workspaces:remove`** 走 `listed(...)`（cloud-rail.mjs:188、196）= `chromeRail.owns(event)`，只有 rail 自己的页面能调；即使 `forget(id, false, true)` 跳过确认（main.mjs:2844），也不构成"远端页面可让本机登出别的服务器"。
4. **`clashPath`/`validWirePath`/`neverFromCloud`/`windowsProblem`**（cloud-sync-rules.mjs）的路径规则是完备的（BIDI 字符、保留名、.git/.mcp.json 等拒收），除第 8 条的循环上限外未发现问题。
5. **`executeSharedOperation`**（shared-computer-access.mjs:293-403）路径校验很扎实：`O_NOFOLLOW`、`nlink===1`、open 后按 (dev,ino) 重新确认、protectedRoots 二次比对、unlink 前再 `lstat`，未找到绕过。
6. **`android-device.mjs`** 的 adb 调用：serial 必须来自已连接设备列表，坐标归一化 + 整数化，text 走白名单正则，keycode 走固定表；无注入面。
7. **`terminal-launch.mjs` / `package-install-command.mjs`**：安装命令只写剪贴板、参数用 `execFile` 数组传递，未发现渲染进程可控的进程参数。
8. **`collectCompanyBackupClientState` / `receiveCompanyBackupClientState`**（main.mjs:1034-1072）对 `requestId`、`event.sender`、`event.senderFrame`、URL、scope、generation 全部复核，10s 超时 + abort 也齐；未发现问题。
