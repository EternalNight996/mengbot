import { describe, expect, it } from "vitest";

import { readsImagesNatively } from "./image-input";

describe("readsImagesNatively", () => {
  it("honours an engine-wide native image claim", () => {
    expect(readsImagesNatively({ nativeImageInput: true })).toBe(true);
  });

  it("enables only the listed models when support is model-level", () => {
    const capabilities = { nativeImageModels: ["deepseek-official/deepseek-flash"] };
    expect(readsImagesNatively(capabilities, "deepseek-official/deepseek-flash")).toBe(true);
    expect(readsImagesNatively(capabilities, "deepseek-official/deepseek-v4-pro")).toBe(false);
    expect(readsImagesNatively(capabilities)).toBe(false);
  });

  it("treats a missing capability as no native path", () => {
    expect(readsImagesNatively(undefined, "deepseek-official/deepseek-flash")).toBe(false);
    expect(readsImagesNatively({}, "deepseek-official/deepseek-flash")).toBe(false);
  });
});
