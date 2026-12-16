// @vitest-environment happy-dom
// The subscription and the desktop app as one card: what it joins, what it must not change, and the four answers the
// hosting row can give.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown>, instances: [] as unknown[] },
  dispatch: vi.fn(),
  api: vi.fn(),
}));

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: (...args: unknown[]) => fx.api(...args),
  useStore: () => ({ state: fx.state, dispatch: fx.dispatch, refreshInstances: async () => {}, refreshModels: async () => {} }),
}));

import { engineReady } from "./EngineLibrary";
import { MergedDeepSeekCard, hostStatusOf, HOST_STALE_MS } from "./EngineDesktopMerge";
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

let host: HTMLDivElement;
let root: Root;

const text = () => host.textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((element) => element.textContent?.includes(label));

function render(instances: InstanceInfo[], options: { hosted?: boolean; answer?: unknown } = {}) {
  const pair = deepseekHarnessPair(instances)!;
  fx.state = { config: { ai: { clientHosted: options.hosted === true, revision: 3 } }, instances };
  fx.api.mockImplementation(async (url: string) => {
    if (url.includes("/desktop-sessions")) return { cli: "C:\\Apps\\dsh.cmd", sessions: [{ sessionId: "s1", cwd: "/w", lastActiveAt: Date.now(), firstMessage: null, source: "both" }], acpError: null };
    if (url.includes("/desktop-host")) return options.answer ?? { ok: true, code: "connected", cli: "C:\\Apps\\dsh.cmd", sessions: 1, lastActiveAt: Date.now(), at: Date.now() };
    return {};
  });
  flushSync(() => root.render(createElement(MergedDeepSeekCard, { pair, instances }, createElement("p", null, "SUBSCRIPTION BODY"))));
}

beforeEach(() => {
  setLocale("en");
  fx.dispatch.mockReset();
  fx.api.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("one card for two instances", () => {
  it("draws the subscription as the card and keeps the app’s own panel inside it", () => {
    const rows = [subscription(), desktop()];
    const pair = deepseekHarnessPair(rows)!;
    expect(pair.subscription.instanceId).toBe("deepseek");
    expect(pair.desktop.instanceId).toBe("dshDesktop");
    // One row to draw: the app’s row is gone, its record is not.
    expect(mergedEngineRows(rows, pair).map((row) => row.instanceId)).toEqual(["deepseek"]);
    render(rows, { hosted: false });
    expect(host.querySelectorAll("[data-engine-card]")).toHaveLength(1);
    expect(host.querySelector("[data-engine-card]")?.getAttribute("data-engine-card")).toBe("deepseek");
    expect(text()).toContain("DeepSeek Harness");
    expect(text()).toContain("0.3.0-rc.3");
    expect(host.querySelector("[data-desktop-merge-client]")).toBeTruthy();
    expect(text()).toContain("SUBSCRIPTION BODY");
  });

  it("leaves each instance’s own readiness rule alone", () => {
    const brokenCli = subscription({ snapshot: { state: "unavailable", reason: "no cli" } });
    const runningApp = desktop();
    // The rules are the engine’s, not the card’s: one is not ready, the other is.
    expect(engineReady(brokenCli)).toBe(false);
    expect(engineReady(runningApp)).toBe(true);
    render([brokenCli, runningApp], { hosted: false });
    // The card is ready because one of the two can run a turn.
    expect(text()).toContain("Ready");
    expect(text()).not.toContain("Needs setup");
  });

  it("says which of the two runs the turns, on the switch and in the head", () => {
    render([subscription(), desktop()], { hosted: false });
    expect(text()).toContain("Each turn uses the model below");
    // The engine switch explains itself: it is about automatic selection, not about hosting.
    const toggle = host.querySelector("[data-engine-switch=\"deepseek\"]")!;
    expect(toggle.getAttribute("title")).toContain("joins automatic selection");
    expect(text()).toContain("Let the desktop app host");
  });
});

describe("as the settings page draws it", () => {
  it("is one card with both switches, and the app\u2019s own row is gone", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "Linux" });
    // Both rows carry an executable, which is what makes them rows the settings page lists at all.
    const rows = [subscription({ cliDefault: "dsh.cmd" }), desktop({ cliDefault: "C:\\Apps\\dsh.cmd" })];
    fx.state = { config: { ai: { clientHosted: false } }, instances: rows, bots: [], selectedId: null };
    const html = renderToStaticMarkup(createElement(EnginesSettings));
    vi.unstubAllGlobals();
    expect(html.match(/data-engine-card=/gu)).toHaveLength(1);
    expect(html).toContain('data-engine-card="deepseek"');
    // Both starts remain switchable: the subscription\u2019s in the head, the app\u2019s inside its own block.
    expect(html).toContain('data-engine-switch="deepseek"');
    expect(html).toContain('data-engine-switch="dshDesktop"');
    expect(html).toContain("data-desktop-host");
    expect(html).toContain("DeepSeek Harness Desktop");
  });
});

