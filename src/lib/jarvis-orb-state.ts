// The orb's view of a Live call: what the bot is doing right now, how loud each side is, and the one line worth
// reading. Nothing here touches the DOM or Electron, so the tracker is shared by the app and its tests.
import type { LiveConnectionState, LiveMediaPhase } from "./live-call-media";
import type { LiveVideoSourceStatus, LiveVideoState } from "./live-camera";
import { EMPTY_LIVE_DIALOG, LIVE_DIALOG_HISTORY_LIMIT, LIVE_DIALOG_LINE_LIMIT, dialogText, latestLiveDialogLines, liveDialogHistory, type LiveDialogHistoryEntry, type LiveDialogLine, type LiveDialogState } from "./live-dialog";

export type OrbActivity = "idle" | "listening" | "thinking" | "acting" | "speaking" | "error";
export const ORB_ACTIVITIES: readonly OrbActivity[] = Object.freeze(["idle", "listening", "thinking", "acting", "speaking", "error"]);

/** The frame the page sends to main (~25 a second) and main relays to the orb window. */
export interface OrbFrame {
  activity: OrbActivity;
  /** Smoothed, 0..1: 0 is silence, 1 is at or above the level ceiling. */
  mic: number;
  play: number;
  /** At most one line, already trimmed to the newest words; empty when nothing has been said. */
  caption: string;
  captionRole: "assistant" | "user" | null;
  muted: boolean;
  phase: LiveMediaPhase;
  ending: boolean;
  /** Newest real user / assistant lines plus the last six entries for the history popover. */
  dialog: OrbDialogView;
  /** Manual video buttons: real states only (never optimistic), which source is active, availability and safe notice. */
  video: OrbVideoView;
}

export type OrbVideoSource = "camera" | "desktop";
export interface OrbVideoView {
  camera: LiveVideoSourceStatus;
  desktop: LiveVideoSourceStatus;
  active: OrbVideoSource | null;
  available: boolean;
  reason?: string;
  notice?: string;
}

export const ORB_VIDEO_OFF: Readonly<OrbVideoView> = Object.freeze({ camera: "off", desktop: "off", active: null, available: false });

/** Bounds and whitelists the video slice that crosses IPC; anything unknown becomes off/unavailable. */
export function orbVideoView(input?: Partial<LiveVideoState> | null): OrbVideoView {
  const state = (value: unknown): LiveVideoSourceStatus => value === "on" || value === "preparing" || value === "error" ? value : "off";
  const clean = (value: unknown): string => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 160) : "";
  const active = input?.active === "camera" || input?.active === "desktop" ? input.active : null;
  const reason = clean(input?.reason);
  const notice = clean(input?.notice);
  return {
    camera: state(input?.camera), desktop: state(input?.desktop), active, available: input?.available === true,
    ...(reason ? { reason } : {}), ...(notice ? { notice } : {}),
  };
}

export interface OrbDialogView {
  user: LiveDialogLine | null;
  assistant: LiveDialogLine | null;
  history: LiveDialogHistoryEntry[];
}

export const EMPTY_ORB_DIALOG: Readonly<OrbDialogView> = Object.freeze({ user: null, assistant: null, history: Object.freeze([]) as unknown as LiveDialogHistoryEntry[] });

/** Bounds the dialog view sent over IPC: real text only, one clean line per side, at most six history entries. */
export function orbDialogView(state: LiveDialogState | null | undefined): OrbDialogView {
  const source = state ?? EMPTY_LIVE_DIALOG;
  const lines = latestLiveDialogLines(source);
  const clean = (line: LiveDialogLine | null): LiveDialogLine | null => {
    if (!line) return null;
    const text = dialogText(line.text, LIVE_DIALOG_LINE_LIMIT);
    return text ? { text, final: line.final === true } : null;
  };
  return {
    user: clean(lines.user),
    assistant: clean(lines.assistant),
    history: liveDialogHistory(source, LIVE_DIALOG_HISTORY_LIMIT).map((entry) => ({ role: entry.role, text: dialogText(entry.text, LIVE_DIALOG_LINE_LIMIT), final: entry.final === true })).filter((entry) => entry.text.length > 0),
  };
}

export interface OrbLevels {
  mic: number;
  play: number;
}

export const SILENT_LEVELS: OrbLevels = Object.freeze({ mic: 0, play: 0 });

