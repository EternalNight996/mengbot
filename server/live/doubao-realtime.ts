// ByteDance Doubao Seeduplex 3.0 and Doubao-Seed-Realtime-1.0 drivers.
//
// Both products speak the official JSON event protocol over a WebSocket text channel: one text frame is
// one complete JSON event keyed by its top-level "type". Audio and JPEG frames are base64 strings in
// those events; binary WebSocket frames are not part of either protocol and are ignored here.
//
// The desktop dials the MengBot gateway's same-origin style routes (/realtime/volc-duplex and
// /realtime/volc-realtime) with the gateway's Bearer key. The gateway, and only the gateway, injects the
// vendor's X-Api-Key. Nothing in this module ever puts X-Api-Key on a desktop socket.
import { WebSocket } from "ws";
import {
  domesticLiveProvider,
  isDoubaoLiveProtocol,
  type DomesticLiveProvider,
  type DoubaoLiveProtocol,
} from "../../shared/live-providers.ts";
import { LiveHandshakeError, waitForHandshake } from "./live-handshake.ts";
import type { DomesticEvent, DomesticSession, DomesticSessionConfig, DomesticSocket, DomesticDeps } from "./live-domestic.ts";

export const DOUBAO_DUPLEX_WIRE_MODEL = "1.2.6.1";
export const DOUBAO_REALTIME_WIRE_MODEL = "1.3.0.0";
/** Official session.audio.output.loudness range is [-50, 100]; 30 is a conservative audible lift. */
export const DOUBAO_OUTPUT_LOUDNESS = 30;
export const DOUBAO_DEFAULT_VOICE = "zh_female_xiaohe_jupiter_bigtts";
export const DOUBAO_VIDEO_FRAME_RATE = 2;
/** Official guidance: about 100 KB per JPEG frame, at most 2 frames per second (500 ms apart). */
export const DOUBAO_MAX_VIDEO_BYTES = 100 * 1024;
export const DOUBAO_MIN_VIDEO_INTERVAL_MS = 500;
export const DOUBAO_CLOSE_TIMEOUT_MS = 3_000;

const OPEN = 1;
const CONNECT_TIMEOUT_MS = 12_000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function doubaoWireModel(protocol: DoubaoLiveProtocol): "1.2.6.1" | "1.3.0.0" {
  return protocol === "doubao-realtime" ? DOUBAO_REALTIME_WIRE_MODEL : DOUBAO_DUPLEX_WIRE_MODEL;
}

export function doubaoEndpoint(config: DomesticSessionConfig, provider = domesticLiveProvider(config.provider)): string {
  return (config.endpoint?.trim() || provider?.endpoint || "").trim();
}

/** The Doubao wire model comes from the protocol, never from the catalogue's marketing model id. */
export function doubaoModel(protocol: DoubaoLiveProtocol): string {
  return doubaoWireModel(protocol);
}

/** The official JSON protocol puts the model in session.model; the address carries no ?model query. */
export function doubaoUrl(config: DomesticSessionConfig): string {
  const provider = domesticLiveProvider(config.provider);
  if (!provider || !isDoubaoLiveProtocol(provider.protocol)) throw new Error("That is not a Doubao realtime provider.");
  const address = doubaoEndpoint(config, provider);
  if (!address) throw new Error(`Fill in ${provider.name}'s WebSocket address in Settings → API keys → Voice and calls.`);
  return new URL(address).toString();
}

/** Desktop sockets carry the MengBot gateway key only. The vendor's X-Api-Key is injected by the gateway. */
export function doubaoHeaders(config: DomesticSessionConfig): Record<string, string> {
  return { authorization: `Bearer ${config.key.trim()}` };
}

/** The official demo's example voices. Entitlement to them on a given account has not been verified. */
export function doubaoVoice(protocol: DoubaoLiveProtocol, requested?: string): string {
  const provider = domesticLiveProvider(protocol === "doubao-realtime" ? "doubao-realtime" : "doubao-duplex");
  const asked = requested?.trim() ?? "";
  if (asked && provider?.voices.some((voice) => voice.id === asked)) return asked;
  return provider?.voices[0]?.id ?? DOUBAO_DEFAULT_VOICE;
}

