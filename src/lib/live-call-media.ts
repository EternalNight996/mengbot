// Its data channel may only send session.close; everything else about the call runs on the harness.
import { useSyncExternalStore } from "react";
import type { LiveCallState, LiveEndReason } from "../../shared/wire";
import { api, ApiError } from "@/state/store";
import { openExternalLink } from "./app-links";
import { endCall, startCall } from "./call";
import { desktopCapabilitiesNow } from "./desktop";
import { t } from "./i18n";
import { openDomesticAudio, type DomesticAudio, type DomesticAudioHandlers } from "./live-domestic-call";
import type { LiveTaskEvent } from "../../shared/live-feedback";
import { EMPTY_LIVE_DIALOG, applyLiveTranscript, interruptLiveDialog, type LiveDialogState } from "./live-dialog";
import { SILENT_LEVELS, audioRms, normalizeAudioLevel, type OrbLevels } from "./jarvis-orb-state";
import { liveCaptureConstraints } from "./live-audio-dsp";
import { domesticLiveProvider, type DomesticLiveProviderId } from "../../shared/live-providers";
import { isInsufficientBalanceReason } from "../../shared/live-call-wire";
import { LIVE_VIDEO_OFF, liveVideoStatusOfCamera, type DesktopFrameCapture, type LiveCameraState, type LiveVideoSource, type LiveVideoState } from "./live-camera";

export type LiveMediaPhase = "idle" | "starting" | "live" | "ending" | "ended" | "failed";

/** Shown instead of a network-fault hint when the gateway closed the call because the balance ran out. */
const BALANCE_INTERRUPTED_HINT = "账户余额不足，通话已中断，请充值后重新通话";
const VIDEO_SWITCH_NOTICE = "正在切换视频通话…";
const VIDEO_LABEL: Readonly<Record<LiveVideoSource, string>> = { camera: "摄像头", desktop: "桌面画面" };

/** Transport health while the call itself keeps running. It is deliberately separate from the terminal `phase`. */
export type LiveConnectionState = "online" | "reconnecting" | "warning" | "failed";

export type LiveCallAction = "retry" | "open-in-browser";

export function isLiveCallRunning(phase: LiveMediaPhase): boolean {
  return phase === "starting" || phase === "live" || phase === "ending";
}

export interface LiveMediaState {
  phase: LiveMediaPhase;
  callId: string | null;
  botId: string | null;
  threadId: string | null;
  startedAt: number | null;
  muted: boolean;
  caption: string;
  heard: string;
  notice: string | null;
  needsKey: boolean;
  busyWith: LiveCallState | null;
  action: LiveCallAction | null;
  hangingUp: boolean;
  /** The notice is the computer refusing the microphone: it comes with Open System Settings. */
  micSettings?: boolean;
  /** Reconnect/provider health of a running call; never used to end or release it. */
  connection?: LiveConnectionState;
  connectionReason?: string | null;
  /** Local camera uplink state of a camera-mode call (absent for pure-voice calls). This is the privacy indicator. */
  camera?: LiveCameraState;
  /** Short camera notice (denied, disconnected, hidden-page stop); never a credential or image. */
  cameraNotice?: string | null;
  /** Manual video controls: camera/desktop each off|preparing|on|error, which source is active, and availability. */
  video?: LiveVideoState;
  /** Latest task feedback shown by the call bar / orb: coarse progress while working, or a brief terminal notice. */
  task?: LiveTaskEvent | null;
  /** Recent real transcript lines for the floating bar; memory only, cleared on hang-up / reset. */
  dialog?: LiveDialogState;
}

export interface LiveMediaDeps {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  createPeer(): RTCPeerConnection;
  request<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T>;
  playRemote(track: MediaStreamTrack): Promise<void> | void;
  stopRemote(): void;
  iceTimeoutMs: number;
  capabilities(): DesktopCapabilities;
  pageMicrophone(): Promise<"allowed" | "refused" | undefined>;
  openInBrowser(url: string): void;
  /** Tests/embedding seam for the Electron main-process desktop frame bridge. */
  captureDesktopFrame?: DesktopFrameCapture;
}

const IDLE: LiveMediaState = {
  phase: "idle", callId: null, botId: null, threadId: null, startedAt: null, muted: false,
  caption: "", heard: "", notice: null, needsKey: false, busyWith: null, action: null, hangingUp: false,
  connection: "online", connectionReason: null, task: null, dialog: EMPTY_LIVE_DIALOG,
};
const CAPTION_CHARS = 240;
const HEARD_CHARS = 160;
const HEARD_CLEAR_MS = 2_500;
const ENDED_NOTICE_MS = 4_000;
const SERVER_CLOSE_GRACE_MS = 3_000;
/** How long a failed/cancelled task line stays in the bar; a late completion gets a little longer because it carries the outcome. */
const TASK_NOTICE_MS = 5_000;
const TASK_LATE_NOTICE_MS = 9_000;
export const MEDIA_CONNECT_TIMEOUT_MS = 20_000;

class LiveUnsupportedError extends Error {}

let audio: HTMLAudioElement | null = null;
const defaults: LiveMediaDeps = {
  getUserMedia: (constraints) => {
    if (!globalThis.navigator?.mediaDevices?.getUserMedia) return Promise.reject(new LiveUnsupportedError(t("call.live.unsupported")));
    return navigator.mediaDevices.getUserMedia(constraints);
  },
  createPeer: () => {
    if (typeof RTCPeerConnection === "undefined") throw new LiveUnsupportedError(t("call.live.unsupported"));
    return new RTCPeerConnection();
  },
  request: (path, init) => api(path, init),
  playRemote: async (track) => {
    audio ??= Object.assign(document.createElement("audio"), { autoplay: true });
    audio.srcObject = new MediaStream([track]);
    await audio.play();
  },
  stopRemote: () => {
    if (audio) audio.srcObject = null;
  },
  iceTimeoutMs: 10_000,
  capabilities: desktopCapabilitiesNow,
  pageMicrophone: async () => {
    try {
      return (await globalThis.window?.ogb?.permStatus?.())?.pageMic;
    } catch {
      return undefined;
    }
  },
  openInBrowser: (url) => void openExternalLink(url).catch(() => undefined),
};
let deps: LiveMediaDeps = defaults;

