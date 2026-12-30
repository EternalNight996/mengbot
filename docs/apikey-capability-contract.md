# MengBot 聚合：能力包契约（给 mengbot-apikey 的接口需求 v1）

> 目标：客户端**一处配置**（一把钥匙 + 一个地址）即可打通 决策 / 对话 / 图片 / 视频 / 语音合成 / 语音识别 / 实时语音；
> 同时允许**单项覆盖**为其他厂商。本文是客户端侧已定型的槽位，以及网关侧需要交付的最小契约。
>
> 客户端已有现成数据结构可复用：[capability-bundles.ts](../server/model-catalog/capability-bundles.ts) 的
> `Capability = chat | image | video | tts | asr | realtime | decision` 与 `CapabilityDefault { baseUrl, model, auth, note }`。
> 目前 `VENDOR_BUNDLES` 里**没有 mengbot 自己**——这是本契约要补的那一格。

---

## 1. 客户端七个能力槽位（现状事实表）

| 能力 | 客户端配置字段 | 客户端实际发出的请求 | 备注 |
|---|---|---|---|
| `chat` 对话 | `config.openaiCompat {url,key,model}` + 多实例 | `POST {base}/chat/completions`（另有 responses / messages） | 已是现役主路径 |
| `decision` 决策 | `config.decider {provider, openrouterBaseUrl, openrouterModel, openrouterApi}` | `POST {base}/chat/completions`，LingDT 走 `{base}/v1/systemone` | provider 现有 `jev` / `workersai` / `lingdt` / `domestic` |
| `image` 图片 | `config.imageGen {key, presetId|baseUrl, model}` | `POST {base}/images/generations` | 预设见 [image-presets.ts](../src/lib/image-presets.ts) |
| `video` 视频 | `config.videoGen {enabled, baseUrl, model, apiKey}` | `POST {base}/contents/generations/tasks` → 轮询 `GET {base}/contents/generations/tasks/{id}` | **硬编码 Ark 任务形态**，见 `server/media-generation.ts:310,329` |
| `tts` 语音合成 | `config.tts {provider, key, fishKey, geminiKey, compatKey, baseUrl, voice}` | OpenAI 兼容 `POST {base}/audio/speech`（chatterbox 路线，`compatKey` 作 Bearer）、`GET {base}/audio/voices`；其余走厂商私有接口 | provider 现有 elevenlabs / fish / gemini / moss / chatterbox |
| `asr` 语音识别 | 走 `server/tts/moss.ts` 的 transcribe | 厂商私有接口 | 目前只有 MOSS 一条 |
| `realtime` 实时语音 | `config.live {provider, endpoint, model, key}` | `wss://…/realtime`，协议 `openai-ws` 或 `moss` | 见 [live-providers.ts](../shared/live-providers.ts) |

**结论**：客户端从"七个槽位各配一套"变成"选一个厂商包"，机制已经存在（`VENDOR_BUNDLES`）。
让 mengbot 成为默认选项，不需要新架构，只需要网关给出**同一份结构的机读目录**。

---

## 2. 请求的拓扑

```
                 ┌──────────────── 客户端 ────────────────┐
                 │ 设置页「模型与能力」                     │
                 │  [✓] MengBot 聚合（默认，一把钥匙）      │
                 │     chat  → 可覆盖：DeepSeek            │
                 │     image → 可覆盖：火山方舟            │
                 │     video → 可覆盖：—                   │
                 └──────────────┬──────────────────────────┘
                                │ GET /v1/catalog（无鉴权，公开读）
                                ▼
        ┌──────────────── apikey.mengbot.com.cn ────────────────┐
        │  /v1/catalog      能力包 + 计费口径（新增）          │
        │  /v1/models       模型 + x_capability（扩展）        │
        │  /v1/entitlements 订阅 plan 覆盖哪些能力（新增）      │
        │  /v1/balance      梦币余额（新增）                    │
        │  /v1/usage        按能力用量（新增）                  │
        │                                                     │
        │  能力路由（按路径分流，一把 key 通吃）：              │
        │   /v1/chat/completions      → gpt-load → 对话渠道     │
        │   /v1/images/generations    → 图片渠道                │
        │   /v1/videos                → 视频渠道（标准形态，异步任务）      │
        │   /v1/contents/generations  → 同上（Ark 兼容别名，保留）            │
        │   /v1/audio/speech          → TTS 渠道                │
        │   /v1/audio/transcriptions  → ASR 渠道                │
        │   /v1/realtime (WS)         → 实时语音渠道            │
        └─────────────────────────────────────────────────────┘
```

