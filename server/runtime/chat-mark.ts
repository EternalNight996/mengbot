// server/runtime/chat-mark.ts
// chat.ts 的 mark 域小簇。
import { directTurnDispatchClaims } from "./pollers.ts";
import { state } from "./state.ts";
import { store, registry } from "./context.ts";
import { unattendedThreads } from "./chat-cleanup.ts";
import { type BotRecord } from "../store.ts";
import { botForThread } from "./computers.ts";
import { EXTERNAL_CONTEXT_MARKER_PREFIX } from "./chat-misc.ts";
import { randomUUID } from "node:crypto";

export function directTurnClaimIsCurrent(botId: string, claimId: string, threadId: string): boolean {
  const claim = directTurnDispatchClaims.get(threadId);
  return !state.companyShutdown && claim?.id === claimId && claim.botId === botId && store.taskByThread(botId, threadId)?.busy === true;
}

export function markDirectTurnDispatching(botId: string, claimId: string, threadId: string): boolean {
  if (!directTurnClaimIsCurrent(botId, claimId, threadId)) return false;
  directTurnDispatchClaims.set(threadId, { id: claimId, botId, threadId, phase: "dispatching", startedAt: Date.now() });
  return true;
}

export function markUnattended(botId: string, threadId: string) {
  unattendedThreads.set(threadId, { botId, at: Date.now() });
}

export function markTaskContextExternallyUpdated(bot: BotRecord, threadId: string): void {
  const task = store.taskByThread(bot.id, threadId);
  if (!task) return;
  const owner = task.lastInstanceId;
  const record = owner ? task.handedMessages?.[owner] : undefined;
  if (owner && record?.session !== undefined && record.session === task.resumeCursors[owner] &&
    (botForThread(bot.id, threadId) ?? bot).modelSelection.instanceId === owner &&
    registry.get(owner)?.adapter.capabilities.strictResume) return;
  store.patchTask(bot.id, threadId, {
    resumeCursors: {},
    lastInstanceId: `${EXTERNAL_CONTEXT_MARKER_PREFIX}${randomUUID()}`,
  });
}
