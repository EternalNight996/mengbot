// One place the market panel asks "is this installed?" and "add it to MengBot". It does not keep a second truth:
// skills come from the skills library the server already keeps, apps from the connected-apps (connectors) inventory,
// and templates from the one record the import leaves here (the team import cannot be mapped back to a market id).
//
// Call refreshMarketInstalled() once when the panel opens; isInstalled()/installedIds() then read that snapshot
// synchronously. installItem() trusts that snapshot and updates it on success, so a second click is a no-op.
import { api, ApiError, type Action } from "@/state/store";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { t } from "@/lib/i18n";
import { addTemplate } from "@/lib/template-add";
import type { SkillsLibrarySkillWire } from "../../shared/wire";
import type { MarketMcpInstallRecipe, MarketMcpOAuthRecipe, MarketMcpValueSpec } from "../../shared/market-templates";
import { buildMcpInstallPlan, mcpInstallManifest, type McpInstallPlan } from "../../shared/mcp-install";
import { MCP_INSTALL_CATALOG } from "../../shared/mcp-market-installs";

export type MarketItemKind = "skills" | "apps" | "templates" | "mcp";

/** One market card. Only the fields its kind needs are read; everything else is ignored. */
export interface MarketItem {
  /** The market's stable id. Skills must use the skill's own name (the library's key); apps use the connector slug
   *  (or set connector); templates use whatever id the market lists. */
  id: string;
  name: string;
  /** Skills: the https address of the SKILL.md package in the market (/files/skills/*.md). */
  url?: string;
  /** Skills: inline SKILL.md text, when the market carries it instead of a package address. */
  text?: string;
  /** Templates: the manifest POST /api/teams/import takes. */
  manifest?: unknown;
  /** Templates: the template's page, recorded with the import for the market's own count (falls back to url). */
  source?: string;
  /** Apps: the connector slug, when the market id is not the slug. */
  connector?: string;
  /** The market's version label for this build; recorded on install so an update can be offered later. */
  version?: string;
  /** MCP: the validated install recipe from the market entry. Without one the item is not installable. */
  install?: MarketMcpInstallRecipe;
  /** MCP: values the person typed for required env/headers. Used for this install only; never logged or stored in a URL. */
  inputs?: Record<string, string>;
}

export type InstallFailureCode =
  | "already-installed"
  | "network"
  | "unavailable"
  | "not-installable"
  | "invalid"
  | "authorization-required"
  | "needs-config"
  | "runtime-missing"
  | "runtime-placeholder"
  | "save-failed"
  | "probe-failed"
  | "needs-auth";

export type InstallResult =
  | { ok: true; status: "installed" | "authorizing"; authorizationUrl?: string; serverName?: string }
  | { ok: false; code: InstallFailureCode; reason: string; authorizationUrl?: string };

export interface InstallOptions {
  /** Templates only: the store's dispatch, so the imported bots appear at once (a panel has it from useStore). */
  dispatch?: (action: Action) => void;
  /** Re-import a build this computer already has: what the "有更新" button does for a skill. */
  force?: boolean;
}

/** The most SKILL.md the skills route accepts, bytes; checked here too so a huge card fails before the request. */
const SKILL_TEXT_MAX = 256_000;
/** A template manifest is a document; this only keeps a pathological one from leaving the page. */
const TEMPLATE_MANIFEST_MAX = 2_000_000;
/** The market's own packages live under a fixed path; the server enforces the host allow-list, this catches a wrong card. */
const MARKET_SKILL_PATH = /^\/files\/skills\/[^/]+\.md$/u;
const TEMPLATE_KEY = "mengbot.market-installed.templates.v1";
/** The version each installed market item came from, by `kind:id`; what "有更新" compares against. */
const VERSIONS_KEY = "mengbot.market-installed.versions.v1";
/** 每个模板导入了哪些 bot（名字）：左侧条目被删之后，市场据此把已安装改回可添加。 */
const TEMPLATE_BOTS_KEY = "mengbot.market-installed.template-bots.v1";
/** marketId -> the local MCP server name it was installed as, and whether that install finished connecting. */
const MCP_MAP_KEY = "mengbot.market-installed.mcp.v1";
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/iu;
const MCP_NAME = /^[a-z][a-z0-9_-]{0,31}$/u;
const MCP_PROBE_TIMEOUT_MS = 180_000;

