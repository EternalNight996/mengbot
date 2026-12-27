/**
 * Doubao-Seed-Realtime-1.0 audio/video wire contract (protocol model 1.3.0.0).
 *
 * This is a NEW, explicit opt-in channel: it shares no frames, binary audio, playback receipts,
 * attach/ack messages or Seeduplex 1.2.6.1 parser with the existing audio-only paths. Everything
 * here is a pure function over strings/bytes (usable in the browser and on the server).
 *
 * Evidence level: shapes come from the vendor's AV documentation page and its published duplex
 * demo, NOT from a live AV call. Fields the documentation leaves open are isolated below so a
 * future probe only has to revisit this file (see implementation-av.md).
 */

/** Official AV WSS endpoint. Server-side only; the API key never appears in a URL or browser. */
export const DOUBAO_AV_ENDPOINT = "wss://openspeech.bytedance.com/api/v3/realtime";
/** AV session model, fixed by the AV page. NOT interchangeable with Seeduplex's 1.2.6.1. */
export const DOUBAO_AV_MODEL = "1.3.0.0";
export const DOUBAO_AV_INPUT_RATE = 16_000;
export const DOUBAO_AV_OUTPUT_RATE = 24_000;
/** One 20 ms mono PCM16LE input packet. */
export const DOUBAO_AV_AUDIO_CHUNK_BYTES = 640;
/** Highest frame rate the AV page allows (string on the wire). Excess frames are dropped by the gateway. */
export const DOUBAO_AV_VIDEO_FRAME_RATE = "2";
export const DOUBAO_AV_VIDEO_FRAME_FORMAT = "JPEG";
/** Self-imposed app budget after Base64 decoding, not a documented vendor quota. Raised from 100 KiB so a 720p
 * desktop frame keeps high JPEG quality (readable window text) instead of being compressed to q0.36. */
export const DOUBAO_AV_JPEG_BUDGET_BYTES = 384 * 1024;
/** Self-imposed cap on one decoded downlink PCM delta; protects the server from unbounded JSON. */
export const DOUBAO_AV_MAX_DOWNLINK_AUDIO_BYTES = 256 * 1024;
/** Self-imposed bound on operator instructions sent to the model. */
export const DOUBAO_AV_MAX_INSTRUCTIONS_CHARS = 8_000;
const MAX_CAPTION_CHARS = 16_384;
const DOUBAO_AV_MAX_TOOL_CALLS = 16;
const DOUBAO_AV_TOOL_ARGUMENTS_MAX_CHARS = 32_000;
const DOUBAO_AV_TOOL_RESULT_MAX_CHARS = 8_000;
const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
const VOICE_PATTERN = /^[A-Za-z0-9_.:-]+$/;

export type DoubaoAvWireErrorCode =
  | "invalid_event_id" | "invalid_frame_id" | "invalid_voice" | "invalid_instructions" | "invalid_model"
  | "invalid_audio" | "invalid_image" | "image_too_large" | "invalid_options";

/** Raised by wire builders for malformed local input. Messages name the rule, never the payload. */
export class DoubaoAvWireError extends Error {
  readonly code: DoubaoAvWireErrorCode;
  constructor(code: DoubaoAvWireErrorCode, message: string) {
    super(message);
    this.name = "DoubaoAvWireError";
    this.code = code;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function validId(value: unknown, maxLength: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength || !ID_PATTERN.test(value)) {
    throw new DoubaoAvWireError("invalid_event_id", "event/frame ids must be short ASCII tokens");
  }
  return value;
}

function eventIdOf(value: string): string { return validId(value, 128); }
function frameIdOf(value: string): string {
  try { return validId(value, 64); } catch { throw new DoubaoAvWireError("invalid_frame_id", "frame id must be a short ASCII token"); }
}

export interface DoubaoAvSessionInput {
  /** Server-selected, vendor-verified AV voice id. No default is invented by this module. */
  voice: string;
  /** Already-sanitised operator instructions (no secrets, env or user files). Bounded, then trimmed. */
  instructions?: string;
  /** True only after the user explicitly authorised the camera for this call. Defaults to audio-only. */
  video?: boolean;
  /** Wire model for session.model. Defaults to the published 1.3.0.0; a gateway relay passes the wire model its catalogue declared. */
  model?: string;
  /** Server-built standard JSON-Schema function tools. Absent/empty keeps the session audio/video-only with no tools key. */
  tools?: readonly unknown[];
}

/** Keeps only well-formed function tool definitions, same allowlist shape Seeduplex uses. */
function cleanAvTools(value: unknown): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const out: Array<Record<string, unknown>> = [];
  for (const tool of value.slice(0, 32)) {
    if (!isRecord(tool) || tool.type !== "function" || typeof tool.name !== "string" || !/^[\w.-]{1,80}$/.test(tool.name)) continue;
    if (typeof tool.description !== "string" || !isRecord(tool.parameters)) continue;
    try {
      const copy = JSON.parse(JSON.stringify(tool)) as unknown;
      if (isRecord(copy) && isRecord(copy.parameters)) out.push(copy);
    } catch { /* not serializable: drop */ }
  }
  return out.length ? out : undefined;
}

