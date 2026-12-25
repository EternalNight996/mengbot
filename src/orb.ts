// The Jarvis orb window's only script. It draws the particle ball on a transparent Canvas 2D surface and renders the
// small call panel; it never touches audio or the call itself, only the narrow window.jarvisOrb bridge main exposes.
import "./orb.css";
import { orbColorStep, orbColors, orbMix, orbRgba, orbTheme, orbWords, resolveOrbLanguage, type OrbColors, type OrbMotion, type Rgb } from "./lib/jarvis-orb-theme";
import { ORB_ACTIVITIES, ORB_DEFAULT_SETTINGS, type OrbActivity, type OrbFrame, type OrbSettings } from "./lib/jarvis-orb-state";
import { createOrbGesture } from "./lib/jarvis-orb-gesture";
import { ORB_MOTION_EASE_RATE, ORB_MOTION_REDUCED_EASE_RATE, orbMotionEnergy, orbMotionPoseStep, orbMotionTarget, type OrbMotionPose } from "./lib/jarvis-orb-motion";
import { syncOrbSurface, type OrbSurfaceMetrics } from "./lib/jarvis-orb-surface";

interface OrbLayout { panelWidth: number; panelHeight: number; gap: number }
interface OrbHello { settings?: Partial<OrbSettings>; state?: OrbFrame | null; layout?: Partial<OrbLayout> }
/**
 * Which corner of the (possibly grown) window the ball lives in. Main expands the window away from the ball and flips
 * these anchors near a screen edge so the ball itself never has to move when the panel opens; see electron/jarvis-orb.mjs.
 */
interface OrbPlacement { horizontal: "left" | "right"; vertical: "top" | "bottom" }
interface OrbPanelResult { ok: boolean; expanded?: boolean; placement?: Partial<OrbPlacement> }
interface OrbApi {
  hello(): Promise<OrbHello | null>;
  onState(callback: (frame: OrbFrame) => void): () => void;
  onSettings(callback: (settings: OrbSettings) => void): () => void;
  onCommand(callback: (command: { type?: string }) => void): () => void;
  /** Asks main where the expanded window would put the ball, without resizing anything yet. */
  planPanel?(open: boolean): Promise<OrbPanelResult>;
  setPanel(open: boolean): Promise<OrbPanelResult>;
  dragStart(): void;
  dragMove(): void;
  dragEnd(): Promise<unknown>;
  setMuted(muted: boolean): void;
  hangUp(): void;
  restore(): void;
  updateSettings(patch: Partial<OrbSettings>): Promise<OrbSettings | null>;
  contextMenu(labels: { expand: string; settings: string; quit: string }): void;
}
declare global { interface Window { jarvisOrb?: OrbApi } }

function element<T extends Element>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`The orb page is missing #${id}`);
  return found as unknown as T;
}

const api: OrbApi | undefined = window.jarvisOrb;
const words = orbWords(resolveOrbLanguage(navigator.language));
const stage = element<HTMLDivElement>("stage");
const panel = element<HTMLElement>("panel");
const mainView = element<HTMLDivElement>("panel-main");
const settingsView = element<HTMLDivElement>("panel-settings");
const statusDot = element<HTMLSpanElement>("status-dot");
const statusText = element<HTMLSpanElement>("status-text");
const mutedBadge = element<HTMLSpanElement>("muted-badge");
const captionEl = element<HTMLParagraphElement>("caption");
const muteButton = element<HTMLButtonElement>("mute");
const muteLabel = element<HTMLSpanElement>("mute-label");
const muteOnIcon = element<SVGSVGElement>("mute-on-icon");
const muteOffIcon = element<SVGSVGElement>("mute-off-icon");
const hangButton = element<HTMLButtonElement>("hangup");
const hangLabel = element<HTMLSpanElement>("hangup-label");
const expandButton = element<HTMLButtonElement>("expand");
const expandLabel = element<HTMLSpanElement>("expand-label");
const quitButton = element<HTMLButtonElement>("quit");
const openSettingsButton = element<HTMLButtonElement>("open-settings");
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

