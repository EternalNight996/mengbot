// The public market API: the storefront stays a static site; this turns the same catalog files and the admin's
// overrides into what a client fetches, each item carrying the address of its static page.
import { createHash } from "node:crypto";

import { fileMarketRows, mergedMarketRows } from "./market-catalog.ts";
import type { MarketItem, MarketOverride, MarketStore, MarketType } from "./market.ts";

export const MARKET_TYPES: readonly MarketType[] = ["skills", "apps", "mcp", "teams", "workflows", "staff"];
export const MARKET_REGIONS = ["cn", "global"] as const;
export type MarketRegion = (typeof MARKET_REGIONS)[number];
export const MARKET_EVENT_KINDS = ["view", "like", "install"] as const;
export type MarketEventKind = (typeof MARKET_EVENT_KINDS)[number];

/** Where each market type's static detail pages live on the storefront (apps/market build.mjs KIND.section). */
const SECTION: Record<MarketType, string> = {
  skills: "skills",
  apps: "connectors/app",
  mcp: "connectors/mcp",
  teams: "teams",
  workflows: "workflows",
  staff: "staff",
};

export function isMarketTypeValue(value: unknown): value is MarketType {
  return typeof value === "string" && (MARKET_TYPES as readonly string[]).includes(value);
}

export function isMarketRegion(value: unknown): value is MarketRegion {
  return value === "cn" || value === "global";
}

export function isMarketEventKind(value: unknown): value is MarketEventKind {
  return typeof value === "string" && (MARKET_EVENT_KINDS as readonly string[]).includes(value);
}

