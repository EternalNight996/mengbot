// One manifest for every asset kind. The desktop app asks this first, then reads the address it is told,
// so moving a library to another mirror is a server-side change instead of an app release.
import { SUBSCRIPTION_PLANS, UNLOCK_SKUS } from "../../packages/contracts/src/index.ts";
export interface MarketResourceEntry {
  kind: "teams" | "workflows" | "skills" | "apps" | "mcp" | "staff";
  /** Where the concrete list lives; the client parses that document. */
  url: string;
  /** The document's shape, so a client can refuse what it cannot read. */
  format: "mengbot.catalog" | "market.items";
  /** For teams: where the catalog's relative package/manifest paths resolve. */
  files?: string;
}

export interface MarketResources {
  format: "mengbot.resources";
  version: 1;
  generatedAt: string;
  region: string;
  resources: MarketResourceEntry[];
}

export interface PlanCatalog {
  format: "mengbot.plans";
  version: 1;
  currency: "CNY";
  plans: Array<{ sku: string; name: string; priceFen: number; days: number; bots: number | null; apps: number | null; period: "month" }>;
  unlocks: Array<{ sku: string; name: string; priceFen: number }>;
}

/** The prices and names the purchase page renders, from the same contract the pay service charges. */
export function planCatalog(): PlanCatalog {
  return {
    format: "mengbot.plans",
    version: 1,
    currency: "CNY",
    plans: Object.values(SUBSCRIPTION_PLANS).map((plan) => ({
      sku: plan.id,
      name: plan.name,
      priceFen: plan.priceFen,
      days: plan.days,
      bots: plan.bots,
      apps: plan.apps,
      period: "month" as const,
    })),
    unlocks: Object.entries(UNLOCK_SKUS).map(([sku, entry]) => ({ sku, name: entry.label, priceFen: entry.priceFen })),
  };
}

export function marketResources(input: {
  marketBase: string;
  apiBase: string;
  region: string;
  now?: Date;
}): MarketResources {
  const api = input.apiBase.replace(/\/+$/, "");
  const items = (kind: string) => `${api}/api/v1/market/items?type=${kind}&pageSize=100&region=${input.region}`;
  return {
    format: "mengbot.resources",
    version: 1,
    generatedAt: (input.now ?? new Date()).toISOString(),
    region: input.region,
    resources: [
      // The catalog is served by the API (it filters hidden entries); its files stay on the storefront.
      // Both the index and the files it points at come from the API host: the database copy and the file mirror
      // are deployed together, so a client never reads a catalog from one build and packages from another.
      { kind: "teams", url: `${api}/api/v1/market/teams`, format: "mengbot.catalog", files: `${api}/files` },
      { kind: "workflows", url: items("workflows"), format: "market.items" },
      { kind: "skills", url: items("skills"), format: "market.items" },
      { kind: "apps", url: items("apps"), format: "market.items" },
      { kind: "mcp", url: items("mcp"), format: "market.items" },
      { kind: "staff", url: items("staff"), format: "market.items" },
    ],
  };
}
