import { describe, expect, it } from "vitest";
import { liveAnswerFor, waitForLiveAnswer, type LiveAnswerMessage } from "./live-answer.ts";

type Change = { type: string; threadId: string };

class FakeStore {
  readonly threads = new Map<string, LiveAnswerMessage[]>();
  readonly listeners = new Set<(change: Change) => void>();
  messagesFor(threadId: string): readonly LiveAnswerMessage[] { return this.threads.get(threadId) ?? []; }
  onChange(listener: (change: Change) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  append(threadId: string, message: LiveAnswerMessage): void {
    const rows = this.threads.get(threadId) ?? [];
    rows.push(message);
    this.threads.set(threadId, rows);
    for (const listener of [...this.listeners]) listener({ type: "message", threadId });
  }
  patch(threadId: string, id: string, patch: Partial<LiveAnswerMessage>): void {
    const rows = this.threads.get(threadId) ?? [];
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) rows[index] = { ...rows[index]!, ...patch };
    for (const listener of [...this.listeners]) listener({ type: "message.patch", threadId });
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const tick = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

describe("live answer waiter", () => {
  it("wakes on the store's message change in the same tick instead of waiting for the 500 ms poll", async () => {
    const store = new FakeStore();
    const started = Date.now();
    const answer = waitForLiveAnswer(store, { threadId: "t1", requestMessageId: "u1", timeoutMs: 2_000 });
    expect(store.listeners.size).toBe(1);
    await pause(15);
    store.append("t1", { id: "n1", role: "bot", kind: "activity", text: "正在画" });
    store.append("t-other", { id: "x1", role: "bot", kind: "text", text: "别的会话", turnTerminal: true, requestMessageId: "u1" });
    store.append("t1", { id: "a1", role: "bot", kind: "text", text: "画好了，是一只橘猫。", turnTerminal: false, requestMessageId: "u1" });
    await tick();
    let settled = false; void answer.then(() => { settled = true; });
    await tick();
    expect(settled, "a progress note is not the terminal answer").toBe(false);
    await pause(5);
    store.patch("t1", "a1", { turnTerminal: true });
    await expect(answer).resolves.toBe("画好了，是一只橘猫。");
    // The wake-up follows the patch immediately: far below the old 500 ms poll, even including the pauses above.
    expect(Date.now() - started).toBeLessThan(150);
    expect(store.listeners.size, "the change subscription is released").toBe(0);
  });

  it("follows a queued request: waits for its user row carrying the queue id, then for that row's terminal answer", async () => {
    const store = new FakeStore();
    const answer = waitForLiveAnswer(store, { threadId: "t1", queueId: "q1", timeoutMs: 2_000 });
    let value: string | null | undefined;
    void answer.then((text) => { value = text; });
    await pause(5);
    store.append("t1", { id: "u9", role: "user", kind: "text", text: "排队中的请求", queueId: "q1" });
    store.append("t1", { id: "b1", role: "bot", kind: "text", text: "处理中" });
    await tick();
    expect(value).toBeUndefined();
    expect(store.listeners.size).toBe(1);
    store.patch("t1", "b1", { turnTerminal: true, requestMessageId: "u9" });
    await expect(answer).resolves.toBe("处理中");
    expect(store.listeners.size).toBe(0);
  });

  it("returns an answer that was already stored without needing a change event", async () => {
    const store = new FakeStore();
    store.append("t1", { id: "u1", role: "user", kind: "text", text: "画一只猫" });
    store.append("t1", { id: "b1", role: "bot", kind: "text", text: "好了", turnTerminal: true, requestMessageId: "u1" });
    await expect(waitForLiveAnswer(store, { threadId: "t1", requestMessageId: "u1", timeoutMs: 1_000 })).resolves.toBe("好了");
    expect(store.listeners.size).toBe(0);
  });

  it("ignores other requests and kinds, then times out cleanly and releases its subscription", async () => {
    const store = new FakeStore();
    const answer = waitForLiveAnswer(store, { threadId: "t1", requestMessageId: "u1", timeoutMs: 30 });
    store.append("t1", { id: "b1", role: "bot", kind: "text", text: "给 u2 的", turnTerminal: true, requestMessageId: "u2" });
    store.append("t1", { id: "b2", role: "bot", kind: "activity", text: "终端样式但只是活动", turnTerminal: true, requestMessageId: "u1" });
    store.append("t1", { id: "b3", role: "bot", kind: "text", text: "   ", turnTerminal: true, requestMessageId: "u1" });
    await expect(answer).resolves.toBeNull();
    expect(store.listeners.size).toBe(0);
    expect(liveAnswerFor(store.messagesFor("t1"), "u1")).toBeUndefined();
  });

  it("falls back to polling a store that has no change events", async () => {
    const rows: LiveAnswerMessage[] = [{ id: "u1", role: "user", kind: "text", text: "画一只猫" }];
    const store = { messagesFor: () => rows };
    const answer = waitForLiveAnswer(store, { threadId: "t1", requestMessageId: "u1", timeoutMs: 400, pollMs: 10 });
    await pause(25);
    rows.push({ id: "b1", role: "bot", kind: "text", text: "好了", turnTerminal: true, requestMessageId: "u1" });
    await expect(answer).resolves.toBe("好了");
  });
});
