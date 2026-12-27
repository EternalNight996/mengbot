import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ORB_LAYOUT, ORB_PLACEMENT_DEFAULT, clampOrbPosition, clampWindowBounds, createJarvisOrb, createJarvisOrbStore, defaultOrbPosition, expandedOrbBounds,
  expandedOrbPlan, isJarvisOrbWindow, isLiveOrbPhase, normalizeOrbPlacement, normalizeOrbSettings, orbRectFromWindow, orbWindowOptions, resolveOrbPosition, sanitizeOrbFrame,
} from "./jarvis-orb.mjs";

const WORK = { x: 0, y: 0, width: 1920, height: 1040 };
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "mengbot-orb-"));

test("orb settings normalize clamp and survive a round trip through disk", () => {
  // New files and old files without the floating switches get every boolean ON.
  assert.deepEqual(normalizeOrbSettings({}), { size: 112, opacity: 1, rememberPosition: true, position: null, enabled: true, autoOrb: true, showWave: true, showCaptions: true, autoCollapse: true, alwaysOnTop: true });
  assert.deepEqual(normalizeOrbSettings({ size: 999, opacity: 0.01, rememberPosition: false, position: { x: 12.4, y: -3.6 } }), { size: 160, opacity: 0.55, rememberPosition: false, position: { x: 12, y: -4 }, enabled: true, autoOrb: true, showWave: true, showCaptions: true, autoCollapse: true, alwaysOnTop: true });
  // An old jarvis-orb.json (only size/opacity/rememberPosition/position) is filled in with all defaults ON.
  assert.deepEqual(normalizeOrbSettings({ size: 120, opacity: 0.9, rememberPosition: true, position: { x: 5, y: 6 } }), { size: 120, opacity: 0.9, rememberPosition: true, position: { x: 5, y: 6 }, enabled: true, autoOrb: true, showWave: true, showCaptions: true, autoCollapse: true, alwaysOnTop: true });
  // Explicit false is preserved; truthy non-booleans are not accepted as on.
  const off = normalizeOrbSettings({ enabled: false, autoOrb: false, showWave: false, showCaptions: false, autoCollapse: false, alwaysOnTop: false });
  for (const key of ["enabled", "autoOrb", "showWave", "showCaptions", "autoCollapse", "alwaysOnTop"]) assert.equal(off[key], false, key);
  assert.equal(normalizeOrbSettings({ showWave: "no" }).showWave, true);
  assert.equal(normalizeOrbSettings({ size: 1 }).size, 80);
  assert.equal(normalizeOrbSettings({ size: "big", opacity: Number.NaN }).size, 112);
  const file = path.join(tempDir(), "jarvis-orb.json");
  const store = createJarvisOrbStore({ file });
  assert.equal(store.get().size, 112);
  store.save({ ...store.get(), size: 132, opacity: 0.8, position: { x: 300, y: 400 } });
  assert.deepEqual(createJarvisOrbStore({ file }).get(), { size: 132, opacity: 0.8, rememberPosition: true, position: { x: 300, y: 400 }, enabled: true, autoOrb: true, showWave: true, showCaptions: true, autoCollapse: true, alwaysOnTop: true });
  // A legacy file on disk is upgraded in memory with the ON defaults, and an explicit off written by the new UI stays off.
  fs.writeFileSync(file, JSON.stringify({ size: 112, opacity: 1, rememberPosition: true, position: null }));
  assert.deepEqual(createJarvisOrbStore({ file }).get(), { size: 112, opacity: 1, rememberPosition: true, position: null, enabled: true, autoOrb: true, showWave: true, showCaptions: true, autoCollapse: true, alwaysOnTop: true });
  fs.writeFileSync(file, JSON.stringify({ size: 112, autoOrb: false, showCaptions: false }));
  const upgraded = createJarvisOrbStore({ file }).get();
  assert.equal(upgraded.enabled, true); assert.equal(upgraded.autoOrb, false); assert.equal(upgraded.showWave, true); assert.equal(upgraded.showCaptions, false); assert.equal(upgraded.autoCollapse, true); assert.equal(upgraded.alwaysOnTop, true);
  fs.writeFileSync(file, "{ broken");
  assert.equal(createJarvisOrbStore({ file }).get().size, 112);
  assert.equal(createJarvisOrbStore({ file }).get().enabled, true);
});

test("window options make a transparent, frameless, always-on-top, taskbar-free ball that keeps drawing", () => {
  const options = orbWindowOptions({ bounds: { x: 10, y: 20, width: 112, height: 112 }, preload: "C:/app/electron/jarvis-orb-preload.cjs" });
  assert.equal(options.width, 112);
  assert.equal(options.height, 112);
  assert.equal(options.frame, false);
  assert.equal(options.transparent, true);
  assert.equal(options.backgroundColor, "#00000000");
  assert.equal(options.hasShadow, false);
  assert.equal(options.resizable, false);
  assert.equal(options.alwaysOnTop, true);
  assert.equal(orbWindowOptions({ bounds: { x: 0, y: 0, width: 112, height: 112 }, preload: "p", alwaysOnTop: false }).alwaysOnTop, false);
  assert.equal(options.skipTaskbar, true);
  assert.equal(options.show, false);
  assert.equal(options.webPreferences.backgroundThrottling, false);
  assert.equal(options.webPreferences.contextIsolation, true);
  assert.equal(options.webPreferences.sandbox, true);
  assert.equal(options.webPreferences.nodeIntegration, false);
});

