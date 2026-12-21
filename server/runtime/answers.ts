// server/runtime/answers.ts
// 回答请求、模型选择校验、外部能力映射。
import { CommandAllowlistStore } from "../command-allowlist.ts";
import { join } from "node:path";
import { DATA_DIR } from "../config.ts";
import { type LocalVmTarget } from "../container/container-computer.ts";
import { type ExternalRuntimeGrant, authorizeExternalRuntime } from "../external-runtime.ts";
import { store, registry, cfg } from "./context.ts";
import { type ModelSelection, isModelVariant, type RequestOutcome } from "../contracts.ts";
import { hostedModels, runningTurnEngines } from "./computers.ts";
import { isEffortLevel } from "../../shared/wire.ts";
import { type TeamExportSkip, picture as sharedPicture } from "../package/package-export.ts";
import { DEFAULTS_PRESET_KEY, presetFromDefaults } from "../presets.ts";
import { type CommandAllowlistCandidate } from "../../shared/command-allowlist.ts";
import { appendDecision } from "../decision-log.ts";
import { isPersistentQuestionCard } from "../../shared/ask-question.ts";
import { chatModelTypeRefusal } from "../self-model-types.ts";

export const commandAllowlist = new CommandAllowlistStore(join(DATA_DIR, "command-allowlist.json"));

export type InternalCapability = {
  botId: string;
  threadId: string;
  generation: string;
  depth: number;
  kind: "agents" | "connectors" | "computer" | "browser" | "hooks" | "phone" | "data" | "highlevel" | "email" | "device";
  skillAuthoring: boolean;
  createdBots: number;
  createdRooms?: number;
  openedRoomThreads?: number;
  openedThreads: number;
  orphanExpiresAt: number;
  localVmTarget?: LocalVmTarget;
  teamComputerId?: string;
  /** Set only by the harness at attach; null: mounted, and the first call creates or wakes the Boat. */
  boxId?: string | null;
  browserSession?: string;
  roomHandoffId?: string;
  attachedFiles?: number;
  /** attach_file may also deliver files saved outside the conversation's folders. Never on a Cloud home or a hosted workspace. */
  deliversSavedFiles?: boolean;
  turnStartedAt?: number;
  roomPosts?: number;
  delegatedThisTurn?: Set<string>;
  externalRuntime?: ExternalRuntimeGrant;
  /** A Team Cloud member's own connected-apps bridge: their person key. */
  connectorsFor?: string;
  gmailDrafts?: Set<string>;
};

export const EXTERNAL_RUNTIME_GENERATION = "external-runtime";

export const EXTERNAL_RUNTIMES_FILE = join(DATA_DIR, "external-runtimes.json");

export function externalRuntimeCapability(header: string | string[] | undefined): InternalCapability | null {
  const grant = authorizeExternalRuntime(EXTERNAL_RUNTIMES_FILE, header, id => store.bot(id));
  if (!grant) return null;
  return {
    botId: grant.botId,
    threadId: grant.threadId,
    externalRuntime: grant,
    generation: EXTERNAL_RUNTIME_GENERATION,
    depth: 0,
    kind: "agents",
    skillAuthoring: false,
    createdBots: 0,
    openedThreads: 0,
    orphanExpiresAt: Number.MAX_SAFE_INTEGER,
  };
}

