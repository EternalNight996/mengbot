// server/runtime/chat-wait.ts
// 等待原语：事件基座、房间成员、VM 更新。
import { store, registry } from "./context.ts";
import { newId } from "../contracts.ts";
import { type GroupTurnOperation } from "./turns.ts";
import { type BotRecord, type Message } from "../store.ts";
import { threadLanguage } from "./persons.ts";
import { serverLine } from "../server-lines.ts";
import { waitForGroupMemberBot } from "./group-members.ts";
import { GROUP_GOAL_WAIT_MAX_MS } from "../group/group-goal-run.ts";
import { type LocalVmTarget } from "../container/container-computer.ts";
import { localVmUpdates } from "./local-vm.ts";

export class DirectTurnSetupCancelled extends Error {}

export function waitEventBase(threadId: string) {
  const selection = store.botByThread(threadId)?.modelSelection, instance = selection ? registry.get(selection.instanceId) : null;
  return { eventId: newId(), provider: instance?.driverKind ?? "harness", ...(instance && selection ? { providerInstanceId: selection.instanceId } : {}), threadId, createdAt: new Date().toISOString() };
}

export async function waitForChatRoomMember(
  operation: GroupTurnOperation,
  threadId: string,
  bot: BotRecord,
): Promise<"run" | "skip" | "stop"> {
  const language = threadLanguage(threadId), waitTool = {
    name: serverLine(language, "server.rooms.finishingElsewhere", { bot: bot.name }),
    spoken: serverLine(language, "server.rooms.finishingElsewhereSpoken", { bot: bot.name }),
  };
  let waitChip: Message | undefined;
  const availability = await waitForGroupMemberBot(bot, operation, () => {
    waitChip = store.appendMessage(threadId, {
      role: "bot",
      kind: "activity",
      from: { botId: bot.id, name: bot.name, color: bot.color },
      tool: waitTool,
    });
  });
  switch (availability) {
    case "ready":
      if (waitChip) store.patchMessage(threadId, waitChip.id, { tool: { ...waitTool, ok: true } });
      operation.botIds.add(bot.id);
      return "run";
    case "cancelled":
      return "stop";
    case "unavailable":
      store.appendMessage(threadId, {
        role: "bot",
        kind: "activity",
        from: { botId: bot.id, name: bot.name, color: bot.color },
        tool: { name: serverLine(language, "server.rooms.unavailable", { bot: bot.name }), ok: false },
      });
      return "skip";
    case "timed_out": {
      const minutes = Math.max(1, Math.round(GROUP_GOAL_WAIT_MAX_MS / 60_000));
      const name =
        serverLine(language, minutes === 1 ? "server.rooms.stayedBusy.one" : "server.rooms.stayedBusy.many", { bot: bot.name, count: minutes });
      if (waitChip) store.patchMessage(threadId, waitChip.id, { tool: { name, ok: false } });
      else {
        store.appendMessage(threadId, {
          role: "bot",
          kind: "activity",
          from: { botId: bot.id, name: bot.name, color: bot.color },
          tool: { name, ok: false },
        });
      }
      return "skip";
    }
  }
}

export function waitForLocalVmUpdate(target: LocalVmTarget, threadId: string, isCurrent: () => boolean, from?: Message["from"]): Promise<void> {
  return localVmUpdates.waitFor(target, { isCurrent, cancelled: () => new DirectTurnSetupCancelled("turn stopped while its desktop was being updated"),
    announce: (text) => { store.appendMessage(threadId, { role: "bot", kind: "activity", ...(from ? { from } : {}), tool: { name: text } }); } });
}