/**
 * Builds session.create for the AV channel. Throws DoubaoAvWireError on bad server config.
 * The endpoint, audio formats and frame format are fixed; the wire model defaults to 1.3.0.0 and a gateway relay may pass the one its catalogue declared.
 * @example doubaoAvSessionCreate({ voice: verifiedVoice, instructions: "你是通话助手" }, "evt-1")
 */
export function doubaoAvSessionCreate(input: DoubaoAvSessionInput, eventId: string): string {
  const event_id = eventIdOf(eventId);
  if (!isRecord(input)) throw new DoubaoAvWireError("invalid_options", "session input must be an object");
  const voice = typeof input.voice === "string" ? input.voice.trim() : "";
  if (!voice || voice.length > 128 || !VOICE_PATTERN.test(voice)) throw new DoubaoAvWireError("invalid_voice", "voice must be a server-configured voice id");
  let instructions: string | undefined;
  if (input.instructions !== undefined) {
    if (typeof input.instructions !== "string") throw new DoubaoAvWireError("invalid_instructions", "instructions must be text");
    // Intentionally remove C0 controls (except newlines/tabs handled below) from prompt text.
    // eslint-disable-next-line no-control-regex
    const cleaned = input.instructions.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").replace(/\r\n?/g, "\n").trim();
    instructions = Array.from(cleaned).slice(0, DOUBAO_AV_MAX_INSTRUCTIONS_CHARS).join("").trim() || undefined;
  }
  if (input.video !== undefined && typeof input.video !== "boolean") throw new DoubaoAvWireError("invalid_options", "video must be a boolean");
  let model = DOUBAO_AV_MODEL;
  if (input.model !== undefined) {
    if (typeof input.model !== "string") throw new DoubaoAvWireError("invalid_model", "model must be a wire model id");
    const asked = input.model.trim();
    if (!asked || asked.length > 64 || !/^[A-Za-z0-9_.:-]+$/.test(asked)) throw new DoubaoAvWireError("invalid_model", "model must be a short wire model id");
    model = asked;
  }
  const tools = cleanAvTools(input.tools);
  const session: Record<string, unknown> = {
    model,
    ...(instructions ? { instructions } : {}),
    ...(tools ? { tools } : {}),
    audio: {
      input: { format: { type: "pcm", rate: DOUBAO_AV_INPUT_RATE } },
      output: { format: { type: "pcm_s16le", rate: DOUBAO_AV_OUTPUT_RATE }, voice, speed: 0, loudness: 0 },
    },
  };
  // Gate candidate: docs show JPEG + rate "2" but do not spell out accepted rate tokens/defaults.
  if (input.video === true) session.video = { frame_format: DOUBAO_AV_VIDEO_FRAME_FORMAT, frame_rate: DOUBAO_AV_VIDEO_FRAME_RATE };
  // Deliberately absent: extension.*, visual_search_config, speech_text_buffer.
  return JSON.stringify({ type: "session.create", event_id, session });
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i += 1) table[BASE64_ALPHABET.charCodeAt(i)] = i;
  return table;
})();

/** Strict Base64 encoder (accepts any Uint8Array/Buffer; empty input gives an empty string). */
export function encodeDoubaoAvBase64(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) throw new DoubaoAvWireError("invalid_options", "base64 input must be bytes");
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += BASE64_ALPHABET[a >> 2]! + BASE64_ALPHABET[((a & 3) << 4) | (b >> 4)]!;
    out += i + 1 < bytes.length ? BASE64_ALPHABET[((b & 15) << 2) | (c >> 6)]! : "=";
    out += i + 2 < bytes.length ? BASE64_ALPHABET[c & 63]! : "=";
  }
  return out;
}

/**
 * Canonical, padded RFC 4648 Base64 to bytes. Rejects whitespace, data URLs, non-zero pad bits,
 * empty input and anything over maxBytes. Returns null instead of throwing for untrusted input.
 */
