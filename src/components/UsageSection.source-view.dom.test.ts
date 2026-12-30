// @vitest-environment happy-dom
// Real UsageSection interactions: manual source tabs, mutual exclusion, remembered choice, defaults and local trace routing.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApikeyCalibrationItem, ApikeyUsageSnapshot } from "../../shared/apikey-usage";
import type { TraceList } from "../../shared/usage-trace";

const fixture = vi.hoisted(() => ({ api: vi.fn(), store: { state: { bots: [], instances: [], config: null }, dispatch: vi.fn() } }));
vi.mock("@/state/store", () => ({ api: fixture.api, useStore: () => fixture.store }));
vi.mock("@/lib/live-events", () => ({ listenLiveFrames: () => () => {} }));
vi.mock("./PlanUsage", () => ({ PlanUsage: () => null }));
vi.mock("./UsageBudget", () => ({ UsageBudgetCards: () => null }));
vi.mock("./usage/TraceView", async () => {
  const { createElement: h } = await import("react");
  return { TraceView: ({ id, actions }: { id: string; actions?: unknown }) => h("div", { "data-testid": "mock-trace-view" }, "TRACE " + id, actions as never) };
});

const KEY = "mengbot.usage.sourceView";
const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const storage = new Map<string, string>();
let root: Root;
let host: HTMLDivElement;
let apiResponder: (path: string) => Promise<unknown>;
let authority: ApikeyUsageSnapshot;
let locale: typeof import("@/lib/i18n");

const item = (): ApikeyCalibrationItem => ({
  id: "media:video:task:authority-task", recordType: "media", capability: "video", model: "authoritative-model-marker", status: "estimated", statusCode: null,
  estimated: true, at: iso(NOW), completedAtMs: NOW, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, durationMs: 0,
  quantity: 4, unit: "second", tier: "720p", unitPrice: 25, pointsMicro: 1_000_000, points: 100, cny: 1, chargedPointsMicro: 1_000_000, chargedPoints: 100,
  refundedPoints: 0, duePoints: 100, uncollectedPoints: 0, estimatedPoints: 100, taskId: "authority-task", eventKey: "video:task:authority-task", requestId: "video:task:authority-task",
});
const apikeySnapshot = (overrides: Partial<ApikeyUsageSnapshot> = {}): ApikeyUsageSnapshot => ({
  status: "ok", source: "apikey", scope: "account", basis: "ledger-net", accountOrigin: "https://apikey.mengbot.com.cn", intervalMs: 180_000,
  lastAttemptAt: iso(NOW), lastSuccessAt: iso(NOW), nextSyncAt: iso(NOW + 180_000), errorCode: null, errorMessage: null,
  items: [item()], total: 1, counts: { chat: 0, media: 1 }, hasMore: false, complete: true, fetchedPages: 1, stale: false, ...overrides,
});
const disabledSnapshot = () => apikeySnapshot({ status: "disabled", errorCode: "not_connected", errorMessage: "MengBot 账号未连接", items: [], total: null, counts: null, complete: false, lastSuccessAt: null, lastAttemptAt: null, nextSyncAt: null, accountOrigin: null });
const traceList: TraceList = {
  from: "2026-12-01", to: "2026-12-19",
  totals: { durationMs: 1_000, costUsd: 0.1, tokens: 1_234, input: 1_000, cachedInput: 0, output: 234, steps: 2, tools: 1, errors: 0, estimatedUsd: 0.1, unpriced: 0 },
  roots: [{
    id: "owner-run-1", title: "local-run-marker", source: "owner", startedAt: NOW - 5_000, endedAt: NOW, running: false, timed: true, bots: [], usageStatus: "complete",
    durationMs: 1_000, costUsd: 0.1, tokens: 1_234, input: 1_000, cachedInput: 0, output: 234, steps: 2, tools: 1, errors: 0, estimatedUsd: 0.1, unpriced: 0,
  }],
};
const groupSummary = (groupBy: string) => ({
  groupBy, groups: [], budget: null,
  total: { key: "total", label: "total", turns: 0, input: 0, output: 0, cachedInput: 0, costUsd: null, estimatedUsd: null, unpriced: 0, units: {}, unitCostUsd: {}, sources: [], legacyMedia: 0 },
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const q = (testid: string) => host.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const text = () => host.textContent ?? "";
async function flush(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
async function mount() {
  await act(async () => { root.render(createElement((await import("./UsageSection")).UsageSection)); });
  await flush();
}
async function click(testid: string) {
  await act(async () => { q(testid)!.click(); });
  await flush();
}
async function remount() {
  await act(async () => { root.unmount(); });
  root = createRoot(host);
  await mount();
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(NOW);
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  });
  authority = apikeySnapshot();
  apiResponder = async (path: string) => {
    if (path === "/api/usage/apikey") return authority;
    if (path.startsWith("/api/usage/traces?")) return traceList;
    if (path.startsWith("/api/usage?")) return groupSummary(new URL("http://local" + path).searchParams.get("groupBy") ?? "bot");
    return null;
  };
  fixture.api.mockReset().mockImplementation((path: string) => apiResponder(path));
  locale = await import("@/lib/i18n");
  locale.setLocale("en");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  locale.setLocale("en");
});