test("placement helpers keep the ball on screen across displays and DPI-independent work areas", () => {
  // First run: right edge with a 24 px margin, vertically centred in the work area.
  assert.deepEqual(defaultOrbPosition(WORK, 112), { x: 1784, y: 464 });
  const second = { x: -1280, y: 100, width: 1280, height: 984 };
  assert.deepEqual(defaultOrbPosition(second, 112), { x: -136, y: 536 });
  // A taller taskbar or DPI-scaled work area only changes the work-area rectangle the middle is computed from.
  assert.deepEqual(defaultOrbPosition({ x: 0, y: 0, width: 1280, height: 680 }, 160, 20), { x: 1100, y: 260 });
  assert.deepEqual(resolveOrbPosition({ x: 5000, y: -900 }, WORK, 112), { x: 1808, y: 0 });
  assert.deepEqual(resolveOrbPosition({ x: 50, y: 60 }, WORK, 112), { x: 50, y: 60 });
  assert.deepEqual(resolveOrbPosition(null, WORK, 112), { x: 1784, y: 464 });
  // A saved position is kept; only off-screen coordinates are clamped back into the work area.
  assert.deepEqual(resolveOrbPosition({ x: 1784, y: 904 }, WORK, 112), { x: 1784, y: 904 });
  assert.deepEqual(resolveOrbPosition({ x: 100, y: 300 }, WORK, 112), { x: 100, y: 300 });
  assert.deepEqual(clampOrbPosition(-20, 1000, 160, WORK), { x: 0, y: 880 });
});

