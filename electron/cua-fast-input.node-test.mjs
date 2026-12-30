// Electron main router tests: exercises receive()/replies/cancel/release races with a fake pointer helper and a fake
// parent-port proc. No real Electron process, PowerShell helper or OS input is involved here.
import test from "node:test";
import assert from "node:assert/strict";
import { createCuaFastInput, CUA_FAST_MESSAGE_TYPES } from "./cua-fast-input.mjs";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeoutMs = 1_000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await pause(2);
  }
}

class FakePointer {
  constructor() {
    this.calls = [];
    this.held = new Set();
    this.moveHook = null;
    this.downHook = null;
    this.failNext = null;
    this.disposed = 0;
  }
  prewarm() { this.calls.push("prewarm"); }
  async move(x, y) { this.calls.push(`move:${x},${y}`); if (this.moveHook) await this.moveHook(x, y); if (this.failNext === "move") { this.failNext = null; throw Object.assign(new Error("SendInput rejected move"), { code: "helper_error" }); } }
  async buttonDown(button) { if (this.downHook) await this.downHook(button); if (this.failNext === "down") { this.failNext = null; throw Object.assign(new Error("SendInput rejected down"), { code: "helper_error" }); } this.calls.push(`down:${button}`); this.held.add(button); }
  async buttonUp(button) { this.calls.push(`up:${button}`); this.held.delete(button); }
  async wheel(dx, dy) { this.calls.push(`wheel:${dx},${dy}`); }
  async releaseAll() { this.calls.push(`release:${[...this.held].sort().join("+")}`); this.held.clear(); }
  dispose() { this.calls.push("dispose"); this.disposed += 1; }
}

function makeProc() {
  return { messages: [], postMessage(message) { this.messages.push(message); } };
}
function makeFast(overrides = {}) {
  const pointer = new FakePointer();
  let factoryCalls = 0;
  const fast = createCuaFastInput({
    platform: "win32",
    screenInfo: () => ({ width: 1920, height: 1080, scaleFactor: 1.5 }),
    pointerFactory: () => { factoryCalls += 1; return pointer; },
    log: () => {},
    ...overrides,
  });
  return { fast, pointer, factoryCalls: () => factoryCalls };
}
const replyFor = (proc, requestId) => proc.messages.find((message) => message.type === CUA_FAST_MESSAGE_TYPES.reply && message.requestId === requestId);
const input = (callId, op, fields = {}) => ({ type: "mengbot:cua-fast-input", requestId: `r-${op}-${Math.random().toString(36).slice(2)}`, callId, op, ...fields });

test("foreign parent-port messages are ignored; fast-lane messages are consumed", () => {
  const { fast } = makeFast();
  const proc = makeProc();
  for (const foreign of [null, undefined, "text", 42, {}, { type: "approval-trusted-mode-result", requestId: "x" }, { type: "mengbot:cua-fast-reply", requestId: "x", ok: true }]) {
    assert.equal(fast.receive(proc, foreign), false);
  }
  assert.equal(fast.receive(proc, { type: "mengbot:cua-fast-screen", requestId: "req-screen" }), true);
  assert.equal(fast.receive(proc, { type: "mengbot:cua-fast-unknown" }), false);
  assert.equal(proc.messages.length, 0);
  fast.dispose();
});

test("screen queries return the physical primary display and prewarm the pointer helper", async () => {
  const { fast, pointer, factoryCalls } = makeFast();
  const proc = makeProc();
  fast.receive(proc, { type: "mengbot:cua-fast-screen", requestId: "req-1" });
  await until(() => replyFor(proc, "req-1"), "screen reply");
  assert.deepEqual(replyFor(proc, "req-1"), { type: "mengbot:cua-fast-reply", requestId: "req-1", ok: true, result: { width: 1920, height: 1080, scaleFactor: 1.5 } });
  assert.equal(factoryCalls(), 1);
  assert.deepEqual(pointer.calls, ["prewarm"]);
  // A malformed request id is consumed but never answered.
  fast.receive(proc, { type: "mengbot:cua-fast-screen", requestId: { bad: true } });
  await pause(5);
  assert.equal(proc.messages.length, 1);
  fast.dispose();
});

