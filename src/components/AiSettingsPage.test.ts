// @vitest-environment happy-dom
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
    useStore: () => ({
      state: { config: fx.config, instances: [], bots: [], selectedId: "" },
      dispatch: (action: { type?: string; config?: Record<string, unknown> }) => {
        fx.dispatch(action);
        if (action?.type === "configStatus" && action.config) fx.config = action.config;
      },
      flushBotPatches: async () => null,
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

const usage = (caps: Record<string, boolean>) => ({
  configured: true, source: "account", gateway: "gw.example", model: null, plan: "Pro", activeUntil: null,
  caps: { chat: true, decision: caps.judge ?? false, image: caps.image ?? false, video: caps.video ?? false, tts: caps.voice ?? false, asr: caps.voice ?? false, realtime: caps.call ?? false },
  unavailable: [], dreamcoin: 120, cny: 12, period: null, usageByCapability: null, failure: null,
});

const catalog = {
  origin: "aggregate" as const,
  capabilities: {
    image: [{ id: "mb:image-fast", model: "image-fast", label: "Fast Image", provider: "MengBot", operation: "image" as const }],
    video: [{ id: "mb:video-one", model: "video-one", label: "Video One", provider: "MengBot", operation: "video" as const }],
    call: [{ id: "mb:live-one", model: "live-one", label: "Live One", provider: "MengBot", operation: "call" as const }],
    voice: { tts: [{ id: "mb:tts-one", model: "tts-one", label: "TTS One", provider: "MengBot", operation: "tts" as const }], asr: [] },
    judge: [{ id: "mb:judge-one", model: "judge-one", label: "Judge One", provider: "MengBot", operation: "judge" as const }],
  },
  recent: [],
};

function baseConfig(overrides: Record<string, unknown> = {}) {
  return {
    mengbotAccount: { connected: true, email: "owner@example.test" },
    ai: { takeover: false, migrationVersion: 1, revision: 3, caps: {} },
    imageGen: { enabled: true, chat: true, provider: "openai" },
    videoGen: { enabled: true },
    ...overrides,
  };
}

function render(config = baseConfig(), caps: Record<string, boolean> = { image: true, video: true, call: true, voice: true, judge: true }) {
  fx.config = config;
  fx.api.mockImplementation((url: string, init?: { method?: string; body?: string }) => {
    if (url === "/api/aggregate/usage") return Promise.resolve(usage(caps));
    if (url === "/api/ai-models") return Promise.resolve(catalog);
    if (url === "/api/config" && (!init || !init.method)) return Promise.resolve(fx.config);
    if (url === "/api/config" && init?.method === "PUT") {
      const body = JSON.parse(init.body ?? "{}");
      fx.writes.push(body.ai);
      return Promise.resolve({ ...fx.config, ai: body.ai });
    }
    if (url === "/api/ai-settings/migrate") return Promise.resolve({});
    if (url === "/api/ai-settings/restore") return Promise.resolve({});
    return Promise.resolve({});
  });
  flushSync(() => root.render(createElement(AiSettingsPage)));
}

const text = () => host.textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((element) => element.textContent?.includes(label));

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
});

