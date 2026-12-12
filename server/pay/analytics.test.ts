import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AnalyticsError, marketOverview, startOfChinaDay } from "./analytics.ts";

const ENV_KEYS = ["UMAMI_URL", "UMAMI_API_KEY", "UMAMI_USERNAME", "UMAMI_PASSWORD", "UMAMI_WEBSITE_ID", "UMAMI_MARKET_WEBSITE_ID"] as const;

function jsonResponse(data: unknown): Response {
  return { ok: true, status: 200, json: async () => data } as unknown as Response;
}

/**
 * The market asks Umami for three windows in one round, in this order: all time, today in China time, and the
 * last ten minutes ("online"). The stub answers by call order, which is the order marketOverview issues them.
 */
function umamiFetch(options: { allTime: unknown | Error; today: unknown | Error; recent: unknown | Error }) {
  let calls = 0;
  return vi.fn(async (_input: string | URL | Request) => {
    const answer = [options.allTime, options.today, options.recent][calls++]!;
    if (answer instanceof Error) return { ok: false, status: 500, json: async () => ({}) } as unknown as Response;
    return jsonResponse(answer);
  });
}

function startAtOf(call: unknown[]): number {
  return Number(new URL(String(call[0])).searchParams.get("startAt"));
}

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.UMAMI_URL = "https://umami.test";
  process.env.UMAMI_API_KEY = "umami_test_key";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("market overview", () => {
  it("reads three windows: all time, today, and the last ten minutes", async () => {
    process.env.UMAMI_WEBSITE_ID = "site-flat";
    const fetchStub = umamiFetch({
      allTime: { pageviews: 12876, visitors: 5120, visits: 5200, bounces: 900, totaltime: 40_000 },
      today: { pageviews: 342, visitors: 210, visits: 220, bounces: 30, totaltime: 900 },
      recent: { pageviews: 21, visitors: 7, visits: 8, bounces: 1, totaltime: 60 },
    });
    vi.stubGlobal("fetch", fetchStub);

    const overview = await marketOverview();
    expect(overview.pageviews).toEqual({ total: 12876, today: 342 });
    expect(overview.visitors).toEqual({ total: 5120, today: 210 });
    expect(overview.online).toBe(7);
    expect(fetchStub).toHaveBeenCalledTimes(3);
    expect(startAtOf(fetchStub.mock.calls[0]!)).toBe(Date.UTC(2020, 0, 1));
    // "Online" is a ten-minute window, not whatever Umami's realtime endpoint happens to mean.
    expect(Math.abs(startAtOf(fetchStub.mock.calls[2]!) - (Date.now() - 10 * 60_000))).toBeLessThan(5_000);
  });

  it("reads the storefront's own Umami site when one is configured", async () => {
    // The storefront's tracker carries its own site id; the console's behaviour panel keeps the desktop app's one.
    process.env.UMAMI_WEBSITE_ID = "site-desktop";
    process.env.UMAMI_MARKET_WEBSITE_ID = "site-market";
    const fetchStub = umamiFetch({
      allTime: { pageviews: 40, visitors: 20 },
      today: { pageviews: 4, visitors: 2 },
      recent: { pageviews: 1, visitors: 1 },
    });
    vi.stubGlobal("fetch", fetchStub);

    await marketOverview();
    const urls = fetchStub.mock.calls.map((call) => String(call[0]));
    expect(urls).toHaveLength(3);
    expect(urls.every((url) => url.includes("/api/websites/site-market/"))).toBe(true);
  });

  it("reads Umami 2.x { value } numbers", async () => {
    process.env.UMAMI_WEBSITE_ID = "site-nested";
    vi.stubGlobal("fetch", umamiFetch({
      allTime: { pageviews: { value: 900, prev: 0 }, visitors: { value: 420, prev: 0 }, visits: { value: 430, prev: 0 } },
      today: { pageviews: { value: 30, prev: 0 }, visitors: { value: 12, prev: 0 } },
      recent: { pageviews: { value: 3, prev: 0 }, visitors: { value: 3, prev: 0 } },
    }));

    const overview = await marketOverview();
    expect(overview.pageviews).toEqual({ total: 900, today: 30 });
    expect(overview.visitors).toEqual({ total: 420, today: 12 });
    expect(overview.online).toBe(3);
  });

  it("keeps the totals when the online window cannot be read", async () => {
    process.env.UMAMI_WEBSITE_ID = "site-no-recent";
    vi.stubGlobal("fetch", umamiFetch({
      allTime: { pageviews: 5, visitors: 4 },
      today: { pageviews: 1, visitors: 1 },
      recent: new Error("stats failed"),
    }));

    const overview = await marketOverview();
    expect(overview.pageviews.total).toBe(5);
    expect(overview.online).toBeNull();
  });

  it("says the statistics are unavailable when Umami is not configured", async () => {
    delete process.env.UMAMI_WEBSITE_ID;
    await expect(marketOverview()).rejects.toBeInstanceOf(AnalyticsError);
    await expect(marketOverview()).rejects.toMatchObject({ status: 503 });
  });
});

describe("the China-time day boundary", () => {
  it("starts the day at 00:00 Asia/Shanghai, not at UTC midnight", () => {
    // 2026-11-10 02:00 in Shanghai is still 2026-11-09 18:00 UTC.
    const now = Date.UTC(2026, 10, 9, 18, 0, 0);
    expect(startOfChinaDay(now)).toBe(Date.UTC(2026, 10, 9, 16, 0, 0));
    // One minute before Shanghai midnight still belongs to the previous China day.
    expect(startOfChinaDay(Date.UTC(2026, 10, 9, 15, 59, 0))).toBe(Date.UTC(2026, 10, 8, 16, 0, 0));
  });
});