let state: LiveMediaState = IDLE;
let generation = 0;
let microphone: MediaStream | null = null;
let peer: RTCPeerConnection | null = null;
let channel: RTCDataChannel | null = null;
let heardTimer: ReturnType<typeof setTimeout> | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;
let connectTimer: ReturnType<typeof setTimeout> | null = null;
/** Active tasks plus brief terminal notices, keyed by task id: a delegate turn and a pointer gesture can overlap. */
const liveTasks = new Map<string, LiveTaskEvent>();
const taskNoticeTimers = new Map<string, ReturnType<typeof setTimeout>>();
let stopGestureWait: (() => void) | null = null;
let serverCall: LiveCallState | null = null;
let serverAttached = false;
/** A China-hosted call's audio channel, when the call is not a WebRTC one. */
let domesticAudio: DomesticAudio | null = null;
/** The provider a retry should use: set when a call starts on a China-hosted model. */
let domesticProvider: DomesticLiveProviderId | null = null;
/** The running domestic call's manual video toggle, bound to its current transport; null outside a call. */
let domesticVideoToggle: ((source: LiveVideoSource, enabled: boolean) => Promise<void>) | null = null;
/** True after a ready frame declared video for the current vendor session (so a source can start without reconnecting). */
let domesticLineVideoReady = false;
const watchers = new Set<() => void>();
/** Newest normalized (0..1) mic and downlink levels of the running call; silent when no call runs. */
let callLevels: OrbLevels = { ...SILENT_LEVELS };
const levelWatchers = new Set<(levels: OrbLevels) => void>();
interface StreamMeter { attachRemote(track: MediaStreamTrack): void; stop(): void }
let streamMeter: StreamMeter | null = null;

/** The orb reads this while a call runs; zero when nothing is being captured or played. */
export function liveCallLevels(): OrbLevels {
  return callLevels;
}

/** Notified at most ~25 times a second while the call's levels move. */
export function subscribeLiveCallLevels(watcher: (levels: OrbLevels) => void): () => void {
  levelWatchers.add(watcher);
  return () => { levelWatchers.delete(watcher); };
}

function publishLiveLevels(next: OrbLevels) {
  const mic = Number.isFinite(next.mic) ? Math.max(0, Math.min(1, next.mic)) : 0;
  const play = Number.isFinite(next.play) ? Math.max(0, Math.min(1, next.play)) : 0;
  if (Math.abs(mic - callLevels.mic) < 0.002 && Math.abs(play - callLevels.play) < 0.002) return;
  callLevels = { mic, play };
  for (const watcher of Array.from(levelWatchers)) {
    try { watcher(callLevels); } catch { /* an observer must never disturb a call */ }
  }
}

/** Taps the WebRTC call's local and remote tracks with analysers only; playback and capture stay on their own path. */
function startWebRtcMeter(local: MediaStream): StreamMeter | null {
  const scope = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const AudioContextClass = scope.AudioContext ?? scope.webkitAudioContext;
  if (!AudioContextClass) return null;
  let context: AudioContext;
  try { context = new AudioContextClass(); } catch { return null; }
  let micAnalyser: AnalyserNode;
  let playAnalyser: AnalyserNode;
  try {
    micAnalyser = context.createAnalyser();
    playAnalyser = context.createAnalyser();
    micAnalyser.fftSize = 1024;
    playAnalyser.fftSize = 1024;
    micAnalyser.smoothingTimeConstant = 0;
    playAnalyser.smoothingTimeConstant = 0;
  } catch {
    try { void Promise.resolve(context.close?.()).catch(() => undefined); } catch { /* nothing to close */ }
    return null;
  }
  let stopped = false;
  let remoteAttached = false;
  let micSource: MediaStreamAudioSourceNode | null = null;
  let playSource: MediaStreamAudioSourceNode | null = null;
  try {
    micSource = context.createMediaStreamSource(local);
    micSource.connect(micAnalyser);
  } catch { /* a stand-in stream (tests) leaves the microphone quiet */ }
  const micBuffer = new Float32Array(micAnalyser.fftSize);
  const playBuffer = new Float32Array(playAnalyser.fftSize);
  const wake = () => { try { if (context.state === "suspended") void Promise.resolve(context.resume?.()).catch(() => undefined); } catch { /* no audio device */ } };
  wake();
  const timer = setInterval(() => {
    if (stopped) return;
    let mic = 0;
    let play = 0;
    try { micAnalyser.getFloatTimeDomainData(micBuffer); mic = normalizeAudioLevel(audioRms(micBuffer)); } catch { /* not running */ }
    try {
      if (remoteAttached) {
        playAnalyser.getFloatTimeDomainData(playBuffer);
        play = normalizeAudioLevel(audioRms(playBuffer));
      }
    } catch { /* not running */ }
    publishLiveLevels({ mic, play });
  }, 40);
  return {
    attachRemote(track) {
      if (stopped || remoteAttached || !track) return;
      try {
        const remote = new MediaStream();
        remote.addTrack(track);
        playSource = context.createMediaStreamSource(remote);
        playSource.connect(playAnalyser);
        remoteAttached = true;
        wake();
      } catch { /* metering is optional; the call keeps its own playback */ }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      for (const node of [micSource, playSource, micAnalyser, playAnalyser]) {
        try { node?.disconnect(); } catch { /* already detached */ }
      }
      micSource = null;
      playSource = null;
      try { void Promise.resolve(context.close?.()).catch(() => undefined); } catch { /* already closed */ }
    },
  };
}

function set(patch: Partial<LiveMediaState>) {
  state = { ...state, ...patch };
  // Video controls belong to one running call only: hang-up, end, failure and reset leave no stale on/error indicator.
  if ((state.phase === "idle" || state.phase === "ended" || state.phase === "failed") && !("video" in patch)) {
    state = { ...state, video: undefined, camera: undefined, cameraNotice: undefined };
  }
  for (const watcher of Array.from(watchers)) watcher();
}

export function liveMedia(): LiveMediaState {
  return state;
}

