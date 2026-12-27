// The real-time voice assistant orb's look: one palette and one kind of motion per state, plus the few words its own window shows.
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

export type OrbLanguage = "en" | "zh" | "zh-tw";

/** The floating bar's own chrome follows the desktop language: Traditional Chinese for zh-TW/HK/Hant, Simplified for other zh. */
export function resolveOrbLanguage(tag: string | null | undefined): OrbLanguage {
  const value = String(tag ?? "").trim().toLowerCase();
  if (/^zh[-_](tw|hk|mo|hant)\b/.test(value)) return "zh-tw";
  if (/^zh(?:[-_]|$)/.test(value)) return "zh";
  return "en";
}

export interface OrbWords {
  status: Readonly<Record<OrbActivity, string>>;
  orbLabel: string;
  mute: string;
  unmute: string;
  /** Manual video source buttons in the floating call bar. */
  camera: string;
  desktop: string;
  videoOff: string;
  videoPreparing: string;
  videoOn: string;
  videoError: string;
  videoCameraOffHint: string;
  videoCameraOnHint: string;
  videoDesktopOffHint: string;
  videoDesktopOnHint: string;
  videoPreparingHint: string;
  videoUnavailable: string;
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
  /** Talk strip. */
  userTag: string;
  assistantTag: string;
  historyTitle: string;
  historyEmpty: string;
  historyLabel: string;
  micLabel: string;
  playLabel: string;
  /** Inline settings toggles. */
  enabled: string;
  autoOrb: string;
  showWave: string;
  showCaptions: string;
  autoCollapse: string;
  alwaysOnTop: string;
}

