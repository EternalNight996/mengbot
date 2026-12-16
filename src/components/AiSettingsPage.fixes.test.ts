// @vitest-environment happy-dom
// The four questions the owner raised on the AI settings page: which models a takeover picker lists,
// what an unusable pin says, what a picker may offer, and the "apply to every bot" path.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";

type Row = { id: string; model: string; label: string; provider: string; operation: string; source?: string; available?: boolean; reason?: string; connected?: boolean };
const row = (id: string, operation: Row["operation"], extra: Partial<Row> = {}): Row => ({
  id, model: id.replace(/^(mb|own):/, ""), label: id, provider: "MengBot 聚合", operation, ...extra,
});

const catalog = {
  origin: "aggregate" as const,
  capabilities: {
    chat: [row("mb:mengbot-deepseek-flash", "chat", { label: "DeepSeek Flash" })],
    image: [
      row("mb:doubao-seedream-5-5-261028", "image", { label: "Seedream 5.5" }),
      row("mb:moss-image-prompt-enhancer", "image", { label: "Moss prompt enhancer" }),
      row("mb:gpt-image-2.6-flare", "image", { label: "GPT Image 2.6 Flare" }),
    ],
    video: [
      row("mb:seedance-1-0-pro", "video", { label: "Seedance 1.0 Pro" }),
      row("mb:doubao-seedance-2-5", "video", { label: "Seedance 2.5", available: false, reason: "上游未开通" }),
    ],
    call: [
      row("mb:hy-realtime-2-0", "call", { label: "HY Realtime 2.0" }),
      row("mb:mengbot-realtime", "call", { label: "MengBot Realtime", available: false, reason: "上游未开通" }),
    ],
    voice: { tts: [row("mb:minimax-speech-2-8-hd", "tts", { label: "MiniMax Speech" })], asr: [] },
    judge: [row("mb:deepseek-v4-1-flash", "judge", { label: "DeepSeek V4.1 Flash" })],
  },
  recent: [],
};

const usage = () => ({
  configured: true, source: "account", gateway: "gw.example", model: null, plan: "Pro", activeUntil: null,
  caps: { chat: true, image: true, video: true, call: true, tts: true, asr: true, realtime: true, decision: true },
  unavailable: [], dreamcoin: 120, cny: 12, period: null, usageByCapability: null, failure: null,
});

const instances = () => [
  {
    instanceId: "mengbotAccount", driverKind: "openai-compat", displayName: "MengBot account", access: "api" as const,
    snapshot: { state: "available" as const },
    models: { default: "mengbot-deepseek-flash", options: [{ id: "mengbot-deepseek-flash", label: "DeepSeek Flash" }] },
  },
  {
    // The plan the person already pays for: its models are the subscription's, not a self-configured key's.
    instanceId: "deepseek", driverKind: "deepseekAgent", displayName: "DeepSeek Harness", access: "subscription" as const,
    snapshot: { state: "available" as const, authenticated: true },
    models: { default: "deepseek-v4", options: [{ id: "deepseek-v4", label: "DeepSeek V4" }] },
  },
  {
    instanceId: "ownkey", driverKind: "openai-compat", displayName: "My gateway", access: "api" as const,
    snapshot: { state: "available" as const },
    models: { default: "gpt-4o", options: [{ id: "gpt-4o", label: "GPT-4o" }] },
  },
];

/** The desktop app as this screen sees it: one engine, one default model, and a version it answered with. */
const desktopInstance = () => ({
  instanceId: "dshDesktop", driverKind: "dshDesktop", displayName: "DeepSeek Harness Desktop", access: "custom" as const,
  snapshot: { state: "available" as const, version: "0.3.0-rc.3" },
  models: { default: "deepseek-official/deepseek-v4-flash", options: [{ id: "deepseek-official/deepseek-v4-flash", label: "DeepSeek V4 Flash" }] },
});

const bots = () => [
  { id: "b1", name: "Atlas", threadId: "t1", modelSelection: { instanceId: "claude", model: "opus" } },
  { id: "b2", name: "Scout", threadId: "t2", modelSelection: { instanceId: "codex", model: "gpt-6" } },
];

