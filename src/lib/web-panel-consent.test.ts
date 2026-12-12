import { describe, expect, it } from "vitest";

import { grantPanelConsent, hasPanelConsent, panelOrigin, readAllowedOrigins, revokePanelConsent, WEB_PANEL_CONSENT_KEY } from "./web-panel-consent";

function store(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(WEB_PANEL_CONSENT_KEY, initial);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe("allowing a site to be framed", () => {
  it("reads the origin of a page a panel may hold, and nothing else", () => {
    expect(panelOrigin("https://mall.example/demos/1")).toBe("https://mall.example");
    expect(panelOrigin("http://127.0.0.1:8790/")).toBe("http://127.0.0.1:8790");
    expect(panelOrigin("javascript:alert(1)")).toBeNull();
    expect(panelOrigin("not a url")).toBeNull();
  });

  it("asks once per origin", () => {
    const memory = store();
    expect(hasPanelConsent("https://mall.example/", memory)).toBe(false);
    grantPanelConsent("https://mall.example/", memory);
    expect(hasPanelConsent("https://mall.example/other", memory)).toBe(true);
    expect(hasPanelConsent("https://other.example/", memory)).toBe(false);
    expect(readAllowedOrigins(memory)).toEqual(["https://mall.example"]);
  });

  it("keeps one entry per origin however many times it is allowed", () => {
    const memory = store();
    grantPanelConsent("https://mall.example/", memory);
    grantPanelConsent("https://mall.example/again", memory);
    expect(readAllowedOrigins(memory)).toEqual(["https://mall.example"]);
  });

  it("forgets an origin when asked, so the next visit asks again", () => {
    const memory = store();
    grantPanelConsent("https://mall.example/", memory);
    revokePanelConsent("https://mall.example/", memory);
    expect(hasPanelConsent("https://mall.example/", memory)).toBe(false);
  });

  it("reads a corrupt record as nothing allowed", () => {
    expect(readAllowedOrigins(store("{not json"))).toEqual([]);
    expect(readAllowedOrigins(store('{"a":1}'))).toEqual([]);
    expect(readAllowedOrigins(store('["https://a.example", 5, "", "https://a.example"]'))).toEqual(["https://a.example"]);
  });
});
