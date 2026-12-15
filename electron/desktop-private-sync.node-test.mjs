// Behaviour of the acknowledged desktop-private-state handoff: a message posted into the spawn race may be lost,
// so the parent re-sends on the child's request and on the supervisor's ready callback until the child acknowledges.
import assert from "node:assert/strict";
import test from "node:test";

import {
  DESKTOP_PRIVATE_PHONE_KEY_KIND,
  DESKTOP_PRIVATE_PHONE_KEY_MESSAGE,
  DESKTOP_PRIVATE_SYNC_ACK,
  DESKTOP_PRIVATE_TOKEN_KIND,
  createDesktopPrivateSync,
  desktopPrivateSyncAckMessage,
  desktopPrivateSyncRequestMessage,
  isDesktopPrivateSyncRequest,
} from "../shared/runtime/desktop-private-sync.mjs";

const TOKEN = "A".repeat(43);
const COMPANION = "C".repeat(43);
const PHONE_KEY = { type: DESKTOP_PRIVATE_PHONE_KEY_MESSAGE, version: 1, keyId: "key-1", privateKey: { kty: "EC", crv: "P-256", x: "x", y: "y", d: "private" } };

function scheduler() {
  let next = 0;
  const tasks = new Map();
  return {
    setTimer(fn, ms) { const id = ++next; tasks.set(id, { fn, ms }); return { id, unref() {} }; },
    clearTimer(handle) { tasks.delete(handle.id); },
    delays() { return [...tasks.values()].map((task) => task.ms); },
    tick() {
      const [id, task] = tasks.entries().next().value ?? [];
      if (task === undefined) return false;
      tasks.delete(id);
      task.fn();
      return true;
    },
    get count() { return tasks.size; },
  };
}

// A stand-in for the utility-process child: until it attaches its receiver (`listening`), everything sent is dropped.
function childProcess(pid, { listening = false, drop = {} } = {}) {
  const droppedCounts = new Map(Object.entries(drop));
  const child = {
    proc: { pid },
    listening,
    applied: { token: undefined, companionToken: undefined, phoneKey: undefined },
    received: [],
    dropped: [],
    held: [],
    parentReceive: null,
    apply(message) {
      if (message.type === "mengbot:desktop-mutation-token") {
        assert.match(message.token, /^[A-Za-z0-9_-]{43}$/);
        assert.match(message.companionToken, /^[A-Za-z0-9_-]{43}$/);
        child.applied.token = message.token;
        child.applied.companionToken = message.companionToken;
        return [DESKTOP_PRIVATE_TOKEN_KIND, message.requestId];
      }
      if (message.type === DESKTOP_PRIVATE_PHONE_KEY_MESSAGE) {
        const { requestId: _requestId, ...key } = message;
        child.applied.phoneKey = key;
        return [DESKTOP_PRIVATE_PHONE_KEY_KIND, message.requestId];
      }
      return null;
    },
    receive(message) {
      if (!child.listening) { child.dropped.push(message); return; }
      const type = message.type;
      if ((droppedCounts.get(type) ?? 0) > 0) {
        droppedCounts.set(type, droppedCounts.get(type) - 1);
        child.dropped.push(message);
        return;
      }
      child.received.push(message);
      const acked = child.apply(message);
      if (!acked) return;
      const ack = desktopPrivateSyncAckMessage(acked[0], acked[1]);
      if (ack) child.parentReceive?.(child.proc, ack);
    },
  };
  return child;
}

