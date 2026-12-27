// The page's half of a China-hosted Live call: microphone audio goes up the local bridge socket,
// the provider's speech comes back as PCM and is played as it arrives. Nothing here holds a key:
// the server opens the vendor connection and only audio and captions cross this socket.

import {
  MAX_PENDING_UPLINK_FRAMES,
  Pcm16FramePacketizer,
  StreamingLinearResampler,
  UPLINK_FRAME_MS,
  UplinkFramePacer,
  createPlaybackLevelChain,
  applyUplinkGain,
  liveCaptureConstraints,
  NearFieldVoiceGate,
  micGainToLinear,
  playbackVolumeToLinear,
  uplinkFrameBytes,
  type PlaybackLevelChain,
  type DomesticPlaybackSettings,
} from "./live-audio-dsp";
import {
  DEFAULT_LIVE_AUDIO_PREFERENCES,
  liveAudioPreferences,
  normalizeLiveAudioPreferences,
  subscribeLiveAudioPreferences,
  type LiveAudioPreferences,
} from "./live-audio-prefs";
import { createLiveLatencyTrace, type LiveLatencyFields, type LiveLatencyMark, type LiveLatencyStage } from "../../shared/live-latency";
import {
  LIVE_ACK_TEXT, LIVE_FEEDBACK_STORAGE_KEY, normalizeLiveFeedbackSettings, parseLiveFeedbackSettings, readLiveTaskEvent,
  type LiveFeedbackSettings, type LiveTaskEvent,
} from "../../shared/live-feedback";
import { audioRms, normalizeAudioLevel, type OrbLevels } from "./jarvis-orb-state";
import {
  LIVE_DESKTOP_INTERVAL_MS, LiveCamera, LiveCameraError, acquireBrowserCamera, acquireDesktopScreenFeed, cameraFrameBase64, defaultDesktopFrameCapture,
  liveVideoStatusOfCamera, type CameraFeed, type DesktopFrameCapture, type LiveCameraState, type LiveVideoSource, type LiveVideoSourceEvent,
} from "./live-camera";

export interface DomesticAudioInfo {
  provider: string;
  inputRate: number;
  outputRate: number;
  /** True only for SeedRealtime sessions that declared video frames (persisted camera mode or manual video request). */
  video?: boolean;
}

/** Names one assistant audio chunk on the bridge (the provider's run/turn/chunk ids). */
export interface DomesticAudioContext {
  runId?: string;
  turnId?: string;
  chunkId?: string;
}

/** Non-terminal transport state reported by the bridge while it keeps the call open. */
export interface DomesticAudioStatus {
  state: "reconnecting" | "reconnected" | "failed";
  reason?: string;
  attempt?: number;
  maxAttempts?: number;
  delayMs?: number;
}

/** A recoverable provider/bridge warning: shown to the person, never a reason to end the call. */
export interface DomesticAudioWarning {
  code: string;
  reason: string;
  providerCode?: string;
}

/** Phrases that ask the assistant to stop speaking. `phrases` match inside an utterance, `wholeUtterance` only as the entire utterance. */
export interface BargeInConfig {
  phrases: readonly string[];
  wholeUtterance: readonly string[];
}

export const DEFAULT_BARGE_IN_CONFIG: BargeInConfig = {
  phrases: ["先打断", "打断一下", "打断", "先别说了", "别说了", "打住", "停一下", "先停一下", "暂停一下", "等一下", "等等", "等一等", "停一停"],
  wholeUtterance: ["停", "先停", "暂停", "停停"],
};

/** Complete user sentences that explicitly ask to end the call. Matching is exact after trimming outer punctuation. */
export interface HangUpConfig {
  phrases: readonly string[];
}

export const DEFAULT_HANG_UP_CONFIG: HangUpConfig = {
  phrases: ["结束通话", "结束吧", "挂断", "挂了吧", "不用聊了", "挂了"],
};

/** Why a call ended, when the page can tell more than "the transport closed". */
export interface DomesticAudioEndMeta {
  /** The person ended the call by an explicit final transcript; the normal ended UI applies, never the dropped/error one. */
  userInitiated?: boolean;
}

/** Finality and framing of one provider transcript frame; omitted by older feeds and stand-in tests. */
export interface DomesticTranscriptMeta {
  /** True/false for an explicit final/partial marker; undefined means a completed utterance without a marker. */
  final?: boolean;
  /** True when the text is a delta fragment to append (openai-ws assistant deltas); absent = full running text. */
  delta?: boolean;
  /** Provider event kind: updated/done/revised/output.updated/output.done. */
  kind?: string;
}

export interface DomesticAudioHandlers {
  onReady(info: DomesticAudioInfo): void;
  onCaption(role: "user" | "assistant", text: string, meta?: DomesticTranscriptMeta): void;
  onInterrupted(): void;
  onEnded(reason: string, meta?: DomesticAudioEndMeta): void;
  /** Something the call should say about itself while it stays open: silent reception, for one. */
  onNotice?(text: string): void;
  /** Reconnect progress. These states keep the microphone, player and socket alive. */
  onStatus?(status: DomesticAudioStatus): void;
  /** A recoverable provider problem. Never terminal: the call stays open until the person hangs up. */
  onWarning?(warning: DomesticAudioWarning): void;
  /** Content-free timing marks for this page's leg of the call (first audio chunk received / actually playing). */
  onLatency?(mark: LiveLatencyMark): void;
  /** Lightweight task feedback from the bridge: start acknowledgment request, coarse progress, slow/timeout/cancel/late states. */
  onTask?(event: LiveTaskEvent): void;
  /** Normalized 0..1 loudness of what the microphone captures and what the player is sounding, sampled about 25 times a second. Optional: metering never touches the audio path. */
  onLevel?(levels: OrbLevels): void;
  /** Local camera uplink state for the call's privacy indicator: starting / on / off / denied / unavailable / error. */
  onCamera?(state: LiveCameraState, detail?: string): void;
  /** Unified manual video source state (camera or desktop): off / preparing / on / error, with an optional safe detail. */
  onVideo?(event: LiveVideoSourceEvent): void;
}

export interface DomesticAudio {
  /** Microphone audio stops going up while muted; the provider keeps the session open. */
  mute(muted: boolean): void;
  /** The person interrupted: drop what is queued and tell the provider. */
  interrupt(): void;
  /** Ask the bridge to keep waiting past a soft/hard timeout for the shown task (or every active task when id is omitted). */
  continueWaiting?(taskId?: string): void;
  /** Cancel waiting for one task (or every active task when id is omitted) without hanging up or cutting a playing reply. */
  cancelTask?(taskId?: string): void;
  /** SeedRealtime camera-capable calls only: open (asks permission) or close the local camera now; audio stays live. */
  setCameraEnabled?(enabled: boolean): void;
  /**
   * SeedRealtime video-declared calls only: start/stop one manual source. Enabling desktop while the camera is on closes
   * the camera first (mutually exclusive), and enabling camera closes desktop. Leaving both off keeps the audio session.
   */
  setVideoSource?(source: LiveVideoSource, enabled: boolean): void;
  hangUp(): void;
}

