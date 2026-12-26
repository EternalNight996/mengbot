// Integration-style simulation of the real spoken-delegate flow without booting the server:
// busy turn -> acceptDirectSend-style receipt (steer / queue / queue-fallback) -> store rows -> voice answer.
import { describe, expect, it } from "vitest";
import { liveCallFollowUp, type LiveCallFollowUp } from "../../shared/live-call-wire.ts";
import {
  planLiveReceipt, terminalReplyIds, waitForLiveReceipt, type LiveAnswerMessage, type LiveSendReceipt,
} from "./live-answer.ts";

class FakeStore {
  readonly threads = new Map<string, LiveAnswerMessage[]>();
  readonly listeners = new Set<(change: { type: string; threadId: string }) => void>();
  messagesFor(threadId: string): readonly LiveAnswerMessage[] { return this.threads.get(threadId) ?? []; }
  onChange(listener: (change: { type: string; threadId: string }) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  append(threadId: string, message: LiveAnswerMessage): LiveAnswerMessage {
    const rows = this.threads.get(threadId) ?? [];
    const full = { at: Date.now(), ...message };
    rows.push(full);
    this.threads.set(threadId, rows);
    for (const listener of [...this.listeners]) listener({ type: "message", threadId });
    return full;
  }
  patch(threadId: string, id: string, patch: Partial<LiveAnswerMessage>): void {
    const rows = this.threads.get(threadId) ?? [];
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) rows[index] = { ...rows[index]!, ...patch };
    for (const listener of [...this.listeners]) listener({ type: "message.patch", threadId });
  }
}

/** Mirrors acceptDirectSend's busy branch for one spoken message: steer when allowed, otherwise queue (also the fallback). */
function acceptSpoken(store: FakeStore, threadId: string, text: string, opts: { followUp: LiveCallFollowUp; engineCanSteer: boolean; queueSeq: { next: number } }): LiveSendReceipt {
  if (opts.followUp === "steer" && opts.engineCanSteer) {
    const row = store.append(threadId, { id: `steer-${opts.queueSeq.next++}`, role: "user", kind: "text", text, steered: true, sendId: "live-1", via: "call" });
    return { ok: true, steered: true, threadId, message: row };
  }
  return { ok: true, queued: true, queueId: `q-${opts.queueSeq.next++}`, threadId };
}

async function tick(): Promise<void> { for (let i = 0; i < 4; i += 1) await Promise.resolve(); }

