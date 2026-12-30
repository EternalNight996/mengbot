// Hang-up write-back of a domestic Live call into the bot's own conversation.
//
// Seeduplex is an end-to-end voice model with no backend turn: nothing it or the person said exists in messages.db while
// the call runs. When the bot's call memory has rememberCall on (the default), the finished call's final transcript is
// appended to the same thread as ordinary user/bot text rows (kind "text", via "call", the call's callId). Those rows:
//   - are normal context messages, so the bot's next text turn and the next call's context assembler both read them;
//   - do NOT start a turn and do NOT trigger title/usage/tool machinery: only store.appendMessage is called;
//   - are written at most once per callId, whichever way the call ended (hang-up frame, crashed page socket, vendor error).
//
// MOSS keeps its existing delegation path: every delegated request and answer is already stored as normal rows by the
// bot's own turn (now carrying the same callId), so writing the whole transcript again would duplicate them. Voice-only
// lines of a MOSS call (greeting, small talk that never reached the bot) are intentionally not written back here.
//
// TODO(long-term memory): these rows are not fed to memory-upkeep/memory-capture, because that pipeline only listens to
// completed normal turns. Distilling stable facts the person explicitly stated on a Seeduplex call needs a dedicated,
// reviewed entry point (user-spoken lines only, opt-in); until then only the conversation archive is updated. A call
// with the action bridge on can still save long-term facts through the bot's own turn (memory_update).
import type { Message } from "../store.ts";

/** Most lines written back for one call; the bridge keeps the same bound on its in-memory transcript. */
export const MAX_CALL_WRITEBACK_LINES = 200;
/** How many finished call ids the write-back remembers to stay idempotent; oldest ids are forgotten first. */
const HANDLED_CALL_IDS = 512;

/** One line as kept by the bridge: role "user" | "assistant" (assistant is stored as the bot's own row). */
export interface CallTranscriptLine { readonly role: string; readonly text: string }

export interface CallTranscriptWritebackInput {
  /** The conversation the call belonged to. */
  threadId: string;
  /** The bridge's fresh per-call id. */
  callId: string;
  /** Effective protocol the call spoke. Only end-to-end Seeduplex/SeedRealtime transcripts are written as text rows. */
  protocol?: "moss" | "seeduplex" | "seed-realtime" | "openai-ws";
  /** The bot's resolved live.roles[botId].memory.rememberCall. */
  rememberCall: boolean;
  /** What was said, in order, as the bridge collected it. */
  spoken: readonly CallTranscriptLine[];
}

export interface CallTranscriptWritebackResult {
  /** Number of rows appended. */
  written: number;
  /** Why nothing was written; absent when rows were written. */
  skipped?: "duplicate" | "remember-off" | "empty" | "not-seeduplex" | "invalid";
}

export interface CallTranscriptWritebackDeps {
  /** store.appendMessage: persists as the bot's own row with redaction of bot-authored text and no engine turn. */
  appendMessage(threadId: string, message: Omit<Message, "id" | "at">): Message;
  /** Extra redaction (e.g. redactSecretsInText) applied to every spoken line before it is stored. */
  scrub?: (text: string) => string;
}

/**
 * Returns the hang-up handler: call it with the finished call's transcript; calling it again for the same callId is a
 * no-op returning { written: 0, skipped: "duplicate" }. The handler never throws for bad input; a failing appendMessage
 * propagates to the caller (which logs it) after the callId has been claimed, so a broken store is not hammered twice.
 */
export function createCallTranscriptWriteback(deps: CallTranscriptWritebackDeps): (input: CallTranscriptWritebackInput) => CallTranscriptWritebackResult {
  const handled = new Set<string>();
  return (input) => {
    const callId = typeof input.callId === "string" ? input.callId.trim() : "";
    const threadId = typeof input.threadId === "string" ? input.threadId.trim() : "";
    if (!callId || !threadId) return { written: 0, skipped: "invalid" };
    if (handled.has(callId)) return { written: 0, skipped: "duplicate" };
    handled.add(callId);
    if (handled.size > HANDLED_CALL_IDS) {
      const oldest = handled.values().next().value;
      if (oldest !== undefined) handled.delete(oldest);
    }
    if (input.rememberCall !== true) return { written: 0, skipped: "remember-off" };
    if (input.protocol !== "seeduplex" && input.protocol !== "seed-realtime") return { written: 0, skipped: "not-seeduplex" };
    const lines = (Array.isArray(input.spoken) ? input.spoken : [])
      .filter((line): line is CallTranscriptLine => Boolean(line) && (line.role === "user" || line.role === "assistant") && typeof line.text === "string")
      .map((line) => ({ role: line.role, text: (deps.scrub ? deps.scrub(line.text) : line.text).replaceAll("\u0000", "").trim() }))
      .filter((line) => line.text)
      .slice(-MAX_CALL_WRITEBACK_LINES);
    if (!lines.length) return { written: 0, skipped: "empty" };
    let written = 0;
    for (const line of lines) {
      deps.appendMessage(threadId, {
        role: line.role === "user" ? "user" : "bot",
        kind: "text",
        text: line.text,
        via: "call",
        callId,
      });
      written += 1;
    }
    return { written };
  };
}
