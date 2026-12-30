// 豆包 Seeduplex 全双工实时语音 (model 1.2.6.1): wire shapes in one place.
//
// Sources: https://www.volcengine.com/docs/6561/2549732 (official event reference),
// https://docs.volcengine.com/docs/doubao-voice/access-must-read and ByteDance's official
// Python/Go/web duplex demos. Nothing in this file has been exercised against the live
// service from this checkout; see docs/adr/0007-seeduplex-native-live.md for the evidence
// and the one documented conflict (`rate` vs the web demo's `sample_rate`).
//
// This is NOT OpenAI Realtime (`session.update`, binary append, `response.audio.delta`),
// NOT the legacy /api/v3/realtime/dialogue binary frame protocol, and NOT MOSS.
import { randomUUID } from "node:crypto";
import { domesticLiveProvider } from "../../shared/live-providers.ts";

const seeduplex = domesticLiveProvider("volcengine")!;
export const SEEDUPLEX_ENDPOINT = seeduplex.endpoint;
export const SEEDUPLEX_MODEL = seeduplex.model;
/** Uplink microphone format: mono PCM16 little-endian at 16 kHz (20 ms = 640 bytes). */
export const SEEDUPLEX_INPUT_RATE = 16_000;
/** Downlink reply format: mono PCM16 little-endian at 24 kHz, base64 inside JSON text events. */
export const SEEDUPLEX_OUTPUT_RATE = 24_000;
export const SEEDUPLEX_DEFAULT_VOICE = seeduplex.voices[0]!.id;
/** How long the app waits for the server's final session.closed acknowledgement. */
export const SEEDUPLEX_CLOSE_ACK_MS = 3_000;
/** Longest instructions text put in session.create. Official limit is the model's 64K-token window shared with SP/history/FC
 * results; 16,000 characters keeps the fixed rules, the persona style and the background notes whole. */
export const SEEDUPLEX_INSTRUCTIONS_MAX = 16_000;
/** Longest persona style (role prompt) the instruction builder keeps. */
export const SEEDUPLEX_STYLE_MAX_CHARS = 8_000;
/** Initial history: at most 20 complete turns, sent as 40 items, always paired user/assistant and never timestamped. */
export const SEEDUPLEX_MAX_HISTORY_TURNS = 20;
export const SEEDUPLEX_MAX_HISTORY_ITEMS = SEEDUPLEX_MAX_HISTORY_TURNS * 2;
/** Bounds for a tool-call event read from the vendor. */
export const SEEDUPLEX_MAX_TOOL_CALLS = 16;
export const SEEDUPLEX_TOOL_ARGUMENTS_MAX_CHARS = 32_000;
/** Longest tool result text sent back in one role:"tool" item. */
export const SEEDUPLEX_TOOL_RESULT_MAX_CHARS = 8_000;

export function isSeeduplexVoice(voice: unknown): voice is string {
  return typeof voice === "string" && seeduplex.voices.some((option) => option.id === voice);
}

/** Never forward a MOSS UUID, the relay model id, or another vendor's voice to Seeduplex. */
export function seeduplexVoice(voice: string | undefined): string {
  const asked = (voice ?? "").trim();
  return isSeeduplexVoice(asked) ? asked : SEEDUPLEX_DEFAULT_VOICE;
}

const newEventId = (): string => `evt_${randomUUID()}`;
const cleanText = (value: string | undefined, max: number): string => (value ?? "").replaceAll("\u0000", "").trim().slice(0, max);

/** Keeps only well-formed function tool definitions (type "function", a plain name, an object schema) and drops
 * everything else, so nothing but server-built tool schemas can ride into session.create. Returns undefined when empty. */
function cleanTools(tools: readonly unknown[] | undefined): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  const out: Array<Record<string, unknown>> = [];
  for (const tool of tools.slice(0, 32)) {
    if (!isRecord(tool) || tool.type !== "function" || typeof tool.name !== "string" || !/^[\w.-]{1,80}$/.test(tool.name)) continue;
    if (typeof tool.description !== "string" || !isRecord(tool.parameters)) continue;
    try {
      const copy = JSON.parse(JSON.stringify(tool)) as unknown;
      if (isRecord(copy) && isRecord(copy.parameters)) out.push(copy);
    } catch { /* not serializable: drop */ }
  }
  return out.length ? out : undefined;
}

/** session.create: the first event after the socket opens. Minimal documented schema only.
 * `model` is the wire model the vendor expects; native calls omit it and get the published 1.2.6.1. A gateway
 * relay passes the `wire_model` its catalogue declared for the chosen model instead.
 * `tools` (standard JSON Schema function definitions) is present only when the server enabled the action bridge;
 * with it absent the frame carries no tools key at all. */
