// Picks up the bot's terminal answer for a spoken (live-call) request the moment the chat store has it.
//
// The call bridge used to poll messagesFor() every 500 ms, which added up to half a second of silence after the bot
// had already finished. The store already announces every appended or patched message through onChange(), so the wait
// is event-driven here; a slow safety timer remains for stores without change events and for missed wake-ups.

/** Fallback/safety interval, also the polling period when the store exposes no change events. */
export const LIVE_ANSWER_POLL_MS = 500;

/** The fields of a stored message that identify a terminal answer to one request. */
export interface LiveAnswerMessage {
  id: string;
  role: string;
  kind: string;
  text?: string;
  turnTerminal?: boolean;
  requestMessageId?: string;
  queueId?: string;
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
}

/** The bot's terminal text answering exactly this request, or undefined while there is none yet. */
export function liveAnswerFor(messages: readonly LiveAnswerMessage[], requestMessageId: string | undefined): string | undefined {
  if (requestMessageId === undefined) return undefined;
  const answer = messages.find((message) => message.role === "bot" && message.kind === "text" && message.turnTerminal === true
    && message.requestMessageId === requestMessageId && typeof message.text === "string" && message.text.trim());
  return answer?.text;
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
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unsubscribe: (() => void) | null = null;
    const finish = (text: string | null) => {
      if (settled) return;
      settled = true;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      const stop = unsubscribe;
      unsubscribe = null;
      try { stop?.(); } catch { /* a store may already be torn down */ }
      resolve(text);
    };
    const inspect = (): void => {
      if (settled) return;
      let messages: readonly LiveAnswerMessage[];
      try { messages = store.messagesFor(input.threadId); } catch { return; }
      if (requestMessageId === undefined && queueId !== undefined) {
        // A queued request gets its own user row later; the bot's answer points at that row's id.
        const queuedRow = messages.find((message) => message.role === "user" && message.kind === "text" && message.queueId === queueId);
        if (queuedRow) requestMessageId = queuedRow.id;
      }
      const answer = liveAnswerFor(messages, requestMessageId);
      if (answer !== undefined) { finish(answer); return; }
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
