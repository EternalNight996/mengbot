# 装备模式（gear）

破甲台 autokill-purge 的需求：`F:\MyApp\eternal\autokill-purge\docs\MENGBOT-GEAR-REQUEST.md`。
这份文档记的是 MengBot 侧落地后的**事实**：字段在哪、接口长什么样、系统提示词里多出什么、怎么验。

## 1. 数据位

`~/.mengbot/bots.json` 的每条 BotRecord 多一个可选字段：

```jsonc
{ "id": "bot-xxx", "name": "侦察兵", "soul": "...", "soulHash": "...", "gear": "recon" }
```

| 项 | 事实 |
|---|---|
| 值域 | `redteam` / `recon` / `lateral` / `radio` / `re` / `custom` / `""`（空 = 不装备） |
| 默认 | `""`，缺字段也一样读成不装备 |
| 校验 | 只做格式校验：认不出的值（数字、`"Recon"`、`"../../etc"`、对象、数组）一律落成 `""`，不报错 |
| 老文件 | 不用迁移。缺字段不写盘；盘上是非法值才清理并置迁移标记 |
| 定义处 | `shared/gear.ts`（`GEAR_IDS` / `BotGear` / `parseGear()` / `GEAR_PRESETS`）、`shared/wire.ts` 的 `WireBot.gear` |

`parseGear()` 与破甲台 `web/mengbot.mjs` 的 `normalizeGear()` 是同一套规则，两边互相写也读得一致。

## 2. 两个写入口

### 2.1 PATCH（UI 走这条）

```
PATCH /api/bots/<id>
{ "gear": "recon" }        -> 200 { bot: { ...WireBot, gear: "recon" } }
{ "gear": "乱写" }          -> 200 { bot: { ...WireBot, gear: "" } }
```

走原有 `patch` 对象与 `store.patchBot`，所以持久化、广播、撤销日志与其它字段一致。`gear` 决定 bot 按哪套阶段工作，属管理员/owner 级：member session 或配对设备改它会被 403 拒（与 PATCH 其它管理字段同一条 `memberBotPatchRefusal`）。

### 2.2 专用接口（别的宿主走这条）

```
POST /api/bots/<id>/gear      body { "gear": "recon" }
POST /api/bot/<id>/gear       （破甲台文档里的单数写法，等价）
PUT  以上两条                 等价
-> 200 { "ok": true, "gear": "recon" }
   非法/缺省 gear -> 200 { "ok": true, "gear": "" }
   未知 bot       -> 404 { "error": "no such bot" }
   member/配对设备 -> 403
```

注意：桌面版 MengBot 的 loopback 变更闸（`request-auth.ts` 的 `loopbackMutationToken`）对所有变更类公开路由生效，所以第三方进程直接 POST 会被 403。破甲台当前走的是**写文件**那条路（`mbSetGear()` 写 `bots.json`，重启 MengBot 生效），这个接口留给持有桌面令牌的调用方与将来的 `mengbot serve` 会话。

## 3. 系统提示词

`gear` 非空时，系统提示词在 persona、soul 之后多出一段（稳定半区，不进 volatile，所以不影响每轮缓存前缀）：

```markdown
## 装备（按任务选用；动手前先 purge_search 查，不凭记忆编命令）

本次装配：侦察刀。被动收集、资产测绘、指纹识别；只读，不碰目标。

### 侦察刀（recon）— 4 阶段
- 被动收集：`purge_search q="FOFA crt.sh 备案 被动DNS 子域"`
…

这一轮的工具里没有 purge_search 时，把引号里的词当成检索方向，用你现有的检索手段查同一批资料。

### 三条纪律
1. 每个阶段先查库取命令与易错点，命中就引用，别重复造轮子。
2. 查到的卡是**别的目标**上的经验，要拿本项目证据对一遍才能用。
3. 阶段结论用 `purge_absorb` 回灌（落 pending，等人工审核，不要当成已通过）。
```

`gear` 为空 / 缺字段 / 非法值时**完全不追加**，提示词与没有这个功能时逐字节相同（有测试守着）。