let frame: OrbFrame = { activity: "idle", mic: 0, play: 0, caption: "", captionRole: null, muted: false, phase: "idle", ending: false };
let settings: OrbSettings = { ...ORB_DEFAULT_SETTINGS };
let panelOpen = false;
let settingsOpen = false;
let panelBusy = false;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const clamp01 = (value: unknown) => { const number = Number(value); return Number.isFinite(number) ? clamp(number, 0, 1) : 0; };

function paintWords(): void {
  document.documentElement.lang = words === orbWords("zh") ? "zh-CN" : "en";
  mutedBadge.textContent = words.mutedBadge;
  muteButton.title = words.mute;
  hangButton.title = words.hangUp;
  hangLabel.textContent = words.hangUp;
  expandButton.title = words.expandHint;
  expandButton.setAttribute("aria-label", words.expandHint);
  expandLabel.textContent = words.expand;
  quitButton.textContent = words.quit;
  openSettingsButton.textContent = words.settings;
  settingsTitle.textContent = words.settings;
  settingsDoneButton.textContent = words.done;
  sizeLabel.textContent = words.size;
  opacityLabel.textContent = words.opacity;
  rememberLabel.textContent = words.remember;
  panel.setAttribute("aria-label", words.panelLabel);
}

function paintControls(): void {
  const muted = frame.muted;
  muteLabel.textContent = muted ? words.unmute : words.mute;
  muteButton.title = muted ? words.unmute : words.mute;
  muteButton.setAttribute("aria-pressed", String(muted));
  muteButton.classList.toggle("active", muted);
  muteOnIcon.toggleAttribute("hidden", muted);
  muteOffIcon.toggleAttribute("hidden", !muted);
  mutedBadge.toggleAttribute("hidden", !muted);
  hangButton.disabled = frame.ending;
  openSettingsButton.setAttribute("aria-expanded", String(settingsOpen && panelOpen));
}

/** Text only ever reaches the page through textContent: a caption is speech, never markup. */
function adoptFrame(next: OrbFrame | null | undefined): void {
  if (!next || typeof next !== "object") return;
  const activity: OrbActivity = ORB_ACTIVITIES.includes(next.activity as OrbActivity) ? next.activity : "idle";
  frame = {
    activity,
    mic: clamp01(next.mic),
    play: clamp01(next.play),
    caption: typeof next.caption === "string" ? next.caption.replace(/\s+/g, " ").slice(0, 120) : "",
    captionRole: next.captionRole === "assistant" || next.captionRole === "user" ? next.captionRole : null,
    muted: next.muted === true,
    phase: typeof next.phase === "string" ? next.phase : "live",
    ending: next.ending === true,
  };
  stage.dataset.activity = activity;
  const theme = orbTheme(activity);
  statusText.textContent = words.status[activity];
  statusDot.style.background = orbRgba(theme.primary);
  statusDot.style.boxShadow = `0 0 9px ${orbRgba(theme.primary, 0.85)}`;
  captionEl.textContent = frame.caption;
  captionEl.title = frame.caption;
  captionEl.toggleAttribute("hidden", !frame.caption);
  orbEl.setAttribute("aria-label", `${words.orbLabel} · ${words.status[activity]}${frame.muted ? ` · ${words.mutedBadge}` : ""}`);
  paintControls();
}

function paintView(): void {
  panel.toggleAttribute("hidden", !panelOpen);
  mainView.toggleAttribute("hidden", settingsOpen);
  settingsView.toggleAttribute("hidden", !settingsOpen);
  stage.dataset.expanded = panelOpen ? "true" : "false";
  panel.setAttribute("aria-label", settingsOpen ? words.settingsLabel : words.panelLabel);
  paintControls();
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
}