const installed: Record<MarketItemKind, Set<string>> = {
  skills: new Set<string>(),
  apps: new Set<string>(),
  templates: new Set<string>(),
  mcp: new Set<string>(),
};
/** Market skill packages already imported, by the source URL the library stored (a skill may be renamed locally). */
const skillSources = new Set<string>();
const loaded: Record<MarketItemKind, boolean> = { skills: false, apps: false, templates: false, mcp: false };
const loading: Partial<Record<MarketItemKind, Promise<void>>> = {};

/** The person's own record of imported templates, where localStorage exists; an in-memory set otherwise (tests). */
const memoryTemplates = new Set<string>();

const versions = new Map<string, string>();
const versionKey = (kind: MarketItemKind, id: string): string => kind + ":" + id;

function readVersions(): void {
  versions.clear();
  try {
    if (typeof localStorage === "undefined") return;
    const raw = localStorage.getItem(VERSIONS_KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && value) versions.set(key.slice(0, 200), value.slice(0, 40));
    }
  } catch {
    // Unreadable storage only costs the update hint, never the install.
  }
}

function writeVersions(): void {
  try {
    if (typeof localStorage === "undefined") return;
    const record: Record<string, string> = {};
    for (const [key, value] of versions) record[key] = value;
    localStorage.setItem(VERSIONS_KEY, JSON.stringify(record));
  } catch {
    // Same as above: the panel still works, it just cannot say which build is installed.
  }
}

/** Remember which build an item came from, so the card can offer an update when the market moves on. */
export function markInstalledVersion(kind: MarketItemKind, id: string, version: string | undefined): void {
  if (!id || !version) return;
  versions.set(versionKey(kind, id), version.slice(0, 40));
  writeVersions();
}

/** The version this computer installed for one market id, or "" when it is unknown. */
export function installedVersion(kind: MarketItemKind, id: string): string {
  if (!id) return "";
  return versions.get(versionKey(kind, id)) ?? "";
}

function readTemplates(): string[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(TEMPLATE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, 500) : [];
  } catch {
    return [];
  }
}

function writeTemplates(ids: Iterable<string>): void {
  const kept = [...new Set(ids)].slice(0, 500);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(TEMPLATE_KEY, JSON.stringify(kept));
    return;
  } catch {
    // A browser that refuses storage still installs; the record lives for this page only.
  }
  memoryTemplates.clear();
  for (const id of kept) memoryTemplates.add(id);
}

function seedTemplates(): void {
  if (loaded.templates) return;
  for (const id of readTemplates()) installed.templates.add(id);
  for (const id of memoryTemplates) installed.templates.add(id);
  loaded.templates = true;
}

