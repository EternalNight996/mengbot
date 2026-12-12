import { describe, expect, it } from "vitest";

import type { Bot } from "@/state/store";
import { failedBotIdsFrom, monitorCounts, monitorEntries, pinFirst, MONITOR_STALLED_MS } from "./monitor-center";

const NOW = 1_700_000_000_000;

function bot(over: Partial<Bot> & { id: string; name: string }): Bot {
  return { threadId: "t-" + over.id, tasks: [], ...over } as unknown as Bot;
}

const bots: Bot[] = [
  bot({ id: "ada", name: "Ada", busy: true, activity: "working", turnStartedAt: NOW - 60_000 }),
  bot({ id: "rigel", name: "Rigel", busy: true, activity: "working", turnStartedAt: NOW - 90_000 }),
  bot({ id: "pixel", name: "Pixel", busy: true, activity: "working", turnStartedAt: NOW - 30_000 }),
  bot({ id: "lin", name: "Lin", activity: "waiting-on-you", turnStartedAt: NOW - 600_000 }),
  bot({ id: "mo", name: "Mo", busy: true, activity: "working", turnStartedAt: NOW - 20_000 }),
  bot({ id: "open", name: "Open", activity: "idle" }),
  bot({ id: "hidden-bot", name: "Hidden", busy: true, hidden: true }),
];

describe("the monitoring board's states", () => {
  it("leads with failure, then whoever has waited longest, and counts every state", () => {
    const entries = monitorEntries({ bots, failedBotIds: ["mo"], now: NOW });
    // Busy rows carry no waiting cost, so they read alphabetically under the two that do.
    expect(entries.map((entry) => entry.botId)).toEqual(["mo", "lin", "ada", "pixel", "rigel", "open"]);
    expect(entries[0]).toMatchObject({ state: "failed", name: "Mo" });
    expect(entries[1]).toMatchObject({ state: "waiting", name: "Lin", heldMs: 600_000 });
    expect(monitorCounts(entries)).toEqual({ failed: 1, waiting: 1, busy: 3, stalled: 0, idle: 1, offline: 0 });
    // A hidden bot is not on the board at all.
    expect(entries.some((entry) => entry.botId === "hidden-bot")).toBe(false);
  });

  it("calls a turn that has run past the limit stuck rather than busy", () => {
    const entries = monitorEntries({ bots, now: NOW, stalledAfterMs: MONITOR_STALLED_MS });
    expect(entries.find((entry) => entry.botId === "lin")?.state).toBe("waiting");
    const slow = monitorEntries({ bots: [bot({ id: "slow", name: "Slow", busy: true, turnStartedAt: NOW - MONITOR_STALLED_MS - 1 })], now: NOW });
    expect(slow[0]).toMatchObject({ state: "stalled" });
  });

  it("reads a waiting task as waiting even when the bot itself says nothing", () => {
    const task = { threadId: "t-x", title: "Review", activity: "waiting-on-you" as const, updatedAt: NOW - 120_000 };
    const entries = monitorEntries({ bots: [bot({ id: "x", name: "X", tasks: [task] as Bot["tasks"] })], now: NOW });
    expect(entries[0]).toMatchObject({ state: "waiting", since: NOW - 120_000, heldMs: 120_000 });
  });

  it("reads a dead or silent agent as offline, and an unarchived idle one as idle", () => {
    const entries = monitorEntries({
      bots: [bot({ id: "dead", name: "Dead", activity: "dead" }), bot({ id: "quiet", name: "Quiet" })],
      now: NOW,
    });
    expect(entries.map((entry) => entry.state)).toEqual(["idle", "offline"]);
  });

  it("floats pinned agents to the top whatever state they are in", () => {
    const entries = monitorEntries({ bots, failedBotIds: ["mo"], now: NOW });
    const pinned = pinFirst(entries, new Set(["open"]));
    expect(pinned[0]).toMatchObject({ botId: "open", state: "idle" });
    expect(pinned.slice(1).map((entry) => entry.botId)).toEqual(["mo", "lin", "ada", "pixel", "rigel"]);
    expect(pinFirst(entries, new Set()).map((entry) => entry.botId)).toEqual(entries.map((entry) => entry.botId));
  });

  it("resolves failed automations to the bot that owns the routine, ignoring runs already seen", () => {
    const runs = [
      { routineId: "nightly", status: "failed" },
      { routineId: "nightly", status: "failed", seenAt: 1 },
      { webhookId: "hook-1", status: "failed" },
      { routineId: "other", status: "done" },
    ];
    const owners = [{ id: "nightly", botId: "lin" }, { id: "hook-1", botId: "ada" }, { id: "other", botId: "pixel" }];
    expect(failedBotIdsFrom(runs, owners).sort()).toEqual(["ada", "lin"]);
  });
});
