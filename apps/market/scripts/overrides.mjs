// The admin console's publish state, applied by the storefront build.
// The console (server/pay) keeps one override per item: hidden (下架), featured (推荐), and the edited
// title/summary/tags. The site build reads the same file the API reads, so a hidden item leaves the
// storefront pages and the client files in the same run — one source, two artifacts.
import fs from 'node:fs';

/** Market type (the API's key) for each catalog kind (the site's key). */
export const KIND_TO_TYPE = {
  skill: 'skills',
  app: 'apps',
  mcp: 'mcp',
  team: 'teams',
  workflow: 'workflows',
  staff: 'staff',
};

/** Files an override may come from, first existing one wins. */
export const DEFAULT_OVERRIDES_PATHS = ['/data/market-overrides.json', 'data/market-overrides.json', 'data/overrides.json'];

/** Only the fields the build understands survive; anything else in the admin store is ignored. */
export function normalizeOverrides(value) {
  const source = value && typeof value === 'object' && value.items && typeof value.items === 'object' ? value.items : {};
  const out = {};
  for (const key of Object.keys(source)) {
    const raw = source[key];
    if (!raw || typeof raw !== 'object') continue;
    const entry = {};
    if (raw.hidden === true) entry.hidden = true;
    if (typeof raw.featured === 'boolean') entry.featured = raw.featured;
    if (typeof raw.title === 'string' && raw.title.trim()) entry.title = raw.title.trim();
    if (typeof raw.summary === 'string' && raw.summary.trim()) entry.summary = raw.summary.trim();
    if (Array.isArray(raw.tags)) {
      const tags = raw.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 12);
      if (tags.length) entry.tags = tags;
    }
    out[key] = entry;
  }
  return out;
}

/** Read the overrides file, or an empty store when no file is configured or readable. */
export function readOverrides(file) {
  if (!file || !fs.existsSync(file)) return {};
  try {
    return normalizeOverrides(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return {};
  }
}

/** The first overrides file that exists, in preference order (build.mjs runs from apps/market). */
export function findOverridesFile(candidates = DEFAULT_OVERRIDES_PATHS, configured = process.env.MARKET_OVERRIDES_FILE) {
  if (configured && fs.existsSync(configured)) return configured;
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate;
  return '';
}

export function overrideFor(overrides, kind, id) {
  return overrides[KIND_TO_TYPE[kind] + ':' + id] || {};
}

export function isHidden(overrides, kind, id) {
  return overrideFor(overrides, kind, id).hidden === true;
}

/** Recommended first, then the curated order: every shelf and the landing page use this ranking. */
export function rankItems(items) {
  return items.slice().sort((left, right) => Number(right.featured === true) - Number(left.featured === true));
}

/**
 * The items a region publishes: hidden ones removed, the console's edits applied, recommended ones leading.
 * A featured flag set in the console wins over the catalog's own flag, so "取消推荐" takes effect.
 */
export function applyOverrides(items, overrides) {
  const visible = [];
  for (const item of items) {
    const state = overrideFor(overrides, item.kind, item.id);
    if (state.hidden === true) continue;
    const next = Object.assign({}, item);
    if (state.title) next.title = state.title;
    if (state.summary) next.summary = state.summary;
    if (Array.isArray(state.tags)) next.tags = state.tags;
    next.featured = typeof state.featured === 'boolean' ? state.featured : item.featured === true;
    visible.push(next);
  }
  return rankItems(visible);
}

/** The install packages and team folders a hidden template must not leave behind on the site. */
export function hiddenTemplatePaths(overrides) {
  const teams = new Set();
  const packages = new Set();
  for (const key of Object.keys(overrides)) {
    const [type, id] = key.split(':');
    if (!id || overrides[key].hidden !== true) continue;
    if (type === 'teams') teams.add(id);
    if (type === 'teams' || type === 'workflows' || type === 'staff') packages.add(id);
  }
  return { teams, packages };
}

/** The client catalog (mengbot.catalog): hidden teams dropped, the console's name/summary/featured applied. */
export function filterTeamCatalog(catalog, overrides) {
  if (!catalog || typeof catalog !== 'object' || !Array.isArray(catalog.teams)) return catalog;
  const teams = [];
  for (const team of catalog.teams) {
    const slug = String((team && team.slug) || '');
    const state = overrideFor(overrides, 'team', slug);
    if (state.hidden === true) continue;
    const next = Object.assign({}, team);
    if (state.title) next.name = state.title;
    if (state.summary) next.summary = state.summary;
    if (typeof state.featured === 'boolean') next.featured = state.featured;
    teams.push(next);
  }
  return Object.assign({}, catalog, { teams: rankItems(teams) });
}

/** The client app index (data/apps.json rows), filtered and edited by the same rules. */
export function applyAppOverrides(apps, overrides) {
  const out = [];
  for (const app of apps) {
    const state = overrideFor(overrides, 'app', String(app && app.id));
    if (state.hidden === true) continue;
    const next = Object.assign({}, app);
    if (state.title) next.title = state.title;
    if (state.summary) next.summary = state.summary;
    if (Array.isArray(state.tags)) next.tags = state.tags;
    out.push(next);
  }
  return rankItems(out);
}
