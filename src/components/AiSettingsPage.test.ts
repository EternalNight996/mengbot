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
  caps: { chat: true, decision: caps.judge ?? false, image: caps.image ?? false, video: caps.video ?? false, tts: caps.tts ?? false, asr: caps.asr ?? false, realtime: caps.call ?? false },
  unavailable: [], dreamcoin: 120, cny: 12, period: null, usageByCapability: null, failure: null,
});

const catalog = {
  origin: "aggregate" as const,
  capabilities: {
    image: [{ id: "mb:image-fast", model: "image-fast", label: "Fast Image", provider: "MengBot", operation: "image" as const }],
    video: [{ id: "mb:video-one", model: "video-one", label: "Video One", provider: "MengBot", operation: "video" as const }],
    call: [{ id: "mb:live-one", model: "live-one", label: "Live One", provider: "MengBot", operation: "call" as const }],
    chat: [],
    tts: [{ id: "mb:minimax-speech-2.8-hd", model: "minimax-speech-2.8-hd", label: "MiniMax Speech 2.8 HD", provider: "MengBot", operation: "tts" as const }],
    asr: [{ id: "mb:wand-asr-v1", model: "wand-asr-v1", label: "Wand ASR v1", provider: "MengBot", operation: "asr" as const }],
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

function render(config = baseConfig(), caps: Record<string, boolean> = { image: true, video: true, call: true, tts: true, asr: true, judge: true }) {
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
    render(baseConfig({ ai: { takeover: true, migrationVersion: 1, revision: 3, caps: {} } }), { image: false, video: false, call: false, tts: false, asr: false, judge: false });
    await vi.waitFor(() => expect(text()).toContain("No MengBot model is available right now"));
    flushSync(() => button("Apply all now")!.click());
    await vi.waitFor(() => expect(text()).toContain("Connect MengBot or top up"));
    // The zero guard may turn takeover off once on its own; it must never write capability choices.
    expect(fx.writes.some((write) => write.caps !== undefined)).toBe(false);
  });

  it("sets only the usable capabilities and names the skipped ones", async () => {
    render(baseConfig(), { image: true, video: false, call: false, tts: false, asr: false, judge: false });
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    flushSync(() => button("Apply all now")!.click());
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
  it("shows the three effective speech routes in the read-aloud capability details without the old self-configured-only wording", async () => {
    const { resetSpeechRoutingCacheForTests } = await import("@/lib/speech-routing");
    resetSpeechRoutingCacheForTests();
    const routing = {
      tts: { capability: "tts", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech", voice: "female-shaonv", voices: [{ id: "female-shaonv", label: "少女音" }], price: "¥0.10/千字" },
      asr: { capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "wand-asr-v1", modelLabel: "Wand ASR", price: "¥0.02/分钟" },
      call: { capability: "realtime", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "doubao-seed-duplex-1.2.6.1", modelLabel: "Seeduplex", price: "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额" },
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/speech/routing"
      ? new Response(JSON.stringify(routing), { status: 200, headers: { "content-type": "application/json" } })
      : new Response("{}", { status: 404, headers: { "content-type": "application/json" } })));
    try {
      render(baseConfig({
        tts: { configured: true, ready: true, provider: "mengbot", source: "mb", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", voice: "female-shaonv" },
        transcribe: { provider: "mengbot", configured: true, ready: true, source: "mb", platformLabel: "MengBot 聚合", model: "wand-asr-v1" },
      }));
      await vi.waitFor(() => expect(text()).toContain("MengBot aggregate models"));
      flushSync(() => button("Read aloud / speech synthesis")!.click());
      await vi.waitFor(() => expect(text()).toContain("Effective speech routing"));
      expect(host.querySelector("[data-ai-speech-routing=tts]")).not.toBeNull();
      await vi.waitFor(() => expect(host.querySelector("[data-speech-routing]")?.getAttribute("data-speech-routing-live")).toBe("true"));
      expect(text()).toContain("minimax-speech-2.8-hd");
      expect(text()).toContain("wand-asr-v1");
      expect(text()).toContain("doubao-seed-duplex-1.2.6.1");
      expect(text()).toContain("官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额");
      expect(text()).toContain("Read aloud / Speech synthesis");
      expect(text()).toContain("Voice input / Transcription");
      expect(text()).toContain("Realtime call");
      expect(text()).toContain("no separate API key is needed");
      expect(text()).not.toContain("Speech uses the provider keys under your own models");
      expect(button("Set up a speech provider")).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
      resetSpeechRoutingCacheForTests();
    }
  });
  it("keeps a self-configured read-aloud model connected and selectable while MengBot is the active route, pinning tts only", async () => {
    const { resetSpeechRoutingCacheForTests } = await import("@/lib/speech-routing");
    resetSpeechRoutingCacheForTests();
    const routing = {
      tts: { capability: "tts", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech", voice: "female-shaonv", voices: [{ id: "female-shaonv", label: "少女音" }], price: "¥0.10/千字", ownAvailable: true, ownOptions: [{ id: "own:fish-audio", provider: "fish", label: "Fish Audio", model: "fish-audio", ready: true }] },
      asr: { capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "wand-asr-v1", modelLabel: "Wand ASR", price: "¥0.02/分钟", ownAvailable: false, ownOptions: [] },
      call: { capability: "realtime", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "doubao-seed-duplex-1.2.6.1", modelLabel: "Seeduplex", price: "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额" },
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/speech/routing"
      ? new Response(JSON.stringify(routing), { status: 200, headers: { "content-type": "application/json" } })
      : new Response("{}", { status: 404, headers: { "content-type": "application/json" } })));
    try {
      render(baseConfig({
        tts: { configured: true, ready: true, provider: "mengbot", source: "mb", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", voice: "female-shaonv" },
        transcribe: { provider: "mengbot", configured: true, ready: true, source: "mb", platformLabel: "MengBot 聚合", model: "wand-asr-v1" },
      }));
      flushSync(() => button("Read aloud / speech synthesis")!.click());
      await vi.waitFor(() => expect(host.querySelector("[data-speech-routing]")?.getAttribute("data-speech-routing-live")).toBe("true"));
      await vi.waitFor(() => expect(host.querySelector('[data-ai-mode="fixed"]')).not.toBeNull());
      flushSync(() => host.querySelector<HTMLButtonElement>('[data-ai-mode="fixed"]')!.click());
      await vi.waitFor(() => expect(fx.writes.length).toBe(1));
      fx.writes = [];
      await vi.waitFor(() => expect(host.querySelector('button[data-ai-model="own:fish-audio"]')).not.toBeNull());
      const fish = host.querySelector<HTMLButtonElement>('button[data-ai-model="own:fish-audio"]')!;
      expect(fish.textContent).toContain("Fish Audio");
      expect(host.querySelector('[data-ai-model="own:elevenlabs"]')?.tagName).not.toBe("BUTTON");
      flushSync(() => fish.click());
      await vi.waitFor(() => expect(fx.writes.length).toBe(1));
      expect(fx.writes[0]).toMatchObject({ caps: { tts: { mode: "fixed", modelId: "own:fish-audio" } } });
      expect((fx.writes[0]!.caps as Record<string, unknown>).voice).toBeUndefined();
      expect((fx.writes[0]!.caps as Record<string, unknown>).asr).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
      resetSpeechRoutingCacheForTests();
    }
  });

  it("shows read-aloud and voice-input as two independent capability cards instead of one merged Speech card", async () => {
    render();
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    await vi.waitFor(() => expect(text()).toContain("MiniMax Speech 2.8 HD"));
    await vi.waitFor(() => expect(text()).toContain("Wand ASR v1"));
    const cards = [...host.querySelectorAll<HTMLElement>("[data-ai-card]")];
    const tts = cards.find((card) => card.querySelector(":scope > button")?.textContent?.startsWith("Read aloud / speech synthesis"));
    const asr = cards.find((card) => card.querySelector(":scope > button")?.textContent?.startsWith("Voice input / transcription"));
    expect(tts).not.toBeUndefined();
    expect(asr).not.toBeUndefined();
    expect(tts).not.toBe(asr);
    expect(tts!.textContent).toContain("MiniMax Speech 2.8 HD");
    expect(asr!.textContent).toContain("Wand ASR v1");
    expect(tts!.querySelector("svg")?.getAttribute("class")).toMatch(/volume-2/i);
    expect(asr!.querySelector("svg")?.getAttribute("class")).toMatch(/mic/i);
    expect(cards.some((card) => card.querySelector(":scope > button")?.textContent?.startsWith("Speech"))).toBe(false);
  });

  it("pins only caps.tts from the read-aloud card and leaves a fixed ASR choice untouched", async () => {
    const asrPin = { mode: "fixed" as const, modelId: "mb:wand-asr-v1", updatedAt: 11 };
    render(baseConfig({ ai: { takeover: false, migrationVersion: 1, revision: 3, caps: { asr: asrPin } } }));
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    flushSync(() => button("Read aloud / speech synthesis")!.click());
    await vi.waitFor(() => expect(host.querySelector('[data-ai-mode="fixed"]')).not.toBeNull());
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-ai-mode="fixed"]')!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    const caps = fx.writes[0]!.caps as Record<string, unknown>;
    expect(caps.tts).toEqual({ mode: "fixed", modelId: "mb:minimax-speech-2.8-hd", updatedAt: expect.any(Number) });
    expect(caps.asr).toEqual(asrPin);
    expect(caps).not.toHaveProperty("voice");
  });

  it("pins only caps.asr from the voice-input card and leaves a fixed TTS choice untouched", async () => {
    const ttsPin = { mode: "fixed" as const, modelId: "mb:minimax-speech-2.8-hd", updatedAt: 12 };
    render(baseConfig({ ai: { takeover: false, migrationVersion: 1, revision: 3, caps: { tts: ttsPin } } }));
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    expect(text()).toContain("Pin one model");
    flushSync(() => button("Voice input / transcription")!.click());
    await vi.waitFor(() => expect(host.querySelector('[data-ai-mode="fixed"]')).not.toBeNull());
    // The independent ASR card starts from its own automatic state even while TTS is pinned.
    expect(host.querySelector('[data-ai-mode="auto"]')?.className).toContain("border-accent/50");
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-ai-mode="fixed"]')!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    const caps = fx.writes[0]!.caps as Record<string, unknown>;
    expect(caps.asr).toEqual({ mode: "fixed", modelId: "mb:wand-asr-v1", updatedAt: expect.any(Number) });
    expect(caps.tts).toEqual(ttsPin);
    expect(caps).not.toHaveProperty("voice");
  });

  it("reads legacy caps.voice as TTS only: ASR stays automatic and can be chosen without rewriting TTS or sending voice", async () => {
    render(baseConfig({ ai: { takeover: false, migrationVersion: 1, revision: 3, caps: { voice: { mode: "fixed", modelId: "mb:minimax-speech-2.8-hd", updatedAt: 5 } } } }));
    await vi.waitFor(() => expect(text()).toContain("Balance 120 dreamcoin"));
    const cards = [...host.querySelectorAll<HTMLElement>("[data-ai-card]")];
    const card = (label: string) => cards.find((entry) => entry.querySelector(":scope > button")?.textContent?.startsWith(label))!;
    const tts = card("Read aloud / speech synthesis");
    const asr = card("Voice input / transcription");
    expect(tts.textContent).toContain("MiniMax Speech 2.8 HD");
    expect(tts.querySelector("[data-ai-badge]")?.getAttribute("data-ai-badge")).toBe("fixed");
    expect(asr.textContent).toContain("Wand ASR v1");
    expect(asr.querySelector("[data-ai-badge]")?.getAttribute("data-ai-badge")).toBe("auto");
    expect(asr.textContent).not.toContain("MiniMax");
    flushSync(() => button("Voice input / transcription")!.click());
    await vi.waitFor(() => expect(host.querySelector('[data-ai-mode="fixed"]')).not.toBeNull());
    expect(host.querySelector('[data-ai-mode="auto"]')?.className).toContain("border-accent/50");
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-ai-mode="fixed"]')!.click());
    await vi.waitFor(() => expect(fx.writes.length).toBe(1));
    const caps = fx.writes[0]!.caps as Record<string, unknown>;
    expect(caps.tts).toEqual({ mode: "fixed", modelId: "mb:minimax-speech-2.8-hd", updatedAt: 5 });
    expect(caps.asr).toEqual({ mode: "fixed", modelId: "mb:wand-asr-v1", updatedAt: expect.any(Number) });
    expect(caps).not.toHaveProperty("voice");
  });
});
