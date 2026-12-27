// P1 "Real-time voice assistant orb": while a Live call runs, the whole main window folds into a small transparent, frameless,
// always-on-top particle ball that does not take a taskbar slot or cover drawing apps. Main owns the window and its
// bounds; the page owns the call and publishes a small state frame; the orb window only draws and forwards taps.
import fs from "node:fs";
import path from "node:path";

/**
 * Breathing floating strip geometry: the ball keeps its own square screen rectangle and the window grows sideways by the
 * strip content width (460 px, room for Mute / Camera / Desktop / Hang up / Expand / Settings) to about 572 x 132 at the
 * default 112 px ball. Height never drops below 132 px; a larger ball lifts the strip by `lift` px so the strip still
 * shows above it. Growth always anchors to the ball's corner, so widening the strip never moves or flashes the ball.
 */
export const ORB_LAYOUT = Object.freeze({ contentWidth: 460, minHeight: 132, lift: 20 });
/** Boolean floating preferences: every one defaults ON, including for older jars that predate them. */
export const ORB_BOOLEAN_SETTINGS = Object.freeze(["enabled", "autoOrb", "showWave", "showCaptions", "autoCollapse", "alwaysOnTop"]);
const ORB_PATCH_KEYS = Object.freeze(["size", "opacity", "rememberPosition", "enabled", "autoOrb", "showWave", "showCaptions", "autoCollapse", "alwaysOnTop"]);
/** Whitelists a settings patch from either the orb page or the app page; unknown keys and positions are never accepted. */
export function pickOrbSettingsPatch(patch) {
  const out = {};
  if (!patch || typeof patch !== "object") return out;
  for (const key of ORB_PATCH_KEYS) if (patch[key] !== undefined) out[key] = patch[key];
  return out;
}
/** Corner of the expanded window that holds the ball: bottom-right by default, mirrored only to keep the ball on screen. */
export const ORB_PLACEMENT_DEFAULT = Object.freeze({ horizontal: "right", vertical: "bottom" });
export const ORB_ALWAYS_ON_TOP_LEVEL = "screen-saver";
export const ORB_DEFAULT_MARGIN = 24;
export const ORB_SIZE = Object.freeze({ min: 80, max: 160, default: 112 });
export const ORB_OPACITY = Object.freeze({ min: 0.55, max: 1, default: 1 });
export const ORB_ACTIVITIES = Object.freeze(["idle", "listening", "thinking", "acting", "speaking", "error"]);
export const ORB_PHASES = Object.freeze(["idle", "starting", "live", "ending", "ended", "failed"]);
/** Phases in which the orb stays on screen; anything else restores the main window. */
export const ORB_LIVE_PHASES = Object.freeze(["starting", "live", "ending"]);
export const ORB_VIDEO_STATES = Object.freeze(["off", "preparing", "on", "error"]);

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const clamp01 = (value) => (finite(value) ? clamp(value, 0, 1) : 0);

/** Any persisted or renderer-supplied settings become one valid shape. */
export function normalizeOrbSettings(input, base = {}) {
  const source = input && typeof input === "object" ? input : {};
  const fallback = {
    size: finite(base.size) ? base.size : ORB_SIZE.default,
    opacity: finite(base.opacity) ? base.opacity : ORB_OPACITY.default,
    rememberPosition: typeof base.rememberPosition === "boolean" ? base.rememberPosition : true,
    position: base.position ?? null,
  };
  const size = finite(source.size) ? Math.round(clamp(source.size, ORB_SIZE.min, ORB_SIZE.max)) : Math.round(clamp(fallback.size, ORB_SIZE.min, ORB_SIZE.max));
  const opacity = finite(source.opacity) ? Math.round(clamp(source.opacity, ORB_OPACITY.min, ORB_OPACITY.max) * 100) / 100 : fallback.opacity;
  const rememberPosition = typeof source.rememberPosition === "boolean" ? source.rememberPosition : fallback.rememberPosition;
  const raw = source.position === undefined ? fallback.position : source.position;
  const position = raw && finite(raw.x) && finite(raw.y) ? { x: Math.round(raw.x), y: Math.round(raw.y) } : null;
  const next = { size, opacity, rememberPosition, position };
  // Old files have none of these fields: fill every one with its ON default (only an explicit false is kept).
  for (const key of ORB_BOOLEAN_SETTINGS) {
    next[key] = typeof source[key] === "boolean" ? source[key] : typeof base[key] === "boolean" ? base[key] : true;
  }
  return next;
}

