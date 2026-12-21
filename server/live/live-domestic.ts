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
import { WebSocket } from "ws";
import { DOMESTIC_LIVE_PROVIDERS, domesticLiveProvider, isDoubaoLiveProtocol, type DomesticLiveProvider, type DomesticLiveProviderId } from "../../shared/live-providers.ts";
import type { LiveRefusalCategory } from "./live-contract.ts";
import { LiveHandshakeError, waitForHandshake } from "./live-handshake.ts";
import { doubaoAudioFrame, doubaoCloseFrame, doubaoHeaders, doubaoOpeningFrame, doubaoUrl, openDoubaoSession, readDoubaoEvent } from "./doubao-realtime.ts";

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
  | { kind: "ready"; session: string }
  | { kind: "delegation"; delegation: DomesticDelegation }
  | { kind: "audio"; pcm: Buffer; context?: { runId?: string; turnId?: string; chunkId?: string } }
  /** `incremental` is only produced by the low-level Doubao reader; the session emits cumulative caption text. */
  | { kind: "transcript"; role: "user" | "assistant"; text: string; incremental?: boolean }
  /** Realtime: the server opened a reply (SPEAKING). */
  | { kind: "speaking" }
  /** Realtime: response.done / response.canceled returned the turn to LISTENING. */
  | { kind: "listening" }
  | { kind: "interrupted" }
  | { kind: "ended"; reason: string };

export interface DomesticSession {
  readonly provider: DomesticLiveProvider;
  readonly endpoint: string;
  readonly model: string;
  /** Microphone audio to send: mono PCM S16LE at `provider.inputRate`. */
  sendPcm(pcm: Buffer): void;
  /** Camera uplink (Doubao Realtime only): one JPEG frame (<= 100 KB). Returns false when the protocol or session cannot take it. */
  sendVideoFrame(jpeg: Buffer): boolean;
  /** The reply audio that just finished playing, so the vendor can free it. */
  acknowledgePlayed(context: DomesticAudioContext): void;
  /** The whole reply finished playing: the receipt that ends it. */
  completeReply(context: DomesticAudioContext): void;
  /** The person interrupted: stop the reply in flight, saying how much of the current chunk was heard. */
  interrupt(playedMs?: number): void;
  /** A progress line for the bot's work, said by the voice while it waits. */
  commentary(text: string, delegationId?: string, status?: "completed" | "in_progress" | "failed"): void;
  /** What the bot appended before it answered; the voice does not read it. */
  thinking(text: string, delegationId?: string): void;
  /** The bot's answer is not coming: let the voice continue without it. */
  cancelDelegation(delegationId: string, reason?: string): void;
  close(reason?: string): void;
}

export interface DomesticDeps {
  /** Opens the socket; a test passes a fake one. */
  connect?: (url: string, headers: Record<string, string>) => DomesticSocket;
  log?: (line: string) => void;
  /** Clock for camera frame spacing; a test passes a fake one. */
  now?: () => number;
  /** Override the camera frame gap for tests; values below 500 ms are clamped to the official 2 FPS ceiling. */
  minVideoIntervalMs?: number;
  /** How long session.close waits for session.closed before the socket is closed anyway. */
  closeTimeoutMs?: number;
}

const OPEN = 1;
const DEFAULT_TIMEOUT_MS = 12_000;

export function domesticEndpoint(config: DomesticSessionConfig, provider = domesticLiveProvider(config.provider)): string {
  return (config.endpoint?.trim() || provider?.endpoint || "").trim();
}

export function domesticModel(config: DomesticSessionConfig, provider = domesticLiveProvider(config.provider)): string {
  return (config.model?.trim() || provider?.model || "").trim();
}