test("screen failures are reported as screen_failed", async () => {
  const { fast } = makeFast({ screenInfo: () => { throw new Error("display unavailable"); } });
  const proc = makeProc();
  fast.receive(proc, { type: "mengbot:cua-fast-screen", requestId: "req-s" });
  await until(() => replyFor(proc, "req-s"), "screen failure reply");
  assert.deepEqual(replyFor(proc, "req-s"), { type: "mengbot:cua-fast-reply", requestId: "req-s", ok: false, code: "screen_failed", error: "display unavailable" });
  fast.dispose();
});

test("validated pointer primitives reach the helper in order and are acknowledged once", async () => {
  const { fast, pointer, factoryCalls } = makeFast();
  const proc = makeProc();
  const send = async (message) => {
    assert.equal(fast.receive(proc, message), true);
    await until(() => replyFor(proc, message.requestId), `reply for ${message.op}`);
    return replyFor(proc, message.requestId);
  };
  assert.deepEqual(await send(input("fast-1", "move", { x: 10.4, y: 20.6 })), { type: "mengbot:cua-fast-reply", requestId: proc.messages[0].requestId, ok: true, result: {} });
  assert.equal((await send(input("fast-1", "down", { button: "left" }))).ok, true);
  assert.equal((await send(input("fast-1", "up", { button: "left" }))).ok, true);
  assert.equal((await send(input("fast-1", "down", { button: "right" }))).ok, true);
  assert.equal((await send(input("fast-1", "up", { button: "right" }))).ok, true);
  assert.equal((await send(input("fast-1", "wheel", { dx: 1.2, dy: -3.4 }))).ok, true);
  assert.equal((await send(input("fast-1", "release"))).ok, true);
  assert.equal(factoryCalls(), 1);
  assert.deepEqual(pointer.calls, ["move:10,21", "down:left", "up:left", "down:right", "up:right", "wheel:1,-3"]); // release with nothing held sends nothing
  assert.equal(proc.messages.filter((message) => message.ok === true).length, 7);
  fast.dispose();
});

test("invalid call ids, operations, coordinates, buttons and wheel amounts are rejected before touching the helper", async () => {
  const { fast, pointer } = makeFast();
  const proc = makeProc();
  const cases = [
    { type: "mengbot:cua-fast-input", requestId: "r1", callId: "bad id with spaces", op: "move", x: 1, y: 2 },
    input("fast-1", "key", { key: "Enter" }),
    input("fast-1", "move", { x: "10", y: 20 }),
    input("fast-1", "move", { x: 1e9, y: 20 }),
    input("fast-1", "move", { x: Number.NaN, y: 20 }),
    input("fast-1", "down", { button: "side" }),
    input("fast-1", "wheel", { dx: 0, dy: 61 }),
    input("fast-1", "wheel", { dx: 0 }),
  ];
  for (const message of cases) {
    fast.receive(proc, message);
    await until(() => replyFor(proc, message.requestId), `rejection ${JSON.stringify(message.op)}`);
    const reply = replyFor(proc, message.requestId);
    assert.equal(reply.ok, false);
    assert.equal(reply.code, "rejected");
  }
  assert.deepEqual(pointer.calls, []);
  fast.dispose();
});

test("non-Windows platforms refuse honestly without creating a pointer helper", async () => {
  for (const platform of ["darwin", "linux", "freebsd"]) {
    const { fast, factoryCalls } = makeFast({ platform });
    const proc = makeProc();
    fast.receive(proc, { type: "mengbot:cua-fast-screen", requestId: "rs" });
    const move = input("fast-1", "move", { x: 1, y: 2 });
    fast.receive(proc, move);
    await until(() => replyFor(proc, "rs") && replyFor(proc, move.requestId), "unavailable replies");
    assert.equal(replyFor(proc, "rs").code, "unavailable");
    assert.equal(replyFor(proc, move.requestId).code, "unavailable");
    assert.equal(factoryCalls(), 0);
    fast.dispose();
  }
});