const fx = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown>, instances: [] as unknown[], bots: [] as unknown[], selectedId: "b1" },
  dispatch: vi.fn(),
  api: vi.fn(),
  writes: [] as Array<Record<string, unknown>>,
  flush: vi.fn(async (_botId: string): Promise<unknown> => null),
}));

vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    api: (...args: unknown[]) => fx.api(...args),
    useStore: () => ({
      state: fx.state,
      dispatch: (action: { type?: string; config?: Record<string, unknown> }) => {
        fx.dispatch(action);
        if (action?.type === "configStatus" && action.config) fx.state = { ...fx.state, config: action.config };
      },
      flushBotPatches: fx.flush,
    }),
  };
});
vi.mock("./own/OwnModelProviders", () => ({ OwnModelProviders: () => "OWN MODEL PROVIDERS" }));
vi.mock("./keys/KeysPage", () => ({ KeysPage: () => "OTHER KEYS" }));
vi.mock("./keys/MengBotAccountCard", () => ({ MengBotAccountCard: () => "ACCOUNT CARD" }));
vi.mock("./keys/AggregateQuotaCard", () => ({ AggregateQuotaCard: () => "QUOTA CARD" }));
vi.mock("./ImageModelSettings", () => ({ ImageModelSettings: () => "IMAGE CONFIG" }));
vi.mock("./VideoModelSettings", () => ({ VideoModelSettings: () => "VIDEO CONFIG" }));
vi.mock("./DecisionModelSettings", () => ({ DecisionModelSettings: () => "DECIDER CONFIG" }));
vi.mock("./LiveProviderSettings", () => ({ LiveProviderSettings: () => "LIVE CONFIG" }));

const { AiSettingsPage } = await import("./AiSettingsPage");

let host: HTMLDivElement;
let root: Root;

const aiPatch = (extra: Record<string, unknown> = {}) => ({
  takeover: true, forceTakeover: false, migrationVersion: 1, revision: 3,
  caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [], ...extra,
});

function baseConfig(overrides: Record<string, unknown> = {}) {
  return {
    mengbotAccount: { connected: true, email: "owner@example.test" },
    ai: { takeover: true, forceTakeover: false, migrationVersion: 1, revision: 3, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [] },
    // Nothing here is configured, so no own picture/video/call model counts as available.
    imageGen: { enabled: true, provider: "openai" },
    videoGen: { enabled: true },
    ...overrides,
  };
}

function render(config = baseConfig(), shelf: unknown = catalog, extraInstances: unknown[] = []) {
  fx.state = { config, instances: [...instances(), ...extraInstances], bots: bots(), selectedId: "b1" };
  fx.api.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
    if (url === "/api/aggregate/usage") return Promise.resolve(usage());
    if (url === "/api/ai-models") return Promise.resolve(shelf);
    if (url === "/api/config" && init?.method === "PUT") {
      const body = JSON.parse(init.body ?? "{}") as { ai?: Record<string, unknown> };
      if (body.ai) fx.writes.push(body.ai);
      return Promise.resolve({ ...fx.state.config, ai: { ...(fx.state.config.ai as object), ...body.ai } });
    }
    if (url === "/api/config") return Promise.resolve(fx.state.config);
    return Promise.resolve({});
  });
  flushSync(() => root.render(createElement(AiSettingsPage)));
}