function applyLayout(layout: Partial<OrbLayout> | null | undefined): void {
  if (!layout || typeof layout !== "object") return;
  if (Number.isFinite(layout.panelWidth)) stage.style.setProperty("--orb-panel-width", `${clamp(Number(layout.panelWidth), 200, 360)}px`);
  if (Number.isFinite(layout.panelHeight)) stage.style.setProperty("--orb-panel-height", `${clamp(Number(layout.panelHeight), 120, 240)}px`);
  if (Number.isFinite(layout.gap)) stage.style.setProperty("--orb-gap", `${clamp(Number(layout.gap), 0, 24)}px`);
}

let pendingPatch: Partial<OrbSettings> = {};
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
/** Slider drags are coalesced into ~25 updates a second; main persists the normalized result and resizes the window. */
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

/** Moves the ball (and, while open, its panel) to the corner of the window main is about to give us. */
function applyPlacement(placement: Partial<OrbPlacement> | null | undefined): void {
  if (!placement || typeof placement !== "object") return;
  // While the window is still the folded square every corner coincides, so this is safe to apply before the resize.
  if (placement.horizontal === "left" || placement.horizontal === "right") stage.dataset.orbH = placement.horizontal;
  if (placement.vertical === "top" || placement.vertical === "bottom") stage.dataset.orbV = placement.vertical;
}

async function setPanel(open: boolean): Promise<void> {
  if (panelBusy) return;
  if (!api?.setPanel) { panelOpen = open; if (!open) settingsOpen = false; paintView(); return; }
  if (open === panelOpen) { paintView(); return; }
  panelBusy = true;
  try {
    if (open && typeof api.planPanel === "function") {
      // Ask where the grown window will put the ball and pin it to that corner while the window is still square. When main
      // then grows the window away from the ball, the very first painted expanded frame already has it at the same spot.
      try { applyPlacement((await api.planPanel(true)).placement); } catch { /* fall back to the default corner */ }
    }
    const result = await api.setPanel(open);
    if (result && result.ok === true) {
      panelOpen = result.expanded === true;
      if (!panelOpen) {
        settingsOpen = false;
        // Folded back to a square: every corner is the ball, so reset to the default anchors for the next open.
        applyPlacement({ horizontal: "right", vertical: "bottom" });
      } else {
        applyPlacement(result.placement);
      }
    }
  } catch { /* main restores the window on its own if the orb is going away */ } finally {
    panelBusy = false;
    paintView();
  }
}

// ---- pointer gestures: drag moves the window through main; a still click toggles the panel; two clicks restore ----
const DOUBLE_CLICK_MS = 260;
let clickTimer: ReturnType<typeof setTimeout> | null = null;

function cancelPendingClick(): boolean {
  if (clickTimer === null) return false;
  clearTimeout(clickTimer);
  clickTimer = null;
  return true;
}

function openPanel(): void {
  settingsOpen = false;
  void setPanel(true);
}

function onOrbClick(): void {
  if (cancelPendingClick()) {
    api?.restore();
    return;
  }
  clickTimer = setTimeout(() => {
    clickTimer = null;
    if (panelOpen) void setPanel(false);
    else openPanel();
  }, DOUBLE_CLICK_MS);
}

/**
 * Main is only told about a drag once the pointer has really travelled past the slop radius (see jarvis-orb-gesture.ts).
 * A pointerdown or a still click therefore sends no drag IPC at all, so pressing the ball or one of its buttons can never
 * move the window; dragEnd mirrors dragStart one-for-one, and a cancelled or captured-lost pointer is never a click.
 */
