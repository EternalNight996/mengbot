/**
 * Server-side transport for the opt-in Doubao Realtime AV channel (wire model 1.3.0.0).
 *
 * The MengBot aggregate reaches it through server/live/live-domestic.ts with gateway endpoint + Bearer auth; vendor-direct
 * callers keep the default official endpoint + X-Api-Key. The credential stays in this process; no payload, Base64,
 * PCM or key is logged. Audio/video uplink is JSON text only. open != ready: nothing but session.create is sent until
 * session.created carries a non-empty session id.
 *
 * @example
 * const av = new DoubaoAvSession({ auth: { kind: "mengbot", key: gatewayToken }, endpoint: relayUrl, model: "1.3.0.0", video: true, voice, onEvent });
 * const outcome = await av.whenReady;
 * if (outcome.ok) av.sendAudio(pcm20ms);
 * await av.close();
 */
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import WebSocket from "ws";
import {
  DOUBAO_AV_AUDIO_CHUNK_BYTES, DOUBAO_AV_ENDPOINT, DOUBAO_AV_INPUT_RATE, DOUBAO_AV_JPEG_BUDGET_BYTES,
  DOUBAO_AV_MODEL, DOUBAO_AV_OUTPUT_RATE, DoubaoAvWireError, doubaoAvAudioAppend, doubaoAvImageAppend,
  doubaoAvMuteInput, doubaoAvResponseCancel, doubaoAvSessionClose, doubaoAvSessionCreate, doubaoAvToolResultsFrame,
  isValidDoubaoAvJpeg, readDoubaoAvEvent, type DoubaoAvToolCall, type DoubaoAvToolResult,
} from "../../shared/doubao-realtime-wire.ts";
import { parseRetryAfter, sanitizeUpstreamDetail } from "./live-contract.ts";

export const DOUBAO_AV_DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
export const DOUBAO_AV_DEFAULT_CREATE_TIMEOUT_MS = 15_000;
export const DOUBAO_AV_DEFAULT_CLOSE_GRACE_MS = 3_000;
/** Local pacing constants, deliberately stricter than trusting the camera/UI. */
export const DOUBAO_AV_VIDEO_MIN_INTERVAL_MS = 500;
export const DOUBAO_AV_VIDEO_WINDOW_MS = 1_000;
export const DOUBAO_AV_VIDEO_MAX_PER_WINDOW = 2;
export const DOUBAO_AV_DEFAULT_MAX_VIDEO_BUFFERED_BYTES = 64 * 1024;
export const DOUBAO_AV_DEFAULT_MAX_AUDIO_BUFFERED_BYTES = 64 * 1024;
const MAX_JPEG_BUDGET_BYTES = 512 * 1024;
const MAX_DOWNLINK_TEXT_CHARS = 512 * 1024;

/** Minimal structural socket; the default adapter is node `ws`, tests inject an in-memory fake. */
export interface DoubaoAvSocket {
  readonly bufferedAmount?: number;
  send(data: string, callback?: (error?: Error) => void): void;
  close(code?: number, reason?: string): void;
  on(event: string, listener: (...args: never[]) => void): unknown;
}
export interface DoubaoAvRefusalResponse {
  statusCode?: number;
  headers?: Record<string, string | string[] | undefined>;
  resume?: () => void;
}
export type DoubaoAvConnect = (url: string, headers: Record<string, string>) => DoubaoAvSocket;

/** Default production connector: official WSS endpoint, API key only in the server-side header. */
export function defaultDoubaoAvConnect(url: string, headers: Record<string, string>): DoubaoAvSocket {
  return new WebSocket(url, { headers, perMessageDeflate: false }) as unknown as DoubaoAvSocket;
}

export type DoubaoAvState = "connecting" | "creating" | "ready" | "closing" | "closed";
export type DoubaoAvPhase = "connect" | "create" | "ready" | "closing";
export type DoubaoAvFailureCode =
  | "config_invalid" | "cancelled" | "connect_timeout" | "create_timeout" | "handshake_refused"
  | "transport_error" | "transport_closed" | "send_failed" | "protocol_error" | "upstream_error";
export interface DoubaoAvFailure {
  code: DoubaoAvFailureCode;
  message: string;
  phase: DoubaoAvPhase;
  retryable: boolean;
  /** Numeric HTTP status of a refused WebSocket upgrade, when one was observed. */
  httpStatus?: number;
  /** Only present when the upstream supplied a parseable Retry-After header. */
  retryAfterSeconds?: number;
  /** Whitelisted token from the upstream error event, never a raw body. */
  upstreamCode?: string;
  /** Local protocol classification; values are fixed enums, not upstream text. */
  protocolIssue?: "non_text" | "malformed_json" | "missing_session_id" | "invalid_audio_delta" | "frame_too_large";
  closeCode?: number;
}
export type DoubaoAvCloseReason = "local" | "session.closed" | "grace-timeout" | "handshake-refused" | "upstream-closed" | "transport-closed" | "send-failed" | "connect-timeout" | "create-timeout" | "transport-error" | "protocol-error" | "upstream-error";
export interface DoubaoAvCloseInfo { reason: DoubaoAvCloseReason; requestedByClient: boolean; }
export interface DoubaoAvReadyInfo {
  sessionId: string; /** Wire model actually named in session.create (default 1.3.0.0; a relay's declared wire model). */ model: string; inputRate: typeof DOUBAO_AV_INPUT_RATE; outputRate: typeof DOUBAO_AV_OUTPUT_RATE;
  videoDeclared: boolean; videoGate: boolean;
}
export type DoubaoAvReadyOutcome = { ok: true; sessionId: string } | { ok: false; failure: DoubaoAvFailure };

