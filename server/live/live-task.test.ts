import { afterEach, describe, expect, it, vi } from "vitest";
import type { LiveTaskEvent } from "../../shared/live-feedback.ts";
import { createLiveTaskTracker } from "./live-task.ts";

afterEach(() => { vi.useRealTimers(); });

function setup(overrides: Partial<Parameters<typeof createLiveTaskTracker>[0]> = {}) {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  const events: LiveTaskEvent[] = [];
  const hard: number[] = [];
  const tracker = createLiveTaskTracker({
    id: "op-1", seq: 1, startedAt: Date.now(), softTimeoutMs: 30_000, patienceMs: 120_000, heartbeatMs: 4_000,
    initial: { stage: "thinking", step: "think" }, requestAck: true,
    emit: (event) => events.push(event), onHardTimeout: (ms) => hard.push(ms), now: () => Date.now(), ...overrides,
  });
  return { tracker, events, hard };
}

describe("live task tracker", () => {
  it("starts with one acknowledgment request, reports stage changes at once and keeps a calm heartbeat", () => {
    const { tracker, events } = setup();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: "task", id: "op-1", seq: 1, phase: "running", stage: "thinking", step: "think", ack: true, canCancel: true });
    expect(tracker.progress({ stage: "queued", step: "queue" })).toBe(true);
    expect(tracker.progress({ stage: "queued", step: "queue" })).toBe(false);
    expect(tracker.progress({ stage: "acting", step: "screen" })).toBe(true);
    expect(events.map((event) => [event.stage, event.step, event.ack === true])).toEqual([
      ["thinking", "think", true], ["queued", "queue", false], ["acting", "screen", false],
    ]);
    vi.advanceTimersByTime(3_999);
    expect(events).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(events).toHaveLength(4);
    expect(events[3]).toMatchObject({ phase: "running", stage: "acting", step: "screen", heartbeat: true, elapsedMs: 4_000 });
    tracker.finish("completed");
    vi.advanceTimersByTime(60_000);
    expect(events.at(-1)).toMatchObject({ phase: "completed" });
    expect(events.at(-1)?.canCancel).toBeUndefined();
    expect(events.at(-1)?.canWait).toBeUndefined();
    expect(events).toHaveLength(5);
  });

  it("shows slow at the soft timeout without failing, then times out at patience and can still deliver a late completion", () => {
    const { tracker, events, hard } = setup();
    vi.advanceTimersByTime(30_000);
    expect(tracker.phase).toBe("slow");
    expect(events.at(-1)).toMatchObject({ phase: "slow", stage: "thinking", canWait: true, canCancel: true });
    expect(hard).toEqual([]);
    vi.advanceTimersByTime(90_000);
    expect(tracker.phase).toBe("timed_out");
    expect(hard).toEqual([120_000]);
    expect(events.at(-1)).toMatchObject({ phase: "timed_out", canWait: true, canCancel: true, elapsedMs: 120_000 });
    expect(tracker.finish("completed")).toBe(false);
    expect(tracker.late("已经存进聊天的结果")).toBe(true);
    expect(events.at(-1)).toMatchObject({ phase: "late_completed", answer: "已经存进聊天的结果" });
    expect(tracker.late("重复")).toBe(false);
    expect(tracker.progress({ stage: "acting", step: "screen" })).toBe(false);
  });

  it("lets the person keep waiting: extends patience, clears slow and re-arms the deadline", () => {
    const { tracker, events, hard } = setup();
    vi.advanceTimersByTime(31_000);
    expect(tracker.phase).toBe("slow");
    expect(tracker.extend(60_000)).toBe(true);
    expect(tracker.phase).toBe("running");
    expect(events.at(-1)).toMatchObject({ phase: "running", extended: true, stage: "thinking" });
    vi.advanceTimersByTime(59_999);
    expect(hard).toEqual([]);
    vi.advanceTimersByTime(1);
    // The callback reports elapsed time since the task started (31 s before the extension + 60 s of new patience).
    expect(hard).toEqual([91_000]);
    expect(events.at(-1)?.phase).toBe("timed_out");
  });

  it("cancels a running task immediately and sends nothing after dispose", () => {
    const { tracker, events } = setup();
    expect(tracker.finish("cancelled")).toBe(true);
    expect(events.at(-1)).toMatchObject({ phase: "cancelled" });
    expect(events.at(-1)?.canCancel).toBeUndefined();
    const count = events.length;
    vi.advanceTimersByTime(200_000);
    expect(events).toHaveLength(count);
    expect(tracker.finish("cancelled")).toBe(false);
    expect(tracker.progress({ stage: "acting", step: "screen" })).toBe(false);

    const second = setup();
    second.tracker.dispose();
    const disposed = second.events.length;
    vi.advanceTimersByTime(200_000);
    expect(second.events).toHaveLength(disposed);
    expect(second.hard).toEqual([]);
    expect(second.tracker.late("ignored")).toBe(false);
  });

  it("stops heartbeats and running updates while muted, reports the latest state once on resume, and still emits terminal states", () => {
    const { tracker, events } = setup();
    tracker.pause();
    const before = events.length;
    expect(tracker.progress({ stage: "acting", step: "screen" })).toBe(true); // stage is remembered silently
    vi.advanceTimersByTime(8_000);
    expect(events).toHaveLength(before); // no heartbeats and no running update while muted
    tracker.resume();
    expect(events.at(-1)).toMatchObject({ phase: "running", stage: "acting", step: "screen" });
    expect(events.at(-1)?.heartbeat).toBeUndefined();
    tracker.pause();
    vi.advanceTimersByTime(30_000); // soft timeout passes while muted
    const mutedCount = events.length;
    vi.advanceTimersByTime(50_000);
    expect(events).toHaveLength(mutedCount);
    tracker.resume();
    expect(events.at(-1)).toMatchObject({ phase: "slow", stage: "acting", step: "screen" });
    tracker.pause();
    tracker.finish("failed");
    expect(events.at(-1)?.phase).toBe("failed");
  });
});