test("expanded window always grows away from the ball and keeps its exact screen rectangle, flipping near edges", () => {
  const size = 112;
  const orb = { x: 1784, y: 904, width: size, height: size };
  const plan = expandedOrbPlan(orb, WORK, ORB_LAYOUT);
  // Default ball 112 -> a 572 x 132 strip growing to the LEFT of the ball with its right edge fixed. The wider strip fits six controls.
  assert.deepEqual(plan, { bounds: { x: 1324, y: 884, width: 572, height: 132 }, placement: { horizontal: "right", vertical: "bottom" } });
  assert.deepEqual(orbRectFromWindow(plan.bounds, size, true, plan.placement), orb);
  assert.deepEqual(orbRectFromWindow(plan.bounds, size, true), orb); // default placement is bottom-right
  assert.deepEqual(ORB_LAYOUT, { contentWidth: 460, minHeight: 132, lift: 20 });

  // Near the top edge the window cannot grow upward; it flips to grow downward and the ball becomes top-right.
  const topOrb = { x: 1000, y: 0, width: size, height: size };
  const top = expandedOrbPlan(topOrb, WORK, ORB_LAYOUT);
  assert.deepEqual(top.placement, { horizontal: "right", vertical: "top" });
  assert.deepEqual(top.bounds, { x: 540, y: 0, width: 572, height: 132 });
  assert.deepEqual(orbRectFromWindow(top.bounds, size, true, top.placement), topOrb);

  // Near the left edge it flips horizontally and grows to the right; in the top-left corner both axes flip.
  const leftOrb = { x: 0, y: 400, width: size, height: size };
  const left = expandedOrbPlan(leftOrb, WORK, ORB_LAYOUT);
  assert.deepEqual(left.placement, { horizontal: "left", vertical: "bottom" });
  assert.deepEqual(left.bounds, { x: 0, y: 380, width: 572, height: 132 });
  assert.deepEqual(orbRectFromWindow(left.bounds, size, true, left.placement), leftOrb);
  const cornerOrb = { x: 20, y: 10, width: size, height: size };
  const corner = expandedOrbPlan(cornerOrb, WORK, ORB_LAYOUT);
  assert.deepEqual(corner, { bounds: { x: 20, y: 10, width: 572, height: 132 }, placement: { horizontal: "left", vertical: "top" } });
  assert.deepEqual(orbRectFromWindow(corner.bounds, size, true, corner.placement), cornerOrb);
  // Larger ball: the strip grows wider/taller with it (160 -> 620 x 180, 80 -> 540 x 132).
  assert.deepEqual(expandedOrbPlan({ x: 1784, y: 400, width: 80, height: 80 }, WORK, ORB_LAYOUT).bounds, { x: 1324, y: 348, width: 540, height: 132 });
  assert.deepEqual(expandedOrbPlan({ x: 1600, y: 400, width: 160, height: 160 }, WORK, ORB_LAYOUT).bounds, { x: 1140, y: 380, width: 620, height: 180 });

  // Every ball position in the work area, at every supported size: the grown window stays on screen and never moves the ball.
  for (const diameter of [80, 112, 160]) {
    for (const x of [0, 40, 100, 155, 156, 157, 500, 1784, 1920 - diameter]) {
      for (const y of [0, 50, 165, 166, 167, 400, 904, 1040 - diameter]) {
        if (x + diameter > WORK.width || y + diameter > WORK.height) continue; // a ball can only be dragged fully inside the work area
        const ball = { x, y, width: diameter, height: diameter };
        const grown = expandedOrbPlan(ball, WORK, ORB_LAYOUT);
        assert.deepEqual(orbRectFromWindow(grown.bounds, diameter, true, grown.placement), ball, `ball moved from ${x},${y}`);
        assert.ok(grown.bounds.x >= WORK.x && grown.bounds.y >= WORK.y, `window leaves work area at ${x},${y}`);
        assert.ok(grown.bounds.x + grown.bounds.width <= WORK.x + WORK.width, `window overflows right at ${x},${y}`);
        assert.ok(grown.bounds.y + grown.bounds.height <= WORK.y + WORK.height, `window overflows bottom at ${x},${y}`);
      }
    }
  }
  // A work area too small for either side still keeps the ball put rather than sliding it back under the pointer.
  const tiny = expandedOrbPlan({ x: 10, y: 10, width: 112, height: 112 }, { x: 0, y: 0, width: 250, height: 250 }, ORB_LAYOUT);
  assert.deepEqual(tiny.placement, { horizontal: "left", vertical: "top" });
  assert.deepEqual(orbRectFromWindow(tiny.bounds, 112, true, tiny.placement), { x: 10, y: 10, width: 112, height: 112 });

  assert.deepEqual(normalizeOrbPlacement(null), ORB_PLACEMENT_DEFAULT);
  assert.deepEqual(normalizeOrbPlacement({ horizontal: "sideways", vertical: 7 }), ORB_PLACEMENT_DEFAULT);
  assert.deepEqual(normalizeOrbPlacement({ horizontal: "left", vertical: "top" }), { horizontal: "left", vertical: "top" });
  // expandedOrbBounds stays as the placement-aware, clamped helper used while resizing the ball with the panel open.
  assert.deepEqual(expandedOrbBounds({ x: 1784, y: 904, width: 112, height: 112 }, WORK, ORB_LAYOUT), { x: 1324, y: 884, width: 572, height: 132 });
  assert.deepEqual(orbRectFromWindow({ x: 50, y: 60, width: 112, height: 112 }, 112, false), { x: 50, y: 60, width: 112, height: 112 });
  assert.deepEqual(clampWindowBounds({ x: -500, y: 900, width: 268, height: 278 }, WORK), { x: 0, y: 762, width: 268, height: 278 });
});

test("frames from the call are bounded, whitelisted and keep only one caption line", () => {
  assert.equal(sanitizeOrbFrame(null), null);
  const frame = sanitizeOrbFrame({ activity: "speaking", phase: "live", mic: 9, play: -3, caption: "  hello\n world  ", captionRole: "assistant", muted: 1, ending: 0, extra: "dropped" });
  assert.deepEqual(frame, { activity: "speaking", mic: 1, play: 0, caption: "hello world", captionRole: "assistant", muted: false, phase: "live", ending: false, dialog: { user: null, assistant: null, history: [] }, video: { camera: "off", desktop: "off", active: null, available: false } });
  // Real dialog lines cross bounded and plain; history keeps only the newest six, unknown roles are dropped.
  const withDialog = sanitizeOrbFrame({ activity: "live", caption: "x", dialog: { user: { text: " 你好\n 世界 ", final: false }, assistant: { text: "你好，我在", final: false }, history: Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `line ${i}`, final: i < 8 })) } });
  assert.deepEqual(withDialog.dialog.user, { text: "你好 世界", final: false });
  assert.equal(withDialog.dialog.history.length, 6);
  assert.equal(withDialog.dialog.history[0].text, "line 3");
  assert.equal(withDialog.dialog.history.at(-1).text, "line 8");
  assert.equal(sanitizeOrbFrame({ dialog: { user: { text: "   " }, assistant: { text: "x".repeat(500), final: true }, history: [{ role: "system", text: "no" }, { role: "user", text: "ok" }] } }).dialog.assistant.text.length, 200);
  assert.equal(sanitizeOrbFrame({ activity: "hacked", phase: "weird" }).phase, "idle");
  assert.equal(sanitizeOrbFrame({ caption: "x".repeat(500) }).caption.length, 96);
  assert.equal(sanitizeOrbFrame({ ending: true }).ending, true);
  // Manual video state crosses IPC as two known names, four known states and bounded plain text only (no pixels/paths/keys).
  const withVideo = sanitizeOrbFrame({ phase: "live", video: { camera: "on", desktop: "preparing", active: "camera", available: true, reason: "  仅聚合\n可用  ", notice: "x".repeat(300), frame: "data:image/jpeg;base64,AAAA", token: "secret" } });
  assert.deepEqual(withVideo.video, { camera: "on", desktop: "preparing", active: "camera", available: true, reason: "仅聚合 可用", notice: "x".repeat(160) });
  assert.deepEqual(sanitizeOrbFrame({ video: { camera: "hacked", desktop: 1, active: "microphone", available: "yes", reason: 7 } }).video, { camera: "off", desktop: "off", active: null, available: false });
  assert.deepEqual(sanitizeOrbFrame({ video: [] }).video, { camera: "off", desktop: "off", active: null, available: false });
  assert.deepEqual(["starting", "live", "ending"].map(isLiveOrbPhase), [true, true, true]);
  assert.deepEqual(["idle", "ended", "failed"].map(isLiveOrbPhase), [false, false, false]);
});

