import { describe, expect, it } from "vitest";

import {
  capabilitiesAcceptImages,
  capabilitiesNeedImageOcr,
  capabilitiesReadImagesNatively,
} from "./composer-image-capabilities";

describe("composer image capabilities", () => {
  it("accepts images natively when the engine carries them", () => {
    const capabilities = { images: true };
    expect(capabilitiesAcceptImages(capabilities)).toBe(true);
    expect(capabilitiesReadImagesNatively(capabilities)).toBe(true);
    expect(capabilitiesNeedImageOcr(capabilities)).toBe(false);
  });

  it("accepts images for an OCR-only engine and marks them for text conversion", () => {
    const capabilities = { images: false, imageOcr: true };
    expect(capabilitiesAcceptImages(capabilities)).toBe(true);
    expect(capabilitiesReadImagesNatively(capabilities)).toBe(false);
    expect(capabilitiesNeedImageOcr(capabilities)).toBe(true);
  });

  it("still blocks an engine with neither channel", () => {
    const capabilities = { images: false };
    expect(capabilitiesAcceptImages(capabilities)).toBe(false);
    expect(capabilitiesNeedImageOcr(capabilities)).toBe(false);
    expect(capabilitiesAcceptImages(undefined)).toBe(false);
  });

  it("treats only the listed models as native when support is model-level", () => {
    const capabilities = {
      images: false,
      imageOcr: true,
      nativeImageModels: ["deepseek-official/deepseek-flash", "deepseek-account/deepseek-flash"],
    };
    expect(capabilitiesAcceptImages(capabilities, "deepseek-official/deepseek-flash")).toBe(true);
    expect(capabilitiesReadImagesNatively(capabilities, "deepseek-official/deepseek-flash")).toBe(true);
    expect(capabilitiesNeedImageOcr(capabilities, "deepseek-official/deepseek-flash")).toBe(false);
    // v4-pro keeps the OCR bridge: still accepted, still announced as text.
    expect(capabilitiesAcceptImages(capabilities, "deepseek-official/deepseek-v4-pro")).toBe(true);
    expect(capabilitiesReadImagesNatively(capabilities, "deepseek-official/deepseek-v4-pro")).toBe(false);
    expect(capabilitiesNeedImageOcr(capabilities, "deepseek-official/deepseek-v4-pro")).toBe(true);
  });
});
