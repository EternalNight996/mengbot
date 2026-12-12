# 组件全量失败清单（2026-11-23）

来源：`pnpm exec vitest run src/components --reporter=json`。
合计：**4923 个用例，31 失败**，落在 20 个文件。

这批失败与聚合网关 / 市场 / 转写几轮改动无关（那些改动自己的测试全绿：市场 42 条、网关 91 条、语音 126 条）。

> 报告是改动前跑的。那之后已修掉 `Select.guard` 里 4 处原生 `<select>`（`VendorBundleSettings` 3 处、`MarketSubmitDialog` 1 处），
> 现在这条只剩 `UsageBudget.tsx:213` 一处。

## 文案或结构不符（6 条）

**怎么修**：文案改了（含 i18n key 换词）或 DOM 结构变了，核对后更新期望。

| 文件 | 用例 | 断言第一句 |
|---|---|---|
| `src/components/AppNotices.test.ts` | shows once to someone who used the app before this launch: the website, the email action and Not now | AssertionError: expected '<aside aria-labelledby="boat-offer-ti…' to contain 'mengbot.com.cn has new feature notes, do…' |
| `src/components/CloudAccountSettings.test.ts` | while the bots move to My Cloud, says how the move goes, with nothing to open or switch back to; Open the Cloud comes back after | AssertionError: expected '<p class="text-[13px] leading-relaxed…' not to contain '>Open the Cloud</button>' |
| `src/components/CloudAccountSettings.test.ts` | says why a ready Cloud can't be reached when the Admin knows, with no button that can't reach it | AssertionError: expected '<p class="text-[13px] leading-relaxed…' not to contain '>Open the Cloud</button>' |
| `src/components/CloudAccountSettings.test.ts` | reports a failed connection as its own message | AssertionError: expected '<p class="text-[13px] leading-relaxed…' to contain 'Could not open the Cloud' |
| `src/components/EnginesSettings.test.ts` | lists the domestic vendor accounts on the same page, named in Chinese and English | AssertionError: expected '<div class="flex min-w-0 flex-col gap…' to contain '字节火山方舟（ByteDance Doubao）' |
| `src/components/SettingsSimplePages.member.test.ts` | keeps them for an admin | AssertionError: expected '<section data-settings-disclosure="ai…' to contain 'KEYS' |

## 测试 mock 过期（2 条）

**怎么修**：改代码的人更新了组件依赖，测试的 `vi.mock` 没跟上：补上被用到的导出。

| 文件 | 用例 | 断言第一句 |
|---|---|---|
| `src/components/EngineCard.test.ts` | survives the server reporting the engine disabled after the switch was used | Error: [vitest] No "useStore" export is defined on the "@/state/store" mock. Did you forget to return it from "vi.mock"? |
| `src/components/EngineCard.test.ts` | sends the server the opposite of what the card now shows | Error: [vitest] No "useStore" export is defined on the "@/state/store" mock. Did you forget to return it from "vi.mock"? |

## 金额/用量文案不符（8 条）

**怎么修**：计费展示改了算法或取整，测试里的期望金额要跟着更新。

| 文件 | 用例 | 断言第一句 |
|---|---|---|
| `src/components/PeopleSection.test.ts` | joins the sign-in list with devices and this month's usage, by address | AssertionError: expected '<div class="flex flex-col"><div class…' to contain '~$1.50' |
| `src/components/PeopleSection.test.ts` | shows role chips, devices, spend, and the actions that fit each row | AssertionError: expected '<div class="flex flex-col"><div class…' to contain '$3.50' |
| `src/components/PeopleSection.test.ts` | says where people are managed, links there safely, and offers nothing to edit | AssertionError: expected '<div class="rounded-xl bg-card p-4 ma…' to contain '$1.25' |
| `src/components/RoomMoreMenu.test.ts` | shows the room's usage with the same short text as the header chip | AssertionError: expected '<div><span title="This thread: 1.2k i…' to contain '>$0.42</span>' |
| `src/components/UsageBudget.test.ts` | show the cap, its warning state, and the price list only with their entitlements | AssertionError: expected '<div class="rounded-xl bg-card p-4 ma…' to contain '$42.50 of $50.00 (85%)' |
| `src/components/UsageSection.test.ts` | shows a priced group's cost, with ~ when the figure came from a price list | AssertionError: expected '<ul class="flex flex-col gap-2.5"><li…' to contain '~$0.45' |
| `src/components/WorkspacesSection.test.ts` | lists workspaces with their state, this month's cost and billable, and the actions that fit | AssertionError: expected '<div class="flex flex-col"><div class…' to contain '$3.50' |
| `src/components/usage/units.test.ts` | draws a call-only group with its duration and rate instead of claiming nothing was spent | AssertionError: expected '<ul class="flex flex-col gap-2.5"><li…' to contain '$0.02/second' |

## 测试取不到元素（渲染结构变了）（3 条）

**怎么修**：渲染结构变了，测试的选择器/取值方式要跟着改。

| 文件 | 用例 | 断言第一句 |
|---|---|---|
| `src/components/ProfileSettings.test.ts` | shows the saved photo and removes it with an empty address | TypeError: Cannot read properties of undefined (reading 'click') |
| `src/components/ProfileSettings.test.ts` | saves only the signed-in person's own profile on a team, never the server's, and keeps their sign-in address | TypeError: Cannot read properties of undefined (reading 'click') |
| `src/components/cloud-console/CloudConsolePanel.test.ts` | shows the plan, the machine, the month and every Cloud, and opens My Cloud | TypeError: Cannot read properties of undefined (reading 'click') |

