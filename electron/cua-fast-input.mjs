// Electron-main half of the live-call fast input lane. It listens on the server child's private utility parent port
// (proc.on("message") -> receive(proc, message)), answers screen-size queries and executes validated pointer primitives
// with the persistent Windows SendInput helper. Non-Windows platforms refuse honestly so the voice model falls back to
// mengbot_operate (the existing CUA path). Nothing here is an HTTP route; only the app's own server child can reach it.
//
// Physical takeover: while at least one pointer gesture is active, the main process captures Escape (Electron
// globalShortcut when it accepts the bare key, otherwise the persistent pointer helper's low-level WH_KEYBOARD_LL hook,
// which ignores injected key events). Esc marks the call cancelled, lifts held buttons, tells the server child at once
// and releases the capture as soon as no gesture is active.
import { createNativePointerHelper } from "./cua-fast-pointer.mjs";

export const CUA_FAST_REPLY_TYPE = "mengbot:cua-fast-reply";
export const CUA_FAST_MESSAGE_TYPES = Object.freeze({
  screen: "mengbot:cua-fast-screen",
  input: "mengbot:cua-fast-input",
  cancel: "mengbot:cua-fast-cancel",
  close: "mengbot:cua-fast-close",
  reply: CUA_FAST_REPLY_TYPE,
  takeover: "mengbot:cua-fast-taken-over",
});
const BUTTONS = new Set(["left", "right", "middle"]);
const ERROR_CODES = new Set(["unavailable", "cancelled", "timeout", "rejected", "helper_error", "screen_failed"]);
const REQUEST_ID = /^[A-Za-z0-9_-]{1,100}$/;
const CALL_ID = /^[A-Za-z0-9_.:-]{1,120}$/;
const MAX_COORD = 100_000;
const TOMBSTONE_TTL_MS = 60_000;

const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const codeOf = (error) => (error && typeof error.code === "string" && ERROR_CODES.has(error.code) ? error.code : "helper_error");
const messageOf = (error) => String(error && error.message ? error.message : error).replace(/\s+/g, " ").trim().slice(0, 240) || "pointer helper failed";

/**
 * @param {object} [options]
 * @param {NodeJS.Platform} [options.platform] process.platform in production; tests can force a platform.
 * @param {() => ({width:number,height:number,scaleFactor?:number})|Promise<{width:number,height:number,scaleFactor?:number}>} [options.screenInfo]
 *   physical size of the primary display (Electron screen DIP size * scaleFactor).
 * @param {() => any} [options.pointerFactory] creates the pointer helper lazily; defaults to the Windows SendInput helper.
 * @param {{register:(handler:()=>void)=>boolean, unregister:()=>void}} [options.escapeShortcut]
 *   registers/unregisters the global Escape capture while gestures are active (wraps Electron globalShortcut).
 * @param {(line:string)=>void} [options.log]
 */
