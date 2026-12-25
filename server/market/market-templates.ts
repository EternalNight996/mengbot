// The market's libraries live on the market, not in the bundle: the unified API
// lists each one at /api/v1/market/items (type=teams, workflows, staff or skills)
// and the panels read it through this module, so new entries appear without a
// client release. A read that fails returns null, and the Templates panel falls
// back to the templates built into the app rather than showing nothing.
import { normalizeMarketMcpInstall, type MarketLibraryKind, type MarketTemplateEntry, type MarketTemplateList } from "../../shared/market-templates.ts";
import { marketApiBase } from "./market-apps.ts";

const PAGE_SIZE = 100;
/** Enough pages for the largest library today (276 employees) with room to grow. */
const MAX_PAGES = 6;
const MAX_ITEMS = 500;
const MAX_PAGE_BYTES = 512 * 1024;
/** Short on purpose: the console's 下架 has to reach the client's panel, and a long cache would keep a removed
 *  template visible for minutes after the storefront dropped it. */
const CACHE_TTL_MS = 60_000;
const FETCH_TIMEOUT_MS = 8_000;
const REGION = "cn";

type Fetcher = typeof fetch;

/** Where one page of one library is listed. The API caps pageSize at 100. */
export function marketTemplateItemsUrl(
  kind: MarketLibraryKind,
  page = 1,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  return `${marketApiBase(environment)}/api/v1/market/items?type=${kind}&pageSize=${PAGE_SIZE}&page=${page}&region=${REGION}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required`);
  const normalized = value.trim();
  if (normalized.length > max) throw new Error(`${field} is too long`);
  return normalized;
}

