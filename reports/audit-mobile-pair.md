# 第二轮缺陷审计：手机端 / 远程访问边界

- 审计对象：`mengbot` @ 当前工作树（只读，未改源码；唯一写入为本文件）
- 审计范围：`src/mobile/**`、`src/pair/**`、`electron/phone*.mjs`、`electron/lending*.mjs`、`electron/share*.mjs`、`electron/shared-computer-access.mjs`、`electron/companion*.mjs`（不含 `*.test.* / *.node-test.*`）
- 邻接取证（仅为验证"借用期间能做什么 / 谁能借用"，结论落点仍在上列文件）：`electron/lent-*.mjs`、`electron/computer-sharing.mjs`、`companion/src/*.ts`、`electron/local-origin.cjs`、`electron/environments.cjs`、`electron/open-at-login.mjs`
- 与第一轮去重：`reports/audit-electron.md` 已覆盖 `workspaces:*` 的 userActivation 门（其中第 6 条）、`chromeRail.owns` 对 `workspaces:make-home/remove` 的门、`executeSharedOperation` 的路径校验（结论：扎实）、`.tmp` 写入竞态；`reports/audit-renderer.md` 已覆盖 `use-mobile-route.back()` 死返回与 1 秒点击窗口；`reports/FIX-REPORT-2026-11-17.md` 已修。本报告只列**新**问题，凡与上述重叠的点一律跳过。
- 方法：逐文件读 + 定向 grep 追调用链；每条给 `文件:行号`、真实代码片段、触发条件→后果、最小修复方向，并标注「已证实 / 疑似」。

---

## 总表（按严重度）

| # | 严重度 | 状态 | 位置 | 一句话 |
|---|---|---|---|---|
| 1 | 高 | 已证实（授权层） | electron/shared-computer-access.mjs:300-303 + electron/lent-screen-tools.mjs:34-36 + electron/lent-screen-presence.mjs:19-25 | 只借"应用与屏幕"即可 `launch_app`+`type_text` 拿到任意命令执行，绕开独立的"终端"开关 |
| 2 | 中 | 已证实 | electron/computer-sharing.mjs:162-170, 600-614, 630-648 | 自己的 Cloud 首次登录即自动获得 home（可写）+ Chrome 控制 + 本机出网，不经过任何确认对话框 |
| 3 | 中 | 已证实 | electron/computer-sharing.mjs:824-834 + electron/main.mjs:1566 + electron/open-at-login.mjs:39-59 | 借用授权跨重启自动恢复，并静默写入"开机自启（隐藏窗口）"项 |
| 4 | 中 | 已证实 | electron/companion-origin-gateway.mjs:8-9, 256-287, 366 | 8812 出站网关：固定端口、不校验对端身份、原样转发入站头 |
| 5 | 中 | 已证实 | electron/computer-sharing.mjs:566-572, 837-846, 863 | 借用结束/换号/退出时"再见"只发一次且吞错；`close()` 干脆不通知，对端仍认为本机在借用 |
| 6 | 中 | 已证实 | src/pair/PairPage.tsx:26-29, 53, 57-68 | 桌面端配对页对 `#code=` 链接**无点击**自动登录（浏览器端才要求确认） |
| 7 | 中 | 已证实 | src/mobile/use-mention-link.ts:21 + src/mobile/mobile-route.ts:17-27 | 手机深链的 `mention` 只转义引号就拼进 CSS 属性选择器；且切换会话时不清 `mention` |
| 8 | 中 | 已证实 | src/mobile/use-mobile-route.ts:9-11 + src/App.tsx:109-131 | `?chat=<id>` 深链从不 dispatch 选中，URL 说"在会话里"、画面是上一个会话 |
| 9 | 中 | 疑似（可复现窗口明确） | electron/companion.mjs:172, 219-237, 79-92 | 每次启动的控制令牌在确认 8811 的 pid 之前就随请求发给该端口 |
| 10 | 低 | 已证实 | electron/local-origin.cjs:28-31 + electron/main.mjs:2450, 2489, 2605 | `localOnly` 只比 origin，不要求主框架（同源子框架同样能调剪贴板/文件/麦克风通道） |
| 11 | 低 | 已证实 | electron/companion.mjs:369-382, 385-390 | 撤销设备 / 云端桌面 / 浏览器控制三个通道吞掉失败并回旧 state，界面可能与真实权限相反 |
| 12 | 低 | 已证实 | src/lib/session.ts:79-84 + src/main.tsx:41 | `/pair#code=%`（非法百分号转义）抛 URIError，配对页直接白屏 |
| 13 | 低 | 已证实 | companion/src/index.ts:242 + electron/companion.mjs:191-199 | 独立运行时把控制令牌打进 stdout，而 stdout 被主进程写进桌面日志（与"never in logs"注释相反） |
| 14 | 低 | 已证实 | electron/computer-sharing.mjs:443-444 | 手连服务器可拿到本机 hostname 与共享文件夹 basename |
| 15 | 低 | 已证实 | companion/src/index.ts:218-219 + electron/companion.mjs:265-279 | 关闭远程访问只"杀进程"，8810/8811 在 stop() 返回前仍可能在监听，无释放确认 |