> ⚠️ 关键取舍：**多模态路由放在 apikey 层，不放进 gpt-load**。
> gpt-load 现在的定位是 OpenAI 兼容 chat 转发；把 images / videos / audio / ws 塞进去等于重写它的数据面。
> apikey 已经有 `/v1/*` 反代，改成按路径分流是它本职内的事。

---

## 3. 契约一：`GET /v1/catalog`（能力包目录）

无鉴权、可缓存（`ETag`，建议 5 分钟）。

```json
{
  "catalog_version": 1,
  "generated_at": "2026-11-22T11:00:00Z",
  "vendors": [
    {
      "id": "mengbot",
      "name": "MengBot 聚合",
      "default": true,
      "auth": "bearer",
      "one_key": true,
      "key_url": "https://pay.mengbot.com.cn/subscribe",
      "docs_url": "https://mengbot.com.cn/docs/capabilities",
      "billing": {
        "plan": { "plans": ["pro", "max"], "checkout_url": "https://pay.mengbot.com.cn/subscribe" },
        "dreamcoin": { "topup_url": "https://pay.mengbot.com.cn/buy", "cny_per_coin": 0.01 }
      },
      "limits": { "rpm": 120, "concurrency": 8 },
      "capabilities": {
        "chat": {
          "base_url": "https://apikey.mengbot.com.cn/api/v1",
          "model": "mengbot-deepseek-flash",
          "auth": "bearer",
          "protocol": "openai-chat",
          "path": "/chat/completions",
          "supports": ["stream", "tools", "responses"]
        },
        "decision": {
          "base_url": "https://apikey.mengbot.com.cn/api/v1",
          "model": "mengbot-decision-lite",
          "auth": "bearer",
          "protocol": "openai-chat",
          "path": "/chat/completions",
          "note": "JSON 约束模式；延迟优先"
        },
        "image": {
          "base_url": "https://apikey.mengbot.com.cn/api/v1",
          "model": "mengbot-image-seedream",
          "auth": "bearer",
          "protocol": "openai-images",
          "path": "/images/generations",
          "sizes": ["1024x1024", "1024x1536", "1536x1024"]
        },
        "video": {
          "base_url": "https://apikey.mengbot.com.cn/api/v1",
          "model": "mengbot-video-seedance",
          "auth": "bearer",
          "protocol": "openai-video",
          "path": "/videos",
          "async": {
            "poll_path": "/videos/{task_id}",
            "content_path": "/videos/{task_id}/content",
            "poll_interval_s": 5,
            "max_wait_s": 600,
            "status_field": "status",
            "done_values": ["completed", "succeeded"]
          },
          "compat": {
            "protocol": "ark-task",
            "path": "/contents/generations/tasks",
            "poll_path": "/contents/generations/tasks/{task_id}"
          },
          "durations_s": [5, 10]
        },
        "tts": {
          "base_url": "https://apikey.mengbot.com.cn/api/v1",
          "model": "mengbot-tts",
          "auth": "bearer",
          "protocol": "openai-speech",
          "path": "/audio/speech",
          "voices_path": "/audio/voices",
          "formats": ["mp3", "wav", "opus"],
          "voices": [
            { "id": "mengbot-female-1", "label": "女声·标准" },
            { "id": "mengbot-male-1", "label": "男声·标准" }
          ]
        },
        "asr": {
          "base_url": "https://apikey.mengbot.com.cn/api/v1",
          "model": "mengbot-asr",
          "auth": "bearer",
          "protocol": "openai-transcribe",
          "path": "/audio/transcriptions",
          "max_mb": 25
        },
        "realtime": {
          "base_url": "wss://apikey.mengbot.com.cn/api/v1/realtime",
          "model": "mengbot-realtime",
          "auth": "bearer",
          "protocol": "openai-ws",
          "input_rate": 16000,
          "output_rate": 24000,
          "voices": [{ "id": "mengbot-rt-1", "label": "实时·标准" }]
        }
      },
      "missing": []
    }
  ]
}
```