async function loadSkills(): Promise<void> {
  try {
    const answer = await api<{ skills?: SkillsLibrarySkillWire[] }>("/api/skills-library", { timeoutMs: 20_000 });
    installed.skills.clear();
    skillSources.clear();
    for (const skill of Array.isArray(answer.skills) ? answer.skills : []) {
      if (!skill || typeof skill.name !== "string" || !skill.name) continue;
      installed.skills.add(skill.name);
      if (typeof skill.version === "string" && skill.version) markInstalledVersion("skills", skill.name, skill.version);
      if (typeof skill.source === "string" && /^https?:\/\//u.test(skill.source)) skillSources.add(skill.source);
    }
    loaded.skills = true;
  } catch {
    // The library being off or unreadable is not "nothing installed": keep what was read, and let installItem say why.
  }
}

async function loadApps(): Promise<void> {
  try {
    const inventory = await preloadConnectedApps(true);
    installed.apps.clear();
    for (const [id, status] of Object.entries(inventory.services ?? {})) {
      if (status?.connected === true) installed.apps.add(id);
    }
    loaded.apps = true;
  } catch {
    // Same as skills: a refused or failed read keeps the last known answer.
  }
}

async function loadTemplates(): Promise<void> {
  seedTemplates();
}

/** The MCP servers this computer already has, by name: the local registry is the one truth for them too. */
async function loadMcp(): Promise<void> {
  try {
    const answer = await api<{ servers?: Array<{ name?: unknown }> }>("/api/mcp/servers", { timeoutMs: 20_000 });
    installed.mcp.clear();
    for (const server of Array.isArray(answer?.servers) ? answer.servers : []) {
      if (server && typeof server.name === "string" && server.name) installed.mcp.add(server.name);
    }
    loaded.mcp = true;
  } catch {
    // Same as skills and apps: keep the last answer the local registry gave.
  }
}

/** Read the installed snapshot for one kind, or all three. The panel calls this on mount; errors keep what is known. */
export async function refreshMarketInstalled(kind?: MarketItemKind): Promise<void> {
  readVersions();
  const kinds: MarketItemKind[] = kind ? [kind] : ["skills", "apps", "templates", "mcp"];
  await Promise.all(kinds.map(async (current) => {
    const running = loading[current];
    if (running) return running;
    const run = (current === "skills" ? loadSkills() : current === "apps" ? loadApps() : current === "mcp" ? loadMcp() : loadTemplates())
      .finally(() => { if (loading[current] === run) delete loading[current]; });
    loading[current] = run;
    return run;
  }));
}

function readTemplateBots(): Record<string, string[]> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(TEMPLATE_BOTS_KEY);
    const parsed = raw ? JSON.parse(raw) as unknown : null;
    return parsed && typeof parsed === "object" ? parsed as Record<string, string[]> : {};
  } catch {
    return {};
  }
}

/** 记下这个模板导入了哪些 bot，日后判断左侧还留着没。 */
export function rememberTemplateBots(id: string, names: string[]): void {
  if (!id || typeof localStorage === "undefined") return;
  try {
    const map = readTemplateBots();
    map[id] = names.map((name) => name.trim()).filter(Boolean);
    localStorage.setItem(TEMPLATE_BOTS_KEY, JSON.stringify(map));
  } catch {
    // 存不下就算了：判断退回「没记录过」，按钮仍按已安装显示，不会多装一份。
  }
}

/** 这个模板的 bot 是不是一个都不在了（左侧被删）。没记录过的模板返回 false：不猜。 */
export function templateBotsGone(id: string, present: Iterable<string>): boolean {
  const remembered = readTemplateBots()[id] ?? [];
  if (!remembered.length) return false;
  const here = new Set(present);
  return remembered.every((name) => !here.has(name));
}

/** The market ids installed for one kind. For skills these are skill names, for apps connector slugs. */
export function installedIds(kind: MarketItemKind): string[] {
  if (kind === "templates") seedTemplates();
  return [...installed[kind]].sort((a, b) => a.localeCompare(b));
}

/** Whether one market id is installed, from the snapshot refreshMarketInstalled() read. */
export function isInstalled(kind: MarketItemKind, id: string): boolean {
  if (!id) return false;
  if (kind === "templates") seedTemplates();
  if (kind === "mcp") return installed.mcp.has(id) || mcpMarketInstalled(id);
  return installed[kind].has(id);
}

/** Why one item already counts as installed, including a skill imported from the same package under another name. */
function itemInstalled(kind: MarketItemKind, item: MarketItem): boolean {
  if (kind === "mcp") return mcpMarketInstalled(item.id);
  if (isInstalled(kind, item.id)) return true;
  if (kind === "skills" && typeof item.url === "string" && skillSources.has(item.url)) return true;
  return false;
}

function fail(code: InstallFailureCode, reason: string, authorizationUrl?: string): InstallResult {
  return { ok: false, code, reason, ...(authorizationUrl ? { authorizationUrl } : {}) };
}

/** A failed request as the panel shows it: the server's own words when it has them, and a plain reason otherwise. */
function failure(error: unknown, code: InstallFailureCode = "unavailable"): InstallResult {
  if (error instanceof ApiError) {
    if (error.body?.code === "skills_library_disabled") return fail("unavailable", t("market.install.skillsDisabled"));
    const said = error.message?.trim();
    if (error.status === 400 || error.status === 413 || error.status === 422) {
      return fail("invalid", said || t("market.install.invalid"));
    }
    return fail("unavailable", said || t("market.install.unavailable"));
  }
  const text = error instanceof Error ? error.message : String(error);
  if (/fetch failed|network|failed to fetch|networkerror|econn|enotfound|etimedout|timed? ?out|aborted|load failed/iu.test(text)) {
    return fail("network", t("market.install.network"));
  }
  return fail(code, text.trim() && !/^\[object/iu.test(text) ? text : t("market.install.unavailable"));
}

/** A skill package address the market would accept: https, and the market's /files/skills/<name>.md path. */
function skillUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || !MARKET_SKILL_PATH.test(url.pathname)) return null;
    return url;
  } catch {
    return null;
  }
}