export function decodeDoubaoAvBase64(value: unknown, maxBytes = DOUBAO_AV_MAX_DOWNLINK_AUDIO_BYTES): Uint8Array | null {
  if (typeof value !== "string" || value.length === 0 || value.length % 4 !== 0) return null;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || value.length > Math.ceil(maxBytes / 3) * 4) return null;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const outLength = (value.length / 4) * 3 - padding;
  if (outLength < 1 || outLength > maxBytes) return null;
  const out = new Uint8Array(outLength);
  let offset = 0;
  for (let i = 0; i < value.length; i += 4) {
    const a = BASE64_LOOKUP[value.charCodeAt(i)]!;
    const b = BASE64_LOOKUP[value.charCodeAt(i + 1)]!;
    const c = value[i + 2] === "=" ? 0 : BASE64_LOOKUP[value.charCodeAt(i + 2)]!;
    const d = value[i + 3] === "=" ? 0 : BASE64_LOOKUP[value.charCodeAt(i + 3)]!;
    if (offset < outLength) out[offset++] = (a << 2) | (b >> 4);
    if (offset < outLength) out[offset++] = ((b & 15) << 4) | (c >> 2);
    if (offset < outLength) out[offset++] = ((c & 3) << 6) | d;
  }
  // Canonical re-encode also rejects non-zero unused bits that Buffer.from would silently accept.
  return encodeDoubaoAvBase64(out) === value ? out : null;
}

/** One user audio packet: mono PCM16LE, even length, at most one 640-byte 20 ms packet. */
export function doubaoAvAudioAppend(pcm: Uint8Array, eventId: string): string {
  const event_id = eventIdOf(eventId);
  if (!(pcm instanceof Uint8Array) || pcm.byteLength === 0 || pcm.byteLength % 2 !== 0 || pcm.byteLength > DOUBAO_AV_AUDIO_CHUNK_BYTES) {
    throw new DoubaoAvWireError("invalid_audio", "audio must be non-empty even-length PCM16LE up to 640 bytes");
  }
  return JSON.stringify({ type: "input_audio_buffer.append", event_id, audio: encodeDoubaoAvBase64(pcm) });
}

/** Magic/structure boundary check for one complete JPEG: SOI, a marker prefix and trailing EOI, within budget. */
export function isValidDoubaoAvJpeg(jpeg: unknown, maxBytes = DOUBAO_AV_JPEG_BUDGET_BYTES): jpeg is Uint8Array {
  if (!(jpeg instanceof Uint8Array) || jpeg.byteLength < 8 || jpeg.byteLength > maxBytes) return false;
  return jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg[2] === 0xff && jpeg[jpeg.byteLength - 2] === 0xff && jpeg[jpeg.byteLength - 1] === 0xd9;
}

/**
 * Builds one input_image_buffer.append. Only complete JPEG bytes within the app budget are accepted;
 * the caller supplies the already validated frame id. Throws DoubaoAvWireError on invalid input.
 */
export function doubaoAvImageAppend(jpeg: Uint8Array, frameId: string, eventId: string, maxBytes = DOUBAO_AV_JPEG_BUDGET_BYTES): string {
  const event_id = eventIdOf(eventId);
  const frame_id = frameIdOf(frameId);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 8) throw new DoubaoAvWireError("invalid_options", "invalid image budget");
  if (jpeg instanceof Uint8Array && jpeg.byteLength > maxBytes) throw new DoubaoAvWireError("image_too_large", "JPEG exceeds the image budget");
  if (!isValidDoubaoAvJpeg(jpeg, maxBytes)) throw new DoubaoAvWireError("invalid_image", "image must be a complete JPEG");
  return JSON.stringify({ type: "input_image_buffer.append", event_id, frame_id, image: encodeDoubaoAvBase64(jpeg) });
}

/** User-initiated barge-in only. The documented shape has no event_id/response_id, so none is added. */
export function doubaoAvResponseCancel(): string { return JSON.stringify({ type: "response.cancel" }); }
/** Tell the server audio sending stops/starts. Send mute before stopping; the connector gates packets. */
export function doubaoAvMuteInput(muted: boolean, eventId: string): string {
  return JSON.stringify({ type: muted ? "input_audio_mute.commit" : "input_audio_unmute.commit", event_id: eventIdOf(eventId) });
}
/** Graceful hang-up request; wait for session.closed (or a short grace) before closing the socket. */
export function doubaoAvSessionClose(eventId: string): string { return JSON.stringify({ type: "session.close", event_id: eventIdOf(eventId) }); }

