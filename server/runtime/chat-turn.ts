// server/runtime/chat-turn.ts
// chat.ts 的 turn 域小簇。
import { type UsageTrigger } from "../usage/usage-ledger.ts";
import { type HandoffView } from "../coordinator.ts";
import { type Message } from "../store.ts";
import { store } from "./context.ts";
import { type TurnOwner } from "../turn/turn-resources.ts";
import { type Surface } from "../surface.ts";
import { type ParkedTurnAttachment } from "../host/turn-attachments.ts";
import { TurnStops } from "../turn/turn-outcome.ts";

export const turnTriggers = new Map<string, UsageTrigger>();

export function turnRows(node: HandoffView): Message[] {
  const since = node.startedAt ?? node.createdAt;
  const rows = store.activePath(node.threadId).filter((message) => message.at >= since);
  if (!node.groupId) return rows;
  const dm = store.group(node.groupId)?.dm === true;
  return rows.filter((message) => message.from ? message.from.botId === node.botId : dm);
}

export const turnResourceOwners = new Map<string, TurnOwner>();

export const turnPlaces = new Map<string, { botId: string; place: Surface }>();

export const turnAttachmentsByTurn = new Map<string, Array<ParkedTurnAttachment>>();

export const turnContext = new Map<string, { tokens?: number; window?: number }>();

export const turnStops = new TurnStops();