test("helper failures are returned as real errors and never acknowledged as success", async () => {
  const { fast, pointer } = makeFast();
  const proc = makeProc();
  pointer.failNext = "down";
  const down = input("fast-1", "down", { button: "left" });
  fast.receive(proc, down);
  await until(() => replyFor(proc, down.requestId), "down failure");
  assert.deepEqual(replyFor(proc, down.requestId), { type: "mengbot:cua-fast-reply", requestId: down.requestId, ok: false, code: "helper_error", error: "SendInput rejected down" });
  assert.equal(pointer.held.size, 0);
  pointer.failNext = "move";
  const move = input("fast-1", "move", { x: 5, y: 5 });
  fast.receive(proc, move);
  await until(() => replyFor(proc, move.requestId), "move failure");
  assert.equal(replyFor(proc, move.requestId).ok, false);
  assert.equal(replyFor(proc, move.requestId).error, "SendInput rejected move");
  fast.dispose();
});

test("cancel while a move is in flight lifts held buttons immediately and answers the pending move as cancelled", async () => {
  const { fast, pointer } = makeFast();
  const proc = makeProc();
  fast.receive(proc, { type: "mengbot:cua-fast-screen", requestId: "rs" });
  await until(() => replyFor(proc, "rs"), "screen");
  const down = input("fast-c", "down", { button: "left" });
  fast.receive(proc, down);
  await until(() => replyFor(proc, down.requestId), "down ack");
  assert.equal(pointer.held.has("left"), true);

  let releaseMove;
  const moveStarted = new Promise((resolve) => { pointer.moveHook = () => { resolve(); return new Promise((r) => { releaseMove = r; }); }; });
  const move = input("fast-c", "move", { x: 40, y: 50 });
  fast.receive(proc, move);
  await moveStarted;
  assert.equal(replyFor(proc, move.requestId), undefined); // not acknowledged before the helper answers
  fast.receive(proc, { type: "mengbot:cua-fast-cancel", callId: "fast-c" });
  await until(() => pointer.calls.includes("up:left"), "held button lifted on cancel");
  assert.equal(pointer.held.size, 0);
  releaseMove();
  await until(() => replyFor(proc, move.requestId), "cancelled reply");
  assert.equal(replyFor(proc, move.requestId).ok, false);
  assert.equal(replyFor(proc, move.requestId).code, "cancelled");

  const callsBefore = pointer.calls.length;
  const late = input("fast-c", "move", { x: 70, y: 80 });
  fast.receive(proc, late);
  await until(() => replyFor(proc, late.requestId), "late op rejection");
  assert.equal(replyFor(proc, late.requestId).code, "cancelled");
  assert.equal(pointer.calls.length, callsBefore); // no further input for a cancelled call
  fast.dispose();
});

test("cancel racing a buttonDown that resolves afterwards releases that button before replying", async () => {
  const { fast, pointer } = makeFast();
  const proc = makeProc();
  let releaseDown;
  const downStarted = new Promise((resolve) => { pointer.downHook = () => { resolve(); return new Promise((r) => { releaseDown = r; }); }; });
  const down = input("fast-race", "down", { button: "left" });
  fast.receive(proc, down);
  await downStarted;
  fast.receive(proc, { type: "mengbot:cua-fast-cancel", callId: "fast-race" });
  releaseDown();
  await until(() => replyFor(proc, down.requestId), "cancelled down reply");
  assert.equal(replyFor(proc, down.requestId).ok, false);
  assert.equal(replyFor(proc, down.requestId).code, "cancelled");
  assert.deepEqual(pointer.calls, ["down:left", "up:left"]);
  assert.equal(pointer.held.size, 0);
  fast.dispose();
});

test("close and rejectProcess release held buttons; dispose releases and disposes the helper", async () => {
  const { fast, pointer } = makeFast();
  const proc = makeProc();
  const hold = async (callId, button) => {
    const message = input(callId, "down", { button });
    fast.receive(proc, message);
    await until(() => replyFor(proc, message.requestId), "down ack");
  };
  await hold("fast-close", "left");
  fast.receive(proc, { type: "mengbot:cua-fast-close", callId: "fast-close" });
  await until(() => pointer.held.size === 0, "close lifted button");
  assert.ok(pointer.calls.includes("up:left"));
  const closedOp = input("fast-close", "move", { x: 1, y: 1 });
  fast.receive(proc, closedOp);
  await until(() => replyFor(proc, closedOp.requestId), "closed rejection");
  assert.equal(replyFor(proc, closedOp.requestId).code, "cancelled");

  await hold("fast-proc", "right");
  const otherProc = makeProc();
  assert.equal(fast.rejectProcess(otherProc), 0);
  assert.equal(fast.rejectProcess(proc), 1);
  await until(() => pointer.held.size === 0, "process exit lifted button");
  assert.ok(pointer.calls.includes("up:right"));

  await hold("fast-dispose", "middle");
  fast.dispose();
  assert.ok(pointer.calls.includes("release:middle"));
  assert.equal(pointer.disposed, 1);
});

