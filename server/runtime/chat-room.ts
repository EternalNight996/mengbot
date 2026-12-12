// server/runtime/chat-room.ts
// chat.ts 的 room 域小簇。
import { type PersonName, speakerOf } from "../replies.ts";
import { store, CLOUD_TEAM, cfg } from "./context.ts";
import { createRoomAccess } from "../host/room-access.ts";
import { teamHost } from "./persons.ts";
import { lookedAfterBy } from "../host/looked-after.ts";
import { type GroupRecord, type BotRecord, type Message } from "../store.ts";
import { createRoomTurnLevels } from "../room/room-turn-level.ts";
import { RoomTurnStallRegistry } from "../room/room-turn-timeout.ts";
import { createRoomSessions } from "../host/room-sessions.ts";

export function roomPeople(threadId: string, userName: PersonName): string {
  const lines = store.messagesFor(threadId).filter((line) => line.role === "user" && !line.peerAsk && !line.aside).slice(-200);
  const names = [...new Set(lines.map((line) => speakerOf(userName, line)))];
  return names.length ? `the people in this group chat (${names.join(", ")})` : "the people in this group chat";
}

export const { roomRootProblem, roomHandoffProblem, roomHandoffTarget, roomSetupPending, roomTalks, laneRoomThread } = createRoomAccess({ store, privateTo: (threadId) => teamHost.privateTo(threadId), lookedAfterBy: (bot) => (CLOUD_TEAM ? lookedAfterBy(bot, teamHost.personName) : null) });

export function roomHeld(group: GroupRecord | null | undefined, botId: string): boolean {
  return Boolean(group && !group.dm && group.holds?.[botId]);
}

export const roomTurnLevels = createRoomTurnLevels();

export const roomStallCompletions = new RoomTurnStallRegistry();

export const roomSessions = createRoomSessions({ settings: () => cfg.context, messagesFor: (threadId) => store.messagesFor(threadId) });

export function roomTurnBrief(threadId: string, bot: BotRecord, hop: number, latestUser: Message | undefined): string {
  const mention = hop > 0
    ? [...store.activePath(threadId)].reverse().find((m) => m.role === "bot" && m.kind === "text" && Boolean(m.text) && m.from !== undefined && m.from.botId !== bot.id)
    : undefined;
  if (mention?.from) return `Mentioned by ${mention.from.name} (hop ${hop}): ${mention.text ?? ""}`;
  return latestUser?.text ?? "";
}
