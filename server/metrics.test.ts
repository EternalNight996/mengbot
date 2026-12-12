import { afterEach, describe, expect, it } from "vitest";

import { metricsSnapshot, recordTurnMetric, resetTurnMetrics } from "./metrics.ts";

afterEach(() => resetTurnMetrics());

let clock = 0;
const turn = (over: Partial<Parameters<typeof recordTurnMetric>[0]> = {}) =>
  ({ at: (clock += 1) * 1_000, threadId: "t1", ok: true, attempts: 1, toolCalls: 3, commands: 1, errors: 0, ...over });

describe("turn metrics", () => {
  it("counts turns, failures, tool work and the attempts a work item sat on", () => {
    recordTurnMetric(turn());
    recordTurnMetric(turn({ ok: false, attempts: 3, toolCalls: 200, errors: 2 }));
    const snapshot = metricsSnapshot();
    expect(snapshot.turns).toBe(2);
    expect(snapshot.failures).toBe(1);
    expect(snapshot.toolCalls).toBe(203);
    expect(snapshot.maxAttempts).toBe(3);
    expect(snapshot.recent).toHaveLength(2);
  });

  it("counts the acceptance verdict per turn, and leaves it out when the item declared none", () => {
    recordTurnMetric(turn({ acceptance: "pass" }));
    recordTurnMetric(turn({ acceptance: "fail", ok: false }));
    recordTurnMetric(turn({ acceptance: "pending" }));
    recordTurnMetric(turn());
    const snapshot = metricsSnapshot();
    expect([snapshot.acceptancePass, snapshot.acceptanceFail, snapshot.acceptancePending]).toEqual([1, 1, 1]);
  });

  it("adds up the tokens the engine reported and counts the turns that delivered a spent budget", () => {
    recordTurnMetric(turn({ usage: { input: 4_500_000, output: 11_000 }, delivered: true }));
    recordTurnMetric(turn({ usage: { input: 500, output: 40 } }));
    recordTurnMetric(turn());
    const snapshot = metricsSnapshot();
    expect(snapshot.tokensIn).toBe(4_500_500);
    expect(snapshot.tokensOut).toBe(11_040);
    expect(snapshot.deliveries).toBe(1);
  });

  it("counts one turn once even when two settle paths report it milliseconds apart", () => {
    // The early-completion path settles without usage; the event fold then settles the same turn with it.
    recordTurnMetric(turn({ at: 1_000, toolCalls: 4, ok: false }));
    recordTurnMetric(turn({ at: 1_002, toolCalls: 4, ok: false, usage: { input: 85_799, output: 1_753 } }));
    const snapshot = metricsSnapshot();
    expect(snapshot.turns).toBe(1);
    expect(snapshot.failures).toBe(1);
    expect(snapshot.tokensIn).toBe(85_799);
    expect(snapshot.recent).toHaveLength(1);
    expect(snapshot.recent[0]!.usage).toEqual({ input: 85_799, output: 1_753 });
  });

  it("keeps one turn even when the two settle paths disagree on ok", () => {
    // Seen in a real run: the early completion said ok:true with usage, the fold two milliseconds later said ok:false.
    recordTurnMetric(turn({ at: 5_000, toolCalls: 1, ok: true, usage: { input: 48_445, output: 911 } }));
    recordTurnMetric(turn({ at: 5_002, toolCalls: 1, ok: false }));
    const snapshot = metricsSnapshot();
    expect(snapshot.turns).toBe(1);
    expect(snapshot.failures).toBe(1);
    expect(snapshot.recent[0]!.ok).toBe(false);
    expect(snapshot.tokensIn).toBe(48_445);
  });

  it("keeps only the newest turns, so a long-running server does not grow a ledger", () => {
    for (let i = 0; i < 205; i += 1) recordTurnMetric(turn({ threadId: `t${i}` }));
    const snapshot = metricsSnapshot();
    expect(snapshot.turns).toBe(205);
    expect(snapshot.recent).toHaveLength(200);
    expect(snapshot.recent[0]!.threadId).toBe("t5");
  });
});