export const ORB_WORDS: Readonly<Record<OrbLanguage, OrbWords>> = Object.freeze({
  en: Object.freeze({
    status: Object.freeze({ idle: "Standing by", listening: "Listening", thinking: "Thinking", acting: "Working on the computer…", speaking: "Speaking", error: "Something went wrong" }),
    orbLabel: "Float",
    mute: "Mute",
    unmute: "Unmute",
    camera: "Camera",
    desktop: "Desktop",
    videoOff: "Off",
    videoPreparing: "Preparing…",
    videoOn: "On",
    videoError: "Error",
    videoCameraOffHint: "Camera is off — click to start camera video (switches this call to SeedRealtime video; video uses the SeedRealtime price)",
    videoCameraOnHint: "Camera is on — click to turn it off",
    videoDesktopOffHint: "Desktop is off — click to share this screen with the model as JPEG frames (≤2 FPS, never recorded or saved)",
    videoDesktopOnHint: "Desktop screen is being shared with the model — click to stop",
    videoPreparingHint: "Switching to a SeedRealtime video call…",
    videoUnavailable: "Manual camera/desktop video is unavailable for this call",
    hangUp: "Hang up",
    expand: "Expand",
    expandHint: "Open the full window",
    quit: "Exit floating",
    settings: "Settings",
    done: "Done",
    size: "Ball size",
    opacity: "Opacity",
    remember: "Remember position",
    panelLabel: "Floating call bar",
    settingsLabel: "Floating settings",
    mutedBadge: "Muted",
    userTag: "You",
    assistantTag: "MengBot",
    historyTitle: "Recent conversation",
    historyEmpty: "No conversation yet",
    historyLabel: "Show recent conversation",
    micLabel: "Your microphone level",
    playLabel: "MengBot playback level",
    enabled: "Enable floating",
    autoOrb: "Auto floating",
    showWave: "Live sound waves",
    showCaptions: "Live conversation",
    autoCollapse: "Fold when quiet",
    alwaysOnTop: "Always on top",
  }),
  zh: Object.freeze({
    status: Object.freeze({ idle: "待机", listening: "在听", thinking: "思考中", acting: "正在操作电脑…", speaking: "说话中", error: "出错了" }),
    orbLabel: "悬浮",
    mute: "静音",
    unmute: "取消静音",
    camera: "摄像头",
    desktop: "桌面",
    videoOff: "关",
    videoPreparing: "准备中",
    videoOn: "开",
    videoError: "出错",
    videoCameraOffHint: "摄像头关：点击手动打开摄像头，并把本次通话切到 SeedRealtime 视频（按 SeedRealtime 视频价计费）",
    videoCameraOnHint: "摄像头开：正在向视觉模型发送真实画面，点击关闭",
    videoDesktopOffHint: "桌面关：点击把当前屏幕画面以 JPEG 帧共享给视觉模型（≤2 FPS，不录屏、不保存）",
    videoDesktopOnHint: "桌面开：正在向视觉模型共享屏幕画面，点击停止",
    videoPreparingHint: "正在切换到 SeedRealtime 视频通话…",
    videoUnavailable: "当前通话不支持手动摄像头/桌面视频",
    hangUp: "挂断",
    expand: "展开",
    expandHint: "展开完整窗口",
    quit: "退出悬浮",
    settings: "设置",
    done: "完成",
    size: "圆球大小",
    opacity: "不透明度",
    remember: "记住位置",
    panelLabel: "悬浮通话条",
    settingsLabel: "悬浮设置",
    mutedBadge: "已静音",
    userTag: "你",
    assistantTag: "MengBot",
    historyTitle: "最近对话",
    historyEmpty: "还没有对话内容",
    historyLabel: "查看最近对话",
    micLabel: "你的麦克风音量",
    playLabel: "MengBot 播报音量",
    enabled: "启用悬浮",
    autoOrb: "接通自动悬浮",
    showWave: "实时声波",
    showCaptions: "实时对话内容",
    autoCollapse: "静默后自动收起",
    alwaysOnTop: "始终置顶",
  }),
  "zh-tw": Object.freeze({
    status: Object.freeze({ idle: "待機", listening: "在聽", thinking: "思考中", acting: "正在操作電腦…", speaking: "說話中", error: "出錯了" }),
    orbLabel: "懸浮",
    mute: "靜音",
    unmute: "取消靜音",
    camera: "攝影機",
    desktop: "桌面",
    videoOff: "關",
    videoPreparing: "準備中",
    videoOn: "開",
    videoError: "出錯",
    videoCameraOffHint: "攝影機關：點擊手動開啟攝影機，並把本次通話切到 SeedRealtime 視訊（依 SeedRealtime 視訊價計費）",
    videoCameraOnHint: "攝影機開：正在向視覺模型傳送真實畫面，點擊關閉",
    videoDesktopOffHint: "桌面關：點擊把目前螢幕畫面以 JPEG 影格分享給視覺模型（≤2 FPS，不錄影、不儲存）",
    videoDesktopOnHint: "桌面開：正在向視覺模型分享螢幕畫面，點擊停止",
    videoPreparingHint: "正在切換到 SeedRealtime 視訊通話…",
    videoUnavailable: "目前通話不支援手動攝影機/桌面視訊",
    hangUp: "掛斷",
    expand: "展開",
    expandHint: "展開完整視窗",
    quit: "退出懸浮",
    settings: "設定",
    done: "完成",
    size: "圓球大小",
    opacity: "不透明度",
    remember: "記住位置",
    panelLabel: "懸浮通話列",
    settingsLabel: "懸浮設定",
    mutedBadge: "已靜音",
    userTag: "你",
    assistantTag: "MengBot",
    historyTitle: "最近對話",
    historyEmpty: "還沒有對話內容",
    historyLabel: "檢視最近對話",
    micLabel: "你的麥克風音量",
    playLabel: "MengBot 播報音量",
    enabled: "啟用懸浮",
    autoOrb: "接通自動懸浮",
    showWave: "即時聲波",
    showCaptions: "即時對話內容",
    autoCollapse: "靜默後自動收起",
    alwaysOnTop: "始終置頂",
  }),
});

export function orbWords(language: OrbLanguage): OrbWords {
  return ORB_WORDS[language] ?? ORB_WORDS.en;
}
