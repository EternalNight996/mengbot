// Picks up the bot's terminal answer for a spoken (live-call) request the moment the chat store has it.
//
// The call bridge used to poll messagesFor() every 500 ms, which added up to half a second of silence after the bot
// had already finished. The store already announces every appended or patched message through onChange(), so the wait
// is event-driven here; a slow safety timer remains for stores without change events and for missed wake-ups.
import { screenTouchingTool } from "../../shared/tool-surface.ts";
import type { LiveDelegateProgress } from "../../shared/live-feedback.ts";

/** Fallback/safety interval, also the polling period when the store exposes no change events. */
export const LIVE_ANSWER_POLL_MS = 500;

/** The fields of a stored message that identify a terminal answer to one request. */
export interface LiveAnswerMessage {
  id: string;
  at?: number;
  role: string;
  kind: string;
  text?: string;
  turnTerminal?: boolean;
  requestMessageId?: string;
  queueId?: string;
  /** A user message that was interjected into an already-running turn (acceptDirectSend receipt.steered). */
  steered?: boolean;
  via?: string;
  sendId?: string;
  peerAsk?: unknown;
  turnId?: string;
  turnCompletedAt?: number;
  /** Tool activity rows written by a turn: name is read only to choose the coarse "screen"/"tool" category; it is never emitted or logged. */
  tool?: { name?: string; ok?: boolean };
}

/**
 * What a steered follow-up needs to be matched to the final reply of the turn it was folded into.
 * The baseline is snapshotted BEFORE acceptDirectSend: any bot text already terminal then is an older final and can
 * never satisfy this wait. A still-streaming bot text message from the current turn existed before the baseline with
 * turnTerminal unset and becomes terminal only later, so it is matched by its id not being in the baseline.
 */
export interface LiveSteeredWait {
  /** User row id returned as receipt.message.id for the steered send. */
  steerMessageId: string;
  /** When the steered row was accepted (epoch ms); recorded for diagnostics and ordering. */
  acceptedAt: number;
  /** Ids of bot text messages that were already turnTerminal before the message was sent. */
  terminalBaselineIds: readonly string[];
  /** Original request id owning the running turn (directRequestOwners at acceptance), when known. */
  turnRequestMessageId?: string;
}

/** What acceptDirectSend answers for a spoken request: started, steered into a busy turn, or queued behind it. */
export type LiveSendReceipt =
  | { ok: true; threadId: string; message: LiveAnswerMessage; steered?: boolean }
  | { ok: true; queued: true; queueId: string; threadId: string };

/** How one receipt is matched: by its own user row (accepted / queued), or by the joined turn (steered). */
export interface LiveReceiptPlan {
  mode: "accepted" | "queued" | "steered";
  requestMessageId?: string;
  queueId?: string;
  waitForSteered?: LiveSteeredWait;
}

/**
 * Plans the answer wait for one acceptDirectSend receipt. Steered receipts are NOT treated as unmatched: they wait for
 * the final reply of the turn they joined (or of a fresh turn that later reuses the steered row). A queued receipt
 * (including the fallback when the engine cannot steer) still waits for its queued user row and that row's reply.
 */
export function planLiveReceipt(receipt: LiveSendReceipt, terminalBaselineIds: readonly string[], turnRequestMessageId?: string): LiveReceiptPlan {
  if ("queued" in receipt) return { mode: "queued", queueId: receipt.queueId };
  if (receipt.steered === true) {
    return {
      mode: "steered",
      waitForSteered: {
        steerMessageId: receipt.message.id,
        acceptedAt: receipt.message.at ?? 0,
        terminalBaselineIds,
        ...(turnRequestMessageId !== undefined ? { turnRequestMessageId } : {}),
      },
    };
  }
  return { mode: "accepted", requestMessageId: receipt.message.id };
}

