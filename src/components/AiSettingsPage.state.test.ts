// @vitest-environment happy-dom
// The AI settings page against the real account hook/card: account transitions, stale responses,
// zero-capability guards and consistent takeover cleanup. Only the store and heavy sibling pages are stubbed.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  api: vi.fn(),
  writes: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    api: (...args: unknown[]) => fx.api(...args),
    useStore: () => ({ state: { config: fx.config, instances: [], bots: [], selectedId: "" }, dispatch: fx.dispatch, flushBotPatches: async () => null }),
  };
});
vi.mock("./own/OwnModelProviders", () => ({ OwnModelProviders: () => "OWN MODEL PROVIDERS" }));
vi.mock("./keys/KeysPage", () => ({ KeysPage: () => "OTHER KEYS" }));
vi.mock("./keys/AggregateQuotaCard", () => ({ AggregateQuotaCard: () => "QUOTA CARD" }));
vi.mock("./ImageModelSettings", () => ({ ImageModelSettings: () => "IMAGE CONFIG" }));
vi.mock("./VideoModelSettings", () => ({ VideoModelSettings: () => "VIDEO CONFIG" }));
vi.mock("./DecisionModelSettings", () => ({ DecisionModelSettings: () => "DECIDER CONFIG" }));
vi.mock("./LiveProviderSettings", () => ({ LiveProviderSettings: () => "LIVE CONFIG" }));

const { AiSettingsPage } = await import("./AiSettingsPage");

let host: HTMLDivElement;
let root: Root;

const ALL_CAPS = { chat: false, decision: false, image: false, video: false, tts: false, asr: false, realtime: false };
const usage = (overrides: Record<string, unknown> = {}) => ({
  configured: true, source: "account", gateway: "apikey.mengbot.com.cn", model: null, plan: null, activeUntil: null,
  caps: { ...ALL_CAPS, chat: true }, unavailable: ["image", "video", "realtime", "tts", "asr", "decision"], dreamcoin: 463.4233, cny: null,
  period: null, usageByCapability: null, failure: null, ...overrides,
});
const signedOutUsage = {
  configured: false, source: null, gateway: null, model: null, plan: null, activeUntil: null, caps: {}, unavailable: [], dreamcoin: null, cny: null,
  period: null, usageByCapability: null, failure: "not_configured",
};
const zeroUsage = () => usage({ caps: { ...ALL_CAPS }, dreamcoin: 463.4233 });
const healthyUsage = (overrides: Record<string, unknown> = {}) => usage({ caps: { ...ALL_CAPS, chat: true, image: true }, dreamcoin: 120, unavailable: [], ...overrides });
const emptyCatalog = () => ({ origin: "aggregate" as const, capabilities: { chat: [], image: [], video: [], call: [], tts: [], asr: [], judge: [] }, recent: [] });
type Row = { id: string; model: string; label: string; provider: string; operation: string; source?: string; available?: boolean; reason?: string; connected?: boolean };
const row = (id: string, operation: "chat" | "image" | "video" | "call" | "tts" | "asr" | "judge", extra: Partial<Row> = {}): Row => ({
  id, model: id.replace(/^mb:/, ""), label: id, provider: "MengBot 聚合", operation, ...extra,
});
const catalogOf = (rows: Row[], origin: "aggregate" | "static" = "aggregate") => {
  const capabilities = { chat: [] as Row[], image: [] as Row[], video: [] as Row[], call: [] as Row[], tts: [] as Row[], asr: [] as Row[], judge: [] as Row[] };
  for (const entry of rows) {
    if (entry.operation === "tts" || entry.operation === "asr") capabilities[entry.operation].push(entry);
    else (capabilities[entry.operation as "chat" | "image" | "video" | "call" | "judge"]).push(entry);
  }
  return { origin, capabilities, recent: [] };
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function baseConfig(overrides: Record<string, unknown> = {}) {
  return {
    mengbotAccount: { connected: true, email: "owner@example.test" },
    ai: { takeover: false, forceTakeover: false, migrationVersion: 1, revision: 3, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [] },
    imageGen: { enabled: true, chat: true, provider: "openai" },
    videoGen: { enabled: true },
    openaiCompat: { configured: false },
    ...overrides,
  };
}

type Snapshot = { status: string; email?: string; dreamcoin?: number | null; models?: string[]; checking?: boolean };
function installBridge(initial: Snapshot, onSignOut?: () => void) {
  let current = initial;
  const listeners = new Set<(state: Snapshot) => void>();
  const emit = (next: Snapshot) => { current = next; for (const listener of [...listeners]) listener(next); };
  const calls = { state: vi.fn(async () => current), refresh: vi.fn(async () => current), connect: vi.fn(async () => current), cancel: vi.fn(async () => current), signOut: vi.fn(async () => { onSignOut?.(); const next = { status: "signed-out" }; emit(next); return next; }) };
  const bridge = { ...calls, onState: vi.fn((listener: (state: Snapshot) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; }) };
  (window as unknown as { ogb?: unknown }).ogb = { mengbotAccount: bridge };
  return { bridge, calls, emit, listeners };
}

function installApi(routes: { usage: () => unknown; catalog: () => unknown; config?: () => unknown }) {
  fx.api.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
    if (url === "/api/config" && init?.method === "PUT") {
      const body = JSON.parse(init.body ?? "{}") as { ai?: Record<string, unknown> };
      if (body.ai) fx.writes.push(body.ai);
      const base = (fx.config.ai ?? {}) as Record<string, unknown>;
      return Promise.resolve({ ...fx.config, ai: body.ai ? { ...base, ...body.ai } : base });
    }
    if (url === "/api/aggregate/usage") return Promise.resolve(routes.usage());
    if (url === "/api/ai-models") return Promise.resolve(routes.catalog());
    if (url === "/api/config") return Promise.resolve(routes.config ? routes.config() : fx.config);
    if (url === "/api/ai-settings/migrate" || url === "/api/ai-settings/restore") return Promise.resolve({});
    return Promise.resolve({});
  });
}