export function checkedModelSelection(
  raw: unknown,
  current?: { selection: ModelSelection; busy: boolean },
  requireAvailableModel = false,
): { ok: true; selection: ModelSelection } | { ok: false; status: number; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, status: 400, error: "modelSelection must be an object" };
  }
  const value = raw as { instanceId?: unknown; model?: unknown; effort?: unknown; variant?: unknown };
  if (typeof value.instanceId !== "string" || !value.instanceId.trim()) {
    return { ok: false, status: 400, error: "modelSelection.instanceId is required" };
  }
  if (typeof value.model !== "string" || !value.model.trim()) {
    return { ok: false, status: 400, error: "modelSelection.model is required" };
  }
  const selection: ModelSelection = {
    instanceId: value.instanceId.trim(),
    model: value.model.trim(),
  };
  if (hostedModels && !hostedModels.allows(selection)) return { ok: false, status: 400, error: hostedModels.error() };
  if (value.effort !== undefined) {
    if (!isEffortLevel(value.effort)) {
      return { ok: false, status: 400, error: `effort "${String(value.effort)}" is not recognized` };
    }
    selection.effort = value.effort;
  }
  if (value.variant !== undefined) {
    if (!isModelVariant(value.variant)) {
      return { ok: false, status: 400, error: "variant must be a non-empty model variant ID" };
    }
    if (value.effort !== undefined) {
      return { ok: false, status: 400, error: "choose either a model variant or an effort level" };
    }
    selection.variant = value.variant;
  }
  const changed = current && (
    selection.instanceId !== current.selection.instanceId ||
    selection.model !== current.selection.model ||
    selection.effort !== current.selection.effort ||
    selection.variant !== current.selection.variant
  );
  if (current?.busy && changed) {
    return { ok: false, status: 409, error: "the bot is working — stop it before changing models" };
  }
  const target = registry.get(selection.instanceId);
  if (providerInstancesChanging.has(selection.instanceId)) {
    return { ok: false, status: 409, error: "this provider account is being updated — try again shortly" };
  }
  // A switched-off provider, or a model switched off inside one that is on, is never handed to a bot.
  const configured = cfg.instances?.[selection.instanceId];
  const unchanged = current && selection.instanceId === current.selection.instanceId && selection.model === current.selection.model;
  if (!unchanged && configured?.enabled === false) {
    return { ok: false, status: 400, error: "That model provider is switched off. Choose a model from a provider that is on." };
  }
  if (!unchanged && configured?.disabledModels?.includes(selection.model)) {
    return { ok: false, status: 400, error: `Model "${selection.model}" is switched off for that provider.` };
  }
  if (!unchanged) {
    // A manual chat model switch must not hand a bot a model explicitly typed realtime (or otherwise unroutable for chat).
    // The execution layer checks again, but rejecting here gives the person a clear answer before anything is saved.
    const refused = chatModelTypeRefusal(configured, selection.model);
    if (refused) return { ok: false, status: 400, error: refused };
  }
    // Free-form model ids: custom engines accept ids outside their catalog, and some drivers learn the catalog only at turn start.
  if (requireAvailableModel) {
    if (!target) {
      return { ok: false, status: 400, error: `model instance "${selection.instanceId}" is unavailable` };
    }
    const offered =
      selection.model === target.models.default ||
      target.models.options.some((option) => option.id === selection.model) ||
      // A model typed by hand is offered by the account that owns it, even though no vendor lists it.
      (cfg.instances?.[selection.instanceId]?.extraModels ?? []).includes(selection.model);
    if (!offered) {
      return {
        ok: false,
        status: 400,
        error: `model "${selection.model}" is not offered by instance "${selection.instanceId}"`,
      };
    }
  }
  const allowed: readonly string[] = target?.adapter.capabilities.effortLevels ?? [];
  if (target && selection.effort !== undefined && !allowed.includes(selection.effort)) {
    return { ok: false, status: 400, error: `effort "${selection.effort}" is not offered by this bot's engine` };
  }
  if (target && selection.variant !== undefined && !target.adapter.capabilities.modelVariants) {
    return { ok: false, status: 400, error: "model variants are not offered by this bot's engine" };
  }
  return { ok: true, selection };
}

export function defaultsPresetFor(body: Record<string, unknown>, includeNotes: boolean) {
  const skipped: TeamExportSkip[] = [];
  let avatar: Exclude<ReturnType<typeof sharedPicture>, string> | null = null;
  if (body.presetAvatar !== undefined && body.presetAvatar !== null && body.presetAvatar !== "") {
    const offered = sharedPicture(body.presetAvatar);
    if (typeof offered === "string") skipped.push({ part: `presets[${DEFAULTS_PRESET_KEY}].bot.appearance.avatar`, reason: offered });
    else avatar = offered;
  }
  const built = presetFromDefaults(cfg.newBotDefaults, {
    name: typeof body.presetName === "string" ? body.presetName : undefined,
    description: typeof body.presetDescription === "string" ? body.presetDescription : undefined,
    includeNotes,
    avatar,
  });
  return { preset: built.value, skipped: [...skipped, ...built.skipped] };
}

