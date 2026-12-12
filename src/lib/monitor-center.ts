// The command center's monitoring board: one line per agent, ordered by how much it needs a person. Pure
// functions only — the rail renders them, tests pin them, and nothing here reads a clock on its own.
import type { Bot } from "@/state/store";

export type MonitorState = "failed" | "waiting" | "busy" | "stalled" | "idle" | "offline";

/** Most urgent first; the rail draws its sections in this order and sorts rows by it. */
export const MONITOR_ORDER: readonly MonitorState[] = ["failed", "waiting", "busy", "stalled", "idle", "offline"];

/** A turn running longer than this with no finish reads as stuck rather than busy. */
export const MONITOR_STALLED_MS = 5 * 60_000;

export interface MonitorEntry {
  botId: string;
  name: string;
  state: MonitorState;
  threadId: string;
  /** When the current state began, when the record says; null when unknown. */
  since: number | null;
  /** How long the state has held, in ms; 0 when unknown. */
  heldMs: number;
}

export interface MonitorInput {
  bots: readonly Bot[];
  /** Bots whose newest automation run failed and has not been looked at. */
  failedBotIds?: readonly string[];
  now?: number;
  stalledAfterMs?: number;
}

type BotTask = NonNullable<Bot["tasks"]>[number];

function taskHolds(task: BotTask): boolean {
  return !task.archivedAt;
}

/** What one agent is doing, from the record it already carries. */
function stateOf(bot: Bot, failed: ReadonlySet<string>, now: number, stalledAfterMs: number): { state: MonitorState; since: number | null } {
  if (failed.has(bot.id)) return { state: "failed", since: bot.turnStartedAt ?? null };
  const tasks = (bot.tasks ?? []).filter(taskHolds);
  const waiting = bot.activity === "waiting-on-you" || tasks.some((task) => task.activity === "waiting-on-you");
  if (waiting) {
    const since = bot.turnStartedAt ?? tasks.find((task) => task.activity === "waiting-on-you")?.updatedAt ?? null;
    return { state: "waiting", since };
  }
  if (bot.activity === "no-signal" || bot.activity === "dead") return { state: "offline", since: null };
  const running = Boolean(bot.busy) || bot.activity === "working" || tasks.some((task) => task.busy || task.activity === "working");
  if (running) {
    const since = bot.turnStartedAt ?? tasks.find((task) => task.busy)?.turnStartedAt ?? null;
    const held = since === null ? 0 : now - since;
    return { state: held > stalledAfterMs ? "stalled" : "busy", since };
  }
  return { state: "idle", since: null };
}

/** One line per agent, ordered: failed, waiting (longest first), then busy, stalled, idle, offline. */
export function monitorEntries({ bots, failedBotIds = [], now = Date.now(), stalledAfterMs = MONITOR_STALLED_MS }: MonitorInput): MonitorEntry[] {
  const failed = new Set(failedBotIds);
  const entries = bots
    .filter((bot) => !bot.hidden)
    .map((bot) => {
      const { state, since } = stateOf(bot, failed, now, stalledAfterMs);
      return {
        botId: bot.id,
        name: bot.name,
        state,
        threadId: bot.threadId,
        since,
        heldMs: since === null ? 0 : Math.max(0, now - since),
      } satisfies MonitorEntry;
    });
  const rank = (state: MonitorState) => MONITOR_ORDER.indexOf(state);
  return entries.sort((a, b) => {
    const byRank = rank(a.state) - rank(b.state);
    if (byRank !== 0) return byRank;
    // Within the two states where waiting costs something, the one held longest leads; the rest read alphabetically.
    if (a.state === "waiting" || a.state === "stalled") {
      const byHeld = b.heldMs - a.heldMs;
      if (byHeld !== 0) return byHeld;
    }
    return a.name.localeCompare(b.name);
  });
}

/** Pinned agents lead the board, whatever state they are in; the rest keep the board's own order. */
export function pinFirst(entries: readonly MonitorEntry[], pinned: ReadonlySet<string>): MonitorEntry[] {
  if (pinned.size === 0) return [...entries];
  const head: MonitorEntry[] = [];
  const tail: MonitorEntry[] = [];
  for (const entry of entries) (pinned.has(entry.botId) ? head : tail).push(entry);
  return [...head, ...tail];
}

export function monitorCounts(entries: readonly MonitorEntry[]): Record<MonitorState, number> {
  const counts: Record<MonitorState, number> = { failed: 0, waiting: 0, busy: 0, stalled: 0, idle: 0, offline: 0 };
  for (const entry of entries) counts[entry.state] += 1;
  return counts;
}

/** The bots behind failed automation runs nobody has looked at yet, resolved through each routine's owner. */
export function failedBotIdsFrom(
  runs: readonly { routineId?: string; webhookId?: string; status?: string; seenAt?: number }[],
  owners: readonly { id: string; botId?: string }[],
): string[] {
  const owner = new Map(owners.filter((routine) => routine.botId).map((routine) => [routine.id, routine.botId!]));
  const ids = new Set<string>();
  for (const run of runs) {
    if (run.status !== "failed" || run.seenAt) continue;
    const key = run.routineId ?? run.webhookId;
    const botId = key ? owner.get(key) : undefined;
    if (botId) ids.add(botId);
  }
  return [...ids];
}
