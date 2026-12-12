import { describe, expect, it } from "vitest";

import { BUILTIN_APPS } from "./builtin-apps";
import { MALL_WEB_PANEL, MALL_WEB_PANEL_ID } from "./web-panels";

describe("the apps this build ships", () => {
  it("lists the mall, opening the same panel the sidebar row opens", () => {
    const mall = BUILTIN_APPS.find((app) => app.id === "prompt-mall");
    expect(mall).toBeDefined();
    expect(mall!.title).toBe("开箱商城");
    expect(mall!.panelId).toBe(MALL_WEB_PANEL_ID);
    expect(MALL_WEB_PANEL.id).toBe(mall!.panelId);
    // The line under the name is the page's own address, so it reads the same in every language.
    expect(mall!.detail).toBe(new URL(MALL_WEB_PANEL.url).host);
  });

  it("keeps one card per page", () => {
    expect(new Set(BUILTIN_APPS.map((app) => app.id)).size).toBe(BUILTIN_APPS.length);
    expect(new Set(BUILTIN_APPS.map((app) => app.panelId)).size).toBe(BUILTIN_APPS.length);
  });
});
