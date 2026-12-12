// What the usage page shows for a turn nobody priced: tokens but no cost, never a silent $0.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ state: { bots: [], instances: [], config: null } }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: () => {} }),
}));

import { GroupBars, UnpricedFootnote, type UsageGroup } from "./UsageSection";
import { spentCost } from "./usage/TraceWaterfall";

const group = (overrides: Partial<UsageGroup> = {}): UsageGroup => ({
  key: "model:deepseekAgent/deepseek-account/deepseek-flash",
  label: "deepseek-account/deepseek-flash",
  turns: 168, input: 1_593_538, output: 40_000, cachedInput: 0,
  costUsd: null, unpriced: 168, estimatedUsd: null,
  ...overrides,
});

describe("what the usage page shows for unpriced and unmeasured turns", () => {
  it("marks a group nobody priced instead of printing it as free", () => {
    const html = renderToStaticMarkup(createElement(GroupBars, { groupBy: "model", groups: [group()] }));
    expect(html).toContain("1.6M");
    expect(html).not.toContain("$0");
    expect(html).toContain("*");
  });

  it("shows a priced group's cost, with ~ when the figure came from a price list", () => {
    const listed = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:a", label: "a", costUsd: 0.4462, estimatedUsd: 0.4462, unpriced: 0 })],
    }));
    expect(listed).toContain("~$0.45");
    const reported = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:b", label: "b", costUsd: 0.4462, estimatedUsd: null, unpriced: 0 })],
    }));
    expect(reported).toContain("$0.45");
    expect(reported).not.toContain("~");
  });

  it("prints no cost at all for a group whose price multiplied zero tokens", () => {
    const html = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:c", label: "c", input: 0, output: 0, costUsd: 0, estimatedUsd: 0, unpriced: 0 })],
    }));
    expect(html).not.toContain("$0");
  });

  it("says how many turns had no price, and stays quiet when none did", () => {
    const summary = { groupBy: "bot" as const, groups: [group()], total: group({ key: "total", label: "total" }) };
    expect(renderToStaticMarkup(createElement(UnpricedFootnote, { summary }))).toContain("168 turns");
    expect(renderToStaticMarkup(createElement(UnpricedFootnote, {
      summary: { ...summary, total: group({ key: "total", label: "total", unpriced: 0 }) },
    }))).toBe("");
    expect(renderToStaticMarkup(createElement(UnpricedFootnote, { summary: null }))).toBe("");
  });

  it("names a cost as missing rather than $0 when the run reported no tokens", () => {
    expect(spentCost(0, 0)).toBe("—");
    expect(spentCost(0, 0, "unavailable")).toBe("Partial");
    // No tokens, no measured cost: a price that multiplied zero tokens is not this turn's price.
    expect(spentCost(0, 0, "complete")).toBe("—");
    expect(spentCost(0.4462, 1_633_538, "complete")).toBe("$0.45");
    expect(spentCost(null, 1_633_538, "complete")).toBe("—");
  });
});