/** One function for every consumer, so useSyncExternalStore never resubscribes on a render. */
export function subscribeLiveMedia(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export function useLiveMedia(): LiveMediaState {
  return useSyncExternalStore(subscribeLiveMedia, liveMedia, liveMedia);
}

export function configureLiveMedia(overrides: Partial<LiveMediaDeps>): void {
  deps = { ...defaults, ...overrides };
}

export function resetLiveMedia(): void {
  release();
  generation += 1;
  deps = defaults;
  state = IDLE;
  serverCall = null;
  serverAttached = false;
  callLevels = { ...SILENT_LEVELS };
}

export function applyCaption(current: { caption: string; heard: string }, event: { type?: unknown; delta?: unknown }): { caption: string; heard: string } {
  const delta = typeof event.delta === "string" ? event.delta : "";
  if (event.type === "session.output_transcript.delta") return { caption: (current.caption + delta).slice(-CAPTION_CHARS), heard: "" };
  if (event.type === "session.input_transcript.delta") return { caption: current.caption, heard: (current.heard + delta).slice(-HEARD_CHARS) };
  return current;
}

export function endNotice(reason: LiveEndReason | undefined): { text: string; dropped: boolean } {
  switch (reason) {
    case "idle": return { text: t("call.live.endedIdle"), dropped: false };
    case "expired": return { text: t("call.live.endedExpired"), dropped: false };
    case "content": return { text: t("call.live.endedContent"), dropped: false };
    case "deleted": return { text: t("call.live.endedDeleted"), dropped: false };
    case "shutdown": return { text: t("call.live.endedShutdown"), dropped: false };
    case "signed-out": return { text: t("call.live.endedSignedOut"), dropped: false };
    case "remote-hangup":
    case "connection-lost":
    case "sideband-lost":
    case "error": return { text: t("call.live.dropped"), dropped: true };
    default: return { text: t("call.live.ended"), dropped: false };
  }
}

function inWebBrowser(capabilities: DesktopCapabilities): boolean {
  return capabilities.dictation.reasonCode === "desktop-app-required";
}

function micBlocked(capabilities: DesktopCapabilities, pageMic: "allowed" | "refused" | undefined): { notice: string; action: LiveCallAction; micSettings?: true } {
  if (pageMic === "refused" || (pageMic === undefined && capabilities.dictation.reasonCode === "remote-server")) {
    return { notice: t("call.live.micAppRefused"), action: "open-in-browser" };
  }
  return inWebBrowser(capabilities) ? { notice: t("call.live.micBlockedBrowser"), action: "retry" }
    : { notice: t("call.live.micBlocked"), action: "retry", micSettings: true };
}

function liveClient(capabilities: DesktopCapabilities): "desktop" | "web" {
  return inWebBrowser(capabilities) ? "web" : "desktop";
}

function clearTaskNoticeTimer(id?: string): void {
  if (id !== undefined) {
    const timer = taskNoticeTimers.get(id);
    if (timer !== undefined) { clearTimeout(timer); taskNoticeTimers.delete(id); }
    return;
  }
  for (const timer of taskNoticeTimers.values()) clearTimeout(timer);
  taskNoticeTimers.clear();
}

function clearLiveTasks(): void {
  clearTaskNoticeTimer();
  liveTasks.clear();
}

const isLiveTaskActive = (task: LiveTaskEvent): boolean => task.phase === "running" || task.phase === "slow" || task.phase === "timed_out";

/**
 * Merges every tracked operation into the single task line the call bar and orb render: the newest active operation wins,
 * and when it finishes the next still-active one (for example a delegate turn running beside a pointer gesture) appears
 * at once. Brief terminal notices are shown only when nothing is active. Stale events for old ids never clear a new task.
 */
function publishVisibleTask(): void {
  let active: LiveTaskEvent | null = null;
  let notice: LiveTaskEvent | null = null;
  for (const task of liveTasks.values()) {
    if (isLiveTaskActive(task)) {
      if (!active || task.seq >= active.seq) active = task;
    } else if (!notice || task.seq >= notice.seq) notice = task;
  }
  const visible = active ?? notice ?? null;
  if (state.task !== visible) set({ task: visible });
}

function expireTaskAfterNotice(task: LiveTaskEvent): void {
  const existing = taskNoticeTimers.get(task.id);
  if (existing !== undefined) clearTimeout(existing);
  const timer = setTimeout(() => {
    taskNoticeTimers.delete(task.id);
    const current = liveTasks.get(task.id);
    if (current && current.phase === task.phase) { liveTasks.delete(task.id); publishVisibleTask(); }
  }, task.phase === "late_completed" ? TASK_LATE_NOTICE_MS : TASK_NOTICE_MS);
  taskNoticeTimers.set(task.id, timer);
}

/** Folds one task feedback event into the tracked set; completed tasks disappear at once, terminal notices fade. */
function applyLiveTask(event: LiveTaskEvent): void {
  if (event.phase === "completed") {
    liveTasks.delete(event.id);
    clearTaskNoticeTimer(event.id);
    publishVisibleTask();
    return;
  }
  clearTaskNoticeTimer(event.id);
  liveTasks.set(event.id, event);
  if (!isLiveTaskActive(event)) expireTaskAfterNotice(event);
  publishVisibleTask();
}

/** Person chose "keep waiting" after a soft/hard timeout: extend the bridge's patience and clear the slow notice at once. */
export function continueWaitingLiveTask(taskId?: string): void {
  if (!isLiveCallRunning(state.phase)) return;
  domesticAudio?.continueWaiting?.(taskId);
  const targetId = taskId ?? state.task?.id;
  const current = targetId ? liveTasks.get(targetId) : undefined;
  if (!current) return;
  if (current.phase !== "slow" && current.phase !== "timed_out") return;
  clearTaskNoticeTimer(current.id);
  liveTasks.set(current.id, { ...current, phase: "running", heartbeat: false, extended: true, canWait: false, canCancel: true });
  publishVisibleTask();
}

/** Person cancelled a waiting task (not the call): stop waiting in the bridge and show the cancelled state at once. */
export function cancelLiveTask(taskId?: string): void {
  if (!isLiveCallRunning(state.phase)) return;
  domesticAudio?.cancelTask?.(taskId);
  const targetId = taskId ?? state.task?.id;
  const current = targetId ? liveTasks.get(targetId) : undefined;
  if (!current) return;
  if (current.phase === "completed" || current.phase === "failed" || current.phase === "cancelled" || current.phase === "late_completed") return;
  const cancelled: LiveTaskEvent = { ...current, phase: "cancelled", heartbeat: false, canWait: false, canCancel: false };
  liveTasks.set(current.id, cancelled);
  expireTaskAfterNotice(cancelled);
  publishVisibleTask();
}

/**
 * Manual interrupt or user takeover: immediately stop local playback and tell the provider, and locally mark every
 * active task cancelled (the bridge confirms each with its own terminal event). External actions already performed
 * cannot be undone; only MengBot-side waiting and pointer gestures are stopped.
 */
export function interruptLiveCall(): void {
  if (!isLiveCallRunning(state.phase)) return;
  domesticAudio?.interrupt();
  let changed = false;
  for (const task of [...liveTasks.values()]) {
    if (!isLiveTaskActive(task)) continue;
    const cancelled: LiveTaskEvent = { ...task, phase: "cancelled", heartbeat: false, canWait: false, canCancel: false };
    liveTasks.set(task.id, cancelled);
    expireTaskAfterNotice(cancelled);
    changed = true;
  }
  if (changed) publishVisibleTask();
}

/** A call on a China-hosted realtime model: its audio runs over the bridge socket, and its captions
 * are the provider's own transcripts. The bot's turns are not bridged into this call yet. */
async function startDomesticLiveCall(target: { botId: string; threadId: string }, provider: DomesticLiveProviderId): Promise<void> {
  release();
  const mine = ++generation;
  serverAttached = false;
  domesticLineVideoReady = false;
  // Manual camera/desktop video is offered only on the MengBot aggregate domestic call (it can reopen on SeedRealtime AV).
  const manualVideoAvailable = provider === "mengbot";
  const desktopCapture = deps.captureDesktopFrame ?? (typeof window !== "undefined" ? (window as unknown as { ogb?: { jarvis?: { captureDesktopFrame?: unknown } } }).ogb?.jarvis?.captureDesktopFrame : undefined);
  const desktopAvailable = manualVideoAvailable && typeof desktopCapture === "function";
  const initialVideo: LiveVideoState = {
    ...LIVE_VIDEO_OFF, available: manualVideoAvailable, desktopAvailable,
    reason: manualVideoAvailable ? null : "手动摄像头/桌面视频仅支持 MengBot 聚合实时通话",
  };
  set({ ...IDLE, phase: "starting", botId: target.botId, threadId: target.threadId, video: initialVideo });
  startCall(target.botId);
  // Status hints belong to the live call bar's existing notice slot; they never replace the running phase.
  let connectionHint: string | null = null;
  let switchingToVideo: { source: LiveVideoSource; token: number } | null = null;
  let videoSwitchSerial = 0;
  let recoveryNotice: string | null = null;
  let transportSerial = 0;
  const showConnectionHint = (text: string, connection: LiveConnectionState, reason: string | null) => {
    connectionHint = text;
    set({ connection, connectionReason: reason, notice: text });
  };
  const clearConnectionHint = () => {
    if (connectionHint === null) return;
    const mineHint = connectionHint;
    connectionHint = null;
    if (state.notice === mineHint) set({ notice: null });
  };
  const handlers: DomesticAudioHandlers = {
      onReady(info) {
        if (mine !== generation) return;
        domesticLineVideoReady = info.video === true;
        // A reconnect's repeated ready keeps the original start time and the already-running microphone.
        clearConnectionHint();
        if (recoveryNotice) recoveryNotice = null;
        // A successful manual switch reaches ready on the new SeedRealtime AV session; its capture state follows onVideo.
        switchingToVideo = null;
        const clearSwitch = state.notice === VIDEO_SWITCH_NOTICE ? { notice: null } : {};
        set({ phase: "live", startedAt: state.startedAt ?? Date.now(), connection: "online", connectionReason: null, ...clearSwitch });
      },
      onCaption(role, text, meta) {
        if (mine !== generation) return;
        const dialog = applyLiveTranscript(state.dialog, { role, text, final: meta?.final, delta: meta?.delta, kind: meta?.kind }, Date.now());
        set(role === "user" ? { heard: text.slice(-HEARD_CHARS), dialog } : { caption: text.slice(-CAPTION_CHARS), dialog });
      },
      onInterrupted() {
        if (mine !== generation) return;
        set({ caption: "", heard: "", dialog: interruptLiveDialog(state.dialog) });
      },
      onStatus(status) {
        if (mine !== generation) return;
        if (status.state === "reconnecting") {
          const progress = status.attempt !== undefined && status.maxAttempts !== undefined ? `（第 ${status.attempt}/${status.maxAttempts} 次）` : "";
          // A gateway that closed the call for an unpaid balance is an account problem, never a flaky network.
          const hint = isInsufficientBalanceReason(status.reason) ? "账户余额不足，正在重新确认…" : `连接波动，正在重连…${progress}`;
          showConnectionHint(hint, "reconnecting", status.reason ?? null);
        } else if (status.state === "reconnected") {
          clearConnectionHint();
          set({ connection: "online", connectionReason: null });
        } else if (status.state === "failed") {
          const hint = isInsufficientBalanceReason(status.reason) ? BALANCE_INTERRUPTED_HINT : "连接暂时中断，仍在保留通话";
          showConnectionHint(hint, "failed", status.reason ?? null);
        }
      },
      onWarning(warning) {
        if (mine !== generation) return;
        if (warning.code === "reconnect_exhausted") {
          showConnectionHint("连接暂时中断，仍在保留通话", "failed", warning.reason || state.connectionReason || null);
          return;
        }
        if (warning.code === "insufficient_balance" || isInsufficientBalanceReason(warning.reason)) {
          showConnectionHint(BALANCE_INTERRUPTED_HINT, "failed", warning.reason || state.connectionReason || null);
          return;
        }
        // Keep the stronger "interrupted" state visible until the bridge reports ready again.
        if (state.connection === "failed") return;
        const detail = warning.reason.trim();
        const text = detail ? `通话仍在继续（${warning.code}）：${detail}` : `通话仍在继续（${warning.code}）`;
        showConnectionHint(text, "warning", detail || warning.code);
      },
      onEnded(reason, meta) {
        if (mine !== generation) return;
        domesticAudio = null;
        domesticLineVideoReady = false;
        // A manual switch that could not open on SeedRealtime is not a dropped call: restore the pure-voice line.
        if (switchingToVideo) {
          const failed = switchingToVideo;
          switchingToVideo = null;
          void recoverFromVideoFailure(failed.source);
          return;
        }
        if (recoveryNotice) {
          const notice = recoveryNotice;
          recoveryNotice = null;
          finish({ text: notice, dropped: true }, notice);
          return;
        }
        if (meta?.userInitiated) {
          // An explicit spoken hang-up takes the normal ended path: no dropped notice, retry action or error UI.
          finish({ text: t("call.live.ended"), dropped: false });
          return;
        }
        finish({ text: reason, dropped: true }, reason);
      },
      onNotice(text) {
        if (mine !== generation) return;
        // A transient reception hint never hides reconnect/warning/failed status until the call is healthy again.
        if (state.connection && state.connection !== "online") return;
        set({ notice: text });
      },
      onLevel(levels) {
        if (mine !== generation) return;
        publishLiveLevels(levels);
      },
      onTask(event) {
        if (mine !== generation) return;
        applyLiveTask(event);
      },
      onVideo(event) {
        if (mine !== generation) return;
        const previous = state.video ?? initialVideo;
        const source = event.source;
        const mapped = event.state;
        let next: LiveVideoState;
        if (source === null) {
          next = { ...previous, camera: "off", desktop: "off", active: null, notice: mapped === "error" ? (event.detail ?? null) : null };
        } else if (mapped === "preparing" || mapped === "on" || mapped === "error") {
          next = {
            ...previous, [source]: mapped, [source === "camera" ? "desktop" : "camera"]: "off",
            active: mapped === "error" ? null : source,
            notice: mapped === "error" ? (event.detail ?? null) : null,
          };
        } else {
          next = { ...previous, [source]: "off", active: previous.active === source ? null : previous.active, notice: event.detail ?? null };
        }
        // The old camera callback owns camera notices; desktop and source-switch notice cleanup happen here.
        if (source === "desktop" || mapped === "preparing" || mapped === "on" || source === null) {
          const detailText = source === "desktop" && mapped === "error" ? (event.detail ?? "桌面画面不可用，已保持纯语音通话。") : event.detail ?? null;
          const showText = mapped === "error" || (mapped === "off" && Boolean(detailText)) ? detailText : null;
          const show = showText !== null && (state.connection ?? "online") === "online" && (source === "desktop" || mapped === "error") ? { notice: showText } : {};
          // Starting/stopping clears only a notice this video system itself wrote earlier.
          const clear = (mapped === "preparing" || mapped === "on" || mapped === "off") && showText === null && state.notice !== null && state.notice === state.video?.notice ? { notice: null } : {};
          set({ video: next, ...show, ...clear });
        } else {
          set({ video: next });
        }
      },
      onCamera(cameraState, detail) {
        if (mine !== generation) return;
        // Legacy/direct camera events still feed the unified video state (real controllers also emit onVideo first).
        if (state.video) {
          const current = state.video;
          const mapped = liveVideoStatusOfCamera(cameraState);
          const activeSource = mapped === "on" || mapped === "preparing" ? "camera" as const : current.active === "camera" ? null : current.active;
          const next: LiveVideoState = {
            ...current, camera: mapped,
            ...(mapped === "on" || mapped === "preparing" ? { desktop: "off" as const } : {}),
            active: activeSource, notice: mapped === "error" ? (detail ?? null) : mapped === "off" ? (detail ?? null) : null,
          };
          if (next.camera !== current.camera || next.desktop !== current.desktop || next.active !== current.active || next.notice !== current.notice) set({ video: next });
        }
        if (cameraState === "starting" || cameraState === "on") {
          const clear = state.notice !== null && state.notice === state.cameraNotice ? { notice: null } : {};
          set({ camera: cameraState, cameraNotice: null, ...clear });
          return;
        }
        const text = detail ?? (cameraState === "off" ? null : "摄像头已关闭，继续纯语音通话。");
        // A camera problem is shown plainly; the audio call keeps running on the same provider (no vendor switch).
        const show = text !== null && (state.connection ?? "online") === "online" ? { notice: text } : {};
        // Turning the camera off clears only this camera's own earlier notice, never a transport hint.
        const clear = text === null && state.notice !== null && state.notice === state.cameraNotice ? { notice: null } : {};
        set({ camera: cameraState, cameraNotice: text, ...show, ...clear });
      },
  };

  /** Opens one local bridge socket with the shared handlers. A stale reply is closed instead of replacing the current transport. */
  const openTransport = async (video?: LiveVideoSource): Promise<DomesticAudio | null> => {
    const serial = ++transportSerial;
    const opened = await openDomesticAudio(
      { ...target, ...(video ? { video } : {}) },
      handlers,
      deps.captureDesktopFrame ? { captureDesktopFrame: deps.captureDesktopFrame } : {},
    );
    if (mine !== generation || serial !== transportSerial) { try { opened.hangUp(); } catch { /* stale transport */ } return null; }
    domesticAudio = opened;
    return opened;
  };

  const showVideoFailure = (source: LiveVideoSource, message: string) => {
    const previous = state.video ?? initialVideo;
    set({
      video: { ...previous, [source]: "error", active: null, notice: message },
      ...((state.connection ?? "online") === "online" ? { notice: message } : {}),
    });
  };

  /** Manual switch could not reach SeedRealtime: reopen the normal pure-voice line; never leave a dead call state. */
  async function recoverFromVideoFailure(source: LiveVideoSource): Promise<void> {
    if (mine !== generation) return;
    domesticLineVideoReady = false;
    const message = `无法切换到${VIDEO_LABEL[source]}视频通话，已恢复纯语音通话。`;
    showVideoFailure(source, message);
    recoveryNotice = message;
    try {
      await openTransport();
    } catch (error) {
      if (mine !== generation) return;
      recoveryNotice = null;
      const detail = error instanceof Error ? error.message : String(error);
      finish({ text: message, dropped: true }, detail ? `${message} ${detail}` : message);
    }
  }

  // One manual source at a time. On a SeedRealtime session that already declared video, starting/switching is local
  // (no reconnect); a pure-voice Seeduplex call is reopened once on the aggregate AV route. Turning video off never
  // reconnects: the call stays on its current line until hang-up, and the next new call returns to the default route.
  domesticVideoToggle = async (source: LiveVideoSource, enabled: boolean): Promise<void> => {
    if (mine !== generation || !manualVideoAvailable || !isLiveCallRunning(state.phase) || state.phase === "ending") return;
    if (switchingToVideo) {
      // Clicking the preparing source again cancels: drop the half-opened AV transport and return to pure voice.
      if (!enabled && switchingToVideo.source === source) {
        switchingToVideo = null;
        videoSwitchSerial += 1;
        const pending = domesticAudio;
        domesticAudio = null;
        domesticLineVideoReady = false;
        const current = state.video ?? initialVideo;
        set({
          video: { ...current, [source]: "off", active: current.active === source ? null : current.active, notice: null },
          ...(state.notice === VIDEO_SWITCH_NOTICE ? { notice: null } : {}),
        });
        try { pending?.hangUp(); } catch { /* closing the pending AV transport */ }
        recoveryNotice = "正在恢复纯语音通话…";
        try { await openTransport(); } catch {
          if (mine !== generation) return;
          recoveryNotice = null;
          finish({ text: "已取消视频切换，但纯语音线路未能恢复。", dropped: true }, "已取消视频切换，但纯语音线路未能恢复。");
        }
      }
      return;
    }
    if (!enabled) {
      if (domesticLineVideoReady) { domesticAudio?.setVideoSource?.(source, false); return; }
      const current = state.video ?? initialVideo;
      if (current[source] !== "off" || current.active !== null) {
        set({ video: { ...current, [source]: "off", active: current.active === source ? null : current.active, notice: null } });
      }
      return;
    }
    if (domesticLineVideoReady) { domesticAudio?.setVideoSource?.(source, true); return; }
    const token = ++videoSwitchSerial;
    switchingToVideo = { source, token };
    const current = state.video ?? initialVideo;
    // Only the pressed/source icon changes while the switch is negotiated. A transient full-width notice would
    // reflow the call bar (and repaint the page) on every toggle, so keep the existing UI and let the video frame
    // publish the icon's real preparing/on/error state.
    set({
      video: { ...current, camera: source === "camera" ? "preparing" : "off", desktop: source === "desktop" ? "preparing" : "off", active: source as LiveVideoSource | null, notice: null },
    });
    const previous = domesticAudio;
    domesticAudio = null;
    domesticLineVideoReady = false;
    try { previous?.hangUp(); } catch { /* closing the old pure-voice transport anyway */ }
    try {
      const opened = await openTransport(source);
      if (switchingToVideo?.token !== token) {
        // Cancelled (or superseded) while opening: never leave a late transport attached.
        if (opened && domesticAudio === opened) domesticAudio = null;
        try { opened?.hangUp(); } catch { /* stale */ }
        return;
      }
      if (!opened) return;
    } catch {
      if (mine !== generation) return;
      switchingToVideo = null;
      await recoverFromVideoFailure(source);
    }
  };

  try {
    const opened = await openTransport();
    if (!opened) return;
  } catch (error) {
    if (mine !== generation) return;
    const failed = { ...IDLE, phase: "failed" as const, botId: target.botId, threadId: target.threadId };
    if (error instanceof DOMException && error.name === "NotFoundError") return set({ ...failed, notice: t("call.live.micMissing"), action: "retry" });
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      const pageMic = await deps.pageMicrophone();
      if (mine !== generation) return;
      return set({ ...failed, ...micBlocked(deps.capabilities(), pageMic) });
    }
    set({ ...failed, action: "retry", notice: error instanceof Error ? error.message : String(error) });
  }
}