字段硬要求（客户端会直接吃）：

| 字段 | 必填 | 用途 |
|---|---|---|
| `vendors[].id` | ✅ | `mengbot` 必须固定，客户端用它做"默认厂商"判定 |
| `vendors[].one_key` | ✅ | true = 一把钥匙填满所有 `capabilities` |
| `capabilities.<cap>.base_url` | ✅ | 直接写进对应槽位；WS 用 `wss://` |
| `capabilities.<cap>.model` | ✅ | 槽位默认模型 |
| `capabilities.<cap>.protocol` | ✅ | 客户端据此选驱动：`openai-chat` / `openai-images` / `ark-task` / `openai-speech` / `openai-transcribe` / `openai-ws` / `moss` |
| `capabilities.<cap>.path` | ✅ | 客户端不改 URL 结构，只拼 base + path |
| `missing[]` | ✅ | 该厂商明确不支持的能力，界面写"不支持"而不是留空 |
| `billing.plan/dreamcoin` | ✅ | 客户端显示"订阅可用/梦币可用"，并给充值链接 |
| `limits` | ⭕ | 提前显示，减少 429 惊讶 |

`protocol` 枚举必须与客户端已有驱动对齐，**不要新增自定义值**：

| protocol | 客户端既有实现 |
|---|---|
| `openai-chat` | `server/drivers/openai-chat.ts` / `openai-responses.ts` |
| `openai-images` | `server/media-generation.ts` 图片分支 |
| `ark-task` | `server/media-generation.ts:310` 视频分支（异步任务 + 轮询） |
| `openai-speech` | `server/tts/chatterbox.ts`（`/audio/speech` + `/audio/voices`） |
| `moss` | `server/tts/moss.ts`（私有协议） |
| `openai-ws` | `shared/live-providers.ts` 的 `openai-ws` 分支 |

---

## 4. 契约二：`GET /v1/models` 扩展（保持 OpenAI 兼容）

现有 `/v1/models` 只给 `id`，客户端只能靠**正则黑名单**猜类型：

```ts
// server/drivers/openai-compat.ts:71 现状
return !/(audio|realtime|tts|transcribe|search|image|embedding|moderation|instruct|codex|computer-use|deep-research|-pro\b)/i.test(id);
```

这条正则正是"界面里混进不能聊的模型"的根因。请按下面扩展（额外字段都带 `x_` 前缀，老客户端忽略即可）：

```json
{
  "object": "list",
  "data": [
    {
      "id": "mengbot-deepseek-flash",
      "object": "model",
      "owned_by": "mengbot",
      "x_capability": "chat",
      "x_capabilities": ["chat", "tools", "stream"],
      "x_protocol": "openai-chat",
      "x_context": 128000,
      "x_upstream": { "vendor": "deepseek", "model": "deepseek-flash" },
      "x_billing": ["plan", "dreamcoin"],
      "x_price_cny_per_mtok": { "in": 0.5, "out": 2.0 },
      "x_verified": "2026-11-21"
    },
    {
      "id": "mengbot-image-seedream",
      "object": "model",
      "owned_by": "mengbot",
      "x_capability": "image",
      "x_protocol": "openai-images",
      "x_upstream": { "vendor": "volcengine-ark", "model": "doubao-seedream-3-0-t2i-250415" },
      "x_price_cny_per_image": 0.2
    }
  ]
}
```

同时请支持过滤参数（客户端拉取时逐能力拉一次，省流量）：

```
GET /v1/models?capability=image
GET /v1/models?capability=realtime
```

`x_capability` 取值必须是第 1 节那七个：`chat` / `image` / `video` / `tts` / `asr` / `realtime` / `decision`。
一个模型可以有多个能力（如 `chat` + `decision`），此时 `x_capabilities` 给全集，`x_capability` 给"主用途"。

---

## 5. 契约三：计费（订阅 plan + 梦币，双轨）

### 5.1 `GET /v1/entitlements`（Bearer）

```json
{
  "plan": "pro",
  "active_until": "2026-12-22T00:00:00Z",
  "caps": {
    "chat": true, "decision": true, "image": true,
    "tts": true, "asr": true, "realtime": true, "video": false
  },
  "period": { "used_cny": 12.4, "limit_cny": 50, "reset_at": "2026-12-22T00:00:00Z" }
}
```

