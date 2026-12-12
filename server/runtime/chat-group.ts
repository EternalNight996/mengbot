// server/runtime/chat-group.ts
// chat.ts 的 group 域小簇。
import { groupSpeakers, groupTurnOperations, type GroupTurnOperation } from "./turns.ts";
import { type GroupRecord } from "../store.ts";
import { clearCancelledProviderHandshake } from "./chat-cleanup.ts";

export function groupThreadIsWorking(groupId: string, threadId: string): boolean {
  if (groupSpeakers.has(threadId)) return true;
  const activeOps = groupTurnOperations.get(groupId);
  if (activeOps) {
    for (const op of activeOps) {
      if (!op.cancelled && op.threadId === threadId) return true;
    }
  }
  return false;
}

export function groupIsWorking(group: GroupRecord): boolean {
  return Boolean(group.busyBotId) || Boolean(groupTurnOperations.get(group.id)?.size);
}

export const groupQueues = new Map<string, Promise<void>>();

export function groupProviderHandshakeStarted(operation: GroupTurnOperation): void {
  operation.providerHandshakePending = true;
}

export function groupProviderHandshakeSettled(operation: GroupTurnOperation): void {
  operation.providerHandshakePending = false;
  clearCancelledProviderHandshake(operation.threadId, `group:${operation.id}`);
}