function rig({ token = TOKEN, companion = COMPANION, phoneKey = PHONE_KEY, children = [] } = {}) {
  const timers = scheduler();
  let current = children[0]?.proc ?? null;
  let request = 0;
  const sent = [];
  const byProc = new Map(children.map((child) => [child.proc, child]));
  const sync = createDesktopPrivateSync({
    isCurrent: (proc) => proc === current,
    post(proc, message) {
      sent.push({ pid: proc.pid, message });
      byProc.get(proc)?.receive(message);
    },
    messages: () => [
      { kind: DESKTOP_PRIVATE_TOKEN_KIND, message: { type: "mengbot:desktop-mutation-token", token, companionToken: companion } },
      ...(phoneKey ? [{ kind: DESKTOP_PRIVATE_PHONE_KEY_KIND, message: phoneKey }] : []),
    ],
    retryDelaysMs: [150, 300, 600],
    newRequestId: () => `request-${++request}`,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  for (const child of children) child.parentReceive = sync.receive;
  return { sync, timers, sent, children, byProc, setCurrent: (proc) => { current = proc; }, token };
}

test("token posted at spawn is lost before the child's receiver exists; the ready handoff delivers it and is acknowledged", () => {
  const child = childProcess(101, { listening: false });
  const r = rig({ children: [child] });
  // Spawn: Electron delivers to the first listener only, so nothing reaches the server's receiver.
  assert.equal(r.sync.sync(child.proc), true);
  assert.equal(child.received.length, 0);
  assert.equal(child.dropped.length, 2, "the token and phone key posted during the spawn race were lost");
  assert.equal(child.applied.token, undefined);
  assert.deepEqual(r.timers.delays(), [150]);

  // The child is now serving and its receiver exists. Whatever happened to the spawn message, ready sends again.
  child.listening = true;
  assert.equal(r.sync.sync(child.proc), true);
  assert.equal(child.dropped.length, 2, "nothing from the fresh round is dropped");
  assert.equal(child.applied.token, r.token);
  assert.equal(child.applied.companionToken, COMPANION);
  assert.deepEqual(child.applied.phoneKey, PHONE_KEY);
  assert.equal(r.sync.pending(), null, "both parts acknowledged");
  assert.equal(r.timers.count, 0, "no retry remains after acknowledgement");
  const round = r.sent.filter(({ message }) => message.requestId === "request-2");
  assert.deepEqual(round.map(({ pid }) => pid), [101, 101]);
  assert.deepEqual(round.map(({ message }) => message.type).sort(), ["mengbot:desktop-mutation-token", DESKTOP_PRIVATE_PHONE_KEY_MESSAGE].sort());
  assert.deepEqual(r.sent.filter(({ message }) => message.requestId === "request-1").length, 2, "the lost round was not replayed after ready");
});

test("retries the same request until the child acknowledges, even when later deliveries are dropped", () => {
  const child = childProcess(202, { listening: true, drop: { "mengbot:desktop-mutation-token": 2 } });
  const r = rig({ children: [child] });
  r.sync.sync(child.proc);
  assert.equal(child.applied.token, undefined, "first token delivery lost");
  assert.deepEqual(child.applied.phoneKey, PHONE_KEY, "the phone key part was acknowledged");
  assert.deepEqual(r.sync.pending().awaiting, [DESKTOP_PRIVATE_TOKEN_KIND]);
  assert.deepEqual(r.timers.delays(), [150]);

  r.timers.tick();
  assert.equal(child.applied.token, undefined, "second token delivery lost");
  assert.deepEqual(r.sync.pending(), { ...r.sync.pending(), awaiting: [DESKTOP_PRIVATE_TOKEN_KIND], attempt: 1 });
  assert.deepEqual(r.timers.delays(), [300], "backoff advances only for the unanswered part");

  r.timers.tick();
  assert.equal(child.applied.token, TOKEN);
  assert.equal(child.applied.companionToken, COMPANION);
  assert.equal(r.sync.pending(), null);
  assert.equal(r.timers.count, 0);
  const tokenSends = r.sent.filter(({ message }) => message.type === "mengbot:desktop-mutation-token");
  assert.equal(tokenSends.length, 3);
  assert.ok(tokenSends.every(({ message }) => message.requestId === "request-1"), "retries belong to the same round");
  assert.equal(tokenSends.filter(({ pid }) => pid === 202).length, 3);
});

test("a replaced or stale child never receives the state and its acknowledgement cannot complete the current round", () => {
  const oldChild = childProcess(301, { listening: true });
  const newChild = childProcess(302, { listening: true });
  const r = rig({ children: [oldChild, newChild] });
  r.setCurrent(oldChild.proc);
  r.sync.sync(oldChild.proc);
  assert.equal(oldChild.applied.token, TOKEN);
  // The old child crashes; the replacement is current. A late acknowledgement naming the old round is ignored.
  r.setCurrent(newChild.proc);
  const stale = r.sync.receive(newChild.proc, { type: DESKTOP_PRIVATE_SYNC_ACK, requestId: "request-1", kind: DESKTOP_PRIVATE_TOKEN_KIND, applied: true });
  assert.equal(stale, true, "it is our acknowledgement type, so no other handler sees it");
  assert.equal(newChild.applied.token, undefined);
  r.sync.sync(newChild.proc);
  assert.equal(newChild.applied.token, TOKEN);
  assert.equal(r.sync.pending(), null);
  const before = r.sent.length;
  assert.equal(r.sync.sync(oldChild.proc), false, "the old child is no longer current");
  assert.equal(r.sent.length, before, "nothing is posted to a proc that is not current");
  assert.equal(r.sent.filter(({ pid }) => pid === 301).length, 2, "only its own round ever went to the old child");
});

test("an unacknowledged round keeps retrying; wrong pid, wrong request id, wrong kind and applied:false do not stop it", () => {
  const child = childProcess(401, { listening: true });
  const other = childProcess(402, { listening: true });
  const r = rig({ children: [child, other] });
  // The child applies but its acknowledgements are held back, as if the parent had not yet heard them.
  child.parentReceive = () => {};
  r.sync.sync(child.proc);
  assert.equal(child.applied.token, TOKEN);
  for (const delay of [150, 300, 600, 600]) {
    assert.deepEqual(r.timers.delays(), [delay]);
    assert.equal(r.timers.tick(), true);
  }
  const round = r.sync.pending();
  assert.deepEqual(round.awaiting.sort(), [DESKTOP_PRIVATE_PHONE_KEY_KIND, DESKTOP_PRIVATE_TOKEN_KIND].sort());
  assert.equal(round.attempt, 4);
  const sendsBefore = r.sent.length;
  const ignored = [
    { type: DESKTOP_PRIVATE_SYNC_ACK, requestId: round.requestId, kind: DESKTOP_PRIVATE_TOKEN_KIND, applied: true },
    { type: DESKTOP_PRIVATE_SYNC_ACK, requestId: "request-old", kind: DESKTOP_PRIVATE_TOKEN_KIND, applied: true },
    { type: DESKTOP_PRIVATE_SYNC_ACK, requestId: round.requestId, kind: "unknown", applied: true },
    { type: DESKTOP_PRIVATE_SYNC_ACK, requestId: round.requestId, kind: DESKTOP_PRIVATE_TOKEN_KIND, applied: false },
  ];
  r.sync.receive(other.proc, ignored[0]);
  r.sync.receive(child.proc, { data: ignored[1] });
  r.sync.receive(child.proc, ignored[2]);
  r.sync.receive(child.proc, ignored[3]);
  assert.equal(r.sync.pending().requestId, round.requestId, "none of those acknowledgements completes the round");
  assert.equal(r.sent.length, sendsBefore);
  assert.equal(other.received.length, 0, "the unrelated process was never sent a secret");
  // The real acknowledgement for this request id and kind is honoured (parentPort event shape also accepted).
  r.sync.receive(child.proc, { data: desktopPrivateSyncAckMessage(DESKTOP_PRIVATE_TOKEN_KIND, round.requestId) });
  assert.deepEqual(r.sync.pending().awaiting, [DESKTOP_PRIVATE_PHONE_KEY_KIND]);
  r.sync.receive(child.proc, { data: desktopPrivateSyncAckMessage(DESKTOP_PRIVATE_PHONE_KEY_KIND, round.requestId) });
  assert.equal(r.sync.pending(), null);
  assert.equal(r.timers.count, 0);
});

test("the child's request is recognised and an invalid acknowledgement carries no usable request id", () => {
  assert.equal(isDesktopPrivateSyncRequest(desktopPrivateSyncRequestMessage()), true);
  assert.equal(isDesktopPrivateSyncRequest({ data: desktopPrivateSyncRequestMessage() }), true);
  for (const other of [null, "x", [], {}, { type: "mengbot:desktop-mutation-token" }, { data: { type: "other" } }]) assert.equal(isDesktopPrivateSyncRequest(other), false);
  assert.deepEqual(desktopPrivateSyncAckMessage(DESKTOP_PRIVATE_TOKEN_KIND, "request-1"), { type: DESKTOP_PRIVATE_SYNC_ACK, requestId: "request-1", kind: DESKTOP_PRIVATE_TOKEN_KIND, applied: true });
  for (const bad of [undefined, null, "", "has space", "x".repeat(81), 7]) assert.equal(desktopPrivateSyncAckMessage(DESKTOP_PRIVATE_TOKEN_KIND, bad), null);
});