/** Neutral events for the future call orchestrator. Playback must ignore transcript events. */
export type DoubaoAvSessionEvent =
  | ({ kind: "ready" } & DoubaoAvReadyInfo)
  | { kind: "tool-call"; calls: DoubaoAvToolCall[]; responseId?: string }
  | { kind: "audio"; pcm: Buffer; responseId?: string }
  | { kind: "transcript-start"; role: "user" | "assistant" }
  | { kind: "transcript"; role: "user" | "assistant"; text: string; final: boolean; responseId?: string }
  | { kind: "response-created" | "response-canceled" | "response-done" | "output-audio-started" | "output-audio-done"; responseId?: string }
  | { kind: "ignored"; type: string }
  | { kind: "failure"; failure: DoubaoAvFailure }
  | { kind: "closed"; info: DoubaoAvCloseInfo };

export type DoubaoAvAudioResult = "sent" | "not-ready" | "muted" | "invalid" | "backpressure" | "send-failed";
export type DoubaoAvVideoResult = "sent" | "not-ready" | "video-disabled" | "video-gate-closed" | "stale-epoch" | "invalid-jpeg" | "oversize" | "backpressure" | "rate-limited" | "send-failed";

export interface DoubaoAvStats {
  state: DoubaoAvState; videoDeclared: boolean; videoGate: boolean; videoEpoch: number; microphoneMuted: boolean;
  audioFramesSent: number; audioBytesSent: number;
  audioRejected: { notReady: number; muted: number; invalid: number; backpressure: number; sendFailed: number };
  videoFramesSent: number; videoBytesSent: number; lastVideoSentAt: number | null;
  videoDropped: { notReady: number; disabled: number; gateClosed: number; staleEpoch: number; invalid: number; oversize: number; backpressure: number; rate: number; sendFailed: number };
}

export interface DoubaoAvSessionOptions {
  /** Vendor API key. Required unless `auth` is given; server-only, never logged, returned, put in a URL or sent to a browser. */
  key?: string;
  /**
   * Credential scheme for this session. `volcengine` (the default when only `key` is given) sends `X-Api-Key: <key>`
   * to the vendor-direct endpoint. `mengbot` sends `Authorization: Bearer <MengBot key>` to the gateway relay and
   * never sends X-Api-Key. The two credential slots never borrow from one another.
   */
  auth?: { readonly kind: "volcengine" | "mengbot"; readonly key: string };
  /** WebSocket endpoint. Defaults to the official DOUBAO_AV_ENDPOINT; a gateway relay passes its catalogue-declared URL. */
  endpoint?: string;
  /** Wire model for session.create.session.model. Defaults to the published DOUBAO_AV_MODEL (1.3.0.0). */
  model?: string;
  /** Server-selected AV voice. Passed through wire validation; this module ships no default voice. */
  voice: string;
  instructions?: string;
  /** True only when the user explicitly authorised camera capture for this call. Omitted/false is audio-only. */
  video?: boolean;
  /** Server-built function tool definitions declared in session.create. Absent/empty keeps the tools key out. */
  tools?: readonly unknown[];
  connect?: DoubaoAvConnect;
  newEventId?: () => string;
  /** Monotonic millisecond clock used only for video pacing (defaults to performance.now). */
  now?: () => number;
  connectTimeoutMs?: number;
  createTimeoutMs?: number;
  closeGraceMs?: number;
  maxVideoBufferedBytes?: number;
  maxAudioBufferedBytes?: number;
  maxJpegBytes?: number;
  onEvent?: (event: DoubaoAvSessionEvent) => void;
}

/** Thrown synchronously for invalid local configuration. Messages contain rule names only. */
export class DoubaoAvConfigError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = "DoubaoAvConfigError"; this.code = code; }
}

function positiveDuration(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 300_000) throw new DoubaoAvConfigError("invalid_timeout", "timeouts must be positive bounded milliseconds");
  return value;
}
function optionalBudget(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 64 || value > MAX_JPEG_BUDGET_BYTES) throw new DoubaoAvConfigError("invalid_budget", "buffered limits must be bounded positive integers");
  return value;
}
function jpegBudget(value: unknown): number {
  if (value === undefined) return DOUBAO_AV_JPEG_BUDGET_BYTES;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 8 || value > MAX_JPEG_BUDGET_BYTES) throw new DoubaoAvConfigError("invalid_budget", "JPEG budget must be an integer between 8 bytes and 512 KiB");
  return value;
}
function numericHeader(headers: Record<string, string | string[] | undefined> | undefined, name: string): string | undefined {
  const raw = headers?.[name];
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) return raw.find((item): item is string => typeof item === "string");
  return undefined;
}

