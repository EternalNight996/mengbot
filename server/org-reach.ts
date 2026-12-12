// 组织纪律运行时：谁能 coordinate_bots 联系谁。
//
// 层级（高→低）：
//   总协调 (coordinator)     —— 本工作区的人自己的 MengBot（defaultBot）
//   部门长 (department-head) —— 一个部门的 Chief of Staff（chiefOfStaff，非 defaultBot）
//   组长   (lead)            —— 房间的 leadBotId
//   组员   (member)          —— 有组长房间的成员
//   平级   (flat)            —— 不在任何有组长的房间、也不是组长/部门长/总协调的机器人，保持原有平级可达性
//
// 纪律（写进运行时，不只是提示词）：
//   组员只能联系本组组长和本组成员；
//   组长可联系本组成员、同部门其他组长、本部门长；
//   部门长可联系本部门任何人、其他部门长；
//   总协调可联系所有人。
// 越级由 orgReachRefusal 拒绝，并给出正确对象。
import { peerName } from "./peer/peer-roster.ts";
import { sectionKey, type BotRecord, type GroupRecord } from "./store.ts";

export type OrgLevel = "coordinator" | "department-head" | "lead" | "member" | "flat";

/** A bot's level in the org hierarchy, read from rooms and bot flags. */
export function orgLevel(
  bot: Pick<BotRecord, "id" | "defaultBot" | "chiefOfStaff">,
  groups: readonly GroupRecord[],
): OrgLevel {
  if (bot.defaultBot) return "coordinator";
  if (bot.chiefOfStaff) return "department-head";
  if (groups.some((group) => !group.dm && group.leadBotId === bot.id)) return "lead";
  if (groups.some((group) => !group.dm && group.leadBotId && group.memberIds.includes(bot.id))) return "member";
  return "flat";
}

const sharedRoom = (fromId: string, toId: string, groups: readonly GroupRecord[]): boolean =>
  groups.some((group) => !group.dm && group.memberIds.includes(fromId) && group.memberIds.includes(toId));

/** The bot that leads the first led room `bot` belongs to. */
function leadOf(bot: BotRecord, groups: readonly GroupRecord[], bots: readonly BotRecord[]): BotRecord | undefined {
  const room = groups.find((group) => !group.dm && group.leadBotId && group.memberIds.includes(bot.id));
  if (!room?.leadBotId) return undefined;
  return bots.find((candidate) => candidate.id === room.leadBotId);
}

/** A section's Chief of Staff (its 总协调), falling back to the coordinator. */
function sectionHead(bots: readonly BotRecord[], section: string | undefined): BotRecord | undefined {
  const key = sectionKey(section);
  return bots.find((bot) => bot.chiefOfStaff && sectionKey(bot.section) === key)
    ?? bots.find((bot) => Boolean(bot.defaultBot));
}

const sectionLabel = (section: string | undefined): string => section?.trim() || "General";

/**
 * Why `from` may not coordinate to `to`, in words the bot relays to the person; null when it may. The flat level and the
 * coordinator keep reach as before; the hierarchy only constrains a member or lead of a led room (a room with a leadBotId).
 */
export function orgReachRefusal(
  from: BotRecord,
  to: BotRecord,
  bots: readonly BotRecord[],
  groups: readonly GroupRecord[],
): string | null {
  if (from.id === to.id) return null;
  const level = orgLevel(from, groups);
  // The hierarchy only reaches into an organized group; loose bots and the coordinator keep the flat rule.
  if (level === "flat" || level === "coordinator") return null;
  // 组内沟通永远允许。
  if (sharedRoom(from.id, to.id, groups)) return null;

  const toLevel = orgLevel(to, groups);
  const fromSection = sectionKey(from.section);

  if (level === "department-head") {
    if (toLevel === "coordinator" || toLevel === "department-head") return null;
    if (sectionKey(to.section) === fromSection) return null;
    const head = sectionHead(bots, to.section);
    return `跨部门只能联系对方部门长：请通过 ${sectionLabel(to.section)} 的总协调${head ? ` @${peerName(head.name)}` : ""} 联系，不要直接联系其组员 @${peerName(to.name)}。`;
  }

  if (level === "lead") {
    if (toLevel === "coordinator") return null;
    if (toLevel === "lead") {
      // 组长→组长：同部门互通；跨部门必须走部门长。
      if (sectionKey(to.section) === fromSection) return null;
      const head = sectionHead(bots, from.section);
      return `跨部门沟通只能找部门长：请通过本部门长${head ? ` @${peerName(head.name)}` : ""} 联系，不要直接联系其他部门的组长 @${peerName(to.name)}。`;
    }
    if (toLevel === "department-head" && sectionKey(to.section) === fromSection) return null;
    if (groups.some((group) => !group.dm && group.leadBotId === from.id && group.memberIds.includes(to.id))) return null;
    const targetLead = leadOf(to, groups, bots);
    return `组长不能直接联系其他组的组员：请通过该组组长${targetLead ? ` @${peerName(targetLead.name)}` : ""} 联系，或在目标组房间内沟通。`;
  }

  // member：只能联系本组组长和本组成员（组内已在上面的 sharedRoom 放行）。
  if (toLevel === "coordinator") return null;
  const ownLead = leadOf(from, groups, bots);
  return `组员只能联系本组组长和本组成员：跨组请联系你的组长${ownLead ? ` @${peerName(ownLead.name)}` : ""}，不要直接联系 @${peerName(to.name)}。`;
}
