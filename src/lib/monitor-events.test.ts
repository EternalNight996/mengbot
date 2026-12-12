import { describe, expect, it } from "vitest";

import type { MonitorEntry, MonitorState } from "./monitor-center";
import { entriesForFilter, eventsWithin, MONITOR_EVENT_MAX, monitorEventsFrom, pushMonitorEvent, withoutMuted } from "./monitor-events";

const entry = (botId: string, state: MonitorState): MonitorEntry =>
  ({ botId, name: botId.toUpperCase(), state, threadId: "t-" + botId, since: null, heldMs: 0 });

const board = (states: Array<[string, MonitorState]>) => new Map(states.map(([id, state]) => [id, entry(id, state)]));

describe("the monitoring board's event list", () => {
  it("keeps at most a few hundred events and drops the oldest", () => {
    let buffer: ReturnType<typeof pushMonitorEvent> = [];
    for (let i = 0; i < MONITOR_EVENT_MAX + 25; i += 1) {
      buffer = pushMonitorEvent(buffer, { id: "e" + i, botId: "ada", name: "Ada", kind: "started", at: i });
    }
    expect(buffer).toHaveLength(MONITOR_EVENT_MAX);
    expect(buffer[0]!.id).toBe("e25");
  });

  it("records a turn starting, a person being needed, a failure and a finish", () => {
    let seq = 0;
    const nextId = () => "e" + (seq += 1);
    const before = board([["ada", "idle"], ["rigel", "busy"], ["lin", "busy"], ["mo", "waiting"]]);
    const after = [entry("ada", "busy"), entry("rigel", "waiting"), entry("lin", "idle"), entry("mo", "failed")];
    const events = monitorEventsFrom(before, after, 1000, nextId);
    expect(events.map((event) => [event.botId, event.kind])).toEqual([
      ["ada", "started"],
      ["rigel", "waiting"],
      ["lin", "finished"],
      ["mo", "failed"],
    ]);
    expect(events[0]).toMatchObject({ id: "e1", at: 1000, name: "ADA" });
  });

  it("says nothing when nothing changed, and caps how many it reports at once", () => {
    const steady = board([["ada", "busy"]]);
    expect(monitorEventsFrom(steady, [entry("ada", "busy")], 1, () => "x")).toEqual([]);
    let seq = 0;
    const many = Array.from({ length: 40 }, (_, index) => entry("b" + index, "busy"));
    const events = monitorEventsFrom(new Map(), many, 5, () => "e" + (seq += 1), 3);
    expect(events).toHaveLength(3);
  });

  it("shows only the events inside the window, newest first", () => {
    const events = [
      { id: "a", botId: "ada", name: "Ada", kind: "started" as const, at: 1_000 },
      { id: "b", botId: "ada", name: "Ada", kind: "waiting" as const, at: 50_000 },
      { id: "c", botId: "ada", name: "Ada", kind: "finished" as const, at: 200_000 },
    ];
    expect(eventsWithin(events, 210_000, 60_000).map((event) => event.id)).toEqual(["c"]);
    expect(eventsWithin(events, 210_000, 300_000).map((event) => event.id)).toEqual(["c", "b", "a"]);
  });

  it("filters the board by one state, and drops muted agents", () => {
    const entries = [entry("ada", "busy"), entry("lin", "waiting"), entry("mo", "failed")];
    expect(entriesForFilter(entries, "all")).toHaveLength(3);
    expect(entriesForFilter(entries, "waiting").map((row) => row.botId)).toEqual(["lin"]);
    expect(withoutMuted(entries, new Set(["lin"])).map((row) => row.botId)).toEqual(["ada", "mo"]);
    expect(withoutMuted(entries, new Set())).toHaveLength(3);
  });
});
