// The Jarvis orb window's only script. It draws the particle ball on a transparent Canvas 2D surface and renders the
// small call panel; it never touches audio or the call itself, only the narrow window.jarvisOrb bridge main exposes.
import "./orb.css";
import { orbMix, orbRgba, orbTheme, orbWords, resolveOrbLanguage, type OrbMotion, type Rgb } from "./lib/jarvis-orb-theme";
import { ORB_ACTIVITIES, ORB_DEFAULT_SETTINGS, type OrbActivity, type OrbFrame, type OrbSettings } from "./lib/jarvis-orb-state";

interface OrbLayout { panelWidth: number; panelHeight: number; gap: number }
interface OrbHello { settings?: Partial<OrbSettings>; state?: OrbFrame | null; layout?: Partial<OrbLayout> }
interface OrbApi {
  hello(): Promise<OrbHello | null>;
  onState(callback: (frame: OrbFrame) => void): () => void;
  onSettings(callback: (settings: OrbSettings) => void): () => void;
  onCommand(callback: (command: { type?: string }) => void): () => void;
  setPanel(open: boolean): Promise<{ ok: boolean; expanded?: boolean }>;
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

async function setPanel(open: boolean): Promise<void> {
  if (panelBusy) return;
  if (!api?.setPanel) { panelOpen = open; if (!open) settingsOpen = false; paintView(); return; }
  if (open === panelOpen) { paintView(); return; }
  panelBusy = true;
  try {
    const result = await api.setPanel(open);
    if (result && result.ok === true) {
      panelOpen = result.expanded === true;
      if (!panelOpen) settingsOpen = false;
    }
  } catch { /* main restores the window on its own if the orb is going away */ } finally {
    panelBusy = false;
    paintView();
  }
}

// ---- pointer gestures: drag moves the window through main; a still click toggles the panel; two clicks restore ----
interface Gesture { pointerId: number; startX: number; startY: number; moved: boolean }
const DRAG_THRESHOLD_PX = 4;
const DOUBLE_CLICK_MS = 260;
let gesture: Gesture | null = null;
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

function endGesture(event: PointerEvent, cancelled: boolean): void {
  const current = gesture;
  if (!current || event.pointerId !== current.pointerId) return;
  gesture = null;
  delete stage.dataset.dragging;
  try { orbEl.releasePointerCapture(current.pointerId); } catch { /* capture was already released */ }
  void Promise.resolve(api?.dragEnd()).catch(() => undefined);
  if (!cancelled && event.type === "pointerup" && !current.moved) onOrbClick();
}

orbEl.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || gesture) return;
  gesture = { pointerId: event.pointerId, startX: event.screenX, startY: event.screenY, moved: false };
  try { orbEl.setPointerCapture(event.pointerId); } catch { /* capture is best-effort */ }
  api?.dragStart();
});
orbEl.addEventListener("pointermove", (event) => {
  const current = gesture;
  if (!current || event.pointerId !== current.pointerId) return;
  if (!current.moved) {
    if (Math.hypot(event.screenX - current.startX, event.screenY - current.startY) < DRAG_THRESHOLD_PX) return;
    current.moved = true;
    stage.dataset.dragging = "true";
  }
  api?.dragMove();
});
orbEl.addEventListener("pointerup", (event) => endGesture(event, false));
orbEl.addEventListener("pointercancel", (event) => endGesture(event, true));
orbEl.addEventListener("lostpointercapture", () => {
  if (!gesture) return;
  gesture = null;
  delete stage.dataset.dragging;
  void Promise.resolve(api?.dragEnd()).catch(() => undefined);
});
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

// ---- Canvas 2D particles ----
const TAU = Math.PI * 2;
const ctx = canvas.getContext("2d");
const reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const PARTICLE_COUNT = 148;

interface Particle { angle: number; radius: number; speed: number; size: number; twinkle: number; phase: number; mix: number; depth: number }

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Fixed seed: the same constellation every time, so the ball feels like one object rather than a new random cloud. */
const particles: Particle[] = (() => {
  const random = seeded(0x4a415256);
  const list: Particle[] = [];
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    const radius = Math.sqrt(random()) * 0.82 + 0.05;
    const direction = random() < 0.86 ? 1 : -0.6;
    list.push({
      angle: random() * TAU,
      radius,
      speed: direction * (0.38 + random() * 1.05) * (0.55 + 0.75 / (radius + 0.35)),
      size: 0.65 + random() * random() * 2.1,
      twinkle: 0.7 + random() * 2.4,
      phase: random() * TAU,
      mix: random(),
      depth: 0.42 + random() * 0.58,
    });
  }
  return list;
})();

let canvasWidth = 112;
let canvasHeight = 112;
function resizeCanvas(): void {
  const rect = orbEl.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width || settings.size));
  const height = Math.max(1, Math.round(rect.height || settings.size));
  const ratio = clamp(window.devicePixelRatio || 1, 1, 2.5);
  canvasWidth = width;
  canvasHeight = height;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
}
if (typeof ResizeObserver === "function") new ResizeObserver(resizeCanvas).observe(orbEl);
window.addEventListener("resize", resizeCanvas);

