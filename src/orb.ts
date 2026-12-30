// The floating window's only script: a translucent glass ball with a real-level double sound ring, a breathing frosted strip
// that shows the latest two real transcript lines, and a small inline settings pane. It never reads audio or persists text:
// it only draws the frames and preferences main sends through window.jarvisOrb.
import "./orb.css";
import { orbColorStep, orbColors, orbMix, orbRgba, orbTheme, orbWords, resolveOrbLanguage, type OrbColors, type OrbMotion, type Rgb } from "./lib/jarvis-orb-theme";
import { ORB_ACTIVITIES, ORB_DEFAULT_SETTINGS, ORB_VIDEO_OFF, orbStripConfigOf, orbVideoView, type OrbActivity, type OrbFrame, type OrbSettings } from "./lib/jarvis-orb-state";
import { createOrbVideoControl } from "./lib/jarvis-orb-video";
import { createOrbGesture } from "./lib/jarvis-orb-gesture";
import { ORB_MOTION_EASE_RATE, ORB_MOTION_REDUCED_EASE_RATE, orbMotionEnergy, orbMotionPoseStep, orbMotionTarget, type OrbMotionPose } from "./lib/jarvis-orb-motion";
import { syncOrbSurface, type OrbSurfaceMetrics } from "./lib/jarvis-orb-surface";
import { ORB_STRIP_METER_SEGMENTS, initialOrbStripState, orbStripLine, orbStripOnClick, orbStripOnConfig, orbStripOnDragging, orbStripOnFrame, orbStripOnHistory, orbStripOnSettings, orbStripOnTouch, type OrbStripConfig, type OrbStripState } from "./lib/jarvis-orb-strip";
import { ORB_MIC_RING_COLOR, ORB_PLAY_RING_COLOR, ORB_WAVE_BARS, orbMeterSegments, orbWaveBars } from "./lib/jarvis-orb-waves";

interface OrbLayout { contentWidth?: number; minHeight?: number; lift?: number }
interface OrbHello { settings?: Partial<OrbSettings>; state?: OrbFrame | null; layout?: Partial<OrbLayout> }
interface OrbPlacement { horizontal: "left" | "right"; vertical: "top" | "bottom" }
interface OrbPanelResult { ok: boolean; expanded?: boolean; placement?: Partial<OrbPlacement> }
interface OrbApi {
  hello(): Promise<OrbHello | null>;
  onState(callback: (frame: OrbFrame) => void): () => void;
  onSettings(callback: (settings: Partial<OrbSettings>) => void): () => void;
  onCommand(callback: (command: { type?: string }) => void): () => void;
  planPanel?(open: boolean): Promise<OrbPanelResult>;
  setPanel(open: boolean): Promise<OrbPanelResult>;
  dragStart(): void;
  dragMove(): void;
  dragEnd(): Promise<unknown>;
  setMuted(muted: boolean): void;
  /** Manual video source toggle; main forwards it to the call owner, which publishes the real state back in frames. */
  setVideo?(source: "camera" | "desktop", enabled: boolean): void;
  hangUp(): void;
  restore(): void;
  updateSettings(patch: Partial<OrbSettings>): Promise<OrbSettings | null>;
  contextMenu(labels: { expand: string; settings: string; quit: string }): void;
}
declare global { interface Window { jarvisOrb?: OrbApi } }

function element<T extends Element>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`The floating page is missing #${id}`);
  return found as unknown as T;
}

const api: OrbApi | undefined = window.jarvisOrb;
const words = orbWords(resolveOrbLanguage(navigator.language));
const stage = element<HTMLDivElement>("stage");
const panel = element<HTMLElement>("panel");
const talkView = element<HTMLDivElement>("talk-view");
const settingsView = element<HTMLDivElement>("settings-view");
const historyView = element<HTMLDivElement>("history-view");
const statusDot = element<HTMLSpanElement>("status-dot");
const statusText = element<HTMLSpanElement>("status-text");
const mutedBadge = element<HTMLSpanElement>("muted-badge");
const historyToggle = element<HTMLButtonElement>("history-toggle");
const lineUser = element<HTMLButtonElement>("line-user");
const lineAssistant = element<HTMLButtonElement>("line-assistant");
const userTag = element<HTMLSpanElement>("user-tag");
const assistantTag = element<HTMLSpanElement>("assistant-tag");
const userText = element<HTMLSpanElement>("user-text");
const assistantText = element<HTMLSpanElement>("assistant-text");
const userMeter = element<HTMLSpanElement>("user-meter");
const assistantMeter = element<HTMLSpanElement>("assistant-meter");
const muteButton = element<HTMLButtonElement>("mute");
const muteLabel = element<HTMLSpanElement>("mute-label");
const muteOnIcon = element<SVGSVGElement>("mute-on-icon");
const muteOffIcon = element<SVGSVGElement>("mute-off-icon");
const cameraButton = element<HTMLButtonElement>("video-camera");
const cameraLabel = element<HTMLSpanElement>("video-camera-label");
const desktopButton = element<HTMLButtonElement>("video-desktop");
const desktopLabel = element<HTMLSpanElement>("video-desktop-label");
const hangButton = element<HTMLButtonElement>("hangup");
const hangLabel = element<HTMLSpanElement>("hangup-label");
const expandButton = element<HTMLButtonElement>("expand");
const expandLabel = element<HTMLSpanElement>("expand-label");
const openSettingsButton = element<HTMLButtonElement>("open-settings");
const historyTitle = element<HTMLSpanElement>("history-title");
const historyClose = element<HTMLButtonElement>("history-close");
const historyList = element<HTMLOListElement>("history-list");
const settingsTitle = element<HTMLSpanElement>("settings-title");
const settingsDoneButton = element<HTMLButtonElement>("settings-done");
const sizeLabel = element<HTMLSpanElement>("size-label");
const sizeValue = element<HTMLOutputElement>("size-value");
const sizeInput = element<HTMLInputElement>("size");
const opacityLabel = element<HTMLSpanElement>("opacity-label");
const opacityValue = element<HTMLOutputElement>("opacity-value");
const opacityInput = element<HTMLInputElement>("opacity");
const rememberInput = element<HTMLInputElement>("remember");
const rememberLabel = element<HTMLSpanElement>("remember-label");
const orbEl = element<HTMLDivElement>("orb");
const canvas = element<HTMLCanvasElement>("orb-canvas");
const toggleInputs = {
  enabled: { input: element<HTMLInputElement>("set-enabled"), label: element<HTMLSpanElement>("set-enabled-label") },
  autoOrb: { input: element<HTMLInputElement>("set-auto-orb"), label: element<HTMLSpanElement>("set-auto-orb-label") },
  showWave: { input: element<HTMLInputElement>("set-show-wave"), label: element<HTMLSpanElement>("set-show-wave-label") },
  showCaptions: { input: element<HTMLInputElement>("set-show-captions"), label: element<HTMLSpanElement>("set-show-captions-label") },
  autoCollapse: { input: element<HTMLInputElement>("set-auto-collapse"), label: element<HTMLSpanElement>("set-auto-collapse-label") },
  alwaysOnTop: { input: element<HTMLInputElement>("set-always-on-top"), label: element<HTMLSpanElement>("set-always-on-top-label") },
} as const;
const userMeterBars = Array.from(userMeter.children) as HTMLElement[];
const assistantMeterBars = Array.from(assistantMeter.children) as HTMLElement[];

