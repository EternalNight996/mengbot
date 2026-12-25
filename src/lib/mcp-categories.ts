// Pure MCP shelf rules shared by the plugins page and its tests: one Chinese taxonomy over the market's mixed raw
// categories, video-creation entries pinned first, and a newest-first order built only from fields the market really
// publishes (version is the release date today, e.g. 2026-11-08). No React, no I/O, no hard-coded catalogue entries.

/** The classification inputs a market MCP entry carries. Everything is optional so partial rows still classify safely. */
export interface McpCategoryInput {
  title?: string;
  summary?: string;
  category?: string;
  tags?: readonly string[];
}

/** The fields the newest-first order reads. */
export interface McpSortableInput {
  title?: string;
  version?: string;
  featured?: boolean;
}

/** The plugin page's unified categories, in display order. Video creation is always the first shelf. */
export const MCP_CATEGORIES = [
  { id: "video", label: "视频创作" },
  { id: "search", label: "搜索与资讯" },
  { id: "developer", label: "开发工具" },
  { id: "browser", label: "浏览器自动化" },
  { id: "documents", label: "文档办公" },
  { id: "finance", label: "金融数据" },
  { id: "social", label: "社交通讯" },
  { id: "lifestyle", label: "生活出行" },
  { id: "knowledge", label: "知识与记忆" },
  { id: "design", label: "设计与创意" },
  { id: "other", label: "其他" },
] as const;

export type McpCategoryId = (typeof MCP_CATEGORIES)[number]["id"];
/** "all" is the default filter pill: every entry, with video creation pinned first. */
export type McpCategoryFilter = "all" | McpCategoryId;

const LABELS: Record<McpCategoryId, string> = Object.fromEntries(
  MCP_CATEGORIES.map((category) => [category.id, category.label]),
) as Record<McpCategoryId, string>;

/** The Chinese label of a normalized category. */
export function mcpCategoryLabel(id: McpCategoryId): string {
  return LABELS[id];
}

// "媒体" counts for entertainment/media tools but never for the 社交媒体 (social) category or tag.
const VIDEO_PATTERN = /(video|短剧|短视频|视频|影视|剪映|即梦|seedance|字幕|配音|(?<!社交)媒体|剪辑|douyin|抖音|entertainment[-_ ]and[-_ ]media)/iu;

/**
 * Whether a market entry is about creating, editing or publishing video. It deliberately reads category, tags, title
 * and summary, so a new video plugin lands in the pinned shelf even when its publisher picks a vague or English
 * category. Today the live market has exactly one such entry: zephyr/douyin-mcp-server.
 */
export function isVideoMcp(entry: McpCategoryInput): boolean {
  const fields = [entry.category ?? "", entry.title ?? "", entry.summary ?? "", ...(entry.tags ?? [])];
  return fields.some((field) => typeof field === "string" && VIDEO_PATTERN.test(field));
}

/** Strong title keywords are checked in this order, before the market's raw category, because publishers mislabel. */
const TITLE_RULES: ReadonlyArray<readonly [McpCategoryId, RegExp]> = [
  ["finance", /(股票|基金|证券|同花顺|天眼查|支付宝|支付|账单|财务|金融|finance|stock|trading|bank)/iu],
  ["lifestyle", /(地图|酒店|车票|机票|航班|打车|出行|位置服务|位置|12306|高德|amap|travel|hotel|flight|train)/iu],
  // Before developer keywords: "Chrome开发者工具" is browser automation, not a coding tool.
  ["browser", /(浏览器|网页自动化|自动化助手|playwright|puppeteer|chrome|chromium|selenium|browser)/iu],
  ["search", /(搜索|检索|必应|bing|brave|serper|jina|google)/iu],
  ["documents", /(文档|表格|演示文稿|幻灯片|ppt|word|excel|pdf|markdown|office|document|飞书|wps|语雀)/iu],
  // Before developer keywords: TDesign and MasterGo are design tools even when tagged 开发者工具.
  ["design", /(figma|mastergo|tdesign|设计|创意|绘图|图像|图片|sketch|canvas|design)/iu],
  ["knowledge", /(记忆|知识|笔记|备忘录|memory|knowledge|memos)/iu],
  ["developer", /(开发者工具|开发工具|开发|代码|编程|编译|调试|部署|日志|数据库|mysql|postgres|sqlite|mongo|redis|git|github|gitlab|docker|kubernetes|cloudbase|腾讯云|tapd|\bide\b|sdk|\bapi\b|supabase)/iu],
];