export async function startLiveCall(target: { botId: string; threadId: string }, options: { domestic?: DomesticLiveProviderId } = {}): Promise<void> {
  if (isLiveCallRunning(state.phase)) return;
  domesticProvider = options.domestic ?? null;
  if (options.domestic) return startDomesticLiveCall(target, options.domestic);
  release();
  const mine = ++generation;
  serverAttached = false;
  set({ ...IDLE, phase: "starting", botId: target.botId, threadId: target.threadId });
  startCall(target.botId);
  try {
    // Same browser voice cleanup the domestic pipeline requests: echo cancellation, noise suppression, AGC.
    const stream = await deps.getUserMedia(liveCaptureConstraints());
    if (mine !== generation) return void stream.getTracks().forEach((track) => track.stop());
    microphone = stream;
    for (const track of stream.getAudioTracks()) track.enabled = !state.muted;
    streamMeter?.stop();
    streamMeter = startWebRtcMeter(stream);
    const connection = deps.createPeer();
    peer = connection;
    connection.ontrack = (event) => {
      if (mine !== generation) return;
      streamMeter?.attachRemote(event.track);
      void Promise.resolve(deps.playRemote(event.track)).catch(() => {
        if (mine !== generation) return;
        set({ notice: t("call.live.clickToHear") });
        playOnGesture(mine, event.track);
      });
    };
    connection.onconnectionstatechange = () => {
      if (mine !== generation) return;
      if (connection.connectionState === "connected") stopConnectWait();
      else if (connection.connectionState === "failed") void dropped(t("call.live.dropped"));
    };
    for (const track of stream.getAudioTracks()) connection.addTrack(track, stream);
    // the event channel must exist before the offer is created
    const events = connection.createDataChannel("oai-events");
    channel = events;
    events.onopen = () => {
      if (mine === generation) goLiveWhenReady();
    };
    events.onmessage = (event) => {
      if (mine === generation) onChannelMessage(event.data);
    };
    await connection.setLocalDescription(await connection.createOffer());
    await iceGathered(connection, deps.iceTimeoutMs);
    if (mine !== generation) return;
    const sdp = connection.localDescription?.sdp;
    if (!sdp) throw new Error(t("call.live.noOffer"));
    const result = await deps.request<{ call: LiveCallState; transport: { sdp: string } }>("/api/live/session", {
      method: "POST",
      body: JSON.stringify({ botId: target.botId, threadId: target.threadId, sdp, client: liveClient(deps.capabilities()) }),
      timeoutMs: 35_000,
    });
    if (mine !== generation) {
      void endOnServer(result.call.callId);
      return;
    }
    const seen = serverCall;
    set({ callId: result.call.callId });
    applyServerCall(result.call);
    // The SSE frame can overtake this response; it was ignored then because the id was not known yet.
    if (seen?.callId === result.call.callId) applyServerCall(seen);
    if (mine !== generation) return;
    await connection.setRemoteDescription({ type: "answer", sdp: result.transport.sdp });
    if (mine !== generation) return;
    if (connection.connectionState !== "connected") {
      connectTimer = setTimeout(() => {
        if (mine === generation) void dropped(t("call.live.droppedNoAudio"));
      }, MEDIA_CONNECT_TIMEOUT_MS);
    }
  } catch (error) {
    if (mine !== generation) return;
    const body = error instanceof ApiError ? (error.body as { needsKey?: boolean; activeCall?: LiveCallState } | undefined) : undefined;
    if (state.callId) void endOnServer(state.callId);
    release();
    // The client store can lag the server right after boot and omit live.provider. The server refused WebRTC because
    // the call it resolved is China-hosted: re-read that same /api/config and continue on its own audio channel
    // instead of showing an English transport-mismatch error.
    const raw = error instanceof ApiError ? (error.rawMessage ?? error.message) : error instanceof Error ? error.message : "";
    if (error instanceof ApiError && error.status === 501 && raw.includes("opens its own audio channel rather than this WebRTC session")) {
      try {
        const fresh = await deps.request<{ live?: { provider?: unknown } }>("/api/config");
        const domestic = domesticLiveProvider(fresh?.live?.provider)?.id;
        if (domestic && mine === generation) {
          domesticProvider = domestic;
          return startDomesticLiveCall(target, domestic);
        }
      } catch { /* fall through to the original refusal */ }
    }
    if (body?.needsKey) return set({ ...IDLE, needsKey: true, botId: target.botId, threadId: target.threadId });
    if (body?.activeCall) return set({ ...IDLE, phase: "failed", botId: target.botId, threadId: target.threadId, busyWith: body.activeCall, notice: busyText(body.activeCall) });
    const failed = { ...IDLE, phase: "failed" as const, botId: target.botId, threadId: target.threadId };
    if (error instanceof DOMException && error.name === "NotFoundError") return set({ ...failed, notice: t("call.live.micMissing"), action: "retry" });
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      const pageMic = await deps.pageMicrophone();
      if (mine !== generation) return;
      return set({ ...failed, ...micBlocked(deps.capabilities(), pageMic) });
    }
    const hopeless = error instanceof LiveUnsupportedError || (error instanceof ApiError && (error.status === 401 || error.status === 403));
    set({ ...failed, action: hopeless ? null : "retry", notice: error instanceof Error ? error.message : String(error) });
  }
}