async function installSkill(item: MarketItem): Promise<InstallResult> {
  let response: { skill?: { name?: string } };
  if (item.url) {
    const url = skillUrl(item.url);
    if (!url) return fail("invalid", t("market.install.skillAddress"));
    try {
      response = await api<{ skill?: { name?: string } }>("/api/skills-library/import-url", {
        method: "POST",
        body: JSON.stringify({ url: url.toString() }),
        timeoutMs: 30_000,
      });
    } catch (error) {
      return failure(error);
    }
    skillSources.add(url.toString());
  } else if (typeof item.text === "string" && item.text.trim()) {
    if (item.text.length > SKILL_TEXT_MAX) return fail("invalid", t("market.install.skillTooLarge"));
    try {
      response = await api<{ skill?: { name?: string } }>("/api/skills-library", {
        method: "POST",
        body: JSON.stringify({ text: item.text }),
        timeoutMs: 30_000,
      });
    } catch (error) {
      return failure(error);
    }
  } else {
    return fail("invalid", t("market.install.skillNoContent"));
  }
  const name = typeof response?.skill?.name === "string" && response.skill.name ? response.skill.name : item.id;
  installed.skills.add(name);
  installed.skills.add(item.id);
  markInstalledVersion("skills", name, item.version);
  markInstalledVersion("skills", item.id, item.version);
  loaded.skills = true;
  return { ok: true, status: "installed" };
}

async function installTemplate(item: MarketItem, options: InstallOptions): Promise<InstallResult> {
  if (item.manifest === undefined || item.manifest === null) return fail("not-installable", t("market.install.templateNoContent"));
  let size = 0;
  try {
    size = JSON.stringify(item.manifest).length;
  } catch {
    return fail("invalid", t("market.install.templateBad"));
  }
  if (size > TEMPLATE_MANIFEST_MAX) return fail("invalid", t("market.install.templateTooLarge"));
  const source = typeof item.source === "string" && item.source ? item.source : item.url;
  try {
    const added = await addTemplate(item.manifest, options.dispatch ?? (() => {}), source ? { source } : {});
    // 记下名字：左侧条目被删之后，市场据此把已安装改回可添加。
    rememberTemplateBots(item.id, (added.bots ?? []).map((bot) => bot.name));
  } catch (error) {
    return failure(error, "invalid");
  }
  installed.templates.add(item.id);
  markInstalledVersion("templates", item.id, item.version);
  loaded.templates = true;
  writeTemplates(installed.templates);
  return { ok: true, status: "installed" };
}

async function openAuthorization(page: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    if (window.ogb?.openExternal) {
      await window.ogb.openExternal(page);
      return true;
    }
  } catch {
    return false;
  }
  try {
    const opened = window.open(page, "_blank", "noopener,noreferrer");
    return Boolean(opened);
  } catch {
    return false;
  }
}

async function installApp(item: MarketItem): Promise<InstallResult> {
  const slug = (item.connector ?? item.id).trim();
  if (!SLUG.test(slug)) return fail("not-installable", t("market.install.appNotConnectable"));
  let response: { url?: unknown };
  try {
    response = await api<{ url?: unknown }>("/api/connectors/" + encodeURIComponent(slug) + "/authorize", { method: "POST", timeoutMs: 30_000 });
  } catch (error) {
    return failure(error);
  }
  let page: string;
  try {
    const url = new URL(typeof response?.url === "string" ? response.url : "");
    if (url.protocol !== "https:") throw new Error("not https");
    page = url.toString();
  } catch {
    return fail("unavailable", t("market.install.appNoLink"));
  }
  if (await openAuthorization(page)) {
    installed.apps.add(slug);
    markInstalledVersion("apps", slug, item.version);
    return { ok: true, status: "authorizing", authorizationUrl: page };
  }
  // No browser bridge here (or the popup was refused): hand the panel the link to open itself.
  return fail("authorization-required", t("market.install.authorize"), page);
}

