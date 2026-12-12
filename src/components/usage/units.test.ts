// How a quantity measured by the second, the character or the picture reads, and what the group bars do with it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ state: { bots: [], instances: [], config: null } }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: () => {} }),
}));

import { setLocale } from "@/lib/i18n";
import { GroupBars, type UsageGroup } from "../UsageSection";
import { formatUnits, unitLine, unitLines, unitRate, unitWord } from "./units";

const group = (overrides: Partial<UsageGroup> = {}): UsageGroup => ({
  key: "model:live/moss-live-1.0",
  label: "moss-live-1.0",
  turns: 1,
  input: 0,
  output: 0,
  cachedInput: 0,
  costUsd: 15,
  estimatedUsd: 15,
  unpriced: 0,
  units: { second: 750 },
  unitCostUsd: { second: 15 },
  ...overrides,
});

describe("a quantity measured by its own unit", () => {
  it("says seconds as a duration, and characters and pictures in their own words", () => {
    setLocale("en");
    expect(formatUnits("second", 45)).toBe("45s");
    expect(formatUnits("second", 750)).toBe("12m 30s");
    expect(formatUnits("character", 12_500)).toBe("12.5k characters");
    expect(formatUnits("image", 3)).toBe("3 images");
    // A meter the page has not met still prints its quantity rather than dropping it.
    expect(formatUnits("furlong", 3)).toBe("3 furlong");
    expect(unitWord("second")).toBe("second");
    expect(unitWord("furlong")).toBe("furlong");
  });

  it("works out what one unit cost, and invents no rate when the money or the quantity is missing", () => {
    setLocale("en");
    expect(unitRate("second", 750, 15)).toBe("$0.02/second");
    expect(unitRate("image", 3, 0.6)).toBe("$0.20/image");
    expect(unitRate("second", 750, null)).toBeNull();
    expect(unitRate("second", 0, 15)).toBeNull();
    expect(unitRate("second", 750, 0)).toBeNull();
    expect(unitLine("second", 750, 15)).toBe("12m 30s · $0.02/second");
    expect(unitLine("second", 750, null)).toBe("12m 30s");
  });

  it("keeps every meter on its own line, never summed into one number", () => {
    setLocale("en");
    expect(unitLines({ second: 750, image: 3 }, { second: 15, image: 0.6 })).toEqual([
      "12m 30s · $0.02/second",
      "3 images · $0.20/image",
    ]);
    expect(unitLines(undefined, undefined)).toEqual([]);
    expect(unitLines({ second: 0 }, { second: 0 })).toEqual([]);
  });

  it("draws a call-only group with its duration and rate instead of claiming nothing was spent", () => {
    setLocale("en");
    const html = renderToStaticMarkup(createElement(GroupBars, { groupBy: "model", groups: [group()] }));
    expect(html).toContain("12m 30s");
    expect(html).toContain("$0.02/second");
    expect(html).toContain("~$15.00");
    // The row's own money is the call's, not a zero worked out from tokens it never had.
    expect(html).not.toContain("$0.00");
    // No token figure is invented for a model that has none.
    expect(html).not.toContain(">0<");
  });

  it("keeps a mixed group's tokens and its pictures apart on the same row", () => {
    setLocale("en");
    const html = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model",
      groups: [group({ input: 1_000, output: 200, costUsd: 15.5, estimatedUsd: 15.5, units: { image: 3 }, unitCostUsd: { image: 0.6, token: 14.9 } })],
    }));
    expect(html).toContain("1.2k");
    expect(html).toContain("3 images");
  });
});