export async function hangUpLiveCall(): Promise<void> {
  const { callId, phase } = state;
  if (phase === "idle" || phase === "ended" || phase === "failed") return dismissLiveNotice();
  const mine = ++generation;
  domesticAudio?.hangUp();
  domesticAudio = null;
  set({ phase: "ending", hangingUp: true });
  // Stop capturing now; keep the channel alive until its close command and the end request leave.
  stopCapturing();
  sendClose();
  if (callId) await endOnServer(callId);
  if (mine !== generation) return;
  release();
  set({ ...IDLE });
}

export function setLiveMuted(muted: boolean): void {
  for (const track of microphone?.getAudioTracks() ?? []) track.enabled = !muted;
  domesticAudio?.mute(muted);
  set({ muted });
}

/** Opens or closes the local camera of a camera-mode call; audio, playback and the provider stay untouched. */
export function setLiveCameraEnabled(enabled: boolean): void {
  if (!isLiveCallRunning(state.phase)) return;
  domesticAudio?.setCameraEnabled?.(enabled);
}

/**
 * Manual camera/desktop video switch used by the floating call bar and the main call bar. Enabling one source closes the
 * other; enabling while a pure-voice Seeduplex call is running reopens that call on SeedRealtime AV (same bot/thread,
 * dialog and start time), then starts capture only after its ready declares video. On failure the pure-voice line is
 * restored and the source shows error with a notice. Returns false when the current call cannot switch at all.
 */