/** One function call requested by the AV model: vendor call_id, function name and raw arguments JSON. */
export interface DoubaoAvToolCall { callId: string; name: string; arguments: string }
/** One result answering a call_id, sent back as conversation.item.create role:"tool". */
export interface DoubaoAvToolResult { callId: string; content: string }

/** FC result frame for the AV protocol: one conversation.item.create carrying role:"tool" items keyed by call_id. */
export function doubaoAvToolResultsFrame(results: readonly DoubaoAvToolResult[], eventId: string): string | null {
  const event_id = eventIdOf(eventId);
  const items: Array<{ call_id: string; role: "tool"; content: Array<{ type: "input_text"; text: string }> }> = [];
  for (const result of (Array.isArray(results) ? results : []).slice(0, DOUBAO_AV_MAX_TOOL_CALLS)) {
    const callId = typeof result?.callId === "string" ? result.callId.trim().slice(0, 128) : "";
    const text = typeof result?.content === "string" ? result.content.replaceAll("\u0000", "").trim().slice(0, DOUBAO_AV_TOOL_RESULT_MAX_CHARS) : "";
    if (!callId || !text) continue;
    items.push({ call_id: callId, role: "tool", content: [{ type: "input_text", text }] });
  }
  if (!items.length) return null;
  return JSON.stringify({ type: "conversation.item.create", event_id, items });
}

/** Normalised, playback-neutral downlink events. ASR/text are captions only and never drive playback. */
export type DoubaoAvEvent =
  | { kind: "ready"; sessionId: string }
  | { kind: "session-updated" }
  | { kind: "closed" }
  | { kind: "response-created" | "response-canceled" | "response-done" | "output-audio-started" | "output-audio-done"; responseId?: string }
  | { kind: "tool-call"; calls: DoubaoAvToolCall[]; responseId?: string }
  | { kind: "audio"; pcm: Uint8Array; responseId?: string }
  | { kind: "transcript-start"; role: "user" | "assistant" }
  | { kind: "transcript"; role: "user" | "assistant"; text: string; final: boolean; responseId?: string }
  | { kind: "error"; message: string; code?: string; phase?: string }
  | { kind: "invalid"; type: string; reason: "missing_session_id" | "invalid_audio_delta" }
  | { kind: "ignored"; type: string };

/** Last-resort redaction for an upstream error message. No headers, keys or raw frames are accepted here. */
export function sanitizeDoubaoAvErrorText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  // Intentionally replace control characters in vendor diagnostics with spaces.
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\b(authorization|proxy-authorization|x-api-key|api[_-]?key|access[_-]?token|token|secret|password|key)\b\s*[:=]\s*[^\s,;]+/gi, "[已隐藏]")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*/gi, "[已隐藏]")
    .replace(/\b(sk-|ak-|key-|token-|secret-)[A-Za-z0-9._-]+/gi, "[已隐藏]")
    .replace(/https?:\/\/[^\s]+/gi, "[已隐藏]")
    .replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, 300) : undefined;
}

function optionalToken(value: unknown, maxLength: number): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value).slice(0, maxLength);
  if (typeof value === "string" && value.length > 0 && value.length <= maxLength && ID_PATTERN.test(value)) return value;
  return undefined;
}
function responseIdOf(event: Record<string, unknown>): string | undefined {
  // Optional correlation only; never used as a state key or required for playback.
  const direct = optionalToken(event.response_id, 128);
  if (direct) return direct;
  const nested = isRecord(event.response) ? event.response : undefined;
  return nested ? optionalToken(nested.id, 128) : undefined;
}
function captionText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  // Intentionally replace control characters in upstream error codes with spaces.
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ");
  return Array.from(cleaned).slice(0, MAX_CAPTION_CHARS).join("");
}

/**
 * Reads one downlink text frame into a whitelisted event. Returns null for non-JSON, non-object or
 * untyped input. Unknown TYPED events become ignored telemetry. Missing session id on session.created
 * and malformed TTS audio deltas become invalid so the connector can fail closed.
 *
 * TTS delta naming is a known evidence gap: AV docs only say Base64; the published duplex demo reads
 * `event.audio || event.delta`. Both are accepted here as non-empty canonical Base64 PCM, nothing else.
 */