/** The item's static page: `/skills/skills-sh~playwright-cli.html`, under `/intl` for the global storefront. */
export function marketDetailUrl(base: string, type: MarketType, id: string, region: MarketRegion = "cn"): string {
  const slug = String(id).replace(/\//g, "~");
  const root = region === "global" ? `${base}/intl` : base;
  return `${root}/${SECTION[type]}/${encodeURI(slug)}.html`;
}

/** The install package a team or staff page offers, when the source data names one. */
export function marketInstallUrl(base: string, raw: Record<string, unknown> | undefined): string | null {
  const extra = raw?.extra as { installUrl?: unknown } | undefined;
  const value = typeof extra?.installUrl === "string" ? extra.installUrl.trim() : "";
  if (!value) return null;
  if (/^https:\/\//i.test(value)) return value;
  return `${base}/${value.replace(/^\/+/, "")}`;
}

export function readMarketRows(dir: string, type: MarketType): Array<Record<string, unknown>> {
  // market.json is what the storefront build renders; reading the same file keeps titles, members and versions equal.
  return mergedMarketRows(dir, type) ?? fileMarketRows(dir, type);
}

export interface MarketCounts {
  views: number;
  likes: number;
  installs: number;
}

export interface MarketWireMember {
  name: string;
  avatar: string;
  emoji: string;
  color: string;
}

export interface MarketWireItem {
  type: MarketType;
  id: string;
  title: string;
  summary: string;
  category: string;
  tags: string[];
  author: string;
  detailUrl: string;
  installUrl?: string;
  featured: boolean;
  /** 这条资源的版本：后台可填，数据自带则用数据，再退到上架日期。客户端用它显示版本、判断可更新。 */
  version: string;
  /** 团队 / 工作流里的成员：客户端卡片画成叠层头像，和员工模板的单人头像区分开。 */
  members?: MarketWireMember[];
  /** 员工模板：岗位定位、质量标注与来源仓库；其他类型不出现这些字段。 */
  position?: string;
  quality?: string;
  qualityNote?: string;
  sourceRepo?: string;
  stats: MarketCounts;
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

const MEMBER_LIMIT = 4;
const VERSION_MAX = 40;

/**
 * The version a card shows: the console's own label wins, then the item's own field, then the day it went up.
 * Every market item therefore has one, which is what "上架 / 下架 / 有更新" needs to compare.
 */
export function marketVersion(raw: Record<string, unknown> | undefined, override: MarketOverride | undefined): string {
  const extra = raw?.extra as { version?: unknown } | undefined;
  return text(override?.version, VERSION_MAX) || text(raw?.version, VERSION_MAX) || text(extra?.version, VERSION_MAX) || text(raw?.published, VERSION_MAX);
}

/** A member avatar the site serves, as an absolute URL a client can load: https stays, a site path is rebased. */
function memberAvatar(base: string, value: unknown): string {
  const raw = text(value, 300);
  if (!raw || raw.startsWith("data:")) return "";
  if (/^https:\/\//i.test(raw)) return raw;
  return raw.startsWith("/") ? base + raw : "";
}

/**
 * The people inside a team or workflow pack, for the client's stacked avatars. Only what the card draws is sent:
 * a name, an avatar, an emoji and a colour, at most four.
 */
export function marketMembers(raw: Record<string, unknown> | undefined, base: string): MarketWireMember[] {
  const extra = raw?.extra as { membersList?: unknown } | undefined;
  const list = Array.isArray(extra?.membersList) ? extra.membersList : [];
  const out: MarketWireMember[] = [];
  for (const entry of list.slice(0, MEMBER_LIMIT)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const name = text(record.name, 40);
    if (!name) continue;
    out.push({
      name,
      avatar: memberAvatar(base, record.avatar),
      emoji: text(record.emoji, 8),
      color: text(record.color, 16),
    });
  }
  return out;
}

/** One item as the API publishes it: the admin's overrides win, the static page address always points at the site. */
export function marketWireItem(input: {
  base: string;
  region: MarketRegion;
  type: MarketType;
  item: MarketItem;
  raw?: Record<string, unknown>;
  override?: MarketOverride;
  counts?: MarketCounts;
}): MarketWireItem {
  const { base, region, type, item, raw, override } = input;
  const installUrl = marketInstallUrl(base, raw);
  const members = marketMembers(raw, base);
  const extra = raw?.extra as Record<string, unknown> | undefined;
  const position = text(extra?.position ?? extra?.role, 120);
  const quality = text(extra?.quality, 20);
  const qualityNote = text(extra?.qualityNote, 40);
  const sourceRepo = text(extra?.sourceRepo, 300);
  return {
    type,
    id: item.id,
    title: text(override?.title, 200) || item.title,
    summary: text(override?.summary, 400) || item.summary,
    category: item.category,
    tags: Array.isArray(override?.tags) ? override.tags.map(String).slice(0, 12) : item.tags,
    author: item.author ?? "",
    detailUrl: marketDetailUrl(base, type, item.id, region),
    ...(installUrl ? { installUrl } : {}),
    // Only a pack with two or more people needs them: one person is the employee card the client already draws.
    ...(members.length > 1 ? { members } : {}),
    ...(position ? { position } : {}),
    ...(quality ? { quality } : {}),
    ...(qualityNote ? { qualityNote } : {}),
    ...(sourceRepo ? { sourceRepo } : {}),
    version: marketVersion(raw, override),
    featured: override?.featured === true,
    stats: { views: input.counts?.views ?? 0, likes: input.counts?.likes ?? 0, installs: input.counts?.installs ?? 0 },
  };
}

/** A stable, non-reversible actor id: the storefront and the client send their own random id, never a person. */
export function actorKey(value: unknown): string {
  const raw = text(value, 200);
  if (!raw) return "anon";
  return createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

export interface MarketEvent {
  type: MarketType;
  id: string;
  kind: MarketEventKind;
  actor: string;
  client: string;
  version: string;
}

/** A posted event, or null for anything the storefront could not have meant. */
export function parseMarketEvent(body: unknown): MarketEvent | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const type = record.type;
  const id = text(record.id, 200);
  const kind = record.kind;
  if (!isMarketTypeValue(type) || !id || !isMarketEventKind(kind)) return null;
  const client = text(record.client, 40) || "api";
  return { type, id, kind, actor: actorKey(record.actor), client, version: text(record.version, 40) };
}

/** The counts by item key (`type:id`), from "kind → count" rows. */
export function countRows(rows: Array<{ type: string; item_id: string; kind: string; n: number | string }>): Map<string, MarketCounts> {
  const out = new Map<string, MarketCounts>();
  for (const row of rows) {
    const key = `${row.type}:${row.item_id}`;
    const counts = out.get(key) ?? { views: 0, likes: 0, installs: 0 };
    const n = Number(row.n) || 0;
    if (row.kind === "view") counts.views += n;
    else if (row.kind === "like") counts.likes += n;
    else if (row.kind === "install") counts.installs += n;
    out.set(key, counts);
  }
  return out;
}

/** The catalog of one type: published items, the admin's overrides applied, hidden ones left out. */
export function catalogOf(input: {
  base: string;
  region: MarketRegion;
  type: MarketType;
  items: MarketItem[];
  rows: Array<Record<string, unknown>>;
  overrides: MarketStore["items"];
  counts: Map<string, MarketCounts>;
}): MarketWireItem[] {
  const rowById = new Map(input.rows.map((row) => [String(row.id ?? ""), row]));
  const out: MarketWireItem[] = [];
  for (const item of input.items) {
    const override = input.overrides[`${input.type}:${item.id}`];
    if (override?.hidden) continue;
    out.push(marketWireItem({
      base: input.base,
      region: input.region,
      type: input.type,
      item,
      // 后台新上架的条目没有静态目录行，extra 就是它的全部附加信息（installUrl / 岗位 / 质量 / 来源）。
      raw: rowById.get(item.id) ?? (item.extra ? { id: item.id, extra: item.extra } : undefined),
      override,
      counts: input.counts.get(`${input.type}:${item.id}`),
    }));
  }
  // 推荐置顶：客户端面板和站点都按这里给的顺序读，后台的「推荐」才是真的推荐，而不只是一个标记。
  // 排序是稳定的，没有推荐时保持策展顺序。
  return out.slice().sort((left, right) => Number(right.featured) - Number(left.featured));
}