/** Official session.create: extension is a sibling of session; only Realtime carries extension.video. */
export function doubaoOpeningFrame(config: DomesticSessionConfig): string {
  const provider = domesticLiveProvider(config.provider);
  if (!provider || !isDoubaoLiveProtocol(provider.protocol)) throw new Error("That is not a Doubao realtime provider.");
  const protocol: DoubaoLiveProtocol = provider.protocol;
  const instructions = config.instructions?.trim();
  const session: Record<string, unknown> = {
    model: doubaoWireModel(protocol),
    ...(instructions ? { instructions: instructions.slice(0, 8_000) } : {}),
    audio: {
      input: { format: { type: "pcm", rate: provider.inputRate } },
      output: {
        format: { type: "pcm_s16le", rate: provider.outputRate },
        voice: doubaoVoice(protocol, config.voice),
        loudness: DOUBAO_OUTPUT_LOUDNESS,
      },
    },
    tools: [],
  };
  const extension: Record<string, unknown> = {
    asr: { extra: {} },
    tts: { extra: {} },
    dialog: { extra: { enable_loudness_norm: true } },
    ...(protocol === "doubao-realtime" ? { video: { frame_format: "JPEG", frame_rate: DOUBAO_VIDEO_FRAME_RATE } } : {}),
  };
  return JSON.stringify({ type: "session.create", event_id: "event_1", session, extension });
}

/** Official microphone uplink: each PCM chunk is a base64 string inside a JSON text event. */
export function doubaoAudioFrame(pcm: Buffer): string {
  return JSON.stringify({ type: "input_audio_buffer.append", audio: pcm.toString("base64") });
}

/** Official camera uplink (Realtime only): one JPEG image per event, with an incrementing string frame id.
 * No timestamp is sent: the official protocol does not document one. */
export function doubaoVideoFrame(jpeg: Buffer, frameId: string, eventId: string): string {
  return JSON.stringify({ type: "input_image_buffer.append", event_id: eventId, image: jpeg.toString("base64"), frame_id: frameId });
}

export function doubaoCloseFrame(eventId: string): string {
  return JSON.stringify({ type: "session.close", event_id: eventId });
}

/** Explicit provider error text: keep the vendor code and message, never a bare "ended". */
export function doubaoErrorText(event: Record<string, unknown>): string {
  const error = isRecord(event.error) ? event.error : {};
  const message = typeof error.message === "string" ? error.message.trim() : typeof event.error === "string" ? event.error.trim() : "";
  const code = [error.code, error.type].find((value): value is string => typeof value === "string" && value.trim() !== "")?.trim() ?? "";
  if (message && code && !message.includes(code)) return `${code}: ${message}`;
  if (message) return message;
  if (code) return `${code} (the provider gave no detail)`;
  return "The provider reported an error.";
}

function transcriptOf(event: Record<string, unknown>, role: "user" | "assistant", incremental: boolean): DomesticEvent | null {
  const text = incremental ? event.delta : event.text;
  return typeof text === "string" && text.length > 0 ? { kind: "transcript", role, text, ...(incremental ? { incremental: true } : {}) } : null;
}

/** Read one downstream JSON text event. Binary frames never reach here. */
export function readDoubaoEvent(raw: unknown): DomesticEvent | null {
  if (typeof raw !== "string") return null;
  let event: unknown;
  try { event = JSON.parse(raw); } catch { return null; }
  if (!isRecord(event)) return null;
  const type = typeof event.type === "string" ? event.type : "";
  switch (type) {
    case "session.created": {
      const session = isRecord(event.session) ? event.session : {};
      return { kind: "ready", session: typeof session.id === "string" ? session.id : "" };
    }
    case "response.created":
      return { kind: "speaking" };
    case "response.output_audio.delta": {
      if (typeof event.delta !== "string" || !event.delta) return null;
      const pcm = Buffer.from(event.delta, "base64");
      return pcm.length ? { kind: "audio", pcm } : null;
    }
    // TTS synthesis finished. It is not a turn end, not an interruption and not a playback receipt.
    case "response.output_audio.done":
    case "response.output_audio.started":
    case "session.updated":
    case "input_audio_buffer.committed":
    case "input_audio_buffer.speech_started":
      return null;
    case "response.canceled":
      // Server-side barge-in: the page stops and clears its player on "interrupted".
      return { kind: "interrupted" };
    case "response.done":
      return { kind: "listening" };
    case "response.output_text.delta":
      return transcriptOf(event, "assistant", true);
    case "response.output_text.done": {
      const text = typeof event.text === "string" && event.text.length > 0 ? event.text : typeof event.delta === "string" && event.delta.length > 0 && typeof event.text !== "string" ? event.delta : "";
      return text ? { kind: "transcript", role: "assistant", text } : null;
    }
    case "conversation.item.input_audio_transcription.delta":
      return transcriptOf(event, "user", true);
    case "conversation.item.input_audio_transcription.completed": {
      const text = typeof event.transcript === "string" && event.transcript.length > 0 ? event.transcript : typeof event.text === "string" ? event.text : "";
      return text ? { kind: "transcript", role: "user", text } : null;
    }
    case "error":
      return { kind: "ended", reason: doubaoErrorText(event) };
    case "session.closed":
      return { kind: "ended", reason: "The provider closed the session." };
    default:
      // ASR started/failed, conversation items, function-call events and unknown future events are ignored.
      return null;
  }
}