describe("hosting", () => {
  it("shows the connection, the sessions and the last activity once it is on", async () => {
    render([subscription(), desktop()], { hosted: true });
    await vi.waitFor(() => expect(host.querySelector("[data-desktop-host-status=\"connected\"]")).toBeTruthy());
    expect(text()).toContain("1 sessions");
    expect(text()).toContain("active");
    expect(text()).toContain("The app decides the model");
    expect(button("Open the app window")).toBeTruthy();
    expect(button("Stop hosting")).toBeTruthy();
  });

  it("shows no status row while hosting is off, and never claims a connection", () => {
    render([subscription(), desktop()], { hosted: false });
    expect(host.querySelector("[data-desktop-host-status]")).toBeNull();
    expect(text()).not.toContain("Connected");
    expect(button("Stop hosting")).toBeUndefined();
  });

  it("turns a silent connection into “disconnected” after thirty seconds, and back when it is proven", () => {
    const base = { hosted: true, launching: false, installed: true };
    expect(hostStatusOf({ ...base, lastProofAt: 1_000, now: 1_000 + HOST_STALE_MS })).toBe("connected");
    expect(hostStatusOf({ ...base, lastProofAt: 1_000, now: 1_000 + HOST_STALE_MS + 1 })).toBe("disconnected");
    expect(hostStatusOf({ ...base, lastProofAt: null, now: 5_000 })).toBe("disconnected");
    expect(hostStatusOf({ ...base, hosted: false, lastProofAt: null, now: 5_000 })).toBe("idle");
    expect(hostStatusOf({ ...base, launching: true, lastProofAt: null, now: 5_000 })).toBe("connecting");
    // Not installed is its own answer: hosting cannot be connected to something that is not there.
    expect(hostStatusOf({ ...base, installed: false, lastProofAt: 5_000, now: 5_000 })).toBe("disconnected");
  });
});

describe("starting the app", () => {
  const failure = async (answer: unknown, expected: string) => {
    render([subscription(), desktop()], { hosted: true, answer });
    flushSync(() => host.querySelector<HTMLElement>("[data-desktop-host-launch]")!.click());
    await vi.waitFor(() => expect(host.querySelector(`[data-desktop-host-error="${expected}"]`)).toBeTruthy());
    return host.querySelector(`[data-desktop-host-error="${expected}"]`)!.textContent ?? "";
  };

  it("says the app is not installed, in the words that help", async () => {
    expect(await failure({ ok: false, code: "notInstalled", cli: null, at: Date.now() }, "notInstalled"))
      .toContain("not on this computer");
  });

  it("says the tool would not start, with the reason it gave", async () => {
    const said = await failure({ ok: false, code: "launchFailed", reason: "spawn ENOENT", cli: "C:\\Apps\\dsh.cmd", at: Date.now() }, "launchFailed");
    expect(said).toContain("would not start");
    expect(said).toContain("spawn ENOENT");
  });

  it("says it did not answer in time", async () => {
    expect(await failure({ ok: false, code: "timeout", reason: "did not answer", cli: "C:\\Apps\\dsh.cmd", at: Date.now() }, "timeout"))
      .toContain("did not answer in time");
  });

  it("is a silent no-op nowhere: a request that throws is reported too", async () => {
    render([subscription(), desktop()], { hosted: true });
    fx.api.mockRejectedValue(new Error("network down"));
    flushSync(() => host.querySelector<HTMLElement>("[data-desktop-host-launch]")!.click());
    await vi.waitFor(() => expect(host.querySelector("[data-desktop-host-error=\"launchFailed\"]")).toBeTruthy());
    expect(text()).toContain("network down");
  });
});
