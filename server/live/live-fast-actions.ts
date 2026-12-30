// Live-call fast lane executor (server side): turns a validated action DSL into a paced stream of primitive pointer
// steps for the desktop host. It never runs a bot turn, never retries an input, lifts held buttons on every exit path
// (completion, cancellation, timeout, transport error) and reports honestly what was and was not confirmed.
import {
  fastLanePolicy, LIVE_FAST_ACTION_TOOL_NAME, LIVE_FAST_DEFAULT_FREQUENCY_HZ, LIVE_FAST_MAX_STEPS,
  LIVE_FAST_MAX_TOTAL_MS, type LiveFastAction, type LiveFastActionRequest, type LiveFastButton, type LiveFastScrollDirection,
} from "../../shared/live-fast-actions.ts";
import {
  buildTrajectory, resolveWorkspacePoint, type PixelPoint, type TimedPoint, type TrajectoryOptions, type TrajectorySpace, type WorkspaceSize,
} from "../../shared/live-fast-trajectory.ts";

/** How long a click keeps its button down (ms). Short enough to feel instant, long enough for every app to register it. */
export const LIVE_FAST_CLICK_HOLD_MS = 30;
/** Pause between the two clicks of a double click (ms). */
export const LIVE_FAST_DOUBLE_CLICK_GAP_MS = 65;
/** Hold for a zero-length stroke (a single dot). */
export const LIVE_FAST_DOT_HOLD_MS = 24;
/** Estimated cost of a wheel command for the whole-plan duration budget. */
export const LIVE_FAST_WHEEL_ESTIMATE_MS = 16;
export const LIVE_FAST_DEFAULT_MOVE_SPEED_PX_PER_SEC = 1_100;
export const LIVE_FAST_DEFAULT_DRAW_SPEED_PX_PER_SEC = 700;
export const LIVE_FAST_DEFAULT_DRAG_SPEED_PX_PER_SEC = 850;
export const LIVE_FAST_DEFAULT_MOVE_MAX_STEP_PX = 28;
export const LIVE_FAST_DEFAULT_DRAW_MAX_STEP_PX = 9;
export const LIVE_FAST_DEFAULT_DRAG_MAX_STEP_PX = 12;

export type FastInputErrorCode = "unavailable" | "cancelled" | "timeout" | "rejected" | "helper_error" | "screen_failed";

/** Error raised by a transport/host. code tells the executor whether the input may have been delivered. */
export class FastInputError extends Error {
  readonly code: FastInputErrorCode;
  constructor(code: FastInputErrorCode, message: string) {
    super(message);
    this.name = "FastInputError";
    this.code = code;
  }
}

export interface FastScreenInfo extends WorkspaceSize {
  scaleFactor?: number;
}

/**
 * A live pointer session on the desktop host. Every method resolves only after the host confirmed the primitive was
 * handed to the OS. cancel() is synchronous and best-effort: the host must stop and lift held buttons immediately.
 */
export interface FastInputSession {
  screen(): Promise<FastScreenInfo>;
  move(point: PixelPoint): Promise<void>;
  buttonDown(button: LiveFastButton): Promise<void>;
  buttonUp(button: LiveFastButton): Promise<void>;
  wheel(deltaXNotches: number, deltaYNotches: number): Promise<void>;
  releaseAll(): Promise<void>;
  cancel(): void;
  /**
   * Optional host-initiated takeover (for example the person pressed Esc or grabbed the pointer). The transport calls
   * the listener when the desktop host reports it; the executor then aborts the same way as any other cancellation.
   */
  onHostCancel?(listener: (reason: string) => void): void;
  close(): void;
}

/** The only dependency the executor has on the outside world for input; tests pass fakes. */
export interface FastInputTransport {
  open(callId: string): FastInputSession;
}

export type LiveFastOutcomeCode =
  | "done" | "cancelled" | "timeout" | "failed" | "unavailable" | "approval_required" | "invalid" | "not_allowed";

export interface LiveFastActionOutcome {
  ok: boolean;
  code: LiveFastOutcomeCode;
  /** Honest text for the voice model (it forwards the meaning to the person in its own words). */
  text: string;
  completedActions: number;
  totalActions: number;
  /** Pointer moves confirmed by the host (every category: glides, strokes, click positioning). */
  stepsSent: number;
  /** Time actually spent executing (ms). */
  elapsedMs: number;
  /** True when some input may have reached the OS without a confirmed end state. Never auto-retried. */
  uncertain: boolean;
  /** False only when a button was still held and lifting it failed. */
  buttonsReleased: boolean;
}

