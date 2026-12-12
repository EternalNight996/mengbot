# Renderer 子审计报告（src/** 与 shared/** 被 src 直接使用部分）

- 审计人：auditor-renderer（子审计员）
- 仓库：F:\MyApp\eternal\mengbot\mengbot
- 只读分析；未改动任何源码；本文件是唯一写入。
- 范围：src/**（components / hooks / state / lib / mobile / pair / App.tsx），以及 shared/** 中被 src/ 直接 import 的模块。不看 electron/（只为核对通道签名读了 src/types/ogb.d.ts 与 electron 的通道名）与 server/。
- 依据：实际读取源码 + 运行仓库自带 oxlint 的 react/exhaustive-deps、react/hooks、jsx-key、no-array-index-key 规则交叉验证（命令与统计见文末“方法”）。

---

## 致命

### 1. EngineLibrary 在 || 短路里调用 Hook → 切换“提供方开关”时整块引擎列表崩溃

- 文件：src/components/EngineLibrary.tsx:35
- 代码：

```tsx
const disabled = instance.enabled === false || useDisabledEngines().has(instance.instanceId);
```

- 可验证触发路径：
  1. 设置 → 引擎：EngineSections（EngineLibrary.tsx:103-125）对每个 instance 调 renderEngine，最终都落在 EngineCard（:32）。
  2. 点卡片右上角开关（:57-74）：setEngineDisabled(instance.instanceId, next) 立即改写本地 store（src/lib/engine-disable.ts 用 useSyncExternalStore 通知 → 同一实例重渲染），同时 PATCH /api/instances/:id { enabled: false }（:70-73）。
  3. PATCH 生效后刷新 instances（或重启后服务端返回 enabled: false）：instance.enabled === false 为真 → useDisabledEngines() 被短路跳过；把开关再打开又反过来多调一次。
- 后果：同一组件实例两次渲染的 Hook 数量不同，React 抛 “Rendered fewer hooks than expected / Rendered more hooks than during the previous render”，EngineCard 子树被卸载，设置页引擎列表整块消失或落到最近的 ErrorBoundary。开关本身就是让 enabled 翻转的入口，命中概率很高。
- 最小修复：

```tsx
const disabledLocal = useDisabledEngines();
const disabled = instance.enabled === false || disabledLocal.has(instance.instanceId);
```

---

## 高

### 2. VoiceNoteBubble 在 && 短路里调用 useStore() → Hook 顺序随 props 变化

- 文件：src/components/VoiceNoteBubble.tsx:51
- 代码：

```tsx
const canTranscribe = !attachment.text?.trim() && cloudDictationAvailable(useStore().state.config);
```

- 说明与触发路径：useStore() 是普通 Hook（useContext 实现，在 src/state/store.tsx），不适用 use() 的条件调用例外。只要某条语音气泡的 attachment.text 由空变为非空（转写落库后消息被 patch），或列表在同位置复用了这个实例（key 缺失/移位），该次渲染就少调用一个 Hook。
- 后果：抛 “Rendered fewer hooks than expected”，语音气泡子树崩掉，对话里最显眼的媒体行直接消失。
- 疑似度：规则违反是确定的；attachment.text 是否会变更取决于服务端转写回写路径（未在 server/ 范围内核对），故可达性标“疑似”。
- 最小修复：

```tsx
const store = useStore();
const canTranscribe = !attachment.text?.trim() && cloudDictationAvailable(store.state.config);
```

### 3. PostizCard 的 load() 没有请求代次，多个并发 load 会后发先至覆盖新状态

- 文件：src/components/PostizCard.tsx:64-79（load 本体）；调用点 :81-92、:167、:213、:234、:284
- 代码：

```tsx
const load = useCallback(async (check = false): Promise<PostizStatus | null> => {
  try {
    const response = await api(check ? `${POSTIZ_API}/check` : POSTIZ_API, check ? { method: "POST" } : undefined);
    if (!mounted.current) return null;   // 只判断“是否还挂着”，不判断“是否还是最新的一次”
    if (!isPostizStatus(response)) throw new Error("unexpected Postiz status");
    setStatus(response);
```

- 可验证触发路径：mounted 只挡卸载，不挡并发。打开 Apps 页先发 load()；:83-86 在它的 then 里对 state === "connected" && scope === "team" 再追加一次 load(true)；connect()/connectWithKey() 的 finally 又 await load()（:167、:213）。三次请求并存，先发后到的旧响应照样 setStatus。
- 后果：刚连上却显示 Connect/未连接，或 key-refused 被旧数据盖回去；用户以为没保存而重复点连接，再叠加一份建连流程。
- 最小修复：const generation = useRef(0)，进入时 const mine = ++generation.current，setStatus 前 if (mine !== generation.current) return null；或给 api 传 signal 并在下一次调用前 abort。

### 4. CloudAddDialog 的“重发验证码倒计时”effect 没有依赖数组 → 每次渲染重开定时器，输入时倒计时停滞

- 文件：src/components/CloudAddDialog.tsx:226-230
- 代码：

```tsx
useEffect(() => {
  if (!resendAt || resendAt <= now()) return;
  const timer = setTimeout(() => setTick(now()), 1000);
  return () => clearTimeout(timer);
});          // ← 没有第二个参数
```

- 可验证触发路径：Add a Cloud → 邮箱登录走到 step === "code"（resendAt 在将来）→ 在验证码输入框连续打字（每次按键 setForm 都重渲染）。
- 后果：effect 每次渲染都清掉旧 timer 并重新 setTimeout(..., 1000)；1 秒内只要还有一次渲染，setTick 就永不触发，“重新发送（N s）”停在不动的数字，用户等不到可重发状态也无法判断要不要重发。
- 最小修复：改成 }, [resendAt])（now()/setTick 无需进依赖）。

### 5. 手机端深链进入会话后，返回键/侧滑“返回列表”是死操作

- 文件：src/mobile/use-mobile-route.ts:37-40；配合 src/App.tsx:368、src/App.tsx:129
- 代码：

```ts
const back = useCallback(() => {
  if (!enabled || typeof window === "undefined") return;
  if (readPhoneChat(window.location.search) !== null) window.history.back();
}, [enabled]);
```

- 可验证触发路径：手机宽度下直接打开 /?chat=<id>（分享链接、通知跳转、深链）：初始 state 从 URL 读出 chatId，但只有 open() 会 pushState（:26-35），进入页面时没有压栈。此时点顶栏返回按钮（App.tsx:368 phone ? phoneRoute.back() : ...）或左边缘右滑（App.tsx:129 → useEdgeSwipeBack → back()）。
- 后果：history.back() 退到进入本站之前的那一页（整站跑掉），或在 history.length === 1 时什么都不做——列表页永远回不去，而 URL 里的 ?chat= 还在，刷新又回会话，用户被困在单个会话。
- 最小修复：back() 先判断栈顶是不是我们自己压的那条（window.history.state?.phoneChat），否则用 replaceState 去掉 chat 参数并 setChatId(null)。

---

## 中

### 6. 手机端“点行开会话”用 1 秒墙钟窗口判断用户是否真的点过 → 主线程繁忙时漏压历史栈

- 文件：src/App.tsx:121-127（判定）、src/App.tsx:388（写 phonePickAt）
- 代码：

```tsx
useEffect(() => {
  if (!phone || !state.selectedId) return;
  if (performance.now() - phonePickAt.current > 1000) return;   // 只认 1 秒内的点击
  phonePickAt.current = 0;
  rememberListScroll();
  phoneRoute.open(state.selectedId);
}, [phone, state.selectedId, phoneRoute]);
```

- 可验证触发路径：在聊天列表点开一个很重的会话（首屏上百条消息 + 代码高亮 + 图表），pointerdown 到 state.selectedId 的 commit、再到本 effect 执行，可能超过 1 秒（低端机/长任务）。
- 后果：phoneRoute.open() 被跳过 → URL 里没有 ?chat= → 返回键/侧滑落到第 5 条那种死返回；并且 rememberListScroll() 也在同一分支里被跳过，返回列表时滚动位置丢失。
- 最小修复：用一次性 ref 标记“这次 selectedId 变化来自用户点击”，而不是时间阈值（onPointerDownCapture 只置 pickedByUser.current = true，effect 消费后清零）。

### 7. useMentionLink 的重试定时器句柄被丢弃，清理只清 flash 定时器

- 文件：src/hooks/use-mention-link.ts:29-36
- 代码：

```ts
tries += 1;
if (tries < 20) window.setTimeout(tick, 120);   // 返回值没有保存
...
return () => {
  cancelled = true;
  window.clearTimeout(flashTimer);              // 只清这一个
};
```

- 可验证触发路径：手机端 ?chat=x&mention=y 进入，目标消息 2.4 秒内没渲染出来（历史还在加载）；期间用户返回列表或关闭页面。
- 后果：最多 20 个 setTimeout 在组件卸载后继续排队执行（有 cancelled 守卫，不会写 DOM，但定时器与闭包被保留 2.4 秒；每次进入深链叠一份），低端机上可测的抖动。
- 最小修复：let retryTimer = 0 保存句柄，cleanup 里 clearTimeout(retryTimer)。

### 8. NoticeToast 的自动关闭闭包捕获的是首帧的 onDone

- 文件：src/components/NoticeCard.tsx:46-50
- 代码：

```tsx
useEffect(() => {
  const timer = setTimeout(onDone, 5_000);
  return () => clearTimeout(timer);
}, [text]);          // onDone 不在依赖里
```

- 可验证触发路径：同一句 text 连续出现两条不同 id 的 toast（例如重复保存失败），父组件给第二条传了新的 onDone（清的是新 id）；5 秒后触发的是第一条的 onDone。
- 后果：清掉的是已被替换掉那条通知的状态，新 toast 的 dismiss 逻辑不执行——通知条不消失或消失错对象。
- 最小修复：}, [text, onDone])，或用 onDoneRef 保存最新回调（与仓库其它地方的 ref 写法一致）。

### 9. MessageActions 菜单定位的 layout effect 漏了 mirrored 依赖 → 镜像那一侧菜单翻错边

- 文件：src/components/MessageActions.tsx:137-152（mirrored 定义在 :69 const mirrored = side === "user"）
- 代码：

```tsx
useLayoutEffect(() => {
  ...
  setMenuFlipped(mirrored ? !fitsEnd && fitsStart : !fitsStart && fitsEnd);
}, [menuOpen]);        // 读 mirrored，但不依赖它
```

- 可验证触发路径：用户消息（side === "user"，镜像行）在窄窗口下打开“…”菜单；menuOpen 变 true 那一刻若该实例上一次渲染的 side 还是 "bot"（组件在同位置被复用，例如列表末尾替换），翻边计算用的是旧 mirrored。
- 后果：菜单从错误一侧展开，可能越过视口左/右边界，可点区域被裁掉。
- 最小修复：依赖数组补 mirrored。

### 10. Sidebar 房间右键菜单的重命名草稿漏了 state.groups 依赖 → 提交会把别处改过的名字写回去

- 文件：src/components/Sidebar.tsx:251-257
- 代码：

```tsx
useEffect(() => {
  if (!menu) return;
  setDraft(state.groups.find((g) => g.id === menu.groupId)?.name ?? "");
  setDescriptionDraft(state.groups.find((g) => g.id === menu.groupId)?.description ?? "");
  setRenaming(false);
  setDescribing(false);
}, [menu]);
```

- 可验证触发路径：右键房间打开菜单（草稿取当时名字）→ 另一处（另一个窗口或 bot 侧）改名并推送到 state.groups → 在这个菜单里按 Enter 提交。
- 后果：onCommit 提交陈旧草稿，把别处刚改的名字覆盖回去（描述同理），静默数据丢失。oxlint 已报 useEffect has a missing dependency: 'state.groups'。
- 最小修复：依赖补 state.groups；或提交时像 RenameTitle 那样用 nextRename(最新值, draft) 比较。

### 11. ComputerPanel 解析面板动作时用陈旧的 profileBot.busy

- 文件：src/components/ComputerPanel.tsx:543-554
- 代码：

```tsx
api(threadPath("computer")).then((status) => {
  ...
  const action = resolveBoatPanelAction({
    ...
    busy: profileBot.busy,      // 该 effect 的依赖里没有它
  });
```

- 可验证触发路径：面板打开时 bot 正在跑（busy: true），期间回合结束（busy → false），而 bot.computer / threadId 没变 → effect 不重跑。
- 后果：resolveBoatPanelAction 拿到过期 busy，给出“等回合结束”类动作，面板停在 vps-stopped/unconfigured，需要关掉再开一次才正确。
- 最小修复：把 busy 放进依赖，或用 ref 读最新 profileBot.busy。

### 12. ModelPicker 在打开状态下的“取模型”effect 依赖不全 → 切换引擎后不拉新引擎的模型

- 文件：src/components/ModelPicker.tsx:357-360
- 代码：

```tsx
useEffect(() => {
  if (open) ((hasOfficialModels || customOnly) && !modelsAwaitEngine(railInstance) ? refreshLocalInstances : () => refreshModels(displayedInstanceId))();
}, [open, refreshLocalInstances]);
```

- 可验证触发路径：打开模型选择器（open = true）→ 在弹层里切到另一个引擎（displayedInstanceId / railInstance / customOnly 变化）→ 依赖未变，不会为该引擎取模型。
- 后果：新引擎显示空列表或上一个引擎的列表，用户看到“没有模型”而无法选择；关闭再打开才恢复。oxlint 已列出这 5 个缺失依赖。
- 最小修复：依赖补 displayedInstanceId、railInstance、hasOfficialModels、customOnly。

### 13. 审批跳转的高亮属性在清理时不会被移除

- 文件：src/components/ChatView.tsx:964-972
- 代码：

```tsx
row.setAttribute("data-approval-jump", "1");
const timer = setTimeout(() => row.removeAttribute("data-approval-jump"), 1600);
return () => clearTimeout(timer);       // 只清 timer，不移除属性
```

- 可验证触发路径：触发“带我去处理”后 1.6 秒内再次触发（nonce 变）或切线程/卸载。
- 后果：data-approval-jump="1" 永久留在那一行上（再回到该会话仍带高亮），row 被复用时高亮错位。
- 最小修复：cleanup 里补 row.removeAttribute("data-approval-jump")。

### 14. useUnreadDivider 的 fadingId 在分隔线切换时不清空 → 新分隔线跳过停留直接淡出

- 文件：src/hooks/use-unread-divider.ts:27、:43
- 代码：

```ts
const [fadingId, setFadingId] = useState<string | null>(null);
...
return { messageId, fading: messageId !== null && fadingId === messageId };
```

- 可验证触发路径：同一条消息先作为“新消息分隔线”淡出过一次（setFadingId(messageId)）→ 之后切走再切回、或同一 threadId 重新收到未读，messageId 又等于同一个 id，而 fadingId 从未被重置。
- 后果：fading === true 立即成立，跳过 UNREAD_DIVIDER_LINGER_MS 的停留，分隔线一闪而过或被 CSS 直接隐藏，用户看不到“新消息从这里开始”。
- 最小修复：useEffect(() => setFadingId(null), [messageId])，或把 fading 改成比较 {id, at} 复合值。

### 15. Reactions：被更新点击淘汰掉的旧请求失败时，仍会弹错误提示

- 文件：src/components/Reactions.tsx:51-60
- 代码：

```ts
.catch((error: unknown) => {
  const now = latest.current.reactions?.find((reaction) => reaction.by === me);
  if (newest() && (sameEntry(now, shown) || sameEntry(now, own))) dispatch({ ... 回滚 ... });
  dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });   // 无条件
})
```

- 可验证触发路径：快速连点两次同一个表情（第二次的 tap 覆盖 newestTap，第一次的 POST 已过期），第一次请求随后失败（网络抖动/离线）。
- 后果：回滚被正确跳过，但界面仍弹“操作失败”——用户的操作其实已由第二次请求代表，属误报；连点会堆叠多条错误。
- 最小修复：把 dispatch({type:"error"}) 放进 if (newest()) 里。
---

## 低

### 16. SqlEditor 用 host.current! 建立 CodeMirror 视图

- 文件：src/components/data/SqlEditor.tsx:41-45
- 代码：

```ts
useEffect(() => {
  const editor = new EditorView({ doc: sql, parent: host.current!, ... });
}, []);
```

- 触发路径与后果：若该面板以“延迟挂载/条件渲染 + ref 尚未赋值”的方式被创建（DataPanel 在加载完成后切到编辑态，或将来引入 Suspense/portal），parent 为 null 时 CodeMirror 内部抛错；! 把这层类型错误抹平，运行时变成白屏而不是可读的失败态。当前渲染顺序下大概率正常，标“疑似”。
- 最小修复：if (!host.current) return; 早返回，或改用 useLayoutEffect 并在 ref 为空时跳过。

### 17. 旧 routine run 加载失败被完全静默，且不再重试

- 文件：src/state/older-routine-runs.ts:26-33
- 代码：

```ts
api(`/api/routines?thread=${encodeURIComponent(threadId)}`)
  .then(({ runs }) => { if (live && Array.isArray(runs) && runs.length) dispatch({ type: "routineRunsLoaded", runs }); })
  .catch(() => {});      // 吞掉
```

- 触发路径与后果：离线或服务端 500 时 missing 仍为 true，依赖 [missing, threadId, dispatch] 不变 → effect 不重跑；会话头部的“这次运行”标识永久缺失，用户看不到任何提示（一次 dispatch({type:"error"}) 都没有）。
- 最小修复：.catch(() => dispatch({ type: "error", message: ... }))，或记录失败让下一次挂载重试。

### 18. KeyRow 的聚焦 effect 没有依赖数组，任何渲染后都会尝试抢焦点

- 文件：src/components/keys/KeyRow.tsx:131-136
- 代码：

```tsx
useEffect(() => {
  const goal = focusAfter.current;
  if (!goal) return;
  focusAfter.current = null;
  (goal === "input" ? inputRef.current : replaceRef.current)?.focus();
});
```

- 触发路径与后果：本意是“保存后把焦点放回去”，但每次渲染都执行。若保存后又有一次无关渲染（store 快照推送很频繁），焦点会被从用户正在输入的其它字段抢走，并打断 IME 组合输入。
- 最小修复：加一个 focusTick 状态计数器，保存后自增并依赖它。

### 19. InboxQuestionAnswer 的键盘监听没有依赖数组 → 每次渲染重装 document 监听

- 文件：src/components/inbox/InboxQuestionAnswer.tsx:54-65
- 代码：

```tsx
useEffect(() => {
  const onKey = (event: KeyboardEvent) => { ... toggle(option.label); };
  document.addEventListener("keydown", onKey);
  return () => document.removeEventListener("keydown", onKey);
});        // 没有依赖数组
```

- 触发路径与后果：卡片内每次 setPicked/setSending 都重装一次 document 级 keydown；commit 之间到达的按键会丢，收件箱里多张问题卡时每次输入都触发全量监听重建。功能上仍能工作，故列低。
- 最小修复：依赖 [question, picked, sending, multi]，或把 toggle 包进 useCallback 后依赖它。

### 20. MascotClock：一帧回调抛异常会让该吉祥物永久停止动画

- 文件：src/components/mascot-clock.ts:69-85
- 代码：

```ts
const draw = (entry: Entry, now: number) => {
  let due = Infinity;
  try { due = entry.frame(now); } finally { entry.due = due; }
};
const run = (now: number) => {
  frameHandle = null;
  try { for (const entry of entries) if (entry.onScreen && entry.due <= now + FRAME_SLACK_MS) draw(entry, now); }
  finally { schedule(); }
};
```

- 触发路径与后果：entry.frame（吉祥物帧函数）抛出时，due 被 finally 固化为 Infinity，异常从 rAF 回调冒到全局；schedule() 之后不会再为这个 entry 安排帧 → 头像停止呼吸/眨眼且不会自愈，并留下一条未捕获异常（没有边界接 rAF）。
- 最小修复：单帧 try/catch 后给兜底 due = now + FULL_FRAME_MS，或删掉该 entry 并记录一次。

---

## 方法（可复现）

1. 先读仓库根 AGENTS.md（mengbot/AGENTS.md；src/** 下没有 AGENTS.md）。
2. 全量索引 src/**（1037 个非测试文件），按 components / hooks / state / lib / mobile / pair 抽样精读 + 定向 grep 与逐文件计数脚本。
3. 用仓库自带 oxlint 1.80 交叉验证（只读，未改配置）：

```
node_modules/.bin/oxlint --react-plugin -A all -D react/exhaustive-deps -D react/hooks -D react/jsx-key -D react/no-array-index-key --format=json src
```

   结果 145 条 = exhaustive-deps 93 / no-array-index-key 47 / react(hooks) 5。本报告第 1、2 条来自 react(hooks) 命中；第 9、10、11、12 条来自 exhaustive-deps 命中；其余为人工阅读与脚本扫描所得。
4. 自写脚本补扫（结果均人工复核）：
   - useEffect 缺依赖数组：11 处（本报告 4、18、19；其余是 latest.current = x 这类有意为之）。
   - addEventListener / removeEventListener 逐文件配额：仅 8 个文件 add 多于 remove，逐一确认后只有 places.ts / place-look.ts 的模块级单例监听（started 守卫）属设计选择，未列入。
   - createObjectURL/revokeObjectURL、new (Resize|Intersection|Mutation)Observer 与 disconnect/unobserve：全部配平，仅 1 处误报 → 无此类条目。
   - JSON.parse 共 37 处：34 处包在 try/catch 或解析的是自己 JSON.stringify 出来的字符串；其余 3 处在受控路径上 → 无可崩点。
   - .find(...)!.、as any、dangerouslySetInnerHTML、href={变量} / src={变量} 逐个看过（见下节）。

## 已核对但不报的疑似项（避免噪音）

- ChatMarkdown.tsx:251 的 dangerouslySetInnerHTML：只注入 mermaid.render() 在 securityLevel "strict" 下的 SVG（:216-223），没有 rehype-raw，模型输出不进制 HTML。
- HtmlFilePreview.tsx:67-69：iframe sandbox="" + CSP default-src 'none' + referrerPolicy="no-referrer"，注入面受控。
- CursorAvatar.tsx:261 / :1300 / :1307 的 innerHTML 与 dangerouslySetInnerHTML：内容来自仓库内置的 cursor-face-data.ts，paint 是内部渐变变量，不是用户输入。
- use-external-chat-links.ts:9（useEffect(() => window.ogb?.onChatLink?.(setLink), [])）：src/types/ogb.d.ts:370 声明返回 () => void，React 会把它当 cleanup 执行，不存在订阅泄漏。
- WidgetChart.tsx:33 的 JSON.parse(specText)：specText 由 JSON.stringify(widgetChartSpec(node)) 自产（:16），不会解析失败。
- store-ref.ts:19 的 use(StoreContext) 条件调用：React 的 use() 允许条件调用（与普通 Hook 不同），oxlint 的 react(hooks) 在此为误报。
- 无依赖数组但无功能性错误的 effect：Reactions.tsx:40、use-usage-snapshot.ts:32、XCard.tsx:141、SidebarBotMenu.tsx:102/144、GrokMovePopup.tsx:26、SimpleModePrompt.tsx:41、WhatsNewPopup.tsx:71（只做 ref 赋值/全局监听重装/一次性定位）。
- bot-patch-queue.ts 的并发与回滚：cancelled / disposed / reconcile 语义自洽，未发现乐观更新回滚失败。
- use-transcript-viewport.ts 的分窗、pin、IntersectionObserver 与 rAF 清理：均成对释放，未见无限渲染或悬空订阅。