/** One small JSON file beside the app's other per-user state; a corrupt or missing file falls back to defaults. */
export function createJarvisOrbStore({ file, log = () => {} }) {
  let settings = normalizeOrbSettings({});
  try {
    settings = normalizeOrbSettings(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    // First run, or a damaged file: defaults are the answer, never a failed call.
  }
  return {
    get() {
      return { ...settings, ...(settings.position ? { position: { ...settings.position } } : {}) };
    },
    save(next) {
      settings = normalizeOrbSettings(next, settings);
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temporary = file + "." + process.pid + ".tmp";
        fs.writeFileSync(temporary, JSON.stringify(settings, null, 2), "utf8");
        try {
          fs.renameSync(temporary, file);
        } catch {
          fs.writeFileSync(file, JSON.stringify(settings, null, 2), "utf8");
          try { fs.unlinkSync(temporary); } catch { /* best effort */ }
        }
      } catch (error) {
        log("[voice-assistant] orb settings save failed: " + (error?.message ?? error));
      }
      return { ...settings, ...(settings.position ? { position: { ...settings.position } } : {}) };
    },
  };
}

/** Keeps a rectangle fully inside one display's work area. A rectangle larger than the area is pinned to its top-left. */
export function clampWindowBounds(bounds, workArea) {
  const width = Math.max(1, Math.round(bounds.width));
  const height = Math.max(1, Math.round(bounds.height));
  const x = clamp(Math.round(bounds.x), workArea.x, workArea.x + Math.max(0, workArea.width - width));
  const y = clamp(Math.round(bounds.y), workArea.y, workArea.y + Math.max(0, workArea.height - height));
  return { x: Math.round(x), y: Math.round(y), width, height };
}

/**
 * First-run position: the right edge, vertically centred in the current display's work area, a small margin in from the
 * right edge. Uses DIP work-area coordinates, so multi-monitor offsets (including negative ones) and DPI scaling need no
 * special casing. A saved position always wins over this default (see start()); resolveOrbPosition() clamps it on-screen.
 */
export function defaultOrbPosition(workArea, size, margin = ORB_DEFAULT_MARGIN) {
  const gap = Math.max(0, finite(margin) ? margin : ORB_DEFAULT_MARGIN);
  const x = workArea.x + workArea.width - size - gap;
  const y = workArea.y + Math.floor((workArea.height - size) / 2);
  return clampOrbPosition(x, y, size, workArea);
}

export function clampOrbPosition(x, y, size, workArea) {
  const rect = clampWindowBounds({ x: finite(x) ? x : workArea.x, y: finite(y) ? y : workArea.y, width: size, height: size }, workArea);
  return { x: rect.x, y: rect.y };
}

/** A remembered position returns to the display it belongs to, clamped so a disconnected monitor can never hide the orb. */
export function resolveOrbPosition(saved, workArea, size, margin = ORB_DEFAULT_MARGIN) {
  if (!saved || !finite(saved.x) || !finite(saved.y)) return defaultOrbPosition(workArea, size, margin);
  return clampOrbPosition(saved.x, saved.y, size, workArea);
}

/** Normalizes a renderer-supplied placement to the two known anchors. */
export function normalizeOrbPlacement(input) {
  return {
    horizontal: input?.horizontal === "left" ? "left" : "right",
    vertical: input?.vertical === "top" ? "top" : "bottom",
  };
}

/**
 * Where the orb sits inside its window: the whole (square) window when folded; when the panel is open, the corner named
 * by `placement` (bottom-right unless the window had to grow the other way near a screen edge).
 */
export function orbRectFromWindow(bounds, size, expanded, placement = ORB_PLACEMENT_DEFAULT) {
  if (!expanded) return { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height) };
  const anchor = normalizeOrbPlacement(placement);
  return {
    x: Math.round(anchor.horizontal === "left" ? bounds.x : bounds.x + bounds.width - size),
    y: Math.round(anchor.vertical === "top" ? bounds.y : bounds.y + bounds.height - size),
    width: Math.round(size),
    height: Math.round(size),
  };
}