### 阶段表从哪来

优先取破甲台 `GET http://127.0.0.1:8792/api/gear/<id>`（`PURGE_WEB_PORT`，可用 `MENGBOT_GEAR_API` 覆盖），命中就用它返回的 `markdown`，两边不会漂移；取不到（没开、超时 1.5s、返回的不是这套装备）就退回 `shared/gear.ts` 里的同构镜像。缓存 10 分钟，刷新永远是后台的、可失败的——**一次 turn 绝不会因为破甲台没开而变慢或失败**（`server/gear/gear-table.ts`）。

装在哪里：`server/system-prompt.ts` 的 `gearPart()`，被三处组装点使用——直聊 turn（`server/runtime/chat.ts`）、群聊 turn（同文件）、以及「模型看到什么」预览（`server/index.ts` 的 `previewSystemPrompt`）。

## 4. UI

Bot 设置 → **Permissions**，approval 卡片之后的独立卡片：`装备模式` 下拉，7 项（不装备 + 六套），选中即写（不点保存），每项悬停给一句说明，控件下有一行 help：这决定 bot 按哪套阶段推进、每阶段先查哪个库。组件 `src/components/bot-settings/GearField.tsx`；i18n key 前缀 `botSettings.gear.*`（en 为源，zh / zh-tw 已翻，其它语种回落 en）。

## 5. 破甲台侧（对照验收第 5 条）

`autokill-purge` 已补上写 gear 的能力：

- `web/mengbot.mjs`：`mbSetGear(id, gear)`（备份 → 写 `bots.json` → 返回 `restartRequired`）、`mbEquipBot()` 认 `gear`、列表/详情回显 `gear`；
- `web/server.mjs`：`POST /api/mengbot/gear`（`confirm:true`，与其它写接口同闸）、`GET /api/mengbot/gear` 给 id 与中文名，`/api/mengbot/equip` 透传 `gear`。

MengBot 重启后读到该字段即生效。

## 6. 验收对照

| 需求文档的验收 | 现在 |
|---|---|
| 1. `bots.json` 里能看到 `gear`，值域受控 | ✅ PATCH 写入、非法值落 `""`、加载时清理非法值 |
| 2. 设置页有下拉，选「侦察刀」后 `gear` 变 `"recon"` | ✅ Permissions 区块；`GearField.test.ts` 断言 onChange 立刻 `patch({ gear: "lateral" })` / `""` |
| 3. 新对话的系统提示词里出现「本次装配：侦察刀」 | ✅ `gearPart()` 进稳定半区；`gear-prompt.test.ts` / `gear-part.test.ts` 断言；预览同步 |
| 4. 选「不装备」后那段消失 | ✅ 空值不生成 section，提示词与无此功能时逐字节相同 |
| 5. 破甲台能把 gear 带过去（① 或 ②） | ✅ ① 已实现（`mbSetGear` + `/api/mengbot/gear`）；② 接口就绪，受桌面令牌闸限制 |

## 7. 测试

```bash
pnpm exec vitest run server/gear server/routes/gear-route.test.ts server/routes/bot-patch.test.ts \
  server/wire.test.ts src/components/bot-settings/GearField.test.ts src/components/bot-settings/PermissionsSection.test.ts
pnpm exec tsc -b --force && pnpm exec tsc -p tsconfig.server.json --noEmit
pnpm exec oxlint --deny-warnings server/gear shared/gear.ts server/routes/bot-patch.ts server/store.ts \
  server/system-prompt.ts src/components/bot-settings/GearField.tsx
```

已知与本改动无关的预存失败：`node scripts/generate-locale.mjs --check` 报 `settings.section.connections` 在各语种包 stale（en 值已被改成 "AI models" 而 `source-hashes.json` 未重记）；`server/system-prompt.test.ts` 里 `cloudHomePrompt` 的 Mac/PC 用例在本工作区本来就失败。两者都不是这次改动引入的，也没有任何 `botSettings.gear.*` 相关报错。
