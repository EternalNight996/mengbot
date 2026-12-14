import { describe, expect, it } from "vitest";

import { priceUnitLabel } from "./ai-models.ts";

describe("the word after a price", () => {
  it("names the unit the gateway declared, and falls back to 次", () => {
    expect(priceUnitLabel("image")).toBe("张");
    expect(priceUnitLabel("1k_chars")).toBe("千字");
    expect(priceUnitLabel("minute")).toBe("分钟");
    expect(priceUnitLabel("second")).toBe("秒");
    for (const other of ["call", "video", "", undefined, null, 3]) expect(priceUnitLabel(other), String(other)).toBe("次");
  });
});