type McpMarketRecord = { serverName: string; installed: boolean; version?: string };
type McpRecords = Record<string, McpMarketRecord>;
const memoryMcpRecords: McpRecords = {};

/** Read the marketId -> local server record. Storage errors never block an install; the in-memory copy is the fallback. */
function readMcpRecords(): McpRecords {
  if (typeof localStorage === "undefined") return { ...memoryMcpRecords };
  const out: McpRecords = {};
  try {
    const raw = localStorage.getItem(MCP_MAP_KEY);
    if (!raw) return out;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
    for (const [marketId, value] of Object.entries(parsed as Record<string, unknown>).slice(0, 200)) {
      if (!marketId || !value || typeof value !== "object" || Array.isArray(value)) continue;
      const record = value as Record<string, unknown>;
      if (typeof record.serverName !== "string" || !MCP_NAME.test(record.serverName)) continue;
      out[marketId] = {
        serverName: record.serverName,
        installed: record.installed === true,
        ...(typeof record.version === "string" && record.version ? { version: record.version.slice(0, 40) } : {}),
      };
    }
  } catch {
    // Unreadable storage only loses the mapping hint; the local MCP registry remains the truth for server names.
    return { ...memoryMcpRecords };
  }
  return out;
}

function writeMcpRecord(marketId: string, record: McpMarketRecord): void {
  const next = { ...readMcpRecords(), [marketId]: record };
  const kept = Object.fromEntries(Object.entries(next).slice(-200));
  for (const key of Object.keys(memoryMcpRecords)) delete memoryMcpRecords[key];
  Object.assign(memoryMcpRecords, kept);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(MCP_MAP_KEY, JSON.stringify(kept));
  } catch {
    // Same as above: this session still remembers, and the server name heuristic still finds the installed server.
  }
}

function deleteMcpRecord(marketId: string): void {
  const next = readMcpRecords();
  delete next[marketId];
  delete memoryMcpRecords[marketId];
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(MCP_MAP_KEY, JSON.stringify(next));
  } catch {}
}

/** The local server name a market plugin maps to, when it has been saved before. */
export function marketMcpServerName(marketId: string): string | undefined {
  return readMcpRecords()[marketId]?.serverName;
}

/** The local registry name a market id naturally maps to: its last path segment, lowercased. */
function mcpSlug(marketId: string): string {
  return (marketId.split("/").pop() ?? marketId).toLowerCase();
}

/** A server name the local MCP registry accepts, derived from the market id without losing its identity. */
export function mcpServerNameBase(marketId: string): string {
  const slug = mcpSlug(marketId).replace(/[^a-z0-9_-]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 32);
  let name = /^[a-z]/u.test(slug) ? slug : "mcp-" + (slug || "plugin");
  name = name.slice(0, 32);
  return MCP_NAME.test(name) ? name : "mcp-plugin";
}

function chooseMcpServerName(marketId: string): string {
  const records = readMcpRecords();
  const existing = records[marketId]?.serverName;
  if (existing) return existing;
  const claimed = new Set(Object.entries(records).filter(([id]) => id !== marketId).map(([, record]) => record.serverName));
  const base = mcpServerNameBase(marketId);
  if (!installed.mcp.has(base) && !claimed.has(base)) return base;
  for (let index = 2; index < 100; index += 1) {
    const suffix = "-" + index;
    const candidate = base.slice(0, 32 - suffix.length) + suffix;
    if (!installed.mcp.has(candidate) && !claimed.has(candidate)) return candidate;
  }
  const suffix = "-" + Date.now().toString(36).slice(-4);
  return base.slice(0, 32 - suffix.length) + suffix;
}

/**
 * Whether a market MCP entry counts as installed: a finished mapping whose local server still exists, or a local
 * server already named like the market id (the old badge heuristic, unless another market id claimed that name).
 */