/** The top-level type of a JSON text frame, or "" when it is not one. */
export function doubaoEventType(raw: string): string {
  try {
    const event: unknown = JSON.parse(raw);
    return isRecord(event) && typeof event.type === "string" ? event.type : "";
  } catch {
    return "";
  }
}

export interface DoubaoSendOptions {
  /** Fixed clock for tests. */
  now?: () => number;
  /** Minimum gap between camera frames; never less than the official 500 ms. */
  minVideoIntervalMs?: number;
}

function connectSocket(url: string, headers: Record<string, string>): DomesticSocket {
  return new WebSocket(url, { headers, perMessageDeflate: false }) as unknown as DomesticSocket;
}

function refusalReason(provider: DomesticLiveProvider, reason: string): string {
  return /\b(401|403)\b/.test(reason)
    ? `${provider.name} refused the connection (HTTP ${/\b(401|403)\b/.exec(reason)![1]}). Check the key in the vendor's console.`
    : reason;
}

/** Opens one official JSON session through the gateway. The caller has already checked the address rules. */
export async function openDoubaoSession(
  config: DomesticSessionConfig,
  onEvent: (event: DomesticEvent) => void,
  deps: DomesticDeps = {},
): Promise<DomesticSession> {
  const provider = domesticLiveProvider(config.provider);
  if (!provider || !isDoubaoLiveProtocol(provider.protocol)) throw new Error("That is not a Doubao realtime provider.");
  const protocol: DoubaoLiveProtocol = provider.protocol;
  const connect = deps.connect ?? connectSocket;
  const log = deps.log ?? (() => {});
  const now = deps.now ?? (() => Date.now());
  const minGap = Math.max(DOUBAO_MIN_VIDEO_INTERVAL_MS, deps.minVideoIntervalMs ?? DOUBAO_MIN_VIDEO_INTERVAL_MS);
  const closeTimeoutMs = Math.max(1, deps.closeTimeoutMs ?? DOUBAO_CLOSE_TIMEOUT_MS);
  const socket = connect(doubaoUrl(config), doubaoHeaders(config));
  // Registers unexpected-response before the handshake completes: a non-101 answer (429/5xx/401...) reads a
  // bounded body and rejects at once with a classified LiveHandshakeError instead of waiting for the timeout.
  const opened = await waitForHandshake(socket, CONNECT_TIMEOUT_MS);
  if (!opened.ok) {
    try { socket.close(1000, "connect refused"); } catch { /* already gone */ }
    if (opened.diagnosis && opened.refusal) throw new LiveHandshakeError(opened.diagnosis, opened.refusal);
    throw new Error(refusalReason(provider, opened.reason));
  }

  let closed = false;
  let closing = false;
  let ready = false;
  let eventCounter = 1;
  let frameCounter = 0;
  let lastVideoAt = Number.NEGATIVE_INFINITY;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let closeReason = "MengBot hung up";
  let assistantText = "";
  let userText = "";

  function finishClose(): void {
    if (closed) return;
    closed = true;
    ready = false;
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    try { socket.close(1000, closeReason); } catch { /* already gone */ }
  }

  const sendJson = (frame: string): boolean => {
    if (closed || socket.readyState !== OPEN) return false;
    try { socket.send(frame); return true; } catch (error) {
      log(`[live] ${provider!.name} send failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  };

  socket.on("message", (data, isBinary) => {
    if (closed) return;
    // This protocol is pure JSON text. A binary frame is a protocol violation, never PCM and never an action.
    if (isBinary || Buffer.isBuffer(data)) {
      if (isBinary) { log(`[live] ${provider!.name} sent an unexpected binary frame; ignored`); return; }
    }
    const raw = typeof data === "string" ? data : String(data);
    if (closing) {
      if (doubaoEventType(raw) === "session.closed") finishClose();
      return;
    }
    const parsed = readDoubaoEvent(raw);
    if (!parsed) return;
    if (parsed.kind === "ready") {
      ready = true;
      assistantText = "";
      userText = "";
      onEvent(parsed);
      return;
    }
    if (parsed.kind === "transcript") {
      if (!parsed.incremental) {
        if (parsed.role === "assistant") assistantText = ""; else userText = "";
        onEvent({ kind: "transcript", role: parsed.role, text: parsed.text });
        return;
      }
      if (parsed.role === "assistant") assistantText += parsed.text; else userText += parsed.text;
      const text = parsed.role === "assistant" ? assistantText : userText;
      if (text) onEvent({ kind: "transcript", role: parsed.role, text });
      return;
    }
    if (parsed.kind === "speaking") { assistantText = ""; onEvent(parsed); return; }
    if (parsed.kind === "interrupted") { assistantText = ""; onEvent(parsed); return; }
    if (parsed.kind === "ended") { ready = false; onEvent(parsed); return; }
    onEvent(parsed);
  });
  socket.on("error", (error) => {
    if (closed) return;
    log(`[live] ${provider.name} socket error: ${error.message}`);
    if (closing) { finishClose(); return; }
    closed = true;
    ready = false;
    onEvent({ kind: "ended", reason: `${provider.name} dropped the call: ${error.message}` });
  });
  socket.on("close", (code, reason) => {
    if (closed) return;
    closed = true;
    ready = false;
    if (closing) { if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; } return; }
    const text = reason.toString("utf8");
    onEvent({ kind: "ended", reason: text || `${provider.name} ended the call (code ${code}).` });
  });
  // Listeners first, then session.create. Nothing but this create frame leaves before session.created.
  socket.send(doubaoOpeningFrame(config));
  return {
    provider,
    endpoint: doubaoEndpoint(config, provider),
    model: doubaoModel(protocol),
    sendPcm(pcm) {
      if (closed || closing || !ready || socket.readyState !== OPEN || !pcm.length) return;
      sendJson(doubaoAudioFrame(pcm));
    },
    sendVideoFrame(jpeg) {
      if (protocol !== "doubao-realtime" || closed || closing || !ready || socket.readyState !== OPEN) return false;
      if (!jpeg.length || jpeg.length > DOUBAO_MAX_VIDEO_BYTES) return false;
      // JPEG SOI marker: only real camera JPEG frames may be forwarded, never arbitrary audio or text.
      if (jpeg.length < 3 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return false;
      const at = now();
      if (at - lastVideoAt < minGap) return false;
      const nextEvent = eventCounter + 1;
      const frameId = `frame_${frameCounter + 1}`;
      if (!sendJson(doubaoVideoFrame(jpeg, frameId, `event_${nextEvent}`))) return false;
      eventCounter = nextEvent;
      frameCounter += 1;
      lastVideoAt = at;
      return true;
    },
    acknowledgePlayed() { /* The official JSON protocol has no playback receipt. */ },
    completeReply() { /* response.done / response.canceled drive the turn, not local receipts. */ },
    interrupt() {
      // Realtime docs list response.cancel, but the current official demo marks it deprecated and says the
      // server's response.canceled is the barge-in signal. The client only clears its own player.
    },
    commentary() { /* MOSS-only. */ },
    thinking() { /* MOSS-only. */ },
    cancelDelegation() { /* MOSS-only. */ },
    close(reason = "MengBot hung up") {
      if (closed || closing) return;
      closing = true;
      ready = false;
      closeReason = reason;
      if (socket.readyState !== OPEN) { finishClose(); return; }
      eventCounter += 1;
      if (!sendJson(doubaoCloseFrame(`event_${eventCounter}`))) { finishClose(); return; }
      closeTimer = setTimeout(finishClose, closeTimeoutMs);
      closeTimer.unref?.();
    },
  };
}
