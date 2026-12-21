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
import {
  SEEDUPLEX_CLOSE_ACK_MS, readSeeduplexEvent, seeduplexAudioAppend, seeduplexCancel,
  seeduplexGreetingCommit, seeduplexMuteFrame, seeduplexSessionClose, seeduplexSessionCreate, type SeeduplexEvent,
} from "./live-seeduplex.ts";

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
  | { kind: "transcript"; role: "user" | "assistant"; text: string }
  | { kind: "interrupted" }
  | { kind: "ended"; reason: string };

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
  interrupt(playedMs?: number): void;
  /** A progress line for the bot's work, said by the voice while it waits. */
  commentary(text: string, delegationId?: string, status?: "completed" | "in_progress" | "failed"): void;
  /** What the bot appended before it answered; the voice does not read it. */
  thinking(text: string, delegationId?: string): void;
  /** The bot's answer is not coming: let the voice continue without it. */
  cancelDelegation(delegationId: string, reason?: string): void;
  /** Microphone paused/resumed. Other protocols only see missing/returning frames; Seeduplex also needs its mute/unmute commits. */
  setMuted?(muted: boolean): void;
  close(reason?: string): void;
}

export interface DomesticDeps {
  /** Opens the socket; a test passes a fake one. */
  connect?: (url: string, headers: Record<string, string>) => DomesticSocket;
  log?: (line: string) => void;
}

const OPEN = 1;
const DEFAULT_TIMEOUT_MS = 12_000;

export function domesticEndpoint(config: DomesticSessionConfig, provider = domesticLiveProvider(config.provider)): string {
  // A native protocol is pinned to the vendor contract it was written for.
  if (provider?.protocol === "seeduplex") return provider.endpoint;
  return (config.endpoint?.trim() || provider?.endpoint || "").trim();
}

export function domesticModel(config: DomesticSessionConfig, provider = domesticLiveProvider(config.provider)): string {
  if (provider?.protocol === "seeduplex") return provider.model;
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
  if (provider.protocol === "seeduplex" && (url.toString() !== provider.endpoint || url.search || url.hash)) return `${provider.name} uses its published Seeduplex address only.`;
  if (!domesticModel(config, provider)) return `Fill in ${provider.name}'s model id in Settings → API keys → Voice and calls.`;
  if (!config.key.trim()) return `Add ${provider.name}'s key in Settings → API keys → Voice and calls.`;
  return null;
}

/** The query string a session is opened with: the model every protocol needs. */
export function domesticUrl(config: DomesticSessionConfig): string {
  const provider = domesticLiveProvider(config.provider)!;
  const address = domesticEndpoint(config, provider);
  // Seeduplex takes the model inside session.create: no ?model= query, no key in the URL.
  if (provider.protocol === "seeduplex") return address;
  const model = domesticModel(config, provider);
  const url = new URL(address);
  if (model && !url.searchParams.has("model")) url.searchParams.set("model", model);
  return url.toString();
}

export function domesticHeaders(config: DomesticSessionConfig): Record<string, string> {
  if (domesticLiveProvider(config.provider)?.protocol === "seeduplex") return { "X-Api-Key": config.key.trim() };
  return { authorization: `Bearer ${config.key.trim()}` };
}

/** The first frame each protocol sends: MOSS asks to attach a session, OpenAI-compatible vendors take a session.update.
 * MOSS takes the model in the address's query string, so its frame carries only the action. */
export function domesticOpeningFrame(config: DomesticSessionConfig): string {
  const provider = domesticLiveProvider(config.provider)!;
  const voice = config.voice?.trim();
  if (provider.protocol === "moss") {
    return JSON.stringify({
      action: "attach_session",
      session_id: null,
      // The bot does the thinking: the voice asks for it, and speaks what comes back.
      ...(config.delegation ? { delegation: { type: "client" } } : {}),
    });
  }
  if (provider.protocol === "seeduplex") {
    return JSON.stringify(seeduplexSessionCreate({ voice, ...(config.instructions?.trim() ? { instructions: config.instructions } : {}) }));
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
  // Seeduplex is a different wire protocol, not an OpenAI-compatible dialect: it has its own session lifecycle.
  if (provider.protocol === "seeduplex") return openSeeduplexSession(config, provider, onEvent, deps);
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
  const emitCaption = (role: "user" | "assistant", text: string): void => {
    if (role === "user") { if (text === lastUser) return; lastUser = text; }
    else { if (text === lastAssistant) return; lastAssistant = text; }
    onEvent({ kind: "transcript", role, text });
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
            if (event.text) { userText = event.text.slice(-MAX_TEXT); emitCaption("user", userText); }
          } else {
            userText = (userText + event.text).slice(-MAX_TEXT);
            emitCaption("user", userText);
          }
        } else if (event.final) {
          if (event.text) { assistantText = event.text.slice(-MAX_TEXT); emitCaption("assistant", assistantText); }
        } else {
          if (event.responseId && assistantResponseId && event.responseId !== assistantResponseId) resetAssistant(event.responseId);
          else if (event.responseId && !assistantResponseId) assistantResponseId = event.responseId;
          assistantText = (assistantText + event.text).slice(-MAX_TEXT);
          emitCaption("assistant", assistantText);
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
    refuseBeforeReady(`${provider.name} 已连接，但 ${Math.round(timeoutMs / 1000)} 秒内没有返回 session.created。请检查该语音 API Key 对应的应用是否已开通 Seeduplex，以及网络是否能收到下行消息。`);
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

/** Whether this provider's address, model and key actually open a session: what the settings "Test" button asks. */
export async function probeDomesticSession(config: DomesticSessionConfig, deps: DomesticDeps & { timeoutMs?: number } = {}): Promise<{ ok: true; latencyMs: number; provider: string } | { ok: false; reason: string }> {
  const problem = domesticAddressProblem(config);
  if (problem) return { ok: false, reason: problem };
  const startedAt = Date.now();
  const timeoutMs = deps.timeoutMs ?? 8_000;
  const provider = domesticLiveProvider(config.provider)!;
  if (provider.protocol === "seeduplex") {
    // The probe must prove a real session was created, not just that a WebSocket opened. No greeting is spoken.
    try {
      const session = await openSeeduplexSession({ ...config, greeting: undefined }, provider, () => {}, deps, timeoutMs);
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