class FakeWebContents extends EventEmitter {
  constructor() { super(); this.sent = []; this.destroyed = false; }
  send(channel, value) { this.sent.push({ channel, value }); }
  isDestroyed() { return this.destroyed; }
  setWindowOpenHandler() {}
}
class FakeWindow extends EventEmitter {
  static all = [];
  static byContents = new Map();
  static fromWebContents(sender) { return FakeWindow.byContents.get(sender) ?? null; }
  constructor(options = {}) {
    super(); this.options = options; this.webContents = new FakeWebContents(); this.bounds = { x: options.x ?? 0, y: options.y ?? 0, width: options.width ?? 0, height: options.height ?? 0 };
    this.destroyed = false; this.visible = Boolean(options.show); this.actions = []; this.topLevel = null;
    FakeWindow.byContents.set(this.webContents, this); FakeWindow.all.push(this);
  }
  isDestroyed() { return this.destroyed; }
  getBounds() { return { ...this.bounds }; }
  getNormalBounds() { return this.normal ?? { ...this.bounds }; }
  setBounds(next) { this.bounds = { ...next }; this.actions.push("setBounds"); }
  isMaximized() { return this.maximized === true; }
  isFullScreen() { return false; }
  isMinimized() { return this.minimized === true; }
  isVisible() { return this.visible; }
  hide() { this.visible = false; this.actions.push("hide"); }
  show() { this.visible = true; this.actions.push("show"); this.emit("show"); }
  focus() { this.actions.push("focus"); }
  setAlwaysOnTop(flag, level) { this.topLevel = level; this.actions.push("alwaysOnTop"); }
  setVisibleOnAllWorkspaces() {}
  loadURL(url) { this.loaded = url; return Promise.resolve(); }
  destroy() { this.destroyed = true; this.emit("closed"); this.actions.push("destroy"); }
}
class FakeIpc {
  constructor() { this.handlers = new Map(); this.listeners = new Map(); }
  handle(channel, fn) { this.handlers.set(channel, fn); }
  on(channel, fn) { this.listeners.set(channel, fn); }
  invoke(channel, event, ...args) { return this.handlers.get(channel)(event, ...args); }
  emit(channel, event, ...args) { this.listeners.get(channel)?.(event, ...args); }
}

function harness(saved = null) {
  FakeWindow.all = []; FakeWindow.byContents = new Map();
  const settingsFile = path.join(tempDir(), "jarvis-orb.json");
  if (saved) fs.writeFileSync(settingsFile, JSON.stringify(saved));
  let cursor = { x: 900, y: 600 };
  const owners = [];
  const screen = {
    getCursorScreenPoint: () => cursor,
    getDisplayNearestPoint: () => ({ workArea: WORK }),
  };
  const ipc = new FakeIpc();
  const menus = [];
  const Menu = { buildFromTemplate: (template) => ({ popup: () => menus.push(template) }) };
  const orb = createJarvisOrb({ BrowserWindow: FakeWindow, screen, ipcMain: ipc, Menu, file: settingsFile, preloadPath: "C:/electron/jarvis-orb-preload.cjs", orbUrl: "http://127.0.0.1:8799/orb.html" });
  const owner = new FakeWindow({ x: 100, y: 80, width: 1440, height: 900, show: true });
  owner.normal = { x: 100, y: 80, width: 1440, height: 900 };
  owners.push(owner);
  const moveCursor = (x, y) => { cursor = { x, y }; };
  const start = () => ipc.invoke("jarvis:start", { sender: owner.webContents });
  return { orb, owner, ipc, menus, moveCursor, start, screen };
}

