# MengBot 聚合 · 客户端对接清单（2026-11-23 第二轮核对）

给接手的客户端同学：这份只讲**现在缺什么、改哪个文件、怎么算做完了**。
本版是逐项核过代码后的状态，不是愿望清单。

核对时间：2026-11-23 06:0x（北京时间）。核对方法：`git status` + 逐文件 grep + `vitest run` + `tsc -b`。

---

## 0. 一句话状态

**你方已完成 4 项（ASR / 按能力用量 / 图片档位落地 / 音色下拉），只剩 1 项：402/403/503 错误语义。**
实时语音在等网关侧的上游通路，不是你的活。

网关侧今天又补了 ASR，所以“转写”这条路两端都通了，**只差控制台开通上游服务**。

---

## 1. 网关已上线的接口（可直接打）

| 接口 | 鉴权 | 状态 |
|---|---|---|
| `GET /v1/catalog` | 无 | 能力包目录，`vendors[0].id=mengbot` |
| `GET /v1/models` | 无 | OpenAI 兼容 + `x_capability` / `x_protocol`，支持 `?capability=` |
| `GET /v1/balance` | Bearer | 梦币余额 + 计价口径 |
| `GET /v1/entitlements` | Bearer | `caps{}`（能不能点）、`unavailable[]`（上游没有的） |
| `GET /v1/usage?by=capability&period=month` | Bearer | 按能力请求数；**`cost_cny` 恒为 null**，总额看 `total_cost_cny` |
| `GET /v1/audio/voices` | 无 | 6 个音色 + 6 个语音模型 |
| `POST /v1/images/generations` | Bearer | 两档：`seedream-image-v5.0-flash`(20 梦币/张) / `hy-image-v3.5-preview`(25) |
| `POST /v1/audio/speech` | Bearer | 已实现（`{model,input,voice,response_format}` → 音频字节），10 梦币/千字 |
| `POST /v1/audio/transcriptions` | Bearer | **今天新增**：multipart `file`(+`model`,`language`) → `{text,duration,language,segments[]}`，2 梦币/分钟 |
| `POST /v1/videos`、`GET /v1/videos/:id[/content]` | Bearer | OpenAI Videos ↔ Ark 任务翻译层，等视频渠道 |
| `WS /v1/realtime` | Bearer（头或 `?key=`） | 双向直通代理已就位，等上游确认 transport |
| `ALLOWED_CAPABILITIES` 闸 | — | 部署级白名单；配了才生效，命中范围外回 **403 `capability_not_in_plan`** |

---

## 2. 你方已完成（本次核对确认，不用重做）

| # | 事项 | 证据 |
|---|---|---|
| C1–C7 | 静态表 / 拉目录覆盖 / 一键填满 / x_capability 分类 / 决策槽 / 额度卡 / 单能力覆盖 | 均在，见下 |
| **1** | **ASR 转写** | `server/vendor-bundles.ts:88-98` 认出 `openai-transcribe` 就 wired（slot `transcribeCompatKey`，写 `transcribe:{provider:"openai-compatible",baseUrl,model}`）；`server/tts/openai-transcribe.ts`、`server/transcribe-choice.ts`、`server/routes/transcribe.ts` 双分支；`server/config.ts:441,589,885` 有 `transcribe` 段与 `MB_TRANSCRIBE_*` env |
| **2** | **按能力用量** | `server/gateway-account.ts:175` 调 `/usage?by=capability&period=month`（失败返回 null 不拖垮卡片）；`src/lib/aggregate-quota.ts:34,80,84`；`src/components/keys/AggregateQuotaCard.tsx:91` 渲染 |
| **4** | **图片档位落地** | `server/avatar-image.ts:33` `const customModel = cfg.imageGen?.customModel`，出图用该字段而非写死 preset |
| **5** | **音色下拉** | `server/tts/chatterbox.ts:70` 优先读 `{base}/audio/voices`（可带 bearer key），读不到才退回 `/models`；`chatterbox.test.ts:60` 直接断言打的是 `https://apikey.mengbot.com.cn/api/v1/audio/voices`；`VoiceSettings.tsx` 同步接入。3 个测试文件 **53 项全过** |