export function mcpMarketInstalled(marketId: string): boolean {
  if (!marketId) return false;
  const records = readMcpRecords();
  const record = records[marketId];
  if (record) return record.installed && installed.mcp.has(record.serverName);
  const claimed = new Set(Object.entries(records).filter(([id]) => id !== marketId).map(([, other]) => other.serverName));
  // Official manifest's registryName is the canonical local server name; a matching local server means this plugin is in.
  const official = mcpInstallManifest(MCP_INSTALL_CATALOG, marketId);
  if (official?.status === "ready" && installed.mcp.has(official.registryName) && !claimed.has(official.registryName)) return true;
  const slug = mcpSlug(marketId);
  if (!MCP_NAME.test(slug) || !installed.mcp.has(slug)) return false;
  return !claimed.has(slug);
}

type McpRuntimeReply = { ok: boolean; code?: string; runtime?: string; error?: string };
type McpProbeReply = { ok?: boolean; error?: string; auth?: "required"; reason?: string; status?: number; code?: string; runtime?: string; tools?: unknown[]; total?: number };
export type McpServerConfigDraft =
  | { command: string; args: string[]; env?: Record<string, string> }
  | { type: "http" | "sse"; url: string; headers?: Record<string, string>; oauth?: { clientId: string; clientSecret?: string; scopes?: string[] } };

function usableDefault(spec: MarketMcpValueSpec): string | undefined {
  return typeof spec.default === "string" && spec.default.trim() ? spec.default : undefined;
}

function oauthConfig(oauth: boolean | MarketMcpOAuthRecipe | undefined): { clientId: string; clientSecret?: string; scopes?: string[] } | undefined {
  if (!oauth || typeof oauth !== "object" || typeof oauth.clientId !== "string" || !oauth.clientId.trim()) return undefined;
  return {
    clientId: oauth.clientId.trim(),
    ...(oauth.clientSecret ? { clientSecret: oauth.clientSecret } : {}),
    ...(oauth.scopes?.length ? { scopes: [...oauth.scopes] } : {}),
  };
}

/** Turn a normalized recipe plus the person's values into the exact body POST/PUT /api/mcp/servers accepts. */
export function buildMcpServerConfig(recipe: MarketMcpInstallRecipe, inputs: Record<string, string> = {}):
  | { ok: true; config: McpServerConfigDraft }
  | { ok: false; missing: string[] } {
  const missing: string[] = [];
  const resolve = (name: string, spec: MarketMcpValueSpec): string | undefined => {
    const typed = typeof inputs[name] === "string" ? inputs[name].trim() : "";
    if (typed) return typed;
    const fallback = usableDefault(spec);
    if (fallback !== undefined) return fallback;
    if (spec.required === true || spec.secret === true) { missing.push(name); return undefined; }
    return undefined;
  };
  if (recipe.transport === "stdio") {
    const env: Record<string, string> = {};
    for (const [name, spec] of Object.entries(recipe.env ?? {})) {
      const value = resolve(name, spec);
      if (value !== undefined) env[name] = value;
    }
    if (missing.length) return { ok: false, missing };
    return { ok: true, config: { command: recipe.command, args: [...(recipe.args ?? [])], ...(Object.keys(env).length ? { env } : {}) } };
  }
  const headers: Record<string, string> = {};
  for (const [name, spec] of Object.entries(recipe.headers ?? {})) {
    const value = resolve(name, spec);
    if (value !== undefined) headers[name] = value;
  }
  if (missing.length) return { ok: false, missing };
  const oauth = oauthConfig(recipe.oauth);
  return {
    ok: true,
    config: {
      type: recipe.transport === "sse" ? "sse" : "http",
      url: recipe.url,
      ...(Object.keys(headers).length ? { headers } : {}),
      ...(oauth ? { oauth } : {}),
    },
  };
}

function runtimeFailureReason(runtime: string | undefined, code: string | undefined): string {
  const name = (runtime ?? "command").toLowerCase();
  if (code === "runtime-placeholder") return t("market.install.mcpNeedPython");
  if (name === "uv" || name === "uvx") return t("market.install.mcpNeedUv");
  if (["node", "npx", "npm", "pnpm", "bun", "bunx", "deno"].includes(name)) return t("market.install.mcpNeedNode");
  if (name === "docker") return t("market.install.mcpNeedDocker");
  if (name === "python" || name === "python3" || name === "py") return t("market.install.mcpNeedPython");
  return t("market.install.mcpRuntimeMissing", { runtime: name });
}