## 其它断言不符（9 条）

**怎么修**：看完整 diff 再判断。

| 文件 | 用例 | 断言第一句 |
|---|---|---|
| `src/components/provider-marks.test.ts` | paints no mark in a colour a light skin cannot show | AssertionError: expected { file: 'MengBotMark.tsx', …(1) } to deeply equal { file: 'MengBotMark.tsx', …(1) } |
| `src/components/Sidebar.simple-layout.test.ts` | puts round search and the same + menu at the top of the rail, and dragging its edge out opens it again | AssertionError: expected undefined to be defined |
| `src/components/Sidebar.simple-layout.test.ts` | New Bot makes a bot at once in both modes, Chief of Staff or not; Advanced keeps Create department and the app market | AssertionError: expected undefined to be defined |
| `src/components/SidebarConnectApps.dom.test.ts` | asks to connect apps until one is connected, then is simply the way into Apps | AssertionError: expected { label: 'Store', glyphs: 1 } to deeply equal { label: 'Apps', glyphs: 1 } |
| `src/components/UsageSection.test.ts` | names a cost as missing rather than $0 when the run reported no tokens | AssertionError: expected '¥3.21' to be '$0.45' // Object.is equality |
| `src/components/usage/units.test.ts` | works out what one unit cost, and invents no rate when the money or the quantity is missing | AssertionError: expected '¥0.144/second' to be '$0.02/second' // Object.is equality |
| `src/components/usage/units.test.ts` | keeps every meter on its own line, never summed into one number | AssertionError: expected [ '12m 30s · ¥0.144/second', …(1) ] to deeply equal [ '12m 30s · $0.02/second', …(1) ] |
| `src/components/widget/WidgetMessage.test.ts` | lets a clipped button label be read in full, with a link's address under it | AssertionError: expected 'Open the docs\nhttps://mengbot.com.cn…' to be 'Open the docs\nhttps://mengbot.com.cn/do…' // Object.is equality |
| `src/components/widget/WidgetMessage.test.ts` | opens an open_url link on this device and posts nothing | AssertionError: expected last "vi.fn()" call to have been called with [ 'https://mengbot.com.cn/docs' ] |

## 固定元素没让开左栏（1 条）

**怎么修**：给固定在左边的元素补上左栏宽度（`--rail-w`）的偏移。

| 文件 | 用例 | 断言第一句 |
|---|---|---|
| `src/components/rail-safe-fixed.test.ts` | make room for the rail when they are pinned to the left edge | AssertionError: expected [ Array(1) ] to deeply equal [] |

## 原生 select（5 处已修 4 处，剩 UsageBudget:213）（1 条）

**怎么修**：看完整 diff 再判断。

| 文件 | 用例 | 断言第一句 |
|---|---|---|
| `src/components/Select.guard.test.ts` | use <Select> rather than a native <select> | AssertionError: expected [ …(2) ] to deeply equal [] |

## 字号非整像素（1 条）

**怎么修**：把 `text-[12.5px]` 这类改成整像素（12/13），`type-scale` 的约定是相邻档位必须可区分。

| 文件 | 用例 | 断言第一句 |
|---|---|---|
| `src/components/type-scale.test.ts` | sizes text in whole pixels, so neighbouring steps stay distinct | AssertionError: expected [ …(24) ] to deeply equal [] |

## 按文件归并（分派用）

- `src/components/CloudAccountSettings.test.ts` — **3** 条（文案或结构不符）
- `src/components/PeopleSection.test.ts` — **3** 条（金额/用量文案不符）
- `src/components/usage/units.test.ts` — **3** 条（其它断言不符、金额/用量文案不符）
- `src/components/EngineCard.test.ts` — **2** 条（测试 mock 过期）
- `src/components/ProfileSettings.test.ts` — **2** 条（测试取不到元素（渲染结构变了））
- `src/components/Sidebar.simple-layout.test.ts` — **2** 条（其它断言不符）
- `src/components/UsageSection.test.ts` — **2** 条（金额/用量文案不符、其它断言不符）
- `src/components/widget/WidgetMessage.test.ts` — **2** 条（其它断言不符）
- `src/components/AppNotices.test.ts` — **1** 条（文案或结构不符）
- `src/components/EnginesSettings.test.ts` — **1** 条（文案或结构不符）
- `src/components/provider-marks.test.ts` — **1** 条（其它断言不符）
- `src/components/rail-safe-fixed.test.ts` — **1** 条（固定元素没让开左栏）
- `src/components/RoomMoreMenu.test.ts` — **1** 条（金额/用量文案不符）
- `src/components/Select.guard.test.ts` — **1** 条（原生 select（5 处已修 4 处，剩 UsageBudget:213））
- `src/components/SettingsSimplePages.member.test.ts` — **1** 条（文案或结构不符）
- `src/components/SidebarConnectApps.dom.test.ts` — **1** 条（其它断言不符）
- `src/components/type-scale.test.ts` — **1** 条（字号非整像素）
- `src/components/UsageBudget.test.ts` — **1** 条（金额/用量文案不符）
- `src/components/WorkspacesSection.test.ts` — **1** 条（金额/用量文案不符）
- `src/components/cloud-console/CloudConsolePanel.test.ts` — **1** 条（测试取不到元素（渲染结构变了））

## 一句话总结

31 条里没有一条是这轮网关/市场/转写改动带来的。按类型看：约定检查（字号、原生 select、Select 样式）几处一改就好；
剩下多是别人改代码后测试没同步（mock 过期、金额文案、DOM 结构），需要各自的作者认领。
