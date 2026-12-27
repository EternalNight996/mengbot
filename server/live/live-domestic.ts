// A Live call on a China-hosted realtime model: its own WebSocket protocol, opened from this
// machine straight to the vendor. The key never goes to a page or a third party.
//
// Two protocols are spoken here, and both are event streams of JSON plus raw PCM frames:
//   "moss"      MOSS-Live: every frame and event is {action, …} with the payload under "data":
//               attach_session -> session_attached, session.update -> session.updated, mic_state,
//               binary audio in (16 kHz mono PCM S16LE) and out (48 kHz mono PCM S16LE), a
//               response.audio.context before each audio chunk, and playback receipts so an
//               interruption stops exactly what was heard.
//   "openai-ws" the OpenAI Realtime event names over a WebSocket (session.update,
//               input_audio_buffer.append, response.audio.delta ...), which several Chinese
//               vendors publish as their realtime interface.
//   "seeduplex" 豆包 Seeduplex (火山引擎): X-Api-Key auth, session.create → session.created,
//               JSON text audio frames (base64 PCM16), response.output_audio.delta replies.
//               Its wire shapes live in ./live-seeduplex.ts; do not treat it as openai-ws.
import { WebSocket } from "ws";
import { DOMESTIC_LIVE_PROVIDERS, domesticLiveProvider, type DomesticLiveProvider, type DomesticLiveProviderId } from "../../shared/live-providers.ts";
import { liveRefusalText, parseRetryAfter, sanitizeUpstreamDetail } from "./live-contract.ts";
import { bridgeToolResultContent } from "./live-bridge-tool.ts";
import {
  DOMESTIC_HISTORY_MESSAGE_CHARS, type DomesticHistoryMessage,
} from "./domestic-history.ts";
import {
  SEEDUPLEX_CLOSE_ACK_MS, readSeeduplexEvent, seeduplexAudioAppend, seeduplexCancel,
  seeduplexGreetingCommit, seeduplexHistoryFrame, seeduplexMuteFrame, seeduplexSessionClose, seeduplexSessionCreate,
  seeduplexToolResultsFrame, seeduplexVoice, type SeeduplexEvent, type SeeduplexToolCall,
} from "./live-seeduplex.ts";
import { DoubaoAvSession, defaultDoubaoAvConnect, type DoubaoAvSessionEvent, type DoubaoAvSocket } from "./doubao-realtime.ts";
import { DOUBAO_AV_INPUT_RATE, DOUBAO_AV_OUTPUT_RATE, doubaoAvSessionCreate } from "../../shared/doubao-realtime-wire.ts";
import { QWEN_LIVE_CLOSE_ACK_MS, QWEN_LIVE_INPUT_RATE, QWEN_LIVE_OUTPUT_RATE, qwenLiveAudioAppend, qwenLiveMuteFrame, qwenLiveSessionClose, qwenLiveSessionUpdate, readQwenLiveEvent } from "../../shared/qwen-live-wire.ts";

/** The slice of a WebSocket this module needs; a test passes a fake one. */
export interface DomesticSocket {
  readyState: number;
  send(data: string | Buffer, callback?: (error?: Error) => void): void;
  close(code?: number, reason?: string): void;
  on(event: "open", listener: () => void): void;
  on(event: "message", listener: (data: unknown, isBinary: boolean) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  on(event: "close", listener: (code: number, reason: Buffer) => void): void;
}

export interface DomesticSessionConfig {
  provider: DomesticLiveProviderId;
  /** The address as saved, or the vendor's published default when it is empty. */
  endpoint?: string;
  /** The model as saved, or the vendor's published default when it is empty. */
  model?: string;
  key: string;
  voice?: string;
  /** What the voice model is told about the bot; empty leaves the vendor's own default. */
  instructions?: string;
  /** Hand the work to the app's own bot (MOSS's client delegation) instead of letting the voice model answer alone. */
  delegation?: boolean;
  /** Said by the voice first, as soon as the session is attached: the opening greeting of the call. */
  greeting?: string;
  /** A frozen snapshot of the chat before the call, built once by the caller through the unified assembler
   * (`assembleCallContext`, server/live/call-context.ts): paired user/assistant exchanges, oldest first. MOSS replays each
   * as a plain message item; Seeduplex sends them as one conversation.item.create (pairs, <= 20 turns / 40 items) after
   * session.created and before the greeting. Never re-read or extended during the call. */
  history?: readonly DomesticHistoryMessage[];
  /** Seeduplex only, server-built: the function tools to declare in session.create. Absent/empty = no tools key at all. */
  tools?: readonly unknown[];
  /** Seeduplex only, server-enforced: true only when this bot's "allow call actions" switch is on. When absent/false the
   * bridge refuses every tool call without running anything, even if one arrives. */
  allowCallActions?: boolean;
  /** Per-bot call memory switch (resolved from live.roles[botId].memory.rememberCall): whether the finished call's
   * transcript is written back into the conversation. Read by the server's hang-up handler. */
  rememberCall?: boolean;
  /** SeedRealtime only, server-built: declare camera frames in session.create. True only when the person explicitly
   * turned on camera mode for this call; omitted/false keeps the AV session audio-only (no video block). */
  video?: boolean;
  /** Internal: set only when the resolved call model is served by a MengBot gateway relay with its own wire
   * protocol. Built by the server from the model catalogue; never read from the saved config or a request. */
  gateway?: DomesticGatewayTransport;
}

/**
 * A MengBot gateway relay for a resolved realtime model. The gateway authenticates the app with the existing
 * gateway token (`Authorization: Bearer …`) and forwards the vendor's frames transparently; the client still
 * speaks the vendor protocol itself (Seeduplex JSON events), naming the vendor's wire model in its first frame.
 */
export interface DomesticGatewayTransport {
  /** Vendor wire protocol the relay forwards: "moss" (the existing aggregate relay), "seeduplex" or "seed-realtime". */
  protocol: "moss" | "seeduplex" | "seed-realtime";
  /** The gateway relay URL built from the catalogue's declared route path. The only address a gateway Seeduplex
   * session may dial; a saved or caller-supplied endpoint can never replace it. */
  endpoint?: string;
  /** Model id the vendor protocol carries in its own first frame (Seeduplex `session.create.session.model`). */
  wireModel?: string;
  /** Display name for logs and error lines. */
  name?: string;
}

/** What the rest of the app hears from a vendor session. */
export interface DomesticDelegation {
  /** The id to answer, cancel or attach progress to. */
  id: string;
  objective: string;
  purpose?: string;
  timeoutMs?: number;
  context: Array<{ role: string; content: string }>;
}

export type DomesticEvent =
  | { kind: "ready"; session: string; /** SeedRealtime only: this session declared camera frames (video block in session.create). */ video?: boolean }
  | { kind: "delegation"; delegation: DomesticDelegation }
  /** Seeduplex: the model asked for one or more function calls (response.function_call_arguments.done). Never emitted by MOSS. */
  | { kind: "tool-call"; calls: SeeduplexToolCall[]; responseId?: string }
  | { kind: "audio"; pcm: Buffer; context?: { runId?: string; turnId?: string; chunkId?: string } }
  | {
    kind: "transcript"; role: "user" | "assistant"; text: string;
    /** True for a completed user utterance (MOSS done / Seeduplex final). Never trusted for assistant output; see transcriptKind. */
    final?: boolean;
    /** MOSS event that produced this caption; Seeduplex final assistant text is marked output.done; absent otherwise. */
    transcriptKind?: "updated" | "done" | "revised" | "output.updated" | "output.done";
    /** True when `text` is only the newest fragment to append (openai-ws assistant transcript deltas); absent = full running text. */
    delta?: boolean;
  }
  | { kind: "interrupted"; context?: { runId?: string; turnId?: string; chunkId?: string }; reason?: string }
  /** Non-terminal: the provider reported a problem but the session stays up. */
  | { kind: "warning"; code: string; reason: string; providerCode?: string }
  /** MOSS socket dropped after the session was configured: the bridge may open a fresh vendor session. */
  | { kind: "disconnected"; reason: string }
  /** MOSS handshake receipts, consumed by the session and not forwarded to the page. */
  | { kind: "voice_changed" }
  | { kind: "configured" }
  | { kind: "ended"; reason: string };

/** One function call's outcome, reported back to Seeduplex as a role:"tool" item carrying the same call_id. */
export interface DomesticToolResult {
  callId: string;
  ok: boolean;
  /** Result text when ok, error text otherwise. The driver serializes it as JSON {ok:true,result} / {ok:false,error}. */
  text: string;
}

export interface DomesticSession {
  readonly provider: DomesticLiveProvider;
  readonly endpoint: string;
  readonly model: string;
  /** Microphone audio to send: mono PCM S16LE at `provider.inputRate`. */
  sendPcm(pcm: Buffer): void;
  /** The reply audio that just finished playing, so the vendor can free it. */
  acknowledgePlayed(context: DomesticAudioContext): void;
  /** The whole reply finished playing: the receipt that ends it. */
  completeReply(context: DomesticAudioContext): void;
  /** The person interrupted: stop the reply in flight, saying how much of the current chunk was heard. */
  interrupt(playedMs?: number, context?: DomesticAudioContext): void;
  /** The player had already stopped (after a vendor stop/interrupt) and reports what it actually played. */
  reportStopped?(context: DomesticAudioContext, playedMs?: number): void;
  /** A progress line for the bot's work, said by the voice while it waits. */
  commentary(text: string, delegationId?: string, status?: "completed" | "in_progress" | "failed"): void;
  /** What the bot appended before it answered; the voice does not read it. */
  thinking(text: string, delegationId?: string): void;
  /** The bot's answer is not coming: let the voice continue without it. */
  cancelDelegation(delegationId: string, reason?: string): void;
  /** Microphone paused/resumed. Other protocols only see missing/returning frames; Seeduplex also needs its mute/unmute commits. */
  setMuted?(muted: boolean): void;
  /** Seeduplex only: report the aggregated results of one response's tool calls as a single conversation.item.create with
   * role:"tool" items. A no-op when the session is not live. MOSS and openai-ws sessions do not implement it. */
  submitToolResults?(results: readonly DomesticToolResult[]): void;
  /** SeedRealtime only: true when camera frames were declared in session.create. */
  readonly video?: boolean;
  /** SeedRealtime only: hand one already-captured, budget-checked JPEG to the AV session (never queued or retried). */
  sendVideoFrame?(jpeg: Uint8Array): boolean;
  /** SeedRealtime only: open/close the local camera uplink gate without closing the audio session. */
  setVideoGate?(enabled: boolean): boolean;
  close(reason?: string): void;
}

export interface DomesticDeps {
  /** Opens the socket; a test passes a fake one. */
  connect?: (url: string, headers: Record<string, string>) => DomesticSocket;
  log?: (line: string) => void;
  /** How long MOSS may take to confirm voice + configuration after the socket opened. */
  handshakeTimeoutMs?: number;
}

const OPEN = 1;
const DEFAULT_TIMEOUT_MS = 12_000;

/**
 * The provider a session actually speaks to, after applying the internal gateway relay transport. Native providers
 * are returned unchanged. A gateway Seeduplex relay keeps the aggregate provider id (so saved settings and the
 * provider enum do not grow) but speaks the Seeduplex state machine, with that protocol's audio rates and the
 * wire model the catalogue declared for the chosen model.
 */
export function domesticEffectiveProvider(config: DomesticSessionConfig): DomesticLiveProvider | undefined {
  const base = domesticLiveProvider(config.provider);
  if (!base) return undefined;
  const gateway = config.gateway;
  if (!gateway) return base;
  // A gateway relay only exists on the aggregate provider; never borrow it for a vendor-direct session.
  if (base.id !== "mengbot") return undefined;
  if (gateway.protocol === "moss") return base;
  if (gateway.protocol === "qwen-live") {
    return {
      ...base, protocol: "qwen-live", name: gateway.name?.trim() || "MengBot 聚合 · 千问实时语音",
      endpoint: (gateway.endpoint ?? "").trim(), model: (gateway.wireModel ?? "").trim(),
      inputRate: QWEN_LIVE_INPUT_RATE, outputRate: QWEN_LIVE_OUTPUT_RATE, voices: [], unavailable: undefined,
    };
  }
  const seeduplex = domesticLiveProvider("volcengine")!;
  const av = gateway.protocol === "seed-realtime";
  return {
    ...base,
    protocol: av ? "seed-realtime" : "seeduplex",
    name: gateway.name?.trim() || (av ? "MengBot 聚合 · SeedRealtime" : "MengBot 聚合 · Seeduplex"),
    // The gateway relay address is the one liveDomesticSettings built from the catalogue's declared route path;
    // it is never replaced by the aggregate provider's MOSS default, a saved endpoint or a caller-supplied one.
    endpoint: (gateway.endpoint ?? "").trim(),
    model: (gateway.wireModel ?? "").trim(),
    inputRate: av ? DOUBAO_AV_INPUT_RATE : seeduplex.inputRate,
    outputRate: av ? DOUBAO_AV_OUTPUT_RATE : seeduplex.outputRate,
    // SeedRealtime is built on the same official TTS 2.0 voices as Seeduplex; never borrow MOSS UUIDs.
    voices: seeduplex.voices,
    unavailable: undefined,
  };
}

export function domesticEndpoint(config: DomesticSessionConfig, provider = domesticEffectiveProvider(config)): string {
  // A native protocol is pinned to the vendor contract it was written for; gateway relays dial only their declared route.
  if (provider?.protocol === "seeduplex" || provider?.protocol === "seed-realtime" || provider?.protocol === "qwen-live") return provider.endpoint;
  return (config.endpoint?.trim() || provider?.endpoint || "").trim();
}

export function domesticModel(config: DomesticSessionConfig, provider = domesticEffectiveProvider(config)): string {
  if (provider?.protocol === "seeduplex" || provider?.protocol === "seed-realtime" || provider?.protocol === "qwen-live") return provider.model;
  return (config.model?.trim() || provider?.model || "").trim();
}

/** The address the key may be sent to: the saved one, or the vendor's published default. */
export function domesticAddressProblem(config: DomesticSessionConfig): string | null {
  const provider = domesticEffectiveProvider(config);
  if (!provider) {
    if (config.gateway) return "网关实时线路只能通过 MengBot 聚合通话使用。";
    return "That is not one of the China-hosted Live providers.";
  }
  if (provider.unavailable) return provider.unavailable;
  const endpoint = domesticEndpoint(config, provider);
  if (!endpoint) return `Fill in ${provider.name}'s WebSocket address in Settings → API keys → Voice and calls.`;
  let url: URL;
  try { url = new URL(endpoint); } catch { return `${provider.name}'s address is not a URL.`; }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "wss:" && !(url.protocol === "ws:" && loopback)) return `${provider.name}'s address must start with wss://.`;
  if (url.username || url.password) return `${provider.name}'s address must not carry a username or password.`;
  const pinnedWire = provider.protocol === "seeduplex" || provider.protocol === "seed-realtime" || provider.protocol === "qwen-live";
  if (pinnedWire && (url.toString() !== provider.endpoint || url.search || url.hash)) {
    return config.gateway
      ? `${provider.name} 只能使用网关为该模型声明的实时线路地址。`
      : `${provider.name} uses its published realtime address only.`;
  }
  if (!domesticModel(config, provider)) {
    return config.gateway
      ? `${provider.name} 的网关线路缺少模型标识（wire model）。`
      : `Fill in ${provider.name}'s model id in Settings → API keys → Voice and calls.`;
  }
  if (!config.key.trim()) return `Add ${provider.name}'s key in Settings → API keys → Voice and calls.`;
  return null;
}