export interface LiveFastActionDeps {
  transport?: FastInputTransport;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  maxTotalMs?: number;
  maxSteps?: number;
  log?: (line: string) => void;
}

export interface LiveFastActionContext {
  request: LiveFastActionRequest;
  /** Per-call correlation id used by transports. */
  callId: string;
  /** Server-side allowCallActions gate for this exact call; false refuses everything. */
  allowed: boolean;
  /** Aborted by the call controller on hang-up, reconnect, user speech interruption or explicit cancel. */
  signal?: AbortSignal;
}

export type LiveFastActionHandler = (context: LiveFastActionContext) => Promise<LiveFastActionOutcome>;

export class LiveFastAbortError extends Error {
  constructor() {
    super("fast action aborted");
    this.name = "AbortError";
  }
}

const ACTION_LABELS: Record<LiveFastAction["type"], string> = {
  moveTo: "移动指针", click: "点击", doubleClick: "双击", rightClick: "右键点击", dragPath: "拖动",
  drawStroke: "绘制一笔", scroll: "滚动", typeText: "输入文字", pressKey: "按键", wait: "等待",
};

const nowMs = (): number => performance.now();

/** Sleep up to ms, waking with AbortError as soon as signal aborts. */
export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new LiveFastAbortError());
  if (!(ms > 0)) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, ms);
    timer.unref?.();
    const onAbort = (): void => { clearTimeout(timer); reject(new LiveFastAbortError()); };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function checkAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new LiveFastAbortError();
}

/** Waits for a host promise but rejects immediately when the signal aborts; the original promise's rejection is observed. */
function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) { promise.catch(() => {}); return Promise.reject(new LiveFastAbortError()); }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => { reject(new LiveFastAbortError()); };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", onAbort); if (signal.aborted) reject(new LiveFastAbortError()); else resolve(value); },
      (error: unknown) => { signal.removeEventListener("abort", onAbort); reject(signal.aborted ? new LiveFastAbortError() : error); },
    );
  });
}

interface GlidePlan {
  samples: TimedPoint[];
  durationMs: number;
  lengthPx: number;
}

type PlannedAction =
  | { kind: "move"; label: "moveTo"; target: PixelPoint; glide: GlidePlan | null }
  | { kind: "click"; label: "click" | "doubleClick" | "rightClick"; button: LiveFastButton; count: 1 | 2; holdMs: number; gapMs: number; glide: GlidePlan | null; directMove: PixelPoint | null }
  | { kind: "stroke"; label: "dragPath" | "drawStroke"; button: LiveFastButton; samples: TimedPoint[]; durationMs: number; lengthPx: number; dotHoldMs: number }
  | { kind: "wheel"; label: "scroll"; deltaX: number; deltaY: number; glide: GlidePlan | null; directMove: PixelPoint | null }
  | { kind: "wait"; label: "wait"; ms: number };

interface Plan {
  actions: PlannedAction[];
  estimatedMs: number;
  estimatedSteps: number;
}

const roundPx = (value: number): number => Math.round(value);
const toGlide = (trajectory: { samples: TimedPoint[]; durationMs: number; lengthPx: number }): GlidePlan => ({
  samples: trajectory.samples, durationMs: trajectory.durationMs, lengthPx: trajectory.lengthPx,
});

function motionOptions(action: Extract<LiveFastAction, { type: "moveTo" | "click" | "doubleClick" | "rightClick" }>, kind: "move" | "draw" | "drag", workspace: WorkspaceSize): TrajectoryOptions {
  const defaults = kind === "draw"
    ? { speed: LIVE_FAST_DEFAULT_DRAW_SPEED_PX_PER_SEC, step: LIVE_FAST_DEFAULT_DRAW_MAX_STEP_PX }
    : kind === "drag"
      ? { speed: LIVE_FAST_DEFAULT_DRAG_SPEED_PX_PER_SEC, step: LIVE_FAST_DEFAULT_DRAG_MAX_STEP_PX }
      : { speed: LIVE_FAST_DEFAULT_MOVE_SPEED_PX_PER_SEC, step: LIVE_FAST_DEFAULT_MOVE_MAX_STEP_PX };
  const base: TrajectoryOptions = { frequencyHz: action.frequencyHz ?? LIVE_FAST_DEFAULT_FREQUENCY_HZ, workspace };
  if (action.durationMs !== undefined) {
    const explicit: TrajectoryOptions = { ...base, durationMs: action.durationMs };
    if (action.maxStepPx !== undefined) explicit.maxStepPx = action.maxStepPx;
    return explicit;
  }
  return { ...base, speedPxPerSec: action.speedPxPerSec ?? defaults.speed, maxStepPx: action.maxStepPx ?? defaults.step };
}

