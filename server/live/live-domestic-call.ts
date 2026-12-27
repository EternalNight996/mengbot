// The renderer's side of a China-hosted Live call: microphone audio goes up this socket, the
// provider's reply audio comes down it, and the vendor socket itself is opened here in the server,
// so the API key never reaches a page.
import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { WebSocketServer } from "ws";
import {
  domesticEffectiveProvider, openDomesticSession, parseDomesticAudioContext,
  type DomesticAudioContext, type DomesticDelegation, type DomesticEvent, type DomesticSession, type DomesticSessionConfig, type DomesticToolResult,
} from "./live-domestic.ts";
import type { SeeduplexToolCall } from "./live-seeduplex.ts";
import { MENGBOT_OPERATE_TOOL_NAME, parseBridgeRequest } from "./live-bridge-tool.ts";
import { LIVE_FAST_ACTION_TOOL_NAME, LIVE_FAST_MAX_TOTAL_MS } from "../../shared/live-fast-actions.ts";
import type { LiveFastTool } from "./live-fast-tool.ts";
import { createLiveLatencyTrace } from "../../shared/live-latency.ts";
import { LIVE_TASK_HEARTBEAT_MS, createLiveTaskTracker, type LiveTaskTracker } from "./live-task.ts";
import type { LiveDelegateProgress, LiveTaskEvent, LiveTaskPhase, LiveTaskStage, LiveTaskStep } from "../../shared/live-feedback.ts";
import { isInsufficientBalanceReason } from "../../shared/live-call-wire.ts";
import { DOUBAO_AV_JPEG_BUDGET_BYTES, decodeDoubaoAvBase64, isValidDoubaoAvJpeg } from "../../shared/doubao-realtime-wire.ts";

/** How long one Seeduplex function call may wait for the bot's answer before the bridge reports a timeout to the model. */
export const DEFAULT_LIVE_TOOL_TIMEOUT_MS = 30_000;
export const MAX_LIVE_TOOL_TIMEOUT_MS = 120_000;
/**
 * Default total patience for one spoken request, including all the time after the soft "still working" notice.
 * Longer than any normal bot turn: a Seeduplex voice model can only speak the real result if the bridge submits the
 * successful role:"tool" result while the response is still pending. Cutting the wait at a couple of minutes made
 * ordinary browser/CUA work time out, so the model was told "failed" and never continued after the work finished.
 * Soft timeout (30 s) still powers the slow notice, progress, "keep waiting" and cancel; only this hard ceiling is long.
 */
export const DEFAULT_LIVE_TOOL_PATIENCE_MS = 30 * 60_000;
/** Upper bound for an explicit toolPatienceMs override (2 hours). */
export const MAX_LIVE_TOOL_PATIENCE_MS = 120 * 60_000;

const TASK_PHASE_CODE: Readonly<Record<LiveTaskPhase, number>> = { running: 0, slow: 1, completed: 2, failed: 3, timed_out: 4, cancelled: 5, late_completed: 6 };
const TASK_STAGE_CODE: Readonly<Record<LiveTaskStage, number>> = { queued: 0, thinking: 1, acting: 2 };
const TASK_STEP_CODE: Readonly<Record<LiveTaskStep, number>> = { queue: 0, think: 1, tool: 2, screen: 3 };

/** One in-flight spoken operation (a Seeduplex bridge tool call or a MOSS delegation) tracked for feedback and cancellation. */
interface ActiveBridgeTask {
  id: string;
  seq: number;
  tracker: LiveTaskTracker;
  controller: AbortController;
  softTimeoutMs: number;
  patienceMs: number;
  startedAt: number;
  timedOut: boolean;
  cancelled: boolean;
  done: boolean;
  /** Set by the owner to resolve its race, cancel a vendor delegation, or stop waiting. */
  onHardTimeout?: () => void;
  onCancel?: () => void;
}

/** What the voice model is told about the bot it speaks for: its name, its job, and that it answers as itself.
 * The vendor model is the one talking, so this is the whole persona the call has. */
export function domesticLiveInstructions(bot: { name?: string; title?: string; description?: string } | null | undefined, role?: { name?: string; prompt?: string } | null): string {
  const oneLine = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const name = oneLine(role?.name) || oneLine(bot?.name) || "the assistant";
  const title = oneLine(bot?.title);
  const description = oneLine(bot?.description).slice(0, 400);
  const style = (role?.prompt ?? "").trim().slice(0, 8_000);
  return [
    `You are the voice of ${name}${title ? `, ${title}` : ""}, an agent that runs in MengBot on this computer.${description ? ` ${description}` : ""}`,
    ...(style ? [`The person gave you this character and speaking style for calls; keep it in every reply: ${style}`] : []),
    // The vendor's model is only the mouth: the bot that owns the chat is the one that knows the files, the tools and
    // the conversation, so every request goes there instead of being answered from the voice model's own knowledge.
    "You are only the voice: you cannot read files, run tools, look things up or answer from your own knowledge.",
    "For every request from the user, delegate it to the backend at once. You may say one short filler such as \"One moment\" before you do.",
    "When the backend's answer arrives, speak it in the first person, word for word, and add no facts of your own.",
    "If the backend cannot answer, say so in one short sentence and offer to try again.",
    "To the user you are one assistant, and you never mention a backend, a voice layer, or another model doing the work.",
    "Speak the language the user speaks, keep replies to one or two sentences, and stop when the user interrupts.",
  ].join("\n");
}

/** The first words of a call: the role's own opening line (or the default hello), with {name} replaced by its call name. */
export function domesticLiveGreeting(bot: { name?: string } | null | undefined, role?: { name?: string; greeting?: string; greetingEnabled?: boolean } | null): string {
  const clean = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const name = clean(role?.name) || clean(bot?.name) || "您的智能助手";
  const template = (role?.greeting ?? "").trim();
  const line = (template || "您好，我是{name}，请问有什么可以帮到您？").replace(/\{name\}/g, name);
  return line.slice(0, 2_000);
}

export interface DomesticUpgrade {
  readonly req: IncomingMessage;
  readonly socket: Socket;
  readonly head: Buffer;
}