describe("UsageSection source view tabs", () => {
  it("shows local records while the snapshot is still loading, then defaults an aggregate account to MengBot charges", async () => {
    const gate = deferred<ApikeyUsageSnapshot>();
    // Keep the local API answers independent of the pending apikey snapshot.
    fixture.api.mockImplementation((path: string) => path === "/api/usage/apikey" ? gate.promise : path.startsWith("/api/usage/traces?") ? Promise.resolve(traceList) : Promise.resolve(groupSummary(new URL("http://local" + path).searchParams.get("groupBy") ?? "bot")));
    await mount();
    expect(q("usage-source-tabs")?.getAttribute("role")).toBe("tablist");
    expect(q("usage-source-tabs")?.getAttribute("aria-label")).toBe("Usage source");
    expect(q("usage-source-tabs")?.className).toContain("bg-raised");
    const apikeyTab = q("usage-source-tab-apikey")!;
    const localTab = q("usage-source-tab-local")!;
    expect([apikeyTab.getAttribute("role"), localTab.getAttribute("role")]).toEqual(["tab", "tab"]);
    expect([apikeyTab.getAttribute("type"), localTab.getAttribute("type")]).toEqual(["button", "button"]);
    expect(apikeyTab.getAttribute("aria-controls")).toBe("usage-source-panel-apikey");
    expect(localTab.getAttribute("aria-controls")).toBe("usage-source-panel-local");
    expect(apikeyTab.textContent).toBe("MengBot charges");
    expect(localTab.textContent).toBe("Local records");
    expect(apikeyTab.className).toContain("focus-visible:ring-2");
    expect(localTab.className).toContain("focus-visible:ring-2");
    // Before the snapshot is known: deterministic local view, no authoritative panel yet.
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("local");
    expect([apikeyTab.getAttribute("aria-selected"), localTab.getAttribute("aria-selected")]).toEqual(["false", "true"]);
    expect(localTab.className).toContain("bg-accent/15");
    expect(apikeyTab.className).toContain("text-ink-secondary");
    expect(q("usage-source-panel-local")).not.toBeNull();
    expect(q("apikey-calibration")).toBeNull();
    expect(q("usage-totals")).not.toBeNull();
    expect(q("usage-local-controls")).not.toBeNull();
    expect(q("usage-source-hint")?.textContent).toContain("This device only");
    expect(fixture.api.mock.calls.filter(([path]) => path === "/api/usage/apikey")).toHaveLength(1);
    // The snapshot arrives: no manual choice exists, so the connected aggregate account defaults to the authoritative view.
    await act(async () => { gate.resolve(authority); await gate.promise; });
    await flush();
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("apikey");
    expect([apikeyTab.getAttribute("aria-selected"), localTab.getAttribute("aria-selected")]).toEqual(["true", "false"]);
    expect(apikeyTab.className).toContain("bg-success/15");
    expect(localTab.className).toContain("text-ink-secondary");
    expect(q("usage-source-panel-apikey")).not.toBeNull();
    expect(q("apikey-calibration")?.getAttribute("data-status")).toBe("ok");
    expect(q("usage-source-panel-local")).toBeNull();
    expect(q("usage-totals")).toBeNull();
    expect(q("usage-cost-note")).toBeNull();
    expect(q("usage-local-controls")).toBeNull();
    expect(q("usage-source-hint")?.textContent).toContain("Authoritative");
    expect(text()).toContain("apikey account charges (authoritative)");
    expect(text()).toContain("authoritative-model-marker");
    expect(text()).not.toContain("local-run-marker");
    expect(text()).not.toContain("Export CSV");
    expect(storage.has(KEY)).toBe(false);
  });

  it("keeps a non-aggregate/disabled account on local records with the tabs available and no authoritative panel", async () => {
    authority = disabledSnapshot();
    storage.set(KEY, "garbage-not-a-view");
    await mount();
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("local");
    expect(q("usage-source-tab-local")?.getAttribute("aria-selected")).toBe("true");
    expect(q("usage-source-tab-apikey")?.getAttribute("aria-selected")).toBe("false");
    expect(q("apikey-calibration")).toBeNull();
    expect(q("usage-source-panel-apikey")).toBeNull();
    expect(q("usage-totals")).not.toBeNull();
    expect(q("usage-local-controls")).not.toBeNull();
    expect(q("usage-source-hint")?.textContent).toContain("This device only");
    // Illegal stored value is ignored, not echoed or overwritten by an automatic default.
    expect(storage.get(KEY)).toBe("garbage-not-a-view");
  });

  it("switches views manually, shows only one source at a time, and persists the manual choice", async () => {
    await mount();
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("apikey");
    expect(q("apikey-calibration")).not.toBeNull();
    expect(q("usage-totals")).toBeNull();
    await click("usage-source-tab-local");
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("local");
    expect(q("usage-source-tab-local")?.getAttribute("aria-selected")).toBe("true");
    expect(q("usage-source-tab-apikey")?.getAttribute("aria-selected")).toBe("false");
    expect(q("usage-source-panel-local")).not.toBeNull();
    expect(q("usage-totals")).not.toBeNull();
    expect(q("usage-cost-note")).not.toBeNull();
    expect(q("usage-local-controls")).not.toBeNull();
    expect(text()).toContain("Export CSV");
    expect(text()).toContain("local-run-marker");
    expect(text()).toContain("This device only");
    expect(q("apikey-calibration")).toBeNull();
    expect(text()).not.toContain("authoritative-model-marker");
    expect(text()).not.toContain("apikey account charges (authoritative)");
    expect(storage.get(KEY)).toBe("local");
    await click("usage-source-tab-apikey");
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("apikey");
    expect(q("usage-source-tab-apikey")?.getAttribute("aria-selected")).toBe("true");
    expect(q("apikey-calibration")).not.toBeNull();
    expect(text()).toContain("authoritative-model-marker");
    expect(q("usage-source-panel-local")).toBeNull();
    expect(q("usage-totals")).toBeNull();
    expect(q("usage-cost-note")).toBeNull();
    expect(q("usage-local-controls")).toBeNull();
    expect(text()).not.toContain("local-run-marker");
    expect(text()).not.toContain("Export CSV");
    expect(storage.get(KEY)).toBe("apikey");
  });

  it("restores a manual local choice over a connected account and a manual apikey choice after reload", async () => {
    storage.set(KEY, "local");
    await mount();
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("local");
    expect(q("apikey-calibration")).toBeNull();
    expect(q("usage-totals")).not.toBeNull();
    storage.set(KEY, "apikey");
    await remount();
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("apikey");
    expect(q("apikey-calibration")).not.toBeNull();
    expect(q("usage-totals")).toBeNull();
  });

  it("falls back to local when a saved apikey choice meets a disabled account, keeps the saved choice, and restores it on reconnect", async () => {
    storage.set(KEY, "apikey");
    authority = disabledSnapshot();
    await mount();
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("local");
    expect(q("usage-source-tab-local")?.getAttribute("aria-selected")).toBe("true");
    expect(q("apikey-calibration")).toBeNull();
    expect(storage.get(KEY)).toBe("apikey");
    // Reconnect: the next local-snapshot poll (no upstream apikey traffic from the renderer) restores the saved authoritative view.
    authority = apikeySnapshot();
    // A window focus rereads the local snapshot route (still no direct upstream apikey request from the renderer).
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await flush();
    expect(fixture.api.mock.calls.every(([path]) => path === "/api/usage/apikey" || String(path).startsWith("/api/usage"))).toBe(true);
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("apikey");
    expect(q("apikey-calibration")?.getAttribute("data-status")).toBe("ok");
    expect(storage.get(KEY)).toBe("apikey");
    // Sign out again: automatic fallback to local, still without erasing the saved preference.
    authority = disabledSnapshot();
    await flush(20_000);
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("local");
    expect(q("apikey-calibration")).toBeNull();
    expect(storage.get(KEY)).toBe("apikey");
    // An explicit click on the MengBot tab this visit shows the panel's neutral self-configured notice.
    await click("usage-source-tab-apikey");
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("apikey");
    expect(q("apikey-calibration")?.getAttribute("data-mode")).toBe("local-only");
    expect(q("usage-source-panel-local")).toBeNull();
    expect(storage.get(KEY)).toBe("apikey");
  });

  it("keeps the local trace open while it is hidden under the authoritative view, and brings it back when returning to local records", async () => {
    storage.set(KEY, "local");
    await mount();
    expect(q("usage-run")).not.toBeNull();
    await act(async () => { q("usage-run")!.click(); });
    await flush();
    expect(q("mock-trace-view")?.textContent).toContain("TRACE owner-run-1");
    expect(q("usage-totals")).toBeNull();
    // Switch to the authoritative view while a local trace detail is open: authority only, no local trace, no crash.
    await click("usage-source-tab-apikey");
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("apikey");
    expect(q("apikey-calibration")?.getAttribute("data-status")).toBe("ok");
    expect(q("mock-trace-view")).toBeNull();
    expect(q("usage-source-panel-local")).toBeNull();
    expect(text()).not.toContain("TRACE owner-run-1");
    // Back to local: the trace detail was kept open by the local view state.
    await click("usage-source-tab-local");
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("local");
    expect(q("mock-trace-view")?.textContent).toContain("TRACE owner-run-1");
    expect(q("apikey-calibration")).toBeNull();
  });

  it("lets a manual click open the authoritative panel while its first snapshot is still loading", async () => {
    const gate = deferred<ApikeyUsageSnapshot>();
    fixture.api.mockImplementation((path: string) => path === "/api/usage/apikey" ? gate.promise : path.startsWith("/api/usage/traces?") ? Promise.resolve(traceList) : Promise.resolve(groupSummary(new URL("http://local" + path).searchParams.get("groupBy") ?? "bot")));
    await mount();
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("local");
    await click("usage-source-tab-apikey");
    expect(q("usage-page")?.getAttribute("data-source-view")).toBe("apikey");
    expect(q("usage-source-panel-apikey")).not.toBeNull();
    expect(q("apikey-calibration")?.getAttribute("data-status")).toBeNull();
    expect(q("apikey-cal-status")?.textContent).toBe("Syncing…");
    expect(text()).toContain("Syncing the apikey account charge snapshot");
    expect(q("usage-source-panel-local")).toBeNull();
    expect(q("usage-totals")).toBeNull();
    expect(storage.get(KEY)).toBe("apikey");
    await act(async () => { gate.resolve(authority); await gate.promise; });
    await flush();
    expect(q("apikey-calibration")?.getAttribute("data-status")).toBe("ok");
    expect(q("apikey-cal-status")?.textContent).toBe("Synced");
    expect(text()).toContain("authoritative-model-marker");
    expect(storage.get(KEY)).toBe("apikey");
  });

  it("shows Chinese tab labels, aria label and view hints", async () => {
    locale.setLocale("zh");
    storage.set(KEY, "local");
    await mount();
    expect(q("usage-source-tabs")?.getAttribute("role")).toBe("tablist");
    expect(q("usage-source-tabs")?.getAttribute("aria-label")).toBe("用量来源");
    expect(q("usage-source-tab-apikey")?.textContent).toBe("MengBot 实扣");
    expect(q("usage-source-tab-local")?.textContent).toBe("本机记录");
    expect(q("usage-source-tab-local")?.getAttribute("aria-selected")).toBe("true");
    expect(q("usage-source-hint")?.textContent).toContain("仅本机");
    expect(q("usage-source-hint")?.textContent).toContain("可能包含不经过 apikey 的直连模型");
    await click("usage-source-tab-apikey");
    expect(q("usage-source-tab-apikey")?.getAttribute("aria-selected")).toBe("true");
    expect(q("usage-source-hint")?.textContent).toContain("权威口径");
    expect(q("apikey-calibration")?.getAttribute("data-status")).toBe("ok");
  });
});
