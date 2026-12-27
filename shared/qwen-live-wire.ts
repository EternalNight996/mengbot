/** Qwen-Audio-Live native JSON wire (Alibaba Qianwen AI platform, Beijing MaaS).
 * This is NOT OpenAI Realtime: audio goes in `session.input_audio.append` (raw base64 PCM, no `audio` wrapper),
 * replies arrive as `session.output_audio.delta.delta`; readiness needs `session.created` → `session.update`
 * → `session.updated`. No key ever appears in these frames or URLs. */
export const QWEN_LIVE_SERVICE_MODEL = "qwen-audio-3.1-live";
export const QWEN_LIVE_DEFAULT_FRONT_MODEL = "qwen-audio-4.0-realtime-preview";
export const QWEN_LIVE_INPUT_RATE = 16_000;
export const QWEN_LIVE_OUTPUT_RATE = 24_000;
export const QWEN_LIVE_CLOSE_ACK_MS = 3_000;

const id = (prefix: string): string => `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export interface QwenLiveSessionOptions {
  model?: string;
  instructions?: string;
  voice?: string;
}

/** First client frame after session.created. Model is the front model, not the commercial service id. */
export function qwenLiveSessionUpdate(options: QwenLiveSessionOptions = {}, eventId = id("evt_init")): string {
  const model = options.model?.trim() || QWEN_LIVE_DEFAULT_FRONT_MODEL;
  const voice = options.voice?.trim();
  return JSON.stringify({
    type: "session.update",
    event_id: eventId,
    session: {
      model,
      modalities: ["text", "audio"],
      turn_detection: { type: "duplex" },
      delegation: { type: "client" },
      ...(options.instructions?.trim() ? { instructions: options.instructions.trim().slice(0, 65_536) } : {}),
      ...(voice ? { voice } : {}),
    },
  });
}

export function qwenLiveAudioAppend(pcm: Buffer): string | null {
  if (!pcm?.length) return null;
  return JSON.stringify({ type: "session.input_audio.append", audio: pcm.toString("base64") });
}

/** Official mute/unmute controls; audio already sent is not replayed. */
export function qwenLiveMuteFrame(muted: boolean, eventId = id("evt_mute")): string {
  return JSON.stringify({ type: muted ? "session.input_audio.mute" : "session.input_audio.unmute", event_id: eventId });
}

export function qwenLiveSessionClose(eventId = id("evt_close")): string {
  return JSON.stringify({ type: "session.close", event_id: eventId });
}

export type QwenLiveEvent =
  | { kind: "created"; session?: string; model?: string }
  | { kind: "updated"; session?: string; model?: string }
  | { kind: "audio"; pcm: Buffer }
  | { kind: "transcript"; role: "user" | "assistant"; delta: string }
  | { kind: "closed"; reason?: string; seconds?: number }
  | { kind: "error"; message: string; code?: string }
  | { kind: "usage"; seconds?: number }
  | { kind: "ignored" };

/** Pure decoder: malformed/non-JSON/binary -> null; recognised but unused events -> ignored. */
export function readQwenLiveEvent(raw: unknown): QwenLiveEvent | null {
  let value: unknown = raw;
  if (Buffer.isBuffer(raw)) value = raw.toString("utf8");
  if (typeof value !== "string") return null;
  let event: Record<string, unknown>;
  try { const parsed: unknown = JSON.parse(value); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null; event = parsed as Record<string, unknown>; } catch { return null; }
  const type = text(event.type);
  const session = event.session && typeof event.session === "object" ? event.session as Record<string, unknown> : undefined;
  if (type === "session.created" || type === "session.updated") {
    return { kind: type === "session.created" ? "created" : "updated", ...(text(session?.id) ? { session: text(session?.id) } : {}), ...(text(session?.model) ? { model: text(session?.model) } : {}) };
  }
  if (type === "session.output_audio.delta") {
    const delta = text(event.delta);
    if (!delta || !/^[A-Za-z0-9+/=\r\n]+$/.test(delta)) return { kind: "ignored" };
    const pcm = Buffer.from(delta, "base64");
    return pcm.length ? { kind: "audio", pcm } : { kind: "ignored" };
  }
  if (type === "session.input_transcript.delta") return { kind: "transcript", role: "user", delta: text(event.delta) };
  if (type === "session.output_transcript.delta") return { kind: "transcript", role: "assistant", delta: text(event.delta) };
  if (type === "session.usage.updated") return { kind: "usage", ...(Number.isFinite(Number(event.usage && (event.usage as Record<string, unknown>).seconds)) ? { seconds: Number((event.usage as Record<string, unknown>).seconds) } : {}) };
  if (type === "session.closed") {
    const usage = event.usage && typeof event.usage === "object" ? event.usage as Record<string, unknown> : undefined;
    return { kind: "closed", ...(text(event.reason) ? { reason: text(event.reason) } : {}), ...(Number.isFinite(Number(usage?.seconds)) ? { seconds: Number(usage?.seconds) } : {}) };
  }
  if (type === "error") {
    const error = event.error && typeof event.error === "object" ? event.error as Record<string, unknown> : {};
    return { kind: "error", message: text(error.message) || "Qwen-Audio-Live error", ...(text(error.code) ? { code: text(error.code) } : {}) };
  }
  return { kind: "ignored" };
}
