import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { BRAND_ICON_SLOT, brandIconDataUrl, withBrandIcon } from "./brand-icon.ts";

const here = import.meta.dirname;

describe("the brand icon in the pages this API serves", () => {
  it("is a PNG data URI, not a path the edge may not route here", () => {
    const url = brandIconDataUrl();
    expect(url.startsWith("data:image/png;base64,")).toBe(true);
    // The decoded bytes still start with the PNG signature: this is the app icon, not some text file.
    expect(Buffer.from(url.slice("data:image/png;base64,".length), "base64").subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  });

  it("fills the slot once and leaves a page without one alone", () => {
    expect(withBrandIcon("<style>:root{--brand:url(" + BRAND_ICON_SLOT + ")}</style>")).toContain("data:image/png;base64,");
    expect(withBrandIcon("<p>no mark</p>")).toBe("<p>no mark</p>");
    expect(withBrandIcon("<i>" + BRAND_ICON_SLOT + "/" + BRAND_ICON_SLOT + "</i>").match(/data:image\/png/g)?.length).toBe(2);
  });

  it("is what the device and account pages actually carry, so neither shows a broken image", () => {
    for (const page of ["device.html", "account.html"]) {
      const html = readFileSync(join(here, page), "utf8");
      expect(html, page + " keeps the slot").toContain(BRAND_ICON_SLOT);
      const served = withBrandIcon(html);
      expect(served, page + " is served without the slot").not.toContain(BRAND_ICON_SLOT);
      // No <img> may point at /icon.png: on the Cloud host that path is not routed to this API.
      expect(served, page + " draws the mark inline").not.toMatch(/<img[^>]+src="\/icon\.png"/);
    }
  });

  it("replaces the letter mark on the OIDC interaction pages, which is what the login card shows", () => {
    for (const page of ["oidc-login.html", "oidc-authorize.html"]) {
      const html = readFileSync(join(here, page), "utf8");
      expect(html, page + " keeps the slot").toContain(BRAND_ICON_SLOT);
      // The old mark was a gradient tile with a letter in it; the icon is the whole tile now.
      expect(html, page + " no longer prints a letter").not.toMatch(/<div class="mark"[^>]*>[^<]+<\/div>/);
      const served = withBrandIcon(html);
      expect(served, page + " is served without the slot").not.toContain(BRAND_ICON_SLOT);
      expect(served, page + " draws the icon inline").toContain("data:image/png;base64,");
    }
  });

  it("keeps oidc-pages.ts identical to the templates, so an edited page cannot ship stale", () => {
    const embedded = readFileSync(join(here, "oidc-pages.ts"), "utf8");
    const pages = [
      ["LOGIN_HTML", "oidc-login.html"],
      ["DEVICE_CONFIRM_HTML", "oidc-device-confirm.html"],
      ["AUTHORIZE_HTML", "oidc-authorize.html"],
      ["SUCCESS_HTML", "oidc-success.html"],
    ] as const;
    for (const [name, page] of pages) {
      const base64 = readFileSync(join(here, page), "utf8");
      expect(embedded, name + " is embedded as-is").toContain(Buffer.from(base64, "utf8").toString("base64"));
    }
  });
});
