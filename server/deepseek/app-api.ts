// DeepSeek 应用 API（全家桶）：联网搜索、网页抓取、OCR、语音合成、语音识别。
//
// 与对话用同一把 DeepSeek API Key（`DEEPSEEK_API_KEY` / 设置里的 DeepSeek 钥匙），Base URL 见官方文档：
//   · Search  POST /v1/tools/search      { query, count?, ori_question?, need_content? }
//   · Fetch   POST /v1/tools/fetch       { url }
//   · OCR     POST /v1/tools/ocr         multipart: file + purpose
//   · TTS     POST /v1/tools/tts         { text, voice_id?, format? }          → 音频字节
//   · ASR     POST /v1/tools/asr         multipart: file                       → { text, duration_ms }
//
// 这一层只做请求与解析：计费、记账、界面都在调用方。错误一律转成 DeepSeekAppError，正文不回显（可能带上游密钥或用户文本）。
import { z } from "zod";

/** 官方文档：https://api-docs.deepseek.com/zh-cn/guides/search · /ocr · /tts · /asr */
export const DEEPSEEK_APP_BASE = "https://api.deepseek.com";
export const DEEPSEEK_TTS_VOICES = ["stella", "tide"] as const;
export type DeepSeekVoice = (typeof DEEPSEEK_TTS_VOICES)[number];

const DEFAULT_TIMEOUT_MS = 60_000;
const OCR_TIMEOUT_MS = 180_000;
const ASR_TIMEOUT_MS = 120_000;

export class DeepSeekAppError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "DeepSeekAppError";
    this.status = status;
    this.code = code;
  }
}

export interface DeepSeekAppOptions {
  key: string;
  /** 覆盖 Base URL（测试、代理或企业网关）。 */
  baseUrl?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  summary: string;
  content: string;
  siteName?: string;
  siteIcon?: string;
  date?: string;
  authority?: number;
  rerankScore?: number;
}

export interface FetchedPage {
  title: string;
  content: string;
}

export interface OcrPage {
  index: number;
  text: string;
  finishReason?: "stop" | "length";
}

export interface OcrResult {
  id?: string;
  pageCount: number;
  pages: OcrPage[];
}

export interface SpeechAudio {
  bytes: Uint8Array;
  mime: "audio/wav" | "audio/mpeg";
}

export interface Transcript {
  text: string;
  /** 接口自己报的时长；拿不到就是 undefined，不猜。 */
  seconds?: number;
}

/** 失败时的可读话术：不回显上游正文，避免把密钥或用户文本带进日志与界面。 */
function refusal(status: number, op: string): string {
  if (status === 400) return `${op}的请求不合法，检查参数后重试。`;
  if (status === 401) return `DeepSeek 不认这把钥匙，检查设置里的 DeepSeek API Key。`;
  if (status === 402) return `DeepSeek 账户余额不足，${op}不可用。`;
  if (status === 403) return `DeepSeek 拒绝了这次${op}（安全策略）。`;
  if (status === 404) return op === "抓取"
    ? "这个网页抓不到可读正文（链接不可用、被站点拦截或内容类型不支持）。"
    : `${op}没有找到可用的内容。`;
  if (status === 413) return `${op}的文件超过了 DeepSeek 的大小上限。`;
  if (status === 408) return `${op}超时，重试一次或换个小一点的文件。`;
  if (status === 429) return `${op}触发了 DeepSeek 的限速，稍后再试。`;
  return `${op}暂时不可用（HTTP ${status}），稍后再试。`;
}

async function bodyOf(response: Response): Promise<{ code?: string; message?: string }> {
  try {
    const parsed = await response.json() as { error?: { code?: unknown; message?: unknown } } | null;
    const code = typeof parsed?.error?.code === "string" ? parsed.error.code : undefined;
    const message = typeof parsed?.error?.message === "string" ? parsed.error.message : undefined;
    return { ...(code ? { code } : {}), ...(message ? { message } : {}) };
  } catch {
    return {};
  }
}

function appError(status: number, op: string, code?: string): DeepSeekAppError {
  return new DeepSeekAppError(refusal(status, op), status, code);
}

function baseOf(options: DeepSeekAppOptions): string {
  return (options.baseUrl || process.env.MB_DEEPSEEK_API_BASE || DEEPSEEK_APP_BASE).replace(/\/+$/, "");
}

function signalOf(options: DeepSeekAppOptions, fallbackMs = DEFAULT_TIMEOUT_MS): AbortSignal {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? fallbackMs);
  return options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
}