---

## 1. [高] 借"应用与屏幕"= 任意命令执行：`terminal: false` 形同虚设

**位置**：`electron/shared-computer-access.mjs:300-303`、`electron/lent-screen-tools.mjs:34-36`、`electron/lent-screen-presence.mjs:19-25`

```js
// shared-computer-access.mjs:300-303
if (["computer_tools", "computer_call"].includes(operation.action)) {
  if (grant.computer !== true) throw new Error("Computer control is not enabled for this server");
  return (await cua()).call(operation, signal);
}
// shared-computer-access.mjs:296-299 —— 只有 run_command 才看 grant.terminal
if (operation.action === "run_command") {
  if (grant.terminal !== true) throw new Error("Terminal access is not enabled for this server");
```

```js
// lent-screen-tools.mjs:34-36（屏幕授权的工具白名单：不限制被启动的 app）
type_text: { ...target, ...element, ...at, delay_ms: INTEGER, delivery_mode: DELIVERY, scope: SCOPE, text: TEXT },
set_value: { ...target, ...element, value: TEXT },
launch_app: { bundle_id: ID, name: ID, creates_new_application_instance: BOOLEAN, urls: WEB_URLS },
```

```js
// lent-screen-presence.mjs:19-25 —— launch_app 不算"抢前台"，所以人在用电脑时也不拦
export function takesForeground(name, args) {
  const given = args && typeof args === "object" ? args : {};
  if (READS.has(name) || name === "launch_app" || name.startsWith("browser_")) return false;
  ...
  return !Number.isSafeInteger(given.pid);   // 给了 pid 就不算前台
}
```

**触发条件 → 后果**（grant 里 `computer: true, terminal: false`，即用户在 `lending-dialogs.mjs:34-39` 的"Let your Clouds run commands on this computer?"上选了 **Cancel**）：

1. `computer_call {tool_name:"launch_app", arguments:{name:"Terminal"}}`（Windows 用 `name:"powershell.exe"`）—— 白名单允许，`takesForeground` 返回 false，所以人不离开也能执行；
2. `computer_call {tool_name:"list_windows"}` 取新窗口的 `pid`；
3. `computer_call {tool_name:"type_text", arguments:{pid, text:"<任意命令>\n"}}` —— `type_text` 在白名单里，给了 pid 就不需要前台。

结果：以登录用户身份执行任意命令，**与"终端"这个独立权限开关矛盾**，也与 `lending-dialogs.mjs:10` 的文案（"Terminal: off"）矛盾。`computer` 的确认文案只写了"can view your screen and operate logged-in apps"，没有写"等于任意命令"。

**状态**：授权层与工具白名单层**已证实**（三段代码都在链上，无任何终端类 app 过滤）；最后一步的按键注入依赖 cua-driver 行为，本轮未实机跑（未取得 driver），故整体标"已证实（授权层）"。

**最小修复方向**（任一即可，建议 1+3）：
1. `lentScreenArguments` 对 `launch_app` 增加终端类黑名单（`Terminal`/`iTerm`/`Warp`/`powershell`/`cmd`/`wt`/`bash`/`xterm` 等 bundleId 与 name 前缀），并在 `executeSharedOperation` 里与 `grant.terminal` 联动：`grant.terminal !== true` 时直接拒；
2. `type_text`/`press_key`/`hotkey` 的目标 pid 若属于终端类 app，同样要求 `grant.terminal`；
3. 把 `lending-dialogs.mjs:11` 的说明改成"Computer control: can operate any app — that includes running commands"，让授权文案与实际能力一致。

---

## 2. [中] 自己的 Cloud 第一次登录就自动拿到 home（可写）+ Chrome + 出网，没有任何确认

**位置**：`electron/computer-sharing.mjs:162-170`（`automaticGrant`）、`600-614`（`saveCloud`）、`630-648`（`automaticPass`）

```js
// computer-sharing.mjs:162-170
export function automaticGrant({ kept = [], home = null, screen = false, projects = [], terminal = false }) {
  ...
  return { folders: [...byPath.values()].slice(0, 20), screen: screen === true, internet: true, chrome: true, terminal: terminal === true };
}
// computer-sharing.mjs:633-643（automaticPass：home 以 write:true 参与）
const [[homeFolder = null], screenLent, projectFolders] = await Promise.all([
  lendable([{ id: randomUUID(), path: home, write: true, home: true }]), ...
const wanted = automaticGrant({ kept: keptFolders, home: homeFolder, screen: screenLent, ... });
if (!lendsAsWanted(kept, wanted)) lendNow(env, current, kept, wanted);
```

**触发条件 → 后果**：登录自己的 Cloud（`ownClouds()` 命中 `lendingTarget.cloud`）后，`automaticPass` 直接 `lendNow → store → run`，**不经过** `lending-dialogs.confirmServerAccess`（该对话框只出现在 `main.mjs:2913` 的 `sharing:save`，即"手动选择服务器"那条路径）。默认借出的是：整个 home 目录（可写）+ 应用与屏幕（若本机 computer control 可用）+ 用本机 IP 出网 + 接管用户已登录的 Chrome（`chrome: true`）。