const orbGesture = createOrbGesture({
  dragStart() {
    stage.dataset.dragging = "true";
    api?.dragStart();
  },
  dragMove() {
    api?.dragMove();
  },
  dragEnd() {
    delete stage.dataset.dragging;
    void Promise.resolve(api?.dragEnd()).catch(() => undefined);
  },
  click() {
    onOrbClick();
  },
});
orbEl.addEventListener("pointerdown", (event) => {
  if (!orbGesture.pointerDown(event)) return;
  try { orbEl.setPointerCapture(event.pointerId); } catch { /* capture is best-effort */ }
});
orbEl.addEventListener("pointermove", (event) => orbGesture.pointerMove(event));
orbEl.addEventListener("pointerup", (event) => orbGesture.pointerUp(event));
orbEl.addEventListener("pointercancel", (event) => orbGesture.pointerCancel(event.pointerId));
orbEl.addEventListener("lostpointercapture", (event) => orbGesture.pointerCancel(event.pointerId));
orbEl.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  cancelPendingClick();
  if (panelOpen) void setPanel(false);
  else openPanel();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (settingsOpen) { settingsOpen = false; paintView(); }
  else if (panelOpen) void setPanel(false);
});
document.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  api?.contextMenu({ expand: words.expandHint, settings: words.settings, quit: words.quit });
});

muteButton.addEventListener("click", () => {
  const next = !frame.muted;
  adoptFrame({ ...frame, muted: next });
  api?.setMuted(next);
});
hangButton.addEventListener("click", () => {
  if (frame.ending) return;
  hangButton.disabled = true;
  api?.hangUp();
});
expandButton.addEventListener("click", () => api?.restore());
quitButton.addEventListener("click", () => api?.restore());
openSettingsButton.addEventListener("click", () => { settingsOpen = true; paintView(); });
settingsDoneButton.addEventListener("click", () => { settingsOpen = false; paintView(); openSettingsButton.focus(); });

// The panel is a sibling of the ball today, so its controls never reach the orb gesture handlers. Stop pointer and click
// propagation anyway: a stray press on Mute / Hang up / Expand / settings must never be mistaken for a ball gesture, even if
// the markup is ever nested, and doing so keeps button clicks from bubbling into anything that listens for orb presses.
for (const control of panel.querySelectorAll("button, input")) {
  control.addEventListener("pointerdown", (event) => event.stopPropagation());
  control.addEventListener("click", (event) => event.stopPropagation());
}

sizeInput.addEventListener("input", () => {
  applySettings({ size: Number(sizeInput.value) });
  queueSettings({ size: settings.size });
});
opacityInput.addEventListener("input", () => {
  applySettings({ opacity: Number(opacityInput.value) / 100 });
  queueSettings({ opacity: settings.opacity });
});
rememberInput.addEventListener("change", () => {
  applySettings({ rememberPosition: rememberInput.checked });
  queueSettings({ rememberPosition: settings.rememberPosition });
});

