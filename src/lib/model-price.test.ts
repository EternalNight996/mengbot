import { describe, expect, it } from "vitest";
import { formatCnyPerMillion } from "./model-price";

describe("RMB price formatting", () => {
  it("keeps two decimals below ten, one below a hundred, and whole numbers above", () => {
    expect(formatCnyPerMillion(0.86)).toBe("0.86");
    expect(formatCnyPerMillion(8.55)).toBe("8.55");
    expect(formatCnyPerMillion(72)).toBe("72");
    expect(formatCnyPerMillion(216)).toBe("216");
    expect(formatCnyPerMillion(14.4)).toBe("14.4");
  });

  it("never draws a tiny price as zero and never invents one for a missing figure", () => {
    expect(formatCnyPerMillion(0.001)).toBe("<0.01");
    expect(formatCnyPerMillion(0)).toBe("0");
    expect(formatCnyPerMillion(Number.NaN)).toBe("—");
    expect(formatCnyPerMillion(-1)).toBe("—");
  });
});
