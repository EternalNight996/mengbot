import { describe, expect, it } from "vitest";

import { isAppOrigin, isLocalPageUrl, MALL_WEB_PANEL, MEMORY_ETERNAL_WEB_PANEL, MEMORY_ETERNAL_WEB_PANEL_ID, MAX_WEB_PANELS, newWebPanelId, parseWebPanels, validateWebPanel, webPanelEntries } from "./web-panels";

describe("pinned web panels", () => {
  it("accepts absolute http and https pages and trims the name", () => {
    expect(validateWebPanel({ name: "  Board ", url: "http://127.0.0.1:7841/" })).toEqual({
      ok: true, name: "Board", url: "http://127.0.0.1:7841/",
    });
    expect(validateWebPanel({ name: "CI", url: " https://ci.example.com/runs?x=1 " })).toMatchObject({ ok: true });
  });

  it.each([
    ["javascript:alert(1)"], ["data:text/html,hi"], ["file:///etc/hosts"], ["/relative"], [""],
    ["ftp://example.com"], ["https://user:secret@example.com/"], ["https://user@example.com/"],
  ])("refuses %s", (url) => {
    expect(validateWebPanel({ name: "x", url })).toEqual({ ok: false, error: "url" });
  });

  it("refuses a page on the app's own origin, which the frame would run with the app's access", () => {
    expect(validateWebPanel({ name: "Me", url: "http://127.0.0.1:5173/settings" }, "http://127.0.0.1:5173")).toEqual({ ok: false, error: "self" });
    expect(validateWebPanel({ name: "Board", url: "http://127.0.0.1:7841/" }, "http://127.0.0.1:5173")).toMatchObject({ ok: true });
    expect(isAppOrigin("not a url", "http://127.0.0.1:5173")).toBe(false);
  });

  it("tells a page of this computer or its local network from one on the internet", () => {
    for (const url of ["http://127.0.0.1:7841/", "http://localhost:3000/", "http://[::1]:8080/", "http://192.168.1.4/",
      "http://10.1.2.3/", "http://172.20.0.5/", "http://169.254.1.1/", "http://dash.local/", "http://board.localhost:9000/"]) {
      expect(isLocalPageUrl(url), url).toBe(true);
    }
    for (const url of ["https://example.com/", "http://172.32.0.1/", "http://8.8.8.8/", "not a url", "http://[2001:db8::1]/"]) {
      expect(isLocalPageUrl(url), url).toBe(false);
    }
  });

  it("needs a name of 1 to 40 characters", () => {
    expect(validateWebPanel({ name: "  ", url: "https://a.example" })).toEqual({ ok: false, error: "name" });
    expect(validateWebPanel({ name: "a".repeat(40), url: "https://a.example" })).toMatchObject({ ok: true });
    expect(validateWebPanel({ name: "a".repeat(41), url: "https://a.example" })).toEqual({ ok: false, error: "name" });
  });

  it("reads a stored list defensively: bad entries dropped, duplicates ignored, at most six", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, url: `https://p${i}.example/` }));
    expect(parseWebPanels(JSON.stringify(many))).toHaveLength(MAX_WEB_PANELS);
    const mixed = [
      { id: "a", name: "A", url: "https://a.example/" },
      { id: "a", name: "dup", url: "https://dup.example/" },
      { id: "b", name: "B", url: "javascript:alert(1)" },
      { name: "no id", url: "https://c.example/" },
      "nonsense",
    ];
    expect(parseWebPanels(JSON.stringify(mixed))).toEqual([{ id: "a", name: "A", url: "https://a.example/" }]);
    expect(parseWebPanels("{not json")).toEqual([]);
    expect(parseWebPanels(null)).toEqual([]);
    expect(parseWebPanels('{"id":"x"}')).toEqual([]);
  });

  it("puts the built-in mall and memory panels first and keeps stored entries from standing in for them", () => {
    expect(webPanelEntries([])).toEqual([MALL_WEB_PANEL, MEMORY_ETERNAL_WEB_PANEL]);
    const stored = [
      { id: "mall", name: "Impostor", url: "https://evil.example/" },
      { id: "memory-eternal", name: "Impostor", url: "https://evil.example/" },
      { id: "panel-1", name: "Board", url: "https://a.example/" },
    ];
    expect(webPanelEntries(stored)).toEqual([MALL_WEB_PANEL, MEMORY_ETERNAL_WEB_PANEL, { id: "panel-1", name: "Board", url: "https://a.example/" }]);
    // The built-in pages are plain absolute http(s) pages, so they pass the same check a typed one does.
    expect(validateWebPanel(MALL_WEB_PANEL)).toMatchObject({ ok: true });
    expect(validateWebPanel(MEMORY_ETERNAL_WEB_PANEL)).toMatchObject({ ok: true });
    expect(MEMORY_ETERNAL_WEB_PANEL).toMatchObject({ id: MEMORY_ETERNAL_WEB_PANEL_ID, name: "记忆库", url: "http://127.0.0.1:18799/" });
    expect(isLocalPageUrl(MEMORY_ETERNAL_WEB_PANEL.url)).toBe(true);
  });

  it("gives each new panel an unused id", () => {
    expect(newWebPanelId([])).toBe("panel-1");
    expect(newWebPanelId([{ id: "panel-2", name: "A", url: "https://a.example/" }])).toBe("panel-3");
    expect(newWebPanelId([{ id: "panel-1", name: "A", url: "https://a.example/" }, { id: "panel-2", name: "B", url: "https://b.example/" }]))
      .toBe("panel-3");
  });
});
