import { describe, expect, it } from "vitest";
import { imagePreset } from "./image-presets";

describe("Volcengine Ark image presets", () => {
  it("uses the Seedream 5.0 IDs returned by the live model list", () => {
    expect(imagePreset("volcengine")).toMatchObject({
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: "doubao-seedream-5-0-pro-260628",
    });
    // The Agent Plan key only works on /api/plan/v3 and only offers the flash model.
    expect(imagePreset("volcenginePlan")).toMatchObject({
      baseUrl: "https://ark.cn-beijing.volces.com/api/plan/v3",
      model: "doubao-seedream-5-0-flash-260915",
    });
  });
});