test("one orb per app: start creates one transparent always-on-top window and hides the main window when it is ready", async () => {
  const { orb, owner, ipc, start } = harness();
  assert.equal(isJarvisOrbWindow(owner), false);
  const first = await start();
  assert.deepEqual(first, { ok: true });
  const win = FakeWindow.all.find((candidate) => candidate !== owner);
  assert.ok(win);
  assert.equal(isJarvisOrbWindow(win), true);
  assert.equal(win.options.transparent, true);
  assert.equal(win.options.frame, false);
  assert.equal(win.options.skipTaskbar, true);
  assert.equal(win.options.width, 112);
  assert.equal(win.loaded, "http://127.0.0.1:8799/orb.html");
  assert.equal(win.topLevel, "screen-saver");
  assert.ok(owner.webContents.sent.some((message) => message.channel === "jarvis:mode" && message.value.active === true));
  // The owner is still visible until the orb can actually be shown.
  assert.equal(owner.visible, true);
  win.emit("ready-to-show");
  assert.equal(owner.visible, false);
  assert.equal(win.actions.includes("show") || win.actions.includes("showInactive"), true);
  assert.equal((await start()).already, true);
  assert.equal(FakeWindow.all.filter(isJarvisOrbWindow).length, 1);
  // Only the owner page may publish; the orb preload has no publish and a forged sender is ignored.
  ipc.emit("jarvis:publish", { sender: win.webContents }, { activity: "speaking", phase: "live", play: 0.8 });
  assert.equal(win.webContents.sent.some((message) => message.channel === "jarvis-orb:state"), false);
  ipc.emit("jarvis:publish", { sender: owner.webContents }, { activity: "speaking", phase: "live", mic: 0.2, play: 0.8, caption: "hi", captionRole: "assistant", muted: false });
  assert.deepEqual(win.webContents.sent.at(-1), { channel: "jarvis-orb:state", value: { activity: "speaking", mic: 0.2, play: 0.8, caption: "hi", captionRole: "assistant", muted: false, phase: "live", ending: false, dialog: { user: null, assistant: null, history: [] }, video: { camera: "off", desktop: "off", active: null, available: false } } });
  const hello = await ipc.invoke("jarvis-orb:hello", { sender: win.webContents });
  assert.equal(hello.state.activity, "speaking");
  assert.deepEqual(hello.layout, ORB_LAYOUT);
  orb.close();
  assert.equal(win.destroyed, true);
  assert.equal(owner.visible, false);
});

test("single click grows the panel above the orb, drag moves and remembers, mute and hang-up reach the call", async () => {
  const { orb, owner, ipc, menus, moveCursor, start } = harness();
  await start();
  const win = FakeWindow.all.find((candidate) => candidate !== owner);
  win.emit("ready-to-show");
  const home = win.getBounds();
  // Planning resizes nothing; it only tells the renderer which corner the grown window will pin the ball to.
  const plan = await ipc.invoke("jarvis-orb:panel-plan", { sender: win.webContents }, true);
  assert.deepEqual(plan, { ok: true, expanded: true, placement: { horizontal: "right", vertical: "bottom" } });
  assert.deepEqual(win.getBounds(), home);
  const open = await ipc.invoke("jarvis-orb:panel", { sender: win.webContents }, true);
  assert.deepEqual(open, { ok: true, expanded: true });
  assert.deepEqual(win.getBounds(), expandedOrbBounds(home, WORK, ORB_LAYOUT));
  assert.deepEqual(orbRectFromWindow(win.getBounds(), 112, true, plan.placement), home);
  // Asking again while open reports the live placement and changes nothing.
  assert.deepEqual(await ipc.invoke("jarvis-orb:panel-plan", { sender: win.webContents }, true), { ok: true, expanded: true, placement: { horizontal: "right", vertical: "bottom" } });
  const folded = await ipc.invoke("jarvis-orb:panel", { sender: win.webContents }, false);
  assert.deepEqual(folded, { ok: true, expanded: false });
  assert.deepEqual(win.getBounds(), home);
  assert.deepEqual(await ipc.invoke("jarvis-orb:panel-plan", { sender: owner.webContents }, true), { ok: false, expanded: false }); // forged sender
  // Drag: start where the gesture began, move the pointer, and main moves the window by the same delta.
  moveCursor(1800, 950); ipc.emit("jarvis-orb:drag-start", { sender: win.webContents });
  moveCursor(1000, 700); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), { x: home.x - 800, y: home.y - 250, width: 112, height: 112 });
  moveCursor(-5000, 9000); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), { x: 0, y: WORK.height - 112, width: 112, height: 112 });
  moveCursor(1000, 700); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  await ipc.invoke("jarvis-orb:drag-end", { sender: win.webContents });
  assert.deepEqual(orb.settings().position, { x: home.x - 800, y: home.y - 250 });
  ipc.emit("jarvis-orb:mute", { sender: win.webContents }, true);
  assert.deepEqual(owner.webContents.sent.at(-1), { channel: "jarvis:action", value: { type: "mute", muted: true } });
  // Manual Camera/Desktop switches reach only the call owner, with fixed names and a boolean.
  ipc.emit("jarvis-orb:video", { sender: win.webContents }, "camera", true);
  assert.deepEqual(owner.webContents.sent.at(-1), { channel: "jarvis:action", value: { type: "video", source: "camera", enabled: true } });
  ipc.emit("jarvis-orb:video", { sender: win.webContents }, "desktop", true);
  assert.deepEqual(owner.webContents.sent.at(-1), { channel: "jarvis:action", value: { type: "video", source: "desktop", enabled: true } });
  ipc.emit("jarvis-orb:video", { sender: win.webContents }, "desktop", 0);
  assert.deepEqual(owner.webContents.sent.at(-1), { channel: "jarvis:action", value: { type: "video", source: "desktop", enabled: false } });
  const beforeForgedVideo = owner.webContents.sent.length;
  ipc.emit("jarvis-orb:video", { sender: owner.webContents }, "camera", true);
  assert.equal(owner.webContents.sent.length, beforeForgedVideo); // forged sender ignored
  ipc.emit("jarvis-orb:video", { sender: win.webContents }, "__proto__", true);
  assert.deepEqual(owner.webContents.sent.at(-1), { channel: "jarvis:action", value: { type: "video", source: "camera", enabled: true } });
  assert.equal(owner.webContents.sent.length, beforeForgedVideo + 1);
  ipc.emit("jarvis-orb:hangup", { sender: win.webContents });
  assert.deepEqual(owner.webContents.sent.at(-1), { channel: "jarvis:action", value: { type: "hangup" } });
  ipc.emit("jarvis-orb:menu", { sender: win.webContents }, { expand: "Open", settings: "Settings", quit: "Exit" });
  assert.deepEqual(menus.at(-1).map((item) => item.label ?? item.type), ["Open", "Settings", "separator", "Exit"]);
  const beforeMenu = win.getBounds();
  menus.at(-1)[1].click();
  assert.equal(win.webContents.sent.at(-1).channel, "jarvis-orb:command");
  assert.equal(win.webContents.sent.at(-1).value.type, "open-settings");
  // Main no longer resizes behind the layout's back: the renderer plans the placement, pins the ball, then asks to grow.
  assert.deepEqual(win.getBounds(), beforeMenu);
  const menuPlan = await ipc.invoke("jarvis-orb:panel-plan", { sender: win.webContents }, true);
  assert.deepEqual(menuPlan, { ok: true, expanded: true, placement: { horizontal: "right", vertical: "bottom" } });
  assert.deepEqual(await ipc.invoke("jarvis-orb:panel", { sender: win.webContents }, true), { ok: true, expanded: true });
  assert.equal(win.getBounds().width, 572);
  assert.equal(win.getBounds().height, 132);
  assert.deepEqual(orbRectFromWindow(win.getBounds(), 112, true, menuPlan.placement), beforeMenu);
  orb.close();
});