export async function setLiveVideoSource(source: LiveVideoSource, enabled: boolean): Promise<boolean> {
  if (!isLiveCallRunning(state.phase) || state.phase === "ending") return false;
  if (!state.video?.available || !domesticVideoToggle) return false;
  await domesticVideoToggle(source, enabled);
  return true;
}

export type LiveCallShortcut = "mute" | "hangUp";

type ChordEvent = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "isComposing" | "defaultPrevented">;

export function liveCallShortcut(event: ChordEvent, isMac: boolean): LiveCallShortcut | null {
  if (event.defaultPrevented || event.isComposing || event.altKey || !event.shiftKey) return null;
  const modifier = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!modifier) return null;
  const key = event.key.toLowerCase();
  return key === "m" ? "mute" : key === "h" ? "hangUp" : null;
}

export function liveCallChord(action: LiveCallShortcut, isMac: boolean): { text: string; aria: string } {
  const letter = action === "mute" ? "M" : "H";
  return isMac ? { text: `⌘⇧${letter}`, aria: `Meta+Shift+${letter}` } : { text: `Ctrl+Shift+${letter}`, aria: `Control+Shift+${letter}` };
}

export function handleLiveCallKey(event: ChordEvent, isMac: boolean): boolean {
  const action = liveCallShortcut(event, isMac);
  if (!action || !isLiveCallRunning(state.phase)) return false;
  if (action === "mute") setLiveMuted(!state.muted);
  else void hangUpLiveCall();
  return true;
}