export function createCuaFastInput({ platform = process.platform, screenInfo, pointerFactory, escapeShortcut, log = () => {} } = {}) {
  /** @type {Map<string, {callId:string, owner:any, cancelled:boolean, closed:boolean, active:boolean, held:Set<string>, cleanup?:any}>} */
  const calls = new Map();
  let pointer = null;
  /** How physical Escape is currently captured: "shortcut" | "hook" | null. */
  let escapeArmed = null;

  const getPointer = () => {
    if (!pointer) pointer = pointerFactory ? pointerFactory() : createNativePointerHelper({ platform, log });
    return pointer;
  };
  const hasActiveGesture = () => [...calls.values()].some((state) => state.active && !state.closed && !state.cancelled);

  const reply = (proc, requestId, payload) => {
    if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) return;
    try {
      proc.postMessage({ type: CUA_FAST_REPLY_TYPE, requestId, ...payload });
    } catch (error) {
      log(`reply failed: ${messageOf(error)}`);
    }
  };

  const scheduleCleanup = (callId, state) => {
    if (state.cleanup !== undefined) return;
    state.cleanup = setTimeout(() => {
      if (calls.get(callId) === state) calls.delete(callId);
    }, TOMBSTONE_TTL_MS);
    state.cleanup.unref?.();
  };

  const ensureState = (callId, proc) => {
    let state = calls.get(callId);
    if (!state) {
      state = { callId, owner: proc, cancelled: false, closed: false, active: false, held: new Set() };
      if (calls.size >= 512) {
        for (const [key, value] of calls) {
          if (value.closed || value.cancelled) { calls.delete(key); break; }
        }
      }
      calls.set(callId, state);
    }
    return state;
  };

  /** Lifts every button this call is currently holding. Stops at the first failure so the caller can report honestly. */
  const releaseHeld = async (state, target) => {
    if (!target || state.held.size === 0) return;
    for (const button of [...state.held]) {
      if (!state.held.has(button)) continue;
      await target.buttonUp(button);
      state.held.delete(button);
    }
  };

  /** Stops capturing Escape once no gesture is active; nothing stays registered while the bot is idle. */
  const disarmEscapeCapture = () => {
    const mode = escapeArmed;
    escapeArmed = null;
    if (mode === "shortcut") {
      try { escapeShortcut.unregister(); } catch (error) { log(`escape shortcut unregister failed: ${messageOf(error)}`); }
    } else if (mode === "hook") {
      try {
        const pending = pointer?.disarmEscape?.();
        if (pending && typeof pending.catch === "function") pending.catch((error) => log(`escape hook disarm failed: ${messageOf(error)}`));
      } catch (error) { log(`escape hook disarm failed: ${messageOf(error)}`); }
    }
    if (mode) log(`escape capture released mode=${mode}`);
  };

  const disarmEscapeIfIdle = () => {
    if (escapeArmed !== null && !hasActiveGesture()) disarmEscapeCapture();
  };

  /**
   * Installs physical Escape capture for the active gesture. Electron globalShortcut is preferred; when it refuses the
   * bare Escape key the pointer helper's low-level keyboard hook takes over (the hook filters LLKHF_INJECTED events).
   */
  const ensureEscapeCapture = async () => {
    if (escapeArmed !== null) return;
    if (escapeShortcut && typeof escapeShortcut.register === "function") {
      let registered = false;
      try { registered = escapeShortcut.register(() => triggerTakeover("escape")) === true; }
      catch (error) { log(`escape shortcut register failed: ${messageOf(error)}`); }
      if (registered) { escapeArmed = "shortcut"; return; }
      log("escape shortcut unavailable; falling back to the pointer helper keyboard hook");
    }
    let target;
    try { target = getPointer(); } catch (error) { log(`escape hook unavailable: ${messageOf(error)}`); return; }
    if (typeof target.armEscape !== "function") return;
    escapeArmed = "hook"; // provisional while arming, so concurrent first ops do not install twice
    try {
      await target.armEscape((reason) => triggerTakeover(typeof reason === "string" && reason ? reason : "escape"));
      if (!hasActiveGesture() && escapeArmed === "hook") disarmEscapeCapture();
    } catch (error) {
      if (escapeArmed === "hook") escapeArmed = null;
      log(`escape hook unavailable: ${messageOf(error)}`);
    }
  };

  /**
   * Physical takeover (Esc / hook): cancel every active gesture now. Held buttons are lifted, each owning server child is
   * told which call was taken over (so it stops immediately even between two moves), and pending replies become cancelled.
   */
  const triggerTakeover = (reason = "escape") => {
    const active = [...calls.values()].filter((state) => state.active && !state.closed && !state.cancelled);
    for (const state of active) {
      state.cancelled = true;
      state.active = false;
      scheduleCleanup(state.callId, state);
      try { state.owner?.postMessage?.({ type: CUA_FAST_MESSAGE_TYPES.takeover, callId: state.callId, reason }); }
      catch (error) { log(`takeover notice failed: ${messageOf(error)}`); }
      if (state.held.size > 0 && pointer) {
        void releaseHeld(state, pointer).catch((error) => log(`takeover release failed: ${messageOf(error)}`));
      }
    }
    if (active.length > 0) log(`takeover reason=${reason} calls=${active.length}`);
    disarmEscapeIfIdle();
  };

  const cancelCall = (callId, owner = null) => {
    if (!CALL_ID.test(callId)) return;
    const state = owner ? ensureState(callId, owner) : calls.get(callId);
    if (!state || state.closed) return;
    state.cancelled = true;
    state.active = false;
    scheduleCleanup(callId, state);
    if (state.held.size > 0 && pointer) {
      void releaseHeld(state, pointer).catch((error) => log(`cancel release failed: ${messageOf(error)}`));
    }
    disarmEscapeIfIdle();
  };

  const closeCall = (callId) => {
    if (!CALL_ID.test(callId)) return;
    const state = calls.get(callId);
    if (!state || state.closed) return;
    state.closed = true;
    state.cancelled = true;
    state.active = false;
    scheduleCleanup(callId, state);
    if (state.held.size > 0 && pointer) {
      void releaseHeld(state, pointer).catch((error) => log(`close release failed: ${messageOf(error)}`));
    }
    disarmEscapeIfIdle();
  };

  const handleScreen = async (proc, message) => {
    const requestId = message.requestId;
    if (platform !== "win32") { reply(proc, requestId, { ok: false, code: "unavailable", error: "动作快通道目前只支持 Windows 桌面；其他平台请改用 mengbot_operate" }); return; }
    if (typeof screenInfo !== "function") { reply(proc, requestId, { ok: false, code: "unavailable", error: "桌面主机没有提供屏幕信息" }); return; }
    try {
      const info = await screenInfo();
      const width = Math.round(Number(info?.width));
      const height = Math.round(Number(info?.height));
      if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) throw new Error("invalid primary display size");
      const scaleFactor = Number(info?.scaleFactor);
      reply(proc, requestId, { ok: true, result: { width, height, ...(Number.isFinite(scaleFactor) && scaleFactor > 0 ? { scaleFactor } : {}) } });
      // Start compiling the pointer helper now so the first stroke does not pay the whole Add-Type cost.
      try { getPointer().prewarm?.(); } catch (error) { log(`prewarm failed: ${messageOf(error)}`); }
    } catch (error) {
      reply(proc, requestId, { ok: false, code: "screen_failed", error: messageOf(error) });
    }
  };

  const handleInput = async (proc, message) => {
    const requestId = message.requestId;
    const callId = typeof message.callId === "string" && CALL_ID.test(message.callId) ? message.callId : null;
    const op = message.op;
    if (!callId) { reply(proc, requestId, { ok: false, code: "rejected", error: "invalid call id" }); return; }
    if (platform !== "win32") { reply(proc, requestId, { ok: false, code: "unavailable", error: "动作快通道目前只支持 Windows 桌面；其他平台请改用 mengbot_operate" }); return; }
    let state = calls.get(callId);
    if (state && (state.cancelled || state.closed)) {
      // Lifting buttons is always allowed, even after cancel/takeover/close: it is the idempotent safety cleanup the
      // executor performs in its finally block. Everything else on a cancelled call is refused.
      if (op === "release") {
        try {
          if (pointer) await releaseHeld(state, pointer);
          reply(proc, requestId, { ok: true, result: {} });
        } catch (error) {
          reply(proc, requestId, { ok: false, code: codeOf(error), error: messageOf(error) });
        }
        return;
      }
      reply(proc, requestId, { ok: false, code: "cancelled", error: "这次快通道调用已取消或已结束" });
      return;
    }
    if (typeof op !== "string" || !["move", "down", "up", "wheel", "release"].includes(op)) { reply(proc, requestId, { ok: false, code: "rejected", error: "unsupported pointer operation" }); return; }
    if (!state) state = ensureState(callId, proc);
    let target;
    try { target = getPointer(); } catch (error) { reply(proc, requestId, { ok: false, code: codeOf(error), error: messageOf(error) }); return; }
    state.active = true;
    await ensureEscapeCapture();
    if (state.cancelled || state.closed) { reply(proc, requestId, { ok: false, code: "cancelled", error: "用户接管或这次快通道调用已取消" }); return; }
    try {
      if (op === "move") {
        const x = message.x, y = message.y;
        if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) {
          reply(proc, requestId, { ok: false, code: "rejected", error: "invalid pointer coordinates" }); return;
        }
        await target.move(Math.round(x), Math.round(y));
      } else if (op === "down" || op === "up") {
        const button = message.button;
        if (typeof button !== "string" || !BUTTONS.has(button)) { reply(proc, requestId, { ok: false, code: "rejected", error: "invalid mouse button" }); return; }
        if (op === "down") {
          await target.buttonDown(button);
          state.held.add(button);
        } else {
          await target.buttonUp(button);
          state.held.delete(button);
        }
      } else if (op === "wheel") {
        const dx = message.dx, dy = message.dy;
        if (typeof dx !== "number" || typeof dy !== "number" || !Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) > 60 || Math.abs(dy) > 60) {
          reply(proc, requestId, { ok: false, code: "rejected", error: "invalid wheel amount" }); return;
        }
        await target.wheel(Math.round(dx), Math.round(dy));
      } else {
        await releaseHeld(state, target);
      }
      if (state.cancelled || state.closed) {
        // A cancel (or physical takeover) arrived while this primitive was in flight. Lift anything it just pressed.
        try { await releaseHeld(state, target); } catch (error) { log(`post-cancel release failed: ${messageOf(error)}`); }
        reply(proc, requestId, { ok: false, code: "cancelled", error: "用户接管或这次快通道调用已取消" });
        return;
      }
      reply(proc, requestId, { ok: true, result: {} });
    } catch (error) {
      if (state.cancelled || state.closed) {
        try { await releaseHeld(state, target); } catch { /* reported as cancelled below */ }
        reply(proc, requestId, { ok: false, code: "cancelled", error: "用户接管或这次快通道调用已取消" });
        return;
      }
      // The helper may have died and will be respawned by the next command without its hook: re-arm on the next op.
      if (escapeArmed === "hook") escapeArmed = null;
      reply(proc, requestId, { ok: false, code: codeOf(error), error: messageOf(error) });
    }
  };

  /**
   * Routes one message from the server child. Returns true when it belonged to the fast lane (and was consumed).
   * Unknown message types return false so existing parent-port traffic is untouched.
   */
  function receive(proc, raw) {
    if (!isRecord(raw) || typeof raw.type !== "string" || !raw.type.startsWith("mengbot:cua-fast")) return false;
    switch (raw.type) {
      case CUA_FAST_MESSAGE_TYPES.screen:
        if (typeof raw.requestId === "string" && REQUEST_ID.test(raw.requestId)) void handleScreen(proc, raw);
        return true;
      case CUA_FAST_MESSAGE_TYPES.input:
        void handleInput(proc, raw);
        return true;
      case CUA_FAST_MESSAGE_TYPES.cancel:
        if (typeof raw.callId === "string" && CALL_ID.test(raw.callId)) cancelCall(raw.callId, proc);
        return true;
      case CUA_FAST_MESSAGE_TYPES.close:
        if (typeof raw.callId === "string") closeCall(raw.callId);
        return true;
      default:
        return false;
    }
  }

  /** The server child owning `proc` exited or was replaced: cancel its calls and lift anything they held. */
  function rejectProcess(proc) {
    let cancelled = 0;
    for (const [callId, state] of calls) {
      if (state.owner !== proc || state.closed) continue;
      state.closed = true;
      state.cancelled = true;
      state.active = false;
      scheduleCleanup(callId, state);
      cancelled += 1;
      if (state.held.size > 0 && pointer) void releaseHeld(state, pointer).catch((error) => log(`process-exit release failed: ${messageOf(error)}`));
    }
    if (cancelled > 0) disarmEscapeIfIdle();
    return cancelled;
  }

  function dispose() {
    disarmEscapeCapture();
    for (const state of calls.values()) { state.cancelled = true; state.closed = true; state.active = false; if (state.cleanup) clearTimeout(state.cleanup); state.cleanup = undefined; }
    calls.clear();
    const current = pointer;
    pointer = null;
    try {
      const pendingRelease = current?.releaseAll?.();
      if (pendingRelease && typeof pendingRelease.catch === "function") pendingRelease.catch(() => {});
    } catch { /* helper exit below releases held buttons in its own finally */ }
    try { current?.dispose?.(); } catch { /* already gone */ }
  }

  return { receive, rejectProcess, dispose };
}
