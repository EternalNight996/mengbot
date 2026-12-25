// The Jarvis orb's look: one palette and one kind of motion per state, plus the few words its own window shows.
// Shared by the orb renderer (Canvas 2D) and its unit tests; no DOM or Electron here.
import { ORB_ACTIVITIES, type OrbActivity } from "./jarvis-orb-state";

export type OrbMotion = "breathe" | "swirl" | "pulse" | "ripple" | "shake";
export type OrbPaletteName = "cyan" | "violet" | "amber" | "green" | "red";
export type Rgb = readonly number[];

export interface OrbTheme {
  activity: OrbActivity;
  palette: OrbPaletteName;
  motion: OrbMotion;
  /** Most particles and the halo. */
  primary: Rgb;
  /** The inner core and the brightest flecks. */
  secondary: Rgb;
  /** The rim light and thin progress ring. */
  rim: Rgb;
}

/** idle / listening breathe in cyan-blue; thinking swirls violet; acting pulses amber; speaking ripples green; error shakes red. */
export const ORB_THEMES: Readonly<Record<OrbActivity, OrbTheme>> = Object.freeze({
  idle: Object.freeze({ activity: "idle", palette: "cyan", motion: "breathe", primary: [72, 190, 246], secondary: [150, 228, 255], rim: [160, 224, 255] }),
  listening: Object.freeze({ activity: "listening", palette: "cyan", motion: "breathe", primary: [80, 204, 250], secondary: [176, 238, 255], rim: [186, 234, 255] }),
  thinking: Object.freeze({ activity: "thinking", palette: "violet", motion: "swirl", primary: [164, 112, 255], secondary: [226, 176, 255], rim: [206, 174, 255] }),
  acting: Object.freeze({ activity: "acting", palette: "amber", motion: "pulse", primary: [255, 176, 62], secondary: [255, 219, 128], rim: [255, 214, 150] }),
  speaking: Object.freeze({ activity: "speaking", palette: "green", motion: "ripple", primary: [64, 224, 148], secondary: [164, 255, 204], rim: [176, 255, 210] }),
  error: Object.freeze({ activity: "error", palette: "red", motion: "shake", primary: [255, 92, 104], secondary: [255, 156, 146], rim: [255, 178, 178] }),
});

export function isOrbActivity(value: unknown): value is OrbActivity {
  return typeof value === "string" && (ORB_ACTIVITIES as readonly string[]).includes(value);
}

/** Unknown names fall back to idle, so a newer main process can never blank the orb. */
export function orbTheme(activity: unknown): OrbTheme {
  return isOrbActivity(activity) ? ORB_THEMES[activity] : ORB_THEMES.idle;
}

export function orbRgba(rgb: Rgb, alpha = 1): string {
  const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  return `rgba(${clamp(rgb[0])},${clamp(rgb[1])},${clamp(rgb[2])},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/** Mixes two palette colours; amount 0 is `from`, 1 is `to`. */
export function orbMix(from: Rgb, to: Rgb, amount: number): Rgb {
  const t = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
}

/** The three colours the renderer blends while a state change fades from one palette into the next. */
export interface OrbColors {
  primary: Rgb;
  secondary: Rgb;
  rim: Rgb;
}

export function orbColors(theme: OrbTheme): OrbColors {
  return { primary: theme.primary, secondary: theme.secondary, rim: theme.rim };
}

/** Mixes two colour sets; amount 0 keeps `from`, 1 is `to`. */
export function orbBlendColors(from: OrbColors, to: OrbColors, amount: number): OrbColors {
  return {
    primary: orbMix(from.primary, to.primary, amount),
    secondary: orbMix(from.secondary, to.secondary, amount),
    rim: orbMix(from.rim, to.rim, amount),
  };
}

/** One frame of colour easing: an exponential approach with time constant 1/rate seconds (frame-rate independent). */
export function orbColorStep(from: OrbColors, to: OrbColors, elapsedMs: number, rate = 6): OrbColors {
  const ms = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const alpha = 1 - Math.exp(-(ms / 1000) * Math.max(0.01, rate));
  return orbBlendColors(from, to, alpha);
}

export type OrbLanguage = "en" | "zh";

/** The orb's own chrome follows the desktop language: any Chinese locale gets Chinese, everything else English. */
export function resolveOrbLanguage(tag: string | null | undefined): OrbLanguage {
  return /^zh(?:[-_]|$)/i.test(String(tag ?? "").trim()) ? "zh" : "en";
}

export interface OrbWords {
  status: Readonly<Record<OrbActivity, string>>;
  orbLabel: string;
  mute: string;
  unmute: string;
  hangUp: string;
  expand: string;
  expandHint: string;
  quit: string;
  settings: string;
  done: string;
  size: string;
  opacity: string;
  remember: string;
  panelLabel: string;
  settingsLabel: string;
  mutedBadge: string;
}

export const ORB_WORDS: Readonly<Record<OrbLanguage, OrbWords>> = Object.freeze({
  en: Object.freeze({
    status: Object.freeze({ idle: "Standing by", listening: "Listening", thinking: "Thinking", acting: "Using the computer", speaking: "Speaking", error: "Something went wrong" }),
    orbLabel: "Jarvis orb",
    mute: "Mute",
    unmute: "Unmute",
    hangUp: "Hang up",
    expand: "Expand",
    expandHint: "Open the full window",
    quit: "Exit orb",
    settings: "Settings",
    done: "Done",
    size: "Orb size",
    opacity: "Opacity",
    remember: "Remember position",
    panelLabel: "Call controls",
    settingsLabel: "Orb settings",
    mutedBadge: "Muted",
  }),
  zh: Object.freeze({
    status: Object.freeze({ idle: "待机", listening: "在听", thinking: "思考中", acting: "操作电脑", speaking: "说话中", error: "出错了" }),
    orbLabel: "贾维斯悬浮球",
    mute: "静音",
    unmute: "取消静音",
    hangUp: "挂断",
    expand: "展开",
    expandHint: "展开完整窗口",
    quit: "退出悬浮",
    settings: "设置",
    done: "完成",
    size: "悬浮球大小",
    opacity: "不透明度",
    remember: "记住位置",
    panelLabel: "通话控制",
    settingsLabel: "悬浮球设置",
    mutedBadge: "已静音",
  }),
});

export function orbWords(language: OrbLanguage): OrbWords {
  return ORB_WORDS[language] ?? ORB_WORDS.en;
}
