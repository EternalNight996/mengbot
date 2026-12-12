import { describe, expect, it } from "vitest";

import type { MonitorEntry, MonitorState } from "./monitor-center";
import { entriesAtSample, pushSample, sampleAt, sampleIfDue, TIMELINE_MAX, TIMELINE_STEP_MS } from "./monitor-timeline";

const entry = (botId: string, state: MonitorState): MonitorEntry =>
  ({ botId, name: botId.toUpperCase(), state, threadId: "t-" + botId, since: null, heldMs: 0 });

describe("the board's history", () => {
  it("takes one sample per step, whatever the rail's render rate", () => {
    const entries = [entry("ada", "busy")];
    let buffer = sampleIfDue([], entries, 1_000);
    expect(buffer).toHaveLength(1);
    buffer = sampleIfDue(buffer, entries, 1_000 + TIMELINE_STEP_MS - 1);
    expect(buffer).toHaveLength(1);
    buffer = sampleIfDue(buffer, entries, 1_000 + TIMELINE_STEP_MS);
    expect(buffer).toHaveLength(2);
  });

  it("keeps the newest samples and drops the oldest", () => {
    let buffer: ReturnType<typeof pushSample> = [];
    for (let i = 0; i < TIMELINE_MAX + 5; i += 1) buffer = pushSample(buffer, { at: i * 1_000, entries: [] });
    expect(buffer).toHaveLength(TIMELINE_MAX);
    expect(buffer[0]!.at).toBe(5_000);
  });

  it("finds the sample that was current at a moment", () => {
    const buffer = [0, 30_000, 60_000].map((at) => ({ at, entries: [{ botId: "ada", state: "idle" as MonitorState }] }));
    expect(sampleAt(buffer, 45_000)?.at).toBe(30_000);
    expect(sampleAt(buffer, 60_000)?.at).toBe(60_000);
    expect(sampleAt(buffer, 10)?.at).toBe(0);
    // Nothing to show before the history starts.
    expect(sampleAt(buffer.slice(1), 10)).toBeNull();
  });

  it("reads the board as it stood, in the live order, with missing agents offline", () => {
    const live = [entry("ada", "busy"), entry("lin", "waiting"), entry("new", "busy")];
    const sample = { at: 1, entries: [{ botId: "ada", state: "idle" as MonitorState }, { botId: "lin", state: "failed" as MonitorState }] };
    const then = entriesAtSample(live, sample);
    expect(then.map((row) => [row.botId, row.state])).toEqual([["ada", "idle"], ["lin", "failed"], ["new", "offline"]]);
    expect(entriesAtSample(live, null)).toEqual([]);
  });
});
