// Speech through our own aggregate: OpenAI's /audio/speech shape, one bearer key, one model id.
// The vendor key never leaves the server, and a refusal is a sentence rather than a raw body.
import type { GatewayCredential } from "../ai-model-resolver.ts";
import { classifyGatewayFailure, type GatewayFailure } from "../gateway-error.ts";

const MAX_AUDIO_BYTES = 32 * 1024 * 1024;
/** The aggregate's speech channel is MiniMax: an empty voice must become a real catalogue voice, never OpenAI's `alloy`. */
export const DEFAULT_GATEWAY_VOICE = "female-shaonv";

export async function synthesizeGateway(
  text: string,
  voice: string,
  model: string,
  gateway: GatewayCredential,
  fetchImpl: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array; mime: string }> {
  const response = await fetchImpl(gateway.baseUrl + "/audio/speech", {
    method: "POST",
    headers: { authorization: "Bearer " + gateway.token, "content-type": "application/json", accept: "audio/*" },
    body: JSON.stringify({ model, input: text, voice: voice.trim() && voice.trim() !== "alloy" ? voice.trim() : DEFAULT_GATEWAY_VOICE, response_format: "mp3" }),
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    let parsed: unknown = null;
    try {
      // Parsed only for the shared 402 classifier; upstream prose is never echoed to the UI or logs.
      parsed = JSON.parse(await response.text());
    } catch { /* status is enough when the gateway sent no readable body */ }
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(new Error("MengBot 聚合拒绝了语音请求，请重新登录 MengBot 账户。"), { status: response.status });
    }
    if (response.status === 402) {
      const failure: GatewayFailure = classifyGatewayFailure(402, parsed);
      throw Object.assign(new Error("MengBot 账户梦币不足，暂时无法合成语音；请充值后再试。"), { status: 402, failure });
    }
    // Other upstream statuses get a fixed sentence: no upstream prose, model ids, keys or headers are passed through.
    throw Object.assign(new Error("MengBot 聚合成语音失败（HTTP " + response.status + "）。"), { status: response.status });
  }
  const advertised = Number(response.headers.get("content-length"));
  if (Number.isFinite(advertised) && advertised > MAX_AUDIO_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw new Error("The generated audio is larger than this app accepts.");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_AUDIO_BYTES) throw new Error("The generated audio is larger than this app accepts.");
  if (!bytes.byteLength) throw new Error("MengBot 聚合没有返回音频。");
  const mime = (response.headers.get("content-type") || "audio/mpeg").split(";")[0]!.trim();
  return { bytes, mime: mime.startsWith("audio/") ? mime : "audio/mpeg" };
}