> 说明：`/audio/voices` 优先、`/models` 兜底这个顺序是对的——我们网关的 `/models` 是模型清单，
> 把 `mengbot-deepseek-flash` 塞进音色选择器比不给还糟。这条实现已经不会再犯。

我这边同批做的：`price`/`tiers`/`voices` 三个字段进 `CapabilityDefault` 与 `bundles-remote.ts`；`bundlePlan` 支持 `tiers:{image:"quality"}`；设置页出档位下拉；线上目录夹具测试 7 项；`scripts/check-mengbot-catalog.mjs`。

---

## 3. 还差的 1 项（客户端）

### 3.1 错误语义（唯一还空的硬项）⭐

`src/` 里 `insufficient_balance` / `no_available_candidate` / `capability_not_in_plan` / `topup_url` **四个都是 0 命中**。客户端现在拿不到这些码，只能显示“请求失败”。

要翻成四种人话：

| HTTP | body 关键字段 | 界面行为 |
|---|---|---|
| 402 | `error:"insufficient_balance"`、`topup_url`、`needed:{points,unit,model?}` | “梦币不足，这次需要 N 梦币” + 打开 `topup_url`；**不要**切厂商重试 |
| 403 | `error:"capability_not_in_plan"`、`capability`、`allowed[]`、`message` | 该能力置灰 + “这不在当前套餐/钥匙范围内”，给升级入口 |
| 503 | `error:"no_available_candidate"`、`capability` | “该能力暂不可用”，可回退到覆盖厂商（`overrides` 已经支持） |
| 401 | `error:"invalid_key"` | “钥匙无效”，让用户重填 |

验收：把 `ALLOWED_CAPABILITIES=chat,image` 设到一台测试网关（或直接造响应），界面上 tts 应显示“不在范围”，而不是“网络错误”。
402 的验收：余额调到 0 后调图片，必须弹充值而不是静默失败。

---

## 4. 不归你（等我们）

| 项 | 现状 | 解除条件 |
|---|---|---|
| realtime | 代理模块已就位（鉴权/配额/双向直通），目录仍把 realtime 标 unsupported | gpt-load 出一条 WS 通路 + 确认 transport（`openai-ws`）；确认后我把 `protocol` 写进目录，你方既有分支即可用 |
| video | 翻译层 + 按条计费已就绪 | 控制台开视频服务（Kling/Vidu/Seedance 任一）+ 网关渠道 |
| tts / asr | 两端代码都通了，实测回 402（“服务未开通后付费”） | 控制台 → 在线推理 → 语音模型 → 开 `minimax-speech-2.8-hd` 与 `wand-asr-v1` |

开通后我跑 `bash scripts/probe-data-plane.sh`，目录会自己把能力点亮，客户端不用发版。

---

## 5. 规矩（容易踩）

- `protocol` 只认这几个值：`openai-chat` / `openai-images` / `openai-video` / `ark-task` / `openai-speech` / `openai-transcribe` / `openai-ws` / `moss`。新值会被 `bundles-remote.ts` 丢掉。
- 目录里的 `base_url` 已经是 `.../v1`，只往后拼路径（别拼出 `/v1/v1/...`）。
- `missing[]` 里的能力**不要**造槽位。
- `cost_cny` 恒为 null（结算按钥匙汇总，没有能力维度）——只显示请求数，总额用 `total_cost_cny`；把 null 当 0 会被用户当免费。
- 单价是我们自己定的（上游对图片/视频/语音不回报金额），`price.source = "mengbot-own"`，别当成厂商官方价。

## 6. 自检命令

```bash
node scripts/check-mengbot-catalog.mjs    # 真打线上目录，打印客户端看到的槽位 + 两种档位的补丁
npx vitest run server/model-catalog server/vendor-bundles.test.ts server/routes/vendor-bundles.test.ts \
  server/routes/transcribe.test.ts server/gateway-account.test.ts server/tts/openai-transcribe.test.ts \
  src/components/keys/AggregateQuotaCard.test.ts src/lib/aggregate-quota.test.ts \
  src/components/VendorBundleSettings.dom.test.ts
npx tsc -b --force
```

上次跑的结果：**145/146 通过**（唯一失败是 `catalog.test.ts` 的 esbuild 往 `%TEMP%` 写文件被拒，环境问题）、`tsc` **0 错误**。