export function seeduplexSessionCreate(input: { instructions?: string; voice?: string; model?: string; tools?: readonly unknown[] } = {}, eventId: string = newEventId()): Record<string, unknown> {
  const instructions = cleanText(input.instructions, SEEDUPLEX_INSTRUCTIONS_MAX);
  const tools = cleanTools(input.tools);
  return {
    type: "session.create",
    event_id: eventId,
    session: {
      model: cleanText(input.model, 120) || SEEDUPLEX_MODEL,
      ...(instructions ? { instructions } : {}),
      ...(tools ? { tools } : {}),
      audio: {
        input: { format: { type: "pcm", rate: SEEDUPLEX_INPUT_RATE } },
        output: {
          format: { type: "pcm_s16le", rate: SEEDUPLEX_OUTPUT_RATE },
          voice: seeduplexVoice(input.voice),
          speed: 0,
          loudness: 0,
        },
      },
    },
  };
}

/** One pair of history items in the wire shape Seeduplex accepts for initial context. */
export interface SeeduplexHistoryItem {
  type: "message";
  role: "user" | "assistant";
  content: Array<{ type: "input_text"; text: string }>;
}

/** The longest one history item's text may be. The assembler clips each message to 1,500 characters; this is a second bound. */
export const SEEDUPLEX_HISTORY_ITEM_CHARS = 1_500;

/**
 * Initial history: one conversation.item.create event carrying complete user/assistant pairs (an even number of items,
 * at most 20 turns / 40 items, newest kept), sent after session.created and before the greeting. No timestamps are
 * attached (the protocol allows either all or none). `messages` is expected oldest-first as produced by
 * assembleCallContext; only a leading run of user,assistant pairs is used, anything unpaired is dropped rather than
 * sent as a malformed history. Returns null when no complete pair remains.
 *
 * Open protocol point (must be confirmed against the official demo / a real sandbox before shipping): each content
 * block is sent as { type: "input_text", text } for both roles. The public docs only say "content: array"; if the
 * vendor requires another block type for assistant history, only this function changes.
 */
export function seeduplexHistoryFrame(messages: readonly { role: string; text: string }[], eventId: string = newEventId()): string | null {
  const pairs: Array<[string, string]> = [];
  for (let index = 0; index + 1 < messages.length; index += 2) {
    const first = messages[index]!;
    const second = messages[index + 1]!;
    if (first.role !== "user" || second.role !== "assistant") break;
    const user = cleanText(first.text, SEEDUPLEX_HISTORY_ITEM_CHARS);
    const assistant = cleanText(second.text, SEEDUPLEX_HISTORY_ITEM_CHARS);
    if (!user || !assistant) break;
    pairs.push([user, assistant]);
  }
  const kept = pairs.slice(-SEEDUPLEX_MAX_HISTORY_TURNS);
  if (!kept.length) return null;
  const items: SeeduplexHistoryItem[] = [];
  for (const [user, assistant] of kept) {
    items.push({ type: "message", role: "user", content: [{ type: "input_text", text: user }] });
    items.push({ type: "message", role: "assistant", content: [{ type: "input_text", text: assistant }] });
  }
  return JSON.stringify({ type: "conversation.item.create", event_id: eventId, items });
}

/** One tool result to report to Seeduplex: the vendor call_id it answers and the text (usually a JSON string). */
export interface SeeduplexToolResult { callId: string; content: string }

/**
 * Tool results for one response.function_call_arguments.done, sent as ONE conversation.item.create event whose items each
 * carry the vendor call_id, role "tool" and content [{ type: "input_text", text }]. Parallel calls are aggregated by
 * the caller into one frame. Results with an empty call_id or text are dropped; text is bounded. Returns null when
 * nothing remains.
 *
 * Open protocol point: the public docs describe the result as a content array on the role:"tool" item and also mention
 * an "output" field in one place. This build sends content only; if a real session rejects it, only this function changes.
 */
export function seeduplexToolResultsFrame(results: readonly SeeduplexToolResult[], eventId: string = newEventId()): string | null {
  const items: Array<{ call_id: string; role: "tool"; content: Array<{ type: "input_text"; text: string }> }> = [];
  for (const result of results.slice(0, SEEDUPLEX_MAX_TOOL_CALLS)) {
    const callId = cleanText(result.callId, 128);
    const text = cleanText(result.content, SEEDUPLEX_TOOL_RESULT_MAX_CHARS);
    if (!callId || !text) continue;
    items.push({ call_id: callId, role: "tool", content: [{ type: "input_text", text }] });
  }
  if (!items.length) return null;
  return JSON.stringify({ type: "conversation.item.create", event_id: eventId, items });
}