- `internet: true` 意味着对方 bot 的网页流量从本机 IP 出去（`device-link.mjs:43` 的 `lends` 判定）；
- `chrome: true` 意味着对方可以驱动一个**登录着本人在线账号**的浏览器 —— 侧车注释自己承认这是"不同风险"（`companion/src/routes.ts:33-38`：`browserControlAccess` 之所以单独授权，正因为"normally signed into the person's real accounts"）；而一侧要求**逐设备显式开启**，桌面这一侧却**默认打开**。
- home 可写只挡 `insideHomeSettings`（首段隐藏文件 / Library / AppData，`shared-computer-access.mjs:62-65`），文档、照片、`~/.env`、项目源码都在可读可写范围内。

**状态**：已证实（代码里没有任何"首次自动借出前询问"的分支；`saidNo`/`paused` 只处理"曾经关过"的人）。

**最小修复方向**：`automaticGrant` 首次（该 accountId 没有已存 grant）不要预置 `chrome/internet`，并把首轮 `lendsAsWanted` 失败时的 `lendNow` 换成"弹一次本机对话框确认 home+chrome+internet"；或至少把 `chrome: true` 改成 `false`、把 `internet` 改成 opt-in，与手机侧 `browserControlAccess` 的默认值对齐。

---

## 3. [中] 借用授权跨重启自动恢复，并静默添加"开机自启（隐藏窗口）"

**位置**：`electron/computer-sharing.mjs:824-834`（`start`）、`411-413`（`run` 的放行条件）、`electron/main.mjs:1566`、`electron/open-at-login.mjs:1-3, 39-59`

```js
// computer-sharing.mjs:824-834
start({ maintainer = true } = {}) {
  const automatic = lentAutomatically();
  for (const env of environments()) {
    const grant = records[env.id];
    if (!validRecord(grant)) continue;
    if (grant.cloud) { if (!automatic.has(env.id) && cloudLendingVerdict(...).allow) run(env, grant); }
    else if (maintainer && !maintainerOff) run(env, grant);
  }
  ...
  void lendAutomatically();
}
// main.mjs:1566
onChange: summary => { lendingIndicator().update(summary); loginItem.follow(summary.lending.length > 0); },
// open-at-login.mjs:1-3
// While this computer is lent, the app starts with the person's session, out of sight, so My Cloud's bots can use it
// again after a restart without anyone opening it. ...
```

**触发条件 → 后果**：`records` 从 `computer-sharing.json` 读出（`218-224`），只要 grant 还在 `enabled: true`、且 Cloud 账号仍是对的那个，**下次启动立刻恢复借用**，没有任何"再次确认"。同时 `loginItem.follow(true)` 在 macOS（`open-at-login.mjs:56`）`/ Linux（`43-46`）/` Windows（`49-53`）写入一条带 `--mengbot-hidden` 的登录项：**登录即在后台无窗口运行，等对端下发 job**。对端（甚至是被盗的 Cloud 会话）由此获得"重启/重登后自动续期"的持久化路径；用户只在第一次点过"允许"。

**状态**：已证实（`follow` 有 `declined` 与 `MARK` 保护，不会删用户自己的登录项——这部分做得好；问题在**默认续期无声**）。

**最小修复方向**：`start()` 对 `grant.cloud` 的自动恢复加"本启动会话已确认"标记（例如首次恢复时在托盘图标/通知里给一次明确提示，或要求重启后第一次 `run` 由人点一下 Resume）；把 `loginItem.follow` 与"用户是否选了开机自启"解耦，或在 Settings 里显式展示"借用期间会开机自启"。

---

## 4. [中] 8812 出站网关：固定端口、零对端校验、原样转发入站头

**位置**：`electron/companion-origin-gateway.mjs:8-9, 256-287, 366`（配合 `electron/managed-companion-guardian.mjs:125-130`）

```js
// companion-origin-gateway.mjs:8-9
export const MANAGED_COMPANION_ORIGIN_HOST = "127.0.0.1";
export const MANAGED_COMPANION_ORIGIN_PORT = 8812;
// :256-266 —— 处理函数只判断"是否还在服务"和"目标进程是否活着"，不看来源
const server = createServer((incoming, outgoing) => {
  if (!accepting || !isTargetAlive(target)) return unavailable(outgoing);
  const upstream = request({
    headers: endToEndHeaders(incoming.headers),   // 入站头原样（仅去 hop-by-hop）
    method: incoming.method,
    path: incoming.url,
    socketPath: target.socketPath,
    ...
// :366
server.listen({ exclusive: true, host: originHost, port: originPort });
```