/** One spoken request the voice handed to the app's own bot. */
export interface DomesticHandoff {
  botId: string;
  threadId: string;
  delegationId: string;
  objective: string;
  context: Array<{ role: string; content: string }>;
  timeoutMs: number;
  /** The bridge's id for this whole call (one per pickup of the renderer socket), for callId metadata on stored rows. */
  callId?: string;
  /** Present when the handoff is a Seeduplex function call through the action bridge rather than a MOSS delegation. */
  tool?: string;
  /** Gateway relay protocol when this call is running on the MengBot aggregate (absent for vendor-direct calls). */
  gatewayProtocol?: string;
  /** Soft timeout: after this the page shows "still working", but the bridge keeps waiting up to patienceMs. */
  patienceMs?: number;
  /** Aborted when the person cancels/takes over (reason "user-cancel") or the call/reconnect ends waiting ("call-ended"/"reconnect"). */
  signal?: AbortSignal;
  /** Coarse, content-free stage reports derived from the chat store while the delegate waits. */
  onProgress?: (progress: LiveDelegateProgress) => void;
}

/** A deliberate, user-safe refusal from the bot backend (for example the catalogued action brain is unavailable). */
export class LiveDelegateRefusal extends Error {}

/** What the bridge reports when a domestic call is over, exactly once per accepted renderer socket. */
export interface DomesticCallEnd {
  /** A fresh id for this call; never reused by the next call. */
  callId: string;
  /** The protocol the call actually spoke (after the gateway transport is applied). */
  protocol: DomesticSession["provider"]["protocol"] | undefined;
  providerId: string;
  startedAt: number;
  endedAt: number;
  reason: string;
}

export interface DomesticCallDeps {
  log?: (line: string) => void;
  /** Opens the vendor session; a test passes a fake one. */
  open?: (config: DomesticSessionConfig, onEvent: (event: DomesticEvent) => void) => Promise<DomesticSession>;
  /** Runs the app's bot for a spoken request: what it should say is spoken back; null cancels the delegation. */
  delegate?: (handoff: DomesticHandoff) => Promise<string | null>;
  /** Automatic reconnect after a vendor session that was ready dropped. Defaults: 5 attempts, 500 ms doubling to 4 s. */
  retry?: { maxAttempts?: number; baseDelayMs?: number; maxDelayMs?: number };
  /** How long one Seeduplex function call may run the bot before the model is told it timed out. Default 30 s, capped at 120 s. */
  toolTimeoutMs?: number;
  /** Total patience for one spoken request. Defaults to DEFAULT_LIVE_TOOL_PATIENCE_MS (30 minutes), capped at 2 hours. */
  toolPatienceMs?: number;
  /** Low-frequency progress heartbeat while a task runs. Default LIVE_TASK_HEARTBEAT_MS (4 s). */
  progressHeartbeatMs?: number;
  /** Feedback switches. Both default on; progress:false leaves only the one-shot acknowledgment, ack:false omits the ack request. */
  feedback?: { ack?: boolean; progress?: boolean };
  /** Live pointer fast lane (mengbot_computer_action): validated gestures run directly in the desktop host, never via delegate. */
  fastActions?: LiveFastTool;
}

export class DomesticLiveCalls {
  // A standard ~100 KiB JPEG becomes ~137 KiB Base64 plus the JSON envelope; 512 KiB leaves headroom while keeping
  // the bridge bounded. Maximum-size frames are validated by the decoder, never by raw socket length alone.
  readonly #server = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 512 * 1024 });
  readonly #deps: DomesticCallDeps;

  constructor(deps: DomesticCallDeps = {}) {
    this.#deps = deps;
  }