let elapsed = 0;
let spinPhase = 0;
let lastFrameAt = performance.now();

function drawSphere(dt: number): void {
  if (!ctx) return;
  const width = canvasWidth;
  const height = canvasHeight;
  const R = Math.max(8, Math.min(width, height) / 2 - 5);
  const unit = R / 50;
  const theme = orbTheme(frame.activity);
  const motion: OrbMotion = theme.motion;
  const t = elapsed;
  const energy = motion === "ripple" ? frame.play : motion === "breathe" && frame.activity === "listening" ? frame.mic : Math.max(frame.mic, frame.play) * 0.5;
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width / 2, height / 2);

  // A light shake for errors only; everything else stays perfectly steady while drawing elsewhere.
  if (motion === "shake") ctx.translate(Math.sin(t * 57) * 1.7, Math.cos(t * 43) * 1.3);

  let spinSpeed = 0.36;
  let radialScale = 1;
  let brightness = 0.82;
  let halo = 0.4;
  switch (motion) {
    case "breathe": {
      const breath = 0.5 + 0.5 * Math.sin(t * 1.55);
      const listening = frame.activity === "listening";
      spinSpeed = listening ? 0.5 + frame.mic * 1.5 : 0.34 + frame.mic * 0.45;
      radialScale = 1 + 0.028 * Math.sin(t * 1.55) + (listening ? frame.mic * 0.085 : frame.mic * 0.035);
      brightness = listening ? 0.8 + frame.mic * 0.22 : 0.76 + 0.08 * breath;
      halo = listening ? 0.46 + frame.mic * 0.38 : 0.34 + 0.16 * breath + frame.mic * 0.12;
      break;
    }
    case "swirl": {
      spinSpeed = 3.1 + 0.5 * Math.sin(t * 1.2);
      radialScale = 0.58 + 0.12 * Math.sin(t * 1.75) + 0.04 * Math.sin(t * 3.3);
      brightness = 0.9 + 0.1 * Math.sin(t * 2.4);
      halo = 0.5 + 0.12 * Math.sin(t * 2.1);
      break;
    }
    case "pulse": {
      const beat = 0.5 + 0.5 * Math.sin(t * 6.2);
      spinSpeed = 1.3;
      radialScale = 1 + 0.036 * Math.sin(t * 6.2) + 0.014 * Math.sin(t * 2.3);
      brightness = 0.86 + 0.14 * beat;
      halo = 0.46 + 0.24 * beat;
      break;
    }
    case "ripple": {
      spinSpeed = 0.7 + energy * 1.6;
      radialScale = 1 + energy * (0.105 + 0.045 * Math.sin(t * 8.5));
      brightness = 0.72 + energy * 0.28;
      halo = 0.36 + 0.46 * energy;
      break;
    }
    case "shake": {
      spinSpeed = 0.45;
      radialScale = 1;
      brightness = 0.8;
      halo = 0.42 + 0.16 * Math.abs(Math.sin(t * 9));
      break;
    }
  }
  spinPhase += dt * spinSpeed;

  // Outer aura: a soft halo just outside the glass, brighter with voice or motion.
  const aura = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R + 5);
  aura.addColorStop(0, orbRgba(theme.primary, 0));
  aura.addColorStop(0.72, orbRgba(theme.primary, halo * 0.52));
  aura.addColorStop(0.86, orbRgba(theme.primary, halo * 0.34));
  aura.addColorStop(1, orbRgba(theme.primary, 0));
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, R + 5, 0, TAU);
  ctx.fill();

  // Dark glass: nearly black at the rim, faintly blue at the lit upper-left.
  const glass = ctx.createRadialGradient(-R * 0.28, -R * 0.32, R * 0.04, 0, 0, R);
  glass.addColorStop(0, "rgba(30, 42, 60, 0.97)");
  glass.addColorStop(0.5, "rgba(12, 20, 32, 0.975)");
  glass.addColorStop(1, "rgba(4, 8, 14, 0.985)");
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fillStyle = glass;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.clip();

  // Interior tint that follows the current state.
  const tint = ctx.createRadialGradient(0, R * 0.08, R * 0.05, 0, 0, R);
  tint.addColorStop(0, orbRgba(theme.primary, 0.11 + halo * 0.14));
  tint.addColorStop(0.62, orbRgba(theme.primary, 0.035));
  tint.addColorStop(1, orbRgba(theme.primary, 0));
  ctx.fillStyle = tint;
  ctx.fillRect(-R, -R, R * 2, R * 2);

  // Speaking: rings spread outward with the bot's voice. Acting: one soft amber wave per pulse.
  if (motion === "ripple") {
    for (let ring = 0; ring < 3; ring += 1) {
      const phase = (t * 0.82 + ring / 3) % 1;
      const radius = R * (0.2 + phase * 0.75);
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.strokeStyle = orbRgba(theme.primary, (1 - phase) * (0.1 + 0.46 * energy));
      ctx.lineWidth = 1.1 + energy * 1.4;
      ctx.stroke();
    }
  } else if (motion === "pulse") {
    const phase = (t * 0.95) % 1;
    ctx.beginPath();
    ctx.arc(0, 0, R * (0.34 + phase * 0.62), 0, TAU);
    ctx.strokeStyle = orbRgba(theme.primary, (1 - phase) * 0.3);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  } else if (motion === "breathe" && frame.activity === "listening" && frame.mic > 0.04) {
    ctx.beginPath();
    ctx.arc(0, 0, R * (0.68 + frame.mic * 0.12), 0, TAU);
    ctx.strokeStyle = orbRgba(theme.primary, 0.08 + frame.mic * 0.24);
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  // The core glow sits under the particles.
  const corePulse = motion === "ripple" ? 0.3 + 0.7 * energy
    : motion === "pulse" ? 0.55 + 0.35 * (0.5 + 0.5 * Math.sin(t * 6.2))
    : motion === "swirl" ? 0.72 + 0.24 * Math.sin(t * 2.1)
    : motion === "shake" ? 0.55 + 0.15 * Math.abs(Math.sin(t * 9))
    : 0.5 + 0.28 * (0.5 + 0.5 * Math.sin(t * 1.55));
  const coreRadius = R * (motion === "swirl" ? 0.3 + 0.06 * Math.sin(t * 1.4) : motion === "ripple" ? 0.27 + energy * 0.12 : 0.3 + 0.05 * (motion === "breathe" && frame.activity === "listening" ? frame.mic : 0));
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, coreRadius);
  core.addColorStop(0, orbRgba(theme.secondary, clamp(0.5 * corePulse + (motion === "ripple" ? energy * 0.22 : 0), 0, 0.92)));
  core.addColorStop(0.42, orbRgba(theme.primary, 0.3 * corePulse));
  core.addColorStop(1, orbRgba(theme.primary, 0));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, coreRadius, 0, TAU);
  ctx.fill();

  const orbitMax = R * 0.8;
  for (const particle of particles) {
    let radius = particle.radius * radialScale + 0.018 * Math.sin(t * 0.9 + particle.phase);
    if (motion === "ripple") radius += energy * 0.04 * Math.sin(t * 9 + particle.phase);
    if (motion === "swirl") radius += 0.035 * Math.sin(t * 2.2 + particle.phase);
    const distance = clamp(radius, 0.03, 0.99) * orbitMax;
    const angle = particle.angle + spinPhase * particle.speed;
    let x = Math.cos(angle) * distance;
    let y = Math.sin(angle) * distance;
    if (motion === "shake") {
      x += Math.sin(t * 61 + particle.phase * 7) * 1.5 * particle.depth;
      y += Math.cos(t * 53 + particle.phase * 5) * 1.4 * particle.depth;
    }
    const twinkle = 0.55 + 0.45 * Math.sin(t * particle.twinkle + particle.phase);
    const alpha = clamp((0.3 + 0.52 * particle.depth) * (0.5 + 0.5 * twinkle) * (0.72 + 0.4 * brightness), 0.05, 0.95);
    const color: Rgb = orbMix(theme.primary, theme.secondary, particle.mix * (0.35 + 0.55 * brightness));
    const size = particle.size * unit * (0.78 + 0.3 * particle.depth) * (motion === "ripple" ? 1 + energy * 0.35 : 1);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU);
    ctx.fillStyle = orbRgba(color, alpha);
    ctx.fill();
    if (size > 1.55 * unit) {
      ctx.beginPath();
      ctx.arc(x, y, size * 2.4, 0, TAU);
      ctx.fillStyle = orbRgba(color, alpha * 0.13);
      ctx.fill();
    }
  }
  ctx.restore();

  // Glass edge and the curved highlight at the upper left.
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.strokeStyle = orbRgba(theme.rim, 0.32 + halo * 0.26);
  ctx.lineWidth = Math.max(1, 1.15 * unit);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, R - 1.9 * unit, Math.PI * 1.07, Math.PI * 1.6);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.32)";
  ctx.lineWidth = 1.4 * unit;
  ctx.lineCap = "round";
  ctx.stroke();

  // Acting on the computer: a thin amber ring with a rotating progress arc.
  if (motion === "pulse") {
    const ringRadius = R - 3.4 * unit;
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, 0, TAU);
    ctx.strokeStyle = orbRgba(theme.rim, 0.16);
    ctx.lineWidth = 1.5 * unit;
    ctx.stroke();
    const start = t * 2.7 - Math.PI / 2;
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, start, start + Math.PI * 0.58);
    ctx.strokeStyle = orbRgba(theme.secondary, 0.95);
    ctx.lineWidth = 1.9 * unit;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, ringRadius, start + Math.PI, start + Math.PI * 1.16);
    ctx.strokeStyle = orbRgba(theme.primary, 0.5);
    ctx.lineWidth = 1.5 * unit;
    ctx.lineCap = "round";
    ctx.stroke();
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
    if (command?.type === "open-settings") {
      panelOpen = true;
      settingsOpen = true;
      paintView();
    } else if (command?.type === "open-panel") {
      panelOpen = true;
      settingsOpen = false;
      paintView();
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