/** Outer size of the expanded strip around a ball of the given square rectangle. */
export function orbStripSize(orbRect, layout = ORB_LAYOUT) {
  return {
    width: Math.round(orbRect.width + layout.contentWidth),
    height: Math.round(Math.max(layout.minHeight, orbRect.height + layout.lift)),
  };
}

/**
 * Plans the window that holds the ball plus its panel. The window always grows AWAY from the ball: to the left and
 * upward (ball stays bottom-right) while there is room in the work area. Near the left or top edge that would push the
 * panel off-screen, so that axis flips and the window grows right / down from the ball instead; the renderer mirrors the
 * ball to that corner (data-orb-h / data-orb-v), so in every case the ball keeps its exact screen rectangle and opening
 * the panel never slides it out from under the pointer. The caller must apply the returned placement before the resize.
 */
export function expandedOrbPlan(orbRect, workArea, layout = ORB_LAYOUT) {
  const { width, height } = orbStripSize(orbRect, layout);
  const leftX = orbRect.x + orbRect.width - width; // grow left: ball pinned to the window's right edge
  const rightX = orbRect.x; // grow right: ball pinned to the window's left edge
  const upY = orbRect.y + orbRect.height - height; // grow up: ball pinned to the window's bottom edge
  const downY = orbRect.y; // grow down: ball pinned to the window's top edge
  // Flipping may overflow a work area narrower/shorter than two panel spans, but the ball still stays put and visible.
  const horizontal = leftX >= workArea.x ? "right" : "left";
  const vertical = upY >= workArea.y ? "bottom" : "top";
  const x = horizontal === "right" ? leftX : rightX;
  const y = vertical === "bottom" ? upY : downY;
  return { bounds: { x, y, width, height }, placement: { horizontal, vertical } };
}

/** The larger window for a given placement, clamped to the work area (used while resizing the ball with the panel open). */
export function expandedOrbBounds(orbRect, workArea, layout = ORB_LAYOUT, placement = ORB_PLACEMENT_DEFAULT) {
  const anchor = normalizeOrbPlacement(placement);
  const { width, height } = orbStripSize(orbRect, layout);
  const x = anchor.horizontal === "left" ? orbRect.x : orbRect.x + orbRect.width - width;
  const y = anchor.vertical === "top" ? orbRect.y : orbRect.y + orbRect.height - height;
  return clampWindowBounds({ x, y, width, height }, workArea);
}

export function orbWindowOptions({ bounds, preload, alwaysOnTop = true }) {
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: alwaysOnTop !== false,
    skipTaskbar: true,
    acceptFirstMouse: true,
    focusable: true,
    hiddenInMissionControl: true,
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      // The ball keeps drawing at 60 fps even when another app (a drawing canvas) is focused over the main window.
      backgroundThrottling: false,
    },
  };
}

const ORB_DIALOG_TEXT = 200;
const ORB_DIALOG_HISTORY = 6;
function cleanDialogText(value) {
  if (typeof value !== "string") return "";
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > ORB_DIALOG_TEXT ? "…" + text.slice(-(ORB_DIALOG_TEXT - 1)).trimStart() : text;
}
function sanitizeDialogLine(value) {
  if (!value || typeof value !== "object") return null;
  const text = cleanDialogText(value.text);
  return text ? { text, final: value.final === true } : null;
}
/** Only the newest few real transcript lines cross into the orb window; everything is bounded and plain text. */
export function sanitizeOrbDialog(value) {
  const source = value && typeof value === "object" ? value : {};
  const history = Array.isArray(source.history) ? source.history.slice(-ORB_DIALOG_HISTORY).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const text = cleanDialogText(entry.text);
    if (!text || (entry.role !== "user" && entry.role !== "assistant")) return [];
    return [{ role: entry.role, text, final: entry.final === true }];
  }) : [];
  return { user: sanitizeDialogLine(source.user), assistant: sanitizeDialogLine(source.assistant), history };
}

