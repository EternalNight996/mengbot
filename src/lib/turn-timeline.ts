// Pure model behind the chat timeline card: what a partly done turn really recorded, how its steps are counted and
// which tone the card takes. Nothing here invents a step, a duration or a success the store did not keep.
import type { Message } from "@/state/store";
import { isToolStep } from "@/lib/activity-runs";
import { toolStepLabel } from "@/lib/tool-step-label";
import { t } from "@/lib/i18n";

export type TimelineStepStatus = "success" | "failed" | "rejected" | "running" | "unverified";
export type TimelineStatus = "partial" | "success" | "failed" | "running";

export interface TimelineStep {
  /** The stored row this step came from (the runtime failure row for a fallback step). */
  id: string;
  /** Reader-facing step name: the tool's own label, as the tool rows show it. */
  name: string;
  /** The engine's tool name, only when a real tool call is known for this step. */
  toolName?: string;
  status: TimelineStepStatus;
  /** One line of real outcome text, when the store has one. Without it the card words the status itself. */
  result?: string;
  /** The real failure text (the former Details content), shown under the failed step. */
  detail?: string;
  /** Real elapsed milliseconds, only when a measurement was persisted. Tool rows keep no per-step end time yet. */
  durationMs?: number;
}

export interface TimelineSummary {
  total: number;
  succeeded: number;
  failed: number;
  rejected: number;
  running: number;
  unverified: number;
  /** Succeeded steps out of all recorded steps, rounded to a whole percent. Never derived from made-up steps. */
  percent: number;
}

type Tool = NonNullable<Message["tool"]>;

/** Output markers the chat engine and the approval gate write when a call was refused instead of run. */
const REFUSAL_OUTPUT_MARKERS = [
  "Permission denied or expired; the tool was not executed",
  "wasn't allowed",
  "weren't allowed",
];

/** Whether a stored tool output says the call was refused (the person or the gate did not allow it to run). */
export function toolRefused(tool: Pick<Tool, "output">): boolean {
  const output = typeof tool.output === "string" ? tool.output : "";
  return REFUSAL_OUTPUT_MARKERS.some((marker) => output.includes(marker));
}

/** Maps one stored tool row onto a timeline step. ok=true succeeded; ok=false failed or was refused; no result yet is running while live, else unverified. */
export function toolStepStatus(tool: Pick<Tool, "ok" | "output">, live = false): TimelineStepStatus {
  if (tool.ok === true) return "success";
  if (tool.ok === false) return toolRefused(tool) ? "rejected" : "failed";
  return live ? "running" : "unverified";
}

/** The "Stopped because …" clause of a runtime failure, or "" for any other message. */
function whyClause(cause: string): string {
  return /^Stopped because ([\s\S]*?)\.(?:\s|$)/.exec(cause)?.[1] ?? "";
}