/** 一次只读 JSON 请求；网络错误按「连不上」说话，不把底层异常丢给界面。 */
async function postJson<T>(options: DeepSeekAppOptions, path: string, body: unknown, op: string, schema: z.ZodType<T>, timeoutMs?: number): Promise<T> {
  const run = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await run(`${baseOf(options)}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: signalOf(options, timeoutMs),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new DeepSeekAppError(`${op}超时，重试一次。`, 504);
    }
    throw new DeepSeekAppError(`连不上 DeepSeek（${op}），检查网络后重试。`, 0);
  }
  if (!response.ok) {
    const { code } = await bodyOf(response);
    throw appError(response.status, op, code);
  }
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new DeepSeekAppError(`${op}返回了读不懂的结果，稍后再试。`, 502);
  return parsed.data;
}

const searchSchema = z.object({
  results: z.array(z.object({
    title: z.string().default(""),
    url: z.string().default(""),
    snippet: z.string().default(""),
    summary: z.string().default(""),
    content: z.string().default(""),
    site_name: z.string().nullable().optional(),
    site_icon: z.string().nullable().optional(),
    date: z.string().nullable().optional(),
    authority: z.number().nullable().optional(),
    rerank_score: z.number().nullable().optional(),
  }).passthrough()).default([]),
}).passthrough();

/** 联网搜索：`count` 是返回条数（1–50），`needContent` 让 `content` 带上网页正文。 */
export async function deepSeekSearch(options: DeepSeekAppOptions, input: { query: string; count?: number; needContent?: boolean; oriQuestion?: string }): Promise<SearchResult[]> {
  const query = input.query.trim();
  if (!query) throw new DeepSeekAppError("搜索词不能为空。", 400);
  if (query.length > 128) throw new DeepSeekAppError("搜索词最多 128 个字符。", 400);
  const count = Math.min(50, Math.max(1, Math.trunc(input.count ?? 10)));
  const data = await postJson(options, "/v1/tools/search", {
    query,
    count,
    ...(input.needContent ? { need_content: true } : {}),
    ...(input.oriQuestion?.trim() ? { ori_question: input.oriQuestion.trim().slice(0, 128) } : {}),
  }, "搜索", searchSchema);
  return data.results.map((row) => ({
    title: row.title,
    url: row.url,
    snippet: row.snippet,
    summary: row.summary,
    content: row.content,
    ...(row.site_name ? { siteName: row.site_name } : {}),
    ...(row.site_icon ? { siteIcon: row.site_icon } : {}),
    ...(row.date ? { date: row.date } : {}),
    ...(typeof row.authority === "number" ? { authority: row.authority } : {}),
    ...(typeof row.rerank_score === "number" ? { rerankScore: row.rerank_score } : {}),
  }));
}

const fetchSchema = z.object({ title: z.string().default(""), content: z.string().default("") }).passthrough();

/** 抓取单个网页，返回 Markdown 正文。只接受带 host 的 http(s) URL，不带账号密码。 */
export async function deepSeekFetch(options: DeepSeekAppOptions, url: string): Promise<FetchedPage> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new DeepSeekAppError("要抓取的链接不是合法地址。", 400);
  }
  if (!/^https?:$/.test(parsed.protocol) || !parsed.host || parsed.username || parsed.password) {
    throw new DeepSeekAppError("只抓取带 host 的 http(s) 链接，且不能带账号密码。", 400);
  }
  return postJson(options, "/v1/tools/fetch", { url: parsed.toString() }, "抓取", fetchSchema);
}

const ocrSchema = z.object({
  id: z.string().optional(),
  page_count: z.number().optional(),
  pages: z.array(z.object({
    index: z.number().default(0),
    text: z.string().default(""),
    finish_reason: z.enum(["stop", "length"]).optional(),
  }).passthrough()).default([]),
}).passthrough();

async function postForm<T>(options: DeepSeekAppOptions, path: string, form: FormData, op: string, schema: z.ZodType<T>, timeoutMs: number): Promise<T> {
  const run = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await run(`${baseOf(options)}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.key}` },
      body: form,
      redirect: "error",
      signal: signalOf(options, timeoutMs),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new DeepSeekAppError(`${op}超时，重试一次或换个小一点的文件。`, 504);
    }
    throw new DeepSeekAppError(`连不上 DeepSeek（${op}），检查网络后重试。`, 0);
  }
  if (!response.ok) {
    const { code } = await bodyOf(response);
    throw appError(response.status, op, code);
  }
  // 识别开始后状态码已是 200，失败信息在正文的 error 对象里。
  const raw = await response.json().catch(() => null) as { error?: { code?: unknown } } | null;
  if (raw && typeof raw === "object" && "error" in raw && raw.error) {
    const code = typeof raw.error.code === "string" ? raw.error.code : undefined;
    throw new DeepSeekAppError(refusal(502, op), 502, code);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new DeepSeekAppError(`${op}返回了读不懂的结果，稍后再试。`, 502);
  return parsed.data;
}

/** OCR：识别 PDF / Word / PowerPoint / 图片里的文字，按页返回。`purpose` 决定是否保留版面坐标标记。 */
export async function deepSeekOcr(options: DeepSeekAppOptions, input: {
  bytes: Uint8Array;
  filename: string;
  mime?: string;
  purpose?: "text_recognition" | "rich_layout_recognition";
}): Promise<OcrResult> {
  if (!input.bytes.byteLength) throw new DeepSeekAppError("要识别的内容是空的。", 400);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(input.bytes)], { type: input.mime || "application/octet-stream" }), input.filename || "file");
  form.append("purpose", input.purpose ?? "text_recognition");
  const data = await postForm(options, "/v1/tools/ocr", form, "OCR", ocrSchema, OCR_TIMEOUT_MS);
  return {
    ...(data.id ? { id: data.id } : {}),
    pageCount: data.page_count ?? data.pages.length,
    pages: data.pages.map((page) => ({
      index: page.index,
      text: page.text,
      ...(page.finish_reason ? { finishReason: page.finish_reason } : {}),
    })),
  };
}

/** 语音合成：整段返回 WAV。前端按句子切块调用，首句更快出声。 */
export async function deepSeekTts(options: DeepSeekAppOptions, input: {
  text: string;
  voiceId?: DeepSeekVoice;
  format?: "wav" | "pcm";
}): Promise<SpeechAudio> {
  const text = input.text.trim();
  if (!text) throw new DeepSeekAppError("没有可朗读的文本。", 400);
  const format = input.format ?? "wav";
  const run = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await run(`${baseOf(options)}/v1/tools/tts`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.key}`, "content-type": "application/json", accept: format === "wav" ? "audio/wav" : "audio/pcm" },
      body: JSON.stringify({ text, format, ...(input.voiceId ? { voice_id: input.voiceId } : {}) }),
      redirect: "error",
      signal: signalOf(options),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new DeepSeekAppError("语音合成超时，重试一次。", 504);
    }
    throw new DeepSeekAppError("连不上 DeepSeek 语音合成，检查网络后重试。", 0);
  }
  if (!response.ok) {
    const { code } = await bodyOf(response);
    throw appError(response.status, "语音合成", code);
  }
  const mime = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new DeepSeekAppError("语音合成的音频下载被打断，重试一次。", 502);
  }
  if (!bytes.byteLength) throw new DeepSeekAppError("语音合成返回了空音频，重试一次。", 502);
  // 播放器认容器：WAV 带文件头；raw PCM 不能直接播，按 WAV 之外的音频处理会误导，所以只放行 wav。
  if (format === "pcm" || (mime && !mime.startsWith("audio/"))) {
    throw new DeepSeekAppError("语音合成返回了无法直接播放的格式，改用 wav 再试。", 502);
  }
  return { bytes, mime: mime.includes("mpeg") ? "audio/mpeg" : "audio/wav" };
}

const asrSchema = z.object({
  text: z.string().default(""),
  duration_ms: z.number().nullable().optional(),
}).passthrough();

/** 语音识别：一次一整段（WAV 16-bit PCM 或 Ogg Opus），返回转写文本与接口报的时长。 */
export async function deepSeekAsr(options: DeepSeekAppOptions, input: { bytes: Uint8Array; filename?: string; mime?: string }): Promise<Transcript> {
  if (!input.bytes.byteLength) throw new DeepSeekAppError("录音是空的。", 400);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(input.bytes)], { type: input.mime || "audio/wav" }), input.filename || "audio.wav");
  const data = await postForm(options, "/v1/tools/asr", form, "语音识别", asrSchema, ASR_TIMEOUT_MS);
  const seconds = typeof data.duration_ms === "number" && Number.isFinite(data.duration_ms) ? data.duration_ms / 1000 : undefined;
  return { text: data.text.trim(), ...(seconds !== undefined ? { seconds } : {}) };
}

/** 这把钥匙能不能用在这几条应用 API 上：由调用方决定用哪把钥匙，这里只回答有没有。 */
export function appApiKeyOf(key: string | undefined | null): string | null {
  const trimmed = key?.trim();
  return trimmed ? trimmed : null;
}