const text = () => host.textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((element) => element.textContent?.includes(label));
const tick = async () => { await Promise.resolve(); await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); };
const flush = async () => { flushSync(() => {}); await tick(); flushSync(() => {}); };
// The page's own state only settles once the gateway answer is in; every test starts there.
const ready = async () => { await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin")); };
const openMengbotDetail = async () => {
  flushSync(() => button("MengBot aggregate models")!.click());
  await flush();
};
const openCapability = async (label: string) => {
  flushSync(() => button(label)!.click());
  await flush();
};
const openPicker = async (label: string) => {
  flushSync(() => host.querySelector<HTMLButtonElement>(`button[aria-label="${label} · How it is chosen"]`)!.click());
  await flush();
};
const option = (id: string) => host.querySelector<HTMLElement>(`[data-ai-option="${id}"]`);
const closedRow = (id: string) => host.querySelector<HTMLElement>(`[data-ai-model-closed="${id}"]`);

beforeEach(() => {
  setLocale("en");
  fx.dispatch.mockReset();
  fx.api.mockReset();
  fx.flush.mockReset();
  fx.flush.mockImplementation(async (_botId: string) => null);
  fx.writes = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("a capability picker under takeover", () => {
  it("names each source once in the group heading, and never repeats it on the row", async () => {
    render();
    await ready();
    await openMengbotDetail();
    await openPicker("Language & chat");
    const picker = host.querySelector('[role="listbox"]')!;
    expect(option("mb:mengbot-deepseek-flash")).toBeTruthy();
    expect(option("own:deepseek/deepseek-v4")).toBeTruthy();
    // Three sources, one heading each, in the order the card speaks about them.
    const sections = [...picker.querySelectorAll<HTMLElement>("[data-ai-option-section]")];
    expect(sections.map((section) => section.dataset.aiOptionSection)).toEqual(["mengbot", "subscription", "own"]);
    expect(sections[0]!.textContent).toContain("MengBot aggregate models");
    expect(sections[1]!.textContent).toContain("DeepSeek Harness subscription");
    expect(sections[2]!.textContent).toContain("Your own models");
    // The third group says how it is billed, once, beside its title.
    expect(sections[2]!.textContent).toContain("Usage-based");
    expect(sections[0]!.contains(option("mb:mengbot-deepseek-flash")!)).toBe(true);
    expect(sections[1]!.contains(option("own:deepseek/deepseek-v4")!)).toBe(true);
    expect(sections[2]!.contains(option("own:ownkey/gpt-4o")!)).toBe(true);
    // A row is a model and its price: the source is the heading's job, not the row's.
    const subscriptionRow = option("own:deepseek/deepseek-v4")!;
    expect(subscriptionRow.textContent).toContain("DeepSeek V4");
    expect(subscriptionRow.textContent).not.toContain("DeepSeek Harness subscription");
    expect(subscriptionRow.textContent).not.toContain("Your own models");
    expect(subscriptionRow.textContent).not.toContain("MengBot aggregate models");
  });

  it("runs the capability on the own model and leaves the other capabilities alone", async () => {
    render(baseConfig({ ai: aiPatch({ forceTakeover: true, revision: 4, assigned: { chat: "mb:mengbot-deepseek-flash", image: "mb:doubao-seedream-5-5-261028" } }) }));
    await ready();
    await openMengbotDetail();
    await openPicker("Language & chat");
    flushSync(() => option("own:deepseek/deepseek-v4")!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBeGreaterThan(0));
    const write = fx.writes[0]!;
    expect((write.caps as Record<string, unknown>).chat).toMatchObject({ mode: "fixed", modelId: "own:deepseek/deepseek-v4" });
    // The assignment for this capability is gone; the other capability keeps its own.
    expect(write.assigned).toEqual({ image: "mb:doubao-seedream-5-5-261028" });
    // The bot the person is looking at now runs the model they picked.
    // The bot the person is looking at now runs the model they picked (the save reaches it a tick later).
    await vi.waitFor(() => expect(fx.dispatch).toHaveBeenCalledWith({ type: "setModel", botId: "b1", updateBotDefault: true, selection: { instanceId: "deepseek", model: "deepseek-v4" } }));
  });
});

describe("handing the turns to the desktop app", () => {
  it("offers the app as a place to run only while hosting is on", async () => {
    render(baseConfig({ ai: aiPatch({ clientHosted: false }) }), catalog, [desktopInstance()]);
    await ready();
    await openMengbotDetail();
    await openPicker("Language & chat");
    const picker = host.querySelector('[role="listbox"]')!;
    expect(picker.querySelector('[data-ai-option-section="client"]')).toBeNull();
    expect(picker.textContent).not.toContain("Run in the desktop app");
    // Its models are still listed where they were: hosting is the only thing that changes the offer.
    expect(picker.querySelector('[data-ai-option="own:dshDesktop/deepseek-official/deepseek-v4-flash"]')).toBeTruthy();
  });

  it("adds one “run in the app” row at the top, and picking it pins the bot to the app", async () => {
    render(baseConfig({ ai: aiPatch({ clientHosted: true }) }), catalog, [desktopInstance()]);
    await ready();
    await openMengbotDetail();
    await openPicker("Language & chat");
    const picker = host.querySelector('[role="listbox"]')!;
    const sections = [...picker.querySelectorAll<HTMLElement>("[data-ai-option-section]")].map((section) => section.dataset.aiOptionSection);
    expect(sections).toEqual(["client", "mengbot", "subscription", "own"]);
    const row = picker.querySelector<HTMLElement>("[data-ai-option-client]")!;
    expect(row.textContent).toContain("DeepSeek Harness Desktop");
    expect(row.textContent).toContain("the app decides the model");
    // No price is invented for a turn the app decides the model of.
    expect(row.textContent).not.toContain("Usage-based");
    // The app’s own model row is not offered beside it: one row per choice.
    expect(picker.querySelector('[data-ai-option="own:dshDesktop/deepseek-official/deepseek-v4-flash"]')).toBeNull();
    flushSync(() => row.click());
    await vi.waitFor(() => expect(fx.writes.length).toBeGreaterThan(0));
    expect((fx.writes[0]!.caps as Record<string, unknown>).chat)
      .toMatchObject({ mode: "fixed", modelId: "own:dshDesktop/deepseek-official/deepseek-v4-flash" });
    // And the bot the person is looking at now runs inside the app, which is what the chat marker reads.
    await vi.waitFor(() => expect(fx.dispatch).toHaveBeenCalledWith({
      type: "setModel", botId: "b1", updateBotDefault: true,
      selection: { instanceId: "dshDesktop", model: "deepseek-official/deepseek-v4-flash" },
    }));
  });

  it("keeps the picker when hosting is on: it does not hide the model list", async () => {
    render(baseConfig({ ai: aiPatch({ clientHosted: true }) }), catalog, [desktopInstance()]);
    await ready();
    await openMengbotDetail();
    await openPicker("Language & chat");
    const picker = host.querySelector('[role="listbox"]')!;
    expect(option("mb:mengbot-deepseek-flash")).toBeTruthy();
    expect(option("own:deepseek/deepseek-v4")).toBeTruthy();
    expect(picker.textContent).toContain("Run in the desktop app");
  });
});

describe("a capability whose pinned model is off", () => {
  it("repairs the stale picture pin to Automatic (recommended) with a usable aggregate model", async () => {
    render(baseConfig({ ai: aiPatch({ revision: 5, caps: { image: { mode: "fixed", modelId: "own:gpt-image-2" } } }) }));
    await ready();
    // The old pinned GPT Image 2 is not usable, while three aggregate picture models are: the row must
    // fall back to Automatic (recommended) instead of showing the dead pin as the selected model.
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect(fx.writes[0]).toMatchObject({ takeover: true, caps: { image: { mode: "auto" } } });
    await vi.waitFor(() => expect(text()).toContain("Pictures Automatic (recommended)"));
    expect(text()).not.toContain("The model you picked is unavailable");
    expect(text()).not.toContain("GPT Image 2");
    // The chosen automatic model is one of the usable aggregate picture models, and the warning/undo
    // affordance for a stale pin is gone.
    expect(text()).toContain("Seedream 5.5 (MengBot aggregate)");
    await openCapability("Pictures");
    expect(host.querySelector("[data-ai-switch-model]")).toBeNull();
  });

  it("still says no model available when the capability has nothing at all", async () => {
    const empty = { ...catalog, capabilities: { ...catalog.capabilities, image: [] } };
    render(baseConfig({ ai: aiPatch({ revision: 6, caps: { image: { mode: "fixed", modelId: "own:gpt-image-2" } } }) }), empty);
    await ready();
    expect(text()).toContain("No model available");
    expect(text()).not.toContain("The model you picked is unavailable");
  });
});

describe("what a picker may offer", () => {
  it("keeps a model whose upstream is not open out of the choices, under a folded group", async () => {
    render();
    await ready();
    await openMengbotDetail();
    await openPicker("Video");
    const picker = host.querySelector('[role="listbox"]')!;
    expect(option("mb:doubao-seedance-2-5")).toBeNull();
    const group = picker.querySelector<HTMLElement>("[data-ai-unavailable-group]")!;
    expect(group.textContent).toContain("Not open yet (1)");
    // Folded by default; opening it shows the row greyed with the gateway's reason.
    expect(closedRow("mb:doubao-seedance-2-5")).toBeNull();
    flushSync(() => group.click());
    expect(closedRow("mb:doubao-seedance-2-5")?.textContent).toContain("上游未开通");
  });

  it("does not list an own model whose provider was never set up", async () => {
    render(baseConfig({ ai: aiPatch({ caps: { video: { mode: "fixed", modelId: "mb:seedance-1-0-pro" } } }) }));
    await ready();
    await openMengbotDetail();
    await openPicker("Video");
    expect(option("own:veo-3")).toBeNull();
    expect(host.querySelector('[role="listbox"]')!.textContent).not.toContain("Veo 3");
    // The provider-level “set up” affordance is still one click away on the capability page.
    flushSync(() => button("Back to AI")!.click());
    await flush();
    await openCapability("Video");
    expect(host.querySelector('[data-ai-configure="own:veo-3"]')).toBeTruthy();
  });
});

describe("apply the picked model to every bot", () => {
  it("confirms, writes every bot, and reports what changed", async () => {
    fx.flush.mockImplementation(async (botId: string) => ({ id: botId, modelSelection: { instanceId: "mengbotAccount", model: "mengbot-deepseek-flash" } }));
    render(baseConfig({ ai: aiPatch({ revision: 7, caps: { chat: { mode: "fixed", modelId: "mb:mengbot-deepseek-flash" } } }) }));
    await ready();
    await openCapability("Language & chat");
    const applyButton = host.querySelector<HTMLButtonElement>("[data-ai-apply-all-bots]")!;
    expect(applyButton.disabled).toBe(false);
    expect(host.querySelector("[data-ai-apply-all]")?.textContent).toContain("Replaces the current model on all 2 bots.");
    flushSync(() => applyButton.click());
    await flush();
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Apply this model to every bot?");
    // Nothing is written before the person confirms.
    expect(fx.dispatch).not.toHaveBeenCalled();
    flushSync(() => dialog.querySelector<HTMLElement>("[data-ai-apply-all-confirm]")!.click());
    await vi.waitFor(() => expect(fx.dispatch).toHaveBeenCalledTimes(2));
    for (const botId of ["b1", "b2"]) {
      expect(fx.dispatch).toHaveBeenCalledWith({ type: "setModel", botId, selection: { instanceId: "mengbotAccount", model: "mengbot-deepseek-flash" } });
    }
    expect(fx.flush.mock.calls.map(([botId]) => botId)).toEqual(["b1", "b2"]);
    await vi.waitFor(() => expect(text()).toContain("is now the model of 2 bots"));
    expect(text()).toContain("Switch a bot back in its model picker to undo it.");
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it("reports a save that did not land instead of pretending it worked", async () => {
    fx.flush.mockImplementation(async () => { throw new Error("The model could not be saved"); });
    render(baseConfig({ ai: aiPatch({ revision: 8, caps: { chat: { mode: "fixed", modelId: "mb:mengbot-deepseek-flash" } } }) }));
    await ready();
    await openCapability("Language & chat");
    flushSync(() => host.querySelector<HTMLElement>("[data-ai-apply-all-bots]")!.click());
    await flush();
    flushSync(() => host.querySelector<HTMLElement>("[data-ai-apply-all-confirm]")!.click());
    await vi.waitFor(() => expect(text()).toContain("The model was not applied to every bot"));
  });

  it("is not offered for an automatic capability", async () => {
    render(baseConfig({ ai: aiPatch({ revision: 9 }) }));
    await ready();
    await openCapability("Language & chat");
    expect(host.querySelector("[data-ai-apply-all]")).toBeNull();
  });
});