  /** Answers the handshake the route authorized and runs one call on the socket. */
  accept(
    upgrade: DomesticUpgrade,
    config: DomesticSessionConfig,
    target: { botId: string; threadId: string },
    onEnded: (reason: string, spoken?: readonly { role: "user" | "assistant"; text: string }[], meta?: DomesticCallEnd) => void = () => {},
  ): void {
    // What the page is told about audio rates and provider name must be the transport actually opened:
    // a gateway Seeduplex call downlinks 24 kHz, unlike the aggregate's MOSS relay (48 kHz).
    const provider = domesticEffectiveProvider(config);
    this.#server.handleUpgrade(upgrade.req, upgrade.socket, upgrade.head, (ws) => {
      const log = this.#deps.log ?? (() => {});
      const retry = {
        maxAttempts: Math.max(0, this.#deps.retry?.maxAttempts ?? 5),
        baseDelayMs: Math.max(1, this.#deps.retry?.baseDelayMs ?? 500),
        maxDelayMs: Math.max(1, this.#deps.retry?.maxDelayMs ?? 4_000),
      };
      // A new accepted renderer socket is always a brand-new call: fresh callId, fresh spoken transcript, no vendor
      // session id carried over. Long-term memory and the chat store are never touched here.
      const callId = `livecall-${randomUUID()}`;
      const startedAt = Date.now();
      // Content-free stage timings for this call's server leg: user ASR final, tool-call handoff, the bot's answer and
      // the model's first audio after it. Only fixed stage names, a short random suffix and numbers ever reach the log.
      const latency = createLiveLatencyTrace({ tag: `bridge:${callId.slice(-8)}`, emit: (line) => log(line) });
      /** The first downlink audio chunk of each reply is marked once; a user final or a tool-result batch arms the next. */
      let latencyAwaitingContinuation = false;
      let latencyReplyAudioSeen = false;
      let latencyPartialMarked = false;
      let session: DomesticSession | null = null;
      let finished = false;
      /** Seeduplex call_ids already claimed in this call; a replayed or repeated done event never runs twice. */
      const claimedToolCalls = new Set<string>();
      const toolTimeoutMs = Math.min(MAX_LIVE_TOOL_TIMEOUT_MS, Math.max(10, Math.round(this.#deps.toolTimeoutMs ?? DEFAULT_LIVE_TOOL_TIMEOUT_MS)));
      // ----- Feedback loop: one tracked task per spoken operation, with timers and timers-only cleanup -----
      const feedback = { ack: this.#deps.feedback?.ack !== false, progress: this.#deps.feedback?.progress !== false };
      const progressHeartbeatMs = Math.max(50, Math.round(this.#deps.progressHeartbeatMs ?? LIVE_TASK_HEARTBEAT_MS));
      const toolPatienceMs = Math.min(MAX_LIVE_TOOL_PATIENCE_MS, Math.max(toolTimeoutMs, Math.round(this.#deps.toolPatienceMs ?? DEFAULT_LIVE_TOOL_PATIENCE_MS)));
      const activeTasks = new Map<string, ActiveBridgeTask>();
      let taskSequence = 0;
      /** Abort controllers of fast pointer gestures still streaming on this call (cancelled on interrupt, cancel_task, hang-up or reconnect). */
      const fastActionsRunning = new Set<AbortController>();
      const abortFastActions = (): void => { for (const controller of [...fastActionsRunning]) { try { controller.abort(); } catch { /* already aborted */ } } };
      /** True while the renderer's microphone is muted: the trackers keep time but send no running/slow updates. */
      let progressMuted = false;
      const emitTaskEvent = (event: LiveTaskEvent): void => {
        // feedback.progress=false turns the stream off; the one-shot acknowledgment request may still be delivered when ack is on.
        if (!feedback.progress && event.ack !== true) return;
        if (progressMuted && (event.phase === "running" || event.phase === "slow")) return;
        send(JSON.stringify(event));
        latency.mark("progress.emit", {
          fields: {
            seq: event.seq, elapsedMs: event.elapsedMs, heartbeat: event.heartbeat === true, ack: event.ack === true,
            phase: TASK_PHASE_CODE[event.phase], stage: TASK_STAGE_CODE[event.stage], step: TASK_STEP_CODE[event.step],
          },
        });
        if (event.heartbeat === true) return;
        if (event.phase === "running") latency.mark("task.progress", { fields: { seq: event.seq, elapsedMs: event.elapsedMs, stage: TASK_STAGE_CODE[event.stage], step: TASK_STEP_CODE[event.step] } });
        else if (event.phase === "slow") latency.mark("task.slow", { fields: { seq: event.seq, elapsedMs: event.elapsedMs, stage: TASK_STAGE_CODE[event.stage] } });
        else if (event.phase === "completed") latency.mark("task.completed", { since: ["task.created"], fields: { seq: event.seq, elapsedMs: event.elapsedMs } });
        else if (event.phase === "failed") latency.mark("task.failed", { since: ["task.created"], fields: { seq: event.seq, elapsedMs: event.elapsedMs } });
        else if (event.phase === "timed_out") latency.mark("task.timed_out", { since: ["task.created"], fields: { seq: event.seq, elapsedMs: event.elapsedMs } });
        else if (event.phase === "cancelled") latency.mark("task.cancel", { since: ["task.created"], fields: { seq: event.seq, elapsedMs: event.elapsedMs } });
        else if (event.phase === "late_completed") latency.mark("task.late_completed", { since: ["task.timed_out"], fields: { seq: event.seq, elapsedMs: event.elapsedMs, chars: typeof event.answer === "string" ? event.answer.length : 0 } });
      };
      const beginTask = (initial: LiveDelegateProgress, timing: { softTimeoutMs: number; patienceMs: number; onCancel?: () => void; requestAck?: boolean }): ActiveBridgeTask => {
        const seq = ++taskSequence;
        const id = `op-${seq}`;
        const record: ActiveBridgeTask = {
          id, seq, controller: new AbortController(), softTimeoutMs: timing.softTimeoutMs, patienceMs: timing.patienceMs, startedAt: Date.now(),
          timedOut: false, cancelled: false, done: false, tracker: undefined as unknown as LiveTaskTracker,
          ...(timing.onCancel ? { onCancel: timing.onCancel } : {}),
        };
        record.tracker = createLiveTaskTracker({
          id, seq, startedAt: record.startedAt, softTimeoutMs: timing.softTimeoutMs, patienceMs: timing.patienceMs,
          heartbeatMs: progressHeartbeatMs, initial, requestAck: timing.requestAck ?? feedback.ack, emit: emitTaskEvent,
          onSoftTimeout: () => { log(`[live] task slow seq=${seq}`); },
          onHardTimeout: () => { record.timedOut = true; log(`[live] task hard timeout seq=${seq}`); try { record.onHardTimeout?.(); } catch { /* owner already settled */ } },
        });
        activeTasks.set(id, record);
        latency.mark("task.created", { fields: { seq, softTimeoutMs: timing.softTimeoutMs, patienceMs: timing.patienceMs } });
        return record;
      };
      const forgetTask = (record: ActiveBridgeTask | undefined): void => {
        if (record && activeTasks.get(record.id) === record) activeTasks.delete(record.id);
      };
      /** User cancel/takeover: abort this bridge's wait and signal the delegate; a timed-out task is also cancelled late. */
      const cancelTasks = (id?: string): number => {
        let count = 0;
        for (const record of [...activeTasks.values()]) {
          if (id !== undefined && record.id !== id) continue;
          if (record.cancelled) continue;
          record.cancelled = true;
          count += 1;
          try { record.controller.abort("user-cancel"); } catch { /* already aborted */ }
          if (record.timedOut) record.tracker.cancelLate();
          else record.tracker.finish("cancelled");
          try { record.onCancel?.(); } catch { /* vendor session may already be gone */ }
          if (record.timedOut) forgetTask(record);
        }
        return count;
      };
      /** "Keep waiting": re-arm the patience window for matching tasks (including one shown as timed out but still running). */
      const extendTasks = (id?: string): number => {
        let count = 0;
        for (const record of activeTasks.values()) {
          if (id !== undefined && record.id !== id) continue;
          if (record.cancelled) continue;
          if (!record.tracker.extend(record.patienceMs)) continue;
          record.timedOut = false;
          count += 1;
          latency.mark("task.wait", { fields: { seq: record.seq, patienceMs: record.patienceMs } });
          log(`[live] task continue waiting seq=${record.seq}`);
        }
        return count;
      };
      /** Call ended or vendor session replaced: stop every timer and resolve bridge waits; the bot turn is left alone. */
      const disposeTasks = (reason: string): void => {
        for (const record of [...activeTasks.values()]) {
          activeTasks.delete(record.id);
          record.tracker.dispose();
          try { record.controller.abort(reason); } catch { /* already aborted */ }
        }
      };
      const setTasksMuted = (muted: boolean): void => {
        progressMuted = muted;
        for (const record of activeTasks.values()) {
          if (muted) record.tracker.pause(); else record.tracker.resume();
        }
      };
      // Every open attempt and every abandonment gets a new generation. Events and delegation results
      // carrying an older generation are stale and can neither reach the page nor end the new session.
      let generation = 0;
      /** The renderer's latest mute choice, applied to whatever vendor session opens next. */
      let mutedChoice: boolean | undefined;
      /** A drop is only retried once some vendor session actually became ready. */
      let everReady = false;
      /** Reconnect attempts spent since the last ready session. */
      let retries = 0;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      /** A reconnect notice went out; the next ready announces recovery before the normal ready frame. */
      let awaitingReconnect = false;
      /** Numeric-only video telemetry: confirms whether real JPEG frames reach the AV transport. */
      let videoFramesReceived = 0;
      let videoFramesForwarded = 0;
      // 转写：只留「说定」的那一句（updated 会被 done 覆盖），按出现顺序排。
      const spoken: Array<{ role: "user" | "assistant"; text: string }> = [];
      const keepSpoken = (role: "user" | "assistant", text: string) => {
        const line = text.trim();
        if (!line) return;
        const last = spoken[spoken.length - 1];
        if (last && last.role === role) spoken[spoken.length - 1] = { role, text: line };
        else spoken.push({ role, text: line });
        if (spoken.length > 200) spoken.shift();
      };
      const send = (data: string | Buffer) => {
        if (ws.readyState === ws.OPEN) ws.send(data);
      };
      const clearRetryTimer = (): void => {
        if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null; }
      };
      /**
       * The single finishing path of a call: the person hung up ({type:"close"}), the renderer socket closed or crashed
       * (connection-lost), or no vendor session could ever be opened. Idempotent: whichever happens first runs the
       * hang-up handling (onEnded, once) and every later path is a no-op. `fromRendererSocket` means the page socket is
       * already gone, so nothing is sent or closed on it.
       */
      const end = (reason: string, options: { fromRendererSocket?: boolean } = {}) => {
        if (finished) return;
        finished = true;
        generation += 1;
        clearRetryTimer();
        disposeTasks("call-ended");
        abortFastActions();
        const current = session;
        session = null;
        log(`[live] call ended: ${reason}`);
        if (videoFramesReceived > 0) log(`[live] video frames received=${videoFramesReceived} forwarded=${videoFramesForwarded}`);
        if (!options.fromRendererSocket) {
          send(JSON.stringify({ kind: "ended", reason }));
          try { ws.close(1000, "ended"); } catch { /* already gone */ }
        }
        try { current?.close(); } catch { /* already gone */ }
        try {
          onEnded(reason, spoken, { callId, protocol: provider?.protocol, providerId: config.provider, startedAt, endedAt: Date.now(), reason });
        } catch (error) {
          // A failing hang-up handler must never take the bridge down or hide the ended notice.
          log(`[live] call end handler failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      };
      log(`[live] bridge open bot=${target.botId} provider=${config.provider} model=${config.model || "default"}`);
      const open = this.#deps.open ?? ((next: DomesticSessionConfig, onEvent: (event: DomesticEvent) => void) => openDomesticSession(next, onEvent, { log }));
      const playedMsOf = (value: unknown): number | undefined =>
        typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

      const handleDelegation = (gen: number, handoff: DomesticDelegation): void => {
        const delegate = this.#deps.delegate;
        if (!delegate) { session?.cancelDelegation(handoff.id, "no backend"); return; }
        latency.mark("delegation.created");
        const softMs = Math.min(handoff.timeoutMs ?? 15_000, 30_000);
        // MOSS delegations follow the vendor handoff's own short timeout window; the long patience applies to Seeduplex tool calls.
        const patienceMs = Math.min(MAX_LIVE_TOOL_PATIENCE_MS, Math.max(softMs, Math.round(this.#deps.toolPatienceMs ?? softMs * 4)));
        // MOSS delegation is an operation too: same start acknowledgment, progress, soft timeout and cancel as a tool call.
        const record = beginTask({ stage: "thinking", step: "think" }, {
          softTimeoutMs: softMs, patienceMs,
          onCancel: () => { session?.cancelDelegation(handoff.id, "用户已取消"); },
        });
        void Promise.resolve().then(() => delegate({
          botId: target.botId, threadId: target.threadId, delegationId: handoff.id,
          objective: handoff.objective, context: handoff.context,
          timeoutMs: softMs, patienceMs, signal: record.controller.signal,
          onProgress: (progress) => { record.tracker.progress(progress); },
        })).then((answer) => {
          // The call may have hung up or reconnected while the bot was thinking: the old handoff's
          // answer belongs to a vendor session that no longer exists and is never spoken into a new one.
          if (finished || gen !== generation) { record.tracker.dispose(); forgetTask(record); return; }
          if (record.cancelled) { record.done = true; forgetTask(record); return; }
          record.done = true;
          if (answer && answer.trim()) {
            record.tracker.finish("completed");
            forgetTask(record);
            latency.mark("delegation.answer_sent", { since: ["delegation.created"], fields: { chars: answer.trim().length } });
            session?.commentary(answer, handoff.id);
          } else {
            record.tracker.finish("timed_out");
            forgetTask(record);
            latency.mark("delegation.cancelled", { since: ["delegation.created"] });
            session?.cancelDelegation(handoff.id, "no answer in time");
          }
        }).catch((error: unknown) => {
          if (finished || gen !== generation) { record.tracker.dispose(); forgetTask(record); return; }
          if (record.cancelled) { record.done = true; forgetTask(record); return; }
          record.done = true;
          record.tracker.finish("failed");
          forgetTask(record);
          latency.mark("delegation.failed", { since: ["delegation.created"] });
          log(`[live] delegation failed: ${error instanceof Error ? error.message : String(error)}`);
          session?.cancelDelegation(handoff.id, "failed");
        });
      };

      /**
       * Seeduplex function calling: the model handed one or more calls (response.function_call_arguments.done) to the app.
       * Every call is checked against the server-side gate and the single allowlisted bridge tool, executed through the
       * existing delegate (the bot's normal engine turn), and all results of this event are aggregated into ONE
       * submitToolResults call keyed by the vendor's call_id — success, refusal, failure and timeout alike, so the model
       * can always finish its reply honestly. Duplicate call_ids never run twice; a generation change or hang-up while
       * the bot works drops the stale results instead of sending them into another vendor session.
       */
      const handleToolCalls = (gen: number, calls: readonly SeeduplexToolCall[]): void => {
        if (finished || gen !== generation) return;
        latency.mark("tool.call_received", { fields: { calls: calls.length } });
        const submit = (results: ReadonlyArray<DomesticToolResult | undefined>): void => {
          if (finished || gen !== generation) return;
          const final = results.filter((result): result is DomesticToolResult => result !== undefined && Boolean(result.callId));
          if (!final.length) return;
          try {
            if (session?.submitToolResults) {
              session.submitToolResults(final);
              latencyAwaitingContinuation = true;
              latencyReplyAudioSeen = false;
              latency.mark("tool.results_submitted", {
                since: ["tool.call_received", "tool.delegate_started", "tool.delegate_returned"],
                fields: { results: final.length, ok: final.every((result) => result.ok) },
              });
            }
          } catch (error) { log(`[live] tool results could not be sent: ${error instanceof Error ? error.message : String(error)}`); }
        };
        // Server-enforced: tools are declared only when this bot's switch was on at call setup. Even if a tool-call event
        // arrives otherwise (stale frame, misbehaving relay), nothing is executed and the model is told it was refused.
        const allowed = config.allowCallActions === true && Array.isArray(config.tools) && config.tools.length > 0;
        // The fast lane additionally requires that its tool was actually declared for this call.
        const fastDeclared = allowed && (config.tools as readonly unknown[]).some((tool) => Boolean(tool) && typeof tool === "object" && (tool as { name?: unknown }).name === LIVE_FAST_ACTION_TOOL_NAME);
        const results: Array<DomesticToolResult | undefined> = new Array(calls.length);
        const pending: Array<{ slot: number; call: SeeduplexToolCall; request: string }> = [];
        const pendingFast: Array<{ slot: number; call: SeeduplexToolCall }> = [];
        for (let index = 0; index < calls.length; index += 1) {
          const call = calls[index]!;
          if (finished || gen !== generation) return;
          if (!call.callId || claimedToolCalls.has(call.callId)) continue;
          claimedToolCalls.add(call.callId);
          if (!allowed) {
            results[index] = { callId: call.callId, ok: false, text: "这通电话没有开启“允许代我操作”，所以不能替你执行任何操作。请直接告诉用户：需要先在设置里开启这个开关，目前只能正常聊天，不能代办；不要假装已经做了。" };
            continue;
          }
          if (call.name === LIVE_FAST_ACTION_TOOL_NAME) {
            if (!fastDeclared) {
              results[index] = { callId: call.callId, ok: false, text: "这通电话没有声明电脑动作快通道，所以不能直接执行鼠标动作。没有执行任何动作；请改用 mengbot_operate。" };
              continue;
            }
            // Structured pointer gestures: execute directly in the desktop host, never as a bot turn.
            pendingFast.push({ slot: index, call });
            continue;
          }
          if (call.name !== MENGBOT_OPERATE_TOOL_NAME) {
            results[index] = { callId: call.callId, ok: false, text: `这通电话只能使用 ${MENGBOT_OPERATE_TOOL_NAME} 或 ${LIVE_FAST_ACTION_TOOL_NAME}，其他工具不能使用。` };
            continue;
          }
          const parsed = parseBridgeRequest(call.arguments);
          if (!parsed.ok) {
            results[index] = { callId: call.callId, ok: false, text: parsed.error };
            continue;
          }
          pending.push({ slot: index, call, request: parsed.request });
        }
        if (!pending.length && !pendingFast.length) { submit(results); return; }
        const delegate = this.#deps.delegate;
        // Fast pointer actions never touch the delegate/bot turn: validated gestures stream straight to the desktop host.
        const runFast = async (item: { slot: number; call: SeeduplexToolCall }): Promise<DomesticToolResult> => {
          const id = item.call.callId;
          // The call may have hung up or reconnected between collecting this event and this gesture's turn in the serial queue.
          if (finished || gen !== generation) return { callId: id, ok: false, text: "这次通话已经结束，动作没有执行，也不会自动重试。" };
          const fastActions = this.#deps.fastActions;
          if (!fastActions) return { callId: id, ok: false, text: "动作快通道在当前环境不可用。没有执行任何动作；请改用 mengbot_operate，由机器人本体通过现有电脑控制工具完成。" };
          // One pointer stream at a time per call: a second overlapping gesture is refused instead of interleaving the two.
          if (fastActionsRunning.size > 0) return { callId: id, ok: false, text: "已经有一条鼠标动作正在执行，这次调用没有执行任何动作。请等待上一条完成后再试，不要重放这次动作。" };
          const controller = new AbortController();
          fastActionsRunning.add(controller);
          const startedAt = Date.now();
          // A lightweight task drives the call bar / orb ("正在操作电脑…"): acting/screen, no local acknowledgment sound
          // (the voice model already answers the person), budget above the executor's own 15 s timeout so this tracker
          // can never time out first. Its terminal phase follows the tool verdict, and forgetting it always stops timers.
          const record = beginTask({ stage: "acting", step: "screen" }, {
            softTimeoutMs: LIVE_FAST_MAX_TOTAL_MS + 5_000, patienceMs: LIVE_FAST_MAX_TOTAL_MS + 5_000, requestAck: false,
          });
          let terminal: "completed" | "failed" | "cancelled" = "failed";
          log(`[live] fast action start id=${id.slice(0, 48)} task=${record.id}`);
          try {
            const result = await fastActions.run({ callId: `fast-${randomUUID()}`, rawArguments: item.call.arguments, allowed, signal: controller.signal });
            log(`[live] fast action done id=${id.slice(0, 48)} ok=${result.ok} ms=${Date.now() - startedAt} chars=${result.text.length}`);
            terminal = result.ok ? "completed" : result.code === "cancelled" ? "cancelled" : "failed";
            return { callId: id, ok: result.ok, text: result.text };
          } catch (error) {
            log(`[live] fast action failed: ${error instanceof Error ? error.message : String(error)}`);
            terminal = "failed";
            return { callId: id, ok: false, text: "动作执行时出错了，这次动作没有完成，也不会自动重试。请如实告诉用户，并先确认电脑当前状态。" };
          } finally {
            fastActionsRunning.delete(controller);
            if (!record.tracker.finished) {
              // A tracker hard timeout (only possible with an overridden executor budget) is retracted to cancelled so no
              // non-terminal task is left behind after the gesture is over.
              if (!record.tracker.finish(terminal) && record.tracker.phase === "timed_out") record.tracker.finish("cancelled");
            }
            record.done = true;
            forgetTask(record);
          }
        };
        const runOne = async (item: { slot: number; call: SeeduplexToolCall; request: string }): Promise<DomesticToolResult> => {
          const id = item.call.callId;
          if (!delegate) return { callId: id, ok: false, text: "机器人后端当前不可用，无法代办这次请求。" };
          log(`[live] tool call start id=${id.slice(0, 48)} timeoutMs=${toolTimeoutMs} patienceMs=${toolPatienceMs}`);
          latency.mark("tool.delegate_started", { since: ["tool.call_received"] });
          let hardResolve: (() => void) | undefined;
          const hardDeadline = new Promise<{ hardTimedOut: true }>((resolve) => { hardResolve = () => resolve({ hardTimedOut: true }); });
          const record = beginTask({ stage: "thinking", step: "think" }, { softTimeoutMs: toolTimeoutMs, patienceMs: toolPatienceMs });
          record.onHardTimeout = () => hardResolve?.();
          const { controller } = record;
          const cancelled = new Promise<{ cancelled: true }>((resolve) => {
            if (controller.signal.aborted) resolve({ cancelled: true });
            else controller.signal.addEventListener("abort", () => resolve({ cancelled: true }), { once: true });
          });
          const work = Promise.resolve().then(() => delegate({
            botId: target.botId, threadId: target.threadId, delegationId: id,
            objective: item.request, context: [], timeoutMs: toolTimeoutMs, patienceMs: toolPatienceMs,
            callId, tool: MENGBOT_OPERATE_TOOL_NAME, signal: controller.signal,
            ...(config.gateway ? { gatewayProtocol: config.gateway.protocol } : {}),
            onProgress: (progress: LiveDelegateProgress) => {
              if (record.cancelled || record.done) return;
              record.tracker.progress(progress);
            },
          })).then((value) => ({ value }), (error: unknown) => ({ error }));
          const outcome = await Promise.race([work, hardDeadline, cancelled]);
          if (finished || gen !== generation) {
            record.tracker.dispose();
            forgetTask(record);
            return { callId: id, ok: false, text: "这次通话已经结束，请求结果未回传。" };
          }
          if ("cancelled" in outcome || controller.signal.aborted) {
            record.cancelled = true;
            record.done = true;
            // A task already shown as timed out is retracted to cancelled; an active one emits its cancelled terminal once.
            if (record.timedOut) record.tracker.cancelLate(); else record.tracker.finish("cancelled");
            forgetTask(record);
            latency.mark("tool.delegate_cancelled", { since: ["tool.call_received", "tool.delegate_started"], fields: { seq: record.seq, softTimedOut: record.timedOut } });
            log(`[live] tool call cancelled seq=${record.seq}`);
            return { callId: id, ok: false, text: "用户已经打断并取消了这件事，不再等结果了。请简短确认已取消，不要声称已经完成。" };
          }
          if ("hardTimedOut" in outcome) {
            // Hard timeout: the voice model is told honestly that the result has not arrived yet. The bot turn is NOT
            // killed; if its terminal answer still lands in the store we emit one late_completed event for the page.
            record.timedOut = true;
            latency.mark("tool.delegate_timeout", { since: ["tool.call_received", "tool.delegate_started"], fields: { timeoutMs: toolPatienceMs, seq: record.seq } });
            log(`[live] tool call timeout id=${id.slice(0, 48)}`);
            void work.then((settled) => {
              const lateText = "value" in settled && typeof settled.value === "string" ? settled.value.trim() : "";
              if (finished || gen !== generation || record.cancelled) { forgetTask(record); return; }
              if (lateText) {
                record.tracker.late(lateText);
                log(`[live] tool call late result seq=${record.seq} chars=${lateText.length}`);
              }
              forgetTask(record);
            });
            return { callId: id, ok: false, text: "这件事执行超时了：它还在后台继续，只是超过了这次等待的上限，暂时还没拿到结果。请如实告诉用户还没有办成，可以继续等，也可以取消，不要声称已经完成。" };
          }
          if ("error" in outcome) {
            record.done = true;
            record.tracker.finish("failed");
            forgetTask(record);
            latency.mark("tool.delegate_failed", { since: ["tool.call_received", "tool.delegate_started"], fields: { seq: record.seq } });
            log(`[live] tool call failed: ${outcome.error instanceof Error ? outcome.error.message : String(outcome.error)}`);
            return { callId: id, ok: false, text: outcome.error instanceof LiveDelegateRefusal ? outcome.error.message : "执行时出错了，这次请求没有完成。" };
          }
          const text = typeof outcome.value === "string" ? outcome.value.trim() : "";
          if (!text) {
            record.done = true;
            // A null answer means the delegate gave up at its own deadline; blank text is an empty/failed answer.
            if (outcome.value === null) record.tracker.finish("timed_out"); else record.tracker.finish("failed");
            forgetTask(record);
            latency.mark("tool.delegate_empty", { since: ["tool.call_received", "tool.delegate_started"], fields: { seq: record.seq } });
            log(`[live] tool call no answer id=${id.slice(0, 48)}`);
            return { callId: id, ok: false, text: "这次请求没有拿到结果（可能超时或被中断），请不要说已经完成。" };
          }
          record.done = true;
          record.tracker.finish("completed");
          forgetTask(record);
          latency.mark("tool.delegate_returned", { since: ["tool.call_received", "tool.delegate_started"], fields: { chars: text.length, ok: true, seq: record.seq } });
          log(`[live] tool call done id=${id.slice(0, 48)} chars=${text.length}`);
          return { callId: id, ok: true, text };
        };
        // Delegations run in parallel with each other; fast gestures in this event run one after another (a single pointer
        // stream), and all results go back together in one frame once everything has settled.
        const delegated = Promise.all(pending.map(async (item) => ({ slot: item.slot, result: await runOne(item) })));
        const fastSerial = pendingFast.reduce<Promise<void>>((chain, item) => chain.then(async () => {
          results[item.slot] = await runFast(item);
        }), Promise.resolve());
        void Promise.all([delegated, fastSerial]).then(([settled]) => {
          if (finished || gen !== generation) return;
          for (const entry of settled) results[entry.slot] = entry.result;
          submit(results);
        });
      };

      const scheduleReconnect = (reason: string): void => {
        if (finished || retryTimer !== null) return;
        generation += 1;
        // Tasks belonged to the vendor session that just dropped: stop their timers and drop their late results.
        disposeTasks("reconnect");
        abortFastActions();
        const dropped = session;
        session = null;
        if (dropped) { try { dropped.close("reconnecting"); } catch { /* already gone */ } }
        // A gateway refusal because the balance cannot cover the call (HTTP 402 / 余额不足) is final: retrying would
        // only fail again and would present an account problem as a flaky network. Report it and keep the line open.
        if (isInsufficientBalanceReason(reason)) {
          awaitingReconnect = false;
          log(`[live] reconnect result=failed reason=insufficient_balance keepingOpen=1`);
          send(JSON.stringify({ kind: "status", state: "failed", reason }));
          send(JSON.stringify({ kind: "warning", code: "insufficient_balance", reason }));
          return;
        }
        if (retries >= retry.maxAttempts) {
          // Out of automatic attempts: say so plainly, keep the page socket and microphone alive.
          // This is an error state for the person to see or hang up from, never a silent hang-up.
          awaitingReconnect = false;
          log(`[live] reconnect result=failed attempts=${retries} maxAttempts=${retry.maxAttempts} keepingOpen=1`);
          log(`[live] warning code=reconnect_exhausted attempts=${retries} keepingOpen=1`);
          send(JSON.stringify({ kind: "status", state: "failed", reason }));
          send(JSON.stringify({ kind: "warning", code: "reconnect_exhausted", reason }));
          return;
        }
        retries += 1;
        awaitingReconnect = true;
        const delayMs = Math.min(retry.maxDelayMs, retry.baseDelayMs * 2 ** (retries - 1));
        // Diagnostics: attempt counts and delays only, never the provider's reason text.
        log(`[live] reconnect attempt=${retries}/${retry.maxAttempts} delayMs=${delayMs}`);
        send(JSON.stringify({ kind: "status", state: "reconnecting", reason, attempt: retries, maxAttempts: retry.maxAttempts }));
        send(JSON.stringify({ kind: "reconnecting", attempt: retries, maxAttempts: retry.maxAttempts, delayMs, reason }));
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!finished) {
            log(`[live] reconnect start attempt=${retries}/${retry.maxAttempts}`);
            startSession();
          }
        }, delayMs);
        (retryTimer as unknown as { unref?: () => void }).unref?.();
      };

      const onOpenFailure = (error: unknown): void => {
        const reason = error instanceof Error ? error.message : String(error);
        if (!everReady) { end(reason); return; }
        scheduleReconnect(reason);
      };

      const handleUpstreamEvent = (gen: number, event: DomesticEvent): void => {
        if (finished || gen !== generation) return;
        if (event.kind === "audio") {
          // First audio chunk of a reply: after a tool result this is the model's spoken continuation.
          if (!latencyReplyAudioSeen) {
            latencyReplyAudioSeen = true;
            latency.mark("model.first_audio_received", {
              since: latencyAwaitingContinuation ? ["tool.results_submitted", "asr.user_final"] : ["asr.user_final", "call.ready"],
              fields: { bytes: event.pcm.length, continuation: latencyAwaitingContinuation },
            });
            latencyAwaitingContinuation = false;
          }
          // The context travels immediately before its PCM frame as its own control message; legacy
          // clients ignore the unknown kind and still receive the untouched binary audio.
          if (event.context) send(JSON.stringify({ kind: "audio.context", context: event.context }));
          send(event.pcm);
        } else if (event.kind === "ready") {
          const recoveredAfter = retries;
          if (!everReady) latency.mark("call.ready");
          everReady = true;
          retries = 0;
          if (awaitingReconnect) {
            awaitingReconnect = false;
            log(`[live] reconnect result=ok attempts=${recoveredAfter}`);
            send(JSON.stringify({ kind: "status", state: "reconnected" }));
          }
          send(JSON.stringify({ kind: "ready", provider: provider?.name ?? "", inputRate: provider?.inputRate ?? 16_000, outputRate: provider?.outputRate ?? 24_000, ...(event.video === true ? { video: true } : {}) }));
        } else if (event.kind === "transcript") {
          keepSpoken(event.role, event.text);
          if (event.role === "user" && event.final === true) {
            latencyReplyAudioSeen = false;
            latencyAwaitingContinuation = false;
            latency.mark("asr.user_final", { since: ["asr.user_partial_first", "call.ready"], fields: { chars: event.text.length } });
          } else if (event.role === "user" && !latencyReplyAudioSeen && !latencyPartialMarked) {
            latencyPartialMarked = true;
            latency.mark("asr.user_partial_first", { since: ["call.ready"] });
          }
          // Pass MOSS finality metadata through intact so the page can decide whether a final user
          // utterance is a hang-up request. Other providers omit both fields and keep their old frames.
          // Defensive: assistant captions are never final, even if a session handed one over as final.
          const final = event.role === "assistant" && event.final === true ? false : event.final;
          const transcriptKind = event.transcriptKind ?? (event.role === "assistant" && event.final === true ? "output.done" : undefined);
          send(JSON.stringify({
            kind: "transcript", role: event.role, text: event.text,
            ...(final !== undefined ? { final } : {}),
            ...(transcriptKind !== undefined ? { transcriptKind } : {}),
            ...(event.delta === true ? { delta: true } : {}),
          }));
        } else if (event.kind === "interrupted") {
          const context: DomesticAudioContext = {};
          if (event.context?.runId) context.runId = event.context.runId;
          if (event.context?.turnId) context.turnId = event.context.turnId;
          if (event.context?.chunkId) context.chunkId = event.context.chunkId;
          send(JSON.stringify({
            kind: "interrupted",
            ...(Object.keys(context).length ? { context } : {}),
            ...(event.reason ? { reason: event.reason } : {}),
          }));
        } else if (event.kind === "warning") {
          send(JSON.stringify({
            kind: "warning", code: event.code, reason: event.reason,
            ...(event.providerCode ? { providerCode: event.providerCode } : {}),
          }));
        } else if (event.kind === "delegation") {
          handleDelegation(gen, event.delegation);
        } else if (event.kind === "tool-call") {
          handleToolCalls(gen, event.calls);
        } else if (event.kind === "disconnected" || event.kind === "ended") {
          // A vendor session that had been ready never ends the call by itself. Before the first
          // ready, an ended event is the vendor's clear explanation of why no session could open.
          if (!everReady) { end(event.reason); return; }
          scheduleReconnect(event.reason);
        }
        // voice_changed / configured are handshake receipts consumed inside the MOSS session.
      };

      const startSession = (): void => {
        if (finished) return;
        const gen = generation + 1;
        generation = gen;
        let opening: Promise<DomesticSession>;
        try {
          opening = open(config, (event) => handleUpstreamEvent(gen, event));
        } catch (error) {
          onOpenFailure(error);
          return;
        }
        void Promise.resolve(opening).then((opened) => {
          if (finished || gen !== generation) { try { opened.close(); } catch { /* already gone */ } return; }
          session = opened;
          if (mutedChoice !== undefined) {
            try { opened.setMuted?.(mutedChoice); } catch { /* the session may already be gone */ }
          }
        }, (error: unknown) => {
          if (finished || gen !== generation) return;
          onOpenFailure(error);
        });
      };

      // Listen before awaiting open: the renderer may unload or hang up while the vendor is still handshaking.
      ws.on("message", (data, isBinary) => {
        if (isBinary) {
          // Audio cannot be sent before the session exists. While reconnecting `session` is null, and a
          // new vendor session drops microphone frames until its own configuration has been confirmed.
          session?.sendPcm(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
          return;
        }
        let control: Record<string, unknown>;
        try {
          const parsed: unknown = JSON.parse(String(data));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
          control = parsed as Record<string, unknown>;
        } catch { return; }
        if (control.type === "ack") {
          // Receipts must carry the chunk ids the page was given; nothing is guessed or filled in here.
          const context = parseDomesticAudioContext(control.context);
          if (context) session?.acknowledgePlayed(context);
        } else if (control.type === "interrupt") {
          // The person interrupted: stop the reply, lift any pointer button a fast gesture is holding, and report what was heard.
          abortFastActions();
          session?.interrupt(playedMsOf(control.playedMs), parseDomesticAudioContext(control.context));
        } else if (control.type === "interrupt-ack") {
          // The player stopped after a vendor stop/interrupt and reports its real progress.
          // Missing, null, empty or partial context objects still reach the session: MOSS falls back
          // to its current open reply when no ids were supplied (a gap after the last acknowledged chunk).
          // A malformed non-object context is ignored rather than treated as "no context".
          const rawContext = control.context;
          const validShape = rawContext === undefined || rawContext === null || (typeof rawContext === "object" && !Array.isArray(rawContext));
          if (validShape) session?.reportStopped?.(parseDomesticAudioContext(rawContext) ?? {}, playedMsOf(control.playedMs));
        } else if (control.type === "mute" && typeof control.muted === "boolean") {
          mutedChoice = control.muted;
          setTasksMuted(control.muted);
          session?.setMuted?.(control.muted);
        } else if (control.type === "cancel_task") {
          const cancelled = cancelTasks(typeof control.id === "string" && control.id ? control.id : undefined);
          abortFastActions();
          log(`[live] task cancel requested count=${cancelled}`);
        } else if (control.type === "cancel_fast_actions") {
          // Explicit takeover/cancel for pointer gestures only (e.g. the person grabbed the mouse or pressed a stop control).
          abortFastActions();
          log("[live] fast actions cancel requested");
        } else if (control.type === "task_wait") {
          extendTasks(typeof control.id === "string" && control.id ? control.id : undefined);
        } else if (control.type === "video_frame") {
          // Camera uplink: only a complete JPEG within the shared budget reaches the AV session. Base64 is decoded,
          // validated and handed off; it is never logged, echoed or written to disk. The session enforces <=2 FPS.
          videoFramesReceived += 1;
          if (typeof control.image === "string" && typeof session?.sendVideoFrame === "function") {
            const jpeg = decodeDoubaoAvBase64(control.image, DOUBAO_AV_JPEG_BUDGET_BYTES);
            if (jpeg && isValidDoubaoAvJpeg(jpeg, DOUBAO_AV_JPEG_BUDGET_BYTES) && session.sendVideoFrame(jpeg)) {
              videoFramesForwarded += 1;
              if (videoFramesForwarded === 1 || videoFramesForwarded % 20 === 0) {
                log(`[live] video frames forwarded count=${videoFramesForwarded} bytes=${jpeg.byteLength}`);
              }
            }
          }
        } else if (control.type === "video_gate" && typeof control.enabled === "boolean") {
          // Local privacy gate: closing it drops any already-encoded frames and blocks further camera sends.
          session?.setVideoGate?.(control.enabled);
        } else if (control.type === "close") end("hung up");
      });
      ws.on("close", () => {
        if (finished) return;
        // The page socket went away without a hang-up frame (tab crashed, network lost, process killed): still finish
        // the call exactly once, so rememberCall writes the transcript back and nothing leaks.
        end("connection-lost", { fromRendererSocket: true });
      });
      startSession();
    });
  }

  close(): void {
    this.#server.close();
  }
}