test("hanging up restores the main window to its recorded bounds, even after the orb was dragged or its call failed", async () => {
  const { orb, owner, ipc, moveCursor, start } = harness();
  await start(); let win = FakeWindow.all.find((candidate) => candidate !== owner); win.emit("ready-to-show");
  moveCursor(1800, 950); ipc.emit("jarvis-orb:drag-start", { sender: win.webContents });
  moveCursor(600, 400); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  ipc.emit("jarvis:publish", { sender: owner.webContents }, { activity: "thinking", phase: "ending", mic: 0, play: 0 });
  assert.equal(orb.isActive(), true);
  ipc.emit("jarvis:publish", { sender: owner.webContents }, { activity: "idle", phase: "idle", mic: 0, play: 0 });
  assert.equal(orb.isActive(), false);
  assert.equal(win.destroyed, true);
  assert.equal(owner.visible, true);
  assert.deepEqual(owner.getBounds(), { x: 100, y: 80, width: 1440, height: 900 });
  assert.equal(owner.actions.at(-1), "focus");
  assert.deepEqual(owner.webContents.sent.at(-1), { channel: "jarvis:mode", value: { active: false, reason: "call-ended" } });
  // A failed call restores too; main never leaves the desktop with only a sad ball.
  await start(); win = FakeWindow.all.filter((candidate) => candidate !== owner).find((candidate) => !candidate.destroyed); win.emit("ready-to-show");
  ipc.emit("jarvis:publish", { sender: owner.webContents }, { activity: "error", phase: "failed", mic: 0, play: 0 });
  assert.equal(orb.isActive(), false); assert.equal(owner.visible, true);
  assert.equal(owner.webContents.sent.at(-1).value.reason, "call-failed");
});