/** The tool names the engine itself named in a failed-turn cause, in order and without repeats. */
export function failedToolNames(cause: string): string[] {
  const why = whyClause(cause);
  if (!why) return [];
  const names: string[] = [];
  for (const match of why.matchAll(/[“"]([^”"]+)[”"]/g)) {
    const name = match[1]!.trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** A failure cause that only says calls were not allowed reads as a refused step; anything else is a failed step. */
export function failureKind(cause: string): "failed" | "rejected" {
  const why = whyClause(cause);
  if (!why) return "failed";
  return /\b(?:wasn't|weren't) allowed\b/.test(why) && !/\bfailed\b/.test(why) ? "rejected" : "failed";
}

/** The only step available when no tool rows belong to the turn: the runtime failure itself, never invented successes. */
export function runtimeFailureStep(id: string, cause: string): TimelineStep {
  const names = failedToolNames(cause);
  const toolName = names.length === 1 ? names[0] : undefined;
  return {
    id,
    name: toolName ? toolStepLabel({ name: toolName }) : t("chat.timeline.unfinishedStep"),
    ...(toolName ? { toolName } : {}),
    status: failureKind(cause) === "rejected" ? "rejected" : "failed",
    detail: cause,
  };
}

/**
 * The real steps of the turn a partly done row closes. Tool rows persist a turnId, their ok flag and their tool
 * name; the runtime failure row persists only its cause. The owning turn is the nearest one recorded before that
 * row. Steps keep their stored order; the runtime cause is attached to the last failed/refused step that stopped the
 * turn. When the turn has no failed step row (or no turn can be identified) the runtime failure is the one step.
 */
export function stepsForPartialTurn(
  messages: readonly Message[],
  failureId: string,
  cause: string,
  liveIds: ReadonlySet<string> = new Set(),
): TimelineStep[] {
  const failureIndex = messages.findIndex((message) => message.id === failureId);
  const failure = runtimeFailureStep(failureId, cause);
  if (failureIndex < 0) return [failure];
  let turnId = messages[failureIndex]!.turnId;
  if (!turnId) {
    for (let index = failureIndex - 1; index >= 0; index -= 1) {
      const row = messages[index]!;
      // A person's message starts the turn: never walk past it into the previous turn's rows.
      if (row.role === "user") break;
      if (row.turnId) { turnId = row.turnId; break; }
    }
  }
  if (!turnId) return [failure];
  const steps: TimelineStep[] = [];
  for (let index = 0; index < failureIndex; index += 1) {
    const row = messages[index]!;
    if (row.turnId !== turnId || row.id === failureId || !isToolStep(row)) continue;
    const tool = row.tool;
    steps.push({
      id: row.id,
      name: toolStepLabel(tool),
      toolName: tool.name,
      status: toolStepStatus(tool, liveIds.has(row.id)),
    });
  }
  if (steps.length === 0) return [failure];
  let stoppedAt = -1;
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const status = steps[index]!.status;
    if (status === "failed" || status === "rejected") { stoppedAt = index; break; }
  }
  if (stoppedAt < 0) {
    steps.push(failure);
    return steps;
  }
  const stopped = steps[stoppedAt]!;
  const kind = failureKind(cause);
  steps[stoppedAt] = {
    ...stopped,
    status: kind === "rejected" && stopped.status === "failed" ? "rejected" : stopped.status,
    detail: cause,
  };
  return steps;
}

/** Counts and the real completion percentage (succeeded / all recorded steps). */
export function summarizeTimeline(steps: readonly TimelineStep[]): TimelineSummary {
  const summary: TimelineSummary = { total: steps.length, succeeded: 0, failed: 0, rejected: 0, running: 0, unverified: 0, percent: 0 };
  for (const step of steps) {
    if (step.status === "success") summary.succeeded += 1;
    else if (step.status === "failed") summary.failed += 1;
    else if (step.status === "rejected") summary.rejected += 1;
    else if (step.status === "running") summary.running += 1;
    else summary.unverified += 1;
  }
  summary.percent = summary.total === 0 ? 0 : Math.round((summary.succeeded / summary.total) * 100);
  return summary;
}

/** Overall tone: a partly done row stays amber; otherwise running wins, then failures (with successes = partial), then unverified steps, else success. */
export function timelineStatus(summary: TimelineSummary, options: { partial?: boolean } = {}): TimelineStatus {
  if (options.partial) return "partial";
  if (summary.running > 0) return "running";
  if (summary.failed + summary.rejected > 0) return summary.succeeded > 0 ? "partial" : "failed";
  if (summary.unverified > 0) return "partial";
  if (summary.total > 0 && summary.succeeded === summary.total) return "success";
  return "failed";
}

/** The visible count/percentage text: "4/5 · 80%", or plainly "1 step didn't finish" for a single unfinished step. */
export function progressText(summary: TimelineSummary): string {
  if (summary.total === 1 && summary.succeeded === 0 && summary.running === 0 && summary.unverified === 0) return t("chat.timeline.stepUnfinished");
  return t("chat.timeline.ratio", { done: summary.succeeded, total: summary.total, percent: summary.percent });
}

/** Which status the reader-facing title falls back to when no real tool title is known. */
export function timelineStatusKey(status: TimelineStatus): "chat.timeline.partial" | "chat.timeline.success" | "chat.timeline.failed" | "chat.timeline.running" {
  return status === "partial" ? "chat.timeline.partial" : status === "success" ? "chat.timeline.success" : status === "running" ? "chat.timeline.running" : "chat.timeline.failed";
}

/** The step that stopped the turn: the last failed/refused one, whose real tool name can title the card. */
export function failingStep(steps: readonly TimelineStep[]): TimelineStep | undefined {
  return steps.findLast((step) => step.status === "failed" || step.status === "rejected");
}