/** Manual video sources: two known names, four known states, bounded plain reasons. Never carries pixels, keys or paths. */
export function sanitizeOrbVideo(raw) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const state = (value) => (ORB_VIDEO_STATES.includes(value) ? value : "off");
  const text = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const active = source.active === "camera" || source.active === "desktop" ? source.active : null;
  const reason = text(source.reason, 160);
  const notice = text(source.notice, 160);
  return {
    camera: state(source.camera), desktop: state(source.desktop), active,
    available: source.available === true,
    ...(reason ? { reason } : {}), ...(notice ? { notice } : {}),
  };
}

/** The only shape the orb window accepts from the call: bounded numbers, known names, plain caption and dialog lines. */
export function sanitizeOrbFrame(payload) {
  if (!payload || typeof payload !== "object") return null;
  const activity = ORB_ACTIVITIES.includes(payload.activity) ? payload.activity : "idle";
  const rawPhase = ORB_PHASES.includes(payload.phase) ? payload.phase : "idle";
  const caption = typeof payload.caption === "string" ? payload.caption.replace(/\s+/g, " ").trim().slice(0, 96) : "";
  const captionRole = caption && (payload.captionRole === "assistant" || payload.captionRole === "user") ? payload.captionRole : null;
  return {
    activity,
    mic: clamp01(payload.mic),
    play: clamp01(payload.play),
    caption,
    captionRole,
    muted: payload.muted === true,
    phase: rawPhase,
    ending: payload.ending === true || rawPhase === "ending",
    dialog: sanitizeOrbDialog(payload.dialog),
    video: sanitizeOrbVideo(payload.video),
  };
}

export function isLiveOrbPhase(phase) {
  return ORB_LIVE_PHASES.includes(phase);
}

/** Every orb window ever created, so the app's window lists (tray reveal, quit-on-last-window) never mistake it for the app. */
const orbWindows = new WeakSet();
export function isJarvisOrbWindow(win) {
  return Boolean(win) && orbWindows.has(win);
}

/**
 * Owns the single orb window and its lifetime. One session at a time: start() while active is a no-op. While the orb
 * is out, main remembers the main window's normal bounds; every way out (double click, expand, exit, hang up, call
 * dropped, orb crash, owner shown by the tray or a link, app quit) restores or cleans up exactly once.
 */