test("double click / expand, orb failure, owner shown by tray and quit all clean up exactly once", async () => {
  const { orb, owner, ipc, start } = harness();
  await start(); let win = FakeWindow.all.find((candidate) => candidate !== owner); win.emit("ready-to-show");
  ipc.emit("jarvis-orb:restore", { sender: win.webContents });
  assert.equal(win.destroyed, true); assert.equal(owner.visible, true);
  // Orb renderer dies: the main window comes back.
  await start(); win = FakeWindow.all.filter((candidate) => candidate !== owner && !candidate.destroyed)[0]; win.emit("ready-to-show");
  win.webContents.emit("render-process-gone");
  assert.equal(orb.isActive(), false); assert.equal(win.destroyed, true); assert.equal(owner.visible, true);
  // Main window is shown by another path (tray, second launch): the orb folds away.
  await start(); win = FakeWindow.all.filter((candidate) => candidate !== owner && !candidate.destroyed)[0]; win.emit("ready-to-show");
  assert.equal(owner.visible, false);
  owner.show();
  assert.equal(orb.isActive(), false); assert.equal(win.destroyed, true); assert.equal(owner.visible, true);
  // Quit: orb destroyed and the main window is NOT brought back.
  await start(); win = FakeWindow.all.filter((candidate) => candidate !== owner && !candidate.destroyed)[0]; win.emit("ready-to-show");
  assert.equal(owner.visible, false);
  orb.close();
  assert.equal(win.destroyed, true); assert.equal(owner.visible, false); assert.equal(orb.isActive(), false);
});

test("orb settings change the real window: size clamps the ball, opacity persists, forgetting position clears it", async () => {
  const { orb, owner, ipc, start } = harness();
  await start(); const win = FakeWindow.all.find((candidate) => candidate !== owner); win.emit("ready-to-show");
  const before = win.getBounds();
  const bigger = await ipc.invoke("jarvis-orb:settings-set", { sender: win.webContents }, { size: 300, opacity: 0.5 });
  assert.equal(bigger.size, 160); assert.equal(bigger.opacity, 0.55);
  assert.equal(win.getBounds().width, 160); assert.equal(win.getBounds().height, 160);
  // Growing the ball keeps its bottom-right anchor and records the new position.
  assert.equal(win.getBounds().x + 160, before.x + 112);
  assert.deepEqual(orb.settings().position, { x: win.getBounds().x, y: win.getBounds().y });
  assert.equal(win.webContents.sent.at(-1).channel, "jarvis-orb:settings");
  const forgotten = await ipc.invoke("jarvis-orb:settings-set", { sender: win.webContents }, { rememberPosition: false });
  assert.equal(forgotten.rememberPosition, false); assert.equal(forgotten.position, null);
  // Forged settings from any other sender are refused.
  assert.equal(await ipc.invoke("jarvis-orb:settings-set", { sender: owner.webContents }, { size: 80 }), null);
  orb.close(); assert.equal(isJarvisOrbWindow(win), true);
});
test("first run opens at the right edge, vertically centred; a saved position still wins on later runs", async () => {
  let rig = harness();
  await rig.start();
  let win = FakeWindow.all.find((candidate) => candidate !== rig.owner);
  assert.deepEqual(win.getBounds(), { x: 1784, y: 464, width: 112, height: 112 });
  rig.orb.close();
  // A dragged orb remembered at (120, 180) comes back there — not at the new first-run default.
  rig = harness({ size: 112, opacity: 1, rememberPosition: true, position: { x: 120, y: 180 } });
  await rig.start();
  win = FakeWindow.all.find((candidate) => candidate !== rig.owner);
  assert.deepEqual(win.getBounds(), { x: 120, y: 180, width: 112, height: 112 });
  rig.orb.close();
  // A remembered position on a monitor that is gone is clamped into the current work area.
  rig = harness({ size: 112, opacity: 1, rememberPosition: true, position: { x: 9000, y: 180 } });
  await rig.start();
  win = FakeWindow.all.find((candidate) => candidate !== rig.owner);
  assert.deepEqual(win.getBounds(), { x: 1808, y: 180, width: 112, height: 112 });
  rig.orb.close();
  // With "remember position" off, a stale stored point is ignored and the first-run default applies.
  rig = harness({ size: 112, opacity: 1, rememberPosition: false, position: { x: 120, y: 180 } });
  await rig.start();
  win = FakeWindow.all.find((candidate) => candidate !== rig.owner);
  assert.deepEqual(win.getBounds(), { x: 1784, y: 464, width: 112, height: 112 });
  rig.orb.close();
});

test("a still press never moves the window: drag IPC without a confirmed drag, or without movement, is inert", async () => {
  const { orb, owner, ipc, moveCursor, start } = harness();
  await start(); const win = FakeWindow.all.find((candidate) => candidate !== owner); win.emit("ready-to-show");
  const home = win.getBounds();
  const moves = () => win.actions.filter((action) => action === "setBounds").length;
  const before = moves();
  // The fixed renderer sends nothing to main for a click. Even if an old renderer still announced drag-start on
  // pointerdown, anchoring alone must not move anything, and a few pixels of sub-threshold jitter never become drag-move.
  moveCursor(home.x + 56, home.y + 56); ipc.emit("jarvis-orb:drag-start", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), home);
  moveCursor(home.x + 59, home.y + 57);
  assert.deepEqual(win.getBounds(), home);
  await ipc.invoke("jarvis-orb:drag-end", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), home);
  // A stale drag-move after the gesture ended, or one that was never anchored, is ignored as well.
  moveCursor(100, 100); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), home);
  moveCursor(400, 400); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), home);
  assert.equal(moves(), before);
  orb.close();
});

