// Regenerates server/market/market-avatars.ts from the market's curated data, plus the templates published through the
// admin console (market-overrides.json `added`): those reuse the community avatar files already shipped with the app.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
const avatars = new Map();
for (const [file, kind] of [["curated-workflows.json", "workflows"], ["curated-teams.json", "teams"], ["curated-staff.json", "staff"]]) {
  const data = JSON.parse(readFileSync(join(dir, file), "utf8"));
  for (const entry of data.items ?? data) {
    const avatar = firstAvatar(entry);
    if (avatar?.startsWith("/assets/avatars/")) avatars.set(`${kind}:${entry.id}`, avatar);
  }
}
// Templates added after the curated snapshot (the market admin stores them in overrides.added) are not in the
// curated files yet. Give each one the avatar file its market entry already carries; unknown kinds are ignored.
const overridesFile = join(dir, "market-overrides.json");
if (existsSync(overridesFile)) {
  const overrides = JSON.parse(readFileSync(overridesFile, "utf8"));
  const kindOf = { staff: "staff", team: "teams", teams: "teams", workflow: "workflows", workflows: "workflows" };
  for (const entry of overrides.added ?? []) {
    const kind = kindOf[entry.type];
    const avatar = firstAvatar(entry);
    if (kind && typeof entry.id === "string" && avatar?.startsWith("/assets/avatars/")) avatars.set(`${kind}:${entry.id}`, avatar);
  }
}
const rows = [...avatars.entries()].sort(([a], [b]) => a.localeCompare(b));
writeFileSync(join(process.cwd(), "server", "market", "market-avatars.ts"), `// Generated from apps/market/data/curated-*.json and market-overrides.json: the community avatar each workflow, team or staff template
// shows on its market page. Regenerate with scripts/generate-market-avatars.mjs when the market data changes.
export const MARKET_AVATARS: Readonly<Record<string, string>> = {
${rows.map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`).join("\n")}
};
`);