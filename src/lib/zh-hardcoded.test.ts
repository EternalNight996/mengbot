import { describe, expect, it } from "vitest";

import en from "@/locales/en.json";
import zh from "@/locales/zh.json";

import { hardcodedDictionary, localize } from "./zh-hardcoded";

// The mapping loads the Chinese pack as its own chunk, exactly as the app does for a Chinese session.
const table = await hardcodedDictionary();

describe("localize", () => {
  it("never hands back the text it was given, so the page settles", () => {
    // Writing an unchanged value still fires the observer that calls this, which would spin on such a string forever.
    for (const [key, value] of Object.entries(en)) {
      if (typeof value !== "string" || !value.trim() || value.includes("{")) continue;
      const next = localize(value, table);
      if (next !== null) expect(next, key).not.toBe(value);
    }
  });

  it("translates what it has Chinese for", () => {
    expect(localize("Apps", table)).toBe("应用");
    expect(localize("Save", table)).toBe("保存");
    expect(localize("Worked for 12s", table)).toBe("用时 12 秒");
  });

  it("leaves Chinese, unknown and empty text alone", () => {
    expect(localize("应用", table)).toBeNull();
    expect(localize("Nothing to translate here", table)).toBeNull();
    expect(localize("   ", table)).toBeNull();
    expect(zh["sidebar.nav.apps"]).toBe("应用");
  });

  it("keeps the manual overrides even when the pack has no entry for them", () => {
    const overrides = localize("Push to talk", table);
    expect(overrides).toBe("按住说话");
    expect(localize("Push to talk", {})).toBeNull();
  });
});
