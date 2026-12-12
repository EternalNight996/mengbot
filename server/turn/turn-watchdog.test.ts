import { describe, expect, it, vi } from "vitest";

import { TurnWatchdog } from "./turn-watchdog.ts";

describe("TurnWatchdog housekeeping", () => {
  it("runs the sweep hook once per sweep, before turns are judged", () => {
    let now = 0;
    const order: string[] = [];
    const onStall = vi.fn(() => { order.push("stall"); });
    const watchdog = new TurnWatchdog({
      stallMs: 100, toolStallMs: 200, checkMs: 1_000, onStall,
      onSweep: () => { order.push("sweep"); }, now: () => now,
    });
    watchdog.watch("t1", "b1");
    now = 150;
    watchdog.sweep();
    expect(order).toEqual(["sweep", "stall"]);
    expect(onStall).toHaveBeenCalledTimes(1);
    watchdog.stop();
  });
});
