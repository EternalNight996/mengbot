// The market's libraries, as the renderer reads them (the three template kinds, and skills). The server owns the
// network (/api/market/templates) and this module owns the one read per library the panels share, so switching tabs or
// reopening a panel never asks twice for a list that already arrived.
import { api } from "@/state/store";
import { withSiteHost } from "./site-domain";
import type { MarketLibraryKind, MarketTemplateEntry, MarketTemplateList } from "../../shared/market-templates";
import { MARKET_LIBRARY_KINDS, MARKET_TEMPLATE_KINDS, isMarketLibraryKind, normalizeMarketMcpInstall } from "../../shared/market-templates";

const reads = new Map<MarketLibraryKind, Promise<MarketTemplateList | null>>();
/** When each library was last asked for. A long-lived window must not pin the first answer forever: new market
 * entries go live without a client release, so a read older than this is replaced on the next panel open. */
const readAt = new Map<MarketLibraryKind, number>();
const CACHE_MS = 5 * 60_000;

/** One library from the market, or null when it cannot be read (the caller then shows what it has built in).
 * `force` from a Retry drops the cache; otherwise a read under five minutes old is reused. */
export function loadMarketTemplates(kind: MarketLibraryKind, { force = false, now = Date.now() }: { force?: boolean; now?: number } = {}): Promise<MarketTemplateList | null> {
  const known = reads.get(kind);
  const asked = readAt.get(kind) ?? 0;
  if (known && !force && now - asked < CACHE_MS) return known;
  const read = api(`/api/market/templates?kind=${kind}`)
    .then((raw: unknown) => parseMarketTemplateList(kind, raw))
    .catch(() => null)
    .then((list) => {
      // A failed read is not remembered: the next time Templates opens it tries the market again.
      if (!list) {
        reads.delete(kind);
        readAt.delete(kind);
      }
      return list;
    });
  reads.set(kind, read);
  readAt.set(kind, now);
  return read;
}

/** Test seam: forget every read so a test starts from the network again. */
export function resetTemplateMarketForTests(): void {
  reads.clear();
  readAt.clear();
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const text = (value: unknown): string | null => typeof value === "string" && value.trim() ? value : null;

/** The stacked avatars a team or workflow card draws; a malformed member is dropped, not fatal. */
function memberList(value: unknown): MarketTemplateEntry["members"] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 4).flatMap((raw) => {
    if (!isRecord(raw)) return [];
    const name = text(raw.name);
    if (!name) return [];
    return [{ name, avatar: text(raw.avatar) ?? "", emoji: text(raw.emoji) ?? "", color: text(raw.color) ?? "" }];
  });
}

/** The server validates the market before this runs; a shape this code cannot draw is treated as no answer. */
export function parseMarketTemplateList(kind: MarketLibraryKind, value: unknown): MarketTemplateList | null {
  if (!isRecord(value) || value.format !== "mengbot.templates") return null;
  if (!isMarketLibraryKind(value.kind) || value.kind !== kind) return null;
  if (!Array.isArray(value.items)) return null;
  const total = typeof value.total === "number" && Number.isSafeInteger(value.total) && value.total >= value.items.length
    ? value.total
    : value.items.length;
  const items = value.items.filter((raw): raw is Record<string, unknown> => isRecord(raw)).flatMap((raw): MarketTemplateEntry[] => {
    const id = text(raw.id), title = text(raw.title), detailUrl = text(raw.detailUrl);
    if (!id || !title || !detailUrl) return [];
    // Normalize again in the renderer: the same shared validator decides what may be installed, even if a different
    // server build or a cached response delivered a recipe in an older or looser shape.
    const install = normalizeMarketMcpInstall(raw);
    return [{
      id,
      title,
      // The market leaves a workflow's summary blank now and then; its card still lists.
      summary: text(raw.summary) ?? "",
      category: text(raw.category) ?? "",
      tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === "string" && Boolean(tag.trim())) : [],
      author: text(raw.author) ?? "",
      detailUrl,
      installUrl: withSiteHost(text(raw.installUrl) ?? ""),
      featured: raw.featured === true,
      version: text(raw.version) ?? "",
      members: memberList(raw.members),
      ...(install ? { install } : {}),
    }];
  });
  if (items.length === 0) return null;
  return { format: "mengbot.templates", version: 1, kind, total, items };
}

/** Search matches a template by what its card shows, so the panel's search finds market templates the same way. */
export function marketTemplateMatches(entry: MarketTemplateEntry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [entry.title, entry.summary, entry.category, entry.author, entry.id, ...entry.tags]
    .some((field) => field.toLowerCase().includes(needle));
}

export { MARKET_LIBRARY_KINDS, MARKET_TEMPLATE_KINDS };
