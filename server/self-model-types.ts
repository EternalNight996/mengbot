// One server-side interpretation of a generic self-configured instance model's declared type and what its
// provider can really execute. Shared by model options, own-chat filtering, /api/ai-models and pinned realtime.
import { AI_SELF_MODEL_DEFAULT_TYPE, AI_SELF_MODEL_TYPES, isAiSelfModelType, type AiSelfModelType } from "../shared/ai-model-types.ts";

export type SelfModelTypeSource = "declared" | "adapter";

export interface SelfModelTypeInstance {
  instanceId: string;
  driverKind?: string;
  /** InstanceConfig calls the driver field `driver`. */
  driver?: string;
  access?: string;
}

export interface SelfModelTypedInstance {
  instanceId?: string;
  driverKind?: string;
  driver?: string;
  access?: string;
  modelTypes?: Record<string, unknown>;
}

export interface InstanceModelTypeView {
  /** Effective type: the explicit declaration when valid, otherwise the adapter default (`chat`). */
  modelType: AiSelfModelType;
  /** Present only when the person explicitly declared this model's type. */
  declaredType?: AiSelfModelType;
  typeSource: SelfModelTypeSource;
  /** Types this provider can actually execute. Frontends render only these, never their own guesses. */
  availableTypes: AiSelfModelType[];
  /** Whether the effective type is among availableTypes. Unsupported declarations are shown but never routed. */
  routable: boolean;
}

/** Built-ins that are not user-configurable realtime endpoints: OpenRouter is a chat aggregator, the official OpenAI
 *  instance is a vendor preset (not a self-configured endpoint), MengBot account is app-managed. Other openai-compatible
 *  API instances (legacy `openaiCompat`, added `openai-compat-*` endpoints and user-named custom instances) can be
 *  dialed by the pinned call target. Subscription/non-openai-compatible drivers never advertise realtime. */
const NON_REALTIME_INSTANCE_IDS = new Set(["openai", "openrouter", "mengbotAccount"]);

/** The only self-model types that actually execute for this instance. `chat` is always executable. */
export function availableSelfModelTypes(instance: SelfModelTypeInstance): AiSelfModelType[] {
  const driver = instance.driverKind ?? instance.driver;
  const out: AiSelfModelType[] = ["chat"];
  if (driver === "openai-compat" && instance.access !== "subscription" && !NON_REALTIME_INSTANCE_IDS.has(instance.instanceId)) out.push("realtime");
  return out.filter((type) => AI_SELF_MODEL_TYPES.includes(type));
}

export function declaredSelfModelType(modelTypes: Record<string, unknown> | undefined, modelId: string): AiSelfModelType | undefined {
  if (!modelTypes || !Object.hasOwn(modelTypes, modelId)) return undefined;
  const value = modelTypes[modelId];
  return isAiSelfModelType(value) ? value : undefined;
}

/** Effective type and support flags for one instance model row. Nothing here reads credentials. */
export function describeSelfModelType(instance: SelfModelTypeInstance, modelTypes: Record<string, unknown> | undefined, modelId: string): InstanceModelTypeView {
  const availableTypes = availableSelfModelTypes(instance);
  const declaredType = declaredSelfModelType(modelTypes, modelId);
  const modelType = declaredType ?? AI_SELF_MODEL_DEFAULT_TYPE;
  return {
    modelType,
    ...(declaredType ? { declaredType } : {}),
    typeSource: declaredType ? "declared" : "adapter",
    availableTypes,
    routable: availableTypes.includes(modelType),
  };
}

/** Convenience for routing checks: effective type equals the asked one and the provider supports it. */
export function selfModelRoutesAs(instance: SelfModelTypeInstance, modelTypes: Record<string, unknown> | undefined, modelId: string, type: AiSelfModelType): boolean {
  const view = describeSelfModelType(instance, modelTypes, modelId);
  return view.routable && view.modelType === type;
}

/**
 * Execution-layer gate for a chat request aimed at an explicitly selected instance model. Returns a clear refusal when
 * the effective type is not executable chat (a `realtime` declaration, or any declaration this provider cannot route).
 * Legacy instances without a modelTypes map remain ordinary adapter chat and return null. Never reads credentials.
 */