**触发条件 → 后果**：任何本机进程（Windows 上还包括**同机其他用户**：loopback 不做用户隔离）都可以把 127.0.0.1:8812 当成"通往 companion 侧车私有 socket"的现成入口；端口号是常量、不随机、创建即监听。侧车自己的鉴权（`companion/src/proxy.ts:275-302`：有 `Origin` 就 403、否则要 device bearer）仍然生效，所以**不是绕过鉴权**，但（a）它把"只有 Electron 能到"的私有 socket 扩大为同机可达；（b）它把入站 `Host`/`Range`/`Content-Type`/`Last-Event-ID` 等原样交给侧车，侧车再以"本机 loopback 值得信任"的身份向 8799 发请求（`proxy.ts:1-3` 注释、`:235` `hostname: "127.0.0.1"`），请求形态的可控面比直连 8810 更大。

**状态**：已证实（无 peer 校验、无 `incoming.socket.remoteAddress` 检查、无 `Origin` 校验、固定端口）。

**最小修复方向**：`createServer` 里加 `incoming.socket.remoteAddress` 与 `os.userInfo()`/`process.getuid()` 无关的**对端凭证**：让 guardian 生成一次性 `x-mengbot-guardian-nonce` 并只经 argv/管道传给 cloudflared（现有 `tokenFile` 通道可复用），网关无该头即 403；或直接用随机端口 + 只在 guardian 内部转发（cloudflared `--url` 支持随机端口）。

---

## 5. [中] "借用结束"只靠对端推断：再见消息一次性、吞错，退出时干脆不发

**位置**：`electron/computer-sharing.mjs:566-572`（`disconnect`）、`837-846`（`leaveAccount`）、`863`（`close`）

```js
// computer-sharing.mjs:566-572
const disconnect = (env, grant, resumes = false) => {
  stop(env.id);
  if (resumes && sleepsHere(env) && sleepGate(env).asleep()) return;
  if (!grant?.secret) return;
  const told = request(env, `/api/shared-computers/${grant.id}/disconnect`, resumes ? { paused: true } : {}, undefined, grant.secret).catch(() => {}).finally(() => { goodbyes.delete(told); });
  goodbyes.add(told);
};
// :863
close() { closed = true; for (const id of running.keys()) stop(id); syncAsking(); asks.close(); },
```

**触发条件 → 后果**：
- 用户点"Pause"/"Revoke" → 本地 `stop()` 立刻生效（正确），但服务器的 `disconnect` 若超时/断网/Cloud 睡眠（`568` 直接 `return`），**没有重试**，对端界面上这台电脑仍是"正在借用"；`goodbyesDone()`（`:785`）只等 promise 落地，不等语义成功。
- 换账号（`leaveAccount`）与关窗口/退出（`close`）**完全不发** `disconnect`（注释说"Nothing is told to them"是有意的），因此"借用结束"事实上由对端的超时/推断决定；配合 #3 的自动恢复，用户很容易以为"我关了它就结束了"。
- 崩溃 / `taskkill` 同样不发。

**最小修复方向**：`disconnect` 增加一次带 backoff 的重试（2 次即可），失败写入本地待办（下次启动首包补发）；`close()` 在 `app.before-quit` 里对每个 `running` 的 grant 发一次带 200ms 预算的 disconnect；UI 上把"Paused/Stopped（本机）"与"对端已确认断开"分开显示。

---

## 6. [中] 桌面端配对页对 `#code=` 链接无点击自动登录

**位置**：`src/pair/PairPage.tsx:26-29, 53, 57-68`

```tsx
// PairPage.tsx:26-29
/** Only the desktop app pairs from a link at once; a browser asks, so a sent link cannot sign it in unseen. */
export function pairsAutomatically(initialCode: string | null, desktop = typeof window !== "undefined" && Boolean(window.ogb?.workspaces)): boolean {
  return Boolean(initialCode) && desktop;
}
// :53, 57-68
const [opening, setOpening] = useState(() => pairsAutomatically(initialCode));
useEffect(() => {
  if (!opening || !initialCode) return;
  void pairWithCode({ code: initialCode, label, attemptId }).then((result) => {
    if (result.ok) { location.replace(pairedDestination(location.search)); return; }
    ...
```

**触发条件 → 后果**：在桌面窗口里打开任意形如 `…/pair#code=XXXX-XXXX-XXXX` 的链接（聊天里发的、Cloud 页跳的、`shell.openExternal` 之外的任何路径），页面**不做任何确认**立即兑换凭据并登录 —— 与浏览器侧"必须点 Continue 才兑换"（`BrowserSignInPage.tsx:11-21`）相反。"desktop"的判据是 `window.ogb?.workspaces` 是否存在，而该桥在**远端服务器页面**里同样存在（preload 对所有受信 origin 注入），因此"这是桌面应用"并不等于"这是本人本机可控的页面"。

**状态**：已证实（代码路径明确；风险取决于 `#code=` 的来源：短时效 + 一次性把影响限制在"新码被立刻消费"）。

**最小修复方向**：桌面端改成与浏览器一致——显示"Connect to <server>?"按钮再兑换；若确要自动，至少要求 `#code` 来自 main 自己发起的导航（由 main 在 `will-navigate` 里比对 `pendingPairCode`，而不是页面自己判断）。

---

## 7. [中] 手机深链的 `mention` 只转义引号就拼进 CSS 选择器；切会话不清 `mention`