test("a confirmed drag follows one fixed anchor: duplicate starts cannot jerk it, reversals retrace exactly, idle moves are ignored", async () => {
  const { orb, owner, ipc, moveCursor, start } = harness();
  await start(); const win = FakeWindow.all.find((candidate) => candidate !== owner); win.emit("ready-to-show");
  const home = win.getBounds();
  const moves = () => win.actions.filter((action) => action === "setBounds").length;
  // The renderer calls drag-start only once the pointer has left its slop radius; main anchors cursor + bounds then.
  moveCursor(500, 500); ipc.emit("jarvis-orb:drag-start", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), home);
  // A forged/duplicated drag-start while dragging must not re-anchor at the moved cursor (that would jump the window back).
  moveCursor(350, 540); ipc.emit("jarvis-orb:drag-start", { sender: win.webContents });
  ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  const moved = { x: home.x - 150, y: home.y + 40, width: 112, height: 112 };
  assert.deepEqual(win.getBounds(), moved);
  const painted = moves();
  ipc.emit("jarvis-orb:drag-move", { sender: win.webContents }); // cursor unchanged
  ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  assert.equal(moves(), painted, "an idle drag-move must not repaint the window at a possibly rounded, jittering position");
  // Moving back to the anchor cursor returns the window to the exact starting rectangle: no accumulated rounding drift.
  moveCursor(500, 500); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), home);
  // And forward again lands on exactly the same rectangle, every time.
  for (let pass = 0; pass < 3; pass += 1) {
    moveCursor(350, 540); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
    assert.deepEqual(win.getBounds(), moved);
    moveCursor(500, 500); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
    assert.deepEqual(win.getBounds(), home);
  }
  moveCursor(350, 540); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  await ipc.invoke("jarvis-orb:drag-end", { sender: win.webContents });
  assert.deepEqual(orb.settings().position, { x: moved.x, y: moved.y });
  // After drag-end stray moves are ignored until a new gesture anchors again.
  moveCursor(800, 700); ipc.emit("jarvis-orb:drag-move", { sender: win.webContents });
  assert.deepEqual(win.getBounds(), moved);
  orb.close();
});

test("opening the panel near a screen edge flips the grown window instead of sliding the ball, and folding returns the same square", async () => {
  const cases = [
    { position: { x: 20, y: 10 }, placement: { horizontal: "left", vertical: "top" } },
    { position: { x: 1784, y: 10 }, placement: { horizontal: "right", vertical: "top" } },
    { position: { x: 20, y: 900 }, placement: { horizontal: "left", vertical: "bottom" } },
    { position: { x: 1784, y: 464 }, placement: { horizontal: "right", vertical: "bottom" } },
  ];
  for (const { position, placement } of cases) {
    const { orb, owner, ipc, start } = harness({ size: 112, opacity: 1, rememberPosition: true, position });
    await start(); const win = FakeWindow.all.find((candidate) => candidate !== owner); win.emit("ready-to-show");
    const home = win.getBounds();
    assert.deepEqual(home, { ...position, width: 112, height: 112 });
    const plan = await ipc.invoke("jarvis-orb:panel-plan", { sender: win.webContents }, true);
    assert.deepEqual(plan, { ok: true, expanded: true, placement }, `plan at ${position.x},${position.y}`);
    assert.deepEqual(win.getBounds(), home, "planning must not resize or move the window");
    const expected = expandedOrbPlan(home, WORK, ORB_LAYOUT);
    assert.deepEqual(expected.placement, placement);
    assert.deepEqual(await ipc.invoke("jarvis-orb:panel", { sender: win.webContents }, true), { ok: true, expanded: true });
    assert.deepEqual(win.getBounds(), expected.bounds);
    // The renderer applied plan.placement before asking to grow; with those anchors the ball screen rectangle is unchanged.
    assert.deepEqual(orbRectFromWindow(win.getBounds(), 112, true, plan.placement), home, `ball jumped at ${position.x},${position.y}`);
    // Folding uses the stored flipped placement to find the ball again, not the window's top-left corner.
    assert.deepEqual(await ipc.invoke("jarvis-orb:panel", { sender: win.webContents }, false), { ok: true, expanded: false });
    assert.deepEqual(win.getBounds(), home, `fold did not return to the ball at ${position.x},${position.y}`);
    assert.deepEqual(orb.settings().position, { x: position.x, y: position.y });
    // Reopening repeats the same plan and lands in the same place: no creep across clicks.
    assert.deepEqual(await ipc.invoke("jarvis-orb:panel-plan", { sender: win.webContents }, true), plan);
    await ipc.invoke("jarvis-orb:panel", { sender: win.webContents }, true);
    assert.deepEqual(win.getBounds(), expected.bounds);
    orb.close();
  }
});
