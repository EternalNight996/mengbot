// Breathing floating-strip state machine: the ball alone when quiet, expanded to the ~572 x 132 glass bar while someone is
// speaking, the bot is answering/thinking/acting, or the person clicked it. Quiet for about four seconds folds it back
// (unless autoCollapse is off). Pure so every transition and timer can be replayed in tests without Electron or timers.
import type { OrbActivity, OrbFrame } from "./jarvis-orb-state";

export const ORB_STRIP_AUTO_COLLAPSE_MS = 4_000;
export const ORB_STRIP_MIC_THRESHOLD = 0.14;
export const ORB_STRIP_PLAY_THRESHOLD = 0.12;
export const ORB_STRIP_LINE_CHARS = 30;
export const ORB_STRIP_METER_SEGMENTS = 5;

export interface OrbStripConfig {
  autoCollapse: boolean;
}

export interface OrbStripState {
  /** Desired presentation: true = expanded glass strip, false = pure ball. */
  open: boolean;
  /** Last real activity or user interaction; the quiet countdown starts here. */
  lastActivityAt: number;
  settingsOpen: boolean;
  historyOpen: boolean;
  dragging: boolean;
  /** Snapshot of the transcript text last seen, so growing speech counts as activity even at low level. */
  lastText: string;
}

/** -webkit-line-clamp-free one-line view: whitespace collapsed, newest tail kept with a leading ellipsis. */
export function orbStripLine(text: string, limit = ORB_STRIP_LINE_CHARS): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (limit <= 0) return "";
  if (clean.length <= limit) return clean;
  return `…${clean.slice(-(limit - 1)).trimStart()}`;
}

/** Text currently worth showing as activity: the newest user and bot lines of a frame. */
export function orbStripFrameText(frame: { dialog?: OrbFrame["dialog"]; caption?: string } | null | undefined): string {
  if (!frame) return "";
  const user = frame.dialog?.user?.text ?? "";
  const assistant = frame.dialog?.assistant?.text ?? frame.caption ?? "";
  return `${user}\u0000${assistant}`;
}

/** Whether a call frame is real activity that should expand the strip. Silence at rest returns false. */
export function orbStripActive(frame: Pick<OrbFrame, "activity" | "mic" | "play" | "phase"> | null | undefined): boolean {
  if (!frame) return false;
  if (frame.phase !== "live" && frame.phase !== "starting") return false;
  const mic = Number.isFinite(frame.mic) ? frame.mic : 0;
  const play = Number.isFinite(frame.play) ? frame.play : 0;
  if (mic >= ORB_STRIP_MIC_THRESHOLD || play >= ORB_STRIP_PLAY_THRESHOLD) return true;
  const activity: OrbActivity = frame.activity;
  return activity === "listening" || activity === "speaking" || activity === "thinking" || activity === "acting" || activity === "error";
}

/** Initial presentation for a fresh orb window: quiet ball by default, already expanded when auto-collapse is off. */
export function initialOrbStripState(config: OrbStripConfig, now = 0): OrbStripState {
  return { open: config.autoCollapse === false, lastActivityAt: now, settingsOpen: false, historyOpen: false, dragging: false, lastText: "" };
}

/** Settings changed (from the orb pane or the app): turning autoCollapse off opens the strip at once; turning it on restarts the countdown. */
export function orbStripOnConfig(state: OrbStripState, config: OrbStripConfig, now: number): OrbStripState {
  if (config.autoCollapse === false) return state.open && state.lastActivityAt === now ? state : { ...state, open: true, lastActivityAt: now };
  if (state.open) return { ...state, lastActivityAt: now };
  return state;
}

/** One state frame from the call (~25/s): real activity opens and refreshes the quiet timer; silence may fold it after 4 s. */
export function orbStripOnFrame(state: OrbStripState, frame: OrbFrame, now: number, config: OrbStripConfig): OrbStripState {
  const text = orbStripFrameText(frame);
  const textChanged = text !== state.lastText && text.split("\u0000").join("").trim().length > 0;
  // While a manual Camera/Desktop switch is preparing, keep the strip open so its state and notices cannot fold away.
  const videoPreparing = frame.video?.camera === "preparing" || frame.video?.desktop === "preparing";
  const active = orbStripActive(frame) || textChanged || videoPreparing;
  if (active) {
    return { ...state, open: true, lastActivityAt: now, lastText: text };
  }
  if (text !== state.lastText) {
    const cleared = { ...state, lastText: text };
    if (cleared.open && config.autoCollapse !== false && !cleared.settingsOpen && !cleared.historyOpen && !cleared.dragging && now - cleared.lastActivityAt >= ORB_STRIP_AUTO_COLLAPSE_MS) return { ...cleared, open: false };
    return cleared;
  }
  if (!state.open || config.autoCollapse === false || state.settingsOpen || state.historyOpen || state.dragging) return state;
  if (now - state.lastActivityAt < ORB_STRIP_AUTO_COLLAPSE_MS) return state;
  return { ...state, open: false };
}

/** Operating any panel control (Mute, Camera, Desktop, …) refreshes the quiet countdown without changing open state. */
export function orbStripOnTouch(state: OrbStripState, now: number): OrbStripState {
  return state.open ? { ...state, lastActivityAt: now } : state;
}

/** A still click on the ball toggles the strip; collapsing also closes any open settings or history pane. */
export function orbStripOnClick(state: OrbStripState, now: number, _config?: OrbStripConfig): OrbStripState {
  if (state.open) return { ...state, open: false, settingsOpen: false, historyOpen: false };
  return { ...state, open: true, lastActivityAt: now, settingsOpen: false, historyOpen: false };
}

export function orbStripOnSettings(state: OrbStripState, open: boolean, now: number): OrbStripState {
  if (open) return { ...state, open: true, settingsOpen: true, historyOpen: false, lastActivityAt: now };
  if (!state.settingsOpen) return state;
  return { ...state, settingsOpen: false, lastActivityAt: now };
}

export function orbStripOnHistory(state: OrbStripState, open: boolean, now: number): OrbStripState {
  if (open) return { ...state, open: true, historyOpen: true, settingsOpen: false, lastActivityAt: now };
  if (!state.historyOpen) return state;
  return { ...state, historyOpen: false, lastActivityAt: now };
}

export function orbStripOnDragging(state: OrbStripState, dragging: boolean, now: number): OrbStripState {
  if (state.dragging === dragging) return state;
  return { ...state, dragging, lastActivityAt: dragging ? now : now };
}