describe("the AI settings page", () => {
  it("shows the one page: sources, five capabilities, extensions", async () => {
    render();
    await vi.waitFor(() => expect(text()).toContain("MengBot aggregate models"));
    expect(text()).toContain("Your own models");
    expect(text()).toContain("Capabilities");
    expect(text()).toContain("Apps and tools");
    expect(host.querySelector("[data-ai-advanced]")).toBeNull();
  });

  it("turns takeover on with the current revision", async () => {
    render();
    await vi.waitFor(() => expect(text()).toContain("MengBot aggregate models"));
    flushSync(() => host.querySelector<HTMLElement>("[data-ai-takeover]")!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect(fx.writes[0]).toMatchObject({ takeover: true, revision: 3 });
  });

  it("refuses all-default when no aggregate capability is usable", async () => {
    render(baseConfig({ ai: { takeover: true, migrationVersion: 1, revision: 3, caps: {} } }), { image: false, video: false, call: false, voice: false, judge: false });
    await vi.waitFor(() => expect(text()).toContain("No MengBot model is available right now"));
    flushSync(() => button("Use MengBot for all five")!.click());
    await vi.waitFor(() => expect(text()).toContain("Connect MengBot or top up"));
    // The zero guard may turn takeover off once on its own; it must never write capability choices.
    expect(fx.writes.some((write) => write.caps !== undefined)).toBe(false);
  });

  it("sets only the usable capabilities and names the skipped ones", async () => {
    render(baseConfig(), { image: true, video: false, call: false, voice: false, judge: false });
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    flushSync(() => button("Use MengBot for all five")!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect((fx.writes[0]!.caps as Record<string, { mode: string }>).image).toEqual({ mode: "auto" });
    expect((fx.writes[0]!.caps as Record<string, { mode: string }>).video).toBeUndefined();
  });

  it("never prints an unavailable pinned model name: it repairs that capability to Automatic", async () => {
    render(baseConfig({ ai: { takeover: false, migrationVersion: 1, revision: 3, caps: { image: { mode: "fixed", modelId: "own:gpt-image-2" } } } }));
    await vi.waitFor(() => expect(text()).toContain("Pictures Automatic (recommended)"));
    expect(text()).toContain("Fast Image (MengBot aggregate)");
    expect(text()).not.toContain("GPT Image 2");
    expect(text()).not.toContain("The model you picked is unavailable");
    expect(text()).not.toContain("That fixed model is not available right now.");
  });

  it("shows the aggregate model takeover assigned, as the app's own pick", async () => {
    render(baseConfig({ ai: { takeover: true, migrationVersion: 1, revision: 3, caps: {}, assigned: { image: "mb:image-fast" } } }));
    await vi.waitFor(() => expect(text()).toContain("Fast Image (MengBot aggregate)"));
    // The pill above the cards says the same thing: this row is automatic, not pinned.
    expect(text()).toContain("Pictures Automatic (recommended)");
  });

  it("shows an unavailable fixed model as Automatic (recommended) again by repairing the stale pin", async () => {
    render(baseConfig({ ai: { takeover: false, migrationVersion: 1, revision: 3, caps: { image: { mode: "fixed", modelId: "own:gpt-image-2" } } } }));
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    expect((fx.writes[0]!.caps as Record<string, { mode: string }>).image).toEqual({ mode: "auto" });
    // Once the repair lands the picture row is automatic and names the usable aggregate model, never GPT Image 2.
    await vi.waitFor(() => expect(text()).toContain("Pictures Automatic (recommended)"));
    expect(text()).not.toContain("The pinned model is unavailable");
    expect(text()).not.toContain("GPT Image 2");
    // Opening the picture picker shows the recommended automatic choice, not the dead pin.
    flushSync(() => button("Pictures")!.click());
    await vi.waitFor(() => expect(text()).toContain("Fast Image"));
    expect(host.querySelector('[role="listbox"]')).toBeNull();
    expect(text()).not.toContain("The pinned model is unavailable");
  });

  it("explains a second restore instead of pretending it worked", async () => {
    render(baseConfig({ ai: { takeover: false, migrationVersion: 1, revision: 3, caps: {}, backupFile: "config.json.ai-migration-20260101-000000.bak" } }));
    await vi.waitFor(() => expect(text()).toContain("MengBot aggregate models"));
    fx.api.mockImplementation((url: string) => {
      if (url === "/api/ai-settings/restore") return Promise.reject(new Error("This workspace has already been restored once."));
      return Promise.resolve(fx.config);
    });
    flushSync(() => button("Your own models")!.click());
    await vi.waitFor(() => expect(text()).toContain("Restore old config"));
    flushSync(() => button("Restore old config")!.click());
    await vi.waitFor(() => expect(text()).toContain("already been restored once"));
  });
});
