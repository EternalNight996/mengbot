// @vitest-environment happy-dom
// The subscription and the desktop app as one card: what it joins, what it must not change, and the employee the card
// now stands for. Hosting is gone — a switch is not how a client runs a bot's turns any more, an employee is.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown>, instances: [] as unknown[], bots: [] as unknown[] },
  dispatch: vi.fn(),
  api: vi.fn(),
}));

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: (...args: unknown[]) => fx.api(...args),
  useStore: () => ({ state: fx.state, dispatch: fx.dispatch, refreshInstances: async () => {}, refreshModels: async () => {} }),
}));

import { engineReady } from "./EngineLibrary";
import { MergedDeepSeekCard } from "./EngineDesktopMerge";
import { EnginesSettings } from "./EnginesSettings";
import { deepseekHarnessPair, mergedEngineRows } from "@/lib/engine-merge";
import type { InstanceInfo } from "@/state/store";

const subscription = (overrides: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "deepseek",
  driverKind: "deepseekAgent",
  displayName: "DeepSeek Harness",
  access: "subscription",
  models: { default: "deepseek-v4", options: [{ id: "deepseek-v4", label: "DeepSeek V4" }] },
  snapshot: { state: "available", authenticated: true, version: "0.3.0-rc.3" },
  ...overrides,
});

const desktop = (overrides: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "dshDesktop",
  driverKind: "dshDesktop",
  displayName: "DeepSeek Harness Desktop",
  access: "custom",
  models: { default: "deepseek-official/deepseek-v4-flash", options: [] },
  snapshot: { state: "available", version: "0.3.0-rc.3" },
  ...overrides,
});

/** An employee whose turns the desktop app runs. */
const employee = (overrides: Record<string, unknown> = {}) => ({
  id: "b1", name: "小梦", color: "orange", threadId: "t1", title: "", description: "", notifications: true,
  unread: false, modelSelection: { instanceId: "dshDesktop", model: "deepseek-official/deepseek-v4-flash" },
  clientKind: "dshDesktop", clientWorkspace: "C:\\Users\\eternal\\Documents\\DeepSeek Harness\\小梦",
  ...overrides,
});

function page(instances: InstanceInfo[], bots: unknown[] = []): string {
  fx.state = { config: {}, instances, bots };
  const pair = deepseekHarnessPair(instances)!;
  return renderToStaticMarkup(createElement(MergedDeepSeekCard, { pair, instances }, createElement("p", null, "SUBSCRIPTION BODY")));
}

beforeEach(() => {
  setLocale("en");
  fx.dispatch.mockReset();
  fx.api.mockReset();
  fx.state = { config: {}, instances: [], bots: [] };
});

describe("one card for two instances", () => {
  it("draws the subscription as the card and keeps the app’s own panel inside it", () => {
    const rows = [subscription(), desktop()];
    const pair = deepseekHarnessPair(rows)!;
    expect(pair.subscription.instanceId).toBe("deepseek");
    expect(pair.desktop.instanceId).toBe("dshDesktop");
    // One row to draw: the app’s row is gone, its record is not.
    expect(mergedEngineRows(rows, pair).map((row) => row.instanceId)).toEqual(["deepseek"]);
    const html = page(rows);
    expect(html.match(/data-engine-card=/gu)).toHaveLength(1);
    expect(html).toContain('data-engine-card="deepseek"');
    expect(html).toContain("DeepSeek Harness");
    expect(html).toContain("0.3.0-rc.3");
    expect(html).toContain("data-desktop-merge-client");
    expect(html).toContain("SUBSCRIPTION BODY");
  });

  it("leaves each instance’s own readiness rule alone", () => {
    const brokenCli = subscription({ snapshot: { state: "unavailable", reason: "no cli" } });
    const runningApp = desktop();
    // The rules are the engine’s, not the card’s: one is not ready, the other is.
    expect(engineReady(brokenCli)).toBe(false);
    expect(engineReady(runningApp)).toBe(true);
    const html = page([brokenCli, runningApp]);
    // The card is ready because one of the two can run a turn.
    expect(html).toContain("Ready");
    expect(html).not.toContain("Needs setup");
  });
});

describe("hosting is gone", () => {
  it("has no hosting switch, no start button and no unhost action anywhere on the card", () => {
    const html = page([subscription(), desktop()]);
    for (const gone of ["Let the desktop app host", "Start the app", "Stop hosting", "The app decides the model", "data-desktop-host"]) {
      expect(html).not.toContain(gone);
    }
  });

  it("asks which employee is bound instead, and offers to make one", () => {
    const html = page([subscription(), desktop()]);
    expect(html).toContain('data-bound-employee="dshDesktop"');
    expect(html).toContain("No employee yet");
    expect(html).toContain("data-new-desktop-employee");
    expect(html).toContain("New desktop employee");
  });

  it("names the employee that runs the turns, in the row and in the card’s head", () => {
    const html = page([subscription(), desktop()], [employee()]);
    expect(html).toContain("小梦 (desktop)");
    expect(html).toContain("Employee");
    // The model of a client employee is never claimed here: it is the employee’s card that says so.
    expect(html).not.toContain("Each turn uses the model below");
  });

  it("lists every employee of that client, because a second one is another workspace rather than a replacement", () => {
    const html = page([subscription(), desktop()], [
      employee(),
      employee({ id: "b2", name: "DeepSeek Harness 2", clientWorkspace: "C:\\Users\\eternal\\Documents\\DeepSeek Harness\\DeepSeek Harness 2" }),
      { id: "b3", name: "小梦", color: "orange", threadId: "t3", modelSelection: { instanceId: "deepseek", model: "deepseek-v4" } },
    ]);
    expect(html).toContain("小梦 (desktop)");
    expect(html).toContain("DeepSeek Harness 2 (desktop)");
    // A MengBot employee on the same machine is not a desktop employee and must not be listed as one.
    expect(html.match(/小梦 \(desktop\)/gu)).toHaveLength(2);
  });

  it("keeps the subscription’s own switch about automatic selection only", () => {
    const html = page([subscription(), desktop()]);
    const toggle = /data-engine-switch="deepseek"[^>]*title="([^"]*)"/u.exec(html);
    expect(toggle?.[1] ?? "").toContain("joins automatic selection");
  });
});

describe("as the settings page draws it", () => {
  it("is one card with both switches, and the app’s own row is gone", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    // Both rows carry an executable, which is what makes them rows the settings page lists at all.
    const rows = [subscription({ cliDefault: "dsh.cmd" }), desktop({ cliDefault: "C:\\Apps\\dsh.cmd" })];
    fx.state = { config: {}, instances: rows, bots: [] };
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    vi.unstubAllGlobals();
    expect(html.match(/data-engine-card=/gu)).toHaveLength(1);
    expect(html).toContain('data-engine-card="deepseek"');
    // Both starts remain switchable: the subscription’s in the head, the app’s inside its own block.
    expect(html).toContain('data-engine-switch="deepseek"');
    expect(html).toContain('data-engine-switch="dshDesktop"');
    expect(html).toContain("DeepSeek Harness Desktop");
    // The hosting row is not drawn here either.
    expect(html).not.toContain("data-desktop-host");
  });
});
