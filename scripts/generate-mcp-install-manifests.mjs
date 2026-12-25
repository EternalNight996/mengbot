// Regenerates shared/mcp-market-installs.ts from the market's validated manifest snapshot.
// Snapshot source: apps/market/data/mcp-install-manifests.json (canonical copy lives in the market repo).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const snapshot = join(process.cwd(), "apps", "market", "data", "mcp-install-manifests.json");
const catalog = JSON.parse(readFileSync(snapshot, "utf8"));
if (catalog?.format !== "mengbot.mcp.installs" || catalog?.version !== 1 || !catalog.items || typeof catalog.items !== "object") {
  throw new Error("apps/market/data/mcp-install-manifests.json is not a mengbot.mcp.installs v1 catalog");
}
const ready = Object.values(catalog.items).filter((item) => item.status === "ready").length;
if (ready === 0) throw new Error("manifest snapshot has no ready entries");
const literal = JSON.stringify(catalog, null, 2);
const output = [
  "// Generated from apps/market/data/mcp-install-manifests.json — do not edit by hand.",
  "// Regenerate with scripts/generate-mcp-install-manifests.mjs when the market publishes new manifests.",
  "import type { McpInstallCatalog } from \"./mcp-install\";",
  "",
  "export const MCP_INSTALL_CATALOG: McpInstallCatalog = " + literal + ";",
  "",
].join("\n");
writeFileSync(join(process.cwd(), "shared", "mcp-market-installs.ts"), output);
console.log(`wrote shared/mcp-market-installs.ts (${ready}/${Object.keys(catalog.items).length} ready)`);