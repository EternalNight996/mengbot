import { afterEach, describe, expect, it } from "vitest";

import type { AppConfig } from "./config.ts";
import { aggregateUsableCapabilityCount, forcedChatSelection, ownChatModels, recentAiSelections, resolveAiModel, setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { VENDOR_BUNDLES, type VendorBundle } from "./model-catalog/capability-bundles.ts";

function aggregateCatalog(): VendorBundle[] {
  return [{
    id: "mengbot", name: "MengBot", keyUrl: "", docsUrl: "",
    capabilities: {
      chat: { baseUrl: "https://gw.example/v1", model: "chat", auth: "bearer" },
      image: { baseUrl: "https://gw.example/v1", model: "image-default", auth: "bearer", tiers: [{ id: "fast", label: "Fast Image", model: "image-fast", points: 1 }] },
      video: { baseUrl: "https://gw.example/v1", model: "video-one", auth: "bearer", protocol: "openai-video" },
      tts: { baseUrl: "https://gw.example/v1", model: "tts-one", auth: "bearer" },
      asr: { baseUrl: "https://gw.example/v1", model: "asr-one", auth: "bearer" },
      realtime: { baseUrl: "wss://gw.example/v1/realtime", model: "live-one", auth: "bearer" },
      decision: { baseUrl: "https://gw.example/v1", model: "judge-one", auth: "bearer" },
    },
  }, ...VENDOR_BUNDLES];
}

const cfg = {
  mengbotAccount: { connected: true, token: "mb-test", baseUrl: "https://gw.example/v1" },
  ai: { takeover: true, caps: {} },
  imageGen: { provider: "openai", key: "sk-image", enabled: true, chat: true },
  videoGen: { enabled: true, baseUrl: "https://video.example/v1", model: "video-own", apiKey: "sk-video" },
  tts: { provider: "elevenlabs", key: "sk-tts", voice: "alloy" },
  transcribe: { provider: "openai-compatible", baseUrl: "https://asr.example/v1", key: "sk-asr", model: "asr-own" },
  live: { provider: "openai", key: "sk-live", voice: "sol" },
  decider: { enabled: true, provider: "openrouter", openrouterKey: "sk-decider", openrouterModel: "judge-own", jobs: { roomRouting: true } },
} as unknown as AppConfig;

afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

describe("the one AI model resolver", () => {
  it("reads the aggregate's five capabilities and no more", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    expect(aggregateUsableCapabilityCount()).toBe(5);
  });

  it.each([
    ["image", "image", "image-fast"],
    ["video", "video", "video-one"],
    ["call", "call", "live-one"],
    ["voice", "tts", "tts-one"],
    ["voice", "asr", "asr-one"],
    ["judge", "judge", "judge-one"],
  ] as const)("takeover on sends %s/%s to the aggregate model", (capability, operation, model) => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel(cfg, capability, operation);
    expect(result).toMatchObject({ ok: true, source: "mb", model });
  });

  it.each([
    ["image", "image", "mb:image-fast", "image-fast"],
    ["video", "video", "mb:video-one", "video-one"],
    ["call", "call", "mb:live-one", "live-one"],
    ["voice", "tts", "mb:tts-one", "tts-one"],
    ["judge", "judge", "mb:judge-one", "judge-one"],
  ] as const)("a fixed %s model wins over takeover", (capability, operation, fixedId, model) => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel({ ...cfg, ai: { takeover: true, caps: { [capability]: { mode: "fixed", modelId: fixedId } } } } as AppConfig, capability, operation);
    expect(result).toMatchObject({ ok: true, source: "mb", model });
  });

  it("a fixed model that is unavailable is an error, never a silent substitution", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel({ ...cfg, imageGen: { provider: "openai" }, ai: { takeover: true, caps: { image: { mode: "fixed", modelId: "own:gpt-image-2" } } } } as AppConfig, "image", "image");
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ code: "unavailable", reason: "fixed-unavailable" });
  });

  it("takeover off ignores the aggregate and uses the own provider", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel({ ...cfg, ai: { takeover: false, caps: {} } } as AppConfig, "image", "image");
    expect(result).toMatchObject({ ok: true, source: "own", provider: "openai", model: "gpt-image-2" });
  });

  it("a call uses the gateway's published realtime model even while chat takeover is off", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel({ ...cfg, ai: { takeover: false, caps: {} } } as AppConfig, "call", "call");
    expect(result).toMatchObject({ ok: true, source: "mb", model: "live-one" });
  });

  it("a call the person explicitly disabled is not sent to the aggregate", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel({ ...cfg, ai: { takeover: false, caps: {}, disabled: ["call"] } } as AppConfig, "call", "call");
    expect(result).not.toMatchObject({ source: "mb" });
  });

  it("takeover on falls back to own and records the fallback when the aggregate is not connected", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel({ ...cfg, mengbotAccount: undefined, openaiCompat: undefined } as AppConfig, "image", "image");
    expect(result).toMatchObject({ ok: true, source: "own" });
    expect(recentAiSelections(3)[0]).toMatchObject({ source: "own", capability: "image" });
  });

  it("a fixed TTS model never transcribes", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel({ ...cfg, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "own:elevenlabs" } } } } as AppConfig, "voice", "asr");
    expect(result).toMatchObject({ ok: true, source: "own", provider: "openai-compatible" });
  });
});