/** The address the key may be sent to: the saved one, or the vendor's published default. */
export function domesticAddressProblem(config: DomesticSessionConfig): string | null {
  const provider = domesticLiveProvider(config.provider);
  if (!provider) return "That is not one of the China-hosted Live providers.";
  if (provider.unavailable) return provider.unavailable;
  const endpoint = domesticEndpoint(config, provider);
  if (!endpoint) return `Fill in ${provider.name}'s WebSocket address in Settings → API keys → Voice and calls.`;
  let url: URL;
  try { url = new URL(endpoint); } catch { return `${provider.name}'s address is not a URL.`; }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "wss:" && !(url.protocol === "ws:" && loopback)) return `${provider.name}'s address must start with wss://.`;
  if (url.username || url.password) return `${provider.name}'s address must not carry a username or password.`;
  if (!domesticModel(config, provider)) return `Fill in ${provider.name}'s model id in Settings → API keys → Voice and calls.`;
  if (!config.key.trim()) return `Add ${provider.name}'s key in Settings → API keys → Voice and calls.`;
  return null;
}

/** The query string a session is opened with: the model every protocol needs. */
export function domesticUrl(config: DomesticSessionConfig): string {
  const provider = domesticLiveProvider(config.provider)!;
  // Doubao's official JSON protocols carry the model in session.create instead of a query parameter.
  if (isDoubaoLiveProtocol(provider.protocol)) return doubaoUrl(config);
  const address = domesticEndpoint(config, provider);
  const model = domesticModel(config, provider);
  const url = new URL(address);
  if (model && !url.searchParams.has("model")) url.searchParams.set("model", model);
  return url.toString();
}

export function domesticHeaders(config: DomesticSessionConfig): Record<string, string> {
  const provider = domesticLiveProvider(config.provider);
  if (provider && isDoubaoLiveProtocol(provider.protocol)) return doubaoHeaders(config);
  return { authorization: `Bearer ${config.key.trim()}` };
}

/** The first frame each protocol sends: MOSS asks to attach a session, OpenAI-compatible vendors take a session.update.
 * MOSS takes the model in the address's query string, so its frame carries only the action. */