/** Gateway/direct endpoint rules: TLS (or plain ws only for loopback), no embedded credential, query or fragment. */
function endpointOf(value: unknown): string {
  if (value === undefined) return DOUBAO_AV_ENDPOINT;
  if (typeof value !== "string") throw new DoubaoAvConfigError("invalid_endpoint", "endpoint must be a WebSocket URL");
  const raw = value.trim();
  if (!raw || raw.length > 2048) throw new DoubaoAvConfigError("invalid_endpoint", "endpoint must be a bounded WebSocket URL");
  let url: URL;
  try { url = new URL(raw); } catch { throw new DoubaoAvConfigError("invalid_endpoint", "endpoint must be a WebSocket URL"); }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
  if (url.protocol !== "wss:" && !(url.protocol === "ws:" && loopback)) throw new DoubaoAvConfigError("invalid_endpoint", "endpoint must use wss:// (ws:// only for loopback)");
  if (url.username || url.password || url.search || url.hash) throw new DoubaoAvConfigError("invalid_endpoint", "endpoint must not carry credentials, a query or a fragment");
  return url.toString();
}
function modelOf(value: unknown): string {
  if (value === undefined) return DOUBAO_AV_MODEL;
  if (typeof value !== "string") throw new DoubaoAvConfigError("invalid_model", "wire model must be a short token");
  const model = value.trim();
  if (!model || model.length > 64 || !/^[A-Za-z0-9_.:-]+$/.test(model)) throw new DoubaoAvConfigError("invalid_model", "wire model must be a short token");
  return model;
}
function credentialOf(value: unknown, code = "invalid_api_key"): string {
  const key = typeof value === "string" ? value.trim() : "";
  // Reject ASCII control characters as well as whitespace: header values must be a single safe token.
  // eslint-disable-next-line no-control-regex
  if (!key || key.length > 1024 || /[\u0000-\u001f\u007f\s]/.test(key)) throw new DoubaoAvConfigError(code, "a server-side API key is required");
  return key;
}
/** One upstream AV session. Constructing starts a single connection attempt; there is no silent reconnect. */
export class DoubaoAvSession {
  private readonly headers: Record<string, string>;
  private readonly endpointValue: string;
  private readonly modelValue: string;
  private readonly createFrame: string;
  private readonly connect: DoubaoAvConnect;
  private readonly nextId: () => string;
  private readonly clock: () => number;
  private readonly connectTimeoutMs: number;
  private readonly createTimeoutMs: number;
  private readonly closeGraceMs: number;
  private readonly maxVideoBufferedBytes: number;
  private readonly maxAudioBufferedBytes: number;
  private readonly maxJpegBytes: number;
  private readonly events = new Set<(event: DoubaoAvSessionEvent) => void>();
  private readonly readyPromise: Promise<DoubaoAvReadyOutcome>;
  private resolveReady!: (outcome: DoubaoAvReadyOutcome) => void;
  private readySettled = false;
  private pendingClose: Promise<DoubaoAvCloseInfo> | null = null;
  private resolveClose: ((info: DoubaoAvCloseInfo) => void) | null = null;
  private socket: DoubaoAvSocket | null = null;
  private stateValue: DoubaoAvState = "connecting";
  private connectTimer: ReturnType<typeof setTimeout> | undefined;
  private createTimer: ReturnType<typeof setTimeout> | undefined;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;
  private closedInfo: DoubaoAvCloseInfo | null = null;
  private readonly declaredVideo: boolean;
  private gateValue: boolean;
  private epochValue = 0;
  private muted = false;
  private frameSequence = 0;
  private lastClock = Number.NEGATIVE_INFINITY;
  private videoAcceptedAt: number[] = [];
  private fields = { audioFramesSent: 0, audioBytesSent: 0, videoFramesSent: 0, videoBytesSent: 0, lastVideoSentAt: null as number | null, aNotReady: 0, aMuted: 0, aInvalid: 0, aBackpressure: 0, aSendFailed: 0, vNotReady: 0, vDisabled: 0, vGateClosed: 0, vStale: 0, vInvalid: 0, vOversize: 0, vBackpressure: 0, vRate: 0, vSendFailed: 0 };