`caps` 是**唯一**决定界面上某能力是否可点的依据；`period` 与该能力无关，只做总额展示。

### 5.2 `GET /v1/balance`（Bearer）

```json
{ "dreamcoin": 1860, "cny_per_coin": 0.01, "equivalent_cny": 18.6, "rate_usd_cny": 7.2 }
```

### 5.3 `GET /v1/usage?by=capability&period=month`（Bearer）

```json
{
  "items": [
    { "capability": "chat", "requests": 1284, "cost_cny": 8.2 },
    { "capability": "image", "requests": 42, "cost_cny": 3.1 },
    { "capability": "realtime", "minutes": 31, "cost_cny": 0.9 }
  ],
  "total_cost_cny": 12.4
}
```

### 5.4 错误语义（客户端要能直接翻译成人话）

| 状态 | body | 客户端行为 |
|---|---|---|
| 401 | `{"error":"invalid_key"}` | 提示重新填钥匙 |
| 402 | `{"error":"insufficient_balance","topup_url":"..."}` | 弹"梦币不足"+ 充值链接 |
| 403 | `{"error":"capability_not_in_plan","capability":"video","upgrade_url":"..."}` | 该能力置灰 + "订阅不含视频" |
| 429 | `{"error":"rate_limited","retry_after":12}` | 退避重试，不切厂商 |
| 503 | `{"error":"no_available_candidate","capability":"image"}` | 提示"该能力暂不可用"，可回退到覆盖厂商 |

**扣费口径只有一处**：网关自己记账（plan 优先抵扣，超出走梦币），客户端只读，不做本地折算。

---

## 6. 密钥与限额

| 项 | 要求 |
|---|---|
| 钥匙形态 | 一把 `sk-gl-…`（或新前缀 `sk-mb-…`，但**二选一**，不再并存） |
| 能力范围 | AccessKey 增加 `filters.capabilities`，便于按能力发钥匙（如只发图片） |
| 限额 | `cost_limit_rules` 无能力维度 → 建议 apikey 侧加 `capability_limits` 表，按能力单独限速/限额 |
| 订阅 | plan 的额度由 `entitlements.period` 表达，不写进 `cost_limit_rules` |
| 吊销 | 换版本号即换钥匙，旧钥匙立即失效（沿用现有 `version` 语义） |

---

## 7. 需要 mengbot-apikey 交付的清单

| 期 | 交付物 | 验收 |
|---|---|---|
| **P0-1** | `GET /v1/catalog` 上线，`vendors` 里含 `id=mengbot`，`chat`/`decision` 两能力齐 | `curl https://apikey.mengbot.com.cn/api/v1/catalog \| jq '.vendors[0].capabilities\|keys'` |
| **P0-2** | `/v1/models` 加 `x_capability` 等扩展字段 + `?capability=` 过滤 | 拉 `?capability=image` 只回图片模型 |
| **P0-3** | `/v1/entitlements` + `/v1/balance` + 402/403 语义 | 无订阅账号请求 `video` → 403 `capability_not_in_plan` |
| **P1-1** | `/v1/images/generations` 路由到图片渠道 | 客户端图片槽位只填 key 即可出图 |
| **P1-2** | `/v1/audio/speech`、`/v1/audio/voices`（OpenAI 兼容） | 客户端 TTS 选"聚合"能出声、能列音色 |
| **P1-3** | `/v1/audio/transcriptions` | 语音转写返回 text |
| **P2-1** | `/v1/videos`（建/查/get content）+ Ark 别名 `/contents/generations/tasks` | 第三方按 OpenAI 文档接得上；客户端 `openai-video` 分支出片 |
| **P2-2** | `/v1/realtime` WS，`openai-ws` 协议 | 客户端实时语音通话可用 |
| **P2-3** | `/v1/usage?by=capability` | 界面按能力显示用量 |
| **P3-1** | `capability_limits` 能力级限额 | 单能力超限只拦该能力 |
| **P3-2** | 对外文档：能力包 + 计费 + 错误码 | 开源文档页可访问 |

---

## 8. 客户端侧对应改动（我们这边做，列出来对齐）