const spaceOf = (action: { space?: TrajectorySpace }): TrajectorySpace => action.space ?? "pixel";

/**
 * Plans the entire call before sending a single input: resolves and clamps every coordinate to the real desktop,
 * builds trajectories, simulates where the pointer will be between actions (so a click after a move glides from the
 * known position), and refuses oversized plans atomically.
 */
function planActions(request: LiveFastActionRequest, workspace: WorkspaceSize): { ok: true; plan: Plan } | { ok: false; error: string } {
  const planned: PlannedAction[] = [];
  let lastPoint: PixelPoint | null = null;
  let estimatedMs = 0;
  let estimatedSteps = 0;
  const glideFrom = (target: PixelPoint, options: TrajectoryOptions): GlidePlan | null => {
    if (!lastPoint) return null;
    return toGlide(buildTrajectory([lastPoint, target], options));
  };
  for (let index = 0; index < request.actions.length; index += 1) {
    const action = request.actions[index]!;
    switch (action.type) {
      case "moveTo": {
        const target = resolveWorkspacePoint(action, spaceOf(action), workspace);
        const glide = glideFrom(target, motionOptions(action, "move", workspace));
        planned.push({ kind: "move", label: "moveTo", target, glide });
        estimatedMs += glide?.durationMs ?? 0;
        estimatedSteps += glide?.samples.length ?? 1;
        lastPoint = target;
        break;
      }
      case "click":
      case "doubleClick":
      case "rightClick": {
        const hasPosition = action.x !== undefined && action.y !== undefined;
        const target = hasPosition ? resolveWorkspacePoint({ x: action.x!, y: action.y! }, spaceOf(action), workspace) : null;
        const glide = target ? glideFrom(target, motionOptions(action, "move", workspace)) : null;
        // With no known previous pointer position a coordinate click still has to travel to its target first.
        const directMove = target && !glide ? target : null;
        const count = action.type === "doubleClick" ? 2 : 1;
        const button: LiveFastButton = action.type === "rightClick" ? "right" : "left";
        const holdMs = LIVE_FAST_CLICK_HOLD_MS;
        const gapMs = count === 2 ? LIVE_FAST_DOUBLE_CLICK_GAP_MS : 0;
        planned.push({ kind: "click", label: action.type, button, count, holdMs, gapMs, glide, directMove });
        estimatedMs += (glide?.durationMs ?? 0) + count * holdMs + (count - 1) * gapMs;
        estimatedSteps += glide?.samples.length ?? (directMove ? 1 : 0);
        if (target) lastPoint = target;
        break;
      }
      case "drawStroke":
      case "dragPath": {
        const kind = action.type === "drawStroke" ? "draw" : "drag";
        const space = spaceOf(action);
        const points = action.points.map((point) => resolveWorkspacePoint(point, space, workspace));
        const base = motionOptions(action as never, kind, workspace);
        const trajectory = buildTrajectory(points, base);
        const button: LiveFastButton = action.type === "dragPath" ? (action.button ?? "left") : "left";
        const dotHoldMs = trajectory.samples.length === 1 ? LIVE_FAST_DOT_HOLD_MS : 0;
        planned.push({ kind: "stroke", label: action.type, button, samples: trajectory.samples, durationMs: trajectory.durationMs, lengthPx: trajectory.lengthPx, dotHoldMs });
        estimatedMs += trajectory.durationMs + dotHoldMs;
        estimatedSteps += trajectory.samples.length;
        lastPoint = points[points.length - 1]!;
        break;
      }
      case "scroll": {
        const amount = action.amount ?? 3;
        const hasPosition = action.x !== undefined && action.y !== undefined;
        const target = hasPosition ? resolveWorkspacePoint({ x: action.x!, y: action.y! }, spaceOf(action), workspace) : null;
        const glide = target ? glideFrom(target, motionOptions(action as never, "move", workspace)) : null;
        const directMove = target && !glide ? target : null;
        const direction: Record<LiveFastScrollDirection, { x: number; y: number }> = { up: { x: 0, y: amount }, down: { x: 0, y: -amount }, right: { x: amount, y: 0 }, left: { x: -amount, y: 0 } };
        const delta = direction[action.direction];
        planned.push({ kind: "wheel", label: "scroll", deltaX: delta.x, deltaY: delta.y, glide, directMove });
        estimatedMs += (glide?.durationMs ?? 0) + LIVE_FAST_WHEEL_ESTIMATE_MS;
        estimatedSteps += glide?.samples.length ?? (directMove ? 1 : 0);
        if (target) lastPoint = target;
        break;
      }
      case "wait": {
        planned.push({ kind: "wait", label: "wait", ms: action.ms });
        estimatedMs += action.ms;
        break;
      }
      default: {
        return { ok: false, error: `动作 ${String((action as { type?: unknown }).type)} 不能在快通道执行` };
      }
    }
  }
  const maxTotalMs = LIVE_FAST_MAX_TOTAL_MS;
  if (estimatedMs > maxTotalMs) return { ok: false, error: `动作总时长预计 ${Math.round(estimatedMs)} 毫秒，超过上限 ${maxTotalMs} 毫秒，请拆成更短的动作` };
  if (estimatedSteps > LIVE_FAST_MAX_STEPS) return { ok: false, error: `动作需要的指针移动步数 ${estimatedSteps} 超过单次上限 ${LIVE_FAST_MAX_STEPS}，请缩短轨迹或降低频率` };
  return { ok: true, plan: { actions: planned, estimatedMs, estimatedSteps } };
}