describe("a chat model pinned to the person's own instance", () => {
  const ownInstance = (over: Record<string, unknown> = {}) => ({
    driver: "openai-compat", access: "api", enabled: true, displayName: "我的 vLLM",
    config: { baseUrl: "http://127.0.0.1:8000/v1", model: "qwen3-32b" },
    ...over,
  });
  const withOwn = (over: Record<string, unknown> = {}, choice?: { mode: "fixed"; modelId: string }) => ({
    ...cfg,
    instances: {
      ...(cfg as unknown as { instances?: Record<string, unknown> }).instances,
      mengbotAccount: { driver: "openai-compat", access: "api", enabled: true, displayName: "MengBot 账号", config: { baseUrl: "https://gw.example/v1" } },
      mine: ownInstance(over),
    },
    ai: { ...cfg.ai, forceTakeover: true, caps: choice ? { chat: choice } : {} },
  }) as unknown as AppConfig;

  afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

  it("is listed with the instance's own name, and only when the instance may run it", () => {
    const list = ownChatModels(withOwn());
    expect(list).toEqual([{ id: "own:mine/qwen3-32b", model: "qwen3-32b", label: "我的 vLLM · qwen3-32b", instanceId: "mine" }]);
    expect(ownChatModels(withOwn({ enabled: false }))).toEqual([]);
    expect(ownChatModels(withOwn({ hidden: true }))).toEqual([]);
    expect(ownChatModels(withOwn({ access: "cli" }))).toEqual([]);
    expect(ownChatModels(withOwn({ config: { baseUrl: "http://127.0.0.1:8000/v1" } }))).toEqual([]);
  });

  it("wins over the aggregate while forced takeover is on, so that turn never reaches the gateway", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const pinned = withOwn({}, { mode: "fixed", modelId: "own:mine/qwen3-32b" });
    expect(forcedChatSelection(pinned)).toEqual({ instanceId: "mine", model: "qwen3-32b" });
    // The same config without the pin still takes the aggregate model.
    expect(forcedChatSelection(withOwn())).toMatchObject({ instanceId: "mengbotAccount" });
  });

  it("falls back to the aggregate when the pinned instance is gone, off, or no longer offers that model", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const pin = { mode: "fixed" as const, modelId: "own:mine/qwen3-32b" };
    for (const broken of [withOwn({ enabled: false }, pin), withOwn({ config: { model: "other-model" } }, pin)]) {
      expect(forcedChatSelection(broken)).toMatchObject({ instanceId: "mengbotAccount" });
    }
    const base = withOwn({}, pin) as unknown as { instances: Record<string, unknown> } & AppConfig;
    const { mine: _dropped, ...rest } = base.instances;
    expect(forcedChatSelection({ ...base, instances: rest } as unknown as AppConfig)).toMatchObject({ instanceId: "mengbotAccount" });
  });
});
