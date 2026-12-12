// Regenerates server/market-avatars.ts from the market's curated data.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = join(process.cwd(), "apps", "market", "data");
function firstAvatar(value) {
  if (!value || typeof value !== "object") return null;
  if (typeof value.avatar === "string") return value.avatar;
  for (const child of Object.values(value)) {
    const found = Array.isArray(child) ? child.map(firstAvatar).find(Boolean) : firstAvatar(child);
    if (found) return found;
  }
  return null;
}
const rows = [];
for (const [file, kind] of [["curated-workflows.json", "workflows"], ["curated-teams.json", "teams"], ["curated-staff.json", "staff"]]) {
  const data = JSON.parse(readFileSync(join(dir, file), "utf8"));
  for (const entry of data.items ?? data) {
    const avatar = firstAvatar(entry);
    if (avatar?.startsWith("/assets/avatars/")) rows.push([`${kind}:${entry.id}`, avatar]);
  }
}
rows.sort(([a], [b]) => a.localeCompare(b));
writeFileSync(join(process.cwd(), "server", "market", "market-avatars.ts"), `// Generated from apps/market/data/curated-*.json: the community avatar each workflow, team or staff template
// shows on its market page. Regenerate with scripts/generate-market-avatars.mjs when the market data changes.
export const MARKET_AVATARS: Readonly<Record<string, string>> = {
${rows.map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`).join("\n")}
};
`);
