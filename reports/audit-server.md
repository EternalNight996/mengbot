# server/** 第二轮缺陷审计报告

- 审计人：auditor-server（第二轮缺陷猎人）
- 范围：`mengbot/server/**`（客户端内置本地服务）；**排除** `server/pay/**`、`*.test.ts`、`server/testing/**`
- 仓库：F:\MyApp\eternal\mengbot\mengbot（只读分析，未改任何源码；本文件是唯一写入）
- 方法：read/grep/glob 定位 + 逐行读实现；对两处可执行假设做了本机实测（Node 请求中断、系统 tar 的 `..`/symlink 行为），实测结论写进对应条目
- 与第一轮不重复：`reports/audit-electron.md`、`audit-renderer.md`、`FIX-REPORT-2026-11-17.md` 覆盖的是 electron/、src/ 与本轮已修致命/高；本报告只报 server/** 的新问题
- 结论：**没有找到「一个匿名请求直接拿到 owner 能力」的鉴权破口**——`server/request-auth.ts` 的 loopback/Origin/Sec-Fetch/scope 组合是收敛的，BOT API 与 webhook 的密钥比较都走了 `timingSafeEqual`。真实缺陷集中在**未鉴权/低鉴权面被放大（同步阻塞、无上限集合、无上限落盘）**、**长连接生命周期**、**原子写的持久化缺口**、**内部错误原文回显**四类。

## 摘要表

| # | 严重度 | 位置 | 一句话 |
|---|---|---|---|
| 1 | 高 | server/routes/market-icons.ts:38,56,71,78 + server/index.ts:5499 | 未鉴权的图标代理：misses 表无上限、每个唯一 id 落盘 ≤1.5MB，隧道暴露时可被打满内存/磁盘 |
| 2 | 高 | server/openmausbot-zip.ts:34-45 | `execFileSync("tar")` 同步解压最长 300s 且只按压缩前大小设限 → 全站停摆 + 解压炸弹 |
| 3 | 中 | server/index.ts:8279-8284 | 全局兜底把内部错误原文（绝对路径/SQL/错误码）回给客户端，含 pre-auth 路由 |
| 4 | 中 | server/runtime/streams.ts:8 + server/index.ts:7729 | `/api/events` 无连接上限，一个 client 口令就能开无限条 SSE |
| 5 | 中 | server/sse-fanout.ts:58-65 | 心跳回调里 `options.live()` 在 try 之外，抛错即未捕获异常 → 进程退出 |
| 6 | 中 | server/browser-viewers.ts:186-200 | 下载头 `content-length` 用记录的字节数、水体来自磁盘；不等长即挂断/错位，404 分支还不清理文件 |
| 7 | 中 | server/workspace-backup-http.ts:58-80,126,152 | 备份工件只靠请求触发回收；4 个槽位是全局的，别人能占满把你的备份挡住 |
| 8 | 中 | server/page-files.ts:126-137 | token 淘汰是 FIFO 不是 LRU，>5000 页时仍在使用页面的资源 404；token 也不随会话吊销 |
| 9 | 中 | server/static-files.ts:26-48 | 每个静态请求 `readFileSync` 同步整文件；`..` 是字符串剥离不是路径校验；未知路径一律 200+index.html |
| 10 | 中 | server/store.ts:695-708 + server/atomic.ts:51-75 | 每次 bot/group 变更同步全量 JSON+fsync（在请求栈里）；只有文件 fsync，没有目录 fsync |
| 11 | 中 | server/browser-upload.ts:88-102,125-134 | Windows 上没有 `..`/保留名校验的落盘点（`storeUploads`/namedUploadPaths），部分失败留残目录 |
| 12 | 中 | server/cloud-sync-store.ts:60-75,117-137 | `GET /api/sync` 每次都同步 walk 全部 bot×thread 目录（每文件 lstat）→ 大工作区下同步风暴 |
| 13 | 低 | server/openmausbot-zip.ts:40 | 归档里的 symlink 条目被原样创建（实测：`..` 被 bsdtar 拒绝，symlink 通过），导入器随后跟随读取 |
| 14 | 低 | server/zip-archive.ts:63-66 | `Buffer.alloc(directoryBytes)` 只受 EOCD 偏移约束，构造的目录可申请近文件大小的内存 |
| 15 | 低 | server/webhook-ingress.ts:103-105 | `/health` 未鉴权且绕过 `claimRequest` 维护 hold，泄 app 名/就绪态 |
| 16 | 低 | server/webhook-ingress.ts:172-193 | `host` 由调用方传入且不校验环回；配 0.0.0.0 时 webhook/BOT API 门直接上网，失败无锁定 |
| 17 | 低 | server/index.ts:8383-8389 | POSIX 上 `rmSync(TUNNEL_SOCKET)` 直接删 env 指定路径；socket 用默认 umask，未收紧 |
| 18 | 低 | server/save-batch.ts:24-34 | 批写以 owner 对象为键：两个 owner 写同一文件都执行；写失败只 console.error 且不再重试 |
| 19 | 低 | server/bot-api-host.ts:181-187 | 等待循环不观察客户端断连，250ms 轮询跑满 `wait`（最长 300s） |
| 20 | 低 | server/cloud-sync.ts:106-113 | Range 头不校验上界，巨大 start 归一到 size 后返回 206 + 0 字节而不是 416 |
| 21 | 低 | server/page-files.ts:145-149 | OPTIONS 对任意 token/路径都回 204 且 `ACAO: *`，等于不做校验就放行预检 |
| 22 | 低 | server/browser-viewers.ts:63-86 | multipart 整体进内存；超限只 destroy 包装流，底层 socket 靠 `connection: close` 收尾 |
| 23 | 低 | server/index.ts:5316 | body 截止时间只在 CLOUD_TEAM 下挂载，其它部署靠 Node 默认 300s |
| 24 | 低 | server/index.ts:1952-1954,1987-1993 | 观众变化/吊销时逐条 `client.close()`，没有 drain，超大缓冲区被直接丢弃（重放缺口靠 since 兜底） |


> 本报告按 24 条交付（高 2 / 中 10 / 低 12），全部为实际读码所得；标注**已证实**的条目可逐行复核，标注**疑似**的条目已在正文写明不确定的具体环节。

---

## 高

### 1. 未鉴权的图标代理：无上限的 miss 表 + 无上限落盘，一条匿名请求链即可放大成内存/磁盘耗尽

- 位置：`server/routes/market-icons.ts:36-79`；挂载点 `server/index.ts:5499-5502`（在鉴权门 `5503` **之前**）
- 代码：

```ts
// server/index.ts:5498-5502  —— 在 gate 之前，gate.auth 为空时也放行
// Public: an <img> for a market icon carries no session, and the route only answers with a cached public image.
if (method === "GET" && path === "/api/market/icon" && !gate.auth) {
  await marketIconRoute({ req, res, url, path, method, auth: { kind: "loopback", scopes: ["client"] }, json, readBody });
```

```ts
// server/routes/market-icons.ts:55-78
const missedAt = misses.get(key);
if (missedAt !== undefined && now() - missedAt < MISS_TTL_MS) return json(res, 404, { error: "no icon" });
for (const target of candidates(kind, id)) {
  ...
  const body = Buffer.from(await response.arrayBuffer());
  if (body.length === 0 || body.length > MAX_BYTES) continue;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${key}.${ext}`), body);   // 落盘
  return send(body, ext);
}
misses.set(key, now());                                 // 只增不删
```

- 触发条件 → 后果：
  1. `id` 只受 `ID_SHAPE`（`/^@?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/@?...)*$/`，≤200 字符）约束，取值空间极大；`key` 是 `sha256(kind:id)`，**每个新 id 都是一次新的未命中**。
  2. 未命中路径会 `await fetcher(...)`（超时 6s）× 最多 2 个候选 URL，即一个匿名请求可以拉起两次出站请求。
  3. `misses` 永不淘汰（`MISS_TTL_MS` 只作用于判断，不删除条目）；`market-icons/` 目录只增不删，单条最大 1.5MB。
  4. 后果：隧道/公网暴露的部署上，匿名方能（a）用无重复 id 把 `misses` 撑到 OOM，（b）用能命中真实图标的 id 反复写盘把数据目录写满——而 `bots.json`/`groups.json` 的保存、`index.db` 的 WAL 都在同一个数据盘上，写满即全站无法保存。
- 状态：**已证实**（未鉴权挂载点、无上限集合、无上限落盘都能逐行对上）。暴露面取决于该实例是否开隧道（`server/tunnel.ts`），桌面纯本地时只有一个环回监听。
- 最小修复方向：给这条路由加最小预算——`misses` 改成有上限的 LRU（比如 2048 条），图标缓存加总量上限（例如 200MB，超了按 mtime 淘汰），并给未鉴权的 `/api/market/icon` 加按来源的令牌桶（`requestSource(req)` 已有现成实现）。

### 2. `execFileSync("tar")` 同步解压：单线程被阻塞最长 300s，且体积上限只看压缩前

- 位置：`server/openmausbot-zip.ts:34-45`；调用方 `server/routes/openmausbot-import.ts:47`
- 代码：

```ts
// server/openmausbot-zip.ts:34-41
/** Unpacks with the system tar (Windows 10+ and Linux both read zip and tar), capped to keep a zip bomb out. */
export function extractArchive(archive: string, maxBytes = 4 * 1024 * 1024 * 1024): ExtractedArchive {
  const size = statSync(archive).size;
  if (size > maxBytes) throw new Error("压缩包太大（超过 4GB），请先解压后再选择文件夹。");
  const root = mkdtempSync(join(tmpdir(), "mengbot-archive-"));
  try {
    execFileSync("tar", ["-xf", archive, "-C", root], { timeout: 300_000, stdio: "ignore" });
```

- 触发条件 → 后果：
  1. `execFileSync` 是**同步**的：Node 主线程（HTTP 服务、SSE 心跳、回合计时器、store 写盘、看门狗）在解压期间全部停住，最长 `300_000`ms。一个 3.9GB 的备份包在这台机器上完全够跑满这个上限。
  2. `maxBytes` 比较的是**压缩前**的归档大小；注释说的"capped to keep a zip bomb out"不成立——tar 解压后的总量没有任何预算，`tar` 也没有 `--to-stdout`/`-k` 组合的写入上限。1MB 的 deflate 归档可以解出上百 GB，先写满临时盘再写满系统盘。
  3. 后果：界面显示"正在解压"，其余所有请求（包括正在跑的 bot 回合的 SSE、审批卡片）全部超时；随后磁盘满，`writeFileAtomic` 全线失败。
- 状态：**已证实**（同步 API + 只看压缩尺寸是可逐行验证的代码事实；具体耗时/是否真能写满取决于机器与归档）。
- 最小修复方向：改用异步 `execFile`/`spawn`（或已有依赖 `tar` 的异步 API，`workspace-backup.ts:605` 就是这么做的）；把上限加在"解压后总量"上（`tar -tv` 先求和，或 `tar` 的 `filter`/`--one-file-system` + 边写边计字节），并对解压目录做配额。

---

## 中

### 3. 全局兜底把内部错误原文回给客户端（且在 pre-auth 路由之后触发）

- 位置：`server/index.ts:8279-8284`
- 代码：

```ts
  } catch (e) {
    const status = (e as any)?.status ?? 500;
    ...
    return json(res, status, { error: e instanceof Error ? e.message : String(e), ...(code ? { code } : {}) });
  }
```

- 触发条件 → 后果：任何 handler 抛出未包装的异常都会把 `error.message` 原文回给调用方。Node 的 fs 错误消息形如 `ENOENT: no such file or directory, open 'C:\\Users\\<user>\\.mengbot\\...'`，sqlite 错误会带 SQL 片段。**关键点：这个 catch 覆盖了鉴权门之前的几段代码**——`5354-5361`（MCP OAuth 回调）、`5385/5416`（`readBody`）、`5410`（`cloudSigned`）、`5499`（market icon）——因此未鉴权的调用方也能拿到本机绝对路径这类内部信息，可用于给后续利用定位数据目录。
- 状态：**已证实**（catch 位置与 pre-auth 分支的先后顺序可对上）。
- 最小修复方向：只对显式带 `status < 500` 的错误回原文，其余统一回固定文案 + `code`，把原文写进 `console.error`（`bot-api-host.ts:71-89` 的 `forCaller`/`callerWords` 已经是现成的正确范式，直接复用）。

### 4. `/api/events` 没有连接上限：一个 client 口令就能把 SSE 客户端集合撑爆

- 位置：`server/runtime/streams.ts:8`（`export const sseClients = new Set<SseClient>()`）、`server/index.ts:7668-7732`
- 代码：

```ts
// server/index.ts:7681-7686 / 7729-7731
      close: openSseHeartbeat(res, {
        everyMs: SSE_HEARTBEAT_MS,
        live: () => !client.sessionId || sessions.isLive(client.sessionId),
        onClose: () => sseClients.delete(client),
      }),
...
      sseClients.add(client);
      req.socket.setTimeout(0);
```

- 触发条件 → 后果：`CLIENT_ALLOW` 里 `GET /api/events` 是 `client` 作用域（`request-auth.ts:303`），任何配对过的手机/伴侣设备都够。代码里没有任何"同一会话最多 N 条"或全局上限，也没有 `req.socket.setTimeout` 之外的背压门。开 K 条后：`sseClients` 常驻 K 个 `ServerResponse`+socket，每个带一个 15s `setInterval`；`broadcast()`（`runtime/chat.ts:2090-2097`）对每次事件遍历全部 K 条并逐条序列化/写。一条被挂起的连接还会占住 `deliverSseFrame` 的 4MB 缓冲判定。
- 状态：**已证实**（无上限、每连接定时器、每帧全量遍历均在代码中）；实际崩溃阈值取决于内存。
- 最小修复方向：在 `sseClients.add` 处加预算（例如每 session 4 条、全局 64 条，超出回 429 或关掉最旧的一条），并把同一 session 的多条流合并成一个多路复用连接。

### 5. 心跳定时器里 `live()` 在 try 之外：一次异常就是全进程退出

- 位置：`server/sse-fanout.ts:58-65`
- 代码：

```ts
  const timer = setInterval(() => {
    if (res.writableEnded || res.destroyed || !options.live()) return close();   // live() 在 try 之外
    try {
      res.write(SSE_HEARTBEAT_FRAME);
    } catch {
      close();
    }
  }, options.everyMs);
```

- 触发条件 → 后果：`options.live` 是 `() => !client.sessionId || sessions.isLive(client.sessionId)`（`index.ts:7683`）。定时器回调里抛出的异常不会被 promise 链捕获，Node 直接 `uncaughtException` → 进程退出。定时器每 `MB_SSE_HEARTBEAT_MS`（默认 15s）对每条流各跑一次，`sessions.isLive` 一旦因为数据目录不可读/内存压力抛一次，整台服务就没了（这是"每条流都在轮询同一个易错函数"的放大结构）。
- 状态：**已证实**（代码结构）；`sessions.isLive` 抛错的可达性标**疑似**（未在其内部找到显式 throw，但它是读盘/读 DB 的路径）。
- 最小修复方向：把 `options.live()` 也包进同一个 try，异常按"流已失效"处理（`close()`）；或在 `openSseHeartbeat` 里 `try { ... } catch { close() }` 包住整个回调体。

### 6. 浏览器下载：响应头长度来自记录的字节数，水体来自磁盘；不相等就挂住或截断

- 位置：`server/routes/browser-viewers.ts:186-200`
- 代码：

```ts
    const file = deps.viewers.download(browser, download![2]!);
    if (!file?.path) return json(res, 404, { error: "That download is not available." });
    const saved = file.path;
    res.writeHead(200, {
      "content-type": "application/octet-stream",
      "content-length": String(file.receivedBytes),
      ...
    });
    await new Promise<void>((resolve) => {
      const reading = createReadStream(saved);
```

- 触发条件 → 后果：
  1. `receivedBytes` 是 CDP 下载进度记录下来的字节数，不是 `statSync(saved).size`。文件比记录短（下载被中止、磁盘写入未落全、记录先于 finalize 落库）→ 声明的 `content-length` 大于实际写入量，`pipe` 结束后 Node 不会补字节，浏览器报 `ERR_CONTENT_LENGTH_MISMATCH` 或一直等；文件更长 → 写出量超过声明值，Node 侧报写越界。
  2. `!file?.path` 的 404 分支不删除已落盘的文件；`download` 记录的条目也没有过期清理，反复失败的下载会一直占盘。
- 状态：**疑似**（头/体来源不一致是确定的；记录与实际字节是否会长久不一致取决于 `browser/cdp/downloads.ts` 的 finalize 时序，未逐行核对）。
- 最小修复方向：以 `open(saved)` + `fstat` 得到的 size 作为 `content-length`（同时把 TOCTOU 变成"打开后基于 handle 读"），并对 404/失配分支做 `rmSync`。

### 7. 备份工件只靠"有请求"回收；4 个槽位是全局的，可被他人占满

- 位置：`server/workspace-backup-http.ts:42-56, 58-80, 126, 148-152`
- 代码：

```ts
  const artifacts = new Map<string, Artifact>();
  ...
  function reclaimAbandoned() {
    const root = join(options.dataDir, ".backups");
    ...
  }
  try { reclaimAbandoned(); } catch {}      // 只在构造时跑一次
  function expire() {
    for (const [id, artifact] of artifacts) {
      if (artifact.expires > Date.now()) continue;
      remove(id, artifact);              // 只在 get()/replacePrevious() 里被调用
    }
  }
  ...
          if (artifacts.size >= 4) throw failure("There are already four backup files in progress. ...", 409);
```

- 触发条件 → 后果：
  1. `expire()` 只在处理下一个备份请求时执行，没有定时器；`reclaimAbandoned()` 只跑一次。进程崩溃/被 sleep 之后，`.backups/uploads/*.mengbotbackup`（每个最大 10GB）与导出文件会留到下一次有人点备份为止。
  2. `artifacts.size >= 4` 计的是**全部会话**的工件数，而 `owner(auth)` 只用于读取校验。一个管理员会话开 4 个（不下载、不取消）就能让另一个会话的 `/export` 与 `/upload` 在 1 小时内全部 409。
- 状态：**已证实**（计数范围与过期触发点都可逐行确认；第二点需要两个 admin 会话，Team Cloud 上成立）。
- 最小修复方向：`expiresAt` 用 `setTimeout(...).unref()` 主动清理（并在启动时无条件扫一遍 `.backups`）；把 4 的限制改成"按 `owner(auth)` 计数"。

### 8. 页面文件 token：FIFO 淘汰会杀掉仍在用的页面；token 与登录态无关

- 位置：`server/page-files.ts:126-137`（`folder()`）、`154-163`（`serve()`）
- 代码：

```ts
    folder(target: PageFilesTarget): string {
      const at = now();
      for (const [token, known] of tokens) if (at - known.used > DAY_MS) forget(token);
      let token = byTarget.get(keyOf(target));
      if (!token) {
        while (tokens.size >= MAX_TOKENS) forget(tokens.keys().next().value!);   // 插入序 = FIFO
        token = randomBytes(32).toString("base64url");
        byTarget.set(keyOf(target), token);
      }
```

- 触发条件 → 后果：
  1. `tokens` 是 `Map`，`keys().next()` 取的是**最早插入**的 key，而每条被访问时只更新 `used`（`164`），不重排。所以长期在看的那个页面（`used` 最新、`insert order` 最早）正是最先被淘汰的：一到 `MAX_TOKENS=5000` 个文档，仍在展示的页面开始整片 404，且 `byTarget` 也被 `forget` 一起删掉，只能等页面重载才会重新发 token。
  2. 授予只在 `folder()` 时发生，之后与 session 生命周期完全脱钩：`sessions.onSessionRevoked`（`index.ts:1994`）只清 SSE/browser/desktop-viewer，不清 `page-files` 的 token。登出/吊销/换人后，只要拿到过那个 URL，24 小时内仍可读该文档的全部文件。
- 状态：**已证实**（Map 迭代顺序与 `forget` 的连带删除是语言规范；未挂吊销钩子也是代码事实）。
- 最小修复方向：淘汰改成真 LRU（命中时 `delete`+重插，或按 `used` 找最小者）；把 `forget` 挂到 `closeSessionStreams`/`onSessionRevoked` 上，按 `target.threadId` 批量失效。

### 9. 静态文件：同步整文件读、`..` 字符串剥离、未知路径一律 200

- 位置：`server/static-files.ts:26-48`
- 代码：

```ts
export function serveStatic(res: ServerResponse, path: string, staticDir: string | null): boolean {
  if (!staticDir) return false;
  const safe = PAGES[path] ?? path.replace(/\.\./g, "");
  const file = join(staticDir, safe);
  try {
    const data = readFileSync(file);          // 整个文件同步读进内存
  ...
  } catch {
    try {
      const data = readFileSync(join(staticDir, "index.html"));   // 任何未知路径都 200
```

- 触发条件 → 后果：
  1. 每个静态请求都在事件循环上做一次 `readFileSync`（大 chunk/js 有数 MB），并发拉页面时会串行化整台服务；这条路由在鉴权门之前（`index.ts:5363`），所以完全不受会话约束。
  2. `path.replace(/\.\./g, "")` 是"删字"而不是"校验"：合法名字里带 `..` 的 URL 会被改写（例如 `/a..b.js` → `/ab.js`），而真正需要拦的东西靠 `join` 的归一化兜住——两件事都不该由一个 replace 承担（这条目前没被绕过，但它是"看着像防御其实不是"的写法，改动一次就会漏）。
  3. 未知路径一律 200 + index.html：所有资源 404 被伪装成页面，`/assets/<missing>.js` 也会拿到 HTML，前端按 `text/html` 解析，故障定位被掩盖；同时这条"什么都 200"的路径是未鉴权的。
- 状态：**已证实**（三条都能从这 20 行里直接读出）。
- 最小修复方向：用 `createReadStream` + `stat` 代替 `readFileSync`；`safe` 改成白名单校验（`/^/(?:assets/)?[\w./-]+$/` 且 `join` 后 `startsWith(staticDir + sep)`）；资源类扩展名缺失时回 404 而不是 index.html。

### 10. 保存路径：每次变更都在请求栈里同步全量序列化+fsync；原子写少了目录 fsync

- 位置：`server/store.ts:695-708`、`server/atomic.ts:51-75`
- 代码：

```ts
// store.ts:694-700
  private saveBotsSoon() { saveSoon(this.botsFile, () => this.saveBots()); }
  private saveBots(bots: BotRecord[] = this.bots, registerSections = true) {
    if (registerSections) this.rememberSections([...this.bots, ...bots].map((bot) => bot.section));
    this.botsFile.write(JSON.stringify(bots.map(...)));
  }
```

```ts
// atomic.ts:51-61
export function writeFileAtomic(path: string, data, options = {}) {
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  ...
    if (options.durable !== false) fsyncSync(fd);
    closeSync(fd);
    renameWithRetry(tmp, path);      // 目录本身从未 fsync
```

- 触发条件 → 后果：
  1. `commitBotChange`/`commitGroupChange` 走的是 `saveBots()`（不是 `saveBotsSoon`），即每个 bot 显示字段的 PATCH 都要：全量 `JSON.stringify(所有 bot 及其 tasks)` + 建临时文件 + `fsyncSync`（注释自己写"~4ms"）+ rename。bot 多、任务多时单次可达数十 ms，期间事件循环完全停住（含 SSE 与回合推进）。
  2. 只 `fsync` 了文件内容，没有 `fsync` 所在目录：POSIX 上 rename 之后掉电，可能得到"新文件不存在、旧文件也没了"的状态，与文件头注释"reader sees the whole old or the whole new file"对崩溃的承诺不符（对进程崩溃成立，对掉电不成立）。
- 状态：**已证实**（同步调用链与缺失的目录 fsync 都是代码事实；性能量级取决于 bot 数量）；掉电后果标**疑似**。
- 最小修复方向：显示字段的变更统一走 `saveBotsSoon()`（`save-batch` 已有现成机制），把 `durable:false` 用于非关键字段；`writeFileAtomic` 在 POSIX 上补 `fsync` 父目录。

### 11. 上传落盘点：文件名清洗只在一半路径上做，部分失败留残目录

- 位置：`server/browser-upload.ts:53-85`（`namedUploadPaths`）、`125-134`（`storeUploads`）
- 代码：

```ts
// :59-77
    const prepared = files.map(({ file, name: given }) => {
      const name = given && basename(given) === given ? given : everyFile ? basename(file) : null;
      if (!name || (name === basename(file) && !everyFile)) return { file };
      ...
      const dir = join(folder, randomUUID());
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      created.push(dir);
      const named = join(dir, entry.name);      // 只保证"没有斜杠"，其它一律不校验
      await copyUpload(entry.source, named, entry.file);
```

```ts
// :125-133
export function storeUploads(files, folder, now = Date.now()): string[] {
  sweepNamedCopies(folder, now);
  return files.map(({ name, bytes }) => {
    const dir = join(folder, randomUUID());
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const path = join(dir, safeFileName(name));
    writeFileSync(path, bytes, { mode: 0o600 });
    return path;
  });
}
```

- 触发条件 → 后果：
  1. `namedUploadPaths` 的校验只有 `basename(given) === given`：`".."`、`"."`、Windows 保留名（`CON`/`NUL`/`COM1`）、结尾带点或空格的名字全部通过。`".."` 会让 `join(dir,"..")` 归一到 `folder` 本身（`openSync(...,"wx")` 于目录 → EISDIR 失败）；`CON` 在 Windows 上打开的是设备（Node 的 `wx` 在设备上会抛错但错误来自系统调用）。这类失败发生在 **`storeUploads`/`copyUpload` 之后**，`paths` 还没返回，调用方的清理逻辑（`browser-viewers.ts:98`）根本走不到。
  2. `storeUploads` 是 `map`+逐条写：第 3 个文件失败时前两个目录已建好且没有任何回滚（无 `try`）。`sweepNamedCopies` 只按 24h 过期清，所以残目录至少留一天。
- 状态：**已证实**（`basename` 判断与无回滚都是代码事实；具体保留名的后果标**疑似**，未在 Windows 上逐名实测）。
- 最小修复方向：两个落盘点共用同一个 `safeFileName`（`browser/cdp/downloads.ts` 已有，`storeUploads` 用的就是它），`namedUploadPaths` 不要绕过它；两个函数都用"先建列表、失败即整体 `rmSync`"的写法。

### 12. `GET /api/sync` 每次都同步 walk 全部目录：大工作区上的同步风暴

- 位置：`server/cloud-sync-store.ts:60-75`（`walk`）、`117-137`（`botFolders`）；调用方 `server/routes/cloud-sync.ts:48-55`
- 代码：

```ts
// cloud-sync-store.ts:60-72
export function* walk(root: string, prefix = "") {
  let entries;
  try { entries = readdirSync(prefix ? join(root, ...prefix.split("/")) : root, { withFileTypes: true }); } ...
  for (const entry of entries.sort(...)) {
    ...
    const stat = lstatSync(join(root, ...path.split("/")), { throwIfNoEntry: false });   // 每文件一次同步 stat
```

```ts
// :120-135
    for (const botId of directories(base)) {
      for (const threadId of directories(join(base, botId))) {
        ...
        try { holdsFile = !walk(cloudPath).next().done; } catch {}   // 只为问"有没有文件"，却走完整棵树的第一层
```

- 触发条件 → 后果：桌面每轮同步都 `GET /api/sync`（`routes/cloud-sync.ts:48`），该 handler 调 `s.summary()` → `folders()` → `botFolders()`，对 **每个 bot × 每个 thread** 目录做一次 `walk`；`walk` 是生成器但每个条目一次同步 `lstatSync`（`nlink` 检查），并且对 `cloudPath` 下的文件名做 `sort`。轮询间隔很短（`/api/sync/changes` 默认 waitMs 60s，但 summary 是每轮都拉），工作区里几千个任务目录时这一条 GET 就是几千次同步 stat，事件循环被切碎，回合与 SSE 一起卡。
- 状态：**已证实**（同步 IO 在请求路径上是代码事实；量级取决于工作区规模）。
- 最小修复方向：`botFolders` 的结果按 `(botId,threadId,mtime)` 缓存，只在 `noteSyncBotTurn`/`noteChange` 时失效；`walk` 换成 `fs.promises.opendir` 的异步版本，或在 summary 里只读缓存表（`index.db` 已有 `files` 表）。

---

## 低

### 13. 归档里的符号链接被原样创建，导入器随后跟随

- 位置：`server/openmausbot-zip.ts:40`（`execFileSync("tar", ["-xf", archive, "-C", root])`）；消费方 `locateDataDir`（`26-32`）与 `previewOpenMausBot`
- 实测（本机 bsdtar 3.8.9）：我构造了含 `../escape.txt`、`dir/../../escape2.txt` 与 `link -> <临时目录外路径>` 的 tar，执行同样的 `tar -xf evil.tar -C root`：
  - `..` 条目被拒绝（exit 1，两处越界文件都没写出来）——**traversal 不成立**；
  - symlink 条目被**创建**：`root\link -> C:\...\target-outside`（exit 0）。
- 触发条件 → 后果：`extractArchive` 不拒绝链接条目；之后 `hasMarkers(dir)`/`previewOpenMausBot`/`importOpenMausBot` 用 `existsSync`/`readFileSync` 顺着链接读。所以一个构造的"备份包"可以指定导入器去读临时目录之外的 `bots.json`/`config.json`/`messages.db`（内容会进预览与导入结果）。仅限 admin，且目标文件得能解析成预期结构，所以影响面窄。
- 状态：**已证实**（提取行为是实测）；"能读出有用内容"取决于目标文件格式，标**疑似**。
- 最小修复方向：解压后先做一次 `lstat` 全树扫描，`SymbolicLink` 一律拒绝并整体删除（`workspace-backup.ts:560` 已经有这段检查，直接复用）。

### 14. `readZipDirectory` 按归档自述长度一次分配目录缓冲

- 位置：`server/zip-archive.ts:54-66`
- 代码：

```ts
    const directoryBytes = tail.readUInt32LE(eocd + 12);
    const directoryOffset = tail.readUInt32LE(eocd + 16);
    ...
      || directoryOffset + directoryBytes > eocdOffset
    ) throw new Error("The verified archive uses an unsupported ZIP layout.");
    const directory = Buffer.alloc(directoryBytes);
```

- 触发条件 → 后果：`directoryBytes` 只需小于"EOCD 偏移"，也就是可以接近整个文件大小（4GB 归档 → 近 4GB 的 `Buffer.alloc`）。当前唯一调用方都是"先校验 SHA-256 的固定来源"（`engine-standalone.ts:478`、`drivers/antigravity-runtime.ts:204`），所以现在打不到；但这是把"不可信长度"直接变成分配量的写法，一旦有用户提供的 zip 走这条路径就是一次瞬时 OOM。
- 状态：**已证实**（代码事实）；可达性为**疑似**（当前无用户提供的归档入口）。
- 最小修复方向：给 `directoryBytes` 一个明确上限（例如 `maxEntries * 46 + 4 * 1024 * 1024`），超出即按"unsupported layout"拒绝。

### 15. `/health` 未鉴权且绕过维护 hold

- 位置：`server/webhook-ingress.ts:103-105`（在 `claimRequest` 与 door 之前）
- 代码：

```ts
    if (req.method === "GET" && url.pathname === "/health") {
      return json(res, 200, { app: "mengbot-webhooks", ready: true });
    }
    if (door && await door(req, res, url)) return;
```

- 触发条件 → 后果：任何能连到 webhook 监听的人都能拿到"这是一个 mengbot webhook 接收器 + 就绪"，用于指纹识别；且这条答案在 `claimRequest?.()` 之前返回，即维护/写入冻结期间仍报告 `ready: true`，与"维护中"的真实状态不符。
- 状态：**已证实**。
- 最小修复方向：`/health` 只回 `{ok:true}`（或要求与 `manager` 同样的 secret），并把它放到 `claimRequest` 之后以便反映冻结状态。

### 16. webhook 监听地址由调用方给，不校验是否环回；失败尝试只记录不锁定

- 位置：`server/webhook-ingress.ts:172-193`、`95-155`
- 代码：

```ts
  const host = options.host ?? "127.0.0.1";
  ...
    server.listen(options.port, host, () => { ... });
```

- 触发条件 → 后果：`host` 传 `0.0.0.0` 时，`/hooks/wh_*` 与 BOT API 门（`bot-api-host.ts:193`）直接把能力和密钥校验面暴露到网络；这里没有任何 Origin/CSRF 概念（靠 URL 里的 secret 或 bearer），也**没有失败锁定**：`manager.recordUnauthorized`（`webhooks.ts:724`）只写一条尝试记录并计数，不降低后续请求的速率。secret 熵足够高，但"无限次尝试 + 无锁定"是不必要的暴露。
- 状态：**已证实**（`host` 无校验、无锁定都在代码里）；当前是否有人真的传非环回值标**疑似**（未找到传参点）。
- 最小修复方向：`host` 非环回时要求显式开关（如 `MB_WEBHOOK_PUBLIC=1`），或直接只允许环回、由前置反代转发；`recordUnauthorized` 加"同一 endpoint N 次/分钟后 429"。

### 17. TUNNEL_SOCKET 启动即无条件删除，且 socket 未收紧权限

- 位置：`server/index.ts:8383-8389`
- 代码：

```ts
if (TUNNEL_SOCKET) {
  if (process.platform !== "win32") rmSync(TUNNEL_SOCKET, { force: true });
  state.tunnelListener = createServer(IDLE_HTTP_SERVER, gzipTunnelReplies(handleRequest));
  upgrades.attach(state.tunnelListener, handleRequest);
  state.tunnelListener.listen(TUNNEL_SOCKET, () => { ... });
```

- 触发条件 → 后果：`TUNNEL_SOCKET` 来自环境变量；非 win32 上启动就 `rmSync` 该路径上的任何文件（`force: true` 连"不存在"的报错都吞掉），一个手滑的 `MB_TUNNEL_SOCKET=/home/me/something` 就会静默删掉用户的文件。`listen` 创建 socket 时未设 `mode`（Node 用 `0o777 & ~umask`），同机其他用户可连；虽然 `ipcPeer` 让这些请求一律按"已代理"处理（必须有会话，`request-auth.ts:186-189`），但"默认谁能连"仍应收紧。
- 状态：**已证实**（`rmSync` 无条件删除、无 `chmod`）。
- 最小修复方向：删除前校验 `TUNNEL_SOCKET` 位于数据目录内且 `lstat().isSocket()`；listen 前 `umask 0o077` 或 `listen` 后 `chmodSync(socket, 0o600)`。

### 18. 批写以 owner 对象为键；写失败只记日志、不再重试

- 位置：`server/save-batch.ts:5-8, 19-34`
- 代码：

```ts
const pending = new Map<object, () => void>();
export function saveSoon(owner: object, write: () => void): void {
  if (depth === 0) write();
  else pending.set(owner, write);      // 键是 owner 对象，不是文件路径
}
```

- 触发条件 → 后果：
  1. 两个不同 owner 对象写同一个文件时都会入队并先后执行，后者覆盖前者（现在 `OwnedFile` 的实例恰好是唯一 owner，所以还没触发；这是"以后再有人 `saveSoon(() => …)` 拿临时对象当键"就会静默丢写）。
  2. `writePending` 的 catch 只 `console.error` 并丢弃该函数；`pending` 里已经没有它了，注释说"the next save of the file retries it"——但如果此后进程退出（而这条路径正是崩溃/重启前的收尾），这次变更就永久丢失。
- 状态：**已证实**（代码事实）；第 1 点的实际后果标**疑似**（当前调用点唯一）。
- 最小修复方向：`pending` 改成 `Map<string /*文件路径*/, () => void>`；写失败的条目保留在队列里并在下一次 `writePending` 重试（加次数上限）。

### 19. BOT API 的等待循环不看客户端是否还在

- 位置：`server/bot-api-host.ts:180-190`
- 代码：

```ts
    const deadline = Date.now() + (call.wait === undefined ? waitMs : call.wait * 1000);
    for (;;) {
      if (dispatchError !== undefined) fail(502, COULD_NOT_ANSWER, dispatchError);
      if (settled) break;
      if (pendingCard(after())) return { status: 202, body: { thread: threadId, status: "needs_approval" } };
      if (Date.now() >= deadline) return { status: 202, body: { thread: threadId, status: "working" } };
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
```

- 触发条件 → 后果：调用方断连（Fly/Cloudflare 掐掉长静默连接、用户关闭终端）后，这个循环仍以 250ms 的节奏跑满 `deadline`（默认 50s，`wait` 最大 300s），每次 `after()` 都要 `store.messagesFor(threadId)` 复制整条会话再切。10 次/分钟的速率限制下，一条被打断的公网调用就白烧 1200 次全量转录读取。
- 状态：**已证实**（循环里没有任何 `req.socket.destroyed`/`res.writableEnded` 判断）。
- 最小修复方向：`door` 里加 `res.on("close", () => aborted = true)`，循环条件加 `!aborted`；同时把 `POLL_MS` 改成 store 的 `onChange` 订阅（`store.onChange` 已存在）。

### 20. Range 头不校验上界，越界 start 被归一成空响应

- 位置：`server/cloud-sync.ts:106-113`（对应路由 `server/routes/cloud-sync.ts:104-120`）
- 代码：

```ts
        const range = /^bytes=(\d+)-$/.exec(String(req.headers.range ?? ""));
        const start = range ? Math.min(Number(range[1]), file.size) : 0;
        res.writeHead(range ? 206 : 200, {
          ...
          "content-length": String(file.size - start),
          ...(range ? { "content-range": `bytes ${start}-${Math.max(file.size - 1, start)}/${file.size}` } : {}),
        });
        if (file.size === start) { res.end(); return; }
```

- 触发条件 → 后果：`Range: bytes=999999999999-`（或任何 `>= size` 的值）→ `start = size` → 返回 **206 + `content-length: 0` + `content-range: bytes <size>-<size>/<size>`**，这是不合法的响应（RFC 9110 要求这种情况回 416）；断点续传的客户端会把它当成"文件已传输完毕"或陷入重试。另外 `Number(range[1])` 对超长数字串返回 `1e30` 之类的浮点，`Math.min` 之后仍是 `size`，同样落进空响应分支。
- 状态：**已证实**（纯算术与分支）。
- 最小修复方向：`start >= file.size` 时回 `416` + `content-range: bytes */size`；`start` 先过 `Number.isSafeInteger`。

### 21. 页面文件的 CORS 预检不校验 token

- 位置：`server/page-files.ts:145-149`
- 代码：

```ts
      if (method === "OPTIONS") {
        res.writeHead(204, { ...SHARED_HEADERS, "access-control-allow-methods": "GET, HEAD, OPTIONS", "access-control-allow-headers": "Range", "access-control-max-age": "600" });
        res.end();
        return true;
      }
```

- 触发条件 → 后果：`OPTIONS /api/page-files/<任何 token>/<任何路径>` 都回 204 + `access-control-allow-origin: *`，token 校验在它之后（`154`）。这等于"预检永远通过"，让任意页面可以无阻力地对任何 page-files URL 发起实际请求（真正的门是后面的 token 校验，所以不构成越权，但它让 token 成为唯一防线，也让探测"这个 token 格式对不对"变得零成本）。
- 状态：**已证实**。
- 最小修复方向：`OPTIONS` 也先过 `TOKEN.test(token)` 与 `tokens.has(token)`，不合法回 404。

### 22. multipart 上传整体进内存；超限只断包装流

- 位置：`server/routes/browser-viewers.ts:62-86`（`uploadedFiles`）
- 代码：

```ts
  const limited = req.pipe(new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      done(bytes > UPLOAD_MAX_BYTES ? new UploadError(413, ...) : null, chunk);
    },
  }));
  req.once("error", (error) => limited.destroy(error));
  ...
    form = await new Request("http://upload.invalid/", { method: "POST", headers: {...}, body: Readable.toWeb(limited), duplex: "half" }).formData();
  ...
  return Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
```

- 触发条件 → 后果：`req.formData()` 会把整个 body 解析进内存——100MiB 上限 × 20 个文件（`UPLOAD_MAX_FILES`）在 `arrayBuffer()` 之后同时驻留，一次上传就是数百 MB 的常驻峰值；超限时只 `destroy` 了 `Transform`，底层 `req` 只靠 `res.setHeader("connection","close")`（`181`）收尾，若客户端不理会仍会继续往 socket 写。
- 状态：**已证实**（`arrayBuffer()` 与上限都是代码事实）。
- 最小修复方向：边解析边落盘（`storeUploads` 已经是"拿 bytes 写盘"，改成流式写入即可），或把上限从 100MiB 降到与单文件上限同量级。

### 23. body 截止时间只在 CLOUD_TEAM 下挂载

- 位置：`server/index.ts:5316`；实现 `server/body-deadline.ts:12-25`
- 代码：

```ts
const handleRequest = async (req: IncomingMessage, res: ServerResponse) => {
  if (CLOUD_TEAM) holdBodyDeadline(req, res);
```

- 触发条件 → 后果：桌面与自托管部署没有自己的 body 截止时间，只能靠 Node 的 `server.requestTimeout`（默认 300s）兜住"声明了 `Content-Length` 却永不发完"的请求。`holdBodyDeadline` 的设计（按声明长度 × 最小速率算）正是为了把 300s 压到 `55s + n`，在非 Cloud 部署上没生效：一条慢速 POST 可以占住一个 handler 5 分钟（`/api/workspace-backup/upload` 这类还会在 `operate()` 里长期持有全局互斥）。
- 状态：**已证实**（挂载条件是 `CLOUD_TEAM`）。
- 最小修复方向：无条件调用 `holdBodyDeadline(req, res)`（它对无 body 的请求（SSE/长轮询）已经早退，见 `body-deadline.ts:15`）。

### 24. 观众变化/会话吊销时逐条 `close()`，没有 drain

- 位置：`server/index.ts:1949-1955`（`audienceChanged`）、`1987-1993`（`closeSessionStreams`）
- 代码：

```ts
function closeSessionStreams(sessionId: string): void {
  browserLive.closeForOwner(sessionId);
  desktopViewer.closeForOwner(sessionId);
  for (const client of sseClients) {
    if (client.sessionId === sessionId) client.close();
  }
}
```

- 触发条件 → 后果：`close()` 直接 `res.end()`（`sse-fanout.ts:51-57`），此刻 `res` 里可能还压着未 flush 的帧（`writableLength` 最多 4MB）。会话被吊销或观众收窄时，这些帧要么被丢弃、要么被半写出去造成截断。重连靠 `since`/Last-Event-ID 补，但 `audienceChanged` 走的是"快照而非重放"（`index.ts:7706-7707`），所以对 member 是安全的；对 admin 会话吊销场景（不会再重连）则只剩截断。
- 状态：**已证实**（无 `end` 前 drain/allowed 判断）；实际截断概率标**疑似**。
- 最小修复方向：`close()` 里在 `res.end()` 前等一次 `drain`（有超时兜底），或先写一个终止帧再 `end`。

---

## 方法记录

- 只读：所有引用行号均来自本次实际 `read` 的内容；未修改任何源码。
- 本机实测两项（用于避免"猜 API 行为"）：
  1. **`readBody` 是否在客户端中断时挂死**：构造 half-body + `socket.destroy()`，Node 在 316ms 后让 `req` 触发 `error("aborted")`，`readBody` 正常 reject（`server/harness/http.ts:79`）。**结论：不是缺陷，未列入报告**（原本打算报"无 abort 监听导致 Promise 永挂"，实测证伪，已丢弃）。
  2. **系统 tar 是否拦住 `..` 与 symlink**：见第 13 条的实测结果（`..` 被 bsdtar 3.8.9 拒绝；symlink 被创建）。
- 检查过但**未发现问题**、因此未列入报告的面向（供下一轮省时间）：`server/request-auth.ts` 的 loopback/Host/Origin/Sec-Fetch 组合与 `CLIENT_ALLOW` 默认拒绝；`zip-archive.ts` 的 `..`/保留名/设备名校验与 `wx` 落盘；`workspace-backup.ts` 的 tar 校验（`preservePaths:false` + manifest 交叉核对 + symlink 拒绝）；`webhooks.ts`/`bot-api.ts` 的密钥比较（均是 hash + `timingSafeEqual`）；`page-files.ts` 的 `pageFilePath` 分段解码校验；`cloud-sync-rules.mjs` 的 `validWirePath`；`atomic.ts` 的重试与权限收紧；`sse-fanout.ts` 的 4MB 断线与 screen 帧丢弃策略；`upgrades.ts` 的握手超时与 early-bytes 上限。