/** Classifies the receipt and waits for its answer with exactly the rules the live delegate uses. */
export function waitForLiveReceipt<Change>(store: LiveAnswerStore<Change>, receipt: LiveSendReceipt, input: {
  threadId: string;
  timeoutMs: number;
  terminalBaselineIds: readonly string[];
  turnRequestMessageId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: LiveDelegateProgress) => void;
  pollMs?: number;
  now?: () => number;
}): Promise<string | null> {
  const plan = planLiveReceipt(receipt, input.terminalBaselineIds, input.turnRequestMessageId);
  return waitForLiveAnswer(store, {
    threadId: input.threadId,
    timeoutMs: input.timeoutMs,
    ...(plan.requestMessageId !== undefined ? { requestMessageId: plan.requestMessageId } : {}),
    ...(plan.queueId !== undefined ? { queueId: plan.queueId } : {}),
    ...(plan.waitForSteered !== undefined ? { waitForSteered: plan.waitForSteered } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
    ...(input.onProgress ? { onProgress: input.onProgress } : {}),
    ...(input.pollMs !== undefined ? { pollMs: input.pollMs } : {}),
    ...(input.now ? { now: input.now } : {}),
  });
}

/** The subset of the chat store this wait needs. `store.ts`'s store satisfies it directly. */
export interface LiveAnswerStore<Change> {
  messagesFor(threadId: string): readonly LiveAnswerMessage[];
  onChange?(listener: (change: Change) => void): () => void;
}

export interface WaitForLiveAnswerInput {
  threadId: string;
  /** The accepted request's message id; omitted when the request was queued and its user row is not written yet. */
  requestMessageId?: string;
  /** For a queued request: the queue id its eventual user row carries. */
  queueId?: string;
  /** How long the whole wait may take, measured from the call (not from the first message). */
  timeoutMs: number;
  /** Safety re-check period. Defaults to LIVE_ANSWER_POLL_MS. */
  pollMs?: number;
  now?: () => number;
  /** Aborted when the person interrupts or takes over the call: stops waiting at once; the bot turn itself is not force-killed here. */
  signal?: AbortSignal;
  /** Called at most once per coarse stage/step change. Only fixed categories are passed, never a tool name or argument. */
  onProgress?: (progress: LiveDelegateProgress) => void;
  /** Present when the request was steered into a busy turn: wait for that turn's final reply after the interjection. */
  waitForSteered?: LiveSteeredWait;
}

const isTerminalReply = (message: LiveAnswerMessage): boolean =>
  message.role === "bot" && message.kind === "text" && message.turnTerminal === true && typeof message.text === "string" && message.text.trim() !== "";

/** Ids of bot replies that were already final at this moment: a steered wait snapshots these before sending. */
export function terminalReplyIds(messages: readonly LiveAnswerMessage[]): string[] {
  return messages.filter((message) => message.role === "bot" && message.kind === "text" && message.turnTerminal === true).map((message) => message.id);
}

/** The bot's terminal text answering exactly this request, or undefined while there is none yet. */
export function liveAnswerFor(messages: readonly LiveAnswerMessage[], requestMessageId: string | undefined): string | undefined {
  if (requestMessageId === undefined) return undefined;
  const answer = messages.find((message) => message.role === "bot" && message.kind === "text" && message.turnTerminal === true
    && message.requestMessageId === requestMessageId && typeof message.text === "string" && message.text.trim());
  return answer?.text;
}

/**
 * Best-effort original request id of the turn that was running when a steer was accepted, read from rows already in
 * the store: the newest running tool activity (not yet answered by a baseline final), then a streaming bot text, then
 * the newest ordinary (non-steered) user row without a baseline reply. The server passes directRequestOwners' id when
 * available; this derivation makes a store-only wait (and tests) behave the same.
 */
export function inferSteeredTurnRequestId(messages: readonly LiveAnswerMessage[], steerMessageId: string, terminalBaselineIds: readonly string[]): string | undefined {
  const baseline = new Set(terminalBaselineIds);
  const answered = new Set<string>();
  for (const message of messages) {
    if (isTerminalReply(message) && baseline.has(message.id) && message.requestMessageId) answered.add(message.requestMessageId);
  }
  const steerIndex = messages.findIndex((message) => message.id === steerMessageId);
  const before = steerIndex >= 0 ? messages.slice(0, steerIndex) : messages;
  const usable = (requestId: string | undefined): requestId is string => Boolean(requestId) && !answered.has(requestId!);
  for (let index = before.length - 1; index >= 0; index -= 1) {
    const message = before[index]!;
    if (message.role === "bot" && message.kind === "activity" && usable(message.requestMessageId)) return message.requestMessageId;
  }
  for (let index = before.length - 1; index >= 0; index -= 1) {
    const message = before[index]!;
    if (message.role === "bot" && message.kind === "text" && message.turnTerminal !== true && usable(message.requestMessageId)) return message.requestMessageId;
  }
  for (let index = before.length - 1; index >= 0; index -= 1) {
    const message = before[index]!;
    if (message.role === "user" && message.kind === "text" && message.steered !== true && !message.peerAsk && !answered.has(message.id)) return message.id;
  }
  return undefined;
}

/**
 * The final reply that answers a steered message.
 *  - A terminal reply addressed to the steered row itself (the runtime requeued it as a fresh turn, reusing the row)
 *    always wins.
 *  - Otherwise the final reply of the turn that was running when the steer was accepted, provided it became terminal
 *    after the baseline snapshot (older finals are excluded by id).
 *  - With no owner id at all (store-only callers), the first newly-terminal reply after the baseline is the only safe
 *    candidate; a direct thread runs one turn at a time.
 */
export function liveSteeredAnswerFor(messages: readonly LiveAnswerMessage[], steer: LiveSteeredWait, inferredTurnRequestId?: string): string | undefined {
  const baseline = new Set(steer.terminalBaselineIds);
  const candidates = messages.filter((message) => isTerminalReply(message) && !baseline.has(message.id));
  if (!candidates.length) return undefined;
  const own = candidates.find((message) => message.requestMessageId === steer.steerMessageId);
  if (own?.text) return own.text;
  const ownerId = steer.turnRequestMessageId ?? inferredTurnRequestId;
  if (ownerId) return candidates.find((message) => message.requestMessageId === ownerId)?.text;
  return candidates.find((message) => message.requestMessageId !== undefined)?.text ?? candidates[0]?.text;
}

/** Tool names that mean the bot is visibly driving the computer rather than working quietly through another tool. */
const SCREEN_ACTIVITY = /computer|screenshot|click|type_text|press_key|scroll|move_cursor|drag|browser_|\bcua\b/i;

/**
 * Coarse, content-free progress for one spoken request, read from the store rows already written by the turn:
 * a still-queued request has no user row yet; a running tool chip (tool.ok not yet set) means acting on the screen or
 * through a tool; between tools — and before the first one — the bot is thinking. Never returns a tool name.
 */
export function liveProgressFor(messages: readonly LiveAnswerMessage[], requestMessageId: string | undefined): LiveDelegateProgress {
  if (requestMessageId === undefined) return { stage: "queued", step: "queue" };
  let activeTool: string | undefined;
  for (const message of messages) {
    if (message.role !== "bot" || message.kind !== "activity" || message.requestMessageId !== requestMessageId) continue;
    const name = typeof message.tool?.name === "string" ? message.tool.name : "";
    if (!name) continue;
    // item.started writes the chip without ok; item.completed patches ok to true/false. Only a running chip is a tool in use.
    if (message.tool?.ok === undefined) activeTool = name;
  }
  if (activeTool !== undefined) {
    const screen = screenTouchingTool(activeTool) || SCREEN_ACTIVITY.test(activeTool) || /操作电脑|电脑操作|屏幕/.test(activeTool);
    return { stage: "acting", step: screen ? "screen" : "tool" };
  }
  return { stage: "thinking", step: "think" };
}

/**
 * Resolves with the terminal answer text for the request, or null when the timeout passes first. Never rejects.
 *
 * Example: `const answer = await waitForLiveAnswer(store, { threadId, requestMessageId, queueId, timeoutMs });`
 * Change listeners and the timer are released before the returned promise settles. The timer is unref'd so a wait
 * abandoned by a disconnected call cannot keep the process alive.
 */
export function waitForLiveAnswer<Change>(store: LiveAnswerStore<Change>, input: WaitForLiveAnswerInput): Promise<string | null> {
  const now = input.now ?? Date.now;
  const pollMs = Math.max(10, Math.round(input.pollMs ?? LIVE_ANSWER_POLL_MS));
  const deadline = now() + Math.max(0, input.timeoutMs);
  let requestMessageId = input.requestMessageId;
  const queueId = input.queueId;
  const steered = input.waitForSteered;
  let steeredTurnRequestId = steered?.turnRequestMessageId;
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unsubscribe: (() => void) | null = null;
    let progressKey = "";
    const finish = (text: string | null) => {
      if (settled) return;
      settled = true;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      input.signal?.removeEventListener("abort", onAbort);
      const stop = unsubscribe;
      unsubscribe = null;
      try { stop?.(); } catch { /* a store may already be torn down */ }
      resolve(text);
    };
    const onAbort = () => finish(null);
    if (input.signal?.aborted) { finish(null); return; }
    input.signal?.addEventListener("abort", onAbort, { once: true });
    const inspect = (): void => {
      if (settled) return;
      let messages: readonly LiveAnswerMessage[];
      try { messages = store.messagesFor(input.threadId); } catch { return; }
      if (requestMessageId === undefined && queueId !== undefined) {
        // A queued request gets its own user row later; the bot's answer points at that row's id.
        const queuedRow = messages.find((message) => message.role === "user" && message.kind === "text" && message.queueId === queueId);
        if (queuedRow) requestMessageId = queuedRow.id;
      }
      if (steered && steeredTurnRequestId === undefined) {
        steeredTurnRequestId = inferSteeredTurnRequestId(messages, steered.steerMessageId, steered.terminalBaselineIds);
      }
      const answer = liveAnswerFor(messages, requestMessageId)
        ?? (steered ? liveSteeredAnswerFor(messages, steered, steeredTurnRequestId) : undefined);
      if (answer !== undefined) { finish(answer); return; }
      // A steered message is already inside the running turn, so its coarse progress follows that turn's activity rows
      // (requestMessageId = the original owner), never the "queued" placeholder of a message still waiting for a row.
      const progress = liveProgressFor(messages, requestMessageId ?? (steered ? steeredTurnRequestId ?? steered.steerMessageId : undefined));
      const key = `${progress.stage}.${progress.step}`;
      if (key !== progressKey) {
        progressKey = key;
        try { input.onProgress?.(progress); } catch { /* an observer must never break the wait */ }
      }
      if (now() >= deadline) finish(null);
    };
    const arm = (): void => {
      if (settled) return;
      const remaining = deadline - now();
      if (remaining <= 0) { finish(null); return; }
      timer = setTimeout(() => {
        timer = null;
        inspect();
        if (!settled) arm();
      }, Math.min(pollMs, remaining));
      (timer as unknown as { unref?: () => void }).unref?.();
    };
    if (typeof store.onChange === "function") {
      try {
        const stop = store.onChange((change) => {
          const info = change as { type?: unknown; threadId?: unknown } | null;
          if (!info || typeof info !== "object") return;
          if ((info.type === "message" || info.type === "message.patch") && info.threadId === input.threadId) inspect();
        });
        if (typeof stop === "function") unsubscribe = stop;
      } catch { unsubscribe = null; }
    }
    // Check what is already stored (the answer may have landed before this wait started), then arm the safety timer.
    inspect();
    if (!settled) arm();
  });
}
