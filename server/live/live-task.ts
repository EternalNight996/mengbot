// Per-operation feedback state machine for a realtime call: immediate start acknowledgment, stage changes, a calm
// heartbeat, a soft "taking longer than usual" notice, a hard timeout, "keep waiting", cancellation and late completion.
// It owns only timers and fixed copy-free events; the bridge owns the delegation promise and the abort controller.
import type { LiveDelegateProgress, LiveTaskEvent, LiveTaskPhase, LiveTaskStage, LiveTaskStep } from "../../shared/live-feedback.ts";

export interface LiveTaskOptions {
  id: string;
  seq: number;
  startedAt: number;
  /** After this long with no terminal result the task becomes "slow" in the UI; the tool call is NOT failed yet. */
  softTimeoutMs: number;
  /** Hard deadline for returning a timeout tool result to the voice model. Must be >= softTimeoutMs. */
  patienceMs: number;
  /** Low-frequency heartbeat while running/slow. Default 4000 ms. */
  heartbeatMs?: number;
  initial: LiveDelegateProgress;
  /** True only when the bridge's feedback settings allow the page's short acknowledgment. */
  requestAck?: boolean;
  emit: (event: LiveTaskEvent) => void;
  onSoftTimeout?: (elapsedMs: number) => void;
  onHardTimeout?: (elapsedMs: number) => void;
  now?: () => number;
}

export interface LiveTaskTracker {
  readonly id: string;
  readonly phase: LiveTaskPhase;
  readonly finished: boolean;
  /** Updates the visible stage; emits immediately only when stage or step changed. */
  progress(next: LiveDelegateProgress): boolean;
  /** Person chose to keep waiting: re-arms the patience window and clears the slow notice. */
  extend(patienceMs: number): boolean;
  finish(phase: "completed" | "failed" | "timed_out" | "cancelled"): boolean;
  /** Stops the heartbeat and suppresses non-terminal emits while the call is muted; timers still advance. */
  pause(): void;
  resume(): void;
  /** A late answer arrived after the hard timeout: emits one late_completed event carrying the bounded text. */
  late(answer: string): boolean;
  /** Cancels a task that already timed out but whose delegate is still running in the background. */
  cancelLate(): boolean;
  /** Call ending: clears every timer and sends nothing more. */
  dispose(): void;
}

export const LIVE_TASK_HEARTBEAT_MS = 4_000;

