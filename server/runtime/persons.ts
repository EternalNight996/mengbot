// server/runtime/persons.ts
// 人员身份键、语言与主持人判定。
import { createPersonLanguages } from "../host/person-languages.ts";
import { DATA_DIR, saveConfig, loadConfig } from "../config.ts";
import { appLanguage, store, CLOUD_TEAM, cfg } from "./context.ts";
import { ThreadStarters } from "../thread/thread-starters.ts";
import { join } from "node:path";
import { audienceMember } from "../audience.ts";
import { state } from "./state.ts";
import { cloudRoutineAuthors } from "./routines.ts";
import { linePersonKey } from "../host/thread-person.ts";
import { createCloudTeamHost } from "../host/cloud-team-host.ts";
import { engineHomes } from "../engine-homes/engine-homes.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud/cloud-sharing.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { type AdminActor } from "../admin/admin-activity.ts";
import { type RoutineRunTrigger } from "../routines.ts";
import { type WorkOrigin } from "../peer/peer-provenance.ts";
import { type TurnKind } from "../agents/agents-turn.ts";
import { type BotRecord } from "../store.ts";
import { rememberHeldMessage, heldMemberLine } from "../room/room-holds.ts";

export const personLanguages = createPersonLanguages({ dataDir: DATA_DIR, configured: appLanguage });

export const threadLanguage = (threadId: string): string | undefined => personLanguages.forLine(teamConversationPerson(threadId) ?? threadPersonKey(threadId));

export const threadStarters = new ThreadStarters(join(DATA_DIR, "thread-starters.json"));

export function teamConversationPerson(threadId: string): string | undefined {
  const member = audienceMember(teamHost.audienceOf(threadId));
  if (member) return member;
  const run = state.routines?.runForThread(threadId);
  return run ? cloudRoutineAuthors?.writer(run.routineId) : undefined;
}

export function threadPersonKey(threadId: string): string | undefined {
  const thread = store.messagesFor(threadId);
  const owner = directRequestOwners.get(threadId);
  const request = owner?.messageId
    ? thread.find((message) => message.id === owner.messageId)
    : thread.findLast((message) => message.role === "user");
  return linePersonKey(request) ?? threadStarters.get(threadId);
}

export const teamHost = createCloudTeamHost({ team: CLOUD_TEAM, dataDir: DATA_DIR, store: { groupByThread: (threadId) => store.groupByThread(threadId), get bots() { return store.bots; } }, engineHomes, starters: threadStarters, markers: new Set([CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY]), language: appLanguage,
  serverProfile: { read: () => cfg.profile, clear: () => { adminActorScope.exit(() => saveConfig({ profile: { name: "", email: "", aboutMe: "", avatarUrl: "" } })); Object.assign(cfg, loadConfig()); } } });

export const adminActorScope = new AsyncLocalStorage<{ actor: AdminActor; sharedAtStart: boolean } | null>();

export const directRequestOwners = new Map<string, {
  generation: string; messageId?: string; generations: Set<string>; turnId: string | null; stopped?: boolean;
  automation?: RoutineRunTrigger;
  origin?: WorkOrigin; personLine?: true; kind?: TurnKind;
  gmailDrafts?: Set<string>;
}>();

export function noteHeldSkip(groupId: string, threadId: string, bot: BotRecord, messageId: string | undefined): void {
  const group = store.group(groupId);
  const hold = group?.holds?.[bot.id];
  if (!group || !hold) return;
  const heldMessages = messageId
    ? rememberHeldMessage(group.heldMessages, bot.id, { threadId, messageId })
    : group.heldMessages;
  store.patchGroup(groupId, {
    ...(heldMessages !== group.heldMessages ? { heldMessages } : {}),
    ...(hold.noted ? {} : { holds: { ...group.holds, [bot.id]: { ...hold, noted: true } } }),
  });
  if (hold.noted) return;
  store.appendMessage(threadId, {
    role: "bot",
    kind: "activity",
    from: { botId: bot.id, name: bot.name, color: bot.color },
    tool: { name: heldMemberLine(bot.name, threadLanguage(threadId)), ok: false },
  });
}