/** Microphone PCM in: a JSON text frame carrying base64 audio, never a binary WebSocket frame. */
export function seeduplexAudioAppend(pcm: Buffer): string | null {
  if (pcm.length === 0) return null;
  return JSON.stringify({ type: "input_audio_buffer.append", audio: pcm.toString("base64") });
}

/** Greeting: one committed utterance; each greeting gets its own speech_id and event_id. */
export function seeduplexGreetingCommit(text: string, eventId: string = newEventId(), speechId: string = randomUUID()): string | null {
  const greeting = cleanText(text, 2_000);
  if (!greeting) return null;
  return JSON.stringify({ type: "speech_text_buffer.commit", event_id: eventId, speech_id: speechId, text: greeting });
}

/** Stop the reply in flight. The caller only sends this on a live, ready session. */
export function seeduplexCancel(eventId: string = newEventId()): string {
  return JSON.stringify({ type: "response.cancel", event_id: eventId });
}

/** Microphone paused: the person stopped sending audio, so tell the server instead of letting it wait. */
export function seeduplexMuteFrame(muted: boolean, eventId: string = newEventId()): string {
  return JSON.stringify({ type: muted ? "input_audio_mute.commit" : "input_audio_unmute.commit", event_id: eventId });
}

/** Graceful hang-up: ask to close, wait for session.closed, then close the socket. */
export function seeduplexSessionClose(eventId: string = newEventId()): string {
  return JSON.stringify({ type: "session.close", event_id: eventId });
}

/** One function call the model asked for: its vendor call_id (must be echoed on the tool result), function name and raw arguments JSON. */
export interface SeeduplexToolCall {
  callId: string;
  name: string;
  /** The raw arguments string the model produced; may be empty or invalid JSON (the bridge refuses it with a result). */
  arguments: string;
}