class FakeShortcut {
  constructor(allow = true) { this.allow = allow; this.registerCalls = 0; this.unregisterCalls = 0; this.handler = null; }
  register(handler) { this.registerCalls += 1; if (!this.allow) return false; this.handler = handler; return true; }
  unregister() { this.unregisterCalls += 1; this.handler = null; }
  press() { this.handler?.(); }
}
class HookPointer extends FakePointer {
  constructor() { super(); this.escapeListener = null; this.armCalls = 0; this.disarmCalls = 0; this.armError = null; }
  async armEscape(listener) { this.armCalls += 1; this.calls.push("armEscape"); if (this.armError) throw this.armError; this.escapeListener = listener; }
  async disarmEscape() { this.disarmCalls += 1; this.calls.push("disarmEscape"); this.escapeListener = null; }
  physicalEsc() { this.escapeListener?.("escape"); }
}

test("Escape is captured only while a gesture is active; pressing it cancels, lifts held buttons, notifies the server and releases the capture", async () => {
  const shortcut = new FakeShortcut(true);
  const pointer = new FakePointer();
  const { fast } = makeFast({ escapeShortcut: shortcut, pointerFactory: () => pointer });
  const proc = makeProc();
  assert.equal(shortcut.registerCalls, 0); // idle: nothing registered globally
  const down = input("fast-esc", "down", { button: "left" });
  fast.receive(proc, down);
  await until(() => replyFor(proc, down.requestId), "down ack");
  assert.equal(shortcut.registerCalls, 1);
  assert.equal(shortcut.unregisterCalls, 0);
  assert.ok(pointer.held.has("left"));

  let releaseMove;
  const moveStarted = new Promise((resolve) => { pointer.moveHook = () => { resolve(); return new Promise((r) => { releaseMove = r; }); }; });
  const move = input("fast-esc", "move", { x: 40, y: 50 });
  fast.receive(proc, move);
  await moveStarted;
  shortcut.press(); // physical Esc while the left button is held and a move is in flight
  const notices = () => proc.messages.filter((message) => message.type === CUA_FAST_MESSAGE_TYPES.takeover);
  await until(() => notices().length === 1, "takeover notice to the server");
  assert.deepEqual(notices()[0], { type: "mengbot:cua-fast-taken-over", callId: "fast-esc", reason: "escape" });
  await until(() => pointer.calls.includes("up:left"), "held button lifted by Esc");
  assert.equal(pointer.held.size, 0);
  assert.equal(shortcut.unregisterCalls, 1); // no active gesture remains, so Escape is released at once
  assert.equal(shortcut.handler, null);
  releaseMove();
  await until(() => replyFor(proc, move.requestId), "cancelled reply for the in-flight move");
  assert.equal(replyFor(proc, move.requestId).ok, false);
  assert.equal(replyFor(proc, move.requestId).code, "cancelled");

  const callsBefore = pointer.calls.length;
  const late = input("fast-esc", "move", { x: 70, y: 80 });
  fast.receive(proc, late);
  await until(() => replyFor(proc, late.requestId), "late op rejected");
  assert.equal(replyFor(proc, late.requestId).code, "cancelled");
  assert.equal(pointer.calls.length, callsBefore); // no input after takeover
  assert.equal(shortcut.registerCalls, 1); // no re-arm for a cancelled call
  fast.dispose();
});