  constructor(options: DoubaoAvSessionOptions) {
    if (!options || typeof options !== "object") throw new DoubaoAvConfigError("invalid_options", "session options are required");
    if (options.key !== undefined && options.auth !== undefined) throw new DoubaoAvConfigError("invalid_options", "provide either key or auth, not both");
    if (options.auth !== undefined) {
      const auth = options.auth as { kind?: unknown; key?: unknown } | null;
      if (!auth || typeof auth !== "object" || (auth.kind !== "mengbot" && auth.kind !== "volcengine")) throw new DoubaoAvConfigError("invalid_options", "auth kind must be mengbot or volcengine");
      const credential = credentialOf(auth.key);
      // Gateway relay: MengBot key as Bearer only. Vendor-direct: the user's own speech key as X-Api-Key only.
      this.headers = auth.kind === "mengbot" ? { Authorization: `Bearer ${credential}` } : { "X-Api-Key": credential };
    } else {
      this.headers = { "X-Api-Key": credentialOf(options.key) };
    }
    this.endpointValue = endpointOf(options.endpoint);
    this.modelValue = modelOf(options.model);
    if (options.video !== undefined && typeof options.video !== "boolean") throw new DoubaoAvConfigError("invalid_options", "video must be an explicit boolean");
    this.declaredVideo = options.video === true;
    this.gateValue = this.declaredVideo;
    this.connect = options.connect ?? defaultDoubaoAvConnect;
    if (typeof this.connect !== "function") throw new DoubaoAvConfigError("invalid_options", "connect must be a function");
    this.nextId = options.newEventId ?? randomUUID;
    if (typeof this.nextId !== "function") throw new DoubaoAvConfigError("invalid_options", "newEventId must be a function");
    this.clock = options.now ?? (() => performance.now());
    if (typeof this.clock !== "function") throw new DoubaoAvConfigError("invalid_options", "now must be a function");
    this.connectTimeoutMs = positiveDuration(options.connectTimeoutMs, DOUBAO_AV_DEFAULT_CONNECT_TIMEOUT_MS);
    this.createTimeoutMs = positiveDuration(options.createTimeoutMs, DOUBAO_AV_DEFAULT_CREATE_TIMEOUT_MS);
    this.closeGraceMs = positiveDuration(options.closeGraceMs, DOUBAO_AV_DEFAULT_CLOSE_GRACE_MS);
    this.maxVideoBufferedBytes = optionalBudget(options.maxVideoBufferedBytes, DOUBAO_AV_DEFAULT_MAX_VIDEO_BUFFERED_BYTES);
    this.maxAudioBufferedBytes = optionalBudget(options.maxAudioBufferedBytes, DOUBAO_AV_DEFAULT_MAX_AUDIO_BUFFERED_BYTES);
    this.maxJpegBytes = jpegBudget(options.maxJpegBytes);
    if (options.onEvent !== undefined) { if (typeof options.onEvent !== "function") throw new DoubaoAvConfigError("invalid_options", "onEvent must be a function"); this.events.add(options.onEvent); }
    try { this.createFrame = doubaoAvSessionCreate({ model: this.modelValue, voice: options.voice, ...(options.instructions !== undefined ? { instructions: options.instructions } : {}), video: this.declaredVideo, ...(options.tools !== undefined ? { tools: options.tools } : {}) }, this.generateEventId()); }
    catch (error) { throw new DoubaoAvConfigError(error instanceof DoubaoAvWireError ? error.code : "invalid_session_input", "AV session configuration was rejected by the wire contract"); }
    this.readyPromise = new Promise<DoubaoAvReadyOutcome>((resolve) => { this.resolveReady = resolve; });
    this.start();
  }

  /** Resolves once with a non-secret outcome; never rejects, so callers may safely ignore it and listen to events. */
  get whenReady(): Promise<DoubaoAvReadyOutcome> { return this.readyPromise; }
  get state(): DoubaoAvState { return this.stateValue; }
  get videoEpoch(): number { return this.epochValue; }
  get microphoneMuted(): boolean { return this.muted; }

  /** Subscribes to neutral events. Returns an unsubscribe function. Listener exceptions cannot break the transport. */
  onEvent(listener: (event: DoubaoAvSessionEvent) => void): () => void {
    if (this.stateValue === "closed") return () => undefined;
    this.events.add(listener);
    return () => { this.events.delete(listener); };
  }


  private generateEventId(): string {
    // The generator is injectable for deterministic tests; its output is validated by the wire builder.
    const value: unknown = this.nextId();
    if (typeof value !== "string") throw new DoubaoAvConfigError("invalid_event_id", "event id generator must return a string");
    return value;
  }
  private armTimer(ms: number, run: () => void): ReturnType<typeof setTimeout> {
    const timer = setTimeout(run, ms);
    (timer as unknown as { unref?: () => void }).unref?.();
    return timer;
  }
  private currentState(): DoubaoAvState { return this.stateValue; }
  private currentPhase(): DoubaoAvPhase {
    if (this.stateValue === "connecting") return "connect";
    if (this.stateValue === "creating") return "create";
    if (this.stateValue === "closing") return "closing";
    return "ready";
  }
  private emit(event: DoubaoAvSessionEvent): void {
    for (const listener of [...this.events]) {
      try { listener(event); } catch { /* A consumer callback must not tear down socket ownership. */ }
    }
  }

  private start(): void {
    this.connectTimer = this.armTimer(this.connectTimeoutMs, () => {
      this.connectTimer = undefined;
      if (this.stateValue !== "connecting") return;
      this.finish("connect-timeout", false, {
        code: "connect_timeout", message: "连接豆包 Realtime AV 超时，本次会话未建立。", phase: "connect", retryable: true,
      }, 1000, "connect timeout");
    });
    let socket: DoubaoAvSocket;
    try {
      socket = this.connect(this.endpointValue, { ...this.headers });
      if (!socket || typeof socket.send !== "function" || typeof socket.close !== "function" || typeof socket.on !== "function") throw new TypeError("invalid socket adapter");
    } catch {
      this.finish("transport-error", false, { code: "transport_error", message: "无法创建豆包 Realtime AV 连接。", phase: "connect", retryable: true }, 1000, "", false);
      return;
    }
    this.socket = socket;
    try {
      socket.on("open", () => { this.handleOpen(); });
      socket.on("message", (data: unknown, isBinary?: boolean) => { this.handleMessage(data, isBinary); });
      socket.on("error", () => { this.handleSocketError(); });
      socket.on("close", (code?: number) => { this.handleSocketClose(code); });
      socket.on("unexpected-response", (_request: unknown, response: DoubaoAvRefusalResponse) => { this.handleRefusal(response); });
    } catch {
      this.finish("transport-error", false, { code: "transport_error", message: "无法挂载豆包 Realtime AV 连接监听。", phase: "connect", retryable: false }, 1000, "transport error");
    }
  }

