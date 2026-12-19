// OpenAI 形态的语音转写：`POST {base}/audio/transcriptions`（multipart：file + model）→ `{ text }`。
//
// 我们自己的聚合网关就是这条路；MOSS 的私有接口另有一条（server/tts/moss.ts），两条同形，
// 调用方按 `config.transcribe.provider` 选，不在这里做厂商探测。
import { classifyGatewayFailure, type GatewayFailure } from "../gateway-error.ts";

export const DEFAULT_OPENAI_ASR_MODEL = "wand-asr-v1";

export interface TranscribeEndpoint {
  /** 已在 /v1 上的基址，例如 https://apikey.mengbot.com.cn/api/v1 */
  baseUrl: string;
  key: string;
  model?: string;
}

/** `https://gw/v1` + `/audio/transcriptions`；已经带尾巴的基址不会拼成 `/v1/v1/...`。 */
export function transcriptionUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "").replace(/\/audio\/transcriptions$/, "");
  return base + "/audio/transcriptions";
}

export async function transcribeOpenAiCompatible(
  audio: Uint8Array,
  mime: string,
  endpoint: TranscribeEndpoint,
  send: typeof fetch = globalThis.fetch,
): Promise<{ text: string; seconds?: number }> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime || "audio/wav" }), "audio");
  form.append("model", endpoint.model?.trim() || DEFAULT_OPENAI_ASR_MODEL);

  let response: Response;
  try {
    response = await send(transcriptionUrl(endpoint.baseUrl), {
      method: "POST",
      headers: { authorization: `Bearer ${endpoint.key}`, accept: "application/json" },
      body: form,
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") throw new Error("转写超时了，换一段短一点的录音再试。");
    throw new Error("连不上转写服务，检查设置里的地址和网络。");
  }

  const parsed = await response.json().catch(() => null) as { text?: unknown; usage?: { seconds?: unknown } } | null;
  if (!response.ok) {
    // 402 额度不足 / 403 范围不符 各走各的处理：界面要据此弹充值或提示换厂商，不能都报"转写失败"。
    const failure: GatewayFailure = classifyGatewayFailure(response.status, parsed);
    throw Object.assign(new Error(failure.message), { failure });
  }
  if (!parsed || typeof parsed.text !== "string") throw new Error("转写服务返回了读不懂的内容，稍后再试。");
  const seconds = typeof parsed.usage?.seconds === "number" && Number.isFinite(parsed.usage.seconds) ? parsed.usage.seconds : undefined;
  return { text: parsed.text.trim(), ...(seconds !== undefined ? { seconds } : {}) };
}
