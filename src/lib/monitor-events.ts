// What the monitoring board saw happen: a ring buffer of state changes, small on purpose. The board keeps the last
// few hundred so a long session cannot grow without bound, and the rail shows them inside a time window.
import type { MonitorEntry, MonitorState } from "./monitor-center";

export type MonitorEventKind = "started" | "waiting" | "failed" | "finished";

export interface MonitorEvent {
  id: string;
  botId: string;
  name: string;
  kind: MonitorEventKind;
  at: number;
}

/** How many events the buffer keeps; the oldest fall off the front. */
export const MONITOR_EVENT_MAX = 200;

/** The windows the rail offers, in ms. */
export const MONITOR_EVENT_WINDOWS = [60_000, 300_000, 3_600_000] as const;
export type MonitorEventWindow = (typeof MONITOR_EVENT_WINDOWS)[number];

const RUNNING: readonly MonitorState[] = ["busy", "stalled"];
const OFF: readonly MonitorState[] = ["idle", "offline"];

/** Appends and trims to the cap. Returns the same array when nothing changed, so React can skip a render. */
export function pushMonitorEvent(buffer: readonly MonitorEvent[], event: MonitorEvent): MonitorEvent[] {
  if (!event.botId || !event.kind) return buffer as MonitorEvent[];
  const next = [...buffer, event];
  return next.length > MONITOR_EVENT_MAX ? next.slice(next.length - MONITOR_EVENT_MAX) : next;
}

/** What changed between two readings of the board: a turn started or ended, someone began waiting, a run failed. */
export function monitorEventsFrom(
  previous: ReadonlyMap<string, MonitorEntry>,
  next: readonly MonitorEntry[],
  now: number,
  nextId: () => string,
  limit = 20,
): MonitorEvent[] {
  const events: MonitorEvent[] = [];
  for (const entry of next) {
    if (events.length >= limit) break;
    const before = previous.get(entry.botId)?.state;
    if (before === entry.state) continue;
    const kind: MonitorEventKind | null =
      entry.state === "failed" ? "failed"
        : entry.state === "waiting" ? "waiting"
          : RUNNING.includes(entry.state) && (before === undefined || OFF.includes(before)) ? "started"
            : OFF.includes(entry.state) && before !== undefined && RUNNING.includes(before) ? "finished"
              : null;
    if (!kind) continue;
    events.push({ id: nextId(), botId: entry.botId, name: entry.name, kind, at: now });
  }
  return events;
}

/** The events inside the window, newest first. */
export function eventsWithin(events: readonly MonitorEvent[], now: number, windowMs: number): MonitorEvent[] {
  const from = now - windowMs;
  return events.filter((event) => event.at >= from).sort((a, b) => b.at - a.at);
}

/** The rows a chip keeps: everything, or one state. */
export function entriesForFilter(entries: readonly MonitorEntry[], filter: MonitorState | "all"): MonitorEntry[] {
  return filter === "all" ? [...entries] : entries.filter((entry) => entry.state === filter);
}

/** Drops muted agents from the counts and the board; they stay reachable by clearing the mute. */
export function withoutMuted(entries: readonly MonitorEntry[], muted: ReadonlySet<string>): MonitorEntry[] {
  return muted.size === 0 ? [...entries] : entries.filter((entry) => !muted.has(entry.botId));
}
