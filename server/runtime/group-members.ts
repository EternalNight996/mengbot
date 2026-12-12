// server/runtime/group-members.ts
// 群成员机器人：可用性、锁定与等待。
import { RoomMemberLock } from "../room/room-member-lock.ts";
import { type GroupTurnOperation } from "./turns.ts";
import { store } from "./context.ts";
import { type BotRecord } from "../store.ts";
import { GROUP_GOAL_WAIT_MAX_MS } from "../group/group-goal-run.ts";

export const roomMemberLock = new RoomMemberLock();

export type GroupMemberBotAvailability = "ready" | "busy" | "unavailable" | "cancelled" | "timed_out";

export type GroupMemberBotWaitResult = Exclude<GroupMemberBotAvailability, "busy">;

export function groupMemberBotAvailability(botId: string, operation: GroupTurnOperation): GroupMemberBotAvailability {
  if (operation.cancelled || operation.cancellation.signal.aborted) return "cancelled";
  const bot = store.bot(botId);
  if (!bot || bot.hidden) return "unavailable";
  if (bot.busy || roomMemberLock.heldElsewhere(botId, operation.threadId)) return "busy";
  return "ready";
}

export function claimGroupMemberBot(botId: string, operation: GroupTurnOperation): GroupMemberBotAvailability {
  const availability = groupMemberBotAvailability(botId, operation);
  if (availability === "ready") roomMemberLock.claim(botId, operation.threadId);
  return availability;
}

export async function waitForGroupMemberBot(
  bot: BotRecord,
  operation: GroupTurnOperation,
  onWaiting: (detail: string) => void,
): Promise<GroupMemberBotWaitResult> {
  operation.botIds.delete(bot.id);
  const initial = claimGroupMemberBot(bot.id, operation);
  if (initial !== "busy") return initial;
  onWaiting(`${bot.name} is finishing another conversation.`);

  return await new Promise((resolve) => {
    let settled = false;
    let unsubscribe = () => {};
    let unlockSubscription = () => {};
    const finish = (availability: GroupMemberBotWaitResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(waitCap);
      unsubscribe();
      unlockSubscription();
      operation.cancellation.signal.removeEventListener("abort", onAbort);
      resolve(availability);
    };
    const waitCap = setTimeout(() => finish("timed_out"), GROUP_GOAL_WAIT_MAX_MS);
    waitCap.unref?.();
    const check = () => {
      if (settled) return;
      const availability = claimGroupMemberBot(bot.id, operation);
      if (availability !== "busy") finish(availability);
    };
    const onAbort = () => finish("cancelled");
    unsubscribe = store.onChange((change) => {
      if (
        (change.type === "bot" && change.botId === bot.id) ||
        (change.type === "bot.deleted" && change.botId === bot.id)
      ) {
        check();
      }
    });
    // Another room thread handing the member back is not a store change.
    unlockSubscription = roomMemberLock.onRelease((botId) => {
      if (botId === bot.id) check();
    });
    operation.cancellation.signal.addEventListener("abort", onAbort, { once: true });
    // Close the read→subscribe race: the bot may have settled before the listener registered.
    check();
  });
}
