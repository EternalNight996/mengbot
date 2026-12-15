// Electron main <-> its own utility-process server: private capabilities are only ever sent over the child's
// parentPort, never argv, env, files or logs. The port begins delivering with its first listener, and the server's
// modules install other listeners while they load, so a single postMessage at spawn can be delivered before the
// server's receiver exists. This protocol makes the handoff acknowledged: the child asks again once its receiver is
// installed, the parent sends the current private state on spawn/ready/request, and retries until the child confirms
// it applied each part. Acknowledgements carry only the request id and the part's kind, never a secret.
import { randomBytes } from "node:crypto";

export const DESKTOP_PRIVATE_SYNC_REQUEST = "mengbot:desktop-private-sync-request";
export const DESKTOP_PRIVATE_SYNC_ACK = "mengbot:desktop-private-sync-ack";
export const DESKTOP_PRIVATE_TOKEN_KIND = "desktop-token";
export const DESKTOP_PRIVATE_PHONE_KEY_KIND = "phone-secret-key";
export const DESKTOP_PRIVATE_PHONE_KEY_MESSAGE = "mengbot:phone-secret-key";
const REQUEST_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** @param {unknown} raw A parent-port event (`{ data }`) or a plain message. */
function messageOf(raw) {
  if (!raw || typeof raw !== "object") return null;
  const event = /** @type {{ data?: unknown }} */ (raw);
  const message = event.data !== undefined ? event.data : raw;
  return message && typeof message === "object" && !Array.isArray(message) ? /** @type {Record<string, unknown>} */ (message) : null;
}

/** The child's receiver is installed: ask the parent for the private state it holds. */
export function desktopPrivateSyncRequestMessage() {
  return { type: DESKTOP_PRIVATE_SYNC_REQUEST };
}

/** @param {unknown} raw */
export function isDesktopPrivateSyncRequest(raw) {
  return messageOf(raw)?.type === DESKTOP_PRIVATE_SYNC_REQUEST;
}

/**
 * The child applied one requested part. `null` when the request id is unusable, so no acknowledgement is sent.
 * @param {string} kind
 * @param {unknown} requestId
 */
export function desktopPrivateSyncAckMessage(kind, requestId) {
  if (typeof kind !== "string" || !kind || typeof requestId !== "string" || !REQUEST_ID.test(requestId)) return null;
  return { type: DESKTOP_PRIVATE_SYNC_ACK, requestId, kind, applied: true };
}

/**
 * Parent-side reliable delivery of the spawn-only private state to the one current server child.
 * @param {object} deps
 * @param {(proc: any) => boolean} deps.isCurrent Whether `proc` is still the supervisor's current child.
 * @param {(proc: any, message: Record<string, unknown>) => void} deps.post Sends one message to exactly that child.
 * @param {() => Array<{ kind: string, message: Record<string, unknown> }>} deps.messages The current private state parts.
 * @param {(line: string) => void} [deps.log] Receives status lines without any secret value.
 * @param {number[]} [deps.retryDelaysMs] Delay before each retry; the last value repeats until acknowledged.
 * @param {() => string} [deps.newRequestId]
 * @param {(fn: () => void, ms: number) => any} [deps.setTimer]
 * @param {(handle: any) => void} [deps.clearTimer]
 */
export function createDesktopPrivateSync({
  isCurrent,
  post,
  messages,
  log = () => {},
  retryDelaysMs = [150, 300, 600, 1200, 2000],
  newRequestId = () => randomBytes(16).toString("base64url"),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (handle) => clearTimeout(handle),
}) {
  /** @type {null | { proc: any, requestId: string, payloads: Array<{ kind: string, message: Record<string, unknown> }>, awaiting: Set<string>, attempt: number, timer: any }} */
  let pending = null;

  function stop() {
    if (pending && pending.timer !== null && pending.timer !== undefined) clearTimer(pending.timer);
    pending = null;
  }

  function transmit(round) {
    if (!isCurrent(round.proc)) return false;
    for (const payload of round.payloads) {
      try {
        post(round.proc, { ...payload.message, requestId: round.requestId });
      } catch (error) {
        log(`desktop private state send failed: ${error?.message ?? error}`);
      }
    }
    return true;
  }

  function schedule(round) {
    if (pending !== round) return;
    if (retryDelaysMs.length === 0) return;
    const delay = retryDelaysMs[Math.min(round.attempt, retryDelaysMs.length - 1)];
    round.timer = setTimer(() => {
      round.timer = null;
      if (pending !== round) return;
      if (!isCurrent(round.proc)) {
        pending = null;
        return;
      }
      round.attempt += 1;
      if (!transmit(round)) {
        pending = null;
        return;
      }
      schedule(round);
    }, delay);
    round.timer?.unref?.();
  }

  /**
   * Start (or restart) a delivery round to `proc`. Only the supervisor's current child is ever sent anything;
   * each call takes a fresh request id, so an acknowledgement for an older round cannot complete this one.
   * @param {any} proc
   * @returns {boolean}
   */
  function sync(proc) {
    if (!isCurrent(proc)) return false;
    const payloads = messages().filter((part) => part && typeof part.kind === "string" && part.kind.length > 0 && part.message && typeof part.message === "object");
    stop();
    if (payloads.length === 0) return false;
    const round = { proc, requestId: newRequestId(), payloads, awaiting: new Set(payloads.map((part) => part.kind)), attempt: 0, timer: null };
    pending = round;
    if (!transmit(round)) {
      pending = null;
      return false;
    }
    schedule(round);
    return true;
  }

  /**
   * Handle one message from `proc`. Only an acknowledgement from the current child for the pending request id
   * and a part this round asked for counts. Returns true when the message was an acknowledgement of ours.
   */
  function receive(proc, raw) {
    const message = messageOf(raw);
    if (!message || message.type !== DESKTOP_PRIVATE_SYNC_ACK) return false;
    if (!pending || pending.proc !== proc || !isCurrent(proc)) return true;
    if (message.requestId !== pending.requestId || message.applied !== true) return true;
    if (typeof message.kind !== "string" || !pending.awaiting.delete(message.kind)) return true;
    if (pending.awaiting.size > 0) return true;
    const done = pending;
    stop();
    log(`desktop private state acknowledged pid=${done.proc?.pid ?? "unknown"}`);
    return true;
  }

  return { sync, receive, cancel: stop, pending: () => (pending ? { proc: pending.proc, requestId: pending.requestId, awaiting: [...pending.awaiting], attempt: pending.attempt } : null) };
}
