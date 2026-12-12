// server/runtime/routines.ts
// 例行任务（routine）：来源归属、回合摘要、决议发送。
import { CLOUD_HOME, CLOUD_PERSONAL, store, cfg } from "./context.ts";
import { createCloudRoutineAuthors } from "../cloud/cloud-lending.ts";
import { join } from "node:path";
import { DATA_DIR } from "../config.ts";
import { json } from "../harness/http.ts";
import { createHash } from "node:crypto";
import { state } from "./state.ts";
import { createRoutineHoldsHost } from "../host/routine-holds-host.ts";
import { type MemoryJournalEntry } from "../memory/memory-journal.ts";
import { type Message } from "../store.ts";
import { buildTurnDigest, coverageForDriver, toolEvidence, renderDigest } from "../digest.ts";
import { recordHanded, isContextMessage } from "../delta-context.ts";
import { type RoutineRun } from "../routines.ts";
import { canManage } from "../peer/peer-roster.ts";
import { ServerResponse } from "node:http";
import { RoutineRequestService } from "../routine/routine-requests.ts";
import * as checkpoints from "../checkpoints.ts";
import * as composio from "../composio.ts";

export const cloudRoutineAuthors = CLOUD_HOME ? createCloudRoutineAuthors(join(DATA_DIR, "lending-routines.json")) : null;

export const ownerStartedRoutineRuns = new Set<string>();

export const CLOUD_OWNER_KEY = CLOUD_PERSONAL ? `p_${createHash("sha256").update(`cloud-owner:${CLOUD_HOME!.machineId}`).digest("base64url").slice(0, 22)}` : null;

export function withRoutineWriter<T>(writer: string, work: () => T): T {
  const previous = state.routineWriterInFlight;
  state.routineWriterInFlight = writer;
  try { return work(); } finally { state.routineWriterInFlight = previous; }
}

export function cloudOwnersRoutine(routineId: string | undefined): void {
  const routine = routineId ? state.routines?.listRoutines().find((candidate) => candidate.id === routineId) : undefined;
  if (!routine || !cloudRoutineAuthors || !CLOUD_OWNER_KEY) return;
  cloudRoutineAuthors.record(routine.id, routine);
  cloudRoutineAuthors.wrote(routine.id, CLOUD_OWNER_KEY);
}

export function cloudRoutineIsOwners(routineId: string | undefined): boolean {
  const routine = routineId ? state.routines?.listRoutines().find((candidate) => candidate.id === routineId) : undefined;
  if (!routine || !cloudRoutineAuthors || !CLOUD_OWNER_KEY) return false;
  return cloudRoutineAuthors.authored(routine.id, routine) ||
    (cloudRoutineAuthors.writer(routine.id) === CLOUD_OWNER_KEY && !cloudRoutineAuthors.recorded(routine.id));
}

export const routineHolds = CLOUD_HOME ? createRoutineHoldsHost({ dataDir: DATA_DIR, store, mcpServers: () => Object.keys(cfg.mcpServers ?? {}).length, log: (line) => console.warn(line),
  appsConnected: async () => composio.configured(cfg) ? Object.values(await composio.connectedServices(cfg)).some((service) => service.connected) : false }) : null;

export const memoryRowsByThread = new Map<string, MemoryJournalEntry[]>();

export const turnStartedAt = new Map<string, number>();

export const turnCheckpoints = new Map<string, { botId: string; cwd: string; hash: string; pin: string }>();

export async function scheduleTurnDigest(input: {
  botId: string;
  botName: string;
  threadId: string;
  turnId: string;
  driverKind: string | undefined;
  instanceId?: string;
  reply: string;
  from?: Message["from"];
  isCurrent: () => boolean;
  usage?: { input: number; output: number; cachedInput?: number; costUsd?: number | null };
  succeeded?: boolean;
}): Promise<void> {
  const at = Date.now();
  const startedAt = turnStartedAt.get(input.threadId);
  turnStartedAt.delete(input.threadId);
  const checkpoint = turnCheckpoints.get(input.threadId);
  turnCheckpoints.delete(input.threadId);
  const memory = memoryRowsByThread.get(input.threadId) ?? [];
  memoryRowsByThread.delete(input.threadId);
  try {
    if (!input.isCurrent()) return;
    const activities = store.activePath(input.threadId);
    const digest = buildTurnDigest({
      turnId: input.turnId,
      botId: input.botId,
      threadId: input.threadId,
      at,
      durationMs: startedAt ? Math.max(0, at - startedAt) : 0,
      activities,
      memory,
      reply: input.reply,
      ...(input.usage ? { usage: input.usage } : {}),
      hookCoverage: coverageForDriver(input.driverKind, toolEvidence(activities, input.turnId), activities.some(m => m.kind === "activity" && m.turnId === input.turnId && m.tool?.itemId)),
    });
    const message = store.appendMessage(input.threadId, {
        role: "bot",
        kind: "digest",
        text: renderDigest(digest),
        digest,
        turnId: input.turnId,
        requestMessageId: activities.find(message => message.turnId === input.turnId && message.requestMessageId)?.requestMessageId,
        turnSucceeded: input.succeeded,
        ...(input.from ? { from: input.from } : {}),
      }, { kind: "digest.append", key: `${input.threadId}:${input.turnId}` });
    if (input.instanceId && !input.from) {
      const handed = store.taskByThread(input.botId, input.threadId)?.handedMessages?.[input.instanceId];
      if (handed) store.setHandedMessages(input.botId, input.threadId, input.instanceId,
        recordHanded(handed, store.activePath(input.threadId).filter(isContextMessage).map(row => row.id), [message.id]));
    }
    if (!checkpoint) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const capture = async () => {
      return checkpoints.diffWorkingTree(input.botId, checkpoint.cwd, checkpoint.hash, controller.signal);
    };
    let files: Awaited<ReturnType<typeof capture>>;
    try {
      files = await Promise.race([
        capture(),
        new Promise<null>(resolve => { timer = setTimeout(() => { controller.abort(); resolve(null); }, 3_000); }),
      ]);
    } finally {
      clearTimeout(timer!);
    }
    if (!files || !input.isCurrent() || !store.activePath(input.threadId).some(row => row.id === message.id)) return;
    const withFiles = buildTurnDigest({ ...digest, activities, memory, files });
    store.patchMessage(input.threadId, message.id, { digest: withFiles, text: renderDigest(withFiles) }, { kind: "digest.files", key: `${input.threadId}:${input.turnId}` });
  } catch (error) {
    console.error(`digest: could not record turn ${input.turnId} on ${input.threadId}:`, error instanceof Error ? error.message : error);
  } finally {
    // The diff above is queued ahead of this in the shadow repo, so the pre-turn commit has had its last reader.
    if (checkpoint) void checkpoints.release(checkpoint.botId, checkpoint.cwd, checkpoint.pin);
  }
}

