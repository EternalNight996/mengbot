// server/runtime/chat-cleanup.ts
// 各类清理/复位辅助。
import { type Surface } from "../surface.ts";
import { store } from "./context.ts";
import { PendingTurnCancellations } from "../turn/turn-dispatch-guard.ts";
import { turnCheckpoints, turnStartedAt, memoryRowsByThread } from "./routines.ts";
import * as checkpoints from "../checkpoints.ts";

export function clearFailedAutoPin(botId: string, threadId: string, place: Surface): void {
  const pinned = store.taskByThread(botId, threadId);
  if (pinned?.surface === place && pinned.surfaceSource === "auto") {
    store.patchTask(botId, threadId, { surface: undefined, surfaceSource: undefined });
  }
}

export const pendingCancelledProviderHandshakes = new PendingTurnCancellations();

export function clearCancelledProviderHandshake(threadId: string, ownerId: string): void {
  pendingCancelledProviderHandshakes.clear(threadId, ownerId);
}

export function clearHeldReplay(groupId: string, botId: string, messageIds: readonly string[]): void {
  if (!messageIds.length) return;
  const group = store.group(groupId);
  const current = group?.heldMessages?.[botId];
  if (!group || !current) return;
  const remaining = current.filter((entry) => !messageIds.includes(entry.messageId));
  const heldMessages = { ...group.heldMessages };
  if (remaining.length) heldMessages[botId] = remaining;
  else delete heldMessages[botId];
  store.patchGroup(groupId, { heldMessages });
}

export const liveTurnByThread = new Map<string, string>();

export function forgetTurnCheckpoint(threadId: string): void {
  const checkpoint = turnCheckpoints.get(threadId);
  if (!checkpoint) return;
  turnCheckpoints.delete(threadId);
  void checkpoints.release(checkpoint.botId, checkpoint.cwd, checkpoint.pin);
}

export function clearTurnDigestState(threadId: string): void {
  turnStartedAt.delete(threadId);
  forgetTurnCheckpoint(threadId);
  liveTurnByThread.delete(threadId);
  memoryRowsByThread.delete(threadId);
}

export const unattendedThreads = new Map<string, { botId: string; at: number }>();

export function clearUnattended(threadId: string) {
  unattendedThreads.delete(threadId);
}