/** The query string a session is opened with: the model every protocol needs. */
export function domesticUrl(config: DomesticSessionConfig): string {
  const provider = domesticEffectiveProvider(config)!;
  const address = domesticEndpoint(config, provider);
  // Seeduplex/SeedRealtime take the model inside session.create: no ?model= query, no key in the URL.
  if (provider.protocol === "seeduplex" || provider.protocol === "seed-realtime" || provider.protocol === "qwen-live") return address;
  const model = domesticModel(config, provider);
  const url = new URL(address);
  if (model && !url.searchParams.has("model")) url.searchParams.set("model", model);
  return url.toString();
}

export function domesticHeaders(config: DomesticSessionConfig): Record<string, string> {
  const provider = domesticEffectiveProvider(config);
  if (provider?.protocol === "qwen-live") return { authorization: `Bearer ${config.key.trim()}` };
  if (provider?.protocol === "seeduplex" || provider?.protocol === "seed-realtime") {
    // Only a vendor-direct session sends the speech key as X-Api-Key. A gateway relay authenticates
    // the MengBot gateway token exactly as the other gateway relays do, and never forwards it as X-Api-Key.
    return config.gateway ? { authorization: `Bearer ${config.key.trim()}` } : { "X-Api-Key": config.key.trim() };
  }
  return { authorization: `Bearer ${config.key.trim()}` };
}

/** The first frame each protocol sends: MOSS asks to attach a session, OpenAI-compatible vendors take a session.update.
 * MOSS takes the model in the address's query string, so its frame carries only the action. */
export function domesticOpeningFrame(config: DomesticSessionConfig): string {
  const provider = domesticEffectiveProvider(config)!;
  const voice = config.voice?.trim();
  if (provider.protocol === "moss") {
    return JSON.stringify({
      action: "attach_session",
      session_id: null,
      // The bot does the thinking: the voice asks for it, and speaks what comes back.
      ...(config.delegation ? { delegation: { type: "client" } } : {}),
    });
  }
  if (provider.protocol === "seed-realtime") {
    // The AV connector builds its own session.create with a fresh event id; this mirrors the opening frame for callers
    // that inspect it. video is declared only when camera mode was explicitly enabled for the call.
    return doubaoAvSessionCreate({
      model: domesticModel(config, provider), voice: voice ?? "",
      ...(config.instructions?.trim() ? { instructions: config.instructions } : {}),
      video: config.video === true,
    }, "mengbot-opening");
  }
  if (provider.protocol === "seeduplex") {
    return JSON.stringify(seeduplexSessionCreate({
      voice, model: domesticModel(config, provider),
      ...(config.instructions?.trim() ? { instructions: config.instructions } : {}),
      // Only the server-built bridge tool list ever reaches here; absent when "allow call actions" is off.
      ...(Array.isArray(config.tools) && config.tools.length ? { tools: config.tools } : {}),
    }));
  }
  if (provider.protocol === "qwen-live") {
    return qwenLiveSessionUpdate({ model: domesticModel(config, provider), instructions: config.instructions });
  }
  const session: Record<string, unknown> = {
    modalities: ["audio", "text"],
    input_audio_format: "pcm16",
    output_audio_format: "pcm16",
    turn_detection: { type: "server_vad" },
    ...(voice ? { voice } : {}),
    ...(config.instructions?.trim() ? { instructions: config.instructions.trim().slice(0, 8_000) } : {}),
  };
  return JSON.stringify({ type: "session.update", session });
}

/** MOSS: switch the voice of a live session. The next answer (our greeting, or the first reply) uses it. */
export function domesticVoiceFrame(voiceName: string): string {
  return JSON.stringify({ action: "change_voice", voice_name: voiceName.trim() });
}

/** MOSS: the app speaking first. `speech` is read out verbatim; the greeting uses this so the opening words are ours, not the model's. */
export function domesticGreetingFrame(text: string, eventId = "mengbot-greeting"): string {
  return JSON.stringify({ action: "response.create", event_id: eventId, response: { speech: text.trim().slice(0, 2_000), interrupt: false } });
}

/** Frames that carry a reply's audio, and the ones that end a reply, per protocol. */
export function domesticAudioFrame(protocol: DomesticLiveProvider["protocol"], pcm: Buffer): string | Buffer {
  if (protocol === "seeduplex") return seeduplexAudioAppend(pcm) ?? "";
  if (protocol === "qwen-live") return qwenLiveAudioAppend(pcm) ?? "";
  return protocol === "moss" ? pcm : JSON.stringify({ type: "input_audio_buffer.append", audio: pcm.toString("base64") });
}

/** A reply's identifiers, as the vendor hands them out and asks for them back. */
export interface DomesticAudioContext {
  runId?: string;
  turnId?: string;
  chunkId?: string;
}

const contextId = (value: unknown): string => (typeof value === "string" ? value.trim().slice(0, 512) : "");

/** Reads the chunk ids a page echoes back. Missing or blank fields are omitted; nothing is invented. */
export function parseDomesticAudioContext(value: unknown): DomesticAudioContext | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const runId = contextId(record.runId);
  const turnId = contextId(record.turnId);
  const chunkId = contextId(record.chunkId);
  const context: DomesticAudioContext = {
    ...(runId ? { runId } : {}),
    ...(turnId ? { turnId } : {}),
    ...(chunkId ? { chunkId } : {}),
  };
  return Object.keys(context).length ? context : undefined;
}

/** A chunk is seconds, not hours: a client-supplied partial duration above ten minutes is clamped, and
 * negative, fractional-negative, NaN or missing values become 0. */
export const MAX_PLAYED_AUDIO_MS = 600_000;
const playedDuration = (playedMs: number | undefined): number =>
  typeof playedMs === "number" && Number.isFinite(playedMs) ? Math.min(MAX_PLAYED_AUDIO_MS, Math.max(0, Math.round(playedMs))) : 0;

/** MOSS needs telling what was heard: one chunk (run, turn and chunk ids), or the whole reply once its
 * last chunk actually played (run and turn ids). Incomplete ids are never sent. The OpenAI event stream
 * keeps this itself, so it is a no-op there. */
export function domesticAckFrame(protocol: DomesticLiveProvider["protocol"], context: DomesticAudioContext): string | null {
  if (protocol !== "moss") return null;
  const run_id = contextId(context.runId);
  const turn_id = contextId(context.turnId);
  if (!run_id || !turn_id) return null;
  if (context.chunkId !== undefined) {
    const chunk_id = contextId(context.chunkId);
    return chunk_id ? JSON.stringify({ action: "playback.chunk.completed", run_id, turn_id, chunk_id }) : null;
  }
  return JSON.stringify({ action: "playback.completed", run_id, turn_id });
}

/** MOSS stops playback through `playback.stopped` (never an OpenAI-style response.cancel); the other
 * protocols cancel their reply. A stopped report needs the reply's run and turn ids. */
export function domesticInterruptFrame(
  protocol: DomesticLiveProvider["protocol"],
  context: DomesticAudioContext & { playedMs?: number } = {},
): string | null {
  if (protocol !== "moss") return JSON.stringify({ type: "response.cancel" });
  const run_id = contextId(context.runId);
  const turn_id = contextId(context.turnId);
  if (!run_id || !turn_id) return null;
  return JSON.stringify({ action: "playback.stopped", run_id, turn_id, played_audio_ms: playedDuration(context.playedMs) });
}