export function createLiveTaskTracker(options: LiveTaskOptions): LiveTaskTracker {
  const now = options.now ?? Date.now;
  const heartbeatMs = Math.max(50, Math.round(options.heartbeatMs ?? LIVE_TASK_HEARTBEAT_MS));
  const softMs = Math.max(1, Math.round(options.softTimeoutMs));
  let patienceMs = Math.max(softMs, Math.round(options.patienceMs));
  let stage: LiveTaskStage = options.initial.stage;
  let step: LiveTaskStep = options.initial.step;
  let phase: LiveTaskPhase = "running";
  let finished = false;
  let paused = false;
  let cancelled = false;
  let hardTimedOut = false;
  let timedOutOnce = false;
  let lateEmitted = false;
  let pendingEmit = false;
  let ackPending = options.requestAck === true;
  let softTimer: ReturnType<typeof setTimeout> | null = null;
  let hardTimer: ReturnType<typeof setTimeout> | null = null;
  let heartTimer: ReturnType<typeof setInterval> | null = null;

  const elapsed = (): number => Math.max(0, Math.round(now() - options.startedAt));
  const clearSoft = () => { if (softTimer !== null) { clearTimeout(softTimer); softTimer = null; } };
  const clearHard = () => { if (hardTimer !== null) { clearTimeout(hardTimer); hardTimer = null; } };
  const clearHeart = () => { if (heartTimer !== null) { clearInterval(heartTimer); heartTimer = null; } };
  const clearAll = () => { clearSoft(); clearHard(); clearHeart(); };

  const emitCurrent = (force: boolean, extra: Partial<Pick<LiveTaskEvent, "heartbeat" | "extended" | "answer">> = {}): void => {
    if (paused && !force) { pendingEmit = true; return; }
    pendingEmit = false;
    const terminal = phase !== "running" && phase !== "slow";
    const event: LiveTaskEvent = {
      kind: "task", id: options.id, seq: options.seq, phase, stage, step, elapsedMs: elapsed(),
      ...(extra.heartbeat ? { heartbeat: true } : {}),
      ...(extra.extended ? { extended: true } : {}),
      ...(ackPending ? { ack: true } : {}),
      ...(extra.answer !== undefined ? { answer: extra.answer } : {}),
      ...(terminal ? {} : { canCancel: true }),
      ...(phase === "slow" || phase === "timed_out" ? { canWait: true } : {}),
      ...(phase === "timed_out" ? { canCancel: true } : {}),
    };
    ackPending = false;
    try { options.emit(event); } catch { /* diagnostics and UI must never break the call */ }
  };

  const armSoft = (): void => {
    clearSoft();
    softTimer = setTimeout(() => {
      softTimer = null;
      if (finished || cancelled || hardTimedOut || lateEmitted) return;
      if (phase !== "running") return;
      phase = "slow";
      options.onSoftTimeout?.(elapsed());
      emitCurrent(false);
    }, softMs);
    (softTimer as unknown as { unref?: () => void }).unref?.();
  };
  const armHeart = (): void => {
    clearHeart();
    if (paused || finished || cancelled || lateEmitted) return;
    heartTimer = setInterval(() => {
      if (paused || finished || cancelled || hardTimedOut || lateEmitted) return;
      if (phase !== "running" && phase !== "slow") return;
      emitCurrent(false, { heartbeat: true });
    }, heartbeatMs);
    (heartTimer as unknown as { unref?: () => void }).unref?.();
  };
  const armHard = (): void => {
    clearHard();
    hardTimer = setTimeout(() => {
      hardTimer = null;
      if (finished || cancelled || lateEmitted) return;
      hardTimedOut = true;
      timedOutOnce = true;
      phase = "timed_out";
      clearSoft();
      clearHeart();
      emitCurrent(true);
      try { options.onHardTimeout?.(elapsed()); } catch { /* the bridge handles its own race */ }
    }, patienceMs);
    (hardTimer as unknown as { unref?: () => void }).unref?.();
  };

  armSoft();
  armHard();
  armHeart();
  emitCurrent(false);

  return {
    id: options.id,
    get phase() { return phase; },
    get finished() { return finished; },
    progress(next) {
      if (finished || cancelled || hardTimedOut || lateEmitted || phase === "timed_out") return false;
      if (next.stage === stage && next.step === step) return false;
      stage = next.stage;
      step = next.step;
      emitCurrent(false);
      return true;
    },
    extend(nextPatienceMs) {
      if (cancelled || lateEmitted || finished || phase === "completed" || phase === "failed") return false;
      if (phase !== "timed_out" && hardTimedOut) return false;
      patienceMs = Math.max(softMs, Math.round(nextPatienceMs));
      hardTimedOut = false;
      phase = "running";
      armSoft();
      armHard();
      armHeart();
      if (!paused) emitCurrent(false, { extended: true });
      return true;
    },
    finish(next) {
      if (finished) return false;
      if (phase === "timed_out" && next !== "cancelled") return false; // already emitted a hard timeout
      finished = true;
      phase = next;
      if (next === "cancelled") cancelled = true;
      if (next === "timed_out") { hardTimedOut = true; timedOutOnce = true; }
      clearAll();
      emitCurrent(true);
      return true;
    },
    pause() {
      paused = true;
      clearHeart();
    },
    resume() {
      if (!paused) return;
      paused = false;
      if (finished || cancelled || lateEmitted) return;
      armHeart();
      // A start acknowledgment, stage change or soft timeout that happened while muted is reported once on resume.
      if (pendingEmit) emitCurrent(false);
    },
    late(answer) {
      if (cancelled || lateEmitted || !timedOutOnce) return false;
      lateEmitted = true;
      finished = true;
      phase = "late_completed";
      clearAll();
      emitCurrent(true, { answer });
      return true;
    },
    cancelLate() {
      if (phase === "cancelled" || phase === "completed" || phase === "failed" || lateEmitted) return false;
      cancelled = true;
      finished = true;
      phase = "cancelled";
      clearAll();
      emitCurrent(true);
      return true;
    },
    dispose() {
      clearAll();
      paused = true;
      finished = true;
    },
  };
}