export function readDoubaoAvEvent(raw: unknown): DoubaoAvEvent | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  let value: unknown;
  try { value = JSON.parse(raw) as unknown; } catch { return null; }
  if (!isRecord(value) || typeof value.type !== "string" || value.type.length === 0) return null;
  const type = value.type;
  const known = /^[A-Za-z0-9_.:-]{1,128}$/.test(type);
  const responseId = responseIdOf(value);
  const responseBase = responseId ? { responseId } : {};
  switch (type) {
    case "session.created": {
      // The published SeedRealtime wire puts session at the top level ({type, session:{id}}); older direct
      // captures/tests wrap it once more under event.session. Accept both documented shapes, but never an id
      // floating at the top level without a session object.
      const envelope = isRecord(value.event) ? value.event : undefined;
      const session = isRecord(value.session) ? value.session : envelope && isRecord(envelope.session) ? envelope.session : undefined;
      const id = session && typeof session.id === "string" ? session.id.trim() : "";
      if (!id || id.length > 256) return { kind: "invalid", type, reason: "missing_session_id" };
      return { kind: "ready", sessionId: id };
    }
    case "session.updated": return { kind: "session-updated" };
    case "session.closed": return { kind: "closed" };
    case "response.created": return { kind: "response-created", ...responseBase };
    case "response.canceled": return { kind: "response-canceled", ...responseBase };
    case "response.done": return { kind: "response-done", ...responseBase };
    case "response.output_audio.started": return { kind: "output-audio-started", ...responseBase };
    case "response.output_audio.done": return { kind: "output-audio-done", ...responseBase };
    case "response.output_audio.delta": {
      const pcm = decodeDoubaoAvBase64(value.delta ?? value.audio);
      if (!pcm || pcm.byteLength % 2 !== 0) return { kind: "invalid", type, reason: "invalid_audio_delta" };
      return { kind: "audio", pcm, ...responseBase };
    }
    case "conversation.item.input_audio_transcription.started": return { kind: "transcript-start", role: "user" };
    case "conversation.item.input_audio_transcription.delta": {
      const text = captionText(value.delta ?? value.text);
      return text === undefined ? { kind: "ignored", type } : { kind: "transcript", role: "user", text, final: false };
    }
    case "conversation.item.input_audio_transcription.completed": {
      const text = captionText(value.transcript ?? value.text);
      return text === undefined ? { kind: "ignored", type } : { kind: "transcript", role: "user", text, final: true };
    }
    case "response.function_call_arguments.done": {
      const rawItems: unknown[] = Array.isArray(value.items) ? value.items : isRecord(value.item) ? [value.item] : (value.call_id !== undefined || value.name !== undefined) ? [value] : [];
      const calls: DoubaoAvToolCall[] = [];
      const seen = new Set<string>();
      for (const rawItem of rawItems) {
        if (calls.length >= DOUBAO_AV_MAX_TOOL_CALLS) break;
        if (!isRecord(rawItem)) continue;
        const idValue = rawItem.call_id ?? rawItem.callId;
        const callId = typeof idValue === "string" ? idValue.trim() : typeof idValue === "number" && Number.isFinite(idValue) ? String(idValue) : "";
        const name = typeof rawItem.name === "string" ? rawItem.name.trim() : "";
        if (!callId || !name || seen.has(callId)) continue;
        const args = typeof rawItem.arguments === "string" ? rawItem.arguments : "";
        if (args.length > DOUBAO_AV_TOOL_ARGUMENTS_MAX_CHARS) continue;
        seen.add(callId);
        calls.push({ callId: callId.slice(0, 128), name: name.slice(0, 128), arguments: args.replaceAll("\u0000", "") });
      }
      return calls.length ? { kind: "tool-call", calls, ...responseBase } : { kind: "ignored", type };
    }
    case "response.function_call_arguments.delta":
    case "response.function_call_arguments.created":
      return { kind: "ignored", type };
    case "response.output_text.delta": {
      const text = captionText(value.delta ?? value.text);
      return text === undefined ? { kind: "ignored", type } : { kind: "transcript", role: "assistant", text, final: false, ...responseBase };
    }
    case "response.output_text.done": {
      const text = captionText(value.text ?? value.delta);
      return text === undefined ? { kind: "ignored", type } : { kind: "transcript", role: "assistant", text, final: true, ...responseBase };
    }
    case "error": {
      const nested = isRecord(value.error) ? value.error : undefined;
      const message = sanitizeDoubaoAvErrorText(nested?.message ?? (typeof value.error === "string" ? value.error : undefined) ?? value.message)
        ?? "豆包 Realtime AV 返回了错误。";
      const code = optionalToken(nested?.code ?? value.code, 64);
      const phase = optionalToken(nested?.phase ?? value.phase, 64);
      return { kind: "error", message, ...(code ? { code } : {}), ...(phase ? { phase } : {}) };
    }
    default: return { kind: "ignored", type: known ? type : "unknown" };
  }
}