export interface OrbSettings {
  /** Diameter of the orb window in DIP, 80..160. */
  size: number;
  /** Opacity of the orb itself, 0.55..1. */
  opacity: number;
  rememberPosition: boolean;
  position: { x: number; y: number } | null;
  /** Every switch below is ON by default; only an explicit false turns it off. */
  /** Master switch: when false a new call never folds into the floating bar by itself (the manual button still works). */
  enabled: boolean;
  /** Fold a connected Live call into the floating bar automatically. */
  autoOrb: boolean;
  /** Draw the real mic / playback double ring around the ball and the 5-segment level meters. */
  showWave: boolean;
  /** Show the latest real transcript lines and the recent-history popover. */
  showCaptions: boolean;
  /** Fold the strip back to the pure ball after about four quiet seconds; when false it stays expanded. */
  autoCollapse: boolean;
  /** Keep the floating window above other windows while it is out. */
  alwaysOnTop: boolean;
}

export const ORB_SIZE_LIMITS = Object.freeze({ min: 80, max: 160, default: 112 });
export const ORB_OPACITY_LIMITS = Object.freeze({ min: 0.55, max: 1, default: 1 });
export const ORB_DEFAULT_SETTINGS: Readonly<OrbSettings> = Object.freeze({
  size: ORB_SIZE_LIMITS.default,
  opacity: ORB_OPACITY_LIMITS.default,
  rememberPosition: true,
  position: null,
  enabled: true,
  autoOrb: true,
  showWave: true,
  showCaptions: true,
  autoCollapse: true,
  alwaysOnTop: true,
});
/** Automatic fold into the bar: both the master switch and the auto-orb switch must be on (missing = on for older bridges). */
export function shouldAutoEnterOrb(settings: Pick<OrbSettings, "enabled" | "autoOrb"> | null | undefined): boolean {
  return settings?.enabled !== false && settings?.autoOrb !== false;
}
export function orbStripConfigOf(settings: Pick<OrbSettings, "autoCollapse" | "showWave" | "showCaptions"> | null | undefined) {
  return { autoCollapse: settings?.autoCollapse !== false, showWave: settings?.showWave !== false, showCaptions: settings?.showCaptions !== false };
}

/** RMS amplitude (0..1, linear) to 0..1 on a decibel scale: silence below −60 dBFS, full scale from −8 dBFS. */
export const ORB_LEVEL_FLOOR_DB = -60;
export const ORB_LEVEL_CEIL_DB = -8;

export function normalizeAudioLevel(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (db - ORB_LEVEL_FLOOR_DB) / (ORB_LEVEL_CEIL_DB - ORB_LEVEL_FLOOR_DB)));
}

/** Root-mean-square amplitude of a block of samples in −1..1. */
export function audioRms(samples: ArrayLike<number>): number {
  const length = samples.length;
  if (!length) return 0;
  let sum = 0;
  for (let index = 0; index < length; index += 1) {
    const value = Number(samples[index]) || 0;
    sum += value * value;
  }
  return Math.sqrt(sum / length);
}

export interface LevelSmoothing {
  /** Time constant while the level rises, in milliseconds. */
  attackMs: number;
  /** Time constant while it falls, in milliseconds. */
  releaseMs: number;
}

export const ORB_LEVEL_SMOOTHING: Readonly<LevelSmoothing> = Object.freeze({ attackMs: 45, releaseMs: 300 });
export const ORB_PLAY_SMOOTHING: Readonly<LevelSmoothing> = Object.freeze({ attackMs: 40, releaseMs: 420 });

/** One-pole follower: quick to rise, slow to fall, so the orb breathes with speech instead of flickering per frame. */
export function smoothLevel(previous: number, next: number, elapsedMs: number, smoothing: LevelSmoothing = ORB_LEVEL_SMOOTHING): number {
  const from = Number.isFinite(previous) ? Math.max(0, Math.min(1, previous)) : 0;
  const to = Number.isFinite(next) ? Math.max(0, Math.min(1, next)) : 0;
  if (!(elapsedMs > 0)) return from;
  const tau = Math.max(1, to > from ? smoothing.attackMs : smoothing.releaseMs);
  const alpha = 1 - Math.exp(-Math.min(elapsedMs, 250) / tau);
  return from + (to - from) * alpha;
}

/** Smoothed mic level that counts as the person speaking. */
export const ORB_LISTENING_THRESHOLD = 0.24;
/** Smoothed downlink level that counts as the bot speaking. */
export const ORB_SPEAKING_THRESHOLD = 0.22;
/** How long after the person stops (or the transcript stops) the bot is still taken to be thinking. */
export const ORB_THINKING_HOLD_MS = 8_000;
export const ORB_CAPTION_CHARS = 72;

export function orbCaption(text: string, limit = ORB_CAPTION_CHARS): string {
  const line = String(text ?? "").replace(/\s+/g, " ").trim();
  if (line.length <= limit) return line;
  return `…${line.slice(-(limit - 1)).trimStart()}`;
}