  private handleOpen(): void {
    if (this.stateValue !== "connecting") return;
    clearTimeout(this.connectTimer); this.connectTimer = undefined;
    this.stateValue = "creating";
    this.createTimer = this.armTimer(this.createTimeoutMs, () => {
      this.createTimer = undefined;
      if (this.stateValue !== "creating") return;
      this.finish("create-timeout", false, {
        code: "create_timeout", message: "豆包 Realtime AV 会话创建超时；未收到有效 session.created。", phase: "create", retryable: true,
      }, 1000, "create timeout");
    });
    if (this.stateValue === "creating") this.rawSend(this.createFrame);
  }

  /** Hands one already-built JSON frame to the socket. True means locally enqueued, never a server ack. */
  private rawSend(frame: string): boolean {
    const socket = this.socket;
    if (!socket) return false;
    try {
      socket.send(frame, (error?: Error) => { if (error) this.handleSendError(); });
      return true;
    } catch {
      this.handleSendError();
      return false;
    }
  }
  private handleSendError(): void {
    if (this.stateValue === "closed") return;
    if (this.stateValue === "closing") { this.finish("send-failed", true, undefined, 1000, "send failed"); return; }
    this.finish("send-failed", false, { code: "send_failed", message: "豆包 Realtime AV 上行发送失败，本次会话已终止。", phase: this.currentPhase(), retryable: true }, 1000, "send failed");
  }

  private handleRefusal(response: DoubaoAvRefusalResponse): void {
    if (this.stateValue === "connecting" || this.stateValue === "creating") {
      const rawStatus = response.statusCode;
      const status = typeof rawStatus === "number" && Number.isInteger(rawStatus) && rawStatus > 0 ? rawStatus : undefined;
      const retryAfterSeconds = parseRetryAfter(numericHeader(response.headers, "retry-after"));
      let retryable = false;
      let message = "豆包 Realtime AV 握手被上游拒绝。";
      if (status === 401 || status === 403) message = `豆包 Realtime AV 鉴权被上游拒绝（HTTP ${status}），请检查服务端 AV 凭据。`;
      else if (status === 402) message = "豆包 Realtime AV 额度不足（HTTP 402），请充值后重试。";
      else if (status === 429) { retryable = true; message = "豆包 Realtime AV 上游限流（HTTP 429），请稍后重试。"; }
      else if (status !== undefined && status >= 500) { retryable = true; message = `豆包 Realtime AV 上游暂时不可用（HTTP ${status}），请稍后重试。`; }
      else if (status !== undefined && status >= 400) message = `豆包 Realtime AV 握手被拒绝（HTTP ${status}）。`;
      const failure: DoubaoAvFailure = {
        code: "handshake_refused", message, phase: this.currentPhase(), retryable,
        ...(status !== undefined ? { httpStatus: status } : {}),
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      };
      // Never read, buffer or forward the refusal body or headers. Draining lets ws release the response.
      try { response.resume?.(); } catch { /* The local failure is already classified. */ }
      this.finish("handshake-refused", false, failure, 1000, "", false);
    }
  }
  private handleSocketError(): void {
    if (this.stateValue === "closed") return;
    if (this.stateValue === "closing") { this.finish("transport-error", true, undefined, 1000, "transport error"); return; }
    this.finish("transport-error", false, { code: "transport_error", message: "豆包 Realtime AV 网络连接异常，本次会话已终止。", phase: this.currentPhase(), retryable: true }, 1000, "transport error");
  }
  private handleSocketClose(code?: number): void {
    if (this.stateValue === "closed") return;
    if (this.stateValue === "closing") { this.finish("transport-closed", true, undefined, 1000, "closed", false); return; }
    const safeCode = typeof code === "number" && Number.isInteger(code) && code >= 1000 && code <= 4999 ? code : undefined;
    this.finish("transport-closed", false, {
      code: "transport_closed", message: "豆包 Realtime AV 上游连接已关闭。", phase: this.currentPhase(), retryable: true,
      ...(safeCode !== undefined ? { closeCode: safeCode } : {}),
    }, 1000, "", false);
  }