function labelCounts(actions: readonly PlannedAction[], count: number): string {
  const counts = new Map<string, number>();
  for (let index = 0; index < count; index += 1) {
    const label = ACTION_LABELS[actions[index]!.label];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, n]) => `${label} ${n} 次`).join("、");
}

const seconds = (ms: number): string => (Math.max(0, ms) / 1000).toFixed(1);
const cleanError = (error: unknown): string => {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replaceAll("\u0000", "").replace(/\s+/g, " ").trim().slice(0, 200) || "未知错误";
};

/**
 * Creates the fast-lane handler used by the live call bridge. One call runs one request; concurrent calls are allowed
 * and independent. No input is ever retried: a failed or timed-out call returns ok:false with completedActions and
 * uncertain so the model neither claims success nor replays an ambiguous click.
 */
export function createLiveFastActionHandler(deps: LiveFastActionDeps = {}): LiveFastActionHandler {
  const clock = deps.now ?? nowMs;
  const sleep = deps.sleep ?? abortableSleep;
  const maxSteps = deps.maxSteps ?? LIVE_FAST_MAX_STEPS;
  const log = deps.log ?? (() => {});

  return async (context: LiveFastActionContext): Promise<LiveFastActionOutcome> => {
    const started = clock();
    const totalActions = context.request.actions.length;
    const baseOutcome = (ok: boolean, code: LiveFastOutcomeCode, text: string, extra: Partial<LiveFastActionOutcome> = {}): LiveFastActionOutcome => ({
      ok, code, text, completedActions: 0, totalActions, stepsSent: 0, elapsedMs: Math.round(clock() - started),
      uncertain: false, buttonsReleased: true, ...extra,
    });

    if (!context.allowed) {
      return baseOutcome(false, "not_allowed", "这通电话没有开启“允许代我操作”，所以不能执行电脑动作。没有执行任何动作，也没有重试。请直接告诉用户：需要先在设置里开启这个开关。");
    }
    const policy = fastLanePolicy(context.request.actions);
    if (!policy.ok) return baseOutcome(false, "approval_required", policy.error);
    if (deps.transport === undefined) {
      return baseOutcome(false, "unavailable", "动作快通道当前不可用（没有连接桌面宿主的输入通道）。没有执行任何动作；请改用 mengbot_operate，由机器人本体通过现有电脑控制工具完成。");
    }
    if (context.signal?.aborted) {
      return baseOutcome(false, "cancelled", "动作在开始前就被取消了，没有执行任何动作。", { code: "cancelled" });
    }

    let session: FastInputSession | null = null;
    let workspace: WorkspaceSize | null = null;
    let stepsSent = 0;
    let completedActions = 0;
    let mutationsAttempted = 0;
    let buttonsHeld = 0;
    let buttonsReleased = true;
    let uncertain = false;
    let releaseFailed = false;
    let failure: unknown = null;
    let plan: Plan | null = null;
    let cancelHost: (() => void) | null = null;

    const timeoutController = new AbortController();
    /** Aborted when the desktop host itself reports a physical takeover (Esc / pointer hook); distinct from timeout. */
    const hostCancelController = new AbortController();
    let timedOut = false;
    const maxTotalMs = deps.maxTotalMs ?? LIVE_FAST_MAX_TOTAL_MS;
    const deadline = setTimeout(() => { timedOut = true; timeoutController.abort(); }, maxTotalMs);
    deadline.unref?.();
    const signals: AbortSignal[] = [timeoutController.signal, hostCancelController.signal];
    if (context.signal) signals.push(context.signal);
    const signal = AbortSignal.any(signals);

    try {
      session = deps.transport.open(context.callId);
      session.screen = session.screen.bind(session);
      try {
        session.onHostCancel?.(() => { hostCancelController.abort(); });
      } catch { /* a transport without host-side takeover keeps the caller's own cancel paths */ }
      cancelHost = (): void => { try { session?.cancel(); } catch { /* host already gone */ } };
      signal.addEventListener("abort", cancelHost, { once: true });
      {
        const screen = await raceWithAbort(session.screen(), signal);
        if (!screen || !Number.isFinite(screen.width) || !Number.isFinite(screen.height) || screen.width < 1 || screen.height < 1) {
          throw new FastInputError("screen_failed", "桌面主机返回了无效的屏幕尺寸");
        }
        workspace = { width: Math.floor(screen.width), height: Math.floor(screen.height) };
        const planned = planActions(context.request, workspace);
        if (!planned.ok) return baseOutcome(false, "invalid", `${planned.error}。没有执行任何动作。`);
        if (planned.plan.estimatedSteps > maxSteps) {
          return baseOutcome(false, "invalid", `动作需要的指针步数 ${planned.plan.estimatedSteps} 超过上限 ${maxSteps}。没有执行任何动作。`);
        }
        plan = planned.plan;
      }

      const waitUntil = async (target: number): Promise<void> => {
        checkAborted(signal);
        const remaining = target - clock();
        if (remaining > 0) await sleep(remaining, signal);
        checkAborted(signal);
      };
      const move = async (point: PixelPoint): Promise<void> => {
        checkAborted(signal);
        const px = { x: roundPx(point.x), y: roundPx(point.y) };
        await raceWithAbort(session!.move(px), signal);
        stepsSent += 1;
      };
      const executeGlide = async (glide: GlidePlan): Promise<void> => {
        const begin = clock();
        for (const sample of glide.samples) {
          await waitUntil(begin + sample.t);
          await move(sample);
        }
      };
      const executeAction = async (planned: PlannedAction): Promise<void> => {
        switch (planned.kind) {
          case "move": {
            if (planned.glide) await executeGlide(planned.glide);
            else await move(planned.target);
            return;
          }
          case "click": {
            if (planned.glide) await executeGlide(planned.glide);
            else if (planned.directMove) await move(planned.directMove);
            for (let press = 0; press < planned.count; press += 1) {
              checkAborted(signal);
              mutationsAttempted += 1;
              await raceWithAbort(session!.buttonDown(planned.button), signal);
              buttonsHeld += 1;
              await sleep(planned.holdMs, signal);
              await raceWithAbort(session!.buttonUp(planned.button), signal);
              buttonsHeld -= 1;
              if (press < planned.count - 1) await sleep(planned.gapMs, signal);
            }
            return;
          }
          case "stroke": {
            const first = planned.samples[0]!;
            checkAborted(signal);
            await move(first);
            mutationsAttempted += 1;
            await raceWithAbort(session!.buttonDown(planned.button), signal);
            buttonsHeld += 1;
            const downAt = clock();
            if (planned.samples.length === 1) {
              await sleep(planned.dotHoldMs, signal);
            } else {
              for (let index = 1; index < planned.samples.length; index += 1) {
                const sample = planned.samples[index]!;
                await waitUntil(downAt + sample.t);
                await move(sample);
              }
              checkAborted(signal);
            }
            await raceWithAbort(session!.buttonUp(planned.button), signal);
            buttonsHeld -= 1;
            return;
          }
          case "wheel": {
            if (planned.glide) await executeGlide(planned.glide);
            else if (planned.directMove) await move(planned.directMove);
            checkAborted(signal);
            mutationsAttempted += 1;
            await raceWithAbort(session!.wheel(planned.deltaX, planned.deltaY), signal);
            return;
          }
          case "wait": {
            await sleep(planned.ms, signal);
            return;
          }
        }
      };

      for (const planned of plan.actions) {
        await executeAction(planned);
        completedActions += 1;
      }
    } catch (error) {
      failure = error;
    } finally {
      clearTimeout(deadline);
      if (session) {
        try {
          await session.releaseAll();
          buttonsHeld = 0;
        } catch (releaseError) {
          buttonsReleased = false;
          log(`[live-fast] releaseAll failed: ${cleanError(releaseError)}`);
        }
        try { session.close(); } catch { /* already closed */ }
      }
      if (cancelHost) signal.removeEventListener("abort", cancelHost);
    }

    // A release failure after every action ran still means the pointer may be stuck down: report it as a failure.
    if (!failure && plan && !buttonsReleased) {
      releaseFailed = true;
      failure = new FastInputError("helper_error", "松开鼠标按键失败");
    }
    const elapsed = Math.round(clock() - started);
    if (!failure && plan) {
      const detail = labelCounts(plan.actions, completedActions);
      log(`[live-fast] done actions=${completedActions} steps=${stepsSent} ms=${elapsed}`);
      return baseOutcome(true, "done", `已在本机完成 ${completedActions} 个动作（${detail}；指针移动 ${stepsSent} 步，用时 ${seconds(elapsed)} 秒）。`, { completedActions, stepsSent });
    }
    const hostCancelled = hostCancelController.signal.aborted;
    const aborted = failure instanceof LiveFastAbortError || signal.aborted || (failure instanceof FastInputError && failure.code === "cancelled");
    if (aborted) {
      const wasTimeout = timedOut && !context.signal?.aborted && !hostCancelled;
      uncertain = stepsSent > 0 || mutationsAttempted > 0;
      const code: LiveFastOutcomeCode = wasTimeout ? "timeout" : "cancelled";
      const head = wasTimeout ? "动作超时，已中止" : hostCancelled ? "用户按下 Esc 接管，动作已中止" : "动作已中止（用户接管、语音打断或通话结束）";
      const tail = !buttonsReleased ? "松开鼠标按键时出错，请立即检查鼠标状态。" : "所有按下的鼠标按键都已松开。";
      const note = uncertain ? "已经发出的部分可能仍然生效，不要直接重放同一动作。" : "";
      log(`[live-fast] ${code} completed=${completedActions}/${totalActions} steps=${stepsSent} ms=${elapsed}`);
      return baseOutcome(false, code, `${head}：已完成 ${completedActions}/${totalActions} 个动作。${tail}${note}未完成的部分没有执行，也不会自动重试。`, { completedActions, stepsSent, uncertain, buttonsReleased });
    }
    uncertain = stepsSent > 0 || mutationsAttempted > 0;
    const failedLabel = plan ? ACTION_LABELS[plan.actions[Math.min(completedActions, plan.actions.length - 1)]?.label ?? "wait"] : "准备";
    const code = failure instanceof FastInputError ? failure.code : "helper_error";
    const hint = !buttonsReleased ? "松开鼠标按键时出错，请立即检查鼠标状态。" : "所有按下的鼠标按键都已松开。";
    const note = uncertain ? "部分输入可能已经生效，请先确认电脑当前状态，不要直接重放同一动作。" : "没有输入生效。";
    const unavailable = code === "unavailable";
    log(`[live-fast] failed code=${code} completed=${completedActions}/${totalActions} steps=${stepsSent}: ${cleanError(failure)}`);
    if (unavailable) {
      return baseOutcome(false, "unavailable", `动作快通道的桌面主机当前不可用（${cleanError(failure)}）。已完成 ${completedActions}/${totalActions} 个动作；${hint}未完成的部分没有执行。请改用 mengbot_operate。`, { completedActions, stepsSent, uncertain, buttonsReleased });
    }
    const failureHead = releaseFailed
      ? "动作后的收尾失败：松开鼠标按键失败"
      : `动作执行失败（第 ${completedActions + 1} 个动作“${failedLabel}”）`;
    return baseOutcome(false, "failed", `${failureHead}：${cleanError(failure)}。已完成 ${completedActions}/${totalActions} 个动作；${hint}${note}`, { completedActions, stepsSent, uncertain, buttonsReleased });
  };
}

export { LIVE_FAST_ACTION_TOOL_NAME };