export function activeRoutineRunForThread(threadId: string): RoutineRun | null {
  const run = state.routines?.runForThread(threadId);
  return run && ["running", "waiting"].includes(run.status) ? run : null;
}

export function routineSourceOwner(run: Pick<RoutineRun, "botId" | "sourceThreadId" | "resultsThreadId">) {
  if (run.resultsThreadId) {
    const bot = store.bot(run.botId);
    const task = bot && store.taskByThread(bot.id, run.resultsThreadId);
    return bot && !bot.hidden && task && !task.routineRunId
      ? { bot, group: undefined, threadId: task.threadId }
      : null;
  }
  const threadId = run.sourceThreadId?.trim();
  if (!threadId) return null;
  // Validate before messagesFor(): Store lazily opens transcript storage, so an orphan id would recreate a deleted conversation.
  const bot = store.bot(run.botId);
  if (!bot) return null;
  // Stamped from the confirmed request, never calendar input; recheck authority, since either bot may have moved since.
  const sourceBot = store.botByThread(threadId);
  if (sourceBot && !sourceBot.hidden && !store.taskByThread(sourceBot.id, threadId)?.routineRunId &&
    (sourceBot.id === bot.id || canManage(sourceBot, bot))) {
    return { bot: sourceBot, group: undefined, threadId };
  }
  const group = store.groupByThread(threadId);
  return group?.memberIds.includes(bot.id) ? { bot, group, threadId } : null;
}

export function routineSourceThread(run: RoutineRun): string | null {
  return routineSourceOwner(run)?.threadId ?? null;
}

// 惰性求值：本模块可能在 state.routines 赋值之前就被 import，构造期读它会拿到 null。
let recoveredRoutineGoalRunsCache: Map<string, RoutineRun> | null = null;
export function recoveredRoutineGoalRuns(): Map<string, RoutineRun> {
  recoveredRoutineGoalRunsCache ??= new Map(
    (state.routines?.listRuns() ?? []).filter((run) => run.target === "room-goal").map((run) => [run.id, run]),
  );
  return recoveredRoutineGoalRunsCache;
}

export const routineTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function sendRoutineResolution(
  res: ServerResponse,
  result: ReturnType<RoutineRequestService["resolve"]>,
): boolean {
  if (!result.claimed) return false;
  if (result.state === "invalid") {
    json(res, result.status, { error: result.error });
    return true;
  }
  if (result.state === "already_settled") {
    json(res, 200, {
      ok: true,
      outcome: result.behavior === "allow" ? "allowed-once" : result.behavior === "deny" ? "rejected" : "unavailable",
      alreadySettled: true,
    });
    return true;
  }
  if (result.state === "denied") {
    json(res, 200, { ok: true, outcome: "rejected" });
    return true;
  }
  json(res, 200, {
    ok: true,
    outcome: "allowed-once",
    routineAction: result.action,
    resultId: result.resultId,
  });
  return true;
}

export function resolveAndSendRoutine(res: ServerResponse, args: { botId: string; botName?: string; threadId: string; requestId: string; behavior: string }): boolean {
  const message = store.messagesFor(args.threadId).find((candidate) => candidate.card?.requestId === args.requestId && candidate.card.routineRequest);
  if (!message?.card) return false;
  if (message.card.answered) return sendRoutineResolution(res, { claimed: true, state: "already_settled", behavior: message.card.answered });
  store.patchMessage(args.threadId, message.id, { card: { ...message.card, expired: true, options: [] } });
  json(res, 410, { error: "This routine request is from before triggers applied on their own. Ask the bot again and it will set it up directly." });
  return true;
}

export const workspaceAccessTimer = state.workspaceAccess ? setInterval(() => {
  void state.workspaceAccess!.revalidate().catch((error) => console.warn("workspace access revalidation failed", error));
}, 10_000) : null;
