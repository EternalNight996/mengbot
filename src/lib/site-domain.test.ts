import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SITE_DOMAIN,
  SITE_PRESETS,
  clearFailover,
  normalizeSiteDomain,
  probeSiteDomain,
  readFailoverDomain,
  readSiteDomain,
  readSitePreset,
  resolveReachableDomain,
  siteRoot,
  siteUrl,
  withSiteHost,
  writeSiteDomain,
} from "./site-domain";

const STORAGE = new Map<string, string>();
const localStorageStub = {
  getItem: (key: string) => STORAGE.get(key) ?? null,
  setItem: (key: string, value: string) => { STORAGE.set(key, String(value)); },
  removeItem: (key: string) => { STORAGE.delete(key); },
  clear: () => STORAGE.clear(),
  key: (index: number) => [...STORAGE.keys()][index] ?? null,
  get length() { return STORAGE.size; },
};

/** Answers only for the hosts listed, like a domain whose DNS record was pulled. */
const answering = (reachable: readonly string[]) => vi.fn(async (input: unknown) => {
  const host = new URL(String(input)).hostname;
  if (!reachable.includes(host)) throw new Error("unreachable");
  return new Response("", { status: 200 });
});

beforeEach(() => {
  STORAGE.clear();
  vi.stubGlobal("window", { localStorage: localStorageStub });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("what counts as a site domain", () => {
  it("keeps the root host of a pasted address or a service host", () => {
    expect([
      "https://cloud.mengbot.com.cn/apps?tab=1",
      "  WWW.MengBot.COM.CN ",
      "docs.mengbot.com.cn",
      "mengbot.com.cn",
    ].map((value) => normalizeSiteDomain(value))).toEqual(["mengbot.com.cn", "mengbot.com.cn", "mengbot.com.cn", "mengbot.com.cn"]);
    // A subdomain nobody ships is part of the root domain the person meant.
    expect(normalizeSiteDomain("shop.example.com")).toBe("shop.example.com");
  });

  it("refuses anything that is not a bare root domain", () => {
    for (const value of ["", "   ", "localhost", "a..b", ".cn", "mengbot.com.cn.", "http://", "meng bot.com", "x".repeat(254)]) {
      expect(normalizeSiteDomain(value)).toBeNull();
    }
    expect(normalizeSiteDomain(42)).toBeNull();
    expect(normalizeSiteDomain(null)).toBeNull();
  });
});

describe("the domain in use", () => {
  it("ships the one that answers today, and offers the official one as a preset", () => {
    expect(DEFAULT_SITE_DOMAIN).toBe("mengbot.com.cn");
    expect(SITE_PRESETS.map((preset) => preset.domain)).toEqual(["mengbot.com.cn", "mengbot.com"]);
    expect(readSiteDomain()).toBe("mengbot.com.cn");
    expect(readSitePreset()).toBe("official");
  });

  it("points every site address at the person's choice", () => {
    writeSiteDomain("mengbot.com.cn");
    expect(readSiteDomain()).toBe("mengbot.com.cn");
    expect(readSitePreset()).toBe("official");
    expect(siteUrl("cloud")).toBe("https://cloud.mengbot.com.cn");
    expect(siteRoot("/download")).toBe("https://mengbot.com.cn/download");
    writeSiteDomain("example.test");
    expect(readSitePreset()).toBeNull();
    expect(siteUrl("market", "/files/a.md")).toBe("https://market.example.test/files/a.md");
    writeSiteDomain(null);
    expect(readSiteDomain()).toBe("mengbot.com.cn");
  });

  it("moves catalog links written on the other domain onto the one in use", () => {
    writeSiteDomain("example.test");
    // Files are deployment artifacts, not site entrances: they stay on the host that actually serves them.
    // Rewriting them is what turned every install link into a 404 on a domain with no A record yet.
    expect(withSiteHost("https://market.mengbot.com.cn/files/x.md")).toBe("https://market.mengbot.com.cn/files/x.md");
    expect(withSiteHost("https://prompt.mengbot.com.cn/apps?a=1")).toBe("https://prompt.example.test/apps?a=1");
    expect(withSiteHost("https://mengbot.com.cn/root")).toBe("https://mengbot.com.cn/root");
    expect(withSiteHost("https://github.com/a/b")).toBe("https://github.com/a/b");
    expect(withSiteHost("")).toBe("");
  });

  it("never sends an install link to the official domain while it has no address", () => {
    // 这正是线上那条 404：链接被改写到 mengbot.com.cn，而它还没有 A 记录。
    writeSiteDomain("mengbot.com.cn");
    expect(withSiteHost("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md"))
      .toBe("https://market.mengbot.com.cn/files/packages/zh/ao-wf-003.md");
    // 站点入口本身仍然跟随选择。
    expect(withSiteHost("https://market.mengbot.com.cn/workflows/ao-wf-003")).toBe("https://market.mengbot.com.cn/workflows/ao-wf-003");
    writeSiteDomain(null);
  });
});

describe("switching when the official domain goes dark", () => {
  it("never overrides a choice the person made, even when it is down", async () => {
    const fetchStub = answering([]);
    vi.stubGlobal("fetch", fetchStub);
    writeSiteDomain("mengbot.com");
    await expect(resolveReachableDomain()).resolves.toEqual({ domain: "mengbot.com", switched: false });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("falls to the stand-by domain when the one in use does not answer", async () => {
    vi.stubGlobal("fetch", answering(["cloud.mengbot.com"]));
    await expect(resolveReachableDomain()).resolves.toEqual({ domain: "mengbot.com", switched: true });
    expect(readSiteDomain()).toBe("mengbot.com");
    expect(readFailoverDomain()).toBe("mengbot.com");
  });

  it("stays on the shipped domain when nothing answers, instead of inventing one", async () => {
    vi.stubGlobal("fetch", answering([]));
    await expect(resolveReachableDomain()).resolves.toEqual({ domain: "mengbot.com.cn", switched: false });
    expect(STORAGE.get("mengbot.siteDomain")).toBeUndefined();
    expect(readFailoverDomain()).toBeNull();
  });

  it("forgets an automatic switch when asked, so the next launch probes again", () => {
    STORAGE.set("mengbot.siteDomain", "mengbot.com");
    STORAGE.set("mengbot.siteDomainFailover", "mengbot.com");
    clearFailover();
    expect(readSiteDomain()).toBe("mengbot.com.cn");
    expect(readFailoverDomain()).toBeNull();
  });
});

describe("probing a domain", () => {
  it("counts a completed request as reachable and a failed one as not", async () => {
    vi.stubGlobal("fetch", answering(["cloud.mengbot.com.cn"]));
    await expect(probeSiteDomain("mengbot.com.cn")).resolves.toBe(true);
    await expect(probeSiteDomain("mengbot.com")).resolves.toBe(false);
  });
});