const emptyFrame = (): OrbFrame => ({ activity: "idle", mic: 0, play: 0, caption: "", captionRole: null, muted: false, phase: "idle", ending: false, dialog: { user: null, assistant: null, history: [] }, video: { ...ORB_VIDEO_OFF } });
const cameraVideoControl = createOrbVideoControl({ button: cameraButton, label: cameraLabel, source: "camera", api, words, touchActivity: () => touchStripActivity() });
const desktopVideoControl = createOrbVideoControl({ button: desktopButton, label: desktopLabel, source: "desktop", api, words, touchActivity: () => touchStripActivity() });
let frame: OrbFrame = emptyFrame();
let settings: OrbSettings = { ...ORB_DEFAULT_SETTINGS };
const stripConfig = (): OrbStripConfig => { const { autoCollapse } = orbStripConfigOf(settings); return { autoCollapse }; };
let strip: OrbStripState = initialOrbStripState(stripConfig(), performance.now());
let desiredOpen = strip.open;
let panelOpen = false;
let reconcileRunning = false;
let settingsFocused = false;
let historySignature = "";
let mutedControlKey = "";
let dialogPaintKey = "";
let paintedActivity: string | null = null;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const clamp01 = (value: unknown) => { const number = Number(value); return Number.isFinite(number) ? clamp(number, 0, 1) : 0; };

function paintWords(): void {
  document.documentElement.lang = words === orbWords("zh-tw") ? "zh-TW" : words === orbWords("zh") ? "zh-CN" : "en";
  document.title = words.orbLabel;
  orbEl.setAttribute("aria-label", words.orbLabel);
  mutedBadge.textContent = words.mutedBadge;
  userTag.textContent = words.userTag;
  assistantTag.textContent = words.assistantTag;
  muteButton.title = words.mute;
  muteLabel.textContent = words.mute;
  mutedControlKey = "";
  cameraLabel.textContent = words.camera;
  desktopLabel.textContent = words.desktop;
  hangButton.title = words.hangUp;
  hangLabel.textContent = words.hangUp;
  expandButton.title = words.expandHint;
  expandButton.setAttribute("aria-label", words.expandHint);
  expandLabel.textContent = words.expand;
  openSettingsButton.title = words.settings;
  openSettingsButton.setAttribute("aria-label", words.settings);
  historyToggle.title = words.historyLabel;
  historyToggle.setAttribute("aria-label", words.historyLabel);
  historyTitle.textContent = words.historyTitle;
  historyClose.setAttribute("aria-label", words.done);
  settingsTitle.textContent = words.settings;
  settingsDoneButton.textContent = words.done;
  sizeLabel.textContent = words.size;
  opacityLabel.textContent = words.opacity;
  rememberLabel.textContent = words.remember;
  toggleInputs.enabled.label.textContent = words.enabled;
  toggleInputs.autoOrb.label.textContent = words.autoOrb;
  toggleInputs.showWave.label.textContent = words.showWave;
  toggleInputs.showCaptions.label.textContent = words.showCaptions;
  toggleInputs.autoCollapse.label.textContent = words.autoCollapse;
  toggleInputs.alwaysOnTop.label.textContent = words.alwaysOnTop;
  userMeter.setAttribute("aria-label", words.micLabel);
  assistantMeter.setAttribute("aria-label", words.playLabel);
}

/** Camera/Desktop buttons: real frame state only, shared control module (paint + click IPC). */
function paintVideoControls(): void {
  const video = frame.video ?? ORB_VIDEO_OFF;
  const context = { phase: frame.phase, ending: frame.ending };
  cameraVideoControl.paint(video, context);
  desktopVideoControl.paint(video, context);
}

function paintMuteControl(): void {
  const muted = frame.muted;
  const title = muted ? words.unmute : words.mute;
  const key = `${muted ? 1 : 0}|${title}|${words.mutedBadge}`;
  if (key === mutedControlKey) return;
  mutedControlKey = key;
  // The visible caption stays fixed; the mic/slashed-mic icon and active tint are the whole state change.
  muteButton.title = title;
  muteButton.setAttribute("aria-pressed", String(muted));
  muteButton.classList.toggle("active", muted);
  muteOnIcon.toggleAttribute("hidden", muted);
  muteOffIcon.toggleAttribute("hidden", !muted);
  mutedBadge.toggleAttribute("hidden", !muted);
}

function paintControls(): void {
  paintVideoControls();
  paintMuteControl();
  if (hangButton.disabled !== frame.ending) hangButton.disabled = frame.ending;
  const settingsExpanded = String(strip.settingsOpen);
  if (openSettingsButton.getAttribute("aria-expanded") !== settingsExpanded) openSettingsButton.setAttribute("aria-expanded", settingsExpanded);
  const historyExpanded = String(strip.historyOpen);
  if (historyToggle.getAttribute("aria-expanded") !== historyExpanded) historyToggle.setAttribute("aria-expanded", historyExpanded);
}

function paintMeter(bars: HTMLElement[], level: number): void {
  const segments = orbMeterSegments(level, ORB_STRIP_METER_SEGMENTS);
  for (let index = 0; index < bars.length; index += 1) {
    const fill = segments[index] ?? 0;
    bars[index]!.style.opacity = String(0.2 + 0.8 * fill);
    bars[index]!.style.transform = `scaleY(${0.72 + 0.28 * fill})`;
  }
}

/** Real text only: user partial is muted cyan-grey, final bright white; MengBot streams in white with a green tag. */
function paintDialog(): void {
  const user = frame.dialog.user;
  const assistant = frame.dialog.assistant;
  const key = [words.userTag, words.assistantTag, user?.text ?? "", user?.final ? 1 : 0, assistant?.text ?? "", assistant?.final ? 1 : 0].join("\u0001");
  if (key !== dialogPaintKey) {
    dialogPaintKey = key;
    userText.textContent = user ? orbStripLine(user.text) : "";
    assistantText.textContent = assistant ? orbStripLine(assistant.text) : "";
    lineUser.dataset.state = !user ? "empty" : user.final ? "final" : "partial";
    lineAssistant.dataset.state = !assistant ? "empty" : assistant.final ? "final" : "streaming";
    lineUser.setAttribute("aria-label", `${words.userTag}: ${user?.text ?? ""}`);
    lineAssistant.setAttribute("aria-label", `${words.assistantTag}: ${assistant?.text ?? ""}`);
  }
  paintMeter(userMeterBars, frame.mic);
  paintMeter(assistantMeterBars, frame.play);
  if (strip.historyOpen) paintHistory();
}