  private handleMessage(raw: unknown, isBinary?: boolean): void {
    if (this.stateValue === "closed") return;
    if (this.currentState() === "closing") {
      // While awaiting a graceful-close acknowledgement, only session.closed is meaningful.
      // Ignore every other frame (including audio/transcripts) instead of emitting or treating it as a protocol error.
      let closingText: string | null = null;
      if (isBinary !== true) {
        if (typeof raw === "string") closingText = raw;
        else if (Buffer.isBuffer(raw)) closingText = raw.toString("utf8");
      }
      if (closingText !== null && closingText.length <= MAX_DOWNLINK_TEXT_CHARS && readDoubaoAvEvent(closingText)?.kind === "closed") {
        if (this.currentState() === "closing") this.finish("session.closed", true, undefined, 1000, "session closed");
      }
      return;
    }
    let text: string | null = null;
    if (isBinary !== true) {
      if (typeof raw === "string") text = raw;
      else if (Buffer.isBuffer(raw)) text = raw.toString("utf8");
    }
    if (text === null) { this.protocolFailure("non_text"); return; }
    if (text.length > MAX_DOWNLINK_TEXT_CHARS) { this.protocolFailure("frame_too_large"); return; }
    const event = readDoubaoAvEvent(text);
    if (event === null) { this.protocolFailure("malformed_json"); return; }
    switch (event.kind) {
      case "ready":
        if (this.stateValue === "creating") {
          clearTimeout(this.createTimer); this.createTimer = undefined;
          this.stateValue = "ready";
          const info: DoubaoAvReadyInfo = { sessionId: event.sessionId, model: this.modelValue, inputRate: DOUBAO_AV_INPUT_RATE, outputRate: DOUBAO_AV_OUTPUT_RATE, videoDeclared: this.declaredVideo, videoGate: this.gateValue };
          if (!this.readySettled) { this.readySettled = true; this.resolveReady({ ok: true, sessionId: event.sessionId }); }
          this.emit({ kind: "ready", ...info });
        } else if (this.stateValue === "ready") { this.emit({ kind: "ignored", type: "session.created" }); }
        else this.protocolFailure("missing_session_id");
        return;
      case "session-updated": this.emit({ kind: "ignored", type: "session.updated" }); return;
      case "closed":
        // Read through a method: an event listener may already have closed the session re-entrantly.
        if (this.currentState() === "closing") this.finish("session.closed", true, undefined, 1000, "session closed");
        else this.finish("upstream-closed", false, { code: "transport_closed", message: "上游在受控关闭前结束了豆包 Realtime AV 会话。", phase: this.currentPhase(), retryable: true }, 1000, "upstream closed");
        return;
      case "invalid":
        this.protocolFailure(event.reason); return;
      case "error": {
        const message = sanitizeUpstreamDetail(event.message) ?? "豆包 Realtime AV 返回了错误。";
        const failure: DoubaoAvFailure = {
          code: "upstream_error", message, phase: this.currentPhase(), retryable: false,
          ...(event.code !== undefined ? { upstreamCode: event.code } : {}),
        };
        this.finish("upstream-error", false, failure, 1000, "upstream error");
        return;
      }
      case "ignored": this.emit({ kind: "ignored", type: event.type }); return;
      case "tool-call":
        if (this.stateValue === "ready") this.emit({ kind: "tool-call", calls: event.calls, ...(event.responseId !== undefined ? { responseId: event.responseId } : {}) });
        return;
      case "audio": {
        if (this.stateValue !== "ready") return;
        const pcm = Buffer.from(event.pcm.buffer, event.pcm.byteOffset, event.pcm.byteLength);
        this.emit({ kind: "audio", pcm, ...(event.responseId !== undefined ? { responseId: event.responseId } : {}) });
        return;
      }
      case "transcript-start":
        if (this.stateValue === "ready") this.emit({ kind: "transcript-start", role: event.role });
        return;
      case "transcript":
        if (this.stateValue === "ready") this.emit({ kind: "transcript", role: event.role, text: event.text, final: event.final, ...(event.responseId !== undefined ? { responseId: event.responseId } : {}) });
        return;
      case "response-created": case "response-canceled": case "response-done": case "output-audio-started": case "output-audio-done":
        if (this.stateValue === "ready") this.emit({ kind: event.kind, ...(event.responseId !== undefined ? { responseId: event.responseId } : {}) });
        return;
    }
  }

  private protocolFailure(issue: NonNullable<DoubaoAvFailure["protocolIssue"]>): void {
    if (this.stateValue === "closed") return;
    const messages: Record<NonNullable<DoubaoAvFailure["protocolIssue"]>, string> = {
      non_text: "豆包 Realtime AV 返回了非文本帧，本次会话已终止。",
      malformed_json: "豆包 Realtime AV 下行事件格式无效，本次会话已终止。",
      frame_too_large: "豆包 Realtime AV 下行事件过大，本次会话已终止。",
      missing_session_id: "豆包 Realtime AV 的建立确认缺少会话 id，本次会话未就绪。",
      invalid_audio_delta: "豆包 Realtime AV 下行音频块无效，本次会话已终止。",
    };
    this.finish("protocol-error", false, { code: "protocol_error", message: messages[issue], phase: this.currentPhase(), retryable: false, protocolIssue: issue }, 1002, "protocol error");
  }