export interface OrbCallInput {
  phase: LiveMediaPhase;
  muted: boolean;
  caption: string;
  heard: string;
  connection?: LiveConnectionState;
  /** The call's thread has a tool step running right now (turn.progress for a concrete tool, not thinking/reply). */
  acting?: boolean;
  /** Coarse live task feedback from the call bridge: thinking while queued/working quietly, acting while a tool or the screen is in use. */
  progressActivity?: "thinking" | "acting";
  /** Real transcript state of this call (partial/final lines and recent history). */
  dialog?: LiveDialogState;
  /** Manual camera/desktop source state of a domestic call. */
  video?: Partial<LiveVideoState> | null;
}

export interface OrbTracker {
  /** Feed one sample; `levels` are already normalized 0..1. `now` and level timestamps are milliseconds. */
  update(input: OrbCallInput, levels: OrbLevels, now: number): OrbFrame;
  reset(): void;
}

/** Folds the live call state and its levels into the orb's frame. Stateful only about when the two sides last spoke. */
export function createOrbTracker(): OrbTracker {
  let mic = 0;
  let play = 0;
  let lastAt: number | null = null;
  let lastHeardAt = Number.NEGATIVE_INFINITY;
  let lastAssistantAt = Number.NEGATIVE_INFINITY;
  let previousHeard = "";
  let previousCaption = "";
  let role: OrbFrame["captionRole"] = null;

  const reset = () => {
    mic = 0;
    play = 0;
    lastAt = null;
    lastHeardAt = Number.NEGATIVE_INFINITY;
    lastAssistantAt = Number.NEGATIVE_INFINITY;
    previousHeard = "";
    previousCaption = "";
    role = null;
  };

  return {
    reset,
    update(input, levels, now) {
      const at = Number.isFinite(now) ? now : 0;
      const elapsed = lastAt === null ? 16 : Math.max(0, at - lastAt);
      lastAt = at;
      const micNormalized = Number.isFinite(levels.mic) ? Math.max(0, Math.min(1, levels.mic)) : 0;
      const playNormalized = Number.isFinite(levels.play) ? Math.max(0, Math.min(1, levels.play)) : 0;
      mic = smoothLevel(mic, input.muted ? 0 : micNormalized, elapsed, ORB_LEVEL_SMOOTHING);
      play = smoothLevel(play, playNormalized, elapsed, ORB_PLAY_SMOOTHING);

      const heard = String(input.heard ?? "");
      const caption = String(input.caption ?? "");
      if (heard !== previousHeard) {
        previousHeard = heard;
        if (heard.trim()) {
          lastHeardAt = at;
          role = "user";
        }
      }
      if (caption !== previousCaption) {
        previousCaption = caption;
        if (caption.trim()) {
          lastAssistantAt = at;
          role = "assistant";
        }
      }

      let activity: OrbActivity;
      if (input.phase === "failed" || (input.phase === "live" && input.connection === "failed")) activity = "error";
      else if (input.phase === "idle" || input.phase === "ended") activity = "idle";
      else if (input.phase === "starting" || input.phase === "ending") activity = "thinking";
      else if (play >= ORB_SPEAKING_THRESHOLD) activity = "speaking";
      else if (input.progressActivity === "thinking" || input.progressActivity === "acting") activity = input.progressActivity;
      else if (input.acting === true) activity = "acting";
      else if (!input.muted && mic >= ORB_LISTENING_THRESHOLD) activity = "listening";
      else if (lastHeardAt > lastAssistantAt && at - lastHeardAt < ORB_THINKING_HOLD_MS) activity = "thinking";
      else activity = "idle";

      const newest = role === "user" ? heard : role === "assistant" ? caption : caption || heard;
      const text = orbCaption(role === "user" ? heard : role === "assistant" ? caption : newest);
      return {
        activity,
        mic: Math.round(mic * 1000) / 1000,
        play: Math.round(play * 1000) / 1000,
        caption: text,
        captionRole: text ? role ?? (caption ? "assistant" : "user") : null,
        muted: input.muted === true,
        phase: input.phase,
        ending: input.phase === "ending",
        dialog: orbDialogView(input.dialog),
        video: orbVideoView(input.video),
      };
    },
  };
}

export const ORB_IDLE_FRAME: Readonly<OrbFrame> = Object.freeze({
  activity: "idle", mic: 0, play: 0, caption: "", captionRole: null, muted: false, phase: "idle", ending: false, dialog: EMPTY_ORB_DIALOG, video: ORB_VIDEO_OFF,
});