function paintHistory(): void {
  const history = frame.dialog.history;
  const signature = history.map((entry) => `${entry.role}\u0001${entry.final ? 1 : 0}\u0001${entry.text}`).join("\u0002");
  if (signature === historySignature && historyList.childElementCount > 0) return;
  historySignature = signature;
  historyList.replaceChildren();
  if (!history.length) {
    const empty = document.createElement("li");
    empty.className = "history-empty";
    empty.textContent = words.historyEmpty;
    historyList.append(empty);
    return;
  }
  for (const entry of history) {
    const row = document.createElement("li");
    row.className = "history-row";
    row.dataset.role = entry.role;
    row.dataset.final = String(entry.final);
    const tag = document.createElement("span");
    tag.className = `tag ${entry.role}`;
    tag.textContent = entry.role === "user" ? words.userTag : words.assistantTag;
    const text = document.createElement("span");
    text.className = "history-text";
    text.textContent = entry.text;
    row.append(tag, text);
    historyList.append(row);
  }
}

function paintFlags(): void {
  stage.dataset.showWave = settings.showWave === false ? "false" : "true";
  stage.dataset.showCaptions = settings.showCaptions === false ? "false" : "true";
}

function paintView(): void {
  const talk = panelOpen && !strip.settingsOpen && !strip.historyOpen;
  panel.toggleAttribute("hidden", !panelOpen);
  talkView.toggleAttribute("hidden", !talk);
  settingsView.toggleAttribute("hidden", !(panelOpen && strip.settingsOpen));
  historyView.toggleAttribute("hidden", !(panelOpen && strip.historyOpen));
  stage.dataset.expanded = panelOpen ? "true" : "false";
  panel.setAttribute("aria-label", strip.settingsOpen ? words.settingsLabel : strip.historyOpen ? words.historyTitle : words.panelLabel);
  paintControls();
  if (panelOpen && strip.historyOpen) paintHistory();
  const focusSettings = panelOpen && strip.settingsOpen;
  if (focusSettings && !settingsFocused) { settingsFocused = true; try { settingsView.focus({ preventScroll: true }); } catch { /* focus is best-effort */ } }
  else if (!focusSettings) settingsFocused = false;
}

function applySettings(next: Partial<OrbSettings> | null | undefined): void {
  if (!next || typeof next !== "object") return;
  if (typeof next.size === "number" && Number.isFinite(next.size)) {
    settings = { ...settings, size: clamp(Math.round(next.size), 80, 160) };
    stage.style.setProperty("--orb-size", `${settings.size}px`);
    sizeInput.value = String(settings.size);
    sizeValue.textContent = `${settings.size}px`;
  }
  if (typeof next.opacity === "number" && Number.isFinite(next.opacity)) {
    settings = { ...settings, opacity: Math.round(clamp(next.opacity, 0.55, 1) * 100) / 100 };
    orbEl.style.opacity = String(settings.opacity);
    const percent = Math.round(settings.opacity * 100);
    opacityInput.value = String(percent);
    opacityValue.textContent = `${percent}%`;
  }
  if (typeof next.rememberPosition === "boolean") {
    settings = { ...settings, rememberPosition: next.rememberPosition };
    rememberInput.checked = next.rememberPosition;
  }
  for (const key of ["enabled", "autoOrb", "showWave", "showCaptions", "autoCollapse", "alwaysOnTop"] as const) {
    if (typeof next[key] === "boolean") { settings = { ...settings, [key]: next[key] }; toggleInputs[key].input.checked = next[key] === true; }
  }
  paintFlags();
  const nextStrip = orbStripOnConfig(strip, stripConfig(), performance.now());
  if (nextStrip !== strip) setStrip(nextStrip);
}

let pendingPatch: Partial<OrbSettings> = {};
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
function queueSettings(patch: Partial<OrbSettings>): void {
  pendingPatch = { ...pendingPatch, ...patch };
  if (settingsTimer !== null) return;
  settingsTimer = setTimeout(() => {
    settingsTimer = null;
    const patchToSend = pendingPatch;
    pendingPatch = {};
    Promise.resolve(api?.updateSettings(patchToSend)).then((saved) => { if (saved) applySettings(saved); }).catch(() => undefined);
  }, 40);
}

function applyPlacement(placement: Partial<OrbPlacement> | null | undefined): void {
  if (!placement || typeof placement !== "object") return;
  if (placement.horizontal === "left" || placement.horizontal === "right") stage.dataset.orbH = placement.horizontal;
  if (placement.vertical === "top" || placement.vertical === "bottom") stage.dataset.orbV = placement.vertical;
}

function setStrip(next: OrbStripState): void {
  const previous = strip;
  strip = next;
  if (next.open !== desiredOpen) desiredOpen = next.open;
  // Activity timestamps and transcript snapshots change on almost every frame/touch; only a real pane/open change
  // needs the whole view repainted. Button state is painted by paintMuteControl / paintVideoControls instead.
  if (previous.open !== next.open || previous.settingsOpen !== next.settingsOpen || previous.historyOpen !== next.historyOpen) paintView();
  if (desiredOpen !== panelOpen) void reconcilePanel();
}

async function resizePanel(open: boolean): Promise<boolean | null> {
  if (!api?.setPanel) return open;
  try {
    if (open && typeof api.planPanel === "function") {
      try { applyPlacement((await api.planPanel(true)).placement); } catch { /* default anchor */ }
    }
    const result = await api.setPanel(open);
    if (!result || result.ok !== true) return null;
    if (result.expanded === true) applyPlacement(result.placement);
    else applyPlacement({ horizontal: "right", vertical: "bottom" });
    return result.expanded === true;
  } catch { return null; }
}

/** Serializes desired presentation to the one IPC resize at a time; frames arriving mid-resize are never dropped. */
async function reconcilePanel(): Promise<void> {
  if (reconcileRunning) return;
  reconcileRunning = true;
  try {
    while (desiredOpen !== panelOpen) {
      const target = desiredOpen;
      const opened = await resizePanel(target);
      if (opened === null || opened !== target) { if (opened === null) desiredOpen = panelOpen; break; }
      panelOpen = opened;
      paintView();
    }
  } finally {
    reconcileRunning = false;
    if (desiredOpen !== panelOpen && !panelBusyStop) void reconcilePanel();
  }
}
const panelBusyStop = false;