export function checkedMemberIds(value: unknown): { ok: true; memberIds: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: "memberIds must be a list of bot IDs" };
  const invalidIndex = value.findIndex(
    (id) => typeof id !== "string" || !id.trim() || !store.bot(id),
  );
  if (invalidIndex !== -1) {
    return { ok: false, error: `unknown channel member: ${String(value[invalidIndex])}` };
  }
  const memberIds = [...new Set(value as string[])];
  if (!memberIds.length) return { ok: false, error: "a channel needs at least one bot" };
  if (memberIds.every((id) => store.bot(id)?.hidden)) {
    return {
      ok: false,
      error: "a channel needs at least one active bot — every member given is archived",
    };
  }
  return { ok: true, memberIds };
}

export const askMessageByRequest = new Map<string, string>();

export const pendingCommandRules = new Map<string, { botId: string; candidate: CommandAllowlistCandidate }>();

export async function answerRequest(
  threadId: string,
  instanceId: string,
  requestId: string,
  behavior: "allow" | "deny" | "answer",
  message?: string,
  decidedFor?: { id: string; name: string },
  always?: boolean,
  rememberCommand?: boolean,
): Promise<RequestOutcome> {
  // Snapshot the card BEFORE delivering: delivery synchronously consumes the askMessageByRequest entry.
  const thread = store.messagesFor(threadId);
  const cardMessageId = askMessageByRequest.get(`${threadId}:${requestId}`);
  const cardMessage = cardMessageId
    ? thread.find((m) => m.id === cardMessageId)
    : thread.find((m) => m.card?.requestId === requestId);
  const card = cardMessage?.card;
  const remembered = rememberCommand ? pendingCommandRules.get(`${threadId}:${requestId}`) : undefined;
  // The live turn owns this question, as it owns Stop and steer.
  const instance = runningTurnEngines.get(threadId) ?? registry.get(instanceId);
  let outcome: RequestOutcome = "unavailable";
  if (instance) {
    try {
      // Only a card that offered "Always allow this session" can keep one: never a guest's turn, a sandbox widening or the person's own computer.
      outcome = await instance.adapter.respondToRequest(threadId, requestId, { behavior, message, always: always && behavior === "allow" && card?.allowSession === true });
    } catch {
      outcome = "unavailable";
    }
  }
  if (remembered && outcome === "allowed-once" && behavior === "allow" && store.bot(remembered.botId)) {
    // Persist only after the provider accepted this exact live request.
    try {
      commandAllowlist.add(remembered.botId, remembered.candidate);
    } catch {
      store.appendMessage(threadId, { role: "bot", kind: "activity", tool: {
        name: "Command allowed once, but its allowlist rule could not be saved. Try again from the permissions menu.", ok: false,
      } });
    }
  }
  if (outcome === "answered" && behavior === "answer" && message && cardMessage) {
    const settled = store.messagesFor(threadId).find((m) => m.id === cardMessage.id)?.card;
    if (settled) {
      store.patchMessage(threadId, cardMessage.id, { card: { ...settled, answeredText: message } });
    }
  }
  // Record only verdicts that reached the engine; a question's answer is not a decision.
  if (outcome !== "unavailable" && behavior !== "answer") {
    appendDecision(DATA_DIR, {
      threadId,
      requestId,
      botId: decidedFor?.id,
      botName: decidedFor?.name,
      tool: card?.tool,
      summary: card?.subtitle,
      decision: behavior === "allow" ? "user-approved" : "user-denied",
      source: "user",
    });
  }
  if (outcome === "unavailable") {
    const messageId = askMessageByRequest.get(`${threadId}:${requestId}`);
    const thread = store.messagesFor(threadId);
    const existing = messageId
      ? thread.find((m) => m.id === messageId)
      : thread.find((m) => m.card?.requestId === requestId);
    const persistentQuestion = isPersistentQuestionCard(existing?.card);
    if (existing?.card && !existing.card.answered && !persistentQuestion) {
      store.patchMessage(threadId, existing.id, { card: { ...existing.card, answered: "unavailable", dismissed: true } });
    }
    if (messageId) askMessageByRequest.delete(`${threadId}:${requestId}`);
    if (!persistentQuestion && !existing?.card?.answered) store.appendMessage(threadId, {
      role: "bot",
      kind: "activity",
      tool: { name: "Couldn't deliver that answer — the request is no longer open, so the action was not run", ok: false },
    });
  }
  return outcome;
}

export const providerInstancesChanging = new Set<string>();
