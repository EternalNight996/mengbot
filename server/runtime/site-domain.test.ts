import { expect, it } from "vitest";

import { DEFAULT_SITE_DOMAIN, siteCookieDomain, siteDomain, siteRoot, siteUrl } from "./site-domain.ts";

it("defaults to the domain that has an A record today, not the one still being filed", () => {
  expect(DEFAULT_SITE_DOMAIN).toBe("mengbot.com.cn");
  expect([siteDomain({}), siteDomain({ MB_SITE_DOMAIN: "" }), siteDomain({ MB_SITE_DOMAIN: "   " })])
    .toEqual(["mengbot.com.cn", "mengbot.com.cn", "mengbot.com.cn"]);
});

it("takes a bare root host from MB_SITE_DOMAIN, pasted URL and leading service host included", () => {
  expect(siteDomain({ MB_SITE_DOMAIN: "mengbot.com.cn" })).toBe("mengbot.com.cn");
  expect(siteDomain({ MB_SITE_DOMAIN: " https://cloud.mengbot.com.cn/path " })).toBe("mengbot.com.cn");
  expect(siteDomain({ MB_SITE_DOMAIN: "WWW.MengBot.VIP" })).toBe("mengbot.com.cn");
});

it("refuses what is not a bare root domain and keeps the default", () => {
  for (const value of ["localhost", "a..b", ".vip", "mengbot.com.cn.", "meng bot", "x".repeat(300)]) {
    expect(siteDomain({ MB_SITE_DOMAIN: value })).toBe("mengbot.com.cn");
  }
});

it("builds every address the server hands out from that one value", () => {
  const env = { MB_SITE_DOMAIN: "mengbot.com.cn" };
  expect(siteUrl("cloud", "", env)).toBe("https://cloud.mengbot.com.cn");
  expect(siteUrl("market", "/files/a.md", env)).toBe("https://market.mengbot.com.cn/files/a.md");
  expect(siteRoot("/download", env)).toBe("https://mengbot.com.cn/download");
  expect(siteCookieDomain(env)).toBe(".mengbot.com.cn");
});

it("lets an explicit per-subdomain origin win, so one deployment can split its hosts", () => {
  const env = { MB_SITE_DOMAIN: "mengbot.com.cn", MB_CLOUD_ORIGIN: " https://cloud.example.test/ " };
  expect(siteUrl("cloud", "", env)).toBe("https://cloud.example.test");
  expect(siteUrl("cloud", "/api/health", env)).toBe("https://cloud.example.test/api/health");
  expect(siteUrl("market", "", env)).toBe("https://market.mengbot.com.cn");
});
