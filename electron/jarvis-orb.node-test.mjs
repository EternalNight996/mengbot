import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ORB_LAYOUT, clampOrbPosition, clampWindowBounds, createJarvisOrb, createJarvisOrbStore, defaultOrbPosition, expandedOrbBounds,
  isJarvisOrbWindow, isLiveOrbPhase, normalizeOrbSettings, orbRectFromWindow, orbWindowOptions, resolveOrbPosition, sanitizeOrbFrame,
} from "./jarvis-orb.mjs";

const WORK = { x: 0, y: 0, width: 1920, height: 1040 };
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "mengbot-orb-"));

test("orb settings normalize clamp and survive a round trip through disk", () => {
  assert.deepEqual(normalizeOrbSettings({}), { size: 112, opacity: 1, rememberPosition: true, position: null });
  assert.deepEqual(normalizeOrbSettings({ size: 999, opacity: 0.01, rememberPosition: false, position: { x: 12.4, y: -3.6 } }), { size: 160, opacity: 0.55, rememberPosition: false, position: { x: 12, y: -4 } });
  assert.equal(normalizeOrbSettings({ size: 1 }).size, 80);
  assert.equal(normalizeOrbSettings({ size: "big", opacity: Number.NaN }).size, 112);
  const file = path.join(tempDir(), "jarvis-orb.json");
  const store = createJarvisOrbStore({ file });
  assert.equal(store.get().size, 112);
  store.save({ ...store.get(), size: 132, opacity: 0.8, position: { x: 300, y: 400 } });
  assert.deepEqual(createJarvisOrbStore({ file }).get(), { size: 132, opacity: 0.8, rememberPosition: true, position: { x: 300, y: 400 } });
  fs.writeFileSync(file, "{ broken");
  assert.equal(createJarvisOrbStore({ file }).get().size, 112);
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

test("panel bounds grow above the orb, keep the orb on screen and fold back to exactly its square", () => {
  const orb = { x: 1784, y: 904, width: 112, height: 112 };
  const expanded = expandedOrbBounds(orb, WORK, ORB_LAYOUT);
  assert.deepEqual(expanded, { x: 1628, y: 738, width: 268, height: 278 });
  assert.deepEqual(orbRectFromWindow(expanded, 112, true), orb);
  // Near the top of the display the window is clamped down; the orb still sits at its bottom-right corner.
  const top = expandedOrbBounds({ x: 100, y: 0, width: 112, height: 112 }, WORK, ORB_LAYOUT);
  assert.equal(top.y, 0);
  assert.deepEqual(orbRectFromWindow(top, 112, true), { x: 156, y: 166, width: 112, height: 112 });
  assert.deepEqual(orbRectFromWindow({ x: 50, y: 60, width: 112, height: 112 }, 112, false), { x: 50, y: 60, width: 112, height: 112 });
  assert.deepEqual(clampWindowBounds({ x: -500, y: 900, width: 268, height: 278 }, WORK), { x: 0, y: 762, width: 268, height: 278 });
});

test("frames from the call are bounded, whitelisted and keep only one caption line", () => {
  assert.equal(sanitizeOrbFrame(null), null);
  const frame = sanitizeOrbFrame({ activity: "speaking", phase: "live", mic: 9, play: -3, caption: "  hello\n world  ", captionRole: "assistant", muted: 1, ending: 0, extra: "dropped" });
  assert.deepEqual(frame, { activity: "speaking", mic: 1, play: 0, caption: "hello world", captionRole: "assistant", muted: false, phase: "live", ending: false });
  assert.equal(sanitizeOrbFrame({ activity: "hacked", phase: "weird" }).phase, "idle");
  assert.equal(sanitizeOrbFrame({ caption: "x".repeat(500) }).caption.length, 96);
  assert.equal(sanitizeOrbFrame({ ending: true }).ending, true);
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
  assert.deepEqual(win.webContents.sent.at(-1), { channel: "jarvis-orb:state", value: { activity: "speaking", mic: 0.2, play: 0.8, caption: "hi", captionRole: "assistant", muted: false, phase: "live", ending: false } });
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
  const open = await ipc.invoke("jarvis-orb:panel", { sender: win.webContents }, true);
  assert.deepEqual(open, { ok: true, expanded: true });
  assert.deepEqual(win.getBounds(), expandedOrbBounds(home, WORK, ORB_LAYOUT));
  assert.deepEqual(orbRectFromWindow(win.getBounds(), 112, true), home);
  const folded = await ipc.invoke("jarvis-orb:panel", { sender: win.webContents }, false);
  assert.deepEqual(folded, { ok: true, expanded: false });
  assert.deepEqual(win.getBounds(), home);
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
  ipc.emit("jarvis-orb:hangup", { sender: win.webContents });
  assert.deepEqual(owner.webContents.sent.at(-1), { channel: "jarvis:action", value: { type: "hangup" } });
  ipc.emit("jarvis-orb:menu", { sender: win.webContents }, { expand: "Open", settings: "Settings", quit: "Exit" });
  assert.deepEqual(menus.at(-1).map((item) => item.label ?? item.type), ["Open", "Settings", "separator", "Exit"]);
  menus.at(-1)[1].click();
  assert.equal(win.webContents.sent.at(-1).channel, "jarvis-orb:command");
  assert.equal(win.webContents.sent.at(-1).value.type, "open-settings");
  assert.equal(win.getBounds().width, ORB_LAYOUT.panelWidth);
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