export function chatModelTypeRefusal(instance: SelfModelTypedInstance | undefined, modelId: string): string | null {
  if (!instance) return null;
  const view = describeSelfModelType({ instanceId: instance.instanceId ?? "", driverKind: instance.driverKind ?? instance.driver, access: instance.access }, instance.modelTypes, modelId);
  if (view.routable && view.modelType === "chat") return null;
  if (view.modelType === "realtime") {
    return `Model "${modelId}" is declared as realtime and cannot be used for chat. Pick a chat model in Settings or change this model's type.`;
  }
  return `Model "${modelId}" has model type "${view.modelType}", which this provider cannot execute for chat.`;
}

/** A model option that may be used as ordinary chat. Rows without type metadata are legacy/raw catalogs (adapter chat). */
export function isChatCapableModelOption(option: { id?: string; label?: string; modelType?: unknown; declaredType?: unknown; availableTypes?: readonly unknown[]; routable?: unknown } | undefined): boolean {
  if (!option) return true;
  if (option.routable === false) return false;
  if (Array.isArray(option.availableTypes) && !option.availableTypes.includes("chat")) return false;
  if (option.modelType !== undefined && option.modelType !== "chat") return false;
  if (option.declaredType !== undefined && option.declaredType !== "chat") return false;
  return true;
}

/** Attach effective type metadata to catalog options for one generic instance (typed governance only when modelTypes exists). */
export function withTypedModelCatalog<T extends { default: string; options: Array<{ id: string }> }>(instance: SelfModelTypedInstance, modelTypes: Record<string, unknown> | undefined, models: T): T {
  if (modelTypes === undefined) return models;
  const info: SelfModelTypeInstance = { instanceId: instance.instanceId ?? "", driverKind: instance.driverKind ?? instance.driver, access: instance.access };
  return { ...models, options: models.options.map((option) => ({ ...option, ...describeSelfModelType(info, modelTypes, option.id) })) };
}

/** True when this id is executable ordinary chat on an instance carrying optional type governance. Legacy = chat. */
export function isChatExecutableModel(instance: SelfModelTypedInstance | undefined, modelId: string): boolean {
  if (!instance) return true;
  if (instance.modelTypes !== undefined) {
    return selfModelRoutesAs({ instanceId: instance.instanceId ?? "", driverKind: instance.driverKind ?? instance.driver, access: instance.access }, instance.modelTypes, modelId, "chat");
  }
  return true;
}

/** Model ids the saved configuration itself offers: default, manual extras and fixed catalogs. Excludes registry snapshots. */
export function configuredBaseOfferedModelIds(entry: { config?: unknown; extraModels?: readonly string[] } | undefined): Set<string> {
  const ids = new Set<string>();
  if (!entry) return ids;
  const add = (value: unknown) => { if (typeof value === "string" && value.trim()) ids.add(value.trim()); };
  for (const id of entry.extraModels ?? []) add(id);
  const config = entry.config && typeof entry.config === "object" && !Array.isArray(entry.config) ? entry.config as Record<string, unknown> : {};
  add(config.model);
  for (const key of ["managedModels", "seedModels", "models"]) {
    const list = config[key];
    if (Array.isArray(list)) for (const item of list) add(item);
  }
  return ids;
}

/** All persistently offered ids, including registry-discovered models explicitly typed and validated against the live
 *  registry. Callers that can see the live registry additionally reject snapshot-only ids no longer in its catalog. */
export function configuredOfferedModelIds(entry: { config?: unknown; extraModels?: readonly string[]; typedModels?: readonly string[] } | undefined): Set<string> {
  const ids = configuredBaseOfferedModelIds(entry);
  for (const id of entry?.typedModels ?? []) { const trimmed = id.trim(); if (trimmed) ids.add(trimmed); }
  return ids;
}

/** Keep only registry snapshots that still have an explicit declaration and, when known, are still offered by the live
 *  registry. Order is preserved; duplicates/blank entries are dropped. */
export function retainedTypedModels(modelTypes: Record<string, unknown> | undefined, typedModels: readonly string[] | undefined, registryOffered?: ReadonlySet<string>): string[] {
  const declared = modelTypes ?? {};
  const out: string[] = [];
  for (const raw of typedModels ?? []) {
    const id = raw.trim();
    if (!id || out.includes(id) || !Object.hasOwn(declared, id)) continue;
    if (registryOffered && !registryOffered.has(id)) continue;
    out.push(id);
  }
  return out;
}