/** One safe line for an HTTP or network failure: status and the server's own words, never headers or env. */
function safeErrorDetail(error: unknown): string {
  if (error instanceof ApiError) {
    const said = error.rawMessage?.trim() || error.message?.trim();
    return said ? "HTTP " + error.status + ": " + said : "HTTP " + error.status;
  }
  const text = error instanceof Error ? error.message : String(error);
  return text.trim() || t("market.install.mcpUnknownFailure");
}

function probeFailureReason(reply: McpProbeReply): string {
  if (reply.reason === "runtime") return runtimeFailureReason(reply.runtime, reply.code);
  if (reply.reason === "timeout") return t("market.install.mcpStartupTimeout");
  if (reply.auth === "required") return t("market.install.mcpSignInRequired");
  if (reply.reason === "keys") {
    return reply.status ? t("market.install.mcpKeysRefused", { status: String(reply.status) }) : t("market.install.mcpKeysRequired");
  }
  const reason = typeof reply.error === "string" && reply.error.trim() ? reply.error.trim() : t("market.install.mcpUnknownFailure");
  return t("market.install.mcpTestFailed", { reason });
}

/**
 * Install one market MCP plugin through the same local API the MCP settings panel uses: preflight the runtime, save the
 * recipe disabled, test it, and only when the handshake succeeds switch it on and record marketId <-> serverName.
 * A failure leaves the saved server disabled (never reported as installed); retrying reuses the same server name.
 */
