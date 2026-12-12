# DeepSeek 应用 API 接入（搜索 / 抓取 / OCR / 语音 / Chatbot）

来源：<https://api-docs.deepseek.com/zh-cn/guides/build_a_chatbot>、[思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode)、
[网页搜索与抓取](https://api-docs.deepseek.com/zh-cn/guides/search)、[OCR](https://api-docs.deepseek.com/zh-cn/guides/ocr)、
[语音合成](https://api-docs.deepseek.com/zh-cn/guides/tts)、[语音识别](https://api-docs.deepseek.com/zh-cn/guides/asr)。

## 1. 价目表更正（2026-11-23）

旧表把 DeepSeek 当成 `deepseek-chat` 的老价（$0.28 / $0.028 / $0.42 每百万 token，按 7.2 折人民币 = ¥2.02 / ¥3.02），
与官方 DeepSeek-V4.1 / V4-Pro 的刊例价不符。现按官方人民币价重写（`server/prices.ts`）：

| 模型 | 高峰 输入 / 缓存命中 / 输出 | 空闲（北京时间 00:30–08:30） |
|---|---|---|
| `deepseek-flash`（DeepSeek-V4.1-Flash-1017） | ¥2 / ¥0.04 / ¥8 | ¥1 / ¥0.02 / ¥4 |
| `deepseek-v4-pro`（DeepSeek-V4-Pro-0813） | ¥9 / ¥0.30 / ¥27 | ¥4.5 / ¥0.15 / ¥13.5 |

- 账本按一笔账发生的时间选档（`isOffPeak`），空闲时段五折；历史已落账的估算不重写。
- 模型卡片显示高峰价，并附「空闲 ¥x/¥y」；工具提示说明空闲时段与五折。
- 官方价格页：<https://api-docs.deepseek.com/zh-cn/quick_start/pricing>。

> 这笔钱与「DeepSeek 平台实际消费」的差异主要来自 token 估算：跨轮重发的上下文按缓存命中单独记账，但估算口径比平台账单粗。
> 价目表只保证「按官方单价算」，不承诺复刻平台账单；`costSource` 会标明 estimated / reported。

## 2. 已接入的能力

### 2.1 语音合成（朗读回答 / 语音条）

- 选择：设置 → 语音 → 引擎 → **DeepSeek**（用设置里同一把 DeepSeek API Key，不另存钥匙）。
- 音色：`stella`（海星，女声，默认）、`tide`（暗潮，男声）；语种按文本自动识别。
- 代码：`server/deepseek/app-api.ts` → `server/tts/deepseek.ts` → `server/tts/index.ts`。
- 计费：¥3 / 万字符（刊例价），价目键 `deepseek-tts`。

### 2.2 语音识别（语音输入 / 语音条转写）

- 设置：`config.transcribe.provider = "deepseek"`（不填时按钥匙自动判断：聚合网关 > MOSS > DeepSeek）。
- 录音格式：DeepSeek 只收 16-bit PCM WAV 或 Ogg Opus；页面里用 `src/lib/wav.ts` 把 MediaRecorder 的 WebM 解码成 16 kHz 单声道 WAV 再上传。
- 计费：¥0.78 / 小时，按接口报的时长精确到秒，价目键 `deepseek-asr`。
- 代码：`server/tts/deepseek.ts#transcribe`、`server/routes/transcribe.ts`、`server/transcribe-choice.ts`。

### 2.3 OCR

`POST /api/deepseek/ocr`，本地服务代理 DeepSeek OCR（文件不落盘、不存 Files API）：

```json
{ "file": "<base64>", "filename": "合同.pdf", "mime": "application/pdf", "purpose": "text_recognition" }
```

返回 `{ "id", "pageCount", "pages": [{ "index", "text", "finishReason" }] }`。
`purpose` 取 `text_recognition`（纯文本提取）或 `rich_layout_recognition`（保留 `<｜box｜>` 坐标）。
上限 100 MiB / 1000 页，计费 ¥1.5 / 千页（成功页数）。

### 2.4 网页搜索与抓取

- `POST /api/deepseek/search`：`{ "query": "...", "count": 10, "needContent": false }` → `{ "results": [...] }`。
- `POST /api/deepseek/fetch`：`{ "url": "https://..." }` → `{ "title", "content" }`。
- 计费：各 ¥5 / 千次成功请求。
- 对话里的联网搜索由 DeepSeek Harness 自己完成（`deepseek_web_search` / `deepseek_read_url` 服务端工具，不额外计费），
  这两个本机接口是给应用层用的原始 JSON API。

## 3. 思考模式

DeepSeek Harness 以 `reasoning_effort`（`off / low / high / max`）暴露思考档位，MengBot 的 ACP 驱动（`server/drivers/acp/deepseek.ts`）
已把它作为模型变体透传，不需要新代码。默认开启思考，effort 默认 `high`；思考模式下的 `temperature` / `presence_penalty` 等参数不生效。

## 4. Chatbot 的其余功能

| 功能 | 现状 |
|---|---|
| 联网搜索 / 阅读链接 | DeepSeek Harness 服务端工具，默认开启；本机另有 2.4 的原始接口 |
| 文件输入 / 文件解析 | 附件走引擎自己的读文件能力；纯文本/图文混排解析可用 2.3 的 OCR |
| 会话标题 | 已有 `thread-title-generate`（`features.llmThreadTitles`），不必再走 DeepSeek 的 `title` 参数 |
| 用户元信息标记 | 由引擎侧提示词与时间注入负责 |
| 模型内容安全 | DeepSeek 的 `safety_check` 面向对外服务；本机单用户场景未开启，若要对外发布需在服务端请求里加上并履行合规义务 |

## 5. 配置

- 钥匙：设置 → 模型与提供方 → DeepSeek（写进 `config.json` 的 `deepseek.key`，也可用 `DEEPSEEK_API_KEY` / `MB_DEEPSEEK_API_KEY`）。
- Base URL：默认 `https://api.deepseek.com`，可用环境变量 `MB_DEEPSEEK_API_BASE` 覆盖（代理/企业网关/测试）。
- 新增计价键：`deepseek-tts`（字符）、`deepseek-asr`（秒），运营方可在 `billing.prices` 覆盖。