/** A link the market owns: https, no credentials. Anything else is refused, since the panel opens it. */
function marketLink(value: unknown, field: string): string {
  const raw = text(value, field, 2048);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${field} is not a link`);
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error(`${field} is not an https link`);
  return url.toString();
}

/** A field the market may leave blank: a workflow without a summary is still a template the panel can list. */
function optionalText(value: unknown, field: string, max: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error(`${field} is invalid`);
  const normalized = value.trim();
  if (normalized.length > max) throw new Error(`${field} is too long`);
  return normalized;
}

function stringList(value: unknown, field: string, maxItems: number): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw new Error(`${field} is invalid`);
  return value.map((item, index) => text(item, `${field}[${index}]`, 40));
}

const MEMBER_LIMIT = 4;

/** A member avatar is an address this app will load: https, no credentials, nothing else. */
function avatarLink(value: unknown, field: string): string {
  if (value === undefined || value === null || value === "") return "";
  return marketLink(value, field);
}

/** The people inside a team or workflow pack, so the card can stack their avatars. */
function memberList(value: unknown, field: string): MarketTemplateEntry["members"] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MEMBER_LIMIT) throw new Error(`${field} is invalid`);
  return value.map((raw, index) => {
    if (!isRecord(raw)) throw new Error(`${field}[${index}] is invalid`);
    return {
      name: text(raw.name, `${field}[${index}].name`, 40),
      avatar: avatarLink(raw.avatar, `${field}[${index}].avatar`),
      emoji: optionalText(raw.emoji, `${field}[${index}].emoji`, 8),
      color: optionalText(raw.color, `${field}[${index}].color`, 16),
    };
  });
}

/** One page of the API's items shape, validated before any of it reaches the renderer. */
export function parseMarketTemplatePage(value: unknown): { total: number; items: MarketTemplateEntry[] } {
  if (!isRecord(value)) throw new Error("The market template list is invalid");
  if (!Array.isArray(value.items) || value.items.length > PAGE_SIZE) {
    throw new Error("The market template list is invalid");
  }
  const total = value.total === undefined ? value.items.length : value.total;
  if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 || total > 10_000) {
    throw new Error("The market template count is invalid");
  }
  const ids = new Set<string>();
  const items = value.items.map((raw, index): MarketTemplateEntry => {
    const field = `items[${index}]`;
    if (!isRecord(raw)) throw new Error(`${field} is invalid`);
    const id = text(raw.id, `${field}.id`, 80);
    // A skill's id names its publisher then the skill ("skills-sh/playwright-cli"); an MCP entry is scoped
    // ("@modelcontextprotocol/fetch"); a template's has no slash.
    const idShape = /^@?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/@?[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
    if (!idShape.test(id) || ids.has(id)) throw new Error(`${field}.id is invalid`);
    ids.add(id);
    const installUrl = raw.installUrl === undefined || raw.installUrl === null
      ? null
      : marketLink(raw.installUrl, `${field}.installUrl`);
    // Optional MCP install recipe: canonicalized and validated in shared/market-mcp.ts. Missing or unsafe reads as
    // undefined, so one malformed recipe never hides the rest of the shelf or reaches the renderer unvalidated.
    const install = normalizeMarketMcpInstall(raw);
    return {
      id,
      // A market entry without a title still lists under its id; an empty title is not a reason to hide the shelf.
      title: optionalText(raw.title, `${field}.title`, 160) || id,
      summary: optionalText(raw.summary, `${field}.summary`, 400),
      category: optionalText(raw.category, `${field}.category`, 80),
      tags: stringList(raw.tags, `${field}.tags`, 12),
      author: optionalText(raw.author, `${field}.author`, 160),
      detailUrl: marketLink(raw.detailUrl, `${field}.detailUrl`),
      installUrl,
      featured: raw.featured === true,
      version: optionalText(raw.version, `${field}.version`, 40),
      members: memberList(raw.members, `${field}.members`),
      ...(install ? { install } : {}),
    };
  });
  return { total, items };
}

async function fetchPage(url: string, fetcher: Fetcher): Promise<{ total: number; items: MarketTemplateEntry[] }> {
  const response = await fetcher(url, {
    headers: { accept: "application/json, text/plain;q=0.9" },
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`The market returned HTTP ${response.status}`);
  const announced = Number(response.headers.get("content-length") ?? 0);
  if (announced > MAX_PAGE_BYTES) throw new Error("The market template list is too large");
  const raw = await response.text();
  if (Buffer.byteLength(raw) > MAX_PAGE_BYTES) throw new Error("The market template list is too large");
  return parseMarketTemplatePage(JSON.parse(raw));
}

type MarketTemplatesLoader = (kind: MarketLibraryKind) => Promise<MarketTemplateList | null>;
let testLoader: MarketTemplatesLoader | null = null;
const cache = new Map<MarketLibraryKind, { at: number; list: MarketTemplateList }>();

/** Test seam: replace the network read, or pass null to restore it and forget every cached library. */
export function setMarketTemplatesForTests(loader: MarketTemplatesLoader | null): void {
  testLoader = loader;
  cache.clear();
}

/** One library, or null so the caller falls back to the templates built into the app. Every page the count asks
 * for is read, so the panel lists all 276 employees rather than the first 100. */
export async function loadMarketTemplates(
  kind: MarketLibraryKind,
  { fetcher = fetch, now = Date.now() }: { fetcher?: Fetcher; now?: number } = {},
): Promise<MarketTemplateList | null> {
  if (testLoader) return testLoader(kind);
  const hit = cache.get(kind);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.list;
  try {
    const items: MarketTemplateEntry[] = [];
    const ids = new Set<string>();
    let total = 0;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const parsed = await fetchPage(marketTemplateItemsUrl(kind, page), fetcher);
      total = parsed.total;
      for (const item of parsed.items) {
        if (ids.has(item.id)) continue;
        ids.add(item.id);
        items.push(item);
      }
      if (items.length >= total || parsed.items.length < PAGE_SIZE || items.length >= MAX_ITEMS) break;
    }
    // A library the market says is empty is more likely a broken answer than an empty shelf.
    if (items.length === 0) return null;
    // The order is the API's: recommended entries already lead it, and a hidden one never reaches here.
    const list: MarketTemplateList = { format: "mengbot.templates", version: 1, kind, total, items };
    cache.set(kind, { at: now, list });
    return list;
  } catch {
    return null;
  }
}