export function createJarvisOrb({ BrowserWindow, screen, ipcMain = null, Menu = null, file, preloadPath, orbUrl, log = () => {} }) {
  if (!file) throw new Error("real-time voice assistant orb needs a settings file");
  const store = createJarvisOrbStore({ file, log });
  let session = null;

  const alive = (win) => Boolean(win) && typeof win.isDestroyed === "function" && !win.isDestroyed();
  const send = (win, channel, value) => {
    if (!alive(win)) return false;
    try {
      if (win.webContents?.isDestroyed?.()) return false;
      win.webContents.send(channel, value);
      return true;
    } catch {
      return false;
    }
  };
  const orbSender = (event) => Boolean(session) && alive(session.orb) && event?.sender === session.orb.webContents;

  function orbRectOf(self) {
    if (!self || !alive(self.orb)) return null;
    return orbRectFromWindow(self.orb.getBounds(), self.size, self.expanded, self.placement);
  }

  function persistRect(rect) {
    if (!rect) return;
    const current = store.get();
    if (!current.rememberPosition) return;
    if (current.position && current.position.x === rect.x && current.position.y === rect.y) return;
    store.save({ ...current, position: { x: rect.x, y: rect.y } });
  }

  function detach(self) {
    try { self.detachListeners?.(); } catch { /* listeners already gone */ }
  }

  /** Ends the session without showing the main window (app quit, or the owner window itself closed). */
  function teardown(reason) {
    const self = session;
    if (!self) return;
    const rect = orbRectOf(self);
    session = null;
    self.restoring = true;
    if (self.showTimer) clearTimeout(self.showTimer);
    detach(self);
    persistRect(rect);
    if (alive(self.orb)) {
      try { self.orb.destroy(); } catch (error) { log("[voice-assistant] orb destroy failed: " + (error?.message ?? error)); }
    }
    void reason;
  }

  /** Puts the main window back where it was and brings it forward; the orb window is gone before this returns. */
  function restore(reason) {
    const self = session;
    if (!self || self.restoring) return;
    const rect = orbRectOf(self);
    session = null;
    self.restoring = true;
    if (self.showTimer) clearTimeout(self.showTimer);
    detach(self);
    if (alive(self.orb)) {
      try { self.orb.destroy(); } catch (error) { log("[voice-assistant] orb destroy failed: " + (error?.message ?? error)); }
    }
    persistRect(rect);
    const owner = self.owner;
    if (!alive(owner)) return;
    send(owner, "jarvis:mode", { active: false, reason });
    try {
      const saved = self.saved;
      if (saved.minimized) {
        owner.show?.();
        owner.focus?.();
      } else {
        // A maximized (or full-screen) window keeps that state through hide/show; only an ordinary window is put back
        // to its recorded normal bounds.
        if (!saved.maximized && !saved.fullScreen) owner.setBounds(saved.bounds);
        if (typeof owner.isMinimized === "function" && owner.isMinimized()) owner.restore?.();
        owner.show?.();
        owner.focus?.();
      }
    } catch (error) {
      log("[voice-assistant] orb restore failed: " + (error?.message ?? error));
    }
  }

  function start(owner) {
    if (session) return session.owner === owner ? { ok: true, already: true } : { ok: false, reason: "busy" };
    if (!alive(owner)) return { ok: false, reason: "no-window" };
    const settings = store.get();
    let position;
    if (settings.rememberPosition && settings.position) {
      const center = { x: settings.position.x + settings.size / 2, y: settings.position.y + settings.size / 2 };
      const display = screen.getDisplayNearestPoint(center);
      position = resolveOrbPosition(settings.position, display.workArea, settings.size);
    } else {
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      position = defaultOrbPosition(display.workArea, settings.size);
    }
    const bounds = { x: position.x, y: position.y, width: settings.size, height: settings.size };
    let win;
    try {
      win = new BrowserWindow(orbWindowOptions({ bounds, preload: preloadPath, alwaysOnTop: settings.alwaysOnTop !== false }));
    } catch (error) {
      log("[voice-assistant] orb window failed: " + (error?.message ?? error));
      return { ok: false, reason: "window-failed" };
    }
    orbWindows.add(win);
    const normal = typeof owner.getNormalBounds === "function" ? owner.getNormalBounds() : owner.getBounds();
    const self = {
      owner,
      orb: win,
      state: null,
      shown: false,
      expanded: false,
      placement: ORB_PLACEMENT_DEFAULT,
      size: settings.size,
      alwaysOnTop: settings.alwaysOnTop !== false,
      drag: null,
      restoring: false,
      showTimer: null,
      saved: {
        bounds: { x: normal.x, y: normal.y, width: normal.width, height: normal.height },
        maximized: typeof owner.isMaximized === "function" && owner.isMaximized() === true,
        fullScreen: typeof owner.isFullScreen === "function" && owner.isFullScreen() === true,
        minimized: typeof owner.isMinimized === "function" && owner.isMinimized() === true,
      },
    };
    session = self;

    const onOwnerShow = () => {
      // The tray, a second launch, a deep link or the dock asked for the app window: the orb folds back into it.
      if (session === self && !self.restoring) restore("owner-shown");
    };
    const onOwnerClosed = () => {
      if (session === self) teardown("owner-closed");
    };
    const onOwnerGone = () => {
      if (session === self) restore("owner-gone");
    };
    owner.once("show", onOwnerShow);
    owner.once("closed", onOwnerClosed);
    try { owner.webContents?.on("render-process-gone", onOwnerGone); } catch { /* older stand-ins */ }
    self.detachListeners = () => {
      try { owner.removeListener("show", onOwnerShow); } catch { /* gone */ }
      try { owner.removeListener("closed", onOwnerClosed); } catch { /* gone */ }
      try { owner.webContents?.removeListener("render-process-gone", onOwnerGone); } catch { /* gone */ }
    };

    try {
      win.excludedFromShownWindowsMenu = true;
      if (self.alwaysOnTop) win.setAlwaysOnTop(true, ORB_ALWAYS_ON_TOP_LEVEL); else win.setAlwaysOnTop(false);
      win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      win.webContents.setWindowOpenHandler?.(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (event) => event.preventDefault());
    } catch (error) {
      log("[voice-assistant] orb setup failed: " + (error?.message ?? error));
    }

    const showOrb = () => {
      if (session !== self || self.orb !== win || self.restoring || !alive(win)) return;
      if (self.showTimer) { clearTimeout(self.showTimer); self.showTimer = null; }
      try {
        if (self.alwaysOnTop) win.setAlwaysOnTop(true, ORB_ALWAYS_ON_TOP_LEVEL); else win.setAlwaysOnTop(false);
        if (typeof win.showInactive === "function") win.showInactive(); else win.show();
        self.shown = true;
        // Hide the main window only once the ball is actually on screen, so a failed orb never leaves a blank desktop.
        if (alive(owner)) owner.hide();
      } catch (error) {
        log("[voice-assistant] orb show failed: " + (error?.message ?? error));
        restore("show-failed");
      }
    };
    win.once("ready-to-show", showOrb);
    self.showTimer = setTimeout(showOrb, 5_000);
    self.showTimer.unref?.();

    win.webContents.on("did-fail-load", (_event, errorCode, errorDescription, _url, isMainFrame) => {
      if (isMainFrame === false || errorCode === -3 || session !== self) return;
      log("[voice-assistant] orb page failed to load: " + (errorDescription ?? errorCode));
      restore("orb-load-failed");
    });
    win.webContents.on("render-process-gone", () => {
      if (session === self) restore("orb-gone");
    });
    win.on("closed", () => {
      if (session !== self) return;
      self.orb = null;
      if (!self.restoring) restore("orb-closed");
    });

    send(owner, "jarvis:mode", { active: true });
    try {
      const url = typeof orbUrl === "function" ? orbUrl() : orbUrl;
      const loading = win.loadURL(url);
      if (loading && typeof loading.catch === "function") {
        loading.catch((error) => {
          if (session !== self) return;
          log("[voice-assistant] orb load failed: " + (error?.message ?? error));
          restore("orb-load-failed");
        });
      }
    } catch (error) {
      log("[voice-assistant] orb load failed: " + (error?.message ?? error));
      restore("orb-load-failed");
    }
    return { ok: true };
  }

  function publish(payload) {
    if (!session) return false;
    const frame = sanitizeOrbFrame(payload);
    if (!frame) return false;
    session.state = frame;
    send(session.orb, "jarvis-orb:state", frame);
    if (!isLiveOrbPhase(frame.phase)) restore(frame.phase === "failed" ? "call-failed" : "call-ended");
    return true;
  }

  /**
   * Works out what setPanel(open) would do right now without touching the window. The renderer asks for this plan first so
   * it can pin the ball to the corner the grown window will use while the window is still the folded square; the resize
   * itself then lands with the ball already anchored correctly, and the first expanded frame shows it in the same place.
   */
  function panelPlan(open) {
    const self = session;
    if (!self || !alive(self.orb)) return null;
    const wanted = open === true;
    if (wanted === self.expanded) return { ok: true, expanded: self.expanded, placement: normalizeOrbPlacement(self.placement) };
    const win = self.orb;
    const current = orbRectOf(self);
    const display = screen.getDisplayNearestPoint({ x: Math.round(current.x + current.width / 2), y: Math.round(current.y + current.height / 2) });
    if (wanted) {
      const plan = expandedOrbPlan(current, display.workArea, ORB_LAYOUT);
      return { ok: true, expanded: true, placement: plan.placement, bounds: plan.bounds };
    }
    const orbRect = orbRectFromWindow(win.getBounds(), self.size, true, self.placement);
    const placed = clampOrbPosition(orbRect.x, orbRect.y, self.size, display.workArea);
    return { ok: true, expanded: false, placement: normalizeOrbPlacement(null), bounds: { ...placed, width: self.size, height: self.size } };
  }

  function setPanel(open) {
    const self = session;
    const plan = panelPlan(open);
    if (!self || !plan) return { ok: false, expanded: false };
    if (plan.expanded === self.expanded) return { ok: true, expanded: self.expanded };
    self.orb.setBounds(plan.bounds);
    self.expanded = plan.expanded;
    self.placement = plan.expanded ? normalizeOrbPlacement(plan.placement) : normalizeOrbPlacement(null);
    if (!plan.expanded) persistRect(plan.bounds);
    return { ok: true, expanded: self.expanded };
  }

  /**
   * Anchors a drag at the cursor position and window bounds of THIS moment. The renderer only calls it once the pointer has
   * really travelled past its slop radius, so a click or a shaky press never reaches here. Repeated drag-start calls while
   * a drag is already in flight are ignored: re-anchoring mid-drag would make the window jump by the distance already moved.
   */
  function dragStart() {
    const self = session;
    if (!self || !alive(self.orb) || self.drag) return;
    const cursor = screen.getCursorScreenPoint();
    if (!cursor || !finite(cursor.x) || !finite(cursor.y)) return;
    self.drag = { cursor: { x: cursor.x, y: cursor.y }, bounds: self.orb.getBounds() };
  }

  /**
   * Absolute placement from the drag anchor: window origin = anchor bounds + (current cursor - anchor cursor). Because the
   * offset is always measured from the same anchor (never accumulated frame to frame, never read from a moving window),
   * rounding cannot drift, reversing the pointer retraces the same path exactly, and an idle drag-move is a no-op.
   */
  function dragMove() {
    const self = session;
    const drag = self?.drag;
    if (!self || !drag || !alive(self.orb)) return;
    const cursor = screen.getCursorScreenPoint();
    if (!cursor || !finite(cursor.x) || !finite(cursor.y)) return;
    const rect = self.orb.getBounds();
    const display = screen.getDisplayNearestPoint(cursor);
    const next = clampWindowBounds({
      x: drag.bounds.x + Math.round(cursor.x - drag.cursor.x),
      y: drag.bounds.y + Math.round(cursor.y - drag.cursor.y),
      width: rect.width,
      height: rect.height,
    }, display.workArea);
    if (next.x !== rect.x || next.y !== rect.y) self.orb.setBounds(next);
  }

  function dragEnd() {
    const self = session;
    if (!self) return { ok: false };
    self.drag = null;
    persistRect(orbRectOf(self));
    return { ok: true };
  }

  function updateSettings(patch) {
    const self = session;
    const current = store.get();
    const source = patch && typeof patch === "object" ? patch : {};
    let next = normalizeOrbSettings({ ...current, ...pickOrbSettingsPatch(source), position: current.position }, current);
    if (self && alive(self.orb)) {
      const before = orbRectOf(self);
      let resized = null;
      if (next.size !== self.size) {
        const size = next.size;
        const display = screen.getDisplayNearestPoint({ x: Math.round(before.x + before.width - size / 2), y: Math.round(before.y + before.height - size / 2) });
        const placed = clampOrbPosition(before.x + before.width - size, before.y + before.height - size, size, display.workArea);
        resized = { ...placed, width: size, height: size };
        self.size = size;
        try {
          // Keep the current anchors while the ball grows: the renderer already matches them, so no mid-slider flip is needed.
          self.orb.setBounds(self.expanded ? expandedOrbBounds(resized, display.workArea, ORB_LAYOUT, self.placement) : resized);
        } catch (error) {
          log("[voice-assistant] orb resize failed: " + (error?.message ?? error));
        }
      }
      if (next.rememberPosition) {
        if (resized) next = { ...next, position: { x: resized.x, y: resized.y } };
        else if (!next.position || current.rememberPosition !== true) next = { ...next, position: { x: before.x, y: before.y } };
      } else {
        next = { ...next, position: null };
      }
      const wantTop = next.alwaysOnTop !== false;
      if (self.alwaysOnTop !== wantTop) {
        self.alwaysOnTop = wantTop;
        try { if (wantTop) self.orb.setAlwaysOnTop(true, ORB_ALWAYS_ON_TOP_LEVEL); else self.orb.setAlwaysOnTop(false); } catch (error) { log("[voice-assistant] orb always-on-top change failed: " + (error?.message ?? error)); }
      }
    }
    const saved = store.save(next);
    send(self?.orb, "jarvis-orb:settings", saved);
    send(self?.owner, "jarvis:settings", saved);
    return saved;
  }

  function popupMenu(labels) {
    const self = session;
    if (!self || !alive(self.orb) || !Menu) return;
    const word = (value, fallback) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 48) : fallback);
    const win = self.orb;
    const template = [
      { label: word(labels?.expand, "Open full window"), click: () => { if (session === self) restore("orb-expand"); } },
      {
        label: word(labels?.settings, "Settings"),
        click: () => {
          if (session !== self) return;
          // The renderer opens the panel through planPanel + setPanel so the ball is pinned to the right corner before the
          // window grows; resizing here first would show one frame at the wrong corner on a flipped (near-edge) placement.
          send(win, "jarvis-orb:command", { type: "open-settings" });
        },
      },
      { type: "separator" },
      { label: word(labels?.quit, "Exit orb"), click: () => { if (session === self) restore("orb-quit"); } },
    ];
    try {
      Menu.buildFromTemplate(template).popup({ window: win });
    } catch (error) {
      log("[voice-assistant] orb menu failed: " + (error?.message ?? error));
    }
  }

  if (ipcMain) {
    ipcMain.handle("jarvis:start", (event) => {
      const owner = BrowserWindow.fromWebContents?.(event.sender);
      if (!alive(owner) || orbWindows.has(owner)) return { ok: false, reason: "forbidden" };
      return start(owner);
    });
    ipcMain.on("jarvis:publish", (event, payload) => {
      if (!session || event.sender !== session.owner.webContents) return;
      publish(payload);
    });
    ipcMain.handle("jarvis:stop", (event) => {
      if (!session || event.sender !== session.owner.webContents) return { ok: false };
      restore("owner-stop");
      return { ok: true };
    });
    ipcMain.handle("jarvis-orb:hello", (event) => {
      if (!orbSender(event)) return null;
      return { settings: store.get(), state: session.state, layout: ORB_LAYOUT };
    });
    ipcMain.handle("jarvis-orb:panel-plan", (event, open) => {
      if (!orbSender(event)) return { ok: false, expanded: false };
      const plan = panelPlan(open === true);
      return plan ? { ok: true, expanded: plan.expanded, placement: normalizeOrbPlacement(plan.placement) } : { ok: false, expanded: false };
    });
    ipcMain.handle("jarvis-orb:panel", (event, open) => (orbSender(event) ? setPanel(open === true) : { ok: false, expanded: false }));
    ipcMain.on("jarvis-orb:drag-start", (event) => { if (orbSender(event)) dragStart(); });
    ipcMain.on("jarvis-orb:drag-move", (event) => { if (orbSender(event)) dragMove(); });
    ipcMain.handle("jarvis-orb:drag-end", (event) => (orbSender(event) ? dragEnd() : { ok: false }));
    ipcMain.on("jarvis-orb:mute", (event, muted) => {
      if (!orbSender(event)) return;
      send(session.owner, "jarvis:action", { type: "mute", muted: muted === true });
    });
    ipcMain.on("jarvis-orb:video", (event, source, enabled) => {
      if (!orbSender(event)) return;
      send(session.owner, "jarvis:action", { type: "video", source: source === "desktop" ? "desktop" : "camera", enabled: enabled === true });
    });
    ipcMain.on("jarvis-orb:hangup", (event) => {
      if (!orbSender(event)) return;
      send(session.owner, "jarvis:action", { type: "hangup" });
    });
    ipcMain.on("jarvis-orb:restore", (event) => { if (orbSender(event)) restore("orb-request"); });
    ipcMain.handle("jarvis-orb:settings-set", (event, patch) => {
      if (!orbSender(event)) return null;
      return updateSettings(pickOrbSettingsPatch(patch));
    });
    ipcMain.on("jarvis-orb:menu", (event, labels) => { if (orbSender(event)) popupMenu(labels); });
    // The app's own page edits the same floating preferences (Settings -> AI voice / the call gear). Only a real app window may ask.
    const appSender = (event) => {
      const sender = BrowserWindow.fromWebContents?.(event.sender);
      return alive(sender) && !orbWindows.has(sender) ? sender : null;
    };
    ipcMain.handle("jarvis:settings-get", (event) => (appSender(event) ? store.get() : null));
    ipcMain.handle("jarvis:settings-set", (event, patch) => (appSender(event) ? updateSettings(pickOrbSettingsPatch(patch)) : null));
  }

  return {
    start,
    stop: () => restore("owner-stop"),
    publish,
    setPanel,
    dragStart,
    dragMove,
    dragEnd,
    updateSettings,
    restore,
    isActive: () => session !== null,
    isOrb: isJarvisOrbWindow,
    settings: () => store.get(),
    /** App quit: drop the orb without bringing the main window back. */
    close() {
      teardown("quit");
    },
  };
}
