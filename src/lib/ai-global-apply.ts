/**
 * “Apply this model to every bot” — the capability's fixed choice, taken to every bot at once.
 *
 * A capability choice lives in `ai.caps` (what Settings shows and what the aggregate routes to). A bot
 * runs a model through its own `modelSelection` (an engine instance plus that engine's model id). The
 * two only meet when the chosen model exists on an instance this computer knows, so this module does
 * that translation once and names exactly which bots would change — the screen never guesses.
 */
import { aiModelName } from "../../shared/ai-settings";
import type { InstanceInfo, ModelSelection } from "@/state/store";
import { isChatModelOption, type InstanceModelTypeFields } from "./model-types";

interface Offerable {
  instanceId: string;
  models: { default?: string; options?: ReadonlyArray<{ id: string } & InstanceModelTypeFields> };
}

function offersModel(instance: Offerable, model: string): boolean {
  const options = instance.models.options ?? [];
  // “Apply to every bot” sets each bot's chat model. A realtime-typed row cannot be lent to chat.
  if (instance.models.default === model && isChatModelOption(options.find((option) => option.id === model))) return true;
  return options.some((option) => option.id === model && isChatModelOption(option));
}

/**
 * The engine selection a capability's fixed model id names, or undefined when no instance can run it.
 *
 * `own:<instanceId>/<model>` names its instance outright. `mb:<model>` and the built-in `own:<model>`
 * rows name a model only, so they resolve to the instance that actually offers it — the app-managed
 * MengBot account first, because that is the instance the aggregate is served through.
 */
export function botSelectionForModel(modelId: string | undefined, instances: readonly InstanceInfo[]): ModelSelection | undefined {
  if (!modelId) return undefined;
  const rest = modelId.startsWith("own:") ? modelId.slice("own:".length) : "";
  const cut = rest.indexOf("/");
  if (cut > 0 && cut < rest.length - 1) {
    const instanceId = rest.slice(0, cut);
    const model = rest.slice(cut + 1);
    const instance = instances.find((candidate) => candidate.instanceId === instanceId);
    if (instance && offersModel(instance, model)) return { instanceId, model };
  }
  const model = aiModelName(modelId);
  if (!model) return undefined;
  const account = instances.find((candidate) => candidate.instanceId === "mengbotAccount");
  if (account && offersModel(account, model)) return { instanceId: account.instanceId, model };
  const host = instances.find((candidate) => offersModel(candidate, model));
  return host ? { instanceId: host.instanceId, model } : undefined;
}

/** Only the fields this decision reads, so the caller's own bot type comes back unchanged. */
export interface ApplyableBot {
  id: string;
  hidden?: boolean;
  archivedAt?: number;
  modelSelection: ModelSelection;
}

export interface GlobalApplyPlan<T extends ApplyableBot = ApplyableBot> {
  /** The engine selection every bot would be switched to; absent when no instance can run the model. */
  target?: ModelSelection;
  /** The bots this would actually change: a bot already on that model is left alone. */
  bots: T[];
}

/** Which bots “apply to every bot” would change, and what they would be switched to. */
export function planGlobalApply<T extends ApplyableBot>(input: {
  modelId?: string;
  instances: readonly InstanceInfo[];
  bots: readonly T[];
  /** False when the selected model is known to be unsellable/degraded/unavailable. Omitted keeps legacy callers. */
  eligible?: boolean;
}): GlobalApplyPlan<T> {
  if (input.eligible === false) return { bots: [] };
  const target = botSelectionForModel(input.modelId, input.instances);
  if (!target) return { bots: [] };
  const bots = input.bots.filter((bot) => {
    if (bot.hidden === true || bot.archivedAt !== undefined) return false;
    return bot.modelSelection?.instanceId !== target.instanceId || bot.modelSelection.model !== target.model;
  });
  return { target, bots };
}