/** Text only ever reaches the page through textContent: speech is never markup. */
function adoptFrame(next: OrbFrame | null | undefined): void {
  if (!next || typeof next !== "object") return;
  const activity: OrbActivity = ORB_ACTIVITIES.includes(next.activity as OrbActivity) ? next.activity : "idle";
  const sourceDialog = next.dialog && typeof next.dialog === "object" ? next.dialog : null;
  const cleanLine = (line: { text?: unknown; final?: unknown } | null | undefined) => {
    if (!line || typeof line !== "object" || typeof line.text !== "string") return null;
    const text = line.text.replace(/\s+/g, " ").trim().slice(0, 200);
    return text ? { text, final: line.final === true } : null;
  };
  frame = {
    activity,
    mic: clamp01(next.mic),
    play: clamp01(next.play),
    caption: typeof next.caption === "string" ? next.caption.replace(/\s+/g, " ").slice(0, 120) : "",
    captionRole: next.captionRole === "assistant" || next.captionRole === "user" ? next.captionRole : null,
    muted: next.muted === true,
    phase: typeof next.phase === "string" ? next.phase : "live",
    ending: next.ending === true,
    video: orbVideoView(next.video),
    dialog: {
      user: cleanLine(sourceDialog?.user),
      assistant: cleanLine(sourceDialog?.assistant),
      history: Array.isArray(sourceDialog?.history) ? sourceDialog.history.slice(-6).flatMap((entry) => {
        if (!entry || typeof entry !== "object" || (entry.role !== "user" && entry.role !== "assistant") || typeof entry.text !== "string") return [];
        const text = entry.text.replace(/\s+/g, " ").trim().slice(0, 200);
        return text ? [{ role: entry.role, text, final: entry.final === true }] : [];
      }) : [],
    },
  };
  if (paintedActivity !== activity) {
    paintedActivity = activity;
    stage.dataset.activity = activity;
    const theme = orbTheme(activity);
    statusText.textContent = words.status[activity];
    statusDot.style.background = orbRgba(theme.primary);
    statusDot.style.boxShadow = `0 0 9px ${orbRgba(theme.primary, 0.85)}`;
  }
  const ariaLabel = `${words.orbLabel} · ${words.status[activity]}${frame.muted ? ` · ${words.mutedBadge}` : ""}`;
  if (orbEl.getAttribute("aria-label") !== ariaLabel) orbEl.setAttribute("aria-label", ariaLabel);
  paintDialog();
  paintControls();
  const now = performance.now();
  const nextStrip = orbStripOnFrame(strip, frame, now, stripConfig());
  if (nextStrip !== strip) setStrip(nextStrip);
}

// ---- pointer gestures: drag the ball (and the whole bar with it); still click toggles; double click restores main window ----
const DOUBLE_CLICK_MS = 260;
let clickTimer: ReturnType<typeof setTimeout> | null = null;
function cancelPendingClick(): boolean { if (clickTimer === null) return false; clearTimeout(clickTimer); clickTimer = null; return true; }
function onOrbClick(): void {
  if (cancelPendingClick()) { api?.restore(); return; }
  clickTimer = setTimeout(() => { clickTimer = null; setStrip(orbStripOnClick(strip, performance.now(), stripConfig())); }, DOUBLE_CLICK_MS);
}
const orbGesture = createOrbGesture({
  dragStart() { stage.dataset.dragging = "true"; setStrip(orbStripOnDragging(strip, true, performance.now())); api?.dragStart(); },
  dragMove() { api?.dragMove(); },
  dragEnd() { delete stage.dataset.dragging; setStrip(orbStripOnDragging(strip, false, performance.now())); void Promise.resolve(api?.dragEnd()).catch(() => undefined); },
  click() { onOrbClick(); },
});
orbEl.addEventListener("pointerdown", (event) => { if (!orbGesture.pointerDown(event)) return; try { orbEl.setPointerCapture(event.pointerId); } catch { /* capture optional */ } });
orbEl.addEventListener("pointermove", (event) => orbGesture.pointerMove(event));
orbEl.addEventListener("pointerup", (event) => orbGesture.pointerUp(event));
orbEl.addEventListener("pointercancel", (event) => orbGesture.pointerCancel(event.pointerId));
orbEl.addEventListener("lostpointercapture", (event) => orbGesture.pointerCancel(event.pointerId));
orbEl.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  cancelPendingClick();
  setStrip(orbStripOnClick(strip, performance.now(), stripConfig()));
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const now = performance.now();
  if (strip.settingsOpen) setStrip(orbStripOnSettings(strip, false, now));
  else if (strip.historyOpen) setStrip(orbStripOnHistory(strip, false, now));
  else if (strip.open) setStrip({ ...strip, open: false, lastActivityAt: now });
});
document.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  api?.contextMenu({ expand: words.expandHint, settings: words.settings, quit: words.quit });
});

function touchStripActivity(): void {
  // Operating any panel button (including Camera/Desktop) restarts the quiet countdown instead of folding under the pointer.
  setStrip(orbStripOnTouch(strip, performance.now()));
}
muteButton.addEventListener("click", () => {
  touchStripActivity();
  const next = !frame.muted;
  frame = { ...frame, muted: next };
  paintMuteControl();
  api?.setMuted(next);
});
hangButton.addEventListener("click", () => { if (frame.ending) return; hangButton.disabled = true; api?.hangUp(); });
expandButton.addEventListener("click", () => api?.restore());
openSettingsButton.addEventListener("click", () => setStrip(orbStripOnSettings(strip, true, performance.now())));
settingsDoneButton.addEventListener("click", () => { setStrip(orbStripOnSettings(strip, false, performance.now())); openSettingsButton.focus({ preventScroll: true }); });
historyToggle.addEventListener("click", () => setStrip(orbStripOnHistory(strip, !strip.historyOpen, performance.now())));
historyClose.addEventListener("click", () => setStrip(orbStripOnHistory(strip, false, performance.now())));
for (const line of [lineUser, lineAssistant]) line.addEventListener("click", () => { if (!strip.historyOpen) setStrip(orbStripOnHistory(strip, true, performance.now())); });

for (const control of panel.querySelectorAll("button, input, label")) {
  control.addEventListener("pointerdown", (event) => { event.stopPropagation(); touchStripActivity(); });
  control.addEventListener("click", (event) => event.stopPropagation());
}