export type SeeduplexEvent =
  | { kind: "ready"; session: string }
  | { kind: "tool-call"; calls: SeeduplexToolCall[]; responseId?: string }
  | { kind: "audio"; pcm: Buffer; responseId?: string }
  | { kind: "transcript"; role: "user" | "assistant"; text: string; final: boolean; responseId?: string }
  | { kind: "transcript-start"; role: "user" | "assistant" }
  | { kind: "response-start"; responseId?: string }
  | { kind: "interrupted" }
  | { kind: "closed" }
  | { kind: "error"; message: string; code?: string; phase?: string }
  | { kind: "ignored"; type: string };

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const stringField = (source: Record<string, unknown>, ...names: string[]): string | undefined => {
  for (const name of names) if (typeof source[name] === "string" && source[name].trim()) return source[name].trim();
  return undefined;
};
const idField = (source: Record<string, unknown>, ...names: string[]): string | undefined => {
  for (const name of names) {
    const value = source[name];
    if (typeof value === "string" && value) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
};
/** Replace each C0/DEL code point with a space before the caller collapses whitespace. */
const spaceControlCharacters = (value: string): string => Array.from(value, (character) => {
  const code = character.codePointAt(0)!;
  return code <= 0x1f || code === 0x7f ? " " : character;
}).join("");

/** Strict base64 → mono PCM16LE bytes; null for empty, malformed or odd-length payloads. Never logs the payload. */
export function decodeSeeduplexAudio(delta: unknown): Buffer | null {
  if (typeof delta !== "string") return null;
  const text = delta.trim();
  if (!text || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  let pcm: Buffer;
  try { pcm = Buffer.from(text, "base64"); } catch { return null; }
  // Reject non-canonical encodings Buffer tolerates (for example non-zero trailing bits).
  if (pcm.length === 0 || pcm.length % 2 !== 0 || pcm.toString("base64") !== text) return null;
  return pcm;
}

/** A safe, bounded error line from an error event; never echoes unknown payload fields. */
export function seeduplexError(event: Record<string, unknown>): { message: string; code?: string; phase?: string } {
  const nested = isRecord(event.error) ? event.error : undefined;
  const message = (typeof event.error === "string" ? event.error.trim() : "")
    || (nested ? stringField(nested, "message") ?? "" : "")
    || stringField(event, "message")
    || "豆包 Seeduplex 结束了会话。";
  const code = (nested ? idField(nested, "code") : undefined) ?? idField(event, "code");
  const phase = (nested ? stringField(nested, "phase", "type") : undefined) ?? stringField(event, "phase");
  return {
    message: spaceControlCharacters(message).replace(/\s+/g, " ").trim().slice(0, 400) || "豆包 Seeduplex 结束了会话。",
    ...(code ? { code: code.slice(0, 64) } : {}),
    ...(phase ? { phase: phase.slice(0, 64) } : {}),
  };
}

/** Reads one downlink TEXT event. Binary frames are not Seeduplex control events and must not reach here. */
export function readSeeduplexEvent(raw: unknown): SeeduplexEvent | null {
  if (typeof raw !== "string") return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!isRecord(parsed)) return null;
  const type = typeof parsed.type === "string" ? parsed.type : "";
  if (!type) return null;
  const responseId = idField(parsed, "response_id");
  switch (type) {
    case "session.created": {
      const session = isRecord(parsed.session) ? parsed.session : {};
      return { kind: "ready", session: idField(session, "id") ?? idField(parsed, "id") ?? "" };
    }
    case "response.output_audio.delta": {
      const pcm = decodeSeeduplexAudio(parsed.delta);
      return pcm ? { kind: "audio", pcm, ...(responseId ? { responseId } : {}) } : { kind: "ignored", type };
    }
    case "conversation.item.input_audio_transcription.started":
      return { kind: "transcript-start", role: "user" };
    case "conversation.item.input_audio_transcription.delta": {
      const delta = typeof parsed.delta === "string" ? parsed.delta : "";
      return delta ? { kind: "transcript", role: "user", text: delta, final: false } : { kind: "ignored", type };
    }
    case "conversation.item.input_audio_transcription.completed": {
      const transcript = stringField(parsed, "transcript", "text") ?? "";
      return transcript ? { kind: "transcript", role: "user", text: transcript, final: true } : { kind: "ignored", type };
    }
    case "response.output_text.delta": {
      const delta = typeof parsed.delta === "string" ? parsed.delta : "";
      return delta ? { kind: "transcript", role: "assistant", text: delta, final: false, ...(responseId ? { responseId } : {}) } : { kind: "ignored", type };
    }
    case "response.output_text.done": {
      const text = stringField(parsed, "text") ?? "";
      return text ? { kind: "transcript", role: "assistant", text, final: true, ...(responseId ? { responseId } : {}) } : { kind: "ignored", type };
    }
    case "response.output_audio.started":
      return { kind: "response-start", ...(responseId ? { responseId } : {}) };
    case "response.function_call_arguments.done": {
      // Items may hold one or several parallel calls (official example: get_weather + get_stock). Each valid item has a
      // unique call_id, a function name and the generated arguments string; malformed items are dropped, never trusted.
      const rawItems: unknown[] = Array.isArray(parsed.items) ? parsed.items : isRecord(parsed.item) ? [parsed.item] : (parsed.call_id !== undefined || parsed.name !== undefined) ? [parsed] : [];
      const calls: SeeduplexToolCall[] = [];
      const seen = new Set<string>();
      for (const rawItem of rawItems) {
        if (calls.length >= SEEDUPLEX_MAX_TOOL_CALLS) break;
        if (!isRecord(rawItem)) continue;
        const callId = idField(rawItem, "call_id", "callId");
        const name = typeof rawItem.name === "string" ? rawItem.name.trim() : "";
        if (!callId || !name || seen.has(callId)) continue;
        const args = typeof rawItem.arguments === "string" ? rawItem.arguments : "";
        if (args.length > SEEDUPLEX_TOOL_ARGUMENTS_MAX_CHARS) continue;
        seen.add(callId);
        calls.push({ callId: callId.slice(0, 128), name: name.slice(0, 128), arguments: args.replaceAll("\u0000", "") });
      }
      return calls.length ? { kind: "tool-call", calls, ...(responseId ? { responseId } : {}) } : { kind: "ignored", type };
    }
    // Argument deltas stream before the done event; the completed items above are what the bridge acts on.
    case "response.function_call_arguments.delta":
    case "response.function_call_arguments.created":
      return { kind: "ignored", type };
    case "response.canceled":
      return { kind: "interrupted" };
    case "session.closed":
      return { kind: "closed" };
    case "error":
      return { kind: "error", ...seeduplexError(parsed) };
    // Known bookkeeping / completion events that carry no action for this app.
    // session.updated carries the session id but is NOT the readiness ack; only session.created flips ready.
    case "session.updated":
    case "input_audio_buffer.committed":
    case "input_audio_buffer.muted":
    case "input_audio_buffer.unmuted":
    case "conversation.item.input_audio_transcription.failed":
    case "response.output_audio.done":
    case "response.done":
    case "speech_text_buffer.appended":
    case "speech_text_buffer.committed":
      return { kind: "ignored", type };
    default:
      // Forward-compatible: unknown events are ignored, never interpreted as OpenAI events.
      return { kind: "ignored", type };
  }
}
