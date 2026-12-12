// server/runtime/turns.ts
// 回合（turn）编排：群聊回合、回复捕获、上下文重放。
import { type RoomRoundLine } from "../host/room-jobs.ts";
import { type HandedRun } from "../host/acting-person.ts";
import { type LiveGoalRun } from "../host/goal-cards.ts";
import { type PersonName, speakerOf, transcriptText } from "../replies.ts";
import { store } from "./context.ts";
import { peerName } from "../peer/peer-roster.ts";
import { lineNote } from "../provenance-label.ts";
import { escapeNotes } from "../peer/peer-provenance.ts";

import { type GroupRecord } from "../store.ts";
import { type CaptureTurn, type RoomLine } from "../memory/memory-capture.ts";
import { extractTurnImages } from "../turn/turn-images.ts";
import { type GoalStepOutcome } from "../group/group-goal-run.ts";
import { type HostTurnResult } from "../coordinator.ts";

export type GroupTurnOperation = {
  id: string;
  threadId: string;
  botIds: Set<string>;
  cancelled: boolean;
  cancellation: AbortController;
  providerHandshakePending: boolean;
  queuedQueueIds?: string[];
  line?: RoomRoundLine;
  /** The person's room line this run answers (its member turns, mentions included, act for whoever wrote it), or the handed-on work it does. */
  requestMessageId?: string; handedFor?: HandedRun;
  goalRun?: LiveGoalRun;
};

export const groupTurnOperations = new Map<string, Set<GroupTurnOperation>>();

export const groupSpeakers = new Map<string, { botId: string; name: string; color: string; since?: number }>();

export function heldReplayFor(groupId: string, threadId: string, botId: string, userName: PersonName, roomContext: string): { block: string; messageIds: string[] } {
  const entries = (store.group(groupId)?.heldMessages?.[botId] ?? []).filter((entry) => entry.threadId === threadId);
  if (!entries.length) return { block: "", messageIds: [] };
  const messages = store.messagesFor(threadId);
  const byId = new Map(messages.map((message) => [message.id, message]));
  const lines = entries.flatMap((entry) => {
    const message = byId.get(entry.messageId);
    if (!message?.text) return [];
    const speaker = message.role === "user" ? speakerOf(userName, message) : message.from ? peerName(message.from.name) : "Bot";
    const heldNote = lineNote(message, { shared: false, name: () => speaker }), line = `${heldNote ? `${heldNote}\n` : ""}${speaker}: ${escapeNotes(transcriptText(message, byId, userName)).slice(0, 1_000)}`;
    return roomContext.includes(line) ? [`${speaker}: (in the conversation above) ${escapeNotes(message.text).slice(0, 120)}`] : [line];
  });
  return {
    block: lines.length
      ? `\n\nYou were stopped (held) in this room and have just been brought back. While you were held, these messages were addressed to you:\n${lines.join("\n")}`
      : "",
    messageIds: entries.map((entry) => entry.messageId),
  };
}

export function activeGroupTurnForBot(botId: string): { group: GroupRecord; threadId: string } | null {
  for (const group of store.groups) {
    for (const operation of groupTurnOperations.get(group.id) ?? []) {
      if (!operation.cancelled && operation.botIds.has(botId)) {
        return { group, threadId: operation.threadId };
      }
    }
    for (const [threadId, speaker] of groupSpeakers) {
      if (speaker.botId !== botId) continue;
      const ownsThread = group.dm
        ? group.threadId === threadId
        : Boolean(store.groupTaskByThread(group.id, threadId));
      if (ownsThread) return { group, threadId };
    }
    if (group.busyBotId === botId) {
      return { group, threadId: group.threadId };
    }
  }
  return null;
}

export const ROOM_CAPTURE_LINES = 12;

export function captureRoomTurnFor(threadId: string, botId: string, turnId: string): CaptureTurn | null {
  const path = store.activePath(threadId);
  const replyAt = path.findLastIndex((message) => message.role === "bot" && message.kind === "text" && message.turnId === turnId && message.from?.botId === botId);
  if (replyAt < 0) return null;
  const lastSpoke = path.slice(0, replyAt).findLastIndex((message) => message.role === "bot" && message.kind === "text" && message.from?.botId === botId);
  const lines: RoomLine[] = [];
  for (const message of path.slice(lastSpoke + 1, replyAt)) {
    if (message.kind !== "text" || !message.text?.trim()) continue;
    if (message.role === "user") {
      if (message.peerAsk || message.aside) continue;
      const text = extractTurnImages(message.text).text;
      lines.push(message.sender ? { by: "other", name: message.sender.name, text } : { by: "person", name: "Person", text });
    } else if (message.role === "bot" && message.from && message.from.botId !== botId && !message.webhookPost) {
      lines.push({ by: "peer", name: message.from.name, text: message.text });
    }
  }
  const read = lines.slice(-ROOM_CAPTURE_LINES);
  if (!read.some((line) => line.by !== "peer")) return null;
  return {
    person: read.filter((line) => line.by === "person").map((line) => line.text).join("\n"),
    bot: path[replyAt]!.text ?? "",
    owner: !read.some((line) => line.by === "other"),
    turnId,
    room: read,
  };
}

export type GroupMemberTurnOutcome = GoalStepOutcome;

export type GroupTurnOrchestration = {
  roomHandoffId?: string;
  resumed?: boolean;
  systemInstructions: string;
  turnInstructions?: string;
  liveRoster?: string;
  turnNote?: string;
  turnRestartNote?: string;
  followMentions: boolean;
  result: { replyText?: string; outcome?: GroupMemberTurnOutcome; stopReason?: string | null };
  onClaimed?: () => void;
  onTurnStarted?: (turnId: string) => void;
  coordination?: { id: string; settle: (outcome: HostTurnResult) => void };
  goalRunId?: string;
};
