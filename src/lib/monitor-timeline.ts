// The board's own history: one sample every half minute, capped, so a person can drag back an hour and see what the
// team looked like then. Samples hold states only — names and threads are read from the live board.
import type { MonitorEntry, MonitorState } from "./monitor-center";

export interface TimelineState {
  botId: string;
  state: MonitorState;
}

export interface TimelineSample {
  at: number;
  entries: TimelineState[];
}

/** Half a minute apart, two hours deep: enough to answer "what happened this morning" without growing. */
export const TIMELINE_STEP_MS = 30_000;
export const TIMELINE_MAX = 240;

export function pushSample(buffer: readonly TimelineSample[], sample: TimelineSample): TimelineSample[] {
  const next = [...buffer, sample];
  return next.length > TIMELINE_MAX ? next.slice(next.length - TIMELINE_MAX) : next;
}

/** Adds a sample only when the newest one is a step old, so the rail can call this on every render. */
export function sampleIfDue(buffer: readonly TimelineSample[], entries: readonly MonitorEntry[], now: number, stepMs = TIMELINE_STEP_MS): TimelineSample[] {
  const last = buffer[buffer.length - 1];
  if (last && now - last.at < stepMs) return buffer as TimelineSample[];
  return pushSample(buffer, { at: now, entries: entries.map((entry) => ({ botId: entry.botId, state: entry.state })) });
}

/** The sample closest to (and not after) `at`; null when the history does not reach that far back. */
export function sampleAt(buffer: readonly TimelineSample[], at: number): TimelineSample | null {
  let found: TimelineSample | null = null;
  for (const sample of buffer) {
    if (sample.at <= at) found = sample;
    else break;
  }
  return found;
}

/** The board as it stood in a sample, in the live board's order; agents missing from the sample read as offline. */
export function entriesAtSample(live: readonly MonitorEntry[], sample: TimelineSample | null): MonitorEntry[] {
  if (!sample) return [];
  const states = new Map(sample.entries.map((entry) => [entry.botId, entry.state]));
  return live.map((entry) => ({ ...entry, state: states.get(entry.botId) ?? "offline" }));
}