describe("spoken live-call follow-ups while the bot is busy", () => {
  it("defaults to steer: a busy steer-capable engine folds the message into the running turn and returns that turn's final reply", async () => {
    const store = new FakeStore();
    // An older finished exchange and the currently running turn.
    store.append("t1", { id: "u-old", role: "user", kind: "text", text: "earlier" });
    store.append("t1", { id: "b-old", role: "bot", kind: "text", text: "earlier final", turnTerminal: true, requestMessageId: "u-old" });
    store.append("t1", { id: "u1", role: "user", kind: "text", text: "start drawing the cat" });
    store.append("t1", { id: "b1", role: "bot", kind: "text", text: "drawing…", requestMessageId: "u1" });
    store.append("t1", { id: "a1", role: "bot", kind: "activity", requestMessageId: "u1", tool: { name: "computer_click" } });
    const baseline = terminalReplyIds(store.messagesFor("t1"));
    expect(baseline).toEqual(["b-old"]);

    const followUp = liveCallFollowUp(undefined); // no config field: default
    expect(followUp).toBe("steer");
    const receipt = acceptSpoken(store, "t1", "make it orange too", { followUp, engineCanSteer: true, queueSeq: { next: 1 } });
    expect(receipt).toMatchObject({ ok: true, steered: true, message: { steered: true, text: "make it orange too" } });
    const plan = planLiveReceipt(receipt, baseline, "u1");
    expect(plan.mode).toBe("steered");
    expect(plan.waitForSteered).toMatchObject({ steerMessageId: "steer-1", turnRequestMessageId: "u1" });

    const answer = waitForLiveReceipt(store, receipt, { threadId: "t1", timeoutMs: 2_000, terminalBaselineIds: baseline, turnRequestMessageId: "u1" });
    let settled = false;
    void answer.then(() => { settled = true; });
    await tick();
    expect(settled, "the older final and the running partial text are not answers").toBe(false);
    store.patch("t1", "a1", { tool: { name: "computer_click", ok: true } });
    store.patch("t1", "b1", { text: "Drew an orange cat, as requested.", turnTerminal: true });
    await expect(answer).resolves.toBe("Drew an orange cat, as requested.");
    expect(store.messagesFor("t1").filter((row) => row.steered === true)).toHaveLength(1);
    expect(store.listeners.size).toBe(0);
  });

  it("explicit queue keeps the old behavior even on a steer-capable engine: waits for the queued row and its own fresh-turn reply", async () => {
    const store = new FakeStore();
    store.append("t1", { id: "u1", role: "user", kind: "text", text: "long running request" });
    const baseline = terminalReplyIds(store.messagesFor("t1"));
    const followUp = liveCallFollowUp("queue");
    expect(followUp).toBe("queue");
    const receipt = acceptSpoken(store, "t1", "do this next", { followUp, engineCanSteer: true, queueSeq: { next: 1 } });
    expect(receipt).toMatchObject({ ok: true, queued: true, queueId: "q-1" });
    expect(store.messagesFor("t1").some((row) => row.steered === true)).toBe(false);
    const plan = planLiveReceipt(receipt, baseline, "u1");
    expect(plan).toEqual({ mode: "queued", queueId: "q-1" });

    let settled = false;
    const answer = waitForLiveReceipt(store, receipt, { threadId: "t1", timeoutMs: 2_000, terminalBaselineIds: baseline, turnRequestMessageId: "u1" });
    void answer.then(() => { settled = true; });
    await tick();
    expect(settled).toBe(false);
    // The old turn finishes first: its reply belongs to u1 and must not satisfy the queued message.
    store.append("t1", { id: "b1", role: "bot", kind: "text", text: "old turn done", turnTerminal: true, requestMessageId: "u1" });
    await tick();
    expect(settled).toBe(false);
    // The queued message starts its own turn later: a user row carrying the queue id, then its terminal reply.
    store.append("t1", { id: "u2", role: "user", kind: "text", text: "do this next", queueId: "q-1" });
    store.append("t1", { id: "a2", role: "bot", kind: "activity", requestMessageId: "u2", tool: { name: "read_file" } });
    store.append("t1", { id: "b2", role: "bot", kind: "text", text: "Finished the queued task.", turnTerminal: true, requestMessageId: "u2" });
    await expect(answer).resolves.toBe("Finished the queued task.");
    expect(settled).toBe(true);
  });

  it("falls back to queue when the engine cannot steer, with the default still set to steer, without losing the message", async () => {
    const store = new FakeStore();
    store.append("t1", { id: "u1", role: "user", kind: "text", text: "busy on an engine without steer" });
    const baseline = terminalReplyIds(store.messagesFor("t1"));
    const receipt = acceptSpoken(store, "t1", "also remember this", { followUp: liveCallFollowUp(undefined), engineCanSteer: false, queueSeq: { next: 1 } });
    expect(receipt).toMatchObject({ ok: true, queued: true, queueId: "q-1" });
    expect(store.messagesFor("t1").filter((row) => row.role === "user")).toHaveLength(1); // no steered row; it is waiting in the queue
    let settled = false;
    const answer = waitForLiveReceipt(store, receipt, { threadId: "t1", timeoutMs: 2_000, terminalBaselineIds: baseline, turnRequestMessageId: "u1" });
    void answer.then(() => { settled = true; });
    await tick();
    expect(settled).toBe(false);
    store.append("t1", { id: "u2", role: "user", kind: "text", text: "also remember this", queueId: "q-1" });
    await tick();
    expect(settled).toBe(false);
    store.append("t1", { id: "b2", role: "bot", kind: "text", text: "Noted after the busy turn.", turnTerminal: true, requestMessageId: "u2" });
    await expect(answer).resolves.toBe("Noted after the busy turn.");
    // Exactly one copy of the spoken message exists in the chat (the queued row), so nothing was dropped or duplicated.
    expect(store.messagesFor("t1").filter((row) => row.text === "also remember this")).toHaveLength(1);
  });

  it("keeps timeout and cancellation working on the steered plan", async () => {
    const store = new FakeStore();
    store.append("t1", { id: "u1", role: "user", kind: "text", text: "busy" });
    const receipt = acceptSpoken(store, "t1", "follow-up", { followUp: "steer", engineCanSteer: true, queueSeq: { next: 1 } });
    const controller = new AbortController();
    const waiting = waitForLiveReceipt(store, receipt, { threadId: "t1", timeoutMs: 5_000, terminalBaselineIds: [], turnRequestMessageId: "u1", signal: controller.signal });
    await tick();
    expect(store.listeners.size).toBe(1);
    controller.abort("user-cancel");
    await expect(waiting).resolves.toBeNull();
    expect(store.listeners.size).toBe(0);
    await expect(waitForLiveReceipt(store, receipt, { threadId: "t1", timeoutMs: 20, pollMs: 10, terminalBaselineIds: [], turnRequestMessageId: "u1" })).resolves.toBeNull();
  });

  it("stops waiting when the call ends but leaves the background answer in the chat", async () => {
    const store = new FakeStore();
    store.append("t1", { id: "u1", role: "user", kind: "text", text: "busy request" });
    const receipt = acceptSpoken(store, "t1", "long follow-up", { followUp: "steer", engineCanSteer: true, queueSeq: { next: 1 } });
    const controller = new AbortController();
    const waiting = waitForLiveReceipt(store, receipt, { threadId: "t1", timeoutMs: 6 * 60_000, terminalBaselineIds: [], turnRequestMessageId: "u1", signal: controller.signal });
    await tick();
    // Hang-up aborts only the bridge wait ("call-ended"); the bot turn is not interrupted and its answer still lands.
    controller.abort("call-ended");
    await expect(waiting).resolves.toBeNull();
    expect(store.listeners.size).toBe(0);
    store.append("t1", { id: "b1", role: "bot", kind: "text", text: "Background work finished and is saved in chat.", turnTerminal: true, requestMessageId: "u1" });
    expect(store.messagesFor("t1").find((row) => row.id === "b1")).toMatchObject({ text: "Background work finished and is saved in chat.", turnTerminal: true });
  });
});