export function domesticOpeningFrame(config: DomesticSessionConfig): string {
  const provider = domesticLiveProvider(config.provider)!;
  if (isDoubaoLiveProtocol(provider.protocol)) return doubaoOpeningFrame(config);
  const voice = config.voice?.trim();
  if (provider.protocol === "moss") {
    return JSON.stringify({
      action: "attach_session",
      session_id: null,
      // The bot does the thinking: the voice asks for it, and speaks what comes back.
      ...(config.delegation ? { delegation: { type: "client" } } : {}),
    });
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
  if (isDoubaoLiveProtocol(protocol)) return doubaoAudioFrame(pcm);
  return protocol === "moss" ? pcm : JSON.stringify({ type: "input_audio_buffer.append", audio: pcm.toString("base64") });
}

/** A reply's identifiers, as the vendor hands them out and asks for them back. */
export interface DomesticAudioContext {
  runId?: string;
  turnId?: string;
  chunkId?: string;
}

/** MOSS needs telling what was heard: one chunk, or the whole reply once its last chunk played.
 * The OpenAI event stream keeps that itself, so it is a no-op there. */
export function domesticAckFrame(protocol: DomesticLiveProvider["protocol"], context: DomesticAudioContext): string | null {
  if (protocol !== "moss") return null;
  const run_id = context.runId ?? "";
  const turn_id = context.turnId ?? "";
  return context.chunkId
    ? JSON.stringify({ action: "playback.chunk.completed", run_id, turn_id, chunk_id: context.chunkId })
    : JSON.stringify({ action: "playback.completed", run_id, turn_id });
}

export function domesticInterruptFrame(
  protocol: DomesticLiveProvider["protocol"],
  context: DomesticAudioContext & { playedMs?: number } = {},
): string {
  // Doubao: the current official demo deprecates client-sent response.cancel; the server sends response.canceled.
  if (isDoubaoLiveProtocol(protocol)) return "";
  if (protocol !== "moss") return JSON.stringify({ type: "response.cancel" });
  return JSON.stringify({
    action: "playback.stopped",
    run_id: context.runId ?? "",
    turn_id: context.turnId ?? "",
    played_audio_ms: Math.max(0, Math.round(context.playedMs ?? 0)),
  });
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
  if (isDoubaoLiveProtocol(protocol)) return readDoubaoEvent(raw);
  if (typeof raw !== "string") return null;
  let event: Record<string, unknown>;
  try { event = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  if (!isRecord(event)) return null;
  const type = typeof event.type === "string" ? event.type : "";
  if (protocol === "moss") {
    const { action, data } = mossAction(event);
    if (action === "session_attached") return { kind: "ready", session: typeof data.session_id === "string" ? data.session_id : "" };
    // session.updated carries an error string, empty when the configuration took.
    if (action === "session.updated") {
      const error = typeof data.error === "string" ? data.error.trim() : "";
      return error ? { kind: "ended", reason: error } : { kind: "ready", session: "" };
    }
    // response.audio.stop ends playback now; response.interrupted ends the reply itself. Both stop the speaker.
    if (action === "response.audio.stop" || action === "response.interrupted") return { kind: "interrupted" };
    if (action === "session.closing") {
      const reason = typeof data.reason === "string" ? data.reason.trim() : "";
      return reason ? { kind: "ended", reason } : null;
    }
    if (action === "input.transcript.updated" || action === "input.transcript.done" || action === "input.transcript.revised") {
      const text = mossText(data);
      return text ? { kind: "transcript", role: "user", text } : null;
    }
    if (action === "output.transcript.updated" || action === "output.transcript.done") {
      const text = mossText(data);
      return text ? { kind: "transcript", role: "assistant", text } : null;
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
    if (action === "error") return { kind: "ended", reason: mossErrorText(data) };
    // response.audio.context belongs to the next binary frame, not to an event of its own.
    return null;
  }
  if (type === "session.updated" || type === "session.created") {
    const session = event.session as { id?: unknown } | undefined;
    return { kind: "ready", session: typeof session?.id === "string" ? session.id : "" };
  }
  if (type === "response.audio.delta" && typeof event.delta === "string") {
    return { kind: "audio", pcm: Buffer.from(event.delta, "base64"), context: readContext(event) };
  }
  if (type === "response.audio_transcript.delta" && typeof event.delta === "string") return { kind: "transcript", role: "assistant", text: event.delta };
  if (type === "conversation.item.input_audio_transcription.completed" && typeof event.transcript === "string") return { kind: "transcript", role: "user", text: event.transcript };
  if (type === "input_audio_buffer.speech_started") return { kind: "interrupted" };
  if (type === "error") return { kind: "ended", reason: domesticErrorText(event) };
  return null;
}

function contextOf(source: unknown): DomesticAudioContext | undefined {
  if (!isRecord(source)) return undefined;
  const context: DomesticAudioContext = {
    ...(typeof source.run_id === "string" ? { runId: source.run_id } : {}),
    ...(typeof source.turn_id === "string" ? { turnId: source.turn_id } : {}),
    ...(typeof source.chunk_id === "string" ? { chunkId: source.chunk_id } : {}),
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

function domesticErrorText(event: Record<string, unknown>): string {
  const error = event.error;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  if (typeof event.message === "string" && event.message.trim()) return event.message.trim();
  return "The provider ended the session.";
}

/** Opens a session and hands the app its audio and events. Rejects with words for the person when the vendor refuses. */
export async function openDomesticSession(
  config: DomesticSessionConfig,
  onEvent: (event: DomesticEvent) => void,
  deps: DomesticDeps = {},
): Promise<DomesticSession> {
  const provider = domesticLiveProvider(config.provider);
  if (!provider) throw new Error("That is not one of the China-hosted Live providers.");
  const problem = domesticAddressProblem(config);
  if (problem) throw new Error(problem);
  // The two Doubao products have their own official JSON driver; MOSS and OpenAI-style stay on the paths below.
  if (isDoubaoLiveProtocol(provider.protocol)) return openDoubaoSession(config, onEvent, deps);
  const connect = deps.connect ?? defaultConnect;
  const log = deps.log ?? (() => {});
  const socket = connect(domesticUrl(config), domesticHeaders(config));
  // A refused handshake arrives as a non-101 HTTP response. Read a bounded body, classify it (gateway
  // session limit vs gateway busy vs upstream 429 vs auth), and reject immediately instead of timing out.
  const opened = await waitForHandshake(socket, DEFAULT_TIMEOUT_MS);
  if (!opened.ok) {
    try { socket.close(1000, "connect refused"); } catch { /* already gone */ }
    if (opened.diagnosis && opened.refusal) throw new LiveHandshakeError(opened.diagnosis, opened.refusal);
    throw new Error(connectReason(provider, opened.reason));
  }
  let closed = false;
  // MOSS names each audio chunk's run, turn and chunk before it sends it, and asks for them back in the receipts.
  let heard: DomesticAudioContext | undefined;
  let next: DomesticAudioContext | undefined;
  let microphone = false;
  socket.on("message", (data, isBinary) => {
    if (isBinary) {
      const pcm = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      onEvent({ kind: "audio", pcm, ...(next ? { context: next } : {}) });
      next = undefined;
      return;
    }
    const raw = typeof data === "string" ? data : String(data);
    if (provider.protocol === "moss") {
      const context = mossAudioContext(raw);
      if (context) { next = context; heard = context; return; }
    }
    const event = readDomesticEvent(provider.protocol, raw);
    if (!event) return;
    // MOSS takes the microphone switch and the session's instructions only once the session is attached.
    if (provider.protocol === "moss" && event.kind === "ready" && !microphone) {
      microphone = true;
      // Our gateway relays MOSS: pick the offered voice (warm female by default) before anyone speaks.
      if (provider.id === "mengbot") {
        const asked = config.voice?.trim() ?? "";
        // An offered voice or a MOSS voice id (uuid) chosen by the person; anything else falls back to the warm default.
        const chosen = provider.voices.some((option) => option.id === asked) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(asked) ? asked : provider.voices[0]?.id;
        if (chosen) socket.send(domesticVoiceFrame(chosen));
      }
      const instructions = config.instructions?.trim();
      if (instructions) socket.send(domesticInstructionsFrame(instructions));
      // The assistant greets first: the app asks the voice to read our opening line aloud, nobody has spoken yet.
      const greeting = config.greeting?.trim();
      if (greeting) socket.send(domesticGreetingFrame(greeting));
      socket.send(domesticMicFrame(true));
    }
    onEvent(event);
  });
  socket.on("error", (error) => {
    if (closed) return;
    closed = true;
    log(`[live] ${provider.name} socket error: ${error.message}`);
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
    sendVideoFrame() { return false; },
    acknowledgePlayed(context) {
      // A receipt the page sends without the vendor's ids still names the chunk that just played.
      const frame = domesticAckFrame(provider.protocol, { ...heard, ...context });
      if (!frame || closed || socket.readyState !== OPEN) return;
      socket.send(frame);
    },
    completeReply(context) {
      // No chunk id: the reply's own receipt, sent once its last chunk has played.
      const frame = domesticAckFrame(provider.protocol, { ...heard, ...context, chunkId: undefined });
      if (!frame || closed || socket.readyState !== OPEN) return;
      socket.send(frame);
    },
    interrupt(playedMs = 0) {
      if (closed || socket.readyState !== OPEN) return;
      socket.send(domesticInterruptFrame(provider.protocol, { ...heard, playedMs }));
    },
    commentary(text, delegationId, status = "completed") {
      if (provider.protocol !== "moss" || closed || socket.readyState !== OPEN) return;
      const content = text.trim().slice(0, 2_000);
      if (!content) return;
      socket.send(JSON.stringify({
        action: "session.commentary.append", content, status,
        ...(delegationId ? { delegation_id: delegationId } : {}),
      }));
    },
    thinking(text, delegationId) {
      if (provider.protocol !== "moss" || closed || socket.readyState !== OPEN) return;
      const content = text.trim().slice(0, 2_000);
      if (!content) return;
      socket.send(JSON.stringify({
        action: "session.thinking.append", content,
        ...(delegationId ? { delegation_id: delegationId } : {}),
      }));
    },
    cancelDelegation(delegationId, reason) {
      if (provider.protocol !== "moss" || closed || socket.readyState !== OPEN) return;
      socket.send(JSON.stringify({
        action: "session.delegation.cancel", delegation_id: delegationId,
        ...(reason?.trim() ? { reason: reason.trim().slice(0, 200) } : {}),
      }));
    },
    close(reason = "MengBot hung up") {
      if (closed) return;
      closed = true;
      // MOSS ends a session by closing the socket; an unknown action would come back as an error first.
      if (provider.protocol !== "moss") {
        try { socket.send(JSON.stringify({ type: "close" })); } catch { /* already gone */ }
      }
      try { socket.close(1000, reason); } catch { /* already gone */ }
    },
  };
}

/** The settings "Test" button's answer. A refused handshake carries its structured diagnosis alongside the words. */
export type DomesticProbeResult =
  | { ok: true; latencyMs: number; provider: string }
  | { ok: false; reason: string; category?: LiveRefusalCategory; status?: number; code?: string; retryAfter?: number; source?: "gateway" | "upstream" };

/** Whether this provider's address, model and key actually open a session: what the settings "Test" button asks. */
export async function probeDomesticSession(config: DomesticSessionConfig, deps: DomesticDeps & { timeoutMs?: number } = {}): Promise<DomesticProbeResult> {
  const problem = domesticAddressProblem(config);
  if (problem) return { ok: false, reason: problem };
  const startedAt = Date.now();
  const timeoutMs = deps.timeoutMs ?? 8_000;
  const connect = deps.connect ?? defaultConnect;
  let socket: DomesticSocket;
  try {
    socket = connect(domesticUrl(config), domesticHeaders(config));
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  const provider = domesticLiveProvider(config.provider)!;
  try {
    // Armed before the handshake so an answer that arrives immediately is not missed.
    const ready = waitForReady(socket, provider.protocol, timeoutMs);
    // Registers unexpected-response before the handshake: a 429/5xx/auth refusal returns at once and classified.
    const opened = await waitForHandshake(socket, timeoutMs);
    if (!opened.ok) {
      const diagnosis = opened.diagnosis;
      if (!diagnosis) return { ok: false, reason: connectReason(provider, opened.reason) };
      return {
        ok: false, reason: diagnosis.text, category: diagnosis.category, status: diagnosis.status, source: diagnosis.source,
        ...(diagnosis.code ? { code: diagnosis.code } : {}), ...(diagnosis.retryAfter !== undefined ? { retryAfter: diagnosis.retryAfter } : {}),
      };
    }
    socket.send(domesticOpeningFrame(config));
    const answer = await ready;
    if (!answer.ok) return answer;
    return { ok: true, latencyMs: Date.now() - startedAt, provider: provider.name };
  } finally {
    // Nimble close for the JSON products: a polite session.close before the socket goes away.
    if (isDoubaoLiveProtocol(provider.protocol) && socket.readyState === OPEN) {
      try { socket.send(doubaoCloseFrame("event_probe_close")); } catch { /* already gone */ }
    }
    try { socket.close(1000, "probe done"); } catch { /* already gone */ }
  }
}

/** A handshake the vendor's own auth refused is the key's fault, not the network's, so say so. */
function connectReason(provider: DomesticLiveProvider, reason: string): string {
  return /\b(401|403)\b/.test(reason)
    ? `${provider.name} refused the connection (HTTP ${/\b(401|403)\b/.exec(reason)![1]}). Check the key in the vendor's console.`
    : reason;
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
