// Shared, content-free vocabulary for realtime-call feedback: immediate acknowledgment, low-frequency task progress,
// and honest timeout / failure / cancellation states. Both the server bridge and the page read the same shapes.
//
// No field here may carry the person's request, tool arguments, tool names or their output. A task event names only a
// small local operation id, fixed stages/phases and timings; the sole exception is a bounded, already-stored late answer.

export type LiveTaskStage = "queued" | "thinking" | "acting";
export type LiveTaskStep = "queue" | "think" | "tool" | "screen";
export type LiveTaskPhase = "running" | "slow" | "completed" | "failed" | "timed_out" | "cancelled" | "late_completed";

const TASK_STAGES: readonly LiveTaskStage[] = ["queued", "thinking", "acting"];
const TASK_STEPS: readonly LiveTaskStep[] = ["queue", "think", "tool", "screen"];
const TASK_PHASES: readonly LiveTaskPhase[] = ["running", "slow", "completed", "failed", "timed_out", "cancelled", "late_completed"];

/** One lightweight server -> page task event, carried on the existing call socket as { kind: "task", ... }. */
export interface LiveTaskEvent {
  kind: "task";
  /** Local per-call operation id (never a vendor or tool id). */
  id: string;
  seq: number;
  phase: LiveTaskPhase;
  stage: LiveTaskStage;
  step: LiveTaskStep;
  elapsedMs: number;
  /** True for a periodic low-frequency keep-alive of the same stage (no new stage change). */
  heartbeat?: boolean;
  /** True when the person chose to keep waiting after a soft timeout. */
  extended?: boolean;
  /** Present only on the first event of a task: the bridge asks the page for its short acknowledgment. */
  ack?: boolean;
  canCancel?: boolean;
  canWait?: boolean;
  /** Only on late_completed: the bounded text of an answer that arrived after the hard timeout and is already stored. */
  answer?: string;
}

/** What a delegate reports while it works; derived from the chat store's activity rows, never from tool arguments. */
export interface LiveDelegateProgress {
  stage: LiveTaskStage;
  step: LiveTaskStep;
}

/** Page-local feedback preferences (localStorage or an explicit override). All optional toggles; defaults are calm. */
export interface LiveFeedbackSettings {
  /** Short synthetic two-note earcon when the bot starts acting on a request. */
  ackSound: boolean;
  /** Optional local spoken acknowledgment through the OS speech synthesizer. Off by default: it may overlap the provider's own voice. */
  ackSpeech: boolean;
  /** Show task progress in the call bar / orb caption. */
  progress: boolean;
}

export const DEFAULT_LIVE_FEEDBACK_SETTINGS: Readonly<LiveFeedbackSettings> = Object.freeze({
  ackSound: true, ackSpeech: false, progress: true,
});

export const LIVE_FEEDBACK_STORAGE_KEY = "mengbot.live.feedback";
/** The one short acknowledgment the page may speak locally when allowed. */
export const LIVE_ACK_TEXT = "好，我来处理。";
/** Longest late answer carried on a task event; the full answer is always in the chat store. */
export const LIVE_TASK_ANSWER_MAX_CHARS = 240;

export function normalizeLiveFeedbackSettings(value: unknown): LiveFeedbackSettings {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    ackSound: typeof record.ackSound === "boolean" ? record.ackSound : DEFAULT_LIVE_FEEDBACK_SETTINGS.ackSound,
    ackSpeech: typeof record.ackSpeech === "boolean" ? record.ackSpeech : DEFAULT_LIVE_FEEDBACK_SETTINGS.ackSpeech,
    progress: typeof record.progress === "boolean" ? record.progress : DEFAULT_LIVE_FEEDBACK_SETTINGS.progress,
  };
}

/** Reads the stored JSON preferences; missing, malformed or foreign values fall back to the defaults. */
export function parseLiveFeedbackSettings(raw: string | null | undefined): LiveFeedbackSettings {
  if (typeof raw !== "string" || !raw.trim()) return { ...DEFAULT_LIVE_FEEDBACK_SETTINGS };
  try { return normalizeLiveFeedbackSettings(JSON.parse(raw)); } catch { return { ...DEFAULT_LIVE_FEEDBACK_SETTINGS }; }
}

export function isLiveTaskBusy(phase: LiveTaskPhase): boolean {
  return phase === "running" || phase === "slow";
}

/** Validates an untrusted task frame from the socket and copies only known, bounded, content-free fields. */
export function readLiveTaskEvent(raw: unknown): LiveTaskEvent | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  if (source.kind !== "task" || typeof source.id !== "string" || !source.id || source.id.length > 64) return null;
  if (typeof source.phase !== "string" || !(TASK_PHASES as readonly string[]).includes(source.phase)) return null;
  if (typeof source.stage !== "string" || !(TASK_STAGES as readonly string[]).includes(source.stage)) return null;
  if (typeof source.step !== "string" || !(TASK_STEPS as readonly string[]).includes(source.step)) return null;
  const seq = Number(source.seq);
  const elapsedMs = Number(source.elapsedMs);
  if (!Number.isFinite(seq) || seq < 0 || !Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
  const event: LiveTaskEvent = {
    kind: "task", id: source.id, seq: Math.round(seq),
    phase: source.phase as LiveTaskPhase, stage: source.stage as LiveTaskStage, step: source.step as LiveTaskStep,
    elapsedMs: Math.round(elapsedMs),
  };
  for (const key of ["heartbeat", "extended", "ack", "canCancel", "canWait"] as const) {
    if (typeof source[key] === "boolean") event[key] = source[key] === true;
  }
  if (source.phase === "late_completed" && typeof source.answer === "string") {
    const answer = source.answer.replace(/\s+/g, " ").trim().slice(0, LIVE_TASK_ANSWER_MAX_CHARS);
    if (answer) event.answer = answer;
  }
  return event;
}

/** One short line for the call bar / orb caption. Progress is shown, not spoken, so it never talks over the answer. */
export function liveTaskCopy(event: Pick<LiveTaskEvent, "phase" | "stage" | "step">): string {
  switch (event.phase) {
    case "completed": return "处理好了。";
    case "failed": return "这次没办成，稍后再试试。";
    case "cancelled": return "已取消，不再等这件事了。";
    case "timed_out": return "这件事还没处理完，可以继续等，也可以取消。";
    case "late_completed": return "刚才那件事已经处理好了。";
    case "slow": return event.stage === "acting" && event.step === "screen" ? "还在操作电脑，比预期久一点…" : "还在处理，比预期久一点…";
    default:
      if (event.stage === "queued") return "正在排队，马上处理…";
      if (event.stage === "acting") return event.step === "screen" ? "正在操作电脑…" : "正在处理…";
      return "正在思考…";
  }
}