/** The exact plain-text content a history item carries; also what the count-only diagnostic measures. */
const mossMessageContent = (text: unknown): string =>
  typeof text === "string" ? text.trim().slice(0, DOMESTIC_HISTORY_MESSAGE_CHARS).trimEnd() : "";
/** MOSS: add one plain history message to the session. Plain string content is the published wire
 * shape for item.type="message"; adding it does not trigger a reply. Bounded again here so a caller
 * cannot exceed the per-item limit or inject a tool/call item. */
export function mossConversationItemFrame(message: { role: string; text: string }): string | null {
  const role = message.role === "assistant" ? "assistant" : message.role === "user" ? "user" : null;
  const content = mossMessageContent(message.text);
  if (!role || !content) return null;
  return JSON.stringify({ action: "conversation.item.create", item: { type: "message", role, content } });
}

export function domesticMicFrame(enabled: boolean): string {
  return JSON.stringify({ action: "mic_state", enabled });
}

/** What the voice model is told about the bot: MOSS's session.update, sent once the session is attached. */
export function domesticInstructionsFrame(instructions: string): string {
  return JSON.stringify({ action: "session.update", session: { instructions: instructions.trim().slice(0, 8_000) } });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** MOSS answers in {action, data:{…}}: the action names the event, and the payload lives one level down. */
function mossAction(event: Record<string, unknown>): { action: string; data: Record<string, unknown> } {
  return {
    action: typeof event.action === "string" ? event.action : "",
    data: isRecord(event.data) ? event.data : {},
  };
}

const mossText = (data: Record<string, unknown>): string => (typeof data.text === "string" ? data.text : "");

/** A JSON event from a vendor, read into what the app shows; null for an event it does not use. */
export function readDomesticEvent(protocol: DomesticLiveProvider["protocol"], raw: unknown): DomesticEvent | null {
  if (typeof raw !== "string") return null;
  let event: Record<string, unknown>;
  try { event = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  if (!isRecord(event)) return null;
  const type = typeof event.type === "string" ? event.type : "";
  if (protocol === "moss") {
    const { action, data } = mossAction(event);
    if (action === "session_attached") return { kind: "ready", session: typeof data.session_id === "string" ? data.session_id : "" };
    if (action === "voice_changed") return { kind: "voice_changed" };
    // session.updated carries data.error, empty only when the configuration took. A non-empty value
    // is a recoverable warning for the bridge; the session refuses to enable audio until one succeeds.
    if (action === "session.updated") {
      const error = typeof data.error === "string" ? data.error.trim() : "";
      return error
        ? { kind: "warning", code: "session_update_error", reason: sanitizeUpstreamDetail(error) ?? "The provider rejected the session configuration." }
        : { kind: "configured" };
    }
    // response.audio.stop ends playback of the named reply now; response.interrupted is the final state
    // of a reply that was already speaking. Neither ends the session.
    if (action === "response.audio.stop" || action === "response.interrupted") {
      const context = contextOf(data);
      return {
        kind: "interrupted",
        reason: action === "response.audio.stop" ? "stop" : "interrupted",
        ...(context ? { context } : {}),
      };
    }
    if (action === "session.closing") {
      // Advance notice only: keep listening, the socket closes afterwards and the bridge reconnects.
      const providerCode = typeof data.code === "string" || typeof data.code === "number"
        ? String(data.code).replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 32) || undefined
        : undefined;
      const reason = typeof data.reason === "string" ? data.reason.trim() : "";
      return {
        kind: "warning",
        code: "session_closing",
        reason: sanitizeUpstreamDetail(reason) ?? "The provider announced it will close the connection.",
        ...(providerCode ? { providerCode } : {}),
      };
    }
    if (action === "input.transcript.updated" || action === "input.transcript.done" || action === "input.transcript.revised") {
      const text = mossText(data);
      if (!text) return null;
      const transcriptKind = action === "input.transcript.done" ? "done" as const : action === "input.transcript.revised" ? "revised" as const : "updated" as const;
      return { kind: "transcript", role: "user", text, final: transcriptKind === "done", transcriptKind };
    }
    if (action === "output.transcript.updated" || action === "output.transcript.done") {
      const text = mossText(data);
      if (!text) return null;
      const transcriptKind = action === "output.transcript.done" ? "output.done" as const : "output.updated" as const;
      // Assistant captions are never final: only the person's own final utterance can end the call.
      return { kind: "transcript", role: "assistant", text, final: false, transcriptKind };
    }
    if (action === "session.delegation.created") {
      const delegation = data.delegation as Record<string, unknown> | undefined;
      if (!delegation || delegation.target !== "client" || typeof delegation.id !== "string") return null;
      const context = Array.isArray(data.context)
        ? data.context.filter(isRecord).map((entry) => ({ role: String(entry.role ?? ""), content: String(entry.content ?? "") })).slice(0, 6)
        : [];
      return {
        kind: "delegation",
        delegation: {
          id: delegation.id,
          objective: typeof data.objective === "string" ? data.objective : "",
          ...(typeof data.purpose === "string" ? { purpose: data.purpose } : {}),
          ...(typeof data.timeout_ms === "number" ? { timeoutMs: data.timeout_ms } : {}),
          context,
        },
      };
    }
    if (action === "error") {
      const providerCode = mossErrorCode(data);
      return {
        kind: "warning",
        code: "provider_error",
        reason: sanitizeUpstreamDetail(mossErrorText(data)) ?? "The provider reported an error.",
        ...(providerCode ? { providerCode } : {}),
      };
    }
    // response.audio.context belongs to the next binary frame, response.audio.done/response.created/
    // response.ended and conversation.item.created are handled by the MOSS session itself.
    return null;
  }
  if (type === "session.updated" || type === "session.created") {
    const session = event.session as { id?: unknown } | undefined;
    return { kind: "ready", session: typeof session?.id === "string" ? session.id : "" };
  }
  if (type === "response.audio.delta" && typeof event.delta === "string") {
    return { kind: "audio", pcm: Buffer.from(event.delta, "base64"), context: readContext(event) };
  }
  if (type === "response.audio_transcript.delta" && typeof event.delta === "string") return { kind: "transcript", role: "assistant", text: event.delta, delta: true };
  if (type === "conversation.item.input_audio_transcription.completed" && typeof event.transcript === "string") return { kind: "transcript", role: "user", text: event.transcript };
  if (type === "input_audio_buffer.speech_started") return { kind: "interrupted" };
  if (type === "error") return { kind: "ended", reason: domesticErrorText(event) };
  return null;
}

function contextOf(source: unknown): DomesticAudioContext | undefined {
  if (!isRecord(source)) return undefined;
  const runId = contextId(source.run_id);
  const turnId = contextId(source.turn_id);
  const chunkId = contextId(source.chunk_id);
  const context: DomesticAudioContext = {
    ...(runId ? { runId } : {}),
    ...(turnId ? { turnId } : {}),
    ...(chunkId ? { chunkId } : {}),
  };
  return Object.keys(context).length ? context : undefined;
}

function readContext(event: Record<string, unknown>): DomesticAudioContext | undefined {
  return contextOf(event.context);
}

/** MOSS names the context of the binary frame that follows it: response.audio.context → data.{run_id,turn_id,chunk_id}. */
export function mossAudioContext(raw: unknown): DomesticAudioContext | null {
  if (typeof raw !== "string") return null;
  let event: Record<string, unknown>;
  try { event = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  if (!isRecord(event)) return null;
  const { action, data } = mossAction(event);
  return action === "response.audio.context" ? contextOf(data) ?? null : null;
}

/** MOSS's error event: {action:"error", data:{error:{code,message}}} — the same words, one level down. */
function mossErrorText(data: Record<string, unknown>): string {
  const error = data.error;
  if (isRecord(error) && typeof error.message === "string" && error.message.trim()) return error.message.trim();
  if (typeof data.message === "string" && data.message.trim()) return data.message.trim();
  return "The provider ended the session.";
}

/** The vendor's own error code, kept to a harmless alphabet: the only thing about an error that is logged. */
function mossErrorCode(data: Record<string, unknown>): string | undefined {
  const error = data.error;
  const code = isRecord(error) ? error.code : undefined;
  if (typeof code !== "string" && typeof code !== "number") return undefined;
  return String(code).replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 64) || undefined;
}

function domesticErrorText(event: Record<string, unknown>): string {
  const error = event.error;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  if (typeof event.message === "string" && event.message.trim()) return event.message.trim();
  return "The provider ended the session.";
}

interface RefusalResponse {
  statusCode?: number;
  headers?: Record<string, string | string[] | undefined>;
  on?: (event: string, listener: (...args: unknown[]) => void) => unknown;
  destroy?: () => void;
}

interface CapturedRefusal { status: number; retryAfter?: number; logId?: string; detail?: string; body: Promise<string | undefined> }
interface RefusalState { current: CapturedRefusal | null }

const headerText = (headers: RefusalResponse["headers"], name: string): string | undefined => {
  const value = headers?.[name];
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" ? first.trim() || undefined : undefined;
};

/** Log ids are opaque correlation ids; keep them to a harmless alphabet before they reach a log or a notice. */
const safeLogId = (value: string | undefined): string | undefined => value?.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 128) || undefined;

/** Read at most 4 KiB of a refused handshake body, then release the response. Never logged or shown verbatim. */
function readRefusalBody(response: RefusalResponse): Promise<string | undefined> {
  if (typeof response.on !== "function") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let settled = false;
    const chunks: Buffer[] = [];
    let size = 0;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { response.destroy?.(); } catch { /* already closed */ }
      resolve(chunks.length ? Buffer.concat(chunks).toString("utf8") : undefined);
    };
    const timer = setTimeout(finish, 400);
    timer.unref();
    response.on!("data", (chunk) => {
      if (settled) return;
      const bytes = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk as Uint8Array);
      const room = Math.max(0, 4096 - size);
      if (room > 0) { chunks.push(bytes.subarray(0, room)); size += Math.min(room, bytes.length); }
      if (size >= 4096) finish();
    });
    response.on!("end", finish);
    response.on!("close", finish);
    response.on!("error", finish);
  });
}