// ---- Canvas 2D: a deep-space glass sphere, luminous core, layered particles, aurora ribbons and a fine outer ring ----
const TAU = Math.PI * 2;
const ctx = canvas.getContext("2d");
const reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const MOTE_COUNT = 20;
const STAR_COUNT = 66;
const DUST_COUNT = 86;
/** Glow room outside the glass edge for the halo, ticks, spectrum arcs and sound rings. */
const OUTER_MARGIN = 8;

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
 * Mute while Jarvis is thinking -- teleport the particles. The displayed pose follows the target smoothly instead.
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

  // 10. Fine outer halo ring, dial ticks and voice-reactive spectrum arcs outside the glass.
  const ringRadius = R + 2.3;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.beginPath();
  ctx.arc(0, 0, ringRadius, 0, TAU);
  ctx.strokeStyle = orbRgba(colors.rim, 0.16 + halo * 0.14);
  ctx.lineWidth = Math.max(0.75, 0.8 * unit);
  ctx.stroke();
  const tickCount = 48;
  for (let tick = 0; tick < tickCount; tick += 1) {
    const angle = (tick / tickCount) * TAU - Math.PI / 2;
    const major = tick % 6 === 0;
    const inner = ringRadius + 1.1;
    const outer = ringRadius + (major ? 2.7 : 1.9);
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
    ctx.strokeStyle = orbRgba(colors.rim, major ? 0.24 + halo * 0.16 : 0.12 + halo * 0.08);
    ctx.lineWidth = Math.max(0.65, (major ? 0.85 : 0.65) * unit);
    ctx.stroke();
  }
  const spectrumEnergy = motion === "ripple" ? frame.play : motion === "breathe" && frame.activity === "listening" ? frame.mic : 0;
  if (spectrumEnergy > 0.03) {
    const bands = 30;
    for (let band = 0; band < bands; band += 1) {
      // Decorative voice-reactive arcs around the dial; their height follows the real smoothed mic / playback level.
      const shape = 0.35 + 0.65 * Math.abs(Math.sin(band * 0.91 + t * 2.4) * Math.cos(band * 1.73 - t * 1.7));
      const amplitude = Math.min(1, spectrumEnergy * (0.55 + 0.65 * shape));
      if (amplitude < 0.08) continue;
      const angle = (band / bands) * TAU - Math.PI / 2 + 0.04;
      const radius = ringRadius + 2.6 + amplitude * 2.3;
      ctx.beginPath();
      ctx.arc(0, 0, radius, angle, angle + (TAU / bands) * 0.52);
      ctx.strokeStyle = orbRgba(colors.secondary, 0.2 + amplitude * 0.55);
      ctx.lineWidth = Math.max(0.9, 1.25 * unit);
      ctx.lineCap = "round";
      ctx.stroke();
    }
  }
  ctx.restore();

  // 11. Acting: a thin amber ring with a rotating progress arc. Speaking: sound-wave rings spreading out past the glass.
  if (motion === "pulse") {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, 0, TAU);
    ctx.strokeStyle = orbRgba(colors.rim, 0.14);
    ctx.lineWidth = Math.max(1.2, 1.6 * unit);
    ctx.stroke();
    const start = t * 2.7 - Math.PI / 2;
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, start, start + Math.PI * 0.58);
    ctx.strokeStyle = orbRgba(colors.secondary, 0.95);
    ctx.lineWidth = Math.max(1.4, 1.9 * unit);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, start + Math.PI, start + Math.PI * 1.16);
    ctx.strokeStyle = orbRgba(colors.primary, 0.55);
    ctx.lineWidth = Math.max(1.1, 1.5 * unit);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
  }
  if (motion === "ripple" && energy > 0.03) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let wave = 0; wave < 3; wave += 1) {
      const phase = (t * 0.78 + wave / 3) % 1;
      const radius = R + 1.2 + phase * (OUTER_MARGIN - 1.6);
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.strokeStyle = orbRgba(colors.primary, Math.pow(1 - phase, 1.8) * (0.1 + 0.48 * energy));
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
  applySettings({ size: ORB_DEFAULT_SETTINGS.size, opacity: ORB_DEFAULT_SETTINGS.opacity, rememberPosition: ORB_DEFAULT_SETTINGS.rememberPosition });
  adoptFrame(frame);
  paintView();
  resizeCanvas();
  requestAnimationFrame(animate);
  if (!api) return;
  api.onState((next) => adoptFrame(next));
  api.onSettings((next) => applySettings(next));
  api.onCommand((command) => {
    // The tray / context menu asks for the panel; open it through setPanel so main resizes only after planPanel has told us
    // which corner to pin the ball to. Forcing panelOpen here would grow the window behind the layout's back.
    if (command?.type === "open-settings" || command?.type === "open-panel") {
      settingsOpen = command.type === "open-settings";
      if (panelOpen) paintView();
      else void setPanel(true);
    }
  });
  try {
    const hello = await api.hello();
    if (hello) {
      applyLayout(hello.layout);
      applySettings(hello.settings);
      if (hello.state) adoptFrame(hello.state);
      resizeCanvas();
    }
  } catch { /* main is not there yet; the default idle ball still draws */ }
}

void boot();