export function dismissStartPrompt(botId: string): void {
  if (state.needsKey && state.botId === botId) dismissLiveNotice();
}

export function takeLiveCallAction(): void {
  const { action, botId, threadId, phase } = state;
  if (phase !== "failed") return;
  if (action === "retry" && botId && threadId) void startLiveCall({ botId, threadId }, domesticProvider ? { domestic: domesticProvider } : {});
  else if (action === "open-in-browser" && globalThis.location?.href) deps.openInBrowser(globalThis.location.href);
}

export function dismissLiveNotice(): void {
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = null;
  if (state.phase === "ended" || state.phase === "failed" || state.needsKey) set({ ...IDLE });
}

export function endSignedOut(): void {
  if (!isLiveCallRunning(state.phase)) return;
  finish(endNotice("signed-out"));
}

export async function checkLiveSignIn(): Promise<void> {
  if (!isLiveCallRunning(state.phase)) return;
  const mine = generation;
  try {
    await deps.request("/api/live/call", { timeoutMs: 8_000 });
  } catch (error) {
    if (mine === generation && error instanceof ApiError && error.status === 401) endSignedOut();
  }
}

export function onLiveStreamConnected(connected: boolean): void {
  if (!connected) void checkLiveSignIn();
}

export function onServerCall(call: LiveCallState | null): void {
  serverCall = call;
  applyServerCall(call);
}