export interface DomesticAudioDeps {
  getUserMedia?(constraints: MediaStreamConstraints): Promise<MediaStream>;
  audioContext?(options?: AudioContextOptions): AudioContext;
  socket?(url: string): WebSocket;
  /** Where the bridge lives; the same origin as the page by default. */
  path?: string;
  /** Optional downlink level overrides. Omitted values use the conservative defaults in live-audio-dsp. */
  playback?: DomesticPlaybackSettings;
  /**
   * Explicit capture/playback preference overrides for embedding and tests. Omitted fields use the built-in
   * defaults, and stored preference changes are not followed. Leave undefined in the app: the call then reads
   * the local preferences once on open and applies every later slider change live.
   */
  audioPreferences?: Partial<LiveAudioPreferences>;
  /** Overrides for the spoken phrases that interrupt the assistant locally. */
  bargeIn?: Partial<BargeInConfig>;
  /** Overrides for the complete sentences that explicitly end the call. */
  hangUp?: Partial<HangUpConfig>;
  /** Explicit page-local feedback preference overrides (tests/embedding). Omitted reads localStorage once on open. */
  feedback?: Partial<LiveFeedbackSettings>;
  /** Test/embedding seam: acquire the camera without a browser getUserMedia; pacing, budget and release stay in LiveCamera. */
  acquireCamera?: () => Promise<CameraFeed>;
  /** Injected desktop-frame provider (defaults to the Electron preload bridge; absent in a plain browser). */
  captureDesktopFrame?: DesktopFrameCapture;
}

/** Folds case, whitespace and punctuation away so “先打断！” and “先 打断” match the same phrase. */
export function normalizeUtterance(text: string): string {
  return typeof text === "string" ? text.replace(/[\s\p{P}\p{S}]+/gu, "").toLowerCase() : "";
}

/** True when a user's transcript asks the assistant to stop. Short cues such as “停” only count as a complete utterance. */
export function isBargeInUtterance(text: string, config: BargeInConfig = DEFAULT_BARGE_IN_CONFIG): boolean {
  const normalized = normalizeUtterance(text);
  if (!normalized) return false;
  if (config.wholeUtterance.some((cue) => normalizeUtterance(cue) === normalized)) return true;
  return config.phrases.some((phrase) => {
    const needle = normalizeUtterance(phrase);
    return needle.length > 0 && normalized.includes(needle);
  });
}

const trimOuterPunctuation = (text: string): string => text.trim().replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "");

/**
 * True only when the whole user sentence is one of the explicit hang-up phrases. Any question mark rejects the
 * sentence outright (even after “挂了吧”), and any extra word makes it longer than the configured phrase.
 */
export function isHangUpUtterance(text: string, config: HangUpConfig = DEFAULT_HANG_UP_CONFIG): boolean {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed || /[?？]/u.test(trimmed)) return false;
  const sentence = trimOuterPunctuation(trimmed).toLowerCase();
  if (!sentence) return false;
  return config.phrases.some((phrase) => {
    const target = trimOuterPunctuation(phrase).toLowerCase();
    return target.length > 0 && sentence === target;
  });
}

/** Float samples to the signed 16-bit little-endian bytes both protocols carry. */
export function toPcm16(samples: Float32Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(new ArrayBuffer(samples.length * 2));
  for (let index = 0; index < samples.length; index++) {
    const clamped = Math.max(-1, Math.min(1, samples[index]!));
    out[index] = Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
  }
  return out;
}

/** Signed 16-bit PCM back to float samples the player takes. */
export function toFloat32(bytes: Int16Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(new ArrayBuffer(bytes.length * 4));
  for (let index = 0; index < bytes.length; index++) out[index] = bytes[index]! / 0x8000;
  return out;
}

export function domesticBridgeUrl(target: { botId: string; threadId: string; video?: LiveVideoSource }, path = "/api/live/domestic"): string {
  const base = typeof location === "undefined" ? "ws://127.0.0.1" : `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}`;
  const query = new URLSearchParams({ botId: target.botId, threadId: target.threadId });
  // Per-call manual video request only: a fixed source name, never a key/token or model id.
  if (target.video === "camera" || target.video === "desktop") query.set("video", target.video);
  return `${base}${path}?${query.toString()}`;
}

function announcedRate(value: unknown, fallback: number): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : fallback;
}

function wholeNumber(value: unknown): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.round(numeric) : undefined;
}

const contextField = (value: unknown): string => (typeof value === "string" ? value.trim().slice(0, 512) : "");

/** Reads the ids a bridge control named. Missing or blank fields are omitted; ids are never invented here. */
function parseAudioContext(value: unknown): DomesticAudioContext | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const context = cleanContext({ runId: contextField(record.runId), turnId: contextField(record.turnId), chunkId: contextField(record.chunkId) });
  return context;
}

function cleanContext(input: { runId?: unknown; turnId?: unknown; chunkId?: unknown }): DomesticAudioContext | undefined {
  const runId = contextField(input.runId);
  const turnId = contextField(input.turnId);
  const chunkId = contextField(input.chunkId);
  const context: DomesticAudioContext = { ...(runId ? { runId } : {}), ...(turnId ? { turnId } : {}), ...(chunkId ? { chunkId } : {}) };
  return Object.keys(context).length ? context : undefined;
}

const completeContext = (context: DomesticAudioContext | undefined): context is Required<DomesticAudioContext> =>
  Boolean(context?.runId && context.turnId && context.chunkId);

const replyKeyOf = (context: DomesticAudioContext | undefined): string | undefined =>
  context?.runId && context.turnId ? `${context.runId}\u0000${context.turnId}` : undefined;