  /** Numeric telemetry only: never includes frame bytes, Base64, prompts, ids or keys. */
  stats(): DoubaoAvStats {
    const f = this.fields;
    return {
      state: this.stateValue, videoDeclared: this.declaredVideo, videoGate: this.gateValue, videoEpoch: this.epochValue, microphoneMuted: this.muted,
      audioFramesSent: f.audioFramesSent, audioBytesSent: f.audioBytesSent,
      audioRejected: { notReady: f.aNotReady, muted: f.aMuted, invalid: f.aInvalid, backpressure: f.aBackpressure, sendFailed: f.aSendFailed },
      videoFramesSent: f.videoFramesSent, videoBytesSent: f.videoBytesSent, lastVideoSentAt: f.lastVideoSentAt,
      videoDropped: { notReady: f.vNotReady, disabled: f.vDisabled, gateClosed: f.vGateClosed, staleEpoch: f.vStale, invalid: f.vInvalid, oversize: f.vOversize, backpressure: f.vBackpressure, rate: f.vRate, sendFailed: f.vSendFailed },
    };
  }

  /**
   * Queues one 20 ms mono PCM16LE 16 kHz uplink chunk. No queue, retry or automatic commit/response.create.
   * "sent" means handed to the local socket only, never that the vendor received or played it.
   */
  sendAudio(pcm: Uint8Array): DoubaoAvAudioResult {
    const f = this.fields;
    if (this.stateValue !== "ready") { f.aNotReady += 1; return "not-ready"; }
    if (this.muted) { f.aMuted += 1; return "muted"; }
    if (!(pcm instanceof Uint8Array) || pcm.byteLength === 0 || pcm.byteLength % 2 !== 0 || pcm.byteLength > DOUBAO_AV_AUDIO_CHUNK_BYTES) { f.aInvalid += 1; return "invalid"; }
    if ((this.socket?.bufferedAmount ?? 0) > this.maxAudioBufferedBytes) { f.aBackpressure += 1; return "backpressure"; }
    let frame: string;
    try { frame = doubaoAvAudioAppend(pcm, this.generateEventId()); }
    catch (error) {
      if (error instanceof DoubaoAvWireError && error.code === "invalid_audio") { f.aInvalid += 1; return "invalid"; }
      this.localBuilderFailure(); return "send-failed";
    }
    if (!this.rawSend(frame)) { f.aSendFailed += 1; return "send-failed"; }
    f.audioFramesSent += 1; f.audioBytesSent += pcm.byteLength;
    return "sent";
  }

  /**
   * Sends the documented mute/unmute commit only while ready. Mute closes the local gate before sending;
   * unmute opens it only after the frame was handed to the socket. Repeated values are idempotent.
   * The exact unmute acknowledgement semantics have not been verified against the live AV service.
   */
  setAudioMuted(muted: boolean): boolean {
    if (this.stateValue !== "ready" || typeof muted !== "boolean") return false;
    if (this.muted === muted) return true;
    let frame: string;
    try { frame = doubaoAvMuteInput(muted, this.generateEventId()); }
    catch { this.localBuilderFailure(); return false; }
    if (muted) this.muted = true;
    if (!this.rawSend(frame)) return false;
    if (!muted && this.stateValue === "ready") this.muted = false;
    return this.stateValue === "ready";
  }

  /**
   * Controls only the local camera uplink gate. Video must have been declared at session.create (no hot upgrade).
   * Turning it off, or ending the session, advances videoEpoch so encoded frames from an older capture are stale.
   * Returns true when the requested local gate state is in effect.
   */
  setVideoGate(enabled: boolean): boolean {
    if (typeof enabled !== "boolean") return false;
    if (!enabled) {
      if (this.gateValue) { this.gateValue = false; this.epochValue += 1; }
      return true;
    }
    if (!this.declaredVideo || this.stateValue !== "ready") return false;
    if (!this.gateValue) { this.gateValue = true; this.epochValue += 1; }
    return true;
  }

  /**
   * Sends one already-captured JPEG (budget: maxJpegBytes bytes decoded). Never queues or retries a frame.
   * Passing the epoch captured with the image rejects results from a camera that was paused, stopped or restarted.
   * Rate window is half-open: at most two frames in any 1000 ms, at least 500 ms apart, on a clamped clock.
   */
  sendVideoFrame(jpeg: Uint8Array, options?: { epoch?: number }): DoubaoAvVideoResult {
    const f = this.fields;
    if (this.stateValue !== "ready") { f.vNotReady += 1; return "not-ready"; }
    if (!this.declaredVideo) { f.vDisabled += 1; return "video-disabled"; }
    if (options?.epoch !== undefined && options.epoch !== this.epochValue) { f.vStale += 1; return "stale-epoch"; }
    if (!this.gateValue) { f.vGateClosed += 1; return "video-gate-closed"; }
    if (!(jpeg instanceof Uint8Array)) { f.vInvalid += 1; return "invalid-jpeg"; }
    if (jpeg.byteLength > this.maxJpegBytes) { f.vOversize += 1; return "oversize"; }
    if (!isValidDoubaoAvJpeg(jpeg, this.maxJpegBytes)) { f.vInvalid += 1; return "invalid-jpeg"; }
    if ((this.socket?.bufferedAmount ?? 0) > this.maxVideoBufferedBytes) { f.vBackpressure += 1; return "backpressure"; }
    const rawNow = this.clock();
    if (typeof rawNow !== "number" || !Number.isFinite(rawNow)) { this.localBuilderFailure(); return "send-failed"; }
    const now = Math.max(rawNow, this.lastClock);
    this.lastClock = now;
    this.videoAcceptedAt = this.videoAcceptedAt.filter((at) => now - at < DOUBAO_AV_VIDEO_WINDOW_MS && at <= now);
    const previous = this.videoAcceptedAt[this.videoAcceptedAt.length - 1];
    if (this.videoAcceptedAt.length >= DOUBAO_AV_VIDEO_MAX_PER_WINDOW || (previous !== undefined && now - previous < DOUBAO_AV_VIDEO_MIN_INTERVAL_MS)) { f.vRate += 1; return "rate-limited"; }
    let frame: string;
    try {
      const frameId = `frame_${++this.frameSequence}`;
      frame = doubaoAvImageAppend(jpeg, frameId, this.generateEventId(), this.maxJpegBytes);
    } catch { this.localBuilderFailure(); return "send-failed"; }
    if (!this.rawSend(frame)) { f.vSendFailed += 1; return "send-failed"; }
    this.videoAcceptedAt.push(now);
    f.videoFramesSent += 1; f.videoBytesSent += jpeg.byteLength; f.lastVideoSentAt = now;
    return "sent";
  }

