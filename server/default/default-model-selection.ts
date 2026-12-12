import { freeFallback, rankAis } from "../../shared/ai-ranking.ts";
import type { EffortLevel, EngineAccess, InstanceConfigMap, ModelCatalog, ModelSelection, ProviderSnapshot } from "../contracts.ts";

export interface SelectableInstance {
  instanceId: string;
  driverKind: string;
  snapshot: ProviderSnapshot;
  models: ModelCatalog;
  capabilities?: { effortLevels?: readonly EffortLevel[]; modelVariants?: boolean };
  access?: EngineAccess;
  enabled?: boolean;
  /** Models this provider no longer offers; every model list and automatic choice skips them. */
  disabledModels?: readonly string[];
}

export interface DefaultSelectionContext {
  company?: (instanceId: string) => boolean;
  refusal?: (instance: SelectableInstance) => string | undefined;
  /** What this AI's test message showed: true it answered, false it didn't, undefined not tested (server/tested-ai.ts). */
  answered?: (instance: SelectableInstance) => boolean | undefined;
}

/** The shared ranking (shared/ai-ranking.ts), with an AI that answered its test ahead of one that didn't or wasn't tested.
 * OpenCode's free backup comes in only once every other AI didn't answer. */
const best = (instances: readonly SelectableInstance[], context: DefaultSelectionContext) => {
  const ranked = rankAis(instances);
  const usable = (list: readonly SelectableInstance[]) => list.find((instance) => context.answered?.(instance) === true)
    ?? list.find((instance) => context.answered?.(instance) !== false);
  return usable(ranked.filter((instance) => !freeFallback(instance))) ?? usable(ranked) ?? ranked[0];
};

/** A provider with a key or a signed-in account is configured — it starts on. One with neither starts off: a model the
 * person never set up must never become a bot's default. An explicit switch in Settings always wins over this. */
export function providerConfigured(instance: SelectableInstance, access: EngineAccess | undefined = instance.access): boolean {
  if (!instance.snapshot || instance.snapshot.state !== "available") return false;
  // A custom endpoint brings its own credential, so its sign-in state does not count.
  return access === "custom" || instance.snapshot.authenticated !== false;
}

/** The saved config's enabled switch and picker group win over what the driver reports. */
/** Every list a person or the server chooses a model from passes here, so a hidden provider drops out of all of them. */
export function withInstanceConfig<T extends SelectableInstance>(instances: readonly T[], configs: InstanceConfigMap): T[] {
  return instances.filter((instance) => configs[instance.instanceId]?.hidden !== true).map((instance) => {
    const entry = configs[instance.instanceId];
    return {
      ...instance,
      enabled: entry?.enabled ?? instance.enabled ?? providerConfigured(instance, entry?.access ?? instance.access),
      ...(entry?.disabledModels?.length ? { disabledModels: entry.disabledModels } : {}),
      ...(entry?.access ? { access: entry.access } : {}),
    };
  });
}

/** The catalog a bot or a Chief may choose from: models switched off in Settings are gone, and a default that is off
 * gives way to the first model still on. Settings itself keeps the full list, which is where they are switched back on. */
export function withEnabledModelCatalog<T extends SelectableInstance>(instance: T): T {
  if (!instance.disabledModels?.length) return instance;
  const off = new Set(instance.disabledModels);
  const options = instance.models.options.filter((model) => !off.has(model.id));
  const preferred = instance.models.default.trim();
  return { ...instance, models: { default: preferred && !off.has(preferred) ? preferred : options[0]?.id ?? "", options } };
}

/** Whether the person left this model of this provider on. Absent list = every model on. */
export function modelAllowed(instance: SelectableInstance, model: string): boolean {
  return !instance.disabledModels?.includes(model);
}

/** A custom endpoint brings its own credential, so its sign-in state does not count. */
export function signedOut(instance: SelectableInstance): boolean {
  return instance.snapshot.state === "available" && instance.access !== "custom" && instance.snapshot.authenticated === false;
}

export function readyToRun(instance: SelectableInstance, context: DefaultSelectionContext = {}): boolean {
  return instance.enabled !== false && instance.snapshot.state === "available" && context.refusal?.(instance) === undefined && !signedOut(instance);
}

const defaultModel = (instance: SelectableInstance) => {
  const preferred = instance.models.default.trim();
  if (preferred && modelAllowed(instance, preferred)) return preferred;
  return instance.models.options.find((model) => model.id.trim() && modelAllowed(instance, model.id))?.id ?? "";
};

/** A saved choice is intentional: an unavailable provider sends new bots to setup, never silently to another provider. On
 * an enrolled desktop a working personal engine beats a Company one, so billing stays the person's choice. */
export function selectDefaultModelSelection(
  instances: readonly SelectableInstance[],
  preferred?: ModelSelection,
  context: DefaultSelectionContext = {},
): ModelSelection {
  if (preferred && (preferred.instanceId || preferred.model)) {
    const instance = instances.find((candidate) => candidate.instanceId === preferred.instanceId);
    if (
      instance?.snapshot.state !== "available" ||
      instance.enabled === false ||
      signedOut(instance) ||
      !preferred.model.trim() ||
      // A disallowed saved engine is unusable like an unavailable one: setup, never another provider.
      context.refusal?.(instance) !== undefined ||
      (preferred.variant !== undefined && !instance.capabilities?.modelVariants) ||
      !modelAllowed(instance, preferred.model) ||
      !(instance.models.default === preferred.model || instance.models.options.some((model) => model.id === preferred.model))
    ) {
      return { instanceId: "", model: "" };
    }
    const selection = { ...preferred };
    // A saved effort can outlive driver support: keep the model, let the provider use its default effort.
    if (selection.effort && !instance.capabilities?.effortLevels?.includes(selection.effort)) delete selection.effort;
    return selection;
  }
  const available = instances.filter((instance) => instance.enabled !== false && instance.snapshot.state === "available" && context.refusal?.(instance) === undefined && defaultModel(instance));
  const ready = available.filter((instance) => readyToRun(instance, context));
  const company = context.company;
  const personal = company && instances.some((instance) => company(instance.instanceId))
    ? best(ready.filter((instance) => !company(instance.instanceId)), context)
    : undefined;
  const pick = personal ?? best(ready, context) ?? best(available, context);
  return { instanceId: pick?.instanceId ?? "", model: pick ? defaultModel(pick) : "" };
}

/** An explicit effort or variant wins; an engine without the level sends none rather than failing turn 1. */
export function withNewBotEffort(
  selection: ModelSelection,
  effort: EffortLevel | undefined,
  offered: readonly EffortLevel[] | undefined,
): ModelSelection {
  if (!effort || selection.effort !== undefined || selection.variant !== undefined || !offered?.includes(effort)) {
    return selection;
  }
  return { ...selection, effort };
}