/**
 * Raw category / tag spellings the market actually uses, English and Chinese, mapped to one unified category.
 * Vendor buckets (腾讯产品MCP), fuzzy labels (内容抓取, 数据库与文件) and "other" are intentionally absent: they say too
 * little, so title keywords and the entry's other tags decide first, with FALLBACK_RAW_IDS as the last resort.
 */
const RAW_CATEGORY_IDS: Record<string, McpCategoryId> = {
  video: "video", "视频创作": "video", "视频": "video", "短视频": "video", "影视": "video", "媒体": "video",
  "entertainment-and-media": "video", entertainment: "video",
  search: "search", "search-engine": "search", "搜索与资讯": "search", "搜索与信息检索": "search", "搜索": "search", "信息检索": "search", "资讯": "search",
  "developer-tools": "developer", developer: "developer", "开发者工具": "developer", "开发工具": "developer",
  "browser-automation": "browser", browser: "browser", "浏览器自动化": "browser",
  "文档工具": "documents", "文档办公": "documents", "文档": "documents", productivity: "documents", "office": "documents",
  finance: "finance", "金融数据": "finance", "金融": "finance", fintech: "finance",
  communication: "social", "社交媒体": "social", "社交通讯": "social", social: "social",
  "location-services": "lifestyle", "位置服务": "lifestyle", "travel-and-transportation": "lifestyle", "生活出行": "lifestyle", "出行": "lifestyle", travel: "lifestyle",
  "knowledge-and-memory": "knowledge", "知识与记忆": "knowledge", "知识": "knowledge",
  "设计与创意": "design", "design": "design", "设计": "design", creative: "design",
};

/** Labels too vague to decide on their own; used only after title keywords and the other tags had their say. */
const FALLBACK_RAW_IDS: Record<string, McpCategoryId> = {
  "内容抓取": "search", "content-scraping": "search", "web-scraping": "search",
  "数据库与文件": "developer", "database-and-files": "developer", "database": "developer", "databases": "developer",
};

function normalizeToken(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/[\s_]+/gu, "-");
}

/**
 * Map one market MCP entry to the unified category id.
 *
 * Order: video rules → strong title keywords → the raw category when it is a recognised label → the entry's tags in
 * their published order → vague raw labels → "其他". The result is stable for the same input and never invents a
 * category the definitions do not contain.
 */
export function normalizeMcpCategory(entry: McpCategoryInput): McpCategoryId {
  if (isVideoMcp(entry)) return "video";
  const title = entry.title ?? "";
  for (const [id, pattern] of TITLE_RULES) {
    if (pattern.test(title)) return id;
  }
  const raw = normalizeToken(entry.category);
  if (raw && raw in RAW_CATEGORY_IDS) return RAW_CATEGORY_IDS[raw]!;
  for (const tag of entry.tags ?? []) {
    const token = normalizeToken(tag);
    const mapped = token && token in RAW_CATEGORY_IDS ? RAW_CATEGORY_IDS[token] : undefined;
    if (mapped) return mapped;
  }
  if (raw && raw in FALLBACK_RAW_IDS) return FALLBACK_RAW_IDS[raw]!;
  return "other";
}

/** The unified label for an entry's category. */
export function mcpCategoryLabelOf(entry: McpCategoryInput): string {
  return mcpCategoryLabel(normalizeMcpCategory(entry));
}

