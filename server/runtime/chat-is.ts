// server/runtime/chat-is.ts
// chat.ts 的 is 域小簇。
import { store } from "./context.ts";
import { directTurnDispatchClaims, liveDirectClaim } from "./pollers.ts";
import { unattendedThreads } from "./chat-cleanup.ts";
import { UNATTENDED_TTL_MS, EXTERNAL_CONTEXT_MARKER_PREFIX } from "./chat-misc.ts";
import { groupSpeakers } from "./turns.ts";

export function threadBusy(botId: string, threadId: string): boolean {
  const busy = store.taskByThread(botId, threadId)?.busy === true;
  // A claim with no task behind it is a leaked dispatch, not a turn: it stops counting at the TTL.
  return busy || liveDirectClaim(directTurnDispatchClaims.get(threadId), busy) !== undefined;
}

/** The bot has a dispatch in flight that still counts: a claim's own thread runs, or it expired without a task. */
export function botHasDirectDispatch(botId: string): boolean {
  return [...directTurnDispatchClaims.values()].some((claim) =>
    claim.botId === botId && liveDirectClaim(claim, store.taskByThread(claim.botId, claim.threadId)?.busy === true) !== undefined);
}

export function isUnattended(botId?: string | null, threadId?: string): boolean {
  if (!botId) return false;
  if (!threadId) return [...unattendedThreads].some(([id, mark]) => mark.botId === botId && isUnattended(botId, id));
  const mark = unattendedThreads.get(threadId);
  if (!mark || mark.botId !== botId) return false;
  if (Date.now() - mark.at > UNATTENDED_TTL_MS && !threadBusy(botId, threadId) && !groupSpeakers.has(threadId)) {
    unattendedThreads.delete(threadId);
    return false;
  }
  mark.at = Date.now();
  return true;
}

export function isExternalContextMarker(value: string | undefined): boolean {
  return Boolean(value?.startsWith(EXTERNAL_CONTEXT_MARKER_PREFIX));
}