| # | 改动 | 文件 |
|---|---|---|
| C1 | `VENDOR_BUNDLES` 增加 `mengbot` 条目（静态兜底，与 `/v1/catalog` 对齐） | [capability-bundles.ts](../server/model-catalog/capability-bundles.ts) |
| C2 | 新增 `catalogClient`：拉 `/v1/catalog`，成功后**覆盖**静态表（网关是唯一真相） | 新增 `server/model-catalog/bundles-remote.ts` |
| C3 | 设置页「模型与能力」：一个 MengBot 聚合开关 → 一次填满七槽，另留每槽"覆盖"下拉 | ✅ 已落地：面板移到 AI 区顶部（`AiProviderAccounts`），七能力同屏，每槽可选其它厂商 |
| C4 | 退役 `isOpenAIChatModel` 黑名单正则，改用 `x_capability` 分类 | ✅ 已落地：`chatCapabilityOf()`；网关给了标签就信标签，没给才退回 `isOpenAIChatModel`（[openai-compat.ts](../server/drivers/openai-compat.ts)） |
| C5 | 决策槽位新增 `provider=mengbot`（chat + JSON 约束） | ✅ 已落地：`DECIDER_PRESETS` 首位加 `mengbotDecider`（`apikey.mengbot.com.cn/v1` + `mengbot-deepseek-flash`），界面认得出这个名字 |
| C6 | 「聚合额度」卡重做：显示 plan 覆盖能力 + 梦币余额 + 按能力用量，走 `entitlements/balance` | ✅ 已落地：服务端 `gatewayAccount` 代查（钥匙不出服务端，只对白名单主机发请求），卡片读 `GET /api/aggregate/usage`；死掉的 Cloud 桥已退役 |
| C7 | 覆盖厂商选择：每槽可选"聚合 / 其他厂商 / 自定义"，只存差异 | ✅ 已落地：`POST /api/vendor-bundles/plan` 接受 `overrides`，`bundlePlan()` 逐能力选厂商并回报来源 |

---

## 9. 已定事项（2026-11-22 业主拍板）

| # | 议题 | 决定 | 落地含义 |
|---|---|---|---|
| 1 | 视频端点形态 | **抄通用标准**：对外 `POST /v1/videos` + `GET /v1/videos/{id}` + `GET /v1/videos/{id}/content`；Ark 的 `/contents/generations/tasks` 保留为兼容别名 | apikey 侧 `catalog.mjs`：`CAP_PROTOCOL.video` 由 `ark-task` 改 `openai-video`，`CAP_PATH.video` 由 `/contents/generations/tasks` 改 `/videos`，`async` 增 `content_path`；客户端 `media-generation.ts` 新增 `openai-video` 分支（约 60 行），旧 Ark 分支留作回退 |
| 2 | realtime WS | 走透传，但按 §10 的加固清单落地后才上线 | apikey 新增 `server.on("upgrade")` 代理 + ticket 鉴权 + 连接配额 |
| 3 | 钥匙 | **一把钥匙通吃** + AccessKey `filters.capabilities` 白名单 | 不为每个能力多发一把钥匙；只按需收窄 |
| 4 | 抵扣顺序 | **plan 先扣，超出扣梦币**，两者都不允许负余额 | 网关侧单一记账点；402 只在 plan 与梦币都耗尽时出现 |
| 5 | 开放范围 | `/v1/catalog`、`/v1/models` 公开读；外部接入只需 plan 或梦币余额；`entitlements`/`balance`/`usage` 必须 Bearer | 第三方可直接接；元数据接口不暴露他人信息 |

