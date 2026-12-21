// What the usage page shows for unpriced rows, local estimates, media charges and attributed models.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ state: { bots: [], instances: [], config: null } }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: () => {} }),
}));

import { GroupBars, UnpricedFootnote, type UsageGroup } from "./UsageSection";
import { costBasis, spentCost, totalsStats } from "./usage/TraceWaterfall";

const group = (overrides: Partial<UsageGroup> = {}): UsageGroup => ({
  key: "model:deepseekAgent/deepseek-account/deepseek-flash",
  label: "deepseek-account/deepseek-flash",
  turns: 168, input: 1_593_538, output: 40_000, cachedInput: 0,
  costUsd: null, unpriced: 168, estimatedUsd: null,
  ...overrides,
});
const visible = (html: string) => html.replace(/<[^>]*>/g, " ");
const source = (botName: string, driverKind: string, instanceId = driverKind) => ({ botId: botName, botName, driverKind, instanceId });
const zero = { input: 0, output: 0, cachedInput: 0 };

describe("what the usage page shows for unpriced and unmeasured turns", () => {
  it("marks a group nobody priced as unpriced instead of printing it as free", () => {
    const html = renderToStaticMarkup(createElement(GroupBars, { groupBy: "model", groups: [group()] }));
    expect(html).toContain("1.6M");
    expect(html).not.toContain("$0");
    expect(html).toContain("Unpriced ×168");
    expect(html).toContain("unknown, not free");
  });

  it("shows a priced group's cost, with ~ and a visible badge only when the figure is a local estimate", () => {
    const listed = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:a", label: "a", costUsd: 0.4462, estimatedUsd: 0.4462, unpriced: 0 })],
    }));
    expect(listed).toContain("~¥3.21");
    expect(listed).toContain("Local estimate");
    const reported = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:b", label: "b", costUsd: 0.4462, estimatedUsd: null, unpriced: 0 })],
    }));
    expect(reported).toContain("¥3.21");
    expect(reported).not.toContain("~");
    expect(reported).not.toContain("Local estimate");
  });

  it("prints no cost at all for a group whose price multiplied zero tokens", () => {
    const html = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:c", label: "c", input: 0, output: 0, costUsd: 0, estimatedUsd: 0, unpriced: 0 })],
    }));
    expect(html).not.toContain("$0");
  });

  it("says how many rows had no price, and stays quiet when none did", () => {
    const summary = { groupBy: "bot" as const, groups: [group()], total: group({ key: "total", label: "total" }) };
    expect(renderToStaticMarkup(createElement(UnpricedFootnote, { summary }))).toContain("168 rows unpriced (not free)");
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
    expect(spentCost(0.4462, 1_633_538, "complete")).toBe("¥3.21");
    expect(spentCost(0.4462, 1_633_538, "complete", { estimated: true })).toBe("~¥3.21");
    expect(spentCost(null, 1_633_538, "complete")).toBe("Unpriced");
    // A media charge with no tokens is booked, not an incomplete AI token report.
    expect(spentCost(null, 0, "unavailable", { media: true })).toBe("Unpriced");
    expect(spentCost(null, 0, "unavailable", { media: true })).not.toContain("Partial");
  });

  it("labels estimated totals as local estimates, not payments, and names unpriced media neutrally", () => {
    expect(costBasis(0.4462, 0.4462)).toBe("estimated");
    expect(costBasis(0.4462, 0.1)).toBe("mixed");
    expect(costBasis(0.4462, undefined)).toBe("reported");
    expect(costBasis(null, 0)).toBe("none");
    const totals = { durationMs: 68_000, costUsd: 0.4462, tokens: 1_000, input: 800, cachedInput: 0, output: 200, steps: 1, tools: 0, errors: 0, estimatedUsd: 0.4462, unpriced: 21, usageStatus: "partial" as const };
    const estimated = totalsStats(totals, "Time");
    expect(estimated[1]).toMatchObject({ label: "Local estimate (not paid)", value: "~¥3.21" });
    expect(estimated[1]!.hint).toContain("not provider charges");
    expect(estimated[3]!.label).toBe("AI steps");
    const clip = { durationMs: 4_064, costUsd: null, ...zero, tokens: 0, steps: 0, tools: 0, errors: 0, estimatedUsd: 0, unpriced: 1, usageStatus: "unavailable" as const, media: { kind: "video" as const, unit: "second" as const, units: 4 }, timed: true };
    const media = totalsStats(clip, "Duration");
    expect(media[0]).toMatchObject({ label: "Duration", value: "4.1s" });
    expect(media[1]).toMatchObject({ label: "Cost", value: "Unpriced" });
    expect(media[2]).toMatchObject({ label: "Usage", value: "Video 4s (requested length)", wrap: true });
    expect(media[1]!.hint).toContain("unpriced, not free");
    expect(media.some((item) => item.value === "Partial")).toBe(false);
    const untimed = totalsStats({ ...clip, durationMs: 0, timed: false }, "Duration");
    expect(untimed[0]).toMatchObject({ value: "—" });
  });

  it("shows a long actual model id in full, with wrapping, its own tooltip and its bot/instance attribution", () => {
    const id = "doubao-seedance-2-5-flash-261115";
    const html = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: `model:video/${id}`, label: id, turns: 1, ...zero, costUsd: null, unpriced: 1, estimatedUsd: null, units: { second: 4 }, unitCostUsd: {}, sources: [source("小满", "video")] })],
    }));
    expect(html).toContain(`data-testid="usage-group-label">${id}</span>`);
    expect(html).toContain(`title="${id}"`);
    expect(html).toContain("break-words");
    expect(html).toContain("[overflow-wrap:anywhere]");
    expect(html).not.toContain("truncate");
    expect(html).toContain("小满 · video");
    expect(html).toContain("Video 4s (requested length)");
    expect(html).toContain("Unpriced ×1");
  });

  it("shows a new picture's recorded model as recorded, and names the gui placeholder neutrally with its real bot", () => {
    const image = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:image/doubao-seedream-actual-model", label: "doubao-seedream-actual-model", turns: 1, ...zero, costUsd: null, unpriced: 1, estimatedUsd: null, units: { image: 1 }, unitCostUsd: {}, sources: [source("小梦", "image")] })],
    }));
    expect(visible(image)).toContain("doubao-seedream-actual-model");
    expect(visible(image)).toContain("1 image(s)");
    expect(visible(image)).toContain("小梦 · image");
    expect(visible(image)).not.toContain("Legacy");
    const gui = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:dshGui/gui", label: "gui", turns: 12, ...zero, input: 24_873, costUsd: null, unpriced: 12, estimatedUsd: null, sources: [source("deepseek 小光", "dshGui")] })],
    }));
    expect(visible(gui)).toContain("deepseek desktop · model not reported");
    expect(visible(gui)).toContain("deepseek 小光 · dshGui");
    expect(visible(gui)).not.toContain(">gui<");
    expect(visible(gui)).toContain("Unpriced ×12");
  });

  it("marks older placeholder or missing media records as legacy instead of showing the placeholder as the real model", () => {
    const legacy = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:image/seedream-image-v5.0-flash", label: "seedream-image-v5.0-flash", turns: 2, ...zero, costUsd: null, unpriced: 2, estimatedUsd: null, units: { image: 2 }, unitCostUsd: {}, legacyMedia: 2, sources: [source("小梦", "image")] })],
    }));
    expect(visible(legacy)).toContain("Legacy placeholder value, not the actual model");
    expect(visible(legacy)).not.toContain("seedream-image-v5.0-flash");
    expect(visible(legacy)).toContain("Legacy record: model or quantity may be inaccurate");
    expect(visible(legacy)).toContain("2 image(s)");
    expect(visible(legacy)).toContain("Unpriced ×2");
    const missing = renderToStaticMarkup(createElement(GroupBars, {
      groupBy: "model", groups: [group({ key: "model:video/", label: "", turns: 1, ...zero, costUsd: null, unpriced: 1, estimatedUsd: null, units: { second: 0 }, unitCostUsd: {}, legacyMedia: 1, sources: [source("小梦", "video")] })],
    }));
    expect(visible(missing)).toContain("Model not recorded");
    expect(visible(missing)).toContain("Legacy record: model or quantity may be inaccurate");
    expect(visible(missing)).toContain("Unpriced ×1");
    expect(visible(missing)).not.toContain(">0<");
  });
});