/**
 * The day a version label names, as a UTC millisecond value; 0 when it names no real date. Only a leading ISO calendar
 * date counts (2026-11-08 or 2026-11-08T…); "1.0.0", "latest" or a made-up day 2026-02-31 are undated.
 */
export function mcpVersionDay(version: string | undefined): number {
  if (typeof version !== "string") return 0;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/u.exec(version.trim());
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const value = Date.UTC(year, month - 1, day);
  const date = new Date(value);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return 0;
  return value;
}

/** Date descending (undated last), then featured first, then title; callers keep input order for full ties. */
export function compareMcpsNewestFirst(a: McpSortableInput, b: McpSortableInput): number {
  const byDay = mcpVersionDay(b.version) - mcpVersionDay(a.version);
  if (byDay !== 0) return byDay;
  const byFeatured = Number(b.featured === true) - Number(a.featured === true);
  if (byFeatured !== 0) return byFeatured;
  return (a.title ?? "").localeCompare(b.title ?? "", "zh-Hans-CN", { numeric: true, sensitivity: "base" });
}

/** Newest first by the market's version date; featured breaks same-day ties, then title; ties keep input order. */
export function sortMcpsNewestFirst<T extends McpSortableInput>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => compareMcpsNewestFirst(a.item, b.item) || a.index - b.index)
    .map(({ item }) => item);
}

/** Total plus one count per unified category, in display order (zero-count categories included for the pills). */
export function mcpCategoryCounts(items: readonly McpCategoryInput[]): {
  all: number;
  categories: Array<{ id: McpCategoryId; label: string; count: number }>;
} {
  const counts = new Map<McpCategoryId, number>(MCP_CATEGORIES.map(({ id }) => [id, 0]));
  for (const item of items) {
    const id = normalizeMcpCategory(item);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return {
    all: items.length,
    categories: MCP_CATEGORIES.map(({ id, label }) => ({ id, label, count: counts.get(id) ?? 0 })),
  };
}

/** Keep only one unified category, or every entry for "all" (input order preserved). */
export function filterMcpsByCategory<T extends McpCategoryInput>(items: readonly T[], category: McpCategoryFilter): T[] {
  return category === "all" ? [...items] : items.filter((item) => normalizeMcpCategory(item) === category);
}

export interface McpCategoryGroup<T> {
  id: McpCategoryId;
  label: string;
  items: T[];
}

/** Non-empty groups in display order; each group keeps the input order of its entries. */
export function groupMcpsByCategory<T extends McpCategoryInput>(items: readonly T[]): Array<McpCategoryGroup<T>> {
  const buckets = new Map<McpCategoryId, T[]>();
  for (const item of items) {
    const id = normalizeMcpCategory(item);
    const bucket = buckets.get(id);
    if (bucket) bucket.push(item);
    else buckets.set(id, [item]);
  }
  return MCP_CATEGORIES.flatMap(({ id, label }) => {
    const bucket = buckets.get(id);
    return bucket?.length ? [{ id, label, items: bucket }] : [];
  });
}

export interface McpShelfSections<T> {
  video: T[];
  latest: T[];
}

/**
 * The default "all" view: video-creation entries pinned first as their own shelf, then every other entry under
 * "latest". Both shelves are newest first. No entry is dropped or duplicated.
 */
export function splitMcpShelf<T extends McpCategoryInput & McpSortableInput>(items: readonly T[]): McpShelfSections<T> {
  const video: T[] = [];
  const latest: T[] = [];
  for (const item of items) {
    if (normalizeMcpCategory(item) === "video") video.push(item);
    else latest.push(item);
  }
  return { video: sortMcpsNewestFirst(video), latest: sortMcpsNewestFirst(latest) };
}

/** Move entries a predicate marks unavailable behind the rest, keeping each side's order. */
export function partitionMcpsByAvailability<T>(items: readonly T[], unavailable: (item: T) => boolean): { available: T[]; unavailable: T[] } {
  const available: T[] = [];
  const hidden: T[] = [];
  for (const item of items) (unavailable(item) ? hidden : available).push(item);
  return { available, unavailable: hidden };
}
