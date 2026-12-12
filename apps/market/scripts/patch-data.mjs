import fs from "node:fs";
import path from "node:path";
const ovPath = process.env.OVERRIDES_FILE || "/data/market-overrides.json";
const pristine = process.env.PRISTINE_DIR || "/data/market";
if (fs.existsSync(pristine)) {
  for (const name of ["market.json", "skills.json", "apps.json", "mcp.json", "teams.json", "staff.json", "curated-skills.json", "curated-teams.json", "curated-staff.json", "ads.json", "downloads.json"]) {
    const source = path.join(pristine, name);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join("data", name));
  }
}
let ov = { items: {} };
const TEAMS_HOST = "https://teams.mengbot.com.cn";
const MARKET_HOST = "https://market.mengbot.com.cn";
try { ov = JSON.parse(fs.readFileSync(ovPath, "utf8")); } catch { console.log("no overrides, building as-is"); }
// Package install links move from the retired teams host to the market host.
for (const name of fs.readdirSync("data")) {
  if (!name.endsWith(".json")) continue;
  const file = "data/" + name;
  const text = fs.readFileSync(file, "utf8");
  if (text.includes(TEAMS_HOST)) fs.writeFileSync(file, text.split(TEAMS_HOST).join(MARKET_HOST));
}

const candidates = { skills: ["curated-skills.json", "skills.json"], apps: ["apps.json"], mcp: ["mcp.json"], teams: ["curated-teams.json", "teams.json"], staff: ["curated-staff.json", "staff.json"] };
for (const type of Object.keys(candidates)) {
  for (const name of candidates[type]) {
    const file = "data/" + name;
    if (!fs.existsSync(file)) continue;
    const list = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(list)) continue;
    const out = [];
    for (const item of list) {
      const state = (ov.items || {})[type + ":" + item.id];
      if (state) {
        if (state.hidden) continue;
        if (state.title) item.title = state.title;
        if (state.summary) item.summary = state.summary;
        if (state.tags) item.tags = state.tags;
        if (state.featured) item.featured = true;
      }
      out.push(item);
    }
    fs.writeFileSync(file, JSON.stringify(out));
  }
}
try {
  const marketFile = "data/market.json";
  const market = JSON.parse(fs.readFileSync(marketFile, "utf8"));
  if (Array.isArray(market.items)) {
    const kindToType = { app: "apps", skill: "skills", mcp: "mcp", team: "teams", staff: "staff" };
    const typeToKind = { apps: "app", skills: "skill", mcp: "mcp", teams: "team", staff: "staff" };
    const added = Array.isArray(ov.added) ? ov.added : [];
    for (const entry of added) {
      market.items.unshift({
        id: entry.id,
        kind: typeToKind[entry.type] || entry.type,
        title: entry.title,
        summary: entry.summary || "",
        description: entry.summary || "",
        category: entry.category || "",
        tags: entry.tags || [],
        regions: ["cn", "global"],
        published: entry.published || new Date().toISOString().slice(0, 10),
        author: { name: entry.author || "MengBot" },
        ...(entry.extra ? { extra: entry.extra } : {}),
      });
    }
    const kept = [];
    for (const item of market.items) {
      const type = kindToType[item.kind] || item.kind;
      const state = (ov.items || {})[type + ":" + item.id];
      if (state) {
        if (state.hidden) continue;
        if (state.title) item.title = state.title;
        if (state.summary) item.summary = state.summary;
        if (state.tags) item.tags = state.tags;
        if (state.featured) item.featured = true;
      }
      kept.push(item);
    }
    const featuredFirst = (item) => {
      const type = kindToType[item.kind] || item.kind;
      const state = (ov.items || {})[type + ":" + item.id];
      return state && state.featured ? 0 : 1;
    };
    market.items = kept.sort((a, b) => featuredFirst(a) - featuredFirst(b));
    fs.writeFileSync(marketFile, JSON.stringify(market));
  }
} catch (error) {
  console.log("market.json patch skipped: " + String(error));
}
if (ov.ads && Array.isArray(ov.ads.slots)) {
  const slots = ov.ads.slots.filter((slot) => slot.enabled !== false);
  fs.writeFileSync("data/ads.json", JSON.stringify({ ...ov.ads, slots }));
}
fs.writeFileSync("data/rail.json", JSON.stringify(ov.rail || { stats: true, hot: true, ads: true }));
if (ov.downloads && Array.isArray(ov.downloads.platforms)) fs.writeFileSync("data/downloads.json", JSON.stringify(ov.downloads));
console.log("overrides applied");