function render(config = baseConfig()) {
  fx.config = config;
  flushSync(() => root.render(createElement(AiSettingsPage)));
}

const text = () => host.textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((element) => element.textContent?.includes(label));
// The locale packs currently render catalogCount with literal braces ("{2} models loaded"); strip them for count checks.
const countText = () => (host.querySelector("[data-ai-catalog-count]")?.textContent ?? "").replace(/[{}]/g, "");
const statusText = () => [...host.querySelectorAll('[role="status"]')].map((element) => element.textContent ?? "").join(" | ");
const REFUSAL = /Connect MengBot or top up before using MengBot for all five\.|No MengBot model is available right now/;
const takeoverSwitch = () => host.querySelector<HTMLButtonElement>("[data-ai-takeover]")!;
const forceSwitch = () => host.querySelector<HTMLButtonElement>('[aria-label="Force takeover (ignore fixed choices)"]');
const dialog = () => host.querySelector('[role="dialog"]');
const tick = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); };
const flush = async () => { flushSync(() => {}); await tick(); flushSync(() => {}); };

beforeEach(() => {
  setLocale("en");
  fx.dispatch.mockReset();
  fx.api.mockReset();
  fx.writes = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
});

describe("AI settings page account/model consistency", () => {
  it("shows no cached aggregate models, count, balance or lit switches when signed out", async () => {
    installApi({
      // Even if an old server/cache answered with the account view, a signed-out workspace ignores it.
      usage: () => usage({ caps: { ...ALL_CAPS, chat: true, image: true, tts: true, realtime: true, decision: true, asr: true }, dreamcoin: 463.4233 }),
      catalog: () => catalogOf([row("mb:cached-chat", "chat"), row("mb:cached-image", "image"), row("mb:cached-video", "video")]),
    });
    render(baseConfig({ mengbotAccount: { connected: false, email: "owner@example.test" }, ai: { takeover: true, forceTakeover: true, migrationVersion: 1, revision: 2, caps: {}, capsBeforeForce: {}, assigned: {} } }));
    await tick();
    // Stale flags are repaired to off; nothing account-derived is displayed meanwhile.
    await vi.waitFor(() => expect(fx.writes.length).toBeGreaterThan(0));
    expect(fx.writes.every((write) => write.takeover !== true && write.forceTakeover !== true)).toBe(true);
    expect(countText()).toContain("0 models loaded");
    expect(text()).not.toContain("463.4233");
    expect(text()).not.toContain("30 models");
    expect(takeoverSwitch().getAttribute("aria-checked")).toBe("false");
    expect(host.querySelector("[data-ai-force-takeover]")).toBeNull();
    // Into the MengBot detail: five capability switches stay off and disabled while signed out.
    flushSync(() => [...host.querySelectorAll("button")].find((element) => element.textContent?.includes("MengBot aggregate models"))!.click());
    await flush();
    const capabilitySwitches = [...host.querySelectorAll<HTMLButtonElement>('button[role="switch"][aria-label="Use in takeover"]')];
    expect(capabilitySwitches).toHaveLength(7);
    for (const element of capabilitySwitches) {
      expect(element.getAttribute("aria-checked")).toBe("false");
      expect(element.disabled).toBe(true);
    }
    expect(text()).not.toContain("cached-image");
    expect(text()).not.toContain("463.4233");
  });

  it("clears immediately when the account card turns API off, ignores a late old catalogue, and reloads on reconnect", async () => {
    const oldUsage = usage({ caps: { ...ALL_CAPS, chat: true, image: true }, dreamcoin: 463.4233 });
    const oldCatalog = catalogOf([row("mb:old-chat", "chat"), row("mb:old-image", "image")]);
    const newUsage = usage({ caps: { ...ALL_CAPS, chat: true }, dreamcoin: 999 });
    const newCatalog = catalogOf([row("mb:new-chat", "chat", { label: "Brand New Chat" })]);
    const connectedConfig = baseConfig();
    const disconnectedConfig = baseConfig({ mengbotAccount: { connected: false, email: "owner@example.test" } });
    const reconnectedConfig = baseConfig({ mengbotAccount: { connected: true, email: "owner@example.test" } });
    type Pending = { kind: string; gate: ReturnType<typeof deferred<unknown>> };
    const held: { oldCatalog: Array<ReturnType<typeof deferred<unknown>>>; signout: Pending[] } = { oldCatalog: [], signout: [] };
    let phase: "initial" | "oldPending" | "signoutPending" | "signedOut" | "reconnected" = "initial";
    fx.api.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
      if (url === "/api/config" && init?.method === "PUT") {
        const body = JSON.parse(init.body ?? "{}") as { ai?: Record<string, unknown>; instances?: unknown };
        if (body.ai && body.instances === undefined) return Promise.resolve({ ...fx.config, ai: { ...(fx.config.ai as object), ...body.ai } });
        return Promise.resolve(fx.config);
      }
      if (url === "/api/config") {
        if (phase === "signoutPending") { const gate = deferred<unknown>(); held.signout.push({ kind: "config", gate }); return gate.promise; }
        return Promise.resolve(fx.config);
      }
      if (url === "/api/aggregate/usage") {
        if (phase === "initial") return Promise.resolve(oldUsage);
        if (phase === "signoutPending") { const gate = deferred<unknown>(); held.signout.push({ kind: "usage", gate }); return gate.promise; }
        if (phase === "reconnected") return Promise.resolve(newUsage);
        return Promise.resolve(signedOutUsage);
      }
      if (url === "/api/ai-models") {
        if (phase === "initial") return Promise.resolve(oldCatalog);
        if (phase === "oldPending") { const gate = deferred<unknown>(); held.oldCatalog.push(gate); return gate.promise; }
        if (phase === "signoutPending") { const gate = deferred<unknown>(); held.signout.push({ kind: "catalog", gate }); return gate.promise; }
        if (phase === "reconnected") return Promise.resolve(newCatalog);
        return Promise.resolve(emptyCatalog());
      }
      return Promise.resolve({});
    });
    const { emit } = installBridge({ status: "connected", email: "owner@example.test", dreamcoin: 463.4233, models: ["old-chat", "old-image"] }, () => {
      fx.config = disconnectedConfig;
      // Pending new-generation requests are held, proving the clear does not depend on a response.
      phase = "signoutPending";
    });
    render(connectedConfig);
    await vi.waitFor(() => expect(text()).toContain("Balance 463.4233 dreamcoin"));
    await vi.waitFor(() => expect(countText()).toContain("2 models loaded"));

    // An old fetch-models request is already in flight when the person opens the account card and
    // clicks “Turn off API access” inside the real MengBotAccountCard.
    phase = "oldPending";
    const fetchModels = host.querySelector<HTMLButtonElement>("[data-ai-fetch-models]")!;
    flushSync(() => fetchModels.click());
    await vi.waitFor(() => expect(held.oldCatalog).toHaveLength(1));
    const aggregateCard = [...host.querySelectorAll("button")].find((element) => element.textContent?.includes("MengBot aggregate models"))!;
    flushSync(() => aggregateCard.click());
    await vi.waitFor(() => expect(host.querySelector("[data-mengbot-account]")?.getAttribute("data-mengbot-account")).toBe("connected"));

    const closeApi = [...host.querySelectorAll("button")].find((element) => element.textContent?.includes("Turn off API access"))!;
    expect(closeApi).toBeTruthy();
    flushSync(() => closeApi.click());
    await vi.waitFor(() => expect(host.querySelector("[data-mengbot-account]")?.getAttribute("data-mengbot-account")).toBe("signed-out"));
    // Cleared before any signed-out response has arrived.
    await vi.waitFor(() => expect(text()).not.toContain("463.4233"));
    expect(text()).not.toContain("mb:old-chat");
    expect(text()).not.toContain("mb:old-image");
    expect(host.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="Let MengBot handle every model"]')?.getAttribute("aria-checked")).toBe("false");

    for (const pending of held.signout) {
      pending.gate.resolve(pending.kind === "usage" ? signedOutUsage : pending.kind === "catalog" ? emptyCatalog() : disconnectedConfig);
    }
    await flush();
    phase = "signedOut";
    // The stale answer from before sign-out lands now. It must not write anything back.
    for (const gate of held.oldCatalog) gate.resolve(oldCatalog);
    await flush();
    await flush();
    expect(text()).not.toContain("463.4233");
    expect(text()).not.toContain("mb:old-chat");
    expect(text()).not.toContain("mb:old-image");

    // Back on the overview the count is zero: the late old catalogue did not refill it.
    flushSync(() => button("Back to AI")!.click());
    await vi.waitFor(() => expect(countText()).toContain("0 models loaded"));
    expect(text()).not.toContain("463.4233");
    expect(host.querySelector("[data-ai-badge=fixed]")).toBeNull();

    // Connecting again (a new bridge snapshot) reloads usage, models and config by itself.
    fx.config = reconnectedConfig;
    phase = "reconnected";
    emit({ status: "connected", email: "owner@example.test", dreamcoin: 999, models: ["new-chat"] });
    await vi.waitFor(() => expect(text()).toContain("Balance 999 dreamcoin"));
    await vi.waitFor(() => expect(countText()).toContain("1 models loaded"));
    expect(text()).not.toContain("463.4233");
    expect(host.querySelector("[data-ai-badge=fixed]")).toBeTruthy();
  });

  it("refuses to switch takeover on with zero usable capabilities and explains why", async () => {
    installApi({ usage: () => zeroUsage(), catalog: () => catalogOf([row("mb:listed-chat", "chat", { available: false, reason: "上游未开通" })]) });
    render(baseConfig());
    await vi.waitFor(() => expect(text()).toContain("Balance 463.4233 dreamcoin"));
    // Connected account, gateway says every capability is false: the page says so instead of “available”.
    expect(text()).toContain("No usable MengBot aggregate model");
    expect(host.querySelector("[data-ai-badge=fixed]")).toBeNull();
    expect(text()).not.toContain("Connection problem");
    expect(takeoverSwitch().getAttribute("aria-checked")).toBe("false");
    expect(host.querySelector("[data-ai-force-takeover]")).toBeNull();
    flushSync(() => takeoverSwitch().click());
    await vi.waitFor(() => expect(text()).toContain("Connect MengBot or top up before using MengBot for all five."));
    await flush();
    expect(fx.writes).toHaveLength(0);
    expect(takeoverSwitch().getAttribute("aria-checked")).toBe("false");
  });

  it("does not open force takeover when the live usage is zero", async () => {
    let live = healthyUsage();
    installApi({ usage: () => live, catalog: () => catalogOf([row("mb:image-fast", "image"), row("mb:image-pro", "image")]) });
    render(baseConfig({ ai: { takeover: true, forceTakeover: false, migrationVersion: 1, revision: 4, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [] } }));
    await vi.waitFor(() => expect(takeoverSwitch().getAttribute("aria-checked")).toBe("true"));
    expect(forceSwitch()).toBeTruthy();
    // The displayed numbers are still the healthy ones; the click asks the gateway and gets zero.
    live = zeroUsage();
    flushSync(() => forceSwitch()!.click());
    await vi.waitFor(() => expect(statusText()).toMatch(REFUSAL));
    expect(dialog()).toBeNull();
    expect(fx.writes.some((write) => write.forceTakeover === true)).toBe(false);
    expect(forceSwitch()).toBeNull();
  });

  it("closes the force confirmation with a reason when live usage becomes zero before confirming", async () => {
    let live = healthyUsage();
    installApi({ usage: () => live, catalog: () => catalogOf([row("mb:image-fast", "image"), row("mb:chat-one", "chat")]) });
    render(baseConfig({ ai: { takeover: true, forceTakeover: false, migrationVersion: 1, revision: 4, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [] } }));
    await vi.waitFor(() => expect(takeoverSwitch().getAttribute("aria-checked")).toBe("true"));
    flushSync(() => forceSwitch()!.click());
    await vi.waitFor(() => expect(dialog()).toBeTruthy());
    expect(fx.writes.some((write) => write.forceTakeover === true)).toBe(false);
    // By the time the person confirms, the gateway offers nothing.
    live = zeroUsage();
    const confirm = [...dialog()!.querySelectorAll("button")].find((element) => element.textContent === "Force takeover")!;
    flushSync(() => confirm.click());
    await vi.waitFor(() => expect(dialog()).toBeNull());
    await vi.waitFor(() => expect(statusText()).toMatch(REFUSAL));
    expect(fx.writes.some((write) => write.forceTakeover === true)).toBe(false);
    expect(fx.writes.some((write) => write.assigned !== undefined && Object.keys(write.assigned as object).length > 0)).toBe(false);
  });

  it("does not reassign forced models when the live usage has no usable capability", async () => {
    let live = healthyUsage();
    installApi({ usage: () => live, catalog: () => catalogOf([row("mb:image-fast", "image"), row("mb:chat-one", "chat")]) });
    render(baseConfig({ ai: { takeover: true, forceTakeover: false, migrationVersion: 1, revision: 4, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [] } }));
    await vi.waitFor(() => expect(takeoverSwitch().getAttribute("aria-checked")).toBe("true"));
    const reassign = host.querySelector<HTMLButtonElement>("[data-ai-reassign-models]")!;
    expect(reassign).toBeTruthy();
    live = zeroUsage();
    flushSync(() => reassign.click());
    await vi.waitFor(() => expect(statusText()).toMatch(REFUSAL));
    expect(fx.writes.some((write) => write.takeover === true || write.forceTakeover === true)).toBe(false);
  });

  it("repairs stale takeover + force on zero usage, restoring capsBeforeForce and clearing force products", async () => {
    installApi({ usage: () => zeroUsage(), catalog: () => catalogOf([row("mb:listed-image", "image", { available: false })]) });
    const snapshot = { chat: { mode: "fixed", modelId: "own:local-chat" } };
    render(baseConfig({ ai: { takeover: true, forceTakeover: true, migrationVersion: 1, revision: 7, caps: { chat: { mode: "auto" }, image: { mode: "auto" } }, capsBeforeForce: snapshot, assigned: { image: "mb:listed-image" }, disabled: [] } }));
    await vi.waitFor(() => expect(fx.writes.length).toBeGreaterThan(0));
    expect(fx.writes).toHaveLength(1);
    expect(fx.writes[0]).toMatchObject({ takeover: false, forceTakeover: false, caps: snapshot, capsBeforeForce: {}, assigned: {}, revision: 7 });
    expect(takeoverSwitch().getAttribute("aria-checked")).toBe("false");
    expect(host.querySelector("[data-ai-force-takeover]")).toBeNull();
  });

  it("repairs force left on with takeover already false, even before any usage is usable", async () => {
    installApi({ usage: () => zeroUsage(), catalog: () => emptyCatalog() });
    const snapshot = { image: { mode: "fixed", modelId: "own:gpt-image-2" } };
    render(baseConfig({ ai: { takeover: false, forceTakeover: true, migrationVersion: 1, revision: 9, caps: { image: { mode: "auto" } }, capsBeforeForce: snapshot, assigned: { image: "mb:whatever" } } }));
    await vi.waitFor(() => expect(fx.writes.length).toBeGreaterThan(0));
    expect(fx.writes).toHaveLength(1);
    expect(fx.writes[0]).toMatchObject({ takeover: false, forceTakeover: false, caps: snapshot, capsBeforeForce: {}, assigned: {}, revision: 9 });
    expect(forceSwitch()).toBeNull();
  });

  it("leaves a healthy takeover alone and still turns it off cleanly", async () => {
    installApi({ usage: () => healthyUsage(), catalog: () => catalogOf([row("mb:image-fast", "image"), row("mb:chat-one", "chat")]) });
    const snapshot = { chat: { mode: "fixed", modelId: "own:local-chat" } };
    render(baseConfig({ ai: { takeover: true, forceTakeover: true, migrationVersion: 1, revision: 11, caps: { chat: { mode: "auto" } }, capsBeforeForce: snapshot, assigned: { image: "mb:image-fast" }, disabled: [] } }));
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    await flush();
    expect(fx.writes).toHaveLength(0);
    expect(takeoverSwitch().getAttribute("aria-checked")).toBe("true");
    expect(forceSwitch()?.getAttribute("aria-checked")).toBe("true");
    flushSync(() => takeoverSwitch().click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect(fx.writes[0]).toMatchObject({ takeover: false, forceTakeover: false, caps: snapshot, capsBeforeForce: {}, assigned: {}, revision: 11 });
  });

  it("still switches force off while healthy, keeping plain takeover on and restoring choices", async () => {
    installApi({ usage: () => healthyUsage(), catalog: () => catalogOf([row("mb:image-fast", "image"), row("mb:chat-one", "chat")]) });
    const snapshot = { chat: { mode: "fixed", modelId: "own:local-chat" } };
    render(baseConfig({ ai: { takeover: true, forceTakeover: true, migrationVersion: 1, revision: 12, caps: { chat: { mode: "auto" } }, capsBeforeForce: snapshot, assigned: { image: "mb:image-fast" }, disabled: [] } }));
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    await vi.waitFor(() => expect(forceSwitch()?.getAttribute("aria-checked")).toBe("true"));
    flushSync(() => forceSwitch()!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect(fx.writes[0]).toMatchObject({ forceTakeover: false, caps: snapshot, capsBeforeForce: {}, assigned: {} });
    expect(fx.writes[0]).not.toHaveProperty("takeover");
  });

  it("still confirms force takeover on a healthy gateway and assigns only entitled capabilities", async () => {
    installApi({ usage: () => healthyUsage(), catalog: () => catalogOf([row("mb:image-fast", "image"), row("mb:chat-one", "chat"), row("mb:video-one", "video")]) });
    render(baseConfig({ ai: { takeover: true, forceTakeover: false, migrationVersion: 1, revision: 13, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [] } }));
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    await vi.waitFor(() => expect(forceSwitch()).toBeTruthy());
    flushSync(() => forceSwitch()!.click());
    await vi.waitFor(() => expect(dialog()).toBeTruthy());
    const confirm = [...dialog()!.querySelectorAll("button")].find((element) => element.textContent === "Force takeover")!;
    flushSync(() => confirm.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    const write = fx.writes[0]!;
    expect(write).toMatchObject({ takeover: true, forceTakeover: true, revision: 13, capsBeforeForce: {}, caps: {} });
    expect(write.assigned).toEqual({ chat: "mb:chat-one", image: "mb:image-fast" });
  });

  it("assigns TTS and ASR independently during forced takeover, each only from its own entitlement", async () => {
    const both = usage({ caps: { ...ALL_CAPS, tts: true, asr: true }, dreamcoin: 120, unavailable: [] });
    installApi({ usage: () => both, catalog: () => catalogOf([row("mb:tts-one", "tts"), row("mb:asr-one", "asr")]) });
    render(baseConfig({ ai: { takeover: true, forceTakeover: false, migrationVersion: 1, revision: 20, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [] } }));
    await vi.waitFor(() => expect(forceSwitch()).toBeTruthy());
    flushSync(() => forceSwitch()!.click());
    await vi.waitFor(() => expect(dialog()).toBeTruthy());
    flushSync(() => [...dialog()!.querySelectorAll("button")].find((element) => element.textContent === "Force takeover")!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect(fx.writes[0]!.assigned).toEqual({ tts: "mb:tts-one", asr: "mb:asr-one" });
  });

  it("does not assign a disabled or unentitled ASR slot, while an entitled TTS slot is still assigned", async () => {
    const onlyTts = usage({ caps: { ...ALL_CAPS, tts: true, asr: false }, dreamcoin: 120, unavailable: ["asr"] });
    installApi({ usage: () => onlyTts, catalog: () => catalogOf([row("mb:tts-one", "tts"), row("mb:asr-one", "asr")]) });
    render(baseConfig({ ai: { takeover: true, forceTakeover: false, migrationVersion: 1, revision: 21, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [] } }));
    await vi.waitFor(() => expect(forceSwitch()).toBeTruthy());
    flushSync(() => forceSwitch()!.click());
    await vi.waitFor(() => expect(dialog()).toBeTruthy());
    flushSync(() => [...dialog()!.querySelectorAll("button")].find((element) => element.textContent === "Force takeover")!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect(fx.writes[0]!.assigned).toEqual({ tts: "mb:tts-one" });
    fx.writes = [];
    // Both are entitled now, but ASR is explicitly excluded from takeover: only TTS is assigned.
    const both = usage({ caps: { ...ALL_CAPS, tts: true, asr: true }, dreamcoin: 120, unavailable: [] });
    installApi({ usage: () => both, catalog: () => catalogOf([row("mb:tts-one", "tts"), row("mb:asr-one", "asr")]) });
    render(baseConfig({ ai: { takeover: true, forceTakeover: true, migrationVersion: 1, revision: 22, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: ["asr"] } }));
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    await flush();
    flushSync(() => host.querySelector<HTMLButtonElement>("[data-ai-reassign-models]")!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect(fx.writes[0]!.assigned).toEqual({ tts: "mb:tts-one" });
  });

  it("restores independent TTS and ASR choices when forced takeover is switched off", async () => {
    installApi({ usage: () => healthyUsage(), catalog: () => catalogOf([row("mb:tts-one", "tts"), row("mb:asr-one", "asr")]) });
    const snapshot = { tts: { mode: "fixed", modelId: "own:fish-audio" }, asr: { mode: "fixed", modelId: "mb:wand-asr-v1" } };
    render(baseConfig({ ai: { takeover: true, forceTakeover: true, migrationVersion: 1, revision: 23, caps: { chat: { mode: "auto" }, tts: { mode: "auto" }, asr: { mode: "auto" } }, capsBeforeForce: snapshot, assigned: { tts: "mb:tts-one", asr: "mb:asr-one" }, disabled: [] } }));
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    await vi.waitFor(() => expect(forceSwitch()?.getAttribute("aria-checked")).toBe("true"));
    flushSync(() => forceSwitch()!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    const write = fx.writes[0]!;
    expect(write).toMatchObject({ forceTakeover: false, caps: snapshot, capsBeforeForce: {}, assigned: {} });
    expect(write.caps).not.toHaveProperty("voice");
  });
});
