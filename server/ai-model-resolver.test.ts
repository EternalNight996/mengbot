import { afterEach, describe, expect, it } from "vitest";

import type { AppConfig } from "./config.ts";
import { aggregateUsableCapabilityCount, recentAiSelections, resolveAiModel, setAiCatalogForTesting } from "./ai-model-resolver.ts";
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
