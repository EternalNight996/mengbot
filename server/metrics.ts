/**
 * Per-turn governance figures for the convergence work: how many attempts a work item needed, whether its acceptance
 * passed, how much tool work and how many tokens it took, and whether the turn ended by delivering a spent budget.
 * In memory only (bounded), so nothing new to deploy; `MB_METRICS_JSON=1` also prints one JSON line per turn for a
 * log-based reader.
 */

export interface TurnMetric {
  at: number;
  threadId: string;
  ok: boolean;
  /** Which execution of the work item this was: 1 is the first attempt. */
  attempts: number;
  toolCalls: number;
  commands: number;
  errors: number;
  /** What the item's acceptance check said, when the item declared one. */
  acceptance?: "pass" | "fail" | "pending";
  /** The turn's own token total, when the engine reported one. */
  usage?: { input: number; output: number };
  /** The turn ran out of tool budget and delivered what it had (P0's delivery verdict). */
  delivered?: boolean;
}

export interface MetricsSnapshot {
  turns: number;
  failures: number;
  acceptancePass: number;
  acceptanceFail: number;
  acceptancePending: number;
  /** Turns that ran out of tool budget and delivered instead of failing. */
  deliveries: number;
  tokensIn: number;
  tokensOut: number;
  toolCalls: number;
  /** The most attempts any single turn sat on. */
  maxAttempts: number;
  /** The last turns, oldest first, at most RECENT_MAX. */
  recent: readonly TurnMetric[];
}

const RECENT_MAX = 200;
/** The same turn can settle on two paths (the dispatch's early completion and the event fold), milliseconds apart.
 * They are one turn, not two; the richer record wins. Kept tight: two real turns are never 50 ms apart. */
const DUPLICATE_WINDOW_MS = 50;
const recent: TurnMetric[] = [];
let turns = 0, failures = 0, acceptancePass = 0, acceptanceFail = 0, acceptancePending = 0, deliveries = 0;
let tokensIn = 0, tokensOut = 0, toolCalls = 0, maxAttempts = 0;

export function recordTurnMetric(metric: TurnMetric): void {
  const last = recent.at(-1);
  // The two settle paths may even disagree on `ok` (the early completion says true, the fold says false), so the
  // turn is recognised by thread, tool work and closeness in time — the later verdict wins, the token total is kept.
  if (last && last.threadId === metric.threadId && last.toolCalls === metric.toolCalls
      && metric.at - last.at <= DUPLICATE_WINDOW_MS) {
    if (last.ok !== metric.ok) {
      if (last.ok) failures += 1;
      else failures -= 1;
    }
    if (!last.usage && metric.usage) {
      tokensIn += metric.usage.input;
      tokensOut += metric.usage.output;
    }
    if (!last.delivered && metric.delivered) deliveries += 1;
    if (!last.acceptance && metric.acceptance) {
      if (metric.acceptance === "pass") acceptancePass += 1;
      else if (metric.acceptance === "fail") acceptanceFail += 1;
      else acceptancePending += 1;
    }
    recent[recent.length - 1] = {
      ...last,
      ok: metric.ok,
      ...(metric.usage ? { usage: metric.usage } : {}),
      ...(metric.delivered ? { delivered: true } : {}),
      ...(metric.acceptance ? { acceptance: metric.acceptance } : {}),
    };
    return;
  }
  turns += 1;
  if (!metric.ok) failures += 1;
  if (metric.delivered) deliveries += 1;
  tokensIn += metric.usage?.input ?? 0;
  tokensOut += metric.usage?.output ?? 0;
  toolCalls += metric.toolCalls;
  if (metric.attempts > maxAttempts) maxAttempts = metric.attempts;
  if (metric.acceptance === "pass") acceptancePass += 1;
  else if (metric.acceptance === "fail") acceptanceFail += 1;
  else if (metric.acceptance === "pending") acceptancePending += 1;
  recent.push(metric);
  if (recent.length > RECENT_MAX) recent.splice(0, recent.length - RECENT_MAX);
  if (process.env.MB_METRICS_JSON === "1") console.log(`[metrics] ${JSON.stringify(metric)}`);
}

export function metricsSnapshot(): MetricsSnapshot {
  return {
    turns, failures, acceptancePass, acceptanceFail, acceptancePending, deliveries, tokensIn, tokensOut, toolCalls, maxAttempts,
    recent: [...recent],
  };
}

/** Tests only: a fresh ledger. */
export function resetTurnMetrics(): void {
  turns = 0; failures = 0; acceptancePass = 0; acceptanceFail = 0; acceptancePending = 0; deliveries = 0;
  tokensIn = 0; tokensOut = 0; toolCalls = 0; maxAttempts = 0;
  recent.length = 0;
}