/** Pull only a human explanation out of a bounded refusal body: no HTML, headers, request payloads or tokens. */
export function refusalDetail(body: string | undefined): string | undefined {
  const raw = body?.trim();
  if (!raw) return undefined;
  const fromJson = (value: unknown, depth: number): unknown => {
    // The MengBot gateway refuses with `{ error: "梦币余额不足，无法开始实时通话", code: "insufficient_balance" }`,
    // where `error` is a plain sentence rather than a nested object.
    if (typeof value === "string") return depth <= 4 ? value : undefined;
    if (depth > 4 || !value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const record = value as Record<string, unknown>;
    for (const key of ["message", "msg", "detail", "error_description"]) {
      if (typeof record[key] === "string") return record[key];
    }
    for (const key of ["error", "data"]) {
      const found = fromJson(record[key], depth + 1);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  try {
    const parsed = JSON.parse(raw) as unknown;
    const message = fromJson(parsed, 0);
    if (typeof message === "string") return sanitizeUpstreamDetail(message);
    if (typeof parsed === "string") return sanitizeUpstreamDetail(parsed);
    return undefined;
  } catch { /* plain-text refusal */ }
  if (/^\s*</.test(raw)) return undefined;
  return sanitizeUpstreamDetail(raw.slice(0, 600));
}

/** Captures a non-101 handshake and starts draining its short explanation without delaying observation of the refusal. */
function watchRefusal(socket: DomesticSocket, provider: DomesticLiveProvider, log: (line: string) => void): RefusalState {
  const state: RefusalState = { current: null };
  const listener = (_request: unknown, response: RefusalResponse): void => {
    if (state.current) return;
    const status = response.statusCode ?? 0;
    const retryAfter = parseRetryAfter(headerText(response.headers, "retry-after"));
    const logId = safeLogId(headerText(response.headers, "x-tt-logid") ?? headerText(response.headers, "x-request-id"));
    state.current = { status, ...(retryAfter !== undefined ? { retryAfter } : {}), ...(logId ? { logId } : {}), body: readRefusalBody(response) };
    log(`[live] ${provider.name} refused handshake status=${status}${retryAfter !== undefined ? ` retryAfter=${retryAfter}` : ""}${logId ? ` logId=${logId}` : ""}`);
  };
  const emitter = socket as unknown as { on: (event: string, handler: (request: unknown, response: RefusalResponse) => void) => void };
  emitter.on("unexpected-response", listener);
  return state;
}

async function refusedReason(state: RefusalState, provider: DomesticLiveProvider): Promise<string | null> {
  const captured = state.current;
  if (!captured) return null;
  const detail = await captured.body;
  captured.detail = refusalDetail(detail);
  // Only the gateway relays MengBot accounts; its 429 keeps the neutral gateway wording.
  const context = provider.id === "mengbot" ? { ...(captured.detail ? { detail: captured.detail } : {}), ...(captured.logId ? { logId: captured.logId } : {}) } : { provider: provider.name, ...(captured.detail ? { detail: captured.detail } : {}), ...(captured.logId ? { logId: captured.logId } : {}) };
  return liveRefusalText(captured.status, captured.retryAfter, context) ?? `${provider.name} refused the connection (HTTP ${captured.status || "unknown"}).`;
}

type CompleteAudioContext = Required<DomesticAudioContext>;

interface MossReplyChunk {
  readonly context: CompleteAudioContext;
  acked: boolean;
  stopped: boolean;
}

interface MossReply {
  readonly runId: string;
  readonly turnId: string;
  readonly chunks: Map<string, MossReplyChunk>;
  /** response.audio.done arrived: every chunk has been sent, but the speaker may still be playing. */
  done: boolean;
  /** Stopped by the vendor or by the person: this reply can never earn playback.completed. */
  interrupted: boolean;
  completed: boolean;
  /** We already sent playback.stopped for this reply; a later duplicate report is ignored. */
  stopReported: boolean;
}

const mossReplyKey = (runId: string, turnId: string): string => `${runId}\u0000${turnId}`;

/**
 * MOSS-Live, following the published WebSocket contract:
 *
 *   attach_session → session_attached → change_voice (when a voice is chosen) → voice_changed
 *     → session.update (when there are instructions) → session.updated with empty data.error
 *     → history conversation.item.create (plain user/assistant messages) → greeting response.create
 *     → mic_state true → only now is microphone PCM forwarded
 *
 * Downlink audio is paired with the preceding response.audio.context. A chunk earns
 * playback.chunk.completed only when the page says that exact chunk finished; playback.completed is
 * sent once, after response.audio.done and every chunk's acknowledgement. Interruptions send
 * playback.stopped with the original run/turn ids and the played milliseconds, never a fake ack.
 * After configuration a vendor error/warning leaves the session up. A dead socket is reported as
 * `disconnected` so the bridge can open a fresh session; only a handshake that never completed is `ended`.
 */
async function openMossSession(
  config: DomesticSessionConfig,
  provider: DomesticLiveProvider,
  onEvent: (event: DomesticEvent) => void,
  deps: DomesticDeps,
): Promise<DomesticSession> {
  const connect = deps.connect ?? defaultConnect;
  const log = deps.log ?? (() => {});
  const socket = connect(domesticUrl(config), domesticHeaders(config));
  const refusal = watchRefusal(socket, provider, log);
  const opened = await waitForOpen(socket, DEFAULT_TIMEOUT_MS, () => refusal.current);
  if (!opened.ok) {
    try { socket.close(1000, "connect refused"); } catch { /* already gone */ }
    throw new Error((await refusedReason(refusal, provider)) ?? connectReason(provider, opened.reason));
  }

  let state: "attaching" | "awaiting_voice" | "awaiting_config" | "ready" = "attaching";
  let stopped = false;
  let muted = false;
  let sessionId = "";
  let lastConfigError = "";
  let pendingContext: CompleteAudioContext | undefined;
  let currentReplyKey = "";
  let handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  const replies = new Map<string, MossReply>();

  const clearHandshakeTimer = (): void => {
    if (handshakeTimer !== null) { clearTimeout(handshakeTimer); handshakeTimer = null; }
  };
  const sendFrame = (frame: string | null): boolean => {
    if (!frame || stopped || socket.readyState !== OPEN) return false;
    try { socket.send(frame); return true; } catch { return false; }
  };
  const failBeforeReady = (reason: string): void => {
    if (stopped) return;
    stopped = true;
    clearHandshakeTimer();
    onEvent({ kind: "ended", reason });
    try { socket.close(1000, "session not configured"); } catch { /* already gone */ }
  };
  const detach = (reason: string): void => {
    if (stopped) return;
    const wasReady = state === "ready";
    stopped = true;
    clearHandshakeTimer();
    const safe = sanitizeUpstreamDetail(reason) ?? "The provider closed the connection.";
    if (wasReady) {
      onEvent({ kind: "disconnected", reason: safe });
    } else {
      log(`[live] ${provider.name} disconnected before the session was configured`);
      onEvent({ kind: "ended", reason: safe });
    }
  };
  const enterReady = (): void => {
    if (stopped || state === "ready") return;
    state = "ready";
    clearHandshakeTimer();
    // The frozen startup snapshot goes in once per new vendor session, after configuration took and
    // before the greeting / microphone. Adding plain message items does not ask the model to reply.
    // The slice is already bounded by the unified assembler (call-context.ts): paired user/assistant exchanges,
    // configured turns and characters; it is replayed whole so a pair is never cut in half.
    let historyCount = 0;
    let historyChars = 0;
    for (const message of config.history ?? []) {
      const frame = mossConversationItemFrame(message);
      if (!frame || !sendFrame(frame)) continue;
      historyCount += 1;
      historyChars += mossMessageContent(message.text).length;
    }
    // Diagnostics carry counts only: never the chat text, a transcription or audio.
    log(`[live] ${provider.name} history injected count=${historyCount} chars=${historyChars}`);
    // The assistant greets first: the app asks the voice to read the opening line aloud.
    const greeting = config.greeting?.trim();
    if (greeting) sendFrame(domesticGreetingFrame(greeting));
    sendFrame(domesticMicFrame(true));
    onEvent({ kind: "ready", session: sessionId });
  };
  const requestConfiguration = (): void => {
    const instructions = config.instructions?.trim();
    if (instructions) {
      if (!sendFrame(domesticInstructionsFrame(instructions))) {
        failBeforeReady(`${provider.name} connection closed before the session could be configured.`);
        return;
      }
      state = "awaiting_config";
      return;
    }
    enterReady();
  };
  const replyFor = (runId: string, turnId: string): MossReply => {
    const key = mossReplyKey(runId, turnId);
    let reply = replies.get(key);
    if (!reply) {
      reply = { runId, turnId, chunks: new Map(), done: false, interrupted: false, completed: false, stopReported: false };
      replies.set(key, reply);
    }
    return reply;
  };
  const maybeComplete = (reply: MossReply): void => {
    if (stopped || reply.completed || reply.interrupted || !reply.done || reply.chunks.size === 0) return;
    for (const chunk of reply.chunks.values()) if (!chunk.acked) return;
    // No chunk id: the reply-level receipt, earned only after response.audio.done and every real ack.
    if (sendFrame(domesticAckFrame("moss", { runId: reply.runId, turnId: reply.turnId }))) reply.completed = true;
  };
  const openChunk = (reply: MossReply): MossReplyChunk | undefined => {
    let found: MossReplyChunk | undefined;
    for (const chunk of reply.chunks.values()) if (!chunk.acked && !chunk.stopped) found = chunk;
    return found;
  };
  const reportPlaybackStopped = (
    reply: MossReply,
    chunkId: string | undefined,
    playedMs: number | undefined,
    source: "interrupt" | "interrupt-gap" | "interrupt-ack" | "interrupt-ack-gap",
  ): boolean => {
    if (stopped || reply.completed || reply.stopReported) return false;
    const duration = playedDuration(playedMs);
    if (!sendFrame(domesticInterruptFrame("moss", { runId: reply.runId, turnId: reply.turnId, playedMs: duration }))) return false;
    reply.stopReported = true;
    reply.interrupted = true;
    if (chunkId) {
      const chunk = reply.chunks.get(chunkId);
      if (chunk) chunk.stopped = true;
    }
    // Counts and source only; the vendor ids and any spoken text never go to the log.
    log(`[live] ${provider.name} playback stopped source=${source} playedMs=${duration} chunk=${chunkId ? 1 : 0}`);
    return true;
  };

  socket.on("message", (data, isBinary) => {
    if (stopped) return;
    if (isBinary) {
      const pcm = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      const context = pendingContext;
      pendingContext = undefined;
      if (state !== "ready") return;
      if (!context) { onEvent({ kind: "audio", pcm }); return; }
      const key = mossReplyKey(context.runId, context.turnId);
      const firstSignal = !replies.has(key);
      const reply = replies.get(key) ?? replyFor(context.runId, context.turnId);
      // Audio of a stopped or already completed reply is queued sound that must not play after the stop.
      if (reply.interrupted || reply.completed) return;
      // Only a new reply (or more audio of the current one) becomes current; late audio of an older
      // reply never steals the pointer from the reply that is speaking now.
      if (firstSignal || !currentReplyKey || currentReplyKey === key) currentReplyKey = key;
      if (!reply.chunks.has(context.chunkId)) {
        reply.chunks.set(context.chunkId, { context: { ...context }, acked: false, stopped: false });
        maybeComplete(reply);
      }
      onEvent({ kind: "audio", pcm, context: { ...context } });
      return;
    }
    const raw = typeof data === "string" ? data : Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
    let event: Record<string, unknown>;
    try { event = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    if (!isRecord(event)) return;
    const { action, data: payload } = mossAction(event);
    switch (action) {
      case "response.audio.context": {
        // Names only the binary frame that follows it. Incomplete ids are not a usable context.
        const context = contextOf(payload);
        if (context?.runId && context.turnId && context.chunkId) {
          pendingContext = { runId: context.runId, turnId: context.turnId, chunkId: context.chunkId };
          const key = mossReplyKey(context.runId, context.turnId);
          // The first context of a reply is its arrival signal when no response.created preceded it.
          if (!replies.has(key)) { replyFor(context.runId, context.turnId); currentReplyKey = key; }
          else if (!currentReplyKey) currentReplyKey = key;
        } else {
          pendingContext = undefined;
        }
        return;
      }
      case "session_attached": {
        if (state !== "attaching") return;
        sessionId = typeof payload.session_id === "string" ? payload.session_id : "";
        let chosen = "";
        if (provider.id === "mengbot") {
          // Our gateway relays MOSS: pick the offered voice (warm female by default) before anyone speaks.
          const asked = config.voice?.trim() ?? "";
          // An offered voice or a MOSS voice id (uuid) chosen by the person; anything else falls back to the warm default.
          chosen = provider.voices.some((option) => option.id === asked) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(asked) ? asked : (provider.voices[0]?.id ?? "");
        }
        if (chosen) {
          if (!sendFrame(domesticVoiceFrame(chosen))) {
            failBeforeReady(`${provider.name} connection closed before the voice could be chosen.`);
            return;
          }
          state = "awaiting_voice";
          return;
        }
        requestConfiguration();
        return;
      }
      case "voice_changed": {
        if (state !== "awaiting_voice") return;
        const error = typeof payload.error === "string" ? payload.error.trim() : "";
        if (error) {
          log(`[live] ${provider.name} warning code=voice_change_error state=${state}`);
          onEvent({ kind: "warning", code: "voice_change_error", reason: sanitizeUpstreamDetail(error) ?? "The provider rejected the chosen voice." });
        }
        // The voice is cosmetic: a rejected choice must not keep the call from listening.
        requestConfiguration();
        return;
      }
      case "session.updated": {
        const error = typeof payload.error === "string" ? payload.error.trim() : "";
        if (error) {
          const reason = sanitizeUpstreamDetail(error) ?? "The provider rejected the session configuration.";
          lastConfigError = reason;
          log(`[live] ${provider.name} warning code=session_update_error state=${state}`);
          onEvent({ kind: "warning", code: "session_update_error", reason });
          return;
        }
        if (state === "awaiting_config") { lastConfigError = ""; enterReady(); }
        return;
      }
      case "error": {
        const providerCode = mossErrorCode(payload);
        const reason = sanitizeUpstreamDetail(mossErrorText(payload)) ?? "The provider reported an error.";
        // Before configuration the call could never have worked: say why, once. Afterwards a bad action
        // (a rejected append, a reply control race) is a warning; the connection stays up.
        if (state !== "ready") {
          log(`[live] ${provider.name} protocol error code=${providerCode ?? "unknown"} state=${state}`);
          failBeforeReady(reason);
          return;
        }
        log(`[live] ${provider.name} warning code=provider_error providerCode=${providerCode ?? "unknown"} state=${state}`);
        onEvent({ kind: "warning", code: "provider_error", reason, ...(providerCode ? { providerCode } : {}) });
        return;
      }
      case "session.closing": {
        const providerCode = typeof payload.code === "string" || typeof payload.code === "number"
          ? String(payload.code).replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 32) || undefined
          : undefined;
        log(`[live] ${provider.name} warning code=session_closing providerCode=${providerCode ?? "unknown"} state=${state}`);
        const closing = readDomesticEvent("moss", raw);
        if (closing) onEvent(closing);
        return;
      }
      case "response.created":
      case "response.audio.started": {
        // Both name the reply now being produced, before its first audio chunk. Remember it as the
        // current reply so an interrupt in the gap before the first chunk still names real ids.
        const runId = contextId(payload.run_id);
        const turnId = contextId(payload.turn_id);
        if (runId && turnId) {
          replyFor(runId, turnId);
          currentReplyKey = mossReplyKey(runId, turnId);
        }
        return;
      }
      case "response.audio.done": {
        // Every chunk has been sent, not necessarily played. Only real acknowledgements complete it.
        const context = contextOf(payload);
        const reply = context?.runId && context.turnId
          // Created even if no chunk was registered yet: a late last chunk still completes correctly.
          ? replyFor(context.runId, context.turnId)
          : currentReplyKey ? replies.get(currentReplyKey) : undefined;
        if (!reply) return;
        reply.done = true;
        maybeComplete(reply);
        return;
      }
      case "response.audio.stop":
      case "response.interrupted": {
        // The reply is over for good; keep the connection and let the next reply speak normally.
        const interrupted = readDomesticEvent("moss", raw);
        if (!interrupted || interrupted.kind !== "interrupted") return;
        const context = interrupted.context;
        const reply = context?.runId && context.turnId
          // A stop may name a reply whose first chunk has not arrived yet: remember it as interrupted
          // so that any queued audio for it is dropped instead of playing after the stop.
          ? replyFor(context.runId, context.turnId)
          : currentReplyKey ? replies.get(currentReplyKey) : undefined;
        if (reply) reply.interrupted = true;
        onEvent(interrupted);
        return;
      }
      default: {
        // conversation.item.created, response.ended, input.speech.* and everything
        // else that is not a playback receipt never end the call or fake a receipt.
        const shared = readDomesticEvent("moss", raw);
        if (shared && (shared.kind === "transcript" || shared.kind === "delegation")) onEvent(shared);
        return;
      }
    }
  });
  socket.on("error", (error) => {
    if (stopped) return;
    log(`[live] ${provider.name} socket error state=${state}`);
    detach(error instanceof Error ? error.message : String(error));
  });
  socket.on("close", (code, reason) => {
    if (stopped) return;
    const rawReason: unknown = reason;
    const text = typeof rawReason === "string" ? rawReason.trim() : Buffer.isBuffer(rawReason) ? rawReason.toString("utf8").trim() : "";
    detach(text || `${provider.name} closed the connection (code ${code}).`);
  });
  const handshakeTimeoutMs = deps.handshakeTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  handshakeTimer = setTimeout(() => {
    handshakeTimer = null;
    if (stopped || state === "ready") return;
    const reason = state === "awaiting_config" && lastConfigError
      ? `${provider.name} rejected the session configuration: ${lastConfigError}`
      : `${provider.name} did not confirm the session configuration in time.`;
    failBeforeReady(reason);
  }, Math.max(1, handshakeTimeoutMs));
  handshakeTimer.unref();
  // Listeners first, then the opening frame: a vendor that answers at once is still heard.
  try { socket.send(domesticOpeningFrame(config)); } catch { failBeforeReady(`${provider.name} connection closed before attach_session could be sent.`); }

  return {
    provider,
    endpoint: domesticEndpoint(config, provider),
    model: domesticModel(config, provider),
    sendPcm(pcm) {
      // Real-time microphone audio is never queued or replayed: before configuration it is dropped.
      if (stopped || muted || state !== "ready" || socket.readyState !== OPEN) return;
      try { socket.send(domesticAudioFrame("moss", pcm)); } catch { /* the socket listener reports a broken link */ }
    },
    acknowledgePlayed(context) {
      if (stopped) return;
      const runId = contextId(context?.runId);
      const turnId = contextId(context?.turnId);
      const chunkId = contextId(context?.chunkId);
      if (!runId || !turnId || !chunkId) return;
      const reply = replies.get(mossReplyKey(runId, turnId));
      const chunk = reply?.chunks.get(chunkId);
      // Only a chunk this session really emitted, exactly once, and never one already reported stopped.
      if (!reply || !chunk || chunk.acked || chunk.stopped) return;
      if (!sendFrame(domesticAckFrame("moss", chunk.context))) return;
      chunk.acked = true;
      maybeComplete(reply);
    },
    completeReply(context) {
      if (stopped) return;
      const runId = contextId(context?.runId);
      const turnId = contextId(context?.turnId);
      if (!runId || !turnId) return;
      const reply = replies.get(mossReplyKey(runId, turnId));
      if (reply) maybeComplete(reply);
    },
    interrupt(playedMs = 0, context) {
      if (stopped) return;
      const runId = contextId(context?.runId);
      const turnId = contextId(context?.turnId);
      const chunkId = contextId(context?.chunkId);
      if (runId && turnId) {
        // Explicit ids stay precise: they never fall through to the current reply.
        const reply = replies.get(mossReplyKey(runId, turnId));
        if (!reply) return;
        if (chunkId) {
          const target = reply.chunks.get(chunkId);
          if (!target || target.acked || target.stopped) return;
          reportPlaybackStopped(reply, target.context.chunkId, playedMs, "interrupt");
          return;
        }
        const target = openChunk(reply);
        // With every sent chunk already acknowledged the reply is in the gap before done / the next
        // chunk: report playback.stopped for the reply itself instead of dropping the interrupt.
        reportPlaybackStopped(reply, target?.context.chunkId, playedMs, target ? "interrupt" : "interrupt-gap");
        return;
      }
      // A partial context names no reply; never guess a different one.
      if (runId || turnId || chunkId) return;
      // No context (local keyword / manual interrupt): fall back to the current open reply, even when
      // all of its chunks were acknowledged and it is only waiting for response.audio.done.
      const reply = currentReplyKey ? replies.get(currentReplyKey) : undefined;
      if (!reply) return;
      const target = openChunk(reply);
      reportPlaybackStopped(reply, target?.context.chunkId, playedMs, target ? "interrupt" : "interrupt-gap");
    },
    reportStopped(context, playedMs = 0) {
      if (stopped) return;
      const runId = contextId(context?.runId);
      const turnId = contextId(context?.turnId);
      const chunkId = contextId(context?.chunkId);
      let reply: MossReply | undefined;
      if (runId && turnId) {
        reply = replies.get(mossReplyKey(runId, turnId));
        if (!reply) return;
      } else if (runId || turnId || chunkId) {
        return;
      } else {
        // A stop report that lost its context still belongs to the current open reply (gap case).
        reply = currentReplyKey ? replies.get(currentReplyKey) : undefined;
        if (!reply) return;
      }
      // Prefer the named chunk; otherwise the chunk still being played, or none when the reply is in
      // the acknowledged gap. reportPlaybackStopped refuses completed or already-stopped replies.
      const targetChunk = chunkId ? undefined : openChunk(reply);
      reportPlaybackStopped(reply, chunkId || targetChunk?.context.chunkId, playedMs, (chunkId || targetChunk) ? "interrupt-ack" : "interrupt-ack-gap");
    },
    commentary(text, delegationId, status = "completed") {
      if (stopped || state !== "ready") return;
      const content = text.trim().slice(0, 2_000);
      if (!content) return;
      sendFrame(JSON.stringify({
        action: "session.commentary.append", content, status,
        ...(delegationId ? { delegation_id: delegationId } : {}),
      }));
    },
    thinking(text, delegationId) {
      if (stopped || state !== "ready") return;
      const content = text.trim().slice(0, 2_000);
      if (!content) return;
      sendFrame(JSON.stringify({
        action: "session.thinking.append", content,
        ...(delegationId ? { delegation_id: delegationId } : {}),
      }));
    },
    cancelDelegation(delegationId, reason) {
      if (stopped || state !== "ready") return;
      sendFrame(JSON.stringify({
        action: "session.delegation.cancel", delegation_id: delegationId,
        ...(reason?.trim() ? { reason: reason.trim().slice(0, 200) } : {}),
      }));
    },
    setMuted(next) { muted = next; },
    close(reason = "MengBot hung up") {
      if (stopped) return;
      stopped = true;
      clearHandshakeTimer();
      try { socket.close(1000, reason); } catch { /* already gone */ }
    },
  };
}

/** Opens a session and hands the app its audio and events. Rejects with words for the person when the vendor refuses. */
export async function openDomesticSession(
  config: DomesticSessionConfig,
  onEvent: (event: DomesticEvent) => void,
  deps: DomesticDeps = {},
): Promise<DomesticSession> {
  const provider = domesticEffectiveProvider(config);
  if (!provider) throw new Error(config.gateway ? "Seeduplex 网关线路只能通过 MengBot 聚合通话使用。" : "That is not one of the China-hosted Live providers.");
  const problem = domesticAddressProblem(config);
  if (problem) throw new Error(problem);
  // Seeduplex is a different wire protocol, not an OpenAI-compatible dialect: it has its own session lifecycle.
  if (provider.protocol === "seeduplex") return openSeeduplexSession(config, provider, onEvent, deps);
  if (provider.protocol === "qwen-live") return openQwenLiveSession(config, provider, onEvent, deps);
  // Doubao-Seed-Realtime-1.0 (audio + camera JPEG frames): the standalone AV connector speaks this wire.
  if (provider.protocol === "seed-realtime") return openSeedRealtimeSession(config, provider, onEvent, deps);
  // MOSS-Live has its own attach/configure/receipt state machine, kept apart from the OpenAI-compatible path.
  if (provider.protocol === "moss") return openMossSession(config, provider, onEvent, deps);
  const connect = deps.connect ?? defaultConnect;
  const log = deps.log ?? (() => {});
  const socket = connect(domesticUrl(config), domesticHeaders(config));
  // A refused handshake is an HTTP response, not an open socket. It can be the gateway's 429, a vendor rate
  // limit, missing quota or an ungranted resource: show the bounded explanation instead of guessing.
  const refusal = watchRefusal(socket, provider, log);
  const opened = await waitForOpen(socket, DEFAULT_TIMEOUT_MS, () => refusal.current);
  if (!opened.ok) {
    try { socket.close(1000, "connect refused"); } catch { /* already gone */ }
    throw new Error((await refusedReason(refusal, provider)) ?? connectReason(provider, opened.reason));
  }
  let closed = false;
  // OpenAI-compatible vendors: audio arrives as response.audio.delta events and playback state is theirs.
  socket.on("message", (data, isBinary) => {
    if (isBinary) {
      onEvent({ kind: "audio", pcm: Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer) });
      return;
    }
    const raw = typeof data === "string" ? data : Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
    const event = readDomesticEvent(provider.protocol, raw);
    if (event) onEvent(event);
  });
  socket.on("error", (error) => {
    if (closed) return;
    closed = true;
    log(`[live] ${provider.name} socket error: ${error.message}`);
    try { socket.close(1000, "provider error"); } catch { /* already gone */ }
    onEvent({ kind: "ended", reason: `${provider.name} dropped the call: ${error.message}` });
  });
  socket.on("close", (code, reason) => {
    if (closed) return;
    closed = true;
    const text = reason.toString("utf8");
    onEvent({ kind: "ended", reason: text || `${provider.name} ended the call (code ${code}).` });
  });
  // Listeners first, then the opening frame: a vendor that answers at once is still heard.
  socket.send(domesticOpeningFrame(config));
  return {
    provider,
    endpoint: domesticEndpoint(config, provider),
    model: domesticModel(config, provider),
    sendPcm(pcm) {
      if (closed || socket.readyState !== OPEN) return;
      socket.send(domesticAudioFrame(provider.protocol, pcm));
    },
    acknowledgePlayed() { /* Only MOSS has per-chunk playback receipts; openai-ws keeps playback state itself. */ },
    completeReply() { /* Only MOSS has a reply-level playback receipt. */ },
    interrupt(playedMs = 0, context) {
      if (closed || socket.readyState !== OPEN) return;
      const frame = domesticInterruptFrame(provider.protocol, { ...context, playedMs });
      if (frame) socket.send(frame);
    },
    commentary() { /* OpenAI-compatible vendors have no bot delegation/commentary frames. */ },
    thinking() { /* OpenAI-compatible vendors have no bot thinking frames. */ },
    cancelDelegation() { /* OpenAI-compatible vendors have no bot delegation to cancel. */ },
    close(reason = "MengBot hung up") {
      if (closed) return;
      closed = true;
      try { socket.send(JSON.stringify({ type: "close" })); } catch { /* already gone */ }
      try { socket.close(1000, reason); } catch { /* already gone */ }
    },
  };
}

/**
 * 豆包 Seeduplex: one state machine for the documented native lifecycle.
 *
 *   ws open → session.create (text) → session.created ONLY → ready
 *   ready → greeting speech_text_buffer.commit (optional) → JSON append frames / response.cancel / mute commits
 *   close → session.close → wait for session.closed (bounded) → ws.close
 *
 * No MOSS voice/mic actions and no OpenAI session.update are sent here. Binary downlinks are not control
 * frames in this protocol and are ignored. Captions are accumulated because the renderer replaces text.
 */
async function openSeeduplexSession(
  config: DomesticSessionConfig,
  provider: DomesticLiveProvider,
  onEvent: (event: DomesticEvent) => void,
  deps: DomesticDeps,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<DomesticSession> {
  const MAX_TEXT = 16_000;
  const connect = deps.connect ?? defaultConnect;
  const log = deps.log ?? (() => {});
  const endpoint = domesticEndpoint(config, provider);
  const model = domesticModel(config, provider);
  const socket = connect(domesticUrl(config), domesticHeaders(config));
  const refusal = watchRefusal(socket, provider, log);
  let logId: string | undefined;
  (socket as unknown as { on: (event: string, listener: (response: RefusalResponse) => void) => void }).on("upgrade", (response) => {
    logId = safeLogId(headerText(response.headers, "x-tt-logid") ?? headerText(response.headers, "x-request-id"));
  });
  let opened = false;
  let ready = false;
  let closed = false;
  let closing = false;
  let muted = false;
  let finishClose: (() => void) | null = null;
  let userText = "";
  let assistantText = "";
  let lastUser = "";
  let lastAssistant = "";
  let assistantResponseId: string | undefined;
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  const readiness = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  void readiness.catch(() => { /* observed through the race below */ });
  const errorReason = (event: Extract<SeeduplexEvent, { kind: "error" }>): string => {
    const code = event.code ? `（错误码 ${event.code}${event.phase ? `，阶段 ${event.phase}` : ""}）` : "";
    const silence = event.code === "45000003" ? " 输入长时间静默，服务已结束本次会话。" : "";
    const trace = logId ? `（请求 ID：${logId}）` : "";
    return `${provider.name} 结束了通话：${event.message}${code}${silence}${trace}`;
  };
  const refuseBeforeReady = (reason: string): void => {
    if (closed) return;
    closed = true;
    rejectReady(new Error(reason));
    try { socket.close(1000, "session refused"); } catch { /* already gone */ }
  };
  const emitCaption = (role: "user" | "assistant", text: string, final?: boolean): void => {
    if (role === "user") { if (text === lastUser) return; lastUser = text; }
    else { if (text === lastAssistant) return; lastAssistant = text; }
    // Seeduplex already accumulates full running text on this side; `final` tells partial user speech from a done utterance.
    onEvent({ kind: "transcript", role, text, ...(final !== undefined ? { final } : {}) });
  };
  const resetAssistant = (nextId?: string): void => {
    assistantText = "";
    assistantResponseId = nextId;
    emitCaption("assistant", "");
  };
  const clearCaptions = (): void => {
    userText = ""; assistantText = ""; lastUser = ""; lastAssistant = ""; assistantResponseId = undefined;
  };
  const stopClosing = (): void => {
    const finish = finishClose;
    finishClose = null;
    finish?.();
  };
  socket.on("message", (data, isBinary) => {
    if (closed) return;
    // Seeduplex carries JSON text control/audio on the downlink. A binary frame is not a control message.
    if (isBinary) return;
    const raw = typeof data === "string" ? data : Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
    const event = readSeeduplexEvent(raw);
    if (!event) return;
    if (closing) {
      if (event.kind === "closed" || event.kind === "error") stopClosing();
      return;
    }
    if (!ready) {
      // Only session.created acknowledges readiness. Anything before it (including session.updated) is ignored,
      // except a refusal or an explicit close so the caller is not left waiting for the full timeout.
      if (event.kind === "ready") {
        ready = true;
        try {
          // Initial history goes in after session.created and before the opening greeting: one conversation.item.create
          // of paired user/assistant items (never timestamps), so the model already knows the chat and long-term notes.
          const history = config.history ?? [];
          if (history.length) {
            const frame = seeduplexHistoryFrame(history);
            if (frame) {
              socket.send(frame);
              const sent = JSON.parse(frame) as { items?: Array<{ content?: Array<{ text?: string }> }> };
              const items = sent.items ?? [];
              const chars = items.reduce((total, item) => total + (item.content?.[0]?.text?.length ?? 0), 0);
              // Diagnostics carry counts only, never the chat text.
              log(`[live] ${provider.name} history injected count=${items.length} chars=${chars}`);
            }
          }
          const greeting = config.greeting?.trim();
          if (greeting) {
            const frame = seeduplexGreetingCommit(greeting);
            if (frame) socket.send(frame);
          }
        } catch (error) {
          closed = true;
          rejectReady(new Error(`${provider.name} 无法开启会话：${error instanceof Error ? error.message : String(error)}`));
          try { socket.close(1000, "session refused"); } catch { /* already gone */ }
          return;
        }
        log(`[live] ${provider.name} session created${event.session ? ` id=${event.session.slice(0, 80)}` : ""}${logId ? ` logId=${logId}` : ""}`);
        onEvent({ kind: "ready", session: event.session });
        resolveReady();
        return;
      }
      if (event.kind === "error") {
        log(`[live] ${provider.name} refused session code=${event.code ?? "unknown"} phase=${event.phase ?? "unknown"}${logId ? ` logId=${logId}` : ""}`);
        refuseBeforeReady(errorReason(event));
      } else if (event.kind === "closed") {
        refuseBeforeReady(`${provider.name} 在会话建立前关闭了连接。`);
      }
      return;
    }
    switch (event.kind) {
      case "ready": return; // duplicate session.created is idempotent
      case "audio": onEvent({ kind: "audio", pcm: event.pcm }); return;
      case "transcript-start":
        if (event.role === "user") userText = "";
        else { assistantText = ""; assistantResponseId = undefined; emitCaption("assistant", ""); }
        return;
      case "response-start":
        // A new response id starts a fresh caption. A first start (no text yet) does not clear anything useful.
        if (event.responseId && assistantResponseId && event.responseId !== assistantResponseId) resetAssistant(event.responseId);
        else if (!event.responseId && !assistantResponseId && assistantText) resetAssistant(undefined);
        else if (event.responseId && !assistantResponseId) assistantResponseId = event.responseId;
        return;
      case "transcript": {
        if (event.role === "user") {
          if (event.final) {
            if (event.text) { userText = event.text.slice(-MAX_TEXT); emitCaption("user", userText, true); }
          } else {
            userText = (userText + event.text).slice(-MAX_TEXT);
            emitCaption("user", userText, false);
          }
        } else if (event.final) {
          if (event.text) { assistantText = event.text.slice(-MAX_TEXT); emitCaption("assistant", assistantText, true); }
        } else {
          if (event.responseId && assistantResponseId && event.responseId !== assistantResponseId) resetAssistant(event.responseId);
          else if (event.responseId && !assistantResponseId) assistantResponseId = event.responseId;
          assistantText = (assistantText + event.text).slice(-MAX_TEXT);
          emitCaption("assistant", assistantText, false);
        }
        return;
      }
      case "interrupted": clearCaptions(); onEvent({ kind: "interrupted" }); return;
      case "closed": closed = true; onEvent({ kind: "ended", reason: `${provider.name} 已结束本次通话。` }); return;
      case "error": {
        const reason = errorReason(event);
        log(`[live] ${provider.name} error code=${event.code ?? "unknown"} phase=${event.phase ?? "unknown"}${logId ? ` logId=${logId}` : ""}`);
        closed = true;
        try { socket.close(1000, "provider error"); } catch { /* already gone */ }
        onEvent({ kind: "ended", reason });
        return;
      }
      case "tool-call":
        onEvent({ kind: "tool-call", calls: event.calls, ...(event.responseId ? { responseId: event.responseId } : {}) });
        return;
      case "ignored": return;
    }
  });
  socket.on("error", (error) => {
    if (closed) return;
    if (closing) { stopClosing(); return; }
    if (!ready) { refuseBeforeReady(`无法连接 ${provider.name}：${error.message}`); return; }
    closed = true;
    log(`[live] ${provider.name} socket error: ${error.message}`);
    onEvent({ kind: "ended", reason: `${provider.name} 中断了通话：${error.message}` });
  });
  socket.on("close", (code, reason) => {
    if (closed) return;
    if (closing) { stopClosing(); return; }
    const text = reason.toString("utf8").trim();
    if (!ready) { closed = true; rejectReady(new Error(`${provider.name} 在会话建立前关闭了连接（代码 ${code}）。`)); return; }
    closed = true;
    onEvent({ kind: "ended", reason: text || `${provider.name} 结束了通话（代码 ${code}）。` });
  });
  try {
    const handshake = await waitForOpen(socket, timeoutMs, () => refusal.current);
    if (!handshake.ok) {
      const reason = (await refusedReason(refusal, provider)) ?? connectReason(provider, handshake.reason);
      closed = true;
      try { socket.close(1000, "connect refused"); } catch { /* already gone */ }
      throw new Error(reason);
    }
    opened = true;
    if (closed) throw new Error(`${provider.name} 在会话建立前断开了连接。`);
    socket.send(domesticOpeningFrame(config));
  } catch (error) {
    closed = true;
    try { socket.close(1000, "connect failed"); } catch { /* already gone */ }
    throw error instanceof Error ? error : new Error(String(error));
  }
  const timer = setTimeout(() => {
    const hint = config.gateway
      ? "请检查 MengBot 网关是否已开放该 Seeduplex 线路、账户额度是否充足，以及网络是否能收到下行消息。"
      : "请检查该语音 API Key 对应的应用是否已开通 Seeduplex，以及网络是否能收到下行消息。";
    refuseBeforeReady(`${provider.name} 已连接，但 ${Math.round(timeoutMs / 1000)} 秒内没有返回 session.created。${hint}`);
  }, timeoutMs);
  timer.unref();
  try {
    await readiness;
  } finally {
    clearTimeout(timer);
  }
  const live = (): boolean => opened && ready && !closed && !closing && socket.readyState === OPEN;
  return {
    provider,
    endpoint,
    model,
    sendPcm(pcm) {
      if (!live() || muted) return;
      const frame = seeduplexAudioAppend(pcm);
      if (frame) socket.send(frame);
    },
    acknowledgePlayed() { /* Seeduplex has no per-chunk playback receipt. */ },
    completeReply() { /* Seeduplex has no whole-reply playback receipt. */ },
    interrupt() {
      if (!live()) return;
      socket.send(seeduplexCancel());
    },
    commentary() { /* Native Seeduplex has no bot delegation/commentary frames. */ },
    thinking() { /* Native Seeduplex has no bot delegation/thinking frames. */ },
    cancelDelegation() { /* Native Seeduplex has no bot delegation to cancel. */ },
    submitToolResults(results) {
      if (!live() || !Array.isArray(results) || !results.length) return;
      try {
        // One event, several role:"tool" items: parallel calls of one response are reported together, keyed by call_id.
        const frame = seeduplexToolResultsFrame(results.map((result) => ({ callId: result.callId, content: bridgeToolResultContent(result) })));
        if (frame) socket.send(frame);
      } catch { /* the socket listener reports a broken link; the results are simply not delivered */ }
    },
    setMuted(next) {
      if (!live() || muted === next) return;
      socket.send(seeduplexMuteFrame(next));
      muted = next;
    },
    close(reason = "MengBot hung up") {
      if (closed || closing) return;
      if (!ready) {
        closed = true;
        try { socket.close(1000, reason.slice(0, 100)); } catch { /* already gone */ }
        return;
      }
      closing = true;
      let finished = false;
      const finish = (): void => {
        if (finished) return;
        finished = true;
        clearTimeout(ackTimer);
        closed = true;
        closing = false;
        try { socket.close(1000, reason.slice(0, 100)); } catch { /* already gone */ }
      };
      finishClose = finish;
      // Let the vendor acknowledge the graceful end, but never hold a hang-up hostage to a silent socket.
      const ackTimer = setTimeout(() => { if (finishClose === finish) stopClosing(); }, SEEDUPLEX_CLOSE_ACK_MS);
      ackTimer.unref();
      try { socket.send(seeduplexSessionClose()); } catch { stopClosing(); }
    },
  };
}

/**
 * 千问 Qwen-Audio-Live（protocol qwen-live，MengBot 网关聚合）：原生 Qwen JSON 事件。
 * ws open → 等上游 session.created → session.update（前台模型/指令/duplex）→ session.updated → ready。
 * 上行 session.input_audio.append（16k PCM16 base64），下行 session.output_audio.delta（24k PCM16LE base64）
 * 与 input/output_transcript.delta。不是 OpenAI Realtime，也不发送 Seeduplex/MOSS 的帧。
 */
async function openQwenLiveSession(
  config: DomesticSessionConfig,
  provider: DomesticLiveProvider,
  onEvent: (event: DomesticEvent) => void,
  deps: DomesticDeps,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<DomesticSession> {
  const connect = deps.connect ?? defaultConnect;
  const log = deps.log ?? (() => {});
  const endpoint = domesticEndpoint(config, provider);
  const model = domesticModel(config, provider);
  const socket = connect(domesticUrl(config), domesticHeaders(config));
  const refusal = watchRefusal(socket, provider, log);
  let opened = false, updateSent = false, ready = false, closed = false, closing = false, muted = false;
  let sessionId = "";
  let finishClose: (() => void) | null = null;
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  const readiness = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  void readiness.catch(() => { /* observed through await below */ });
  const refuseBeforeReady = (reason: string): void => {
    if (closed) return;
    closed = true; rejectReady(new Error(reason));
    try { socket.close(1000, "session refused"); } catch { /* already gone */ }
  };
  const stopClosing = (): void => { const finish = finishClose; finishClose = null; finish?.(); };
  socket.on("message", (data, isBinary) => {
    if (closed || isBinary) return;
    const event = readQwenLiveEvent(data);
    if (!event || event.kind === "ignored") return;
    if (closing) { if (event.kind === "closed" || event.kind === "error") stopClosing(); return; }
    if (!ready) {
      if (event.kind === "created" && !updateSent) {
        updateSent = true;
        sessionId = event.session ?? "";
        try { socket.send(domesticOpeningFrame(config)); }
        catch (error) { refuseBeforeReady(`${provider.name} 无法配置会话：${error instanceof Error ? error.message : String(error)}`); }
        return;
      }
      if (event.kind === "updated") {
        ready = true;
        log(`[live] ${provider.name} session updated${event.session ? ` id=${event.session.slice(0, 80)}` : ""}`);
        onEvent({ kind: "ready", session: event.session ?? sessionId });
        resolveReady();
      } else if (event.kind === "error") refuseBeforeReady(`${provider.name} 拒绝了会话：${event.message}${event.code ? `（${event.code}）` : ""}`);
      else if (event.kind === "closed") refuseBeforeReady(`${provider.name} 在会话建立前关闭了连接。`);
      return;
    }
    switch (event.kind) {
      case "created": case "updated": case "usage": return;
      case "audio": onEvent({ kind: "audio", pcm: event.pcm }); return;
      case "transcript": if (event.delta) onEvent({ kind: "transcript", role: event.role, text: event.delta, delta: true }); return;
      case "closed": closed = true; onEvent({ kind: "ended", reason: `${provider.name} 已结束本次通话。` }); return;
      case "error": closed = true; try { socket.close(1000, "provider error"); } catch { /* gone */ } onEvent({ kind: "ended", reason: `${provider.name} 错误：${event.message}${event.code ? `（${event.code}）` : ""}` }); return;
    }
  });
  socket.on("error", (error) => {
    if (closed) return;
    if (closing) { stopClosing(); return; }
    if (!ready) { refuseBeforeReady(`无法连接 ${provider.name}：${error.message}`); return; }
    closed = true; log(`[live] ${provider.name} socket error: ${error.message}`);
    onEvent({ kind: "ended", reason: `${provider.name} 中断了通话：${error.message}` });
  });
  socket.on("close", (code, reason) => {
    if (closed) return;
    if (closing) { stopClosing(); return; }
    if (!ready) { closed = true; rejectReady(new Error(`${provider.name} 在会话建立前关闭了连接（代码 ${code}）。`)); return; }
    closed = true;
    const textReason = reason.toString("utf8").trim();
    onEvent({ kind: "ended", reason: textReason || `${provider.name} 结束了通话（代码 ${code}）。` });
  });
  try {
    const handshake = await waitForOpen(socket, timeoutMs, () => refusal.current);
    if (!handshake.ok) {
      const reason = (await refusedReason(refusal, provider)) ?? connectReason(provider, handshake.reason);
      closed = true; try { socket.close(1000, "connect refused"); } catch { /* gone */ } throw new Error(reason);
    }
    opened = true;
  } catch (error) {
    closed = true; try { socket.close(1000, "connect failed"); } catch { /* gone */ }
    throw error instanceof Error ? error : new Error(String(error));
  }
  const timer = setTimeout(() => refuseBeforeReady(`${provider.name} 已连接，但 ${Math.round(timeoutMs / 1000)} 秒内没有完成 session.created → session.update → session.updated。`), timeoutMs);
  timer.unref();
  try { await readiness; } finally { clearTimeout(timer); }
  const live = (): boolean => opened && ready && !closed && !closing && socket.readyState === OPEN;
  return {
    provider, endpoint, model,
    sendPcm(pcm) { if (!live() || muted) return; const frame = qwenLiveAudioAppend(pcm); if (frame) socket.send(frame); },
    acknowledgePlayed() { /* Qwen-Live has no per-chunk playback receipt. */ },
    completeReply() { /* Qwen-Live has no whole-reply receipt. */ },
    interrupt() { /* Native protocol currently exposes no documented response.cancel on this wire. */ },
    commentary() { /* Delegation/commentary handled by apiserver/Responses mode; client tool bridge not enabled yet. */ },
    thinking() { /* not enabled in client-delegation MVP */ },
    cancelDelegation() { /* not enabled in client-delegation MVP */ },
    setMuted(next) { if (!live() || muted === next) return; socket.send(qwenLiveMuteFrame(next)); muted = next; },
    close(reason = "MengBot hung up") {
      if (closed || closing) return;
      if (!ready) { closed = true; try { socket.close(1000, reason.slice(0, 100)); } catch { /* gone */ } return; }
      closing = true; let finished = false;
      const finish = (): void => { if (finished) return; finished = true; clearTimeout(ackTimer); closed = true; closing = false; try { socket.close(1000, reason.slice(0, 100)); } catch { /* gone */ } };
      finishClose = finish;
      const ackTimer = setTimeout(() => { if (finishClose === finish) stopClosing(); }, QWEN_LIVE_CLOSE_ACK_MS); ackTimer.unref();
      try { socket.send(qwenLiveSessionClose()); } catch { stopClosing(); }
    },
  };
}

/**
 * 豆包 Doubao-Seed-Realtime-1.0 (protocol seed-realtime): audio plus optional camera JPEG frames on one JSON socket.
 * The standalone AV connector owns the wire; this adapter gives the call bridge the same DomesticSession surface as
 * Seeduplex. Video is declared in session.create only when camera mode was explicitly enabled for this call.
 */
async function openSeedRealtimeSession(
  config: DomesticSessionConfig,
  provider: DomesticLiveProvider,
  onEvent: (event: DomesticEvent) => void,
  deps: DomesticDeps,
): Promise<DomesticSession> {
  const MAX_TEXT = 16_000;
  const log = deps.log ?? (() => {});
  const gateway = config.gateway;
  let closed = false;
  let wasReady = false;
  let lastFailure: { message: string } | undefined;
  let userText = "";
  let assistantText = "";
  let assistantResponseId: string | undefined;
  let lastUser = "";
  let lastAssistant: string | undefined;
  const emitCaption = (role: "user" | "assistant", text: string, final?: boolean): void => {
    if (role === "user") { if (text === lastUser) return; lastUser = text; }
    else { if (text === lastAssistant) return; lastAssistant = text; }
    onEvent({ kind: "transcript", role, text, ...(final !== undefined ? { final } : {}) });
  };
  const resetAssistant = (nextId?: string): void => {
    assistantText = "";
    assistantResponseId = nextId;
    // Force even an empty caption through: the page uses it to drop the previous reply's running line.
    lastAssistant = undefined;
    emitCaption("assistant", "");
  };
  const handle = (event: DoubaoAvSessionEvent): void => {
    if (closed) return;
    switch (event.kind) {
      case "ready":
        wasReady = true;
        log(`[live] ${provider.name} session created${event.sessionId ? ` id=${event.sessionId.slice(0, 80)}` : ""}`);
        onEvent({ kind: "ready", session: event.sessionId, ...(event.videoDeclared ? { video: true } : {}) });
        return;
      case "audio":
        if (wasReady) onEvent({ kind: "audio", pcm: event.pcm });
        return;
      case "failure":
        lastFailure = { message: event.failure.message };
        log(`[live] ${provider.name} failed code=${event.failure.code} phase=${event.failure.phase}${event.failure.httpStatus ? ` http=${event.failure.httpStatus}` : ""}`);
        return;
      case "closed":
        if (event.info.requestedByClient) return;
        closed = true;
        if (wasReady) onEvent({ kind: "ended", reason: lastFailure?.message ?? `${provider.name} 已结束本次通话。` });
        return;
      case "transcript-start":
        if (event.role === "user") userText = "";
        else resetAssistant(assistantResponseId);
        return;
      case "transcript": {
        if (!wasReady) return;
        if (event.role === "user") {
          if (event.final) {
            if (event.text) { userText = event.text.slice(-MAX_TEXT); emitCaption("user", userText, true); }
          } else {
            userText = (userText + event.text).slice(-MAX_TEXT);
            emitCaption("user", userText, false);
          }
          return;
        }
        if (event.final) {
          if (event.text) { assistantText = event.text.slice(-MAX_TEXT); emitCaption("assistant", assistantText, true); }
          return;
        }
        if (event.responseId && assistantResponseId && event.responseId !== assistantResponseId) resetAssistant(event.responseId);
        else if (event.responseId && !assistantResponseId) assistantResponseId = event.responseId;
        assistantText = (assistantText + event.text).slice(-MAX_TEXT);
        emitCaption("assistant", assistantText, false);
        return;
      }
      case "response-created":
        // A new response id starts a fresh assistant caption; the first id only becomes current.
        if (event.responseId && assistantResponseId && event.responseId !== assistantResponseId) resetAssistant(event.responseId);
        else if (event.responseId && !assistantResponseId) assistantResponseId = event.responseId;
        return;
      case "response-canceled":
        if (wasReady) onEvent({ kind: "interrupted", reason: "provider" });
        return;
      case "ignored":
      case "response-done":
      case "output-audio-started":
      case "output-audio-done":
        return;
    }
  };
  const endpoint = domesticEndpoint(config, provider);
  const model = domesticModel(config, provider);
  let av: DoubaoAvSession;
  try {
    av = new DoubaoAvSession({
      // MengBot aggregate uses the gateway Bearer token; a vendor-direct session would use its own speech key as X-Api-Key.
      auth: gateway ? { kind: "mengbot", key: config.key } : { kind: "volcengine", key: config.key },
      endpoint, model,
      voice: seeduplexVoice(config.voice),
      ...(config.instructions ? { instructions: config.instructions } : {}),
      video: config.video === true,
      connect: (url, headers) => deps.connect ? deps.connect(url, headers) as unknown as DoubaoAvSocket : defaultDoubaoAvConnect(url, headers),
      ...(deps.handshakeTimeoutMs !== undefined ? { connectTimeoutMs: deps.handshakeTimeoutMs, createTimeoutMs: deps.handshakeTimeoutMs } : {}),
      onEvent: handle,
    });
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : String(error));
  }
  const outcome = await av.whenReady;
  if (!outcome.ok) {
    closed = true;
    throw new Error(`${provider.name}：${outcome.failure.message}`);
  }
  return {
    provider, endpoint, model, video: config.video === true,
    sendPcm(pcm) {
      if (closed) return;
      // The AV connector validates length/format and never queues or retries audio.
      av.sendAudio(pcm);
    },
    acknowledgePlayed() { /* Realtime AV has no per-chunk playback receipt. */ },
    completeReply() { /* Playback state follows response events, never ASR receipts. */ },
    interrupt() { if (!closed) av.interrupt(); },
    commentary() { /* Native AV model speaks for itself; no bot delegation frames. */ },
    thinking() { /* Native AV model speaks for itself. */ },
    cancelDelegation() { /* No bot delegation on this line. */ },
    setMuted(muted) { if (!closed) av.setAudioMuted(muted); },
    sendVideoFrame(jpeg) { return !closed && av.sendVideoFrame(jpeg) === "sent"; },
    setVideoGate(enabled) { return !closed && av.setVideoGate(enabled); },
    close() {
      if (closed) return;
      closed = true;
      void av.close();
    },
  };
}

/** Whether this provider's address, model and key actually open a session: what the settings "Test" button asks. */
export async function probeDomesticSession(config: DomesticSessionConfig, deps: DomesticDeps & { timeoutMs?: number } = {}): Promise<{ ok: true; latencyMs: number; provider: string } | { ok: false; reason: string }> {
  const problem = domesticAddressProblem(config);
  if (problem) return { ok: false, reason: problem };
  const startedAt = Date.now();
  const timeoutMs = deps.timeoutMs ?? 8_000;
  const provider = domesticEffectiveProvider(config);
  if (!provider) return { ok: false, reason: "That is not one of the China-hosted Live providers." };
  if (provider.protocol === "seed-realtime") {
    // Prove the gateway/direct AV relay accepts session.create; no camera is opened and no frame is sent by a probe.
    try {
      const timeoutMs = deps.timeoutMs ?? 8_000;
      const av = new DoubaoAvSession({
        auth: config.gateway ? { kind: "mengbot", key: config.key } : { kind: "volcengine", key: config.key },
        endpoint: domesticEndpoint(config, provider), model: domesticModel(config, provider),
        voice: seeduplexVoice(config.voice), video: config.video === true,
        connect: (url, headers) => deps.connect ? deps.connect(url, headers) as unknown as DoubaoAvSocket : defaultDoubaoAvConnect(url, headers),
        connectTimeoutMs: timeoutMs, createTimeoutMs: timeoutMs, closeGraceMs: 300,
        onEvent: () => {},
      });
      const outcome = await av.whenReady;
      if (!outcome.ok) return { ok: false, reason: outcome.failure.message };
      void av.close();
      return { ok: true, latencyMs: Date.now() - startedAt, provider: provider.name };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }
  if (provider.protocol === "seeduplex") {
    // The probe must prove a real session was created, not just that a WebSocket opened. No greeting is spoken.
    try {
      // A probe only proves a session can be created: no greeting, no history injection and no tools are sent.
      const session = await openSeeduplexSession({ ...config, greeting: undefined, history: undefined, tools: undefined, instructions: undefined }, provider, () => {}, deps, timeoutMs);
      session.close("probe done");
      return { ok: true, latencyMs: Date.now() - startedAt, provider: provider.name };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }
  const connect = deps.connect ?? defaultConnect;
  let socket: DomesticSocket;
  try {
    socket = connect(domesticUrl(config), domesticHeaders(config));
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  const refusal = watchRefusal(socket, provider, () => {});
  try {
    // Armed before the handshake so an answer that arrives immediately is not missed.
    const ready = waitForReady(socket, provider.protocol, timeoutMs);
    const opened = await waitForOpen(socket, timeoutMs, () => refusal.current);
    if (!opened.ok) return { ok: false, reason: (await refusedReason(refusal, provider)) ?? connectReason(provider, opened.reason) };
    socket.send(domesticOpeningFrame(config));
    const answer = await ready;
    if (!answer.ok) return answer;
    return { ok: true, latencyMs: Date.now() - startedAt, provider: provider.name };
  } finally {
    try { socket.close(1000, "probe done"); } catch { /* already gone */ }
  }
}

/** A handshake the vendor's own auth refused is the key's fault, not the network's, so say so. */
function connectReason(provider: DomesticLiveProvider, reason: string): string {
  return /\b(401|403)\b/.test(reason)
    ? `${provider.name} refused the connection (HTTP ${/\b(401|403)\b/.exec(reason)![1]}). Check the key in the vendor's console.`
    : reason;
}

function waitForOpen(socket: DomesticSocket, timeoutMs: number, refused?: () => unknown): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (socket.readyState === OPEN) return Promise.resolve({ ok: true });
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { ok: true } | { ok: false; reason: string }): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false, reason: "The provider did not answer in time. Check the address and the network." }), timeoutMs);
    timer.unref();
    socket.on("open", () => finish({ ok: true }));
    socket.on("error", (error) => finish({ ok: false, reason: `Could not reach the provider: ${error.message}` }));
    if (refused) {
      // ws reports a non-101 handshake only as unexpected-response; waiting for a later close would stall the notice.
      (socket as unknown as { on: (event: string, listener: () => void) => void }).on("unexpected-response", () => finish({ ok: false, reason: "handshake refused" }));
    }
  });
}