/** Opens the call: one socket to the server, one microphone, one player. */
export async function openDomesticAudio(
  target: { botId: string; threadId: string; video?: LiveVideoSource },
  handlers: DomesticAudioHandlers,
  deps: DomesticAudioDeps = {},
): Promise<DomesticAudio> {
  const socket = (deps.socket ?? ((url: string) => new WebSocket(url)))(domesticBridgeUrl(target, deps.path));
  socket.binaryType = "arraybuffer";
  // inputRate is the provider-facing protocol rate, never the capture hardware's rate. Capture is resampled to it.
  let inputRate = 16_000;
  let outputRate = 24_000;
  let muted = false;
  // Capture-side preferences: local only, never sent anywhere. An explicit override pins them for this call.
  const preferenceOverride = deps.audioPreferences;
  let preferences: LiveAudioPreferences = preferenceOverride
    ? normalizeLiveAudioPreferences(preferenceOverride, DEFAULT_LIVE_AUDIO_PREFERENCES)
    : liveAudioPreferences();
  let uplinkGain = micGainToLinear(preferences.micGainPercent);
  let gate: NearFieldVoiceGate | null = null;
  // An explicit playback.volume (tests or a custom embedding) wins over the local playback slider.
  const pinnedPlaybackVolume = deps.playback?.volume !== undefined;
  let providerReady = false;
  let finished = false;
  let shutDown = false;
  let microphoneStarted = false;
  // What a failed call can say about itself: a notice with the stage beats a silent dead line.
  let stage = "opening the connection";
  let sentFrames = 0;
  let receivedBytes = 0;
  const where = () => `${stage} (sent ${sentFrames} · heard ${receivedBytes} bytes)`;

  const makeContext = deps.audioContext ?? ((options?: AudioContextOptions) => new AudioContext(options));
  const player = makeContext();
  // A page that opens a call without a gesture gets a suspended context: no microphone frames and no sound.
  // Resume whenever the platform allows it, and again on the next pointer or key press.
  const wake = (context: AudioContext | null | undefined) => {
    if (!context || context.state !== "suspended") return;
    void Promise.resolve(context.resume?.()).catch(() => undefined);
  };
  const wakeAll = () => {
    wake(player);
    wake(capture ?? undefined);
  };
  const bargeInConfig: BargeInConfig = {
    phrases: deps.bargeIn?.phrases ?? DEFAULT_BARGE_IN_CONFIG.phrases,
    wholeUtterance: deps.bargeIn?.wholeUtterance ?? DEFAULT_BARGE_IN_CONFIG.wholeUtterance,
  };
  const hangUpConfig: HangUpConfig = { phrases: deps.hangUp?.phrases ?? DEFAULT_HANG_UP_CONFIG.phrases };
  let nextAt = player.currentTime;
  interface PlaybackEntry {
    node: AudioBufferSourceNode;
    buffer: AudioBuffer;
    context?: DomesticAudioContext;
    /** When the player clock says this chunk starts sounding (it may be queued behind earlier chunks). */
    startedAt: number;
    durationMs: number;
    generation: number;
    completed: boolean;
    suppressed: boolean;
    stoppedPlayedMs: number;
  }
  /** Unfinished downlink chunks, in playback order. The first entry is the one currently sounding (or about to). */
  const playing = new Map<AudioBufferSourceNode, PlaybackEntry>();
  /** Recently finished or force-stopped chunks, used to answer a stop that arrives just after playback ended. */
  const settled: PlaybackEntry[] = [];
  const knownNodes: PlaybackEntry[] = [];
  /** Bumped by every forced stop. Late callbacks from an older generation can never acknowledge. */
  let playbackGeneration = 0;
  /** `audio.context` names only the binary frame that follows it. */
  let pendingAudioContext: DomesticAudioContext | undefined;
  /** Once the bridge uses contextual audio, a bare binary is an orphan (or a stale legacy frame) and is not played. */
  let contextualAudio = false;
  /** Replies/chunks already stopped (locally or by the provider). Their late audio is dropped, never re-queued. */
  const suppressedReplies = new Set<string>();
  const suppressedChunks = new Set<string>();
  /** Vendor stop notifications already answered; repeated stop/interrupted frames are idempotent. */
  const handledInterrupts = new Set<string>();
  /** Legacy id-less stops have no reply key; their resolved playback node still identifies a repeated event. */
  const handledInterruptEntries = new WeakSet<PlaybackEntry>();
  let lastReconnectingAttempt: number | undefined;
  let microphone: MediaStream | null = null;
  /** SeedRealtime video uplink (camera or desktop); created only after a ready frame declared video. */
  let camera: LiveCamera | null = null;
  let videoDeclared = false;
  /** Which manual source currently owns the uplink; null when both are off. */
  let activeVideoSource: LiveVideoSource | null = null;
  /** The source a reconnect interrupted; only that source may be asked for again on the next ready. */
  let suspendedVideoSource: LiveVideoSource | null = null;
  /** True only when a reconnect interrupted an actively capturing source: ready may then ask for it again. */
  let cameraSuspendedForReconnect = false;
  let capture: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let muteSink: GainNode | null = null;
  let levelAnalyser: AnalyserNode | null = null;
  let levelBuffer: Float32Array<ArrayBuffer> | null = null;
  let levelTimer: ReturnType<typeof setInterval> | null = null;
  let micRms = 0;
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let resampler: StreamingLinearResampler | null = null;
  let packetizer: Pcm16FramePacketizer | null = null;
  let uplink: UplinkFramePacer | null = null;

  // Stage timings for the page's leg: captions final, first audio chunk of a reply received, and when that chunk
  // actually starts sounding on the player clock. Lines carry only stage names and numbers, never speech or audio.
  const latency = createLiveLatencyTrace({
    tag: "web",
    emit: (line) => { try { console.debug(line); } catch { /* no console in this embedding */ } },
  });
  const markLatency = (stage: LiveLatencyStage, options?: { since?: readonly LiveLatencyStage[]; fields?: LiveLatencyFields }): void => {
    const mark = latency.mark(stage, options);
    try { handlers.onLatency?.(mark); } catch { /* an observer must never break playback */ }
  };
  let latencyReply = 0;
  let replyAudioSeen = false;
  let replyAudioPlayed = false;
  let partialLatencyMarked = false;
  let replyAudioTimer: ReturnType<typeof setTimeout> | null = null;
  const clearReplyAudioTimer = () => {
    if (replyAudioTimer !== null) { clearTimeout(replyAudioTimer); replyAudioTimer = null; }
  };
  /** A new user utterance (or an interruption) starts a new reply: the next audio chunk is its first. */
  const beginLatencyReply = () => {
    latencyReply += 1;
    replyAudioSeen = false;
    replyAudioPlayed = false;
    partialLatencyMarked = false;
    clearReplyAudioTimer();
  };

  // Page-local feedback preferences: explicit overrides for tests/embedding, otherwise the stored JSON preferences.
  const feedbackPreferences: LiveFeedbackSettings = deps.feedback
    ? normalizeLiveFeedbackSettings(deps.feedback)
    : (() => {
      try { return parseLiveFeedbackSettings(globalThis.localStorage?.getItem(LIVE_FEEDBACK_STORAGE_KEY)); } catch { return normalizeLiveFeedbackSettings({}); }
    })();
  /** Tasks whose short acknowledgment was already played/decided; repeats, heartbeats and terminal events never replay it. */
  const ackDecided = new Set<string>();
  let ackOscillators: Array<{ stop?: () => void }> = [];
  let ackMasters: Array<{ disconnect?: () => void }> = [];
  let ackSpeechUsed = false;
  /** Stops the earcon or local spoken acknowledgment now (interrupt, mute, hang-up). Provider audio is untouched here. */
  const stopAck = () => {
    for (const oscillator of ackOscillators) { try { oscillator.stop?.(); } catch { /* already ended */ } }
    ackOscillators = [];
    for (const master of ackMasters) { try { master.disconnect?.(); } catch { /* already detached */ } }
    ackMasters = [];
    if (ackSpeechUsed) {
      ackSpeechUsed = false;
      try { globalThis.speechSynthesis?.cancel?.(); } catch { /* speech synthesis unavailable */ }
    }
  };
  /**
   * The immediate short acknowledgment for a task start. It is deliberately local and tiny: a soft two-note WebAudio
   * earcon (default on) and/or the optional OS-spoken phrase (default off, because the provider's own voice model may
   * also utter a filler). It is scheduled on the player's own clock, never queued into the provider's reply stream, so
   * the answer that follows is not interrupted, delayed or marked as played by it.
   */
  const playTaskAck = () => {
    const wantSound = feedbackPreferences.ackSound;
    const wantSpeech = feedbackPreferences.ackSpeech;
    markLatency("ack.decision", { since: ["task.created", "asr.user_final", "call.ready"], fields: { sound: wantSound, speech: wantSpeech, enabled: wantSound || wantSpeech } });
    if (!wantSound && !wantSpeech) return;
    let playedSound = false;
    let playedSpeech = false;
    if (wantSound) {
      try {
        const audio = player as unknown as {
          currentTime?: number; destination?: AudioDestinationNode; createGain?: () => GainNode; createOscillator?: () => OscillatorNode;
        };
        if (typeof audio.createOscillator === "function" && typeof audio.createGain === "function" && audio.destination) {
          const master = audio.createGain();
          master.gain.value = 0.9;
          master.connect(audio.destination);
          ackMasters.push(master);
          const start = (Number.isFinite(audio.currentTime) ? Number(audio.currentTime) : 0) + 0.01;
          for (const [frequency, offset, duration] of [[880, 0, 0.09], [1174.66, 0.11, 0.14]] as const) {
            const oscillator = audio.createOscillator();
            const envelope = audio.createGain();
            oscillator.type = "sine";
            oscillator.frequency.value = frequency;
            envelope.gain.setValueAtTime(0.0001, start + offset);
            envelope.gain.exponentialRampToValueAtTime(0.11, start + offset + 0.015);
            envelope.gain.exponentialRampToValueAtTime(0.0001, start + offset + duration);
            oscillator.connect(envelope);
            envelope.connect(master);
            oscillator.start(start + offset);
            oscillator.stop(start + offset + duration + 0.03);
            ackOscillators.push({ stop: () => { try { oscillator.stop(); } catch { /* already ended */ } } });
            playedSound = true;
          }
        }
      } catch { playedSound = false; /* no WebAudio output: the visual ack still shows */ }
    }
    if (wantSpeech) {
      try {
        const synth = globalThis.speechSynthesis;
        const Utterance = globalThis.SpeechSynthesisUtterance;
        if (synth && typeof Utterance === "function") {
          const utterance = new Utterance(LIVE_ACK_TEXT);
          utterance.lang = "zh-CN";
          utterance.rate = 1.05;
          utterance.volume = 0.9;
          synth.speak(utterance);
          ackSpeechUsed = true;
          playedSpeech = true;
        }
      } catch { playedSpeech = false; /* speech synthesis is optional */ }
    }
    if (playedSound || playedSpeech) {
      markLatency("filler.play.first", { since: ["task.created", "ack.decision"], fields: { sound: playedSound, speech: playedSpeech } });
    }
  };

  // One optional loudness stage per player, shared by every assistant chunk so its gain detector stays continuous.
  // source -> leveling gain -> compressor acting as a soft limiter -> destination.
  let playbackChain: PlaybackLevelChain | null = null;
  let playbackInput: AudioNode | null = null;
  const playbackInputNode = (): AudioNode => {
    if (playbackInput) return playbackInput;
    // A failed or disabled loudness stage leaves the player on the legacy direct-to-destination path.
    playbackChain = createPlaybackLevelChain(player, {
      ...(deps.playback ?? {}),
      ...(pinnedPlaybackVolume ? {} : { volume: playbackVolumeToLinear(preferences.playbackVolumePercent) }),
    });
    playbackInput = playbackChain?.input ?? player.destination;
    return playbackInput;
  };
  /** The analyser that watches (without altering) the downlink chunks as they sound; built only for listeners. */
  const ensureLevelAnalyser = (): AnalyserNode | null => {
    if (!handlers.onLevel) return null;
    if (levelAnalyser) return levelAnalyser;
    try {
      const analyser = player.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0;
      levelAnalyser = analyser;
      levelBuffer = new Float32Array(analyser.fftSize);
    } catch {
      levelAnalyser = null;
      levelBuffer = null;
    }
    return levelAnalyser;
  };
  const emitLevels = () => {
    if (finished || !handlers.onLevel) return;
    let play = 0;
    if (levelAnalyser && levelBuffer) {
      try {
        levelAnalyser.getFloatTimeDomainData(levelBuffer);
        play = normalizeAudioLevel(audioRms(levelBuffer));
      } catch { /* metering is optional */ }
    }
    const mic = muted ? 0 : normalizeAudioLevel(micRms);
    try { handlers.onLevel({ mic, play }); } catch { /* an observer must never break the call */ }
  };
  // Slider changes reach an already-running call without reopening the microphone, socket or player.
  const applyPreferences = (next: LiveAudioPreferences) => {
    if (finished) return;
    preferences = next;
    uplinkGain = micGainToLinear(next.micGainPercent);
    gate?.setLevel(next.noiseSuppression);
    if (!pinnedPlaybackVolume) playbackChain?.setVolume(playbackVolumeToLinear(next.playbackVolumePercent));
  };
  // The store notifies without arguments; read its current snapshot so the call always applies the latest set.
  const unsubscribePreferences = preferenceOverride ? null : subscribeLiveAudioPreferences(() => applyPreferences(liveAudioPreferences()));

  const rememberKey = (set: Set<string>, key: string) => {
    set.delete(key);
    set.add(key);
    while (set.size > 256) {
      const oldest = set.values().next().value;
      if (oldest === undefined) break;
      set.delete(oldest);
    }
  };
  const suppressContext = (context: DomesticAudioContext | undefined) => {
    const reply = replyKeyOf(context);
    if (reply) rememberKey(suppressedReplies, reply);
    if (context?.chunkId) rememberKey(suppressedChunks, context.chunkId);
  };
  const isSuppressedContext = (context: DomesticAudioContext | undefined): boolean => {
    if (!context) return false;
    if (context.chunkId && suppressedChunks.has(context.chunkId)) return true;
    const reply = replyKeyOf(context);
    return Boolean(reply && suppressedReplies.has(reply));
  };
  const contextSnapshot = (entry: PlaybackEntry | undefined): DomesticAudioContext | undefined =>
    entry?.context ? cleanContext(entry.context) : undefined;
  const rememberSettled = (entry: PlaybackEntry) => {
    settled.push(entry);
    while (settled.length > 64) settled.shift();
  };

  /** Milliseconds actually heard from one chunk: never negative, never more than its buffer, zero for merely queued chunks. */
  const playedMsOf = (entry: PlaybackEntry): number => {
    if (entry.completed) return Math.round(entry.durationMs);
    if (entry.suppressed) return Math.round(entry.stoppedPlayedMs);
    const elapsed = (player.currentTime - entry.startedAt) * 1000;
    const bounded = Number.isFinite(elapsed) ? Math.max(0, Math.min(entry.durationMs, elapsed)) : 0;
    return Math.round(bounded);
  };

  /**
   * Forced stop shared by local barge-in, vendor interruption and final shutdown. Every unfinished node is marked
   * suppressed BEFORE its source is stopped, so the browser's later `onended` can never masquerade as natural completion.
   * Returns the nodes that were still unfinished, in playback order, with their audible progress snapshotted.
   */
  const stopPlayback = (): PlaybackEntry[] => {
    stopAck();
    const stopped = Array.from(playing.values());
    const played = new Map<PlaybackEntry, number>();
    for (const entry of stopped) played.set(entry, playedMsOf(entry));
    for (const entry of stopped) {
      entry.suppressed = true;
      entry.stoppedPlayedMs = played.get(entry) ?? 0;
      suppressContext(entry.context);
      try { entry.node.stop(); } catch { /* already stopped */ }
    }
    clearReplyAudioTimer();
    playing.clear();
    playbackGeneration += 1;
    nextAt = player.currentTime;
    // A context whose binary had not arrived yet also belongs to the reply being abandoned.
    pendingAudioContext = undefined;
    if (stopped[0]) rememberSettled(stopped[0]);
    return stopped;
  };

  const play = (pcm: Int16Array, context?: DomesticAudioContext) => {
    if (!pcm.length) return;
    if (context && isSuppressedContext(context)) return;
    receivedBytes += pcm.length * 2;
    const buffer = player.createBuffer(1, pcm.length, outputRate);
    buffer.copyToChannel(toFloat32(pcm), 0);
    const node = player.createBufferSource();
    node.buffer = buffer;
    node.connect(playbackInputNode());
    const meter = ensureLevelAnalyser();
    if (meter) { try { node.connect(meter); } catch { /* metering is optional */ } }
    const startAt = Math.max(player.currentTime + 0.02, nextAt);
    const firstChunkOfReply = !replyAudioSeen;
    if (firstChunkOfReply) {
      replyAudioSeen = true;
      markLatency("tts.first_audio_received", {
        since: ["asr.user_final", "call.ready"],
        fields: { bytes: pcm.length * 2, sampleRate: outputRate, queuedMs: Math.round(Math.max(0, startAt - player.currentTime) * 1000) },
      });
      // The chunk is scheduled, not yet heard: report when the player clock reaches its start time. A suspended
      // context is not sounding, so wait until it runs; an interruption or shutdown cancels this timer.
      const epoch = latencyReply;
      const queueMs = Math.round(Math.max(0, startAt - player.currentTime) * 1000);
      const announcePlayed = () => {
        replyAudioTimer = null;
        if (finished || epoch !== latencyReply || replyAudioPlayed) return;
        if (player.state === "suspended") { replyAudioTimer = setTimeout(announcePlayed, 50); return; }
        replyAudioPlayed = true;
        markLatency("tts.first_audio_played", {
          since: ["asr.user_final", "call.ready", "tts.first_audio_received"],
          fields: { queueMs },
        });
      };
      replyAudioTimer = setTimeout(announcePlayed, queueMs);
    }
    node.start(startAt);
    nextAt = startAt + buffer.duration;
    const entry: PlaybackEntry = {
      node, buffer, context, startedAt: startAt, durationMs: buffer.duration * 1000,
      generation: playbackGeneration, completed: false, suppressed: false, stoppedPlayedMs: 0,
    };
    playing.set(node, entry);
    knownNodes.push(entry);
    while (knownNodes.length > 128) knownNodes.shift();
    node.onended = () => {
      // Duplicate onended, a forced stop, or a callback from an older playback generation: never an acknowledgement.
      if (entry.completed || entry.suppressed || entry.generation !== playbackGeneration) return;
      if (!playing.has(node)) return;
      entry.completed = true;
      playing.delete(node);
      rememberSettled(entry);
      if (finished || socket.readyState !== socket.OPEN) return;
      // Only a naturally, completely played chunk earns its acknowledgement, echoing exactly the context it arrived with.
      if (completeContext(entry.context)) {
        socket.send(JSON.stringify({ type: "ack", context: { runId: entry.context.runId, turnId: entry.context.turnId, chunkId: entry.context.chunkId } }));
      } else if (!entry.context) {
        // Non-MOSS providers have no chunk ids; keep the old receipt for compatibility (the bridge ignores it).
        socket.send(JSON.stringify({ type: "ack" }));
      }
    };
  };

  /**
   * Works out whose playback a vendor stop refers to and how much of it was really heard. The vendor may name only
   * run/turn; the chunk id comes from the node currently playing (or the one that just finished). With no usable
   * ids at all the frame is omitted: empty ids are never sent.
   */
  const resolveInterruptedTarget = (incoming: DomesticAudioContext | undefined): { context?: DomesticAudioContext; playedMs: number; entry?: PlaybackEntry } => {
    const active = Array.from(playing.values());
    if (incoming?.chunkId) {
      // An explicit chunk id is authoritative: do not substitute a different chunk of the same reply.
      let target = active.find((entry) => entry.context?.chunkId === incoming.chunkId);
      for (let index = knownNodes.length - 1; !target && index >= 0; index--) {
        if (knownNodes[index]!.context?.chunkId === incoming.chunkId) target = knownNodes[index];
      }
      const context = cleanContext({
        runId: incoming.runId ?? target?.context?.runId,
        turnId: incoming.turnId ?? target?.context?.turnId,
        chunkId: incoming.chunkId,
      });
      return { context, playedMs: target ? playedMsOf(target) : 0, ...(target ? { entry: target } : {}) };
    }
    if (incoming?.runId && incoming?.turnId) {
      const reply = replyKeyOf(incoming);
      const target = active.find((entry) => replyKeyOf(entry.context) === reply)
        ?? [...settled].reverse().find((entry) => replyKeyOf(entry.context) === reply);
      return {
        context: cleanContext({ runId: incoming.runId, turnId: incoming.turnId, chunkId: target?.context?.chunkId }),
        playedMs: target ? playedMsOf(target) : 0,
        ...(target ? { entry: target } : {}),
      };
    }
    // Old shape without ids: report on the oldest unfinished chunk, or on the chunk played most recently.
    const target = active[0] ?? settled[settled.length - 1];
    return { context: contextSnapshot(target), playedMs: target ? playedMsOf(target) : 0, ...(target ? { entry: target } : {}) };
  };

  /** The person (or a local keyword) interrupts: silence the old reply first, then tell the provider what was heard. */
  const bargeIn = (reason: string) => {
    if (finished) return;
    void reason; // categorises the local trigger; the bridge's interrupt frame carries measured progress, not a reason.
    const activeHead = playing.values().next().value as PlaybackEntry | undefined;
    const context = contextSnapshot(activeHead);
    const playedMs = activeHead ? playedMsOf(activeHead) : 0;
    stopPlayback();
    beginLatencyReply();
    // Even a just-finished reply is remembered as stopped: late vendor audio for it must not start speaking again.
    suppressContext(context ?? settled[settled.length - 1]?.context);
    if (socket.readyState !== socket.OPEN) return;
    const frame: { type: "interrupt"; playedMs: number; context?: DomesticAudioContext } = { type: "interrupt", playedMs };
    if (context?.runId && context.turnId) frame.context = context;
    socket.send(JSON.stringify(frame));
    // The person interrupted or took over: also stop waiting for any tool task the bot started for this call.
    socket.send(JSON.stringify({ type: "cancel_task" }));
  };

  /** Vendor stop/interrupted: stop immediately, acknowledge the real progress once, and let the next reply play normally. */
  const handleProviderInterrupted = (rawContext: unknown) => {
    const incoming = parseAudioContext(rawContext);
    const target = resolveInterruptedTarget(incoming);
    const key = replyKeyOf(target.context) ?? target.context?.chunkId ?? replyKeyOf(incoming) ?? incoming?.chunkId;
    if (key) {
      if (handledInterrupts.has(key)) return;
      rememberKey(handledInterrupts, key);
    } else if (target.entry) {
      if (handledInterruptEntries.has(target.entry)) return;
      handledInterruptEntries.add(target.entry);
    }
    // Suppress the named reply too, in case its first audio frame has not reached the player yet.
    suppressContext(incoming);
    suppressContext(target.context);
    stopPlayback();
    beginLatencyReply();
    suppressContext(target.context);
    if (target.context?.runId && target.context.turnId && socket.readyState === socket.OPEN) {
      const context: DomesticAudioContext = {
        runId: target.context.runId,
        turnId: target.context.turnId,
        ...(target.context.chunkId ? { chunkId: target.context.chunkId } : {}),
      };
      socket.send(JSON.stringify({ type: "interrupt-ack", context, playedMs: Math.max(0, Math.round(target.playedMs)) }));
    }
    handlers.onInterrupted();
  };

  const reportReconnecting = (reason: unknown, attemptValue: unknown, maxValue: unknown, delayValue?: unknown) => {
    const attempt = wholeNumber(attemptValue);
    const maxAttempts = wholeNumber(maxValue);
    const delayMs = wholeNumber(delayValue);
    // The bridge sends a typed status frame immediately followed by its legacy reconnecting frame for the same attempt.
    if (attempt !== undefined && lastReconnectingAttempt === attempt) return;
    if (attempt !== undefined) lastReconnectingAttempt = attempt;
    stage = "reconnecting to the provider";
    // The call is still open; a "no audio yet" hint must not overwrite or outlive the reconnect hint.
    if (noticeTimer !== null) { clearTimeout(noticeTimer); noticeTimer = null; }
    handlers.onStatus?.({
      state: "reconnecting",
      ...(typeof reason === "string" && reason ? { reason } : {}),
      ...(attempt !== undefined ? { attempt } : {}),
      ...(maxAttempts !== undefined ? { maxAttempts } : {}),
      ...(delayMs !== undefined ? { delayMs } : {}),
    });
  };

  const stopMicrophone = (stream: MediaStream | null) => {
    for (const track of stream?.getTracks() ?? []) { try { track.stop(); } catch { /* already stopped */ } }
  };
  const disconnectQuietly = (node: { disconnect?(): void } | null | undefined) => {
    try { node?.disconnect?.(); } catch { /* already detached */ }
  };
  const closeQuietly = (context: AudioContext | null | undefined) => {
    if (!context) return;
    try { void Promise.resolve(context.close?.()).catch(() => undefined); } catch { /* already closed */ }
  };

  /** Mirrors the local privacy gate to the AV session so already-encoded frames are dropped after camera off. */
  const setCameraGate = (enabled: boolean) => {
    if (!videoDeclared || finished || socket.readyState !== socket.OPEN) return;
    try { socket.send(JSON.stringify({ type: "video_gate", enabled })); } catch { /* closing anyway */ }
  };
  const acquireForSource = async (source: LiveVideoSource): Promise<CameraFeed> => {
    if (source === "desktop") {
      const capture = deps.captureDesktopFrame ?? defaultDesktopFrameCapture();
      if (!capture) throw new LiveCameraError("unavailable", "桌面画面共享仅支持 MengBot 桌面客户端，已保持纯语音通话。");
      return acquireDesktopScreenFeed(capture);
    }
    return deps.acquireCamera ? deps.acquireCamera() : acquireBrowserCamera(deps.getUserMedia ? { getUserMedia: deps.getUserMedia } : {});
  };
  const createVideoController = (source: LiveVideoSource): LiveCamera => {
    let controller!: LiveCamera;
    controller = new LiveCamera({
      acquire: () => acquireForSource(source),
      send: (jpeg) => {
        if (finished || socket.readyState !== socket.OPEN) return false;
        try {
          // Only a compressed JPEG already within the shared budget reaches here; send base64 in a control frame, never log it.
          socket.send(JSON.stringify({ type: "video_frame", image: cameraFrameBase64(jpeg) }));
          return true;
        } catch { return false; }
      },
      ...(source === "desktop" ? { intervalMs: LIVE_DESKTOP_INTERVAL_MS } : {}),
      onState: (rawState, detail) => {
        // A disposed controller replaced by another source must never overwrite the new source's state.
        if (finished || camera !== controller) return;
        if (rawState === "on") setCameraGate(true);
        else if (rawState === "off" || rawState === "denied" || rawState === "unavailable" || rawState === "error") setCameraGate(false);
        const mapped = liveVideoStatusOfCamera(rawState);
        if ((rawState === "off" || mapped === "error") && activeVideoSource === source) activeVideoSource = null;
        try { handlers.onVideo?.({ source, state: mapped, ...(detail !== undefined ? { detail } : {}) }); } catch { /* an observer must never break the call */ }
        // Keep the original P1 camera callback for its privacy hint and existing consumers.
        if (source === "camera") { try { handlers.onCamera?.(rawState, detail); } catch { /* an observer must never break the call */ } }
      },
    });
    return controller;
  };
  const startVideoSource = (source: LiveVideoSource) => {
    if (finished || !videoDeclared) return;
    cameraSuspendedForReconnect = false;
    suspendedVideoSource = null;
    const previous = camera;
    camera = null; // old controller's late onState callbacks are ignored from here on
    try { previous?.dispose(); } catch { /* already released */ }
    activeVideoSource = source;
    const next = createVideoController(source);
    camera = next;
    void next.start();
  };
  const stopVideoSource = (source?: LiveVideoSource) => {
    if (source && activeVideoSource !== source && camera?.state !== "on" && camera?.state !== "starting") {
      // Nothing capturing for that name (already off/error): still report off so the indicator can settle.
      try { handlers.onVideo?.({ source, state: "off" }); } catch { /* observer */ }
      return;
    }
    const previousSource = activeVideoSource ?? source ?? null;
    const controller = camera;
    activeVideoSource = null;
    suspendedVideoSource = null;
    cameraSuspendedForReconnect = false;
    if (!controller) {
      try { handlers.onVideo?.({ source: previousSource, state: "off" }); } catch { /* observer */ }
      return;
    }
    const wasCapturing = controller.state === "on" || controller.state === "starting";
    controller.stop();
    if (!wasCapturing) {
      try { handlers.onVideo?.({ source: previousSource, state: "off" }); } catch { /* observer */ }
    }
  };
  const suspendCameraForReconnect = () => {
    // Abnormal transport drop: stop tracks/timers at once. Only an actively capturing source is remembered so a later
    // ready can ask again; a source the person closed or the browser denied stays closed.
    if (!camera || !activeVideoSource || (camera.state !== "on" && camera.state !== "starting")) return;
    const source = activeVideoSource;
    cameraSuspendedForReconnect = true;
    suspendedVideoSource = source;
    camera.stop(source === "desktop" ? "连接中断，桌面画面已关闭。" : "连接中断，摄像头已关闭。");
  };

  const startMicrophone = async () => {
    stage = "asking for the microphone";
    const getUserMedia = deps.getUserMedia ?? ((constraints: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(constraints));
    const stream = await getUserMedia(liveCaptureConstraints());
    if (finished) { stopMicrophone(stream); return; }
    microphone = stream;
    stage = "recording the microphone";
    const captureContext = makeContext({ sampleRate: inputRate });
    capture = captureContext;
    await Promise.resolve(captureContext.resume?.()).catch(() => undefined);
    if (finished) return;
    const actualCaptureRate = Number.isInteger(captureContext.sampleRate) && captureContext.sampleRate > 0 ? captureContext.sampleRate : inputRate;
    // The context may refuse the requested rate. Keep the protocol rate and convert the hardware rate to it.
    resampler = new StreamingLinearResampler(actualCaptureRate, inputRate);
    // One gate per call. It reads the raw capture level before the user microphone gain is applied.
    gate = new NearFieldVoiceGate(preferences.noiseSuppression, actualCaptureRate);
    packetizer = new Pcm16FramePacketizer(uplinkFrameBytes(inputRate));
    uplink = new UplinkFramePacer({
      intervalMs: UPLINK_FRAME_MS,
      maxPendingFrames: MAX_PENDING_UPLINK_FRAMES,
      send: (frame) => {
        if (finished || muted || socket.readyState !== socket.OPEN) return false;
        socket.send(frame.buffer);
        sentFrames += 1;
        return true;
      },
    });
    source = captureContext.createMediaStreamSource(microphone);
    processor = captureContext.createScriptProcessor(512, 1, 1);
    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      // The raw capture level (before the gate and gain) feeds the orb's microphone halo.
      if (handlers.onLevel) micRms = audioRms(input);
      if (muted || finished || !resampler || !packetizer || !uplink || socket.readyState !== socket.OPEN) return;
      // Near-field gate first (thresholds see the raw microphone level), then the user gain with clipping protection.
      if (gate) gate.process(input);
      applyUplinkGain(input, uplinkGain);
      const resampled = resampler.process(input);
      const frames = packetizer.push(toPcm16(resampled));
      if (frames.length) uplink.enqueue(frames);
    };
    source.connect(processor);
    // A processor node only runs while it reaches the destination; a silent gain keeps it alive unheard.
    muteSink = captureContext.createGain();
    muteSink.gain.value = 0;
    processor.connect(muteSink);
    muteSink.connect(captureContext.destination);
    if (muted) uplink.pause(); else uplink.start();
    if (handlers.onLevel && levelTimer === null) {
      ensureLevelAnalyser();
      levelTimer = setInterval(emitLevels, 40);
    }
  };

  const armSilenceNotice = () => {
    if (noticeTimer !== null) clearTimeout(noticeTimer);
    // A call that connects and then hears nothing must say so, or it looks like a dead line.
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      if (finished || receivedBytes > 0) return;
      handlers.onNotice?.(`连上了，但 25 秒内没有收到任何语音（上行已发 ${sentFrames} 帧，${muted ? "麦克风静音中" : "麦克风开着"}）`);
    }, 25_000);
    (noticeTimer as unknown as { unref?: () => void }).unref?.();
  };

  socket.onmessage = (event: MessageEvent) => {
    if (finished) return;
    if (event.data instanceof ArrayBuffer) {
      // Bind the pending context to exactly this binary frame, whether or not it is played.
      const context = pendingAudioContext;
      pendingAudioContext = undefined;
      // Contextual providers always name their audio. A bare frame here is an orphan or belongs to a stopped reply.
      if (!context && contextualAudio) return;
      play(new Int16Array(event.data), context);
      return;
    }
    if (typeof event.data !== "string") return;
    let message: Record<string, unknown>;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.kind === "ready") {
      stage = "connected, waiting for a reply";
      lastReconnectingAttempt = undefined;
      outputRate = announcedRate(message.outputRate, outputRate);
      // The first ready negotiates the uplink rate. Later ready frames cannot retune an already-running encoder.
      if (!microphoneStarted) inputRate = announcedRate(message.inputRate, inputRate);
      // Mute can be chosen while the provider is still opening. Tell the provider once it is listening.
      if (!providerReady) {
        providerReady = true;
        markLatency("call.ready");
        if (muted && socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "mute", muted: true }));
      }
      armSilenceNotice();
      wakeAll();
      // Only a SeedRealtime session that declared camera frames in session.create ever touches the camera; pure voice
      // calls never call getUserMedia({video}). A denial later keeps this audio call running as pure voice.
      const video = message.video === true;
      handlers.onReady({ provider: String(message.provider ?? ""), inputRate, outputRate, ...(video ? { video: true } : {}) });
      if (video && cameraSuspendedForReconnect && suspendedVideoSource) {
        const resume = suspendedVideoSource;
        startVideoSource(resume);
      } else if (video && !videoDeclared) {
        videoDeclared = true;
        // Persisted cameraMode keeps its P1 auto-camera; a manual per-call request names its own source.
        startVideoSource(target.video === "desktop" ? "desktop" : "camera");
      }
      if (microphoneStarted) return;
      microphoneStarted = true;
      void startMicrophone().catch((error: unknown) => {
        if (finished) return;
        const reason = error instanceof Error ? error.message : String(error);
        shutdown();
        try { socket.close(1000, "microphone unavailable"); } catch { /* already gone */ }
        handlers.onEnded(reason);
      });
    } else if (message.kind === "transcript") {
      const role = message.role === "user" ? "user" : "assistant";
      const text = String(message.text ?? "");
      // Carry the provider's finality/framing to the page: Seeduplex/MOSS send running full text, openai-ws deltas are flagged.
      const meta: DomesticTranscriptMeta = {
        ...(typeof message.final === "boolean" ? { final: message.final } : {}),
        ...(typeof message.transcriptKind === "string" && message.transcriptKind ? { kind: message.transcriptKind } : {}),
        ...(message.delta === true ? { delta: true } : {}),
      };
      if (Object.keys(meta).length) handlers.onCaption(role, text, meta);
      else handlers.onCaption(role, text);
      if (role === "user") {
        // Only a final, done user transcript can end the call; partial, updated, revised and assistant text never can.
        const finalDone = message.final === true && (message.transcriptKind === undefined || message.transcriptKind === "done");
        if (finalDone) {
          markLatency("asr.user_final", { since: ["asr.user_partial_first", "call.ready"], fields: { chars: text.length } });
          beginLatencyReply();
        } else if (!partialLatencyMarked) {
          partialLatencyMarked = true;
          markLatency("asr.user_partial_first", { since: ["call.ready"] });
        }
        if (finalDone && isHangUpUtterance(text, hangUpConfig)) {
          // An explicit hang-up is the same normal end as the hang-up button, never a barge-in or a dropped call.
          endBySpokenRequest();
          return;
        }
        // Local barge-in is decided from the user's own partial/final transcript, without waiting for the model.
        // It stops old playback and sends the interrupt frame only; the microphone, socket and call stay up.
        if (isBargeInUtterance(text, bargeInConfig)) bargeIn("local-keyword");
      }
    } else if (message.kind === "audio.context") {
      contextualAudio = true;
      pendingAudioContext = parseAudioContext(message.context);
    } else if (message.kind === "interrupted") {
      handleProviderInterrupted(message.context);
    } else if (message.kind === "status") {
      const state = String(message.state ?? "");
      if (state === "reconnecting") {
        suspendCameraForReconnect();
        reportReconnecting(message.reason, message.attempt, message.maxAttempts, message.delayMs);
      } else if (state === "reconnected") {
        lastReconnectingAttempt = undefined;
        stage = "connected, waiting for a reply";
        handlers.onStatus?.({ state: "reconnected" });
      } else if (state === "failed") {
        stage = "connection interrupted, keeping the call open";
        suspendCameraForReconnect();
        if (noticeTimer !== null) { clearTimeout(noticeTimer); noticeTimer = null; }
        handlers.onStatus?.({
          state: "failed",
          ...(typeof message.reason === "string" && message.reason ? { reason: message.reason } : {}),
        });
      }
    } else if (message.kind === "reconnecting") {
      suspendCameraForReconnect();
      reportReconnecting(message.reason, message.attempt, message.maxAttempts, message.delayMs);
    } else if (message.kind === "warning") {
      const reason = typeof message.reason === "string" ? message.reason : "";
      const code = typeof message.code === "string" && message.code ? message.code : "provider_warning";
      if (code === "reconnect_exhausted") {
        stage = "connection interrupted, keeping the call open";
        if (noticeTimer !== null) { clearTimeout(noticeTimer); noticeTimer = null; }
      }
      handlers.onWarning?.({
        code,
        reason,
        ...(typeof message.providerCode === "string" && message.providerCode ? { providerCode: message.providerCode } : {}),
      });
    } else if (message.kind === "task") {
      const task = readLiveTaskEvent(message);
      if (!task) return;
      // One short local acknowledgment per task, on its very first running event only: never for heartbeats, stage changes or terminals.
      if (task.phase === "running" && task.ack === true && task.heartbeat !== true && !ackDecided.has(task.id)) {
        if (ackDecided.size > 64) ackDecided.clear();
        ackDecided.add(task.id);
        if (!muted) playTaskAck();
      }
      try { handlers.onTask?.(task); } catch { /* an observer must never break the call */ }
    } else if (message.kind === "ended") {
      if (finished) return;
      const reason = `${String(message.reason ?? "The provider ended the call.")} — ${where()}`;
      shutdown();
      handlers.onEnded(reason);
    }
  };
  socket.onerror = () => {
    if (finished) return;
    const reason = `The call's audio connection failed — ${where()}`;
    shutdown();
    try { socket.close(); } catch { /* already gone */ }
    handlers.onEnded(reason);
  };
  // Browsers only start a suspended context from inside a gesture.
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", wakeAll);
    window.addEventListener("keydown", wakeAll);
  }

  /** Release every resource exactly once, whether the call ended normally, failed, or was hung up. */
  const shutdown = () => {
    if (shutDown) return;
    shutDown = true;
    finished = true;
    unsubscribePreferences?.();
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", wakeAll);
      window.removeEventListener("keydown", wakeAll);
    }
    if (noticeTimer !== null) { clearTimeout(noticeTimer); noticeTimer = null; }
    uplink?.stop();
    packetizer?.reset();
    resampler?.reset();
    if (levelTimer !== null) { clearInterval(levelTimer); levelTimer = null; }
    micRms = 0;
    stopPlayback();
    // Privacy: hang-up, transport error, reset and switching lines all dispose the active video source here (tracks + timers + refs).
    activeVideoSource = null;
    suspendedVideoSource = null;
    camera?.dispose();
    camera = null;
    stopMicrophone(microphone);
    microphone = null;
    gate?.reset();
    gate = null;
    if (processor) processor.onaudioprocess = null;
    disconnectQuietly(processor);
    disconnectQuietly(source);
    disconnectQuietly(muteSink);
    disconnectQuietly(levelAnalyser);
    processor = null;
    source = null;
    muteSink = null;
    levelAnalyser = null;
    levelBuffer = null;
    closeQuietly(capture);
    capture = null;
    playbackChain?.dispose();
    playbackChain = null;
    playbackInput = null;
    closeQuietly(player);
  };
  socket.onclose = () => {
    if (finished) { shutdown(); return; }
    const reason = `The call ended — ${where()}`;
    shutdown();
    handlers.onEnded(reason);
  };

  /** One normal user-initiated teardown shared by the hang-up button and an explicit spoken hang-up request. */
  const hangUpAsUser = () => {
    if (finished) return;
    try {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "close" }));
    } catch { /* closing anyway */ }
    shutdown();
    try { socket.close(1000, "hung up"); } catch { /* already gone */ }
  };
  const endBySpokenRequest = () => {
    if (finished) return;
    hangUpAsUser();
    handlers.onEnded("user hung up", { userInitiated: true });
  };

  const setVideoSource = (source: LiveVideoSource, enabled: boolean): void => {
    if (finished || !videoDeclared) return;
    if (!enabled) {
      if (activeVideoSource !== source) return;
      stopVideoSource(source);
      return;
    }
    // Already capturing/preparing this exact source: idempotent. A different source replaces it (exclusive).
    if (activeVideoSource === source && camera && (camera.state === "on" || camera.state === "starting")) return;
    startVideoSource(source);
  };

  return {
    mute(next: boolean) {
      if (finished || next === muted) return;
      muted = next;
      // Seeduplex ends a call whose microphone goes silent without a mute commit; other providers ignore the control.
      if (providerReady && socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "mute", muted: next }));
      if (next) {
        stopAck();
        uplink?.pause();
      } else {
        uplink?.resume();
      }
      // Never let a partial pre-mute or pre-resume frame bridge into the next unmuted stretch.
      resampler?.reset();
      packetizer?.reset();
      gate?.reset();
    },
    interrupt() {
      bargeIn("local");
    },
    continueWaiting(taskId?: string) {
      if (finished || socket.readyState !== socket.OPEN) return;
      socket.send(JSON.stringify({ type: "task_wait", ...(taskId ? { id: taskId } : {}) }));
    },
    cancelTask(taskId?: string) {
      if (finished || socket.readyState !== socket.OPEN) return;
      socket.send(JSON.stringify({ type: "cancel_task", ...(taskId ? { id: taskId } : {}) }));
    },
    setVideoSource,
    setCameraEnabled(enabled: boolean) { setVideoSource("camera", enabled); },
    hangUp() {
      hangUpAsUser();
    },
  };
}