sizeInput.addEventListener("input", () => { applySettings({ size: Number(sizeInput.value) }); queueSettings({ size: settings.size }); });
opacityInput.addEventListener("input", () => { applySettings({ opacity: Number(opacityInput.value) / 100 }); queueSettings({ opacity: settings.opacity }); });
rememberInput.addEventListener("change", () => { applySettings({ rememberPosition: rememberInput.checked }); queueSettings({ rememberPosition: settings.rememberPosition }); });
for (const key of ["enabled", "autoOrb", "showWave", "showCaptions", "autoCollapse", "alwaysOnTop"] as const) {
  const input = toggleInputs[key].input;
  input.addEventListener("change", () => { const checked = input.checked; applySettings({ [key]: checked }); queueSettings({ [key]: checked }); });
}

// ---- Canvas 2D: a deep-space glass sphere, luminous core, layered particles, aurora ribbons and a fine outer ring ----
const TAU = Math.PI * 2;
const ctx = canvas.getContext("2d");
const reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const MOTE_COUNT = 20;
const STAR_COUNT = 66;
const DUST_COUNT = 86;
/** Glow room outside the glass edge for the halo, ticks, spectrum arcs and sound rings. */
const OUTER_MARGIN = 9;

type ParticleLayer = "dust" | "star" | "mote";
interface Particle {
  layer: ParticleLayer;
  angle: number;
  radius: number;
  speed: number;
  size: number;
  twinkle: number;
  phase: number;
  mix: number;
  depth: number;
  eccentricity: number;
  flatten: number;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Fixed seed: the same constellation each launch, so it reads as one object rather than a fresh random cloud. */
const particles: Particle[] = (() => {
  const random = seeded(0x4a415256);
  const list: Particle[] = [];
  for (let index = 0; index < MOTE_COUNT; index += 1) {
    const radius = 0.3 + random() * 0.46;
    list.push({ layer: "mote", angle: random() * TAU, radius, speed: (random() < 0.8 ? 1 : -0.7) * (0.7 + random() * 0.7), size: 1.25 + random() * 1.15, twinkle: 0.8 + random() * 1.4, phase: random() * TAU, mix: 0.45 + random() * 0.5, depth: 0.74 + random() * 0.26, eccentricity: 0.05 + random() * 0.1, flatten: 0.86 + random() * 0.14 });
  }
  for (let index = 0; index < STAR_COUNT; index += 1) {
    const radius = 0.24 + random() * 0.58;
    list.push({ layer: "star", angle: random() * TAU, radius, speed: (random() < 0.86 ? 1 : -0.55) * (0.42 + random() * 0.9) * (0.55 + 0.62 / (radius + 0.3)), size: 0.7 + random() * 1.05, twinkle: 0.55 + random() * 1.9, phase: random() * TAU, mix: random(), depth: 0.42 + random() * 0.44, eccentricity: 0.06 + random() * 0.14, flatten: 0.8 + random() * 0.2 });
  }
  for (let index = 0; index < DUST_COUNT; index += 1) {
    const radius = Math.sqrt(random()) * 0.84 + 0.08;
    list.push({ layer: "dust", angle: random() * TAU, radius, speed: (random() < 0.7 ? 1 : -0.5) * (0.22 + random() * 0.52), size: 0.38 + random() * 0.62, twinkle: 0.45 + random() * 1.5, phase: random() * TAU, mix: random() * 0.75, depth: 0.22 + random() * 0.34, eccentricity: 0.04 + random() * 0.12, flatten: 0.78 + random() * 0.22 });
  }
  return list;
})();

let canvasWidth = 112;
let canvasHeight = 112;
/**
 * Keeps the Canvas 2D surface tied to the BALL'S own square box, never to the window. Opening the panel grows the window
 * (268x278) while #orb stays the same --orb-size square, so the backing store is left alone: assigning canvas.width/height
 * would clear the frame, reallocate the buffer and reset the context. syncOrbSurface only writes them when the ball box or
 * the device pixel ratio really changed (size slider, moving to another display). The particle list, elapsed time and spin
 * phase live outside the canvas and are never recreated here, so even a genuine resize continues the same animation.
 */
function resizeCanvas(): void {
  const rect = orbEl.getBoundingClientRect();
  // Work in CSS pixels of the ball on a crisp backing store; a zero measurement during a window transition falls back to the setting.
  const { metrics, backingStoreReset }: { metrics: OrbSurfaceMetrics; backingStoreReset: boolean } = syncOrbSurface(
    canvas, ctx, rect.width || settings.size, rect.height || settings.size, window.devicePixelRatio, settings.size,
  );
  canvasWidth = metrics.cssWidth;
  canvasHeight = metrics.cssHeight;
  if (backingStoreReset) {
    // The bitmap was cleared by a real ball-size / DPR change; draw a fresh frame now instead of showing an empty canvas until the next vsync.
    try { drawSphere(0); } catch { /* the animation loop will retry on the next frame */ }
  }
}
if (typeof ResizeObserver === "function") new ResizeObserver(resizeCanvas).observe(orbEl);
// Device-pixel-ratio changes (dragging to a denser display) arrive as window resize; a panel toggle lands here too but syncs to a no-op.
window.addEventListener("resize", resizeCanvas);

let elapsed = 0;
let spinPhase = 0;
let lastFrameAt = performance.now();
/** Palette actually on screen, eased toward the active state's palette so cyan → violet → amber never snaps. */
let displayColors: OrbColors = orbColors(orbTheme("idle"));
/**
 * Orbit geometry actually on screen. Each activity asks for a different pose (thinking pulls the whole particle field in
 * to ~0.6 R and spins ~10x faster than idle); drawing that target directly made every state change -- for example clicking
 * Mute while the real-time voice assistant is thinking -- teleport the particles. The displayed pose follows the target smoothly instead.
 */
let displayMotion: OrbMotionPose | null = null;

/** Three soft aurora currents behind the particles: wide, low-alpha strokes with a brighter filament inside. */
function drawAurora(R: number, t: number, motion: OrbMotion, energy: number, brightness: number, colors: OrbColors): void {
  ctx!.save();
  ctx!.globalCompositeOperation = "lighter";
  ctx!.lineCap = "round";
  const thinking = motion === "swirl";
  const segments = 40;
  for (let ribbon = 0; ribbon < 3; ribbon += 1) {
    const direction = ribbon % 2 === 0 ? 1 : -1;
    const base = t * (thinking ? 0.6 + ribbon * 0.12 : motion === "ripple" ? 0.2 + energy * 0.35 : 0.14) * direction + ribbon * (TAU / 3);
    const inner = thinking ? 0.3 : 0.48;
    const span = thinking ? 1.9 : 2.15;
    const points: Array<{ x: number; y: number }> = [];
    for (let index = 0; index <= segments; index += 1) {
      const u = index / segments;
      const angle = base + u * span;
      const wave = Math.sin(u * TAU * 1.35 + t * (thinking ? 2.1 : 0.8) + ribbon * 1.9);
      const breathe = 0.5 + 0.5 * Math.sin(t * (thinking ? 2.4 : 1.1) + ribbon * 2.1);
      const radius = R * (inner + 0.1 * wave + ribbon * 0.05 + 0.04 * breathe + (thinking ? 0.03 * Math.sin(u * 7 + t * 2.6) : energy * 0.035));
      points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius * 0.94 });
    }
    const trace = () => {
      ctx!.beginPath();
      ctx!.moveTo(points[0]!.x, points[0]!.y);
      for (let index = 1; index < points.length - 1; index += 1) {
        const current = points[index]!;
        const next = points[index + 1]!;
        ctx!.quadraticCurveTo(current.x, current.y, (current.x + next.x) / 2, (current.y + next.y) / 2);
      }
      const last = points[points.length - 1]!;
      ctx!.lineTo(last.x, last.y);
    };
    const strength = (0.6 + 0.4 * brightness) * (1 - ribbon * 0.18);
    trace();
    ctx!.strokeStyle = orbRgba(colors.primary, 0.07 * strength);
    ctx!.lineWidth = R * 0.2;
    ctx!.stroke();
    trace();
    ctx!.strokeStyle = orbRgba(colors.primary, 0.11 * strength);
    ctx!.lineWidth = R * 0.068;
    ctx!.stroke();
    trace();
    ctx!.strokeStyle = orbRgba(colors.secondary, 0.26 * strength);
    ctx!.lineWidth = Math.max(0.75, R * 0.017);
    ctx!.stroke();
  }
  ctx!.restore();
}