async function installMcp(item: MarketItem, options: InstallOptions): Promise<InstallResult> {
  // The bundled official manifest is authoritative for a market id. The earlier recipe normalizer stays only as a
  // fallback for an upstream entry the official table does not know about; it never overrides an official entry.
  const official = mcpInstallManifest(MCP_INSTALL_CATALOG, item.id);
  let officialPlan: McpInstallPlan | undefined;
  let legacyConfig: McpServerConfigDraft | undefined;
  if (official) {
    const built = buildMcpInstallPlan(official, item.inputs ?? {});
    if (!built.ok) {
      if (built.code === "missing-input") {
        const fields = built.missingKeys?.length ? built.missingKeys.join(", ") : built.missing.join(", ");
        return fail("needs-config", t("market.install.mcpNeedsConfig", { fields }));
      }
      if (built.code === "unavailable") return fail("not-installable", built.message);
      return fail("invalid", built.message);
    }
    officialPlan = built.plan;
  } else if (item.install) {
    const built = buildMcpServerConfig(item.install, item.inputs ?? {});
    if (!built.ok) return fail("needs-config", t("market.install.mcpNeedsConfig", { fields: built.missing.join(", ") }));
    legacyConfig = built.config;
  } else {
    return fail("not-installable", t("market.install.mcpNoOfficialManifest"));
  }
  if (!loaded.mcp) await refreshMarketInstalled("mcp");
  if (!options.force && mcpMarketInstalled(item.id)) return fail("already-installed", t("market.install.already"));
  const records = readMcpRecords();
  const previous = records[item.id];
  if (previous && previous.installed && !installed.mcp.has(previous.serverName)) {
    // The person removed the local server by hand: the old mapping is stale, install it fresh.
    deleteMcpRecord(item.id);
  }
  const record = readMcpRecords()[item.id];
  const serverName = record?.serverName ?? (officialPlan ? officialPlan.name : chooseMcpServerName(item.id));
  const config: Record<string, unknown> | McpServerConfigDraft = officialPlan ? officialPlan.body : legacyConfig!;
  const updating = Boolean(record && installed.mcp.has(serverName));

  if ("command" in config && typeof config.command === "string") {
    let check: McpRuntimeReply;
    try {
      check = await api<McpRuntimeReply>("/api/mcp/runtime-check", {
        method: "POST", body: JSON.stringify({ command: config.command }), timeoutMs: 15_000,
      });
    } catch (error) {
      return fail("unavailable", t("market.install.mcpRuntimeCheckFailed", { reason: safeErrorDetail(error) }));
    }
    if (!check || check.ok !== true) {
      return fail(check?.code === "runtime-placeholder" ? "runtime-placeholder" : "runtime-missing", runtimeFailureReason(check?.runtime, check?.code));
    }
  }

  try {
    if (updating) {
      await api("/api/mcp/servers/" + encodeURIComponent(serverName), { method: "PUT", body: JSON.stringify({ ...config, enabled: false }), timeoutMs: 30_000 });
    } else {
      await api("/api/mcp/servers", { method: "POST", body: JSON.stringify({ name: serverName, ...config }), timeoutMs: 30_000 });
    }
  } catch (error) {
    return fail("save-failed", t("market.install.mcpSaveFailed", { reason: safeErrorDetail(error) }));
  }
  // Saved, but not yet installed: remember which server belongs to this market id so retries update it instead of duplicating.
  installed.mcp.add(serverName);
  writeMcpRecord(item.id, { serverName, installed: false, ...(item.version ? { version: item.version } : {}) });

  let tested: McpProbeReply;
  try {
    tested = await api<McpProbeReply>("/api/mcp/servers/" + encodeURIComponent(serverName) + "/test", {
      method: "POST", timeoutMs: MCP_PROBE_TIMEOUT_MS,
    });
  } catch (error) {
    const detail = safeErrorDetail(error);
    // Our own long request timing out means the first handshake/download budget ran out; an HTTP error from the server
    // keeps its status and words.
    const timedOut = !(error instanceof ApiError) && /timeout|timed out|aborted|abort/iu.test(detail);
    return fail("probe-failed", timedOut ? t("market.install.mcpStartupTimeout") : t("market.install.mcpTestFailed", { reason: detail }));
  }
  if (!tested || tested.ok !== true) {
    // The official flow reports an OAuth/sign-in requirement to the panel as authorization-required; the person signs in
    // from Plugins → MCP servers. The server stays saved and disabled until a later test passes.
    if (tested?.auth === "required") return fail("authorization-required", t("market.install.mcpSignInRequired"));
    return fail("probe-failed", probeFailureReason(tested ?? {}));
  }

  try {
    await api("/api/mcp/servers/" + encodeURIComponent(serverName), {
      method: "PATCH", body: JSON.stringify({ enabled: true }), timeoutMs: 20_000,
    });
  } catch (error) {
    return fail("save-failed", t("market.install.mcpSaveFailed", { reason: safeErrorDetail(error) }));
  }
  writeMcpRecord(item.id, { serverName, installed: true, ...(item.version ? { version: item.version } : {}) });
  markInstalledVersion("mcp", item.id, item.version);
  loaded.mcp = true;
  return { ok: true, status: "installed", serverName };
}

const mcpInflight = new Map<string, Promise<InstallResult>>();

/** Install one market item through the same path the app already uses; never keeps a second copy of the truth. */
export async function installItem(kind: MarketItemKind, item: MarketItem, options: InstallOptions = {}): Promise<InstallResult> {
  if (!item || typeof item.id !== "string" || !item.id.trim()) return fail("invalid", t("market.install.noId"));
  if (!options.force && itemInstalled(kind, item)) return fail("already-installed", t("market.install.already"));
  try {
    if (kind === "skills") return await installSkill(item);
    if (kind === "templates") return await installTemplate(item, options);
    if (kind === "mcp") {
      // Same plugin clicked twice while it installs shares one run: no second save, test, or enable request.
      const key = item.id.trim();
      const running = mcpInflight.get(key);
      if (running) return await running;
      const run = (async (): Promise<InstallResult> => {
        try { return await installMcp(item, options); }
        catch (error) { return failure(error); }
        finally { mcpInflight.delete(key); }
      })();
      mcpInflight.set(key, run);
      return await run;
    }
    return await installApp(item);
  } catch (error) {
    return failure(error);
  }
}

/** Forget what was read, for a different account or a test; template records are kept. */
export function resetMarketInstalled(): void {
  for (const kind of ["skills", "apps", "templates", "mcp"] as const) {
    installed[kind].clear();
    loaded[kind] = false;
    delete loading[kind];
  }
  skillSources.clear();
  mcpInflight.clear();
  for (const key of Object.keys(memoryMcpRecords)) delete memoryMcpRecords[key];
}