**位置**：`src/mobile/use-mention-link.ts:21`、`src/mobile/mobile-route.ts:17-27`、`src/mobile/use-mobile-route.ts:30-40`

```ts
// use-mention-link.ts:19-28
const tick = () => {
  if (cancelled) return;
  const row = document.querySelector<HTMLElement>(`[data-message-id="${mentionId.replace(/"/g, '\\"')}"]`);
  if (row) { row.scrollIntoView(...); row.setAttribute("data-mention-flash", ""); ... }
// mobile-route.ts:25-27 —— 只改 chat，不动 mention
export function phoneChatSearch(search: string, id: string): string { return withChat(search, id); }
```

**触发条件 → 后果**：
1. `mentionId` 直接来自 URL（`use-mobile-route.ts:12-14`；无长度/字符集校验，`readPhoneMention` 只 `trim()`）。只转义 `"` 不转义 `]` 与 `\\`，所以 `?chat=a&mention=x"]:not([data-message-id])` 之类会把选择器"逃逸"成指向别的元素，被 `scrollIntoView` + 写入 `data-mention-flash`；`\\` 结尾则让 `querySelector` 抛 `SyntaxError`，异常发生在 `useEffect` 的 `tick()` 里（`onClick`/`effect` 未 try/catch）→ 该 effect 抛错，深链场景下会打掉这一屏的渲染。
2. `open(id)`（`use-mobile-route.ts:30-40`）只 `set` `chat`，**保留** `mention`：从 `?chat=A&mention=M` 点进会话 B 后 URL 变成 `?chat=B&mention=M`，`MentionsJump`/`useMentionLink` 会拿着 A 的消息 id 去 B 里找（找不到就重试 20 次并永久留在 URL 里），刷新即重放。

**状态**：已证实（未做转义/校验；未见任何上游把 `mention` 限定为 UUID）。

**最小修复方向**：`readPhoneMention`/`readPhoneChat` 用 `^[\w-]{1,64}$` 校验并丢弃非法值；定位改用 `Array.from(document.querySelectorAll("[data-message-id]")).find(el => el.dataset.messageId === mentionId)`（不做选择器拼接）；`open()` 里 `phoneChatSearch` 之后清掉 `mention`。

---

## 8. [中] `?chat=<id>` 深链从不真正切换会话

**位置**：`src/mobile/use-mobile-route.ts:9-11, 30-40`、`src/App.tsx:109-131`

```ts
// use-mobile-route.ts:9-11
const [chatId, setChatId] = useState<string | null>(() =>
  typeof window === "undefined" ? null : readPhoneChat(window.location.search),
);
// App.tsx:109-131 —— chatId 的全部消费者：抽屉开合、返回手势、mention 定位
const phoneRoute = usePhoneRoute(phone);
setDrawerOpen(phoneRoute.chatId === null);
useEdgeSwipeBack(phone && phoneRoute.chatId !== null, phoneRoute.back);
useMentionLink(phone, phoneRoute.chatId, phoneRoute.mentionId, phoneRoute.consumeMention);
```

**触发条件 → 后果**：全仓 `PHONE_CHAT_PARAM` 只出现在 `mobile-route.ts`（grep 全量 `location.search` 后确认没有第二处读取，`src/lib/session.ts` 只处理 `code/signin/email`）。所以带 `?chat=<id>` 进站时：`chatId` 被置上 → 抽屉关闭、进入"会话中"布局、返回键可用，但**没有任何 `dispatch({type:"select"})`**，实际渲染的是 `state.selectedId`（上次持久化选中的会话，`App.tsx:184-186`）。两条后果：(a) 分享/通知里的会话深链打开的是**别的会话**（用户以为打开了链接，实际看见自己上次的对话）；(b) `?chat=x&mention=y` 的"滚到那条消息"逻辑在错的会话里跑，永远定位不到。

**状态**：已证实（以"无调用者"为证据，附全量 grep 结果；不是推断）。

**最小修复方向**：`usePhoneRoute` 在 `chatId` 变化时回调 `onOpenChat(id)`，由 `App.tsx` 校验该 id 存在于 `state.bots/groups` 后 `dispatch({ type: "select", id })`；无效 id 用 `replaceState` 去掉参数（与第一轮 `back()` 的修复保持一致）。

---

## 9. [中] 控制令牌在确认 8811 的 pid 之前就发出去了

**位置**：`electron/companion.mjs:172`（生成）、`79-92`（`control()` 无条件带令牌）、`219-237`（先请求后校验 pid）

```js
// companion.mjs:172
controlToken = randomBytes(32).toString("base64url");
// :79-92
async function control(method, urlPath, body, { timeoutMs = 4_000 } = {}) {
  const options = { method, signal: AbortSignal.timeout(timeoutMs),
    headers: { "x-mengbot-control-token": controlToken } };
  ...
  const res = await fetch(`http://127.0.0.1:${CONTROL_PORT}${urlPath}`, options);
// :219-237 —— 令牌已经发出去了，才检查 /state 的 pid
for (let i = 0; i < 40; i++) {
  const state = await control("GET", "/state");
  if (state?.pid !== undefined && child.pid !== undefined && state.pid !== child.pid) { ... }
```

**触发条件 → 后果**：启动瞬间若 8811 被别的本机进程占用（上一个残留的侧车、别的用户的应用、任何绑定该端口的程序），第一次 `GET /state` 就会把**本次启动的控制令牌**交给它。之后真正的侧车因 `EADDRINUSE` 退出、`start` 报错——令牌看似"没用武之地"；但只要抢占者稍后释放端口并让侧车起来（`companion-autostart.mjs` 会在 5/15/30 秒后重试，`COMPANION_AUTOSTART_RETRY_DELAYS_MS`），同一个令牌在**同一次启动内**依然有效，抢占者即可调 `/pairing`（开/关配对窗）、`/devices/<id>`（撤销）等控制面操作。

**状态**：疑似（令牌泄漏**已证实**：代码在 pid 校验前就带头发送；"泄漏后仍可利用"依赖抢占者的时机，未实机复现）。

**最小修复方向**：启动阶段先用**无令牌**的 `GET /state`（`/state` 本来就是可无凭证读取的身份探测，见 `companion/src/control.ts:161-162` 的 `pid` 字段）确认 pid，再开始带令牌的调用；或让侧车在 `/state` 之外提供一个只回 `pid` 的未认证探针，主进程用它做 peer 校验。

---

## 10. [低] `localOnly` 只比 origin，不要求主框架

**位置**：`electron/local-origin.cjs:28-31`，对照 `electron/main.mjs:2450, 2489, 2605`、`electron/environments.cjs:103-110`、`electron/cloud-home.mjs:336-340`

```js
// local-origin.cjs:28-31
function isLocalSender(event) {
  // Until the local origin is known nothing is local: fail closed.
  return localOrigin !== null && senderOrigin(event) === localOrigin;
}
// environments.cjs:103-104（同类门都多一条主框架判定）
function workspaceSenderAllowed(event, contents, state, localOrigin) {
  if (!contents || event?.sender !== contents || event?.senderFrame !== contents.mainFrame) return false;
```

**触发条件 → 后果**：本机页面里若出现**同源子框架**（第三方 widget、被注入的同源内容、`srcdoc` + `base` 指向本源的构造、未来某个 iframe 预览），该子框架满足 `senderOrigin === localOrigin`，从而能调全部 `localOnly` 通道：`clipboard:write-text`（`:2450`）、`desktop:save-file`（`:2489`）、`perm:request-mic`（`:2605`）、`desktop:open-external`、`company-backups:*` 等。主窗口的 `workspaceOnly`/`cloudPage` 系列都显式要求 `senderFrame === contents.mainFrame`，唯独这道最宽的 `localOnly` 没有。

**状态**：已证实（代码对比；当前是否有同源子框架存在未逐一确认，属"缺少一条既有约束"的防御缺口）。

**最小修复方向**：`localOnly` 内加 `event.senderFrame === event.sender.mainFrame`（并保留 `senderOrigin` 判定）；与 `localOnlySync` 一并改，避免两条门不一致。

---

## 11. [低] 三个权限通道吞掉失败并回旧 state

**位置**：`electron/companion.mjs:369-382`（`companionRevoke` / `companionCloudDesktopAccess`）、`385-390`（`companionBrowserControlAccess`）

```js
// :369-375
export async function companionRevoke(deviceId) {
  if (!proc) return companionState();
  if (!/^[\w-]{1,64}$/.test(String(deviceId ?? ""))) return companionState();
  await control("DELETE", `/devices/${deviceId}`).catch(() => {});
  return companionState();
}
// :385-390 —— 注意：这一条没有 .catch()
export async function companionBrowserControlAccess(deviceId, allowed) {
  ...
  await control(allowed ? "POST" : "DELETE", `/devices/${deviceId}/browser-control`);
```

**触发条件 → 后果**：撤销手机、或在手机上开关"computer access"时，侧车 5xx/超时 → `catch(() => {})` 吞掉 → 返回的 state 仍是"设备在列表里"（`companionState()` 重新拉取，但如果侧车根本没响应，会走 `:310-320` 的错误态，界面显示"not responding"而不是"撤销失败"）。用户看到的是模糊状态，而**权限实际没变**；对"撤销一台丢失的手机"这种操作，失败必须显式。`companionBrowserControlAccess` 反而会把异常抛给渲染端（不一致）。

**状态**：已证实。

**最小修复方向**：三个函数统一——失败即抛（或返回 `{ ok: false, error }`），让 Settings 显示"撤销失败，重试"；只有"侧车不在"才回退到本地快照。

---

## 12. [低] `/pair#code=%` 让配对页崩溃

**位置**：`src/lib/session.ts:79-84`、调用点 `src/main.tsx:41`

```ts
// session.ts:79-84
export function takePairingCodeFromLocation(): string | null {
  const m = /[#&]code=([^&]+)/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, "", location.pathname + location.search);
  return decodeURIComponent(m[1]);          // 非法百分号转义会抛 URIError
}
// main.tsx:41
return <PairPage initialCode={takePairingCodeFromLocation()} initialEmail={takeInvitedEmailFromLocation()} />;
```

**触发条件 → 后果**：访问 `/pair#code=%` 或 `#code=%E4`（截断的多字节）时 `decodeURIComponent` 抛 `URIError`，且发生在 `main.tsx` 的渲染分支里、无 try/catch → 配对页白屏，连"链接已过期"的兜底文案都到不了。攻击面很窄（钓鱼方可以让受害者以为"应用坏了"），但这是**唯一入口页**的可用性缺陷。

**状态**：已证实（`decodeURIComponent` 语义 + 调用点未捕获）。注：此文件在 `src/lib`，落在本轮范围的边缘，因影响到 `src/pair` 入口才列入。

**最小修复方向**：`try { return decodeURIComponent(m[1]); } catch { return null; }`。

---

## 13. [低] 独立运行时控制令牌被打进 stdout，而 stdout 进桌面日志

**位置**：`companion/src/index.ts:242`，对照 `electron/companion.mjs:191-193, 199`

```ts
// companion/src/index.ts:241-243
console.log(`companion  http://0.0.0.0:${COMPANION_PORT}  →  harness 127.0.0.1:${HARNESS_PORT}`);
if (!parentPort) console.log(`pair here  http://127.0.0.1:${CONTROL_PORT}/#token=${controlToken}`);
```
```js
// companion.mjs:191-193（自称的约束）
// Never expose this capability in argv, environment, logs or the renderer.
child.stdout?.on("data", (d) => log?.(`[companion] ${String(d).trimEnd()}`));
```

**触发条件 → 后果**：由 Electron 拉起时 `parentPort` 存在，这行不打印（所以主路径干净）；但手工/脚本方式运行侧车（README 允许）时，令牌进入 stdout，而 `companion.mjs` 把侧车 stdout 整段写进桌面日志；`buildDiagnosticsReport`（`main.mjs:820-834`）会把 `desktopLogTail` 打包进诊断报告，而诊断报告是**要发给客服**的东西。也就是说：一次"手工起侧车做排查"就可能把控制令牌带进对外材料。

**状态**：已证实（三段代码）；"令牌真的进诊断包"要求手工启动，故记低。

**最小修复方向**：改成打印 `/#token=<已隐藏；在浏览器里粘贴 MB_CONTROL_TOKEN 或看日志开头>` 之外的形态——最省事的是**只打印 `http://127.0.0.1:8811/`，令牌由终端专用的 `MB_CONTROL_TOKEN` 提供**（`control.ts:69` 已支持），或把含令牌的那行写到 stderr 并让 `companion.mjs` 不转发 stderr 到日志文件。

---

## 14. [低] 手连服务器可拿到本机 hostname 与共享文件夹 basename

**位置**：`electron/computer-sharing.mjs:442-451`

```js
await request(env, "/api/shared-computers/connect", {
  id: grant.id, name: os.hostname().slice(0, 120), environmentId: grant.environmentId,
  folders: folders.map(({ id, name, write }) => ({ id, name, write })), terminal: grant.terminal, computer: grant.computer,
  ...(supportsDetails.has(env.id) && LENT_PLATFORMS.has(process.platform) ? { platform: process.platform } : {}),
  ...
```

**触发条件 → 后果**：把一个**不是自己 Cloud** 的服务器（`sharing:save` 手动接入，或公司/他人的服务器）设为可借用本机后，它的 `/api/shared-computers/connect` 会收到 `os.hostname()`（常见为 `DESKTOP-XXXX`、`MacBook-Pro-de-Ash` 这类含人名的串）、文件夹 basename、平台。`workspaceSummary` 对远端页面刻意只给 name/origin（`environments.cjs:73-79`），能力信息也都做过收窄（`capabilities.cjs:139-188` 的 `remote` 分支），这条连接报文是同类收窄的漏项——对端是本机主人不认识的第三方时，属于"不必要的身份信息外泄"。

**状态**：已证实。

**最小修复方向**：非 `grant.cloud` 的 grant 发送 `name: "this computer"`（或人可在设置里改的显示名），只在 `grant.cloud`（自己的 Cloud）时发 hostname；`folders` 保留 basename 但可考虑只发 id + 用户自选别名。

---

## 15. [低] 关闭远程访问只"杀进程"，端口释放无确认

**位置**：`companion/src/index.ts:218-219`（绑定）、`electron/companion.mjs:257-281`（`stop`）

```ts
// index.ts:218-219 —— 8810 恒绑 0.0.0.0
await listen(control, CONTROL_PORT, "127.0.0.1");
await listen(companion, COMPANION_PORT, "0.0.0.0");
```
```js
// companion.mjs:265-279
try { child.kill(); } catch {}
await new Promise((resolve) => {
  let done = false;
  const finish = () => { if (done) return; done = true; resolve(); };
  child.once("exit", finish);
  setTimeout(finish, 5_000).unref?.();   // 最多等 5 秒，然后当它已经走了
});
return companionState();
```

**触发条件 → 后果**：`stopCompanion()` 的语义是"最多等 5 秒，然后当作已停止"，没有校验 8810/8811 是否真的释放；`kill()` 在 Windows 上是 `TerminateProcess`（会走），但侧车若卡在 `server.close()`/`closeAllConnections`（`index.ts:250-268` 的 shutdown 是异步的）或被杀时仍有 keep-alive 连接，主进程返回时端口可能仍被占。UI 立刻显示"已关闭"，而 `0.0.0.0:8810` 还在监听（`/api/pair`、`/api/health` 无凭证可达）——这正是"关闭远程访问"最不该出现的残留。同理，Electron 被强杀时侧车若未随之退出，8810 会长期开着（`companion-settings.json` 仍是 `enabled: true`，下次启动会再起一个）。

**状态**：已证实"没有释放确认"（`finally` 后直接返回）；"5 秒后端口仍开"是**疑似**，取决于侧车 shutdown 是否及时（未实机压测）。

**最小修复方向**：`stop()` 在 `kill` 之后用 `net.connect` 探测 8810/8811，最多重试 2 秒；仍通则对子进程升级为强制终止并在 state 里带 `portBusy: true`。此外把 `closeAllConnections`+`server.close` 的顺序在侧车里改成先 destroy 连接再 close，缩短释放时间。

---

## 已核验（未发现问题，供后续轮次跳过）

以下都是本轮**真读过**并确认当前实现没有可报缺陷的点，避免下一轮重复劳动：

1. **配对码强度与暴力尝试**（`companion/src/devices.ts:48-49, 154-261`）：6 位数字码 + `PAIRING_TTL_MS = 120_000` + `MAX_PAIRING_ATTEMPTS = 5`，用尽即 `closePairing()`；比较走 `timingSafeEqual`（`:57-71`）；码与 token 任一兑换即同时作废（`:224`）；配对窗口只能由**本机控制端口**打开（`companion/src/routes.ts:247-249` 把 `/api/companion|devices` 列入 `EXPLAINED` 拒绝），手机侧无法自行开窗。→ 6 位在此 TTL+尝试上限下不可行，**不报**。
2. **设备令牌存储**（`devices.ts:14, 226-236`）：只存 `sha256(token)`，`devices.json` 被拿走不等于设备被接管；`authenticate`（`:263-279`）用常量时间比较。→ **不报**。
3. **侧车的"浏览器即拒绝"与默认拒绝白名单**（`companion/src/proxy.ts:273-302` + `routes.ts:82-287`）：任何带 `Origin` 的请求 403；未认证只有 `POST /api/pair`、`GET /api/health`；不在 `ALLOWED` 的一律 404（不泄漏路由存在性）；`cloudDesktopAccess`/`browserControlAccess` 是**逐设备**二次门（`:306-317`）。→ **不报**。
4. **出站头是白名单而非透传**（`proxy.ts:191-218`）：`x-mengbot-companion-device`/`-auth` 只由**已认证设备**写入（`:182-185`），入站伪造的 `x-mengbot-*` 不会被转发；`host`/`origin`/`authorization` 显式剔除。→ 与"#4 网关原样转发"是两个层次，网关那层没有新增头，**不重复报**。
5. **`executeSharedOperation` 的路径/身份校验**（`shared-computer-access.mjs:128-147, 293-403`）：`O_NOFOLLOW`、`nlink===1`、open 后按 `(dev,ino)` 复核、`protectedRoots` 二次比对、unlink 前再 `lstat`、`insideGitInternals`/`insideHomeSettings` 只挡写。与第一轮结论一致，**不重复报**。
6. **活动日志与活动窗口**（`lending-activity.mjs:36-43`、`lending-activity-window.mjs:28-66`）：`O_APPEND|O_NOFOLLOW|0o600`、控制字符清洗、HTML 全量转义、`javascript: false` + `default-src 'none'` + 拒绝新窗口/导航。→ **不报**。
7. **lending 的"能看到本机文件"边界**（`shared-drives.mjs:41-55`、`computer-sharing.mjs:88-107`）：home 之上、系统盘、虚拟文件系统一律拒绝，整盘共享按 `(dev,ino)` 判定。→ **不报**。
8. **`local-computer-grant.mjs`**：驱动连接只经 `utilityProcess` 私有端口下发，且每次下发前校验 `isCurrent(proc)`（`:16-35`）；连接文件本身不授权。→ **不报**。

## 未能验证 / 交给实机

- #1 的最后一步（`type_text` 是否真能把字符送进新起的终端窗口）需要 cua-driver 实机；本仓库 `electron/fixtures/cua-driver-lent-tool-schemas.json` 只有 schema、无行为描述，故未下"已造成 RCE"的结论。
- #9 的"泄漏后仍可利用"需要构造抢占 8811 的时序（`companion-autostart.mjs` 的重试窗口 5/15/30s）。
- `browser_*` 工具族（`lent-screen-tools.mjs:57-62`）操作的是 driver 自带的浏览器还是用户已登录的浏览器，源码里没有说明；若是后者，则 `grant.computer` 与 `grant.chrome`（`computer-sharing.mjs:394` 那条独立授权）之间存在同样的"绕过独立开关"问题，建议与 #1 一并修复。
