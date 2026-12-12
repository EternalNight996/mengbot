// Read-only proxy for the self-hosted Umami instance. The API key never reaches the browser: only the console's
// own session can ask for aggregates, and this module caches them briefly.
const RANGES: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90 };
const TTL_MS = 60_000;
// The storefront's own numbers are public and tiny, so they get their own short cache.
const OVERVIEW_TTL_MS = 30_000;
// "Online" means visitors seen in the last ten minutes; the page reads it once per load, it never polls.
const ONLINE_WINDOW_MS = 10 * 60_000;
const CN_OFFSET_MS = 8 * 3_600_000;
// Umami only aggregates over a date range; the market went live long after 2020, so that start means "all time".
const ALL_TIME_START = Date.UTC(2020, 0, 1);

export class AnalyticsError extends Error {
  status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}

// The console's behaviour panel reads the desktop app's Umami site; the storefront's own numbers come from a
// separate site whose id must match the tracker on the page. UMAMI_MARKET_WEBSITE_ID selects that second site and
// falls back to UMAMI_WEBSITE_ID so a single-site install keeps working.
function config() {
  const url = (process.env.UMAMI_URL ?? "").replace(/\/+$/, "");
  const key = process.env.UMAMI_API_KEY ?? "";
  const user = process.env.UMAMI_USERNAME ?? "";
  const pass = process.env.UMAMI_PASSWORD ?? "";
  const website = (process.env.UMAMI_WEBSITE_ID ?? "").trim();
  const marketWebsite = (process.env.UMAMI_MARKET_WEBSITE_ID ?? "").trim() || website;
  return url && website && (key || (user && pass)) ? { url, key, user, pass, website, marketWebsite } : null;
}

let sessionToken = "";

async function authToken(cfg: { url: string; key: string; user: string; pass: string }): Promise<string> {
  if (cfg.key) return cfg.key;
  if (sessionToken) return sessionToken;
  const response = await fetch(cfg.url + "/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: cfg.user, password: cfg.pass }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new AnalyticsError("统计服务登录失败");
  const body = await response.json() as { token?: unknown };
  if (typeof body.token !== "string" || !body.token) throw new AnalyticsError("统计服务登录失败");
  sessionToken = body.token;
  return sessionToken;
}

const cache = new Map<string, { at: number; data: unknown }>();

async function umami(path: string): Promise<unknown> {
  const cfg = config();
  if (!cfg) throw new AnalyticsError("行为分析未配置", 503);
  const token = await authToken(cfg);
  let response = await fetch(cfg.url + path, {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 401 && !cfg.key) {
    sessionToken = "";
    response = await fetch(cfg.url + path, {
      headers: { authorization: `Bearer ${await authToken(cfg)}`, accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  }
  if (!response.ok) throw new AnalyticsError(`统计服务返回 ${response.status}`);
  return response.json();
}

/** Umami 3.x answers with plain numbers; 2.x wraps them as { value, prev }. Accept either. */
function metric(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === "string" && raw.trim() !== "") return Number(raw) || 0;
  if (raw && typeof raw === "object" && "value" in raw) return metric((raw as { value?: unknown }).value);
  return 0;
}

/** /stats answers with one row: an object on most builds, an array on the 3.x query layer. */
function statsRow(raw: unknown): Record<string, unknown> {
  if (Array.isArray(raw)) return (raw[0] as Record<string, unknown> | undefined) ?? {};
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

/** The storefront counts "today" in China time, wherever the server happens to run. */
export function startOfChinaDay(now: number): number {
  return Math.floor((now + CN_OFFSET_MS) / 86_400_000) * 86_400_000 - CN_OFFSET_MS;
}

export interface MarketOverview {
  pageviews: { total: number; today: number };
  visitors: { total: number; today: number };
  online: number | null;
  generatedAt: string;
}

/**
 * What the storefront's right rail shows. The page asks once when it loads and never polls, so one answer carries
 * everything: all-time pageviews, today's pageviews, and the visitors seen in the last ten minutes ("online").
 * The market is a static site, so this is the only place the Umami key is used for it.
 */
export async function marketOverview(): Promise<MarketOverview> {
  const cfg = config();
  if (!cfg) throw new AnalyticsError("统计未配置", 503);
  const cacheKey = "overview:" + cfg.marketWebsite;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < OVERVIEW_TTL_MS) return hit.data as MarketOverview;
  const now = Date.now();
  const statsPath = (startAt: number) =>
    "/api/websites/" + cfg.marketWebsite + "/stats?startAt=" + startAt + "&endAt=" + now;
  // Three windows in one round: all time, today in China time, and the last ten minutes for "online".
  const [all, today, recent] = await Promise.all([
    umami(statsPath(ALL_TIME_START)),
    umami(statsPath(startOfChinaDay(now))),
    umami(statsPath(now - ONLINE_WINDOW_MS)).catch(() => null),
  ]);
  const allRow = statsRow(all);
  const todayRow = statsRow(today);
  const data: MarketOverview = {
    pageviews: { total: metric(allRow.pageviews), today: metric(todayRow.pageviews) },
    visitors: { total: metric(allRow.visitors), today: metric(todayRow.visitors) },
    online: recent == null ? null : metric(statsRow(recent).visitors),
    generatedAt: new Date(now).toISOString(),
  };
  cache.set(cacheKey, { at: now, data });
  return data;
}

export function analyticsRange(value: string | null): { key: string; days: number } {
  const key = value && Object.hasOwn(RANGES, value) ? value : "30d";
  return { key, days: RANGES[key] };
}

export async function analyticsOverview(value: string | null) {
  const cfg = config();
  if (!cfg) throw new AnalyticsError("行为分析未配置", 503);
  const { key, days } = analyticsRange(value);
  const cacheKey = `${cfg.website}:${key}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const end = Date.now();
  const start = end - days * 86_400_000;
  const query = `?startAt=${start}&endAt=${end}`;
  const [stats, events, pages] = await Promise.all([
    umami(`/api/websites/${cfg.website}/stats${query}`),
    umami(`/api/websites/${cfg.website}/metrics${query}&type=event`).catch(() => []),
    umami(`/api/websites/${cfg.website}/metrics${query}&type=path`).catch(() => []),
  ]);
  const data = { range: key, stats, topEvents: events, topPages: pages };
  cache.set(cacheKey, { at: Date.now(), data });
  return data;
}