function waitForReady(socket: DomesticSocket, protocol: DomesticLiveProvider["protocol"], timeoutMs: number): Promise<{ ok: true } | { ok: false; reason: string }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, reason: "The provider took the connection but never started the session (no session_attached / session.updated)." }), Math.max(1_000, timeoutMs));
    timer.unref();
    socket.on("message", (data, isBinary) => {
      if (isBinary) return;
      const event = readDomesticEvent(protocol, typeof data === "string" ? data : String(data));
      if (!event) return;
      if (event.kind === "ready" || event.kind === "audio" || event.kind === "transcript") { clearTimeout(timer); resolve({ ok: true }); }
      if (event.kind === "warning" && (event.code === "provider_error" || event.code === "session_closing")) {
        clearTimeout(timer);
        resolve({ ok: false, reason: event.reason });
      }
      if (event.kind === "ended") { clearTimeout(timer); resolve({ ok: false, reason: event.reason }); }
    });
    socket.on("error", (error) => { clearTimeout(timer); resolve({ ok: false, reason: error.message }); });
  });
}

/** The real socket: one per session, with the key in the handshake header and no relay through our servers. */
function defaultConnect(url: string, headers: Record<string, string>): DomesticSocket {
  return new WebSocket(url, { headers, perMessageDeflate: false }) as unknown as DomesticSocket;
}

/** Every provider this build can open a session with. */
export function domesticProviders(): readonly DomesticLiveProvider[] {
  return DOMESTIC_LIVE_PROVIDERS;
}