**关于第 1 条的事实说明**：OpenAI 官方 reference 已把 `/v1/videos` 系列标为 *Deprecated*（[developers.openai.com](https://developers.openai.com/api/reference/resources/videos)），
但生态实现（OpenAI SDK 的 `videos` 资源、unsloth 等第三方）仍按这组路径提供（[unsloth PR](https://github.com/unslothai/unsloth/pull/9891)）。
因此策略是：**路径抄它、响应体用任务对象、并长期保留 Ark 别名**——这样第三方按 OpenAI 文档接得上，我们自己也不被单一上游绑死。

---

## 10. realtime WS 透传：安全设计（必须先看结论）

### 10.1 现状判定：现在这条链路**根本不通**

| 环节 | 现状 | 结论 |
|---|---|---|
| Caddy | v2 的 `reverse_proxy` **原生支持 WebSocket**，`websockets` 指令是 v1 写法，不需要 | ✅ 只需保留 `@data path /v1/*` + `flush_interval -1`（已覆盖 `/v1/realtime`） |
| apikey | `createServer` + 手写 `httpRequest` 反代，**没有 `server.on("upgrade")`**（`server/index.mjs:287`、`:251`） | ❌ Upgrade 请求会落到普通 handler，连接被丢弃 |
| 上游 | 需要 `wss://` 直连，且必须换成上游 key | ❌ 未实现 |
| 客户端 | realtime 槽位现在直连厂商（`shared/live-providers.ts`） | ⏳ 改走聚合时要换 endpoint |

所以"WS 会绕过品牌代理"这个判断是对的，但更要紧的是：**它现在连 apikey 都过不去**。上线前必须补 upgrade 代理。

### 10.2 风险清单与缓解（按严重度）

| # | 风险 | 为什么会发生 | 缓解（必须做） |
|---|---|---|---|
| **W1** | **钥匙进日志** | 浏览器 WebSocket API 不能自定义 header，只能 `?token=` / 子协议；query 会被 Caddy access log、apikey log、上游日志记录 | 用**一次性 ticket**（§10.3），key 永不进 URL；日志层过滤 `ticket` 参数 |
| **W2** | **未鉴权就建连** | 默认实现在握手完成、甚至连上游之后才校验 | 在 `upgrade` 事件里**先校验再连上游**；失败直接 `socket.destroy()` |
| **W3** | **长连接绕过计费** | `cost_limit_rules` 是按请求/成本记账，一条 WS 连接可以连续跑几小时 | 按**连接分钟数**记账（`realtime_minutes`），单连接时长上限（默认 60 分钟）+ 每账号并发上限 |
| **W4** | **连接耗尽 / DoS** | 未完成握手的半开连接、无上限并发都能打满进程 | 全局连接上限 + 每账号上限 + 握手超时（5s）+ socket `error` 必须吞掉不炸进程 |
| **W5** | **SSRF** | 代理若从请求参数取上游地址，就能被拿去打内网 | 上游地址**只来自环境变量**，永不读客户端 host/query |
| **W6** | **Cookie 认证被滥用** | 若 WS 认 cookie，任意网页都能借用户会话建连 | WS 只认 `sk-gl-…` 或 ticket，**不认 cookie/session** |
| **W7** | **压缩协商不一致断连** | `permessage-deflate` 一端开一端关 | 透传 `Sec-WebSocket-Extensions` 头，代理只做字节转发、不解压 |
| **W8** | **上游 401/403 被吞** | 握手失败当普通断连处理，用户只看到"连不上" | 上游 4xx 在握手响应阶段原样回给客户端（改写成 401/403 + 原因） |
| **W9** | **CF 橙云 100 秒断连** | 若 `apikey.mengbot.com.cn` 走了 Cloudflare 代理，WS 会被切断 | 确认该域名的代理状态；走橙云则改灰云或用独立子域 `rt.mengbot.com.cn` |
| **W10** | **对账漏算** | WS 用量没进 `settleOnce` 的游标 | realtime 用量单独一张表，与 `settlements` 一起结算 |

### 10.3 推荐鉴权：一次性 ticket

```
POST /v1/realtime/ticket        Authorization: Bearer sk-gl-…
→ 200 {
    "ticket": "rt_9f3c…",                       // 32B 随机，单次使用
    "ws_url": "wss://apikey.mengbot.com.cn/api/v1/realtime",
    "expires_in": 60,
    "model": "mengbot-realtime",
    "voices": ["mengbot-rt-1"]
  }
```

- ticket 存 DB：`{ticket_hash, user_id, key_id, capability:"realtime", expires_at, used_at}`；
- 校验：未过期 + 未使用 + 能力在 plan/梦币内 → 标记 used → 放行；
- 客户端连 `wss://…/v1/realtime`，用 `Sec-WebSocket-Protocol: mb-ticket.rt_9f3c…` 传（不进 query，不进日志）；
  Electron/Node 客户端也可直接带 `Authorization` 头，ticket 只是给浏览器/第三方留的路。

### 10.4 apikey 侧最小实现骨架

```js
import { connect as tlsConnect } from "node:tls";

const WS_UPSTREAM = new URL(process.env.REALTIME_UPSTREAM ?? "wss://upstream.example/v1/realtime");
const WS_KEY = process.env.REALTIME_UPSTREAM_KEY ?? "";
const MAX_PER_USER = Number(process.env.WS_MAX_PER_USER ?? 2);
const MAX_TOTAL = Number(process.env.WS_MAX_TOTAL ?? 50);
const MAX_MINUTES = Number(process.env.WS_MAX_MINUTES ?? 60);

const live = new Map();          // userId → 连接数
let total = 0;

server.on("upgrade", async (req, socket) => {
  socket.on("error", () => {});                       // W4：半开连接不炸进程
  const url = new URL(req.url, "http://placeholder");
  if (url.pathname !== "/v1/realtime") return socket.destroy();

  const who = await authViaTicketOrKey(req, url);      // W1/W2/W6：先鉴权
  if (!who) return kill(socket, 401, "invalid_key");

  const catalog = await buildLiveCatalog();
  if ((catalog.vendors[0].missing ?? []).includes("realtime"))
    return kill(socket, 403, "capability_not_in_plan"); // W8：能力不在订阅内

  const wallet = await keyAuth.wallet(who.userId);
  if (!wallet.hasBalance) return kill(socket, 402, "insufficient_balance");

  if ((live.get(who.userId) ?? 0) >= MAX_PER_USER || total >= MAX_TOTAL)
    return kill(socket, 429, "rate_limited");          // W4

  const up = tlsConnect({ host: WS_UPSTREAM.hostname, port: 443, servername: WS_UPSTREAM.hostname }, () => {
    const head = [
      `GET ${WS_UPSTREAM.pathname} HTTP/1.1`,
      `Host: ${WS_UPSTREAM.host}`,
      `Authorization: Bearer ${WS_KEY}`,               // W5：上游固定，客户端不可指定
    ];
    for (const h of ["sec-websocket-key", "sec-websocket-version",
                     "sec-websocket-protocol", "sec-websocket-extensions"]) {
      if (req.headers[h]) head.push(`${h}: ${req.headers[h]}`);   // W7：扩展头透传
    }
    up.write(head.join("\r\n") + "\r\n\r\n");
    socket.pipe(up).pipe(socket);
  });

  live.set(who.userId, (live.get(who.userId) ?? 0) + 1); total += 1;
  const startedAt = Date.now();
  const close = () => {
    if (!live.has(who.userId)) return;
    live.set(who.userId, live.get(who.userId) - 1); total -= 1;
    if (!live.get(who.userId)) live.delete(who.userId);
    meterRealtime(who, Date.now() - startedAt);        // W3/W10：按分钟记账
    up.destroy(); socket.destroy();
  };
  up.on("error", close); socket.on("close", close); up.on("close", close);
  setTimeout(close, MAX_MINUTES * 60_000);             // W3：单连接时长上限
  socket.setTimeout(30_000, close);                    // 空闲超时
});
```

### 10.5 上线验收（一条都不能跳）

```bash
# 1) 无钥匙握手必须 401，且不打到上游
websocat -v wss://apikey.mengbot.com.cn/api/v1/realtime ; echo "exit=$?"    # 期望 401

# 2) ticket 一次性
T=$(curl -s -X POST https://apikey.mengbot.com.cn/api/v1/realtime/ticket -H "Authorization: Bearer $GL_KEY" | jq -r .ticket)
websocat -H "Sec-WebSocket-Protocol: mb-ticket.$T" wss://apikey.mengbot.com.cn/api/v1/realtime   # 首次通
websocat -H "Sec-WebSocket-Protocol: mb-ticket.$T" wss://apikey.mengbot.com.cn/api/v1/realtime   # 二次必须 401

# 3) 余额为 0 的账号必须 402
# 4) 并发超限必须 429
# 5) 断连后 30 秒内 /v1/usage?capability=realtime 能看到分钟数
# 6) Caddy access log 里 grep 不到任何 sk-gl- / rt_ 明文
```