function applyServerCall(call: LiveCallState | null) {
  if (!state.callId) return;
  if (!call) {
    if (state.phase === "starting" || state.phase === "live") finish({ text: t("call.live.ended"), dropped: false });
    return;
  }
  if (call.callId !== state.callId) return;
  if (call.status === "ended") {
    if (call.endReason === "hung-up" && state.hangingUp) endQuietly();
    else finish(endNotice(call.endReason), call.error);
    return;
  }
  if (call.status !== "connecting") serverAttached = true;
  if (call.status === "ending") {
    stopCapturing();
    stopConnectWait();
    if (state.phase !== "ending") set({ phase: "ending" });
    return;
  }
  goLiveWhenReady();
}

function goLiveWhenReady() {
  if (state.phase !== "starting" || !serverAttached || channel?.readyState !== "open") return;
  set({ phase: "live", startedAt: Date.now() });
}

function endQuietly() {
  release();
  generation += 1;
  set({ ...IDLE });
}

function finish(notice: { text: string; dropped: boolean }, detail?: string) {
  sendClose();
  release();
  generation += 1;
  const { botId, threadId } = state;
  set({
    ...IDLE, phase: notice.dropped ? "failed" : "ended", botId, threadId,
    notice: detail?.trim() || notice.text, action: notice.dropped ? "retry" : null,
  });
  if (!notice.dropped) {
    noticeTimer = setTimeout(dismissLiveNotice, ENDED_NOTICE_MS);
  }
}

async function dropped(text: string) {
  const { callId } = state;
  finish({ text, dropped: true });
  if (callId) await endOnServer(callId);
}

async function endOnServer(callId: string): Promise<void> {
  await deps.request("/api/live/call/end", { method: "POST", body: JSON.stringify({ callId }), timeoutMs: 8_000 }).catch(() => undefined);
}

function onChannelMessage(raw: unknown) {
  let event: { type?: unknown; delta?: unknown };
  try {
    event = JSON.parse(String(raw)) as { type?: unknown; delta?: unknown };
  } catch {
    return;
  }
  if (event.type === "session.closed") {
    stopCapturing();
    stopConnectWait();
    if (!closeTimer) void checkLiveSignIn();
    closeTimer ??= setTimeout(() => finish({ text: t("call.live.ended"), dropped: false }), SERVER_CLOSE_GRACE_MS);
    return;
  }
  const next = applyCaption(state, event);
  const deltaText = typeof event.delta === "string" ? event.delta : "";
  const dialogEvent = deltaText && event.type === "session.output_transcript.delta" ? { role: "assistant" as const, text: deltaText, delta: true }
    : deltaText && event.type === "session.input_transcript.delta" ? { role: "user" as const, text: deltaText, delta: true, final: false } : null;
  const dialog = dialogEvent ? applyLiveTranscript(state.dialog, dialogEvent, Date.now()) : state.dialog;
  if (next.caption === state.caption && next.heard === state.heard && dialog === state.dialog) return;
  set(dialog === state.dialog ? next : { ...next, dialog });
  if (event.type === "session.input_transcript.delta") {
    if (heardTimer) clearTimeout(heardTimer);
    heardTimer = setTimeout(() => set({ heard: "" }), HEARD_CLEAR_MS);
  }
}

/** Autoplay was blocked: the next click or key press plays the audio (a user gesture allows play()). */
function playOnGesture(mine: number, track: MediaStreamTrack) {
  const target = globalThis.document;
  if (!target || stopGestureWait) return;
  const retry = () => {
    stopGestureWait?.();
    stopGestureWait = null;
    if (mine !== generation) return;
    void Promise.resolve(deps.playRemote(track)).then(
      () => {
        if (mine === generation && state.notice === t("call.live.clickToHear")) set({ notice: null });
      },
      () => {
        if (mine === generation) playOnGesture(mine, track);
      },
    );
  };
  target.addEventListener("pointerdown", retry, true);
  target.addEventListener("keydown", retry, true);
  stopGestureWait = () => {
    target.removeEventListener("pointerdown", retry, true);
    target.removeEventListener("keydown", retry, true);
  };
}

function stopConnectWait() {
  if (connectTimer) clearTimeout(connectTimer);
  connectTimer = null;
}

function sendClose() {
  if (channel?.readyState === "open") {
    try { channel.send(JSON.stringify({ type: "session.close" })); } catch {}
  }
}

function stopCapturing() {
  microphone?.getTracks().forEach((track) => track.stop());
  microphone = null;
}

function release() {
  clearLiveTasks();
  // Hang-up, reset, a failed start and a new call all pass through here: the conversation is never kept after a call.
  if (state.dialog?.turns.length) set({ dialog: EMPTY_LIVE_DIALOG });
  streamMeter?.stop();
  streamMeter = null;
  publishLiveLevels(SILENT_LEVELS);
  // A China-hosted call has no peer connection: closing its audio channel is what ends it here.
  domesticVideoToggle = null;
  domesticLineVideoReady = false;
  domesticAudio?.hangUp();
  domesticAudio = null;
  for (const timer of [heardTimer, closeTimer, noticeTimer, connectTimer]) if (timer) clearTimeout(timer);
  heardTimer = closeTimer = noticeTimer = connectTimer = null;
  stopGestureWait?.();
  stopGestureWait = null;
  stopCapturing();
  try { channel?.close(); } catch {}
  channel = null;
  try { peer?.close(); } catch {}
  peer = null;
  deps.stopRemote();
  if (state.botId) endCall(state.botId);
}

function busyText(call: LiveCallState): string {
  return t(`call.live.busy.${call.client}`);
}

/** Non-trickle ICE: OpenAI takes one offer, so gathering past `timeoutMs` sends the candidates found so far. */
function iceGathered(connection: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (connection.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      connection.removeEventListener("icegatheringstatechange", onState);
      resolve();
    }, timeoutMs);
    function onState() {
      if (connection.iceGatheringState !== "complete") return;
      clearTimeout(timeout);
      connection.removeEventListener("icegatheringstatechange", onState);
      resolve();
    }
    connection.addEventListener("icegatheringstatechange", onState);
  });
}