test("Escape capture is registered once per active gesture, unregistered on close, and registered again for the next gesture", async () => {
  const shortcut = new FakeShortcut(true);
  const pointer = new FakePointer();
  const { fast } = makeFast({ escapeShortcut: shortcut, pointerFactory: () => pointer });
  const proc = makeProc();
  const down = async (callId) => { const message = input(callId, "down", { button: "left" }); fast.receive(proc, message); await until(() => replyFor(proc, message.requestId), "down ack"); };
  const up = async (callId) => { const message = input(callId, "up", { button: "left" }); fast.receive(proc, message); await until(() => replyFor(proc, message.requestId), "up ack"); };
  await down("fast-a");
  await up("fast-a");
  const more = input("fast-a", "move", { x: 1, y: 2 });
  fast.receive(proc, more);
  await until(() => replyFor(proc, more.requestId), "move ack");
  assert.equal(shortcut.registerCalls, 1); // same gesture keeps the single registration
  fast.receive(proc, { type: "mengbot:cua-fast-close", callId: "fast-a" });
  assert.equal(shortcut.unregisterCalls, 1);
  assert.equal(shortcut.handler, null);
  await down("fast-b");
  assert.equal(shortcut.registerCalls, 2);
  assert.equal(shortcut.unregisterCalls, 1);
  fast.dispose();
  assert.equal(shortcut.unregisterCalls, 2); // dispose releases the capture too
});

test("when Electron refuses the bare Escape shortcut the helper keyboard hook takes over, and physical Esc cancels the same way", async () => {
  const shortcut = new FakeShortcut(false);
  const pointer = new HookPointer();
  const { fast } = makeFast({ escapeShortcut: shortcut, pointerFactory: () => pointer });
  const proc = makeProc();
  const down = input("fast-hook", "down", { button: "left" });
  fast.receive(proc, down);
  await until(() => replyFor(proc, down.requestId), "down ack");
  assert.equal(shortcut.registerCalls, 1);
  assert.equal(pointer.armCalls, 1);
  assert.equal(typeof pointer.escapeListener, "function");
  assert.equal(pointer.disarmCalls, 0);
  pointer.physicalEsc();
  const notices = () => proc.messages.filter((message) => message.type === CUA_FAST_MESSAGE_TYPES.takeover);
  await until(() => notices().length === 1, "takeover notice from hook");
  assert.deepEqual(notices()[0], { type: "mengbot:cua-fast-taken-over", callId: "fast-hook", reason: "escape" });
  await until(() => pointer.calls.includes("up:left"), "hook takeover lifts the held button");
  await until(() => pointer.disarmCalls === 1, "hook removed after takeover");
  assert.equal(pointer.escapeListener, null);
  assert.equal(shortcut.unregisterCalls, 0); // the shortcut was never registered, nothing to unregister
  const late = input("fast-hook", "move", { x: 3, y: 4 });
  fast.receive(proc, late);
  await until(() => replyFor(proc, late.requestId), "late op rejected");
  assert.equal(replyFor(proc, late.requestId).code, "cancelled");

  // A new gesture after the takeover arms a fresh hook; closing it removes the hook again.
  const next = input("fast-hook-2", "down", { button: "right" });
  fast.receive(proc, next);
  await until(() => replyFor(proc, next.requestId), "second down ack");
  assert.equal(pointer.armCalls, 2);
  fast.receive(proc, { type: "mengbot:cua-fast-close", callId: "fast-hook-2" });
  await until(() => pointer.disarmCalls === 2, "hook removed on close");
  assert.equal(pointer.held.size, 0);
  fast.dispose();
});

test("a failing hook install is logged and does not block pointer input", async () => {
  const hookPointer = new HookPointer();
  hookPointer.armError = Object.assign(new Error("hook denied"), { code: "helper_error" });
  const logs = [];
  const { fast } = makeFast({ escapeShortcut: new FakeShortcut(false), pointerFactory: () => hookPointer, log: (line) => logs.push(line) });
  const proc = makeProc();
  const down = input("fast-nohook", "down", { button: "left" });
  fast.receive(proc, down);
  await until(() => replyFor(proc, down.requestId), "down still acknowledged");
  assert.equal(replyFor(proc, down.requestId).ok, true);
  assert.ok(logs.some((line) => line.includes("escape hook unavailable")));
  fast.dispose();
});
