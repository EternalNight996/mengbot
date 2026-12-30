// What the model lists show about each model: which vendor it belongs to, or that it was typed by hand and belongs
// to no vendor, and the RMB list price when one is known. Settings reads this to tell the two kinds apart; a vendor
// switch only ever covers the first kind.
import type { SelectableInstance } from "./default/default-model-selection.ts";
import { displayPriceFor } from "./model/model-prices.ts";
import type { AiSelfModelType } from "../shared/ai-model-types.ts";
import { describeSelfModelType, isChatCapableModelOption } from "./self-model-types.ts";

export interface ModelVendorInstance extends SelectableInstance {
  displayName: string;
}

/** Where the RMB figures come from: the bundled catalog's vendor costs, read on `asOf`. */
export interface ModelPricing {
  costOf(modelId: string): { input?: number; output?: number } | undefined;
  asOf: string;
}

/** DeepSeek Harness advertises both its own API models and the models of the signed-in DeepSeek Account. Only the
 * account ones are managed here: the API list belongs to the DeepSeek provider account, not to this engine. */
export function withDeepSeekAccountModels<T extends SelectableInstance>(instance: T): T {
  if (instance.driverKind !== "deepseekAgent") return instance;
  const account = instance.models.options.filter((option) => option.id.startsWith("deepseek-account/"));
  if (!account.length) return instance;
  const defaultId = account.some((option) => option.id === instance.models.default) ? instance.models.default : account[0]!.id;
  return { ...instance, models: { ...instance.models, options: account, default: defaultId } };
}

/** The small pool Settings offers as recommendations: the vendor preset's seed models that are still offered, else
 * the provider's own default (and at most two more when a vendor default is missing). A 100-model vendor therefore
 * never enters automatic assignment whole. */
export function recommendedModelsFor(
  instance: ModelVendorInstance,
  entry: { config?: unknown; modelTypes?: Record<string, AiSelfModelType> } | undefined,
  models: ModelVendorInstance["models"] = instance.models,
): string[] {
  // Recommendations/default are chat choices only: realtime-typed or unroutable rows never enter automatic assignment.
  const offered = models.options.filter((option) => isChatCapableModelOption(option)).map((option) => option.id);
  const seeds = (entry?.config as { seedModels?: unknown } | undefined)?.seedModels;
  if (Array.isArray(seeds)) {
    const kept = seeds.filter((id): id is string => typeof id === "string" && offered.includes(id));
    if (kept.length) return kept;
  }
  const preferred = models.default.trim();
  if (preferred && offered.includes(preferred)) return [preferred];
  return offered.slice(0, 3);
}

export function withModelVendors(instance: ModelVendorInstance, entry: { extraModels?: string[]; modelTypes?: Record<string, AiSelfModelType> } | undefined, pricing?: ModelPricing) {
  const vendorOf = (option: { provider?: string }) => {
    if (option.provider) return option.provider;
    // A local or self-hosted endpoint serves models of no vendor in particular.
    return instance.access === "custom" ? undefined : instance.displayName;
  };
  const priceOf = (id: string) => pricing
    ? displayPriceFor(id, { catalogCost: pricing.costOf(id), catalogAsOf: pricing.asOf })
    : undefined;
  const listed = new Set(instance.models.options.map((option) => option.id));
  const extra = (entry?.extraModels ?? []).filter((id) => !listed.has(id));
  // One interpretation for every row: explicit per-model type when declared, else adapter default chat; the provider's
  // real executable types and routability travel with the row so Settings never invents unsupported choices.
  const typeOf = (id: string) => describeSelfModelType(instance, entry?.modelTypes, id);
  return {
    ...instance.models,
    options: [
      ...instance.models.options.map((option) => {
        const vendor = option.vendor || option.unassociated ? undefined : vendorOf(option);
        const price = priceOf(option.id);
        const type = typeOf(option.id);
        return {
          ...option,
          ...type,
          ...(vendor ? { vendor } : {}),
          ...(price ? { price } : {}),
        };
      }),
      ...extra.map((id) => {
        const price = priceOf(id);
        return { id, label: id, custom: true as const, unassociated: true as const, ...typeOf(id), ...(price ? { price } : {}) };
      }),
    ],
  };
}
