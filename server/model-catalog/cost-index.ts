// A model-id → vendor-cost index over the bundled models.dev catalog. A model id can appear under several providers
// (official vendor, gateways, aggregators); the official vendor's row wins, then any other provider, and an
// aggregator's discounter comes last, so a row shows the vendor's own list price rather than a reseller's.
import type { CatalogCost, CatalogProviders } from "./trim.ts";

export interface CatalogCostIndex {
  /** ISO day of the catalog these figures came from. */
  asOf: string;
  costOf(modelId: string): CatalogCost | undefined;
}

/** Providers whose row is the vendor's own list price, best first. */
const OFFICIAL = [
  "anthropic", "openai", "google", "xai", "deepseek", "moonshotai", "moonshotai-cn",
  "zhipuai", "zai", "alibaba", "alibaba-cn", "volcengine", "tencent-tokenhub",
  "tencent-coding-plan", "minimax", "minimax-cn", "stepfun", "stepfun-ai", "siliconflow", "siliconflow-cn",
];

const OPENROUTER = "openrouter";

function rank(id: string): number {
  if (OFFICIAL.includes(id)) return 0;
  return id === OPENROUTER ? 2 : 1;
}

export function catalogCostIndex(providers: CatalogProviders, updatedAt: string): CatalogCostIndex {
  const exact = new Map<string, CatalogCost>();
  const lower = new Map<string, CatalogCost>();
  const ordered = Object.values(providers).sort((a, b) => rank(a.id) - rank(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const provider of ordered) {
    for (const [modelId, model] of Object.entries(provider.models)) {
      if (!model.cost) continue;
      if (!exact.has(modelId)) exact.set(modelId, { ...model.cost });
      const key = modelId.toLowerCase();
      if (!lower.has(key)) lower.set(key, { ...model.cost });
    }
  }
  return {
    asOf: updatedAt.slice(0, 10),
    costOf: (modelId) => exact.get(modelId) ?? lower.get(modelId.trim().toLowerCase()),
  };
}