  /**
   * Sends function-call results back as conversation.item.create role:"tool" items keyed by the vendor call_id.
   * Only a ready session accepts them; bad/empty results are dropped without throwing.
   */
  submitToolResults(results: readonly DoubaoAvToolResult[]): boolean {
    if (this.stateValue !== "ready") return false;
    let frame: string | null;
    try { frame = doubaoAvToolResultsFrame(results, this.generateEventId()); }
    catch { return false; }
    return frame !== null && this.rawSend(frame);
  }

  /**
   * User-initiated interruption only: sends the exact response.cancel command without an invented id.
   * It does not clear playback buffers. The orchestrator must wait for response.canceled or the next
   * response.created and enforce its own playback barrier. Never call this from ASR/VAD automatically.
   */
  interrupt(): boolean {
    if (this.stateValue !== "ready") return false;
    return this.rawSend(doubaoAvResponseCancel());
  }

  private localBuilderFailure(): void {
    if (this.stateValue === "closed" || this.stateValue === "closing") return;
    this.finish("send-failed", false, { code: "send_failed", message: "豆包 Realtime AV 本地上行帧构造失败，本次会话已终止。", phase: this.currentPhase(), retryable: false }, 1000, "local encode error");
  }

  /**
   * Idempotent graceful close. Connecting/creating sessions are aborted locally. A ready session sends
   * session.close once and waits at most closeGraceMs for session.closed, then closes the transport.
   * Always resolves with the local outcome; it is not an upstream billing/usage receipt.
   */
  close(): Promise<DoubaoAvCloseInfo> {
    if (this.closedInfo) return Promise.resolve(this.closedInfo);
    if (this.pendingClose) return this.pendingClose;
    this.pendingClose = new Promise<DoubaoAvCloseInfo>((resolve) => { this.resolveClose = resolve; });
    if (this.stateValue === "connecting" || this.stateValue === "creating") {
      this.finish("local", true, undefined, 1000, "client closed");
      return this.pendingClose;
    }
    if (this.stateValue !== "ready") return this.pendingClose;
    this.stateValue = "closing";
    this.closeTimer = this.armTimer(this.closeGraceMs, () => {
      this.closeTimer = undefined;
      if (this.stateValue !== "closing") return;
      this.finish("grace-timeout", true, undefined, 1000, "close grace timeout");
    });
    let frame: string;
    try { frame = doubaoAvSessionClose(this.generateEventId()); }
    catch { this.finish("send-failed", true, undefined, 1000, "close encode failed"); return this.pendingClose; }
    this.rawSend(frame); // A synchronous/async send error finalizes as "send-failed"; otherwise the grace timer remains authoritative.
    return this.pendingClose;
  }

  private finish(reason: DoubaoAvCloseReason, requestedByClient: boolean, failure?: DoubaoAvFailure, transportCode = 1000, transportReason = "av closed", closeTransport = true): void {
    if (this.stateValue === "closed") return;
    const previousPhase = this.currentPhase();
    clearTimeout(this.connectTimer); clearTimeout(this.createTimer); clearTimeout(this.closeTimer);
    this.connectTimer = undefined; this.createTimer = undefined; this.closeTimer = undefined;
    this.stateValue = "closed";
    this.gateValue = false; this.epochValue += 1; this.muted = false; this.videoAcceptedAt = [];
    this.closedInfo = { reason, requestedByClient };
    const socket = this.socket; this.socket = null;
    if (closeTransport && socket) { try { socket.close(transportCode, transportReason); } catch { /* The local session is already finalized. */ } }
    if (failure) this.emit({ kind: "failure", failure });
    if (!this.readySettled) {
      this.readySettled = true;
      this.resolveReady({ ok: false, failure: failure ?? { code: "cancelled", message: "豆包 Realtime AV 会话在就绪前已关闭。", phase: previousPhase, retryable: false } });
    }
    const info = this.closedInfo;
    const resolveClose = this.resolveClose; this.resolveClose = null;
    if (resolveClose) resolveClose(info);
    this.emit({ kind: "closed", info });
    this.events.clear();
  }
}

