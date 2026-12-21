/**
 * Frontend presentation helpers for the model types a self-configured provider can really run.
 * The machine values come from the server/shared contract: only `chat` and `realtime` have a
 * generic execution path. Dedicated picture, video, speech and judgement adapters stay elsewhere.
 */
import {
  AI_SELF_MODEL_DEFAULT_TYPE, AI_SELF_MODEL_TYPES, isAiSelfModelType,
  type AiSelfModelType,
} from "../../shared/ai-model-types";

export const INSTANCE_MODEL_TYPES = AI_SELF_MODEL_TYPES;
export type InstanceModelType = AiSelfModelType;

/** The optional per-model metadata the server adds to `InstanceInfo.models.options`. */
export interface InstanceModelTypeFields {
  /** Effective type after applying the person's override to what the adapter declared. */
  modelType?: InstanceModelType;
  /** The person's explicit choice; absent while the adapter decides. */
  declaredType?: InstanceModelType;
  /** `declared` when an explicit override set the type, `adapter` when the provider default applies. */
  typeSource?: "declared" | "adapter";
  /** Types this provider can really run; the type control offers no other value. */
  availableTypes?: InstanceModelType[];
  /** Whether the effective type is among the provider's available types and can really be routed. */
  routable?: boolean;
}

export const AUTO_MODEL_TYPE = "auto" as const;
export type ModelTypeChoice = InstanceModelType | typeof AUTO_MODEL_TYPE;

/** Fired after a model list/type PATCH lands, so AI settings can reload `/api/ai-models` for the new buckets. */
export const MODEL_TYPES_CHANGED_EVENT = "mb:ai-model-types-changed";

export function isInstanceModelType(value: unknown): value is InstanceModelType {
  return isAiSelfModelType(value);
}

/** Copies only the machine values this build understands; drops anything a newer server might send. */
export function instanceModelTypes(value: unknown): InstanceModelType[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(isInstanceModelType))];
}

/** Effective type: explicit/effective server answer first, then the shared legacy default. */
export function effectiveInstanceModelType(option: InstanceModelTypeFields | undefined): InstanceModelType {
  if (isInstanceModelType(option?.modelType)) return option.modelType;
  if (isInstanceModelType(option?.declaredType)) return option.declaredType;
  return AI_SELF_MODEL_DEFAULT_TYPE;
}

/** Whether the server sent any type metadata. An older server sends none and must get no fake control. */
export function hasInstanceModelTypeMetadata(option: InstanceModelTypeFields | undefined): boolean {
  return option !== undefined && (option.modelType !== undefined || option.declaredType !== undefined
    || option.typeSource !== undefined || option.routable !== undefined || Array.isArray(option.availableTypes));
}

/** Types the dropdown may offer for this model, in display order. */
export function selectableInstanceModelTypes(option: InstanceModelTypeFields | undefined): InstanceModelType[] {
  if (!hasInstanceModelTypeMetadata(option)) return [];
  const offered = instanceModelTypes(option?.availableTypes);
  return INSTANCE_MODEL_TYPES.filter((type) => offered.includes(type));
}

/** Label key for one machine type. */
export function instanceModelTypeLabelKey(type: InstanceModelType): "engines.modelType.chat" | "engines.modelType.realtime" {
  return type === "realtime" ? "engines.modelType.realtime" : "engines.modelType.chat";
}

/**
 * Whether this model option may be offered as a chat model. Legacy rows with no type metadata are
 * chat, as they always were. A realtime row, or one the server marks unroutable, never is.
 */
export function isChatModelOption(option: InstanceModelTypeFields | undefined): boolean {
  if (option?.routable === false) return false;
  if (effectiveInstanceModelType(option) !== "chat") return false;
  if (Array.isArray(option?.availableTypes) && !instanceModelTypes(option.availableTypes).includes("chat")) return false;
  return true;
}

/** A provider's model list as far as a chat selector may read it. */
export interface ChatModelCatalogLike {
  default?: string;
  options?: ReadonlyArray<{ id: string } & InstanceModelTypeFields>;
}

/** Ordered unique chat model ids: the provider default first when it is a chat model, then its other chat options. */
export function chatModelIds(catalog: ChatModelCatalogLike | undefined): string[] {
  const options = catalog?.options ?? [];
  const ids: string[] = [];
  const preferred = catalog?.default?.trim();
  if (preferred && isChatModelOption(options.find((option) => option.id === preferred))) ids.push(preferred);
  for (const option of options) {
    if (option.id.trim() && isChatModelOption(option)) ids.push(option.id);
  }
  return [...new Set(ids)];
}

/** The first model a new chat selection may start on, or undefined when the provider only has other types. */
export function firstChatModelId(catalog: ChatModelCatalogLike | undefined): string | undefined {
  return chatModelIds(catalog)[0];
}
