// Reading the market's catalogs. The storefront build renders market.json (extract.mjs merges the curated files into
// it), so the API reads that same file: one story for what is listed, a title, members and a version. The per-kind
// files stay as the fallback for a market dir that predates the merge.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { MarketType } from "./market.ts";

/** The per-kind files a market dir may carry, curated first (market.ts FILES). */
export const DATA_FILES: Record<MarketType, string[]> = {
  skills: ["curated-skills.json", "skills.json"],
  apps: ["apps.json"],
  mcp: ["mcp.json"],
  teams: ["curated-teams.json", "teams.json"],
  workflows: ["curated-workflows.json", "workflows.json"],
  staff: ["curated-staff.json", "staff.json"],
};

/** One catalog kind's name in the merged market.json the storefront build reads. */
const KIND_OF_TYPE: Record<MarketType, string> = {
  skills: "skill",
  apps: "app",
  mcp: "mcp",
  teams: "team",
  workflows: "workflow",
  staff: "staff",
};

/** A catalog file may be saved with a byte-order mark; JSON.parse refuses it, and the whole kind would vanish. */
export function readCatalog(file: string): unknown {
  try {
    const raw = readFileSync(file, "utf8");
    return JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
  } catch {
    return null;
  }
}

/** The merged catalog (market.json) by kind, or null when that file is absent. */
export function mergedMarketRows(dir: string, type: MarketType): Array<Record<string, unknown>> | null {
  const file = join(dir, "market.json");
  if (!existsSync(file)) return null;
  const parsed = readCatalog(file) as { items?: unknown } | null;
  const items = Array.isArray(parsed?.items) ? parsed.items : null;
  if (!items) return null;
  const kind = KIND_OF_TYPE[type];
  return items.filter((row): row is Record<string, unknown> =>
    Boolean(row) && typeof row === "object" && !Array.isArray(row) && (row as { kind?: unknown }).kind === kind);
}

function pickFile(dir: string, type: MarketType): string {
  for (const name of DATA_FILES[type]) {
    const file = join(dir, name);
    if (existsSync(file)) return file;
  }
  return "";
}

/** The per-kind files an older market dir carries, read only when market.json is missing. */
export function fileMarketRows(dir: string, type: MarketType): Array<Record<string, unknown>> {
  const file = pickFile(dir, type);
  if (!file) return [];
  const parsed = readCatalog(file);
  return Array.isArray(parsed)
    ? parsed.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row))
    : [];
}
