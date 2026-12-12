import { mentionRanges, type MentionPeer, type MentionPerson } from "@/lib/mentions";

/**
 * 「跳到最近的 @我」。
 *
 * 群聊里被 @ 一次就要翻半天——这里把判据抽成纯函数，界面只负责滚过去。
 * 只算机器人说的话：自己发的不算「被提到」。
 * 是否「@ 的是我」由 mentionRanges 判定：要把自己的名字（profileName）传进去，
 * 它在内部把 @you 和 @<你的名字> 都算成你。
 */
export interface MentionScanRow {
  id: string;
  role?: string;
  kind?: string;
  text?: string;
  at?: number;
  from?: { name?: string };
}

/** 一条「@我」的记录，供清单展示。 */
export interface MentionEntry {
  id: string;
  senderName: string;
  summary: string;
  at?: number;
}

export function mentionsToMe(
  text: string | undefined,
  peers: readonly MentionPeer[],
  person?: MentionPerson,
): boolean {
  if (!text) return false;
  return mentionRanges(text, peers, false, person).some((range) => range.you === true);
}

export function countMentions(
  messages: readonly MentionScanRow[],
  peers: readonly MentionPeer[],
  person?: MentionPerson,
): number {
  let total = 0;
  for (const message of messages) {
    if (message.role === "user") continue;
    if (mentionsToMe(message.text, peers, person)) total += 1;
  }
  return total;
}

/** 最近一条 @我 的消息 id；没有就 null。 */
export function lastMentionId(
  messages: readonly MentionScanRow[],
  peers: readonly MentionPeer[],
  person?: MentionPerson,
): string | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === "user") continue;
    if (mentionsToMe(message.text, peers, person)) return message.id;
  }
  return null;
}

/** 全部 @我 的消息，新→旧。清单和"跳到最近"共用同一套判据。 */
export function mentionEntries(
  messages: readonly MentionScanRow[],
  peers: readonly MentionPeer[],
  person?: MentionPerson,
): MentionEntry[] {
  const entries: MentionEntry[] = [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === "user") continue;
    if (!mentionsToMe(message.text, peers, person)) continue;
    entries.push({
      id: message.id,
      senderName: message.from?.name ?? "机器人",
      summary: (message.text ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
      at: message.at,
    });
  }
  return entries;
}
