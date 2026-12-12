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
}

export type InstallFailureCode =
  | "already-installed"
  | "network"
  | "unavailable"
  | "not-installable"
  | "invalid"
  | "authorization-required";

export type InstallResult =
  | { ok: true; status: "installed" | "authorizing"; authorizationUrl?: string }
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
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/iu;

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
  return installed[kind].has(id);
}

/** Why one item already counts as installed, including a skill imported from the same package under another name. */
function itemInstalled(kind: MarketItemKind, item: MarketItem): boolean {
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

/** Install one market item through the same path the app already uses; never keeps a second copy of the truth. */
export async function installItem(kind: MarketItemKind, item: MarketItem, options: InstallOptions = {}): Promise<InstallResult> {
  if (!item || typeof item.id !== "string" || !item.id.trim()) return fail("invalid", t("market.install.noId"));
  if (!options.force && itemInstalled(kind, item)) return fail("already-installed", t("market.install.already"));
  try {
    if (kind === "skills") return await installSkill(item);
    if (kind === "templates") return await installTemplate(item, options);
    if (kind === "mcp") return fail("not-installable", t("market.install.mcpNotInstallable"));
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
}