/** Soft radial cloud used for the inner core and the drifting nebula patches. */
function softBlob(x: number, y: number, radius: number, color: Rgb, alpha: number): void {
  if (alpha <= 0.002 || radius <= 0) return;
  const gradient = ctx!.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, orbRgba(color, alpha));
  gradient.addColorStop(0.42, orbRgba(color, alpha * 0.5));
  gradient.addColorStop(1, orbRgba(color, 0));
  ctx!.fillStyle = gradient;
  ctx!.beginPath();
  ctx!.arc(x, y, radius, 0, TAU);
  ctx!.fill();
}

function drawSphere(dt: number): void {
  if (!ctx) return;
  const width = canvasWidth;
  const height = canvasHeight;
  const R = Math.max(8, Math.min(width, height) / 2 - OUTER_MARGIN);
  const unit = R / 48;
  const theme = orbTheme(frame.activity);
  const motion: OrbMotion = theme.motion;
  const t = elapsed;
  displayColors = orbColorStep(displayColors, orbColors(theme), dt * 1000, reducedMotion ? 12 : 5.5);
  const colors = displayColors;
  const energy = orbMotionEnergy(frame.activity, frame.mic, frame.play);
  // The pose the activity asks for right now, eased from whatever was on screen last frame. The very first frame snaps to
  // the target (nothing was displayed yet); after that spin speed, orbit scale, brightness, halo and core all travel.
  const targetPose = orbMotionTarget(frame, t);
  displayMotion = displayMotion === null ? targetPose : orbMotionPoseStep(displayMotion, targetPose, dt * 1000, reducedMotion ? ORB_MOTION_REDUCED_EASE_RATE : ORB_MOTION_EASE_RATE);
  const { spinSpeed, radialScale, brightness, halo, corePulse } = displayMotion;
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width / 2, height / 2);
  if (motion === "shake") ctx.translate(Math.sin(t * 57) * 1.6 * unit, Math.cos(t * 43) * 1.2 * unit);
  spinPhase += dt * spinSpeed;

  // 1. Outer aura: a soft coloured mist hugging the glass.
  const aura = ctx.createRadialGradient(0, 0, R * 0.62, 0, 0, R + OUTER_MARGIN);
  aura.addColorStop(0, orbRgba(colors.primary, 0));
  aura.addColorStop(0.58, orbRgba(colors.primary, halo * 0.46));
  aura.addColorStop(0.78, orbRgba(colors.primary, halo * 0.28));
  aura.addColorStop(1, orbRgba(colors.primary, 0));
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, R + OUTER_MARGIN, 0, TAU);
  ctx.fill();

  // 2. Deep-space glass body: blue-black rim, lit upper-left, with a faint state-coloured sheen.
  const glass = ctx.createRadialGradient(-R * 0.3, -R * 0.34, R * 0.04, 0, 0, R);
  glass.addColorStop(0, "rgba(26, 46, 82, 0.965)");
  glass.addColorStop(0.34, "rgba(10, 24, 48, 0.972)");
  glass.addColorStop(0.7, "rgba(5, 13, 28, 0.98)");
  glass.addColorStop(1, "rgba(2, 6, 15, 0.988)");
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fillStyle = glass;
  ctx.fill();

  const sheen = ctx.createLinearGradient(-R, -R, R, R);
  sheen.addColorStop(0, orbRgba(colors.secondary, 0.12 + halo * 0.1));
  sheen.addColorStop(0.42, "rgba(255,255,255,0)");
  sheen.addColorStop(1, orbRgba(colors.primary, 0.06));
  ctx.fillStyle = sheen;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.clip();

  // 3. Interior: tint, drifting nebula clouds and aurora currents, all additive so they glow instead of muddying.
  const tint = ctx.createRadialGradient(0, R * 0.1, R * 0.04, 0, 0, R);
  tint.addColorStop(0, orbRgba(colors.primary, 0.12 + halo * 0.12));
  tint.addColorStop(0.62, orbRgba(colors.primary, 0.035));
  tint.addColorStop(1, orbRgba(colors.primary, 0));
  ctx.fillStyle = tint;
  ctx.fillRect(-R, -R, R * 2, R * 2);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  softBlob(Math.cos(t * 0.11 + 0.4) * R * 0.36, Math.sin(t * 0.09 + 1.1) * R * 0.32, R * 0.66, colors.primary, 0.075 + halo * 0.05);
  softBlob(Math.cos(-t * 0.08 + 2.6) * R * 0.38, Math.sin(-t * 0.07 + 0.4) * R * 0.34, R * 0.52, colors.secondary, 0.055 + halo * 0.04);
  ctx.restore();

  drawAurora(R, t, motion, energy, brightness, colors);

  // 4. Activity waves inside the glass.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  if (motion === "ripple") {
    for (let ring = 0; ring < 3; ring += 1) {
      const phase = (t * 0.8 + ring / 3) % 1;
      const radius = R * (0.2 + phase * 0.76);
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.strokeStyle = orbRgba(colors.primary, (1 - phase) * (0.08 + 0.4 * energy));
      ctx.lineWidth = 1 + energy * 1.3;
      ctx.stroke();
    }
  } else if (motion === "pulse") {
    const phase = (t * 0.92) % 1;
    ctx.beginPath();
    ctx.arc(0, 0, R * (0.34 + phase * 0.62), 0, TAU);
    ctx.strokeStyle = orbRgba(colors.primary, (1 - phase) * 0.28);
    ctx.lineWidth = 1.05;
    ctx.stroke();
  } else if (motion === "breathe" && frame.activity === "listening" && frame.mic > 0.04) {
    ctx.beginPath();
    ctx.arc(0, 0, R * (0.68 + frame.mic * 0.12), 0, TAU);
    ctx.strokeStyle = orbRgba(colors.primary, 0.08 + frame.mic * 0.24);
    ctx.lineWidth = 1.05;
    ctx.stroke();
  } else if (motion === "swirl") {
    // Thin spiral arms tighten toward the centre while thinking.
    for (let arm = 0; arm < 2; arm += 1) {
      const start = t * 1.6 + arm * Math.PI;
      ctx.beginPath();
      const steps = 26;
      for (let step = 0; step <= steps; step += 1) {
        const u = step / steps;
        const angle = start + u * 2.4;
        const radius = R * (0.14 + u * 0.46) * (0.94 + 0.06 * Math.sin(t * 2 + u * 5));
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius * 0.92;
        if (step === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = orbRgba(colors.secondary, 0.16);
      ctx.lineWidth = 1.2 * unit;
      ctx.lineCap = "round";
      ctx.stroke();
    }
  }
  ctx.restore();

  // 5. Inner core: a breathing luminous heart with a small satellite glow orbiting it.
  const coreRadius = R * (motion === "swirl" ? 0.27 + 0.055 * Math.sin(t * 1.5) : motion === "ripple" ? 0.25 + energy * 0.13 : 0.27 + 0.045 * Math.sin(t * 1.45) + (motion === "breathe" && frame.activity === "listening" ? frame.mic * 0.045 : 0));
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  softBlob(Math.sin(t * 0.7) * R * 0.025, Math.cos(t * 0.6) * R * 0.02, coreRadius * 1.55, colors.secondary, clamp(0.52 * corePulse + (motion === "ripple" ? energy * 0.2 : 0), 0, 0.94));
  softBlob(0, 0, coreRadius * 0.72, [255, 255, 255], 0.16 + 0.26 * corePulse);
  const orbit = t * (motion === "swirl" ? 3.6 : 0.9 + energy * 0.8) + (motion === "shake" ? Math.sin(t * 9) * 0.6 : 0);
  const satellite = coreRadius * (motion === "swirl" ? 0.9 : 0.74);
  softBlob(Math.cos(orbit) * satellite, Math.sin(orbit) * satellite * 0.8, coreRadius * 0.55, colors.primary, 0.34 * corePulse + 0.12);
  ctx.restore();

  // 6. Particles: far dust, orbiting stars and a few bright motes, all depth-sorted by size and alpha.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const particle of particles) {
    let radius = particle.radius + 0.018 * Math.sin(t * 0.85 + particle.phase);
    if (motion === "ripple") radius += energy * 0.036 * Math.sin(t * 8.5 + particle.phase);
    if (motion === "swirl") radius += 0.03 * Math.sin(t * 2.2 + particle.phase) - (particle.layer === "dust" ? 0.03 : 0);
    const distance = clamp(radius, 0.04, 0.985) * radialScale * R * 0.86;
    const angle = particle.angle + spinPhase * particle.speed + particle.eccentricity * Math.sin(t * 0.6 + particle.phase);
    let x = Math.cos(angle) * distance;
    let y = Math.sin(angle) * distance * particle.flatten;
    if (motion === "shake") {
      x += Math.sin(t * 61 + particle.phase * 7) * 1.3 * unit * particle.depth;
      y += Math.cos(t * 53 + particle.phase * 5) * 1.2 * unit * particle.depth;
    }
    const twinkle = 0.5 + 0.5 * Math.sin(t * particle.twinkle + particle.phase);
    const baseAlpha = particle.layer === "mote" ? 0.62 : particle.layer === "star" ? 0.52 : 0.34;
    const alpha = clamp(baseAlpha * (0.42 + 0.58 * twinkle) * (0.66 + 0.44 * brightness) * (0.5 + 0.5 * particle.depth) * 1.55, 0.04, 0.96);
    const color: Rgb = orbMix(colors.primary, colors.secondary, particle.mix * (0.35 + 0.55 * brightness));
    const size = particle.size * unit * (0.72 + 0.32 * particle.depth) * (motion === "ripple" ? 1 + energy * 0.3 : 1);
    if (particle.layer === "mote") {
      // Bright motes: a soft additive bloom plus a crisp bright point.
      ctx.fillStyle = orbRgba(color, alpha * 0.16);
      ctx.beginPath();
      ctx.arc(x, y, size * 3.2, 0, TAU);
      ctx.fill();
      ctx.fillStyle = orbRgba(color, alpha * 0.36);
      ctx.beginPath();
      ctx.arc(x, y, size * 1.7, 0, TAU);
      ctx.fill();
      ctx.fillStyle = orbRgba(orbMix(color, [255, 255, 255], 0.35), alpha);
      ctx.beginPath();
      ctx.arc(x, y, size * 0.72, 0, TAU);
      ctx.fill();
    } else {
      ctx.fillStyle = orbRgba(color, alpha);
      ctx.beginPath();
      ctx.arc(x, y, size, 0, TAU);
      ctx.fill();
      if (particle.layer === "star" && size > 1.15 * unit) {
        ctx.fillStyle = orbRgba(color, alpha * 0.12);
        ctx.beginPath();
        ctx.arc(x, y, size * 2.4, 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.restore();

  // 7. Depth vignette near the rim, so the glass reads as a sphere rather than a flat disc.
  const vignette = ctx.createRadialGradient(0, 0, R * 0.62, 0, 0, R);
  vignette.addColorStop(0, "rgba(0, 3, 10, 0)");
  vignette.addColorStop(0.84, "rgba(0, 3, 10, 0.22)");
  vignette.addColorStop(1, "rgba(0, 2, 8, 0.62)");
  ctx.fillStyle = vignette;
  ctx.fillRect(-R, -R, R * 2, R * 2);

  // 8. Glass reflections: a broad soft sheen and a small bright glint at the upper left, a coloured bounce at the lower right.
  ctx.save();
  ctx.translate(-R * 0.3, -R * 0.37);
  ctx.scale(1, 0.62);
  const sheenSpot = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.56);
  sheenSpot.addColorStop(0, "rgba(255, 255, 255, 0.23)");
  sheenSpot.addColorStop(0.45, "rgba(230, 244, 255, 0.085)");
  sheenSpot.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = sheenSpot;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.56, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(-R * 0.38, -R * 0.46);
  ctx.rotate(-0.5);
  ctx.scale(1, 0.42);
  const glint = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.2);
  glint.addColorStop(0, "rgba(255, 255, 255, 0.5)");
  glint.addColorStop(0.5, "rgba(255, 255, 255, 0.16)");
  glint.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = glint;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.2, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  softBlob(R * 0.42, R * 0.5, R * 0.55, colors.primary, 0.1 + halo * 0.12);
  ctx.restore();
  ctx.restore();

  // 9. Edges: crisp rim, white top-left highlight arc, coloured lower-right bounce arc.
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.strokeStyle = orbRgba(colors.rim, 0.34 + halo * 0.24);
  ctx.lineWidth = Math.max(1, 1.05 * unit);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, R - 1.7 * unit, Math.PI * 1.07, Math.PI * 1.6);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
  ctx.lineWidth = 1.3 * unit;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, R - 1.4 * unit, Math.PI * 0.12, Math.PI * 0.52);
  ctx.strokeStyle = orbRgba(colors.primary, 0.26 + halo * 0.2);
  ctx.lineWidth = 1.2 * unit;
  ctx.lineCap = "round";
  ctx.stroke();

  // 10. Real double sound ring: inner cyan microphone bars (24 short radial bars inside the glass) and outer emerald
  // assistant playback bars (24 longer radial bars with a glow outside the glass). Both follow the real smoothed call
  // levels; with no sound the bars stay on a static baseline (no invented movement). showWave=false hides them.
  const ringRadius = R + 1.4;
  if (settings.showWave !== false) {
    const micLevel = clamp01(frame.mic);
    const playLevel = clamp01(frame.play);
    const micBars = orbWaveBars(micLevel, t * 1.4, ORB_WAVE_BARS);
    const playBars = orbWaveBars(playLevel, -t * 1.1 + 0.7, ORB_WAVE_BARS);
    const micColor: Rgb = ORB_MIC_RING_COLOR;
    const playColor: Rgb = ORB_PLAY_RING_COLOR;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    // Base halo ring.
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, 0, TAU);
    ctx.strokeStyle = orbRgba(colors.rim, 0.16 + halo * 0.12);
    ctx.lineWidth = Math.max(0.75, 0.78 * unit);
    ctx.stroke();
    const micBase = R - 8.4 * unit;
    const micSilent = micLevel < 0.02;
    const playSilent = playLevel < 0.02;
    for (let bar = 0; bar < ORB_WAVE_BARS; bar += 1) {
      const angle = -Math.PI / 2 + (bar / ORB_WAVE_BARS) * TAU;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      // Inner ring: microphone, cyan, short bars hugging the inside of the rim.
      const micFill = micBars[bar] ?? 0;
      const micLength = micSilent ? 1.05 * unit : (1.3 + micFill * 5.2) * unit;
      const micAlpha = micSilent ? 0.24 : 0.36 + micFill * 0.62;
      ctx.beginPath();
      ctx.moveTo(cos * micBase, sin * micBase);
      ctx.lineTo(cos * (micBase + micLength), sin * (micBase + micLength));
      ctx.strokeStyle = orbRgba(micColor, micAlpha);
      ctx.lineWidth = Math.max(1.05, 1.5 * unit);
      ctx.stroke();
      // Outer ring: assistant playback, emerald, longer bars with a soft additive glow.
      const playFill = playBars[bar] ?? 0;
      const outerBase = R + 3.0;
      const playLength = playSilent ? 1.25 * unit : (1.6 + playFill * 4.2) * unit;
      const playAlpha = playSilent ? 0.2 : 0.4 + playFill * 0.6;
      if (!playSilent) {
        ctx.beginPath();
        ctx.moveTo(cos * outerBase, sin * outerBase);
        ctx.lineTo(cos * (outerBase + playLength), sin * (outerBase + playLength));
        ctx.strokeStyle = orbRgba(playColor, playAlpha * 0.22);
        ctx.lineWidth = Math.max(2.6, 3.6 * unit);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cos * outerBase, sin * outerBase);
      ctx.lineTo(cos * (outerBase + playLength), sin * (outerBase + playLength));
      ctx.strokeStyle = orbRgba(playColor, playAlpha);
      ctx.lineWidth = Math.max(1.15, 1.55 * unit);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 11. Acting: a thin amber ring with a rotating progress arc. Speaking: sound-wave rings spreading out past the glass.
  if (motion === "pulse") {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, 0, TAU);
    ctx.strokeStyle = orbRgba(colors.rim, 0.14);
    ctx.lineWidth = Math.max(1.3, 1.8 * unit);
    ctx.stroke();
    const start = t * 2.7 - Math.PI / 2;
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, start, start + Math.PI * 0.58);
    ctx.strokeStyle = orbRgba(colors.secondary, 0.95);
    ctx.lineWidth = Math.max(1.5, 2.1 * unit);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, start + Math.PI, start + Math.PI * 1.16);
    ctx.strokeStyle = orbRgba(colors.primary, 0.55);
    ctx.lineWidth = Math.max(1.2, 1.7 * unit);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
  }
  if (motion === "ripple" && energy > 0.03 && settings.showWave !== false) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let wave = 0; wave < 3; wave += 1) {
      const phase = (t * 0.78 + wave / 3) % 1;
      const radius = R + 1.2 + phase * (OUTER_MARGIN - 1.6);
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.strokeStyle = orbRgba(ORB_PLAY_RING_COLOR, Math.pow(1 - phase, 1.8) * (0.1 + 0.42 * energy));
      ctx.lineWidth = Math.max(0.8, (1.05 - phase * 0.45) * unit);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

function animate(now: number): void {
  const elapsedMs = Math.max(0, now - lastFrameAt);
  lastFrameAt = now;
  const dt = Math.min(0.05, elapsedMs / 1000) * (reducedMotion ? 0.3 : 1);
  elapsed += dt;
  try { drawSphere(dt); } catch { /* a lost 2D context must not stop the controls */ }
  requestAnimationFrame(animate);
}

async function boot(): Promise<void> {
  paintWords();
  applySettings({ ...ORB_DEFAULT_SETTINGS });
  adoptFrame(frame);
  paintView();
  resizeCanvas();
  requestAnimationFrame(animate);
  if (!api) return;
  api.onState((next) => adoptFrame(next));
  api.onSettings((next) => applySettings(next));
  api.onCommand((command) => {
    const now = performance.now();
    if (command?.type === "open-settings") setStrip(orbStripOnSettings(strip, true, now));
    else if (command?.type === "open-panel") setStrip({ ...strip, open: true, settingsOpen: false, historyOpen: false, lastActivityAt: now });
  });
  try {
    const hello = await api.hello();
    if (hello) {
      applySettings(hello.settings);
      if (hello.state) adoptFrame(hello.state);
      resizeCanvas();
    }
  } catch { /* main is not there yet; the default idle ball still draws */ }
}

void boot();
