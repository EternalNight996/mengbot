import { afterEach, describe, expect, it } from "vitest";

import type { AppConfig } from "./config.ts";
import { aggregateUsableCapabilityCount, fixedSpeechOperation, forcedChatSelection, ownChatModels, pinnedOwnChatSelection, recentAiSelections, resolveAiModel, setAiCatalogForTesting } from "./ai-model-resolver.ts";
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

/** Same connected aggregate, but with no usable legacy own speech configuration (MengBot is the fallback). */
const mbSpeechCfg = { ...cfg, tts: { provider: "elevenlabs" }, transcribe: { provider: "openai-compatible" } } as unknown as AppConfig;

afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

describe("the one AI model resolver", () => {
  it("reads the aggregate's six independent capabilities including tts and asr", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    expect(aggregateUsableCapabilityCount()).toBe(6);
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
    const result = resolveAiModel(capability === "voice" ? mbSpeechCfg : cfg, capability, operation);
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

  it("a fixed TTS model never transcribes; the other speech channel keeps its explicit own transcription config", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const result = resolveAiModel({ ...cfg, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "own:elevenlabs" } } } } as AppConfig, "voice", "asr");
    expect(result).toMatchObject({ ok: true, source: "own", provider: "openai-compatible", model: "asr-own" });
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

describe("speech defaults and fixed-pin categories", () => {
  it.each([["tts", "tts-one"], ["asr", "asr-one"]] as const)(
    "connected aggregate serves automatic %s even with takeover and force takeover off when no explicit own speech is usable",
    (operation, model) => {
      setAiCatalogForTesting(aggregateCatalog(), "aggregate");
      const autoOff = { ...mbSpeechCfg, ai: { takeover: false, forceTakeover: false, caps: {} } } as AppConfig;
      expect(resolveAiModel(autoOff, "voice", operation)).toMatchObject({ ok: true, source: "mb", model });
      const autoUnset = { ...mbSpeechCfg, ai: { caps: {} } } as AppConfig;
      expect(resolveAiModel(autoUnset, "voice", operation)).toMatchObject({ ok: true, source: "mb", model });
    },
  );

  it("a fixed own TTS pin speaks with its own adapter and leaves ASR on the automatic aggregate route", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const pinned = { ...mbSpeechCfg, tts: { provider: "elevenlabs", key: "sk-tts", voice: "alloy" }, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "own:elevenlabs" } } } } as AppConfig;
    expect(resolveAiModel(pinned, "voice", "tts")).toMatchObject({ ok: true, source: "own", provider: "elevenlabs", model: "elevenlabs" });
    expect(resolveAiModel(pinned, "voice", "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });
  });

  it("a fixed own pin that is unavailable fails explicitly and never falls back to MengBot", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const pinned = { ...mbSpeechCfg, tts: { provider: "elevenlabs" }, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "own:elevenlabs" } } } } as AppConfig;
    expect(resolveAiModel(pinned, "voice", "tts")).toMatchObject({ ok: false, code: "unavailable", reason: "fixed-unavailable" });
    expect(resolveAiModel(pinned, "voice", "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });
  });

  it("a fixed mb TTS model controls only TTS; ASR still resolves the aggregate transcription model", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const pinned = { ...mbSpeechCfg, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "mb:tts-one" } } } } as AppConfig;
    expect(fixedSpeechOperation("mb:tts-one", pinned)).toBe("tts");
    expect(resolveAiModel(pinned, "voice", "tts")).toMatchObject({ ok: true, source: "mb", model: "tts-one", reason: "fixed" });
    expect(resolveAiModel(pinned, "voice", "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });
  });

  it("a fixed mb ASR model controls only ASR; TTS remains automatic on the aggregate", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const pinned = { ...mbSpeechCfg, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "mb:asr-one" } } } } as AppConfig;
    expect(fixedSpeechOperation("mb:asr-one", pinned)).toBe("asr");
    expect(resolveAiModel(pinned, "voice", "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one", reason: "fixed" });
    expect(resolveAiModel(pinned, "voice", "tts")).toMatchObject({ ok: true, source: "mb", model: "tts-one" });
  });

  it("self-configured adapter pins are categorised by adapter, including migrated moss-tts", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const moss = { ...cfg, tts: { provider: "moss", mossKey: "sk-moss", voice: "v1" }, transcribe: { provider: "moss" }, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "own:moss-tts" } } } } as unknown as AppConfig;
    expect(fixedSpeechOperation("own:moss-tts", moss)).toBe("tts");
    expect(fixedSpeechOperation("own:moss-transcribe-1.0", moss)).toBe("asr");
    expect(fixedSpeechOperation("own:deepseek-tts", moss)).toBe("tts");
    expect(fixedSpeechOperation("own:deepseek-asr", moss)).toBe("asr");
    expect(resolveAiModel(moss, "voice", "tts")).toMatchObject({ ok: true, source: "own", provider: "moss", model: "moss-tts-1.5-flash", reason: "fixed" });
    expect(resolveAiModel(moss, "voice", "asr")).toMatchObject({ ok: true, source: "own", provider: "moss", model: "moss-transcribe-1.0" });
  });

  it("an unknown mb pin keeps the historical TTS meaning, while an asr-named one is ASR", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    expect(fixedSpeechOperation("mb:minimax-speech-2.8-hd", cfg)).toBe("tts");
    expect(fixedSpeechOperation("mb:future-asr-v9", cfg)).toBe("asr");
    expect(fixedSpeechOperation("mb:future-voice-model", cfg)).toBe("tts");
    const pinned = { ...mbSpeechCfg, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "mb:minimax-speech-2.8-hd" } } } } as AppConfig;
    expect(resolveAiModel(pinned, "voice", "tts")).toMatchObject({ ok: true, source: "mb", model: "minimax-speech-2.8-hd", reason: "fixed" });
    expect(resolveAiModel(pinned, "voice", "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });
  });

  it("keeps the real legacy runtime fixture working: minimax speech pins TTS only and ASR stays wand", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const legacyRuntime = { ...mbSpeechCfg, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "mb:minimax-speech-2.8-hd" } } } } as AppConfig;
    expect(resolveAiModel(legacyRuntime, "voice", "tts")).toMatchObject({ ok: true, capability: "tts", source: "mb", model: "minimax-speech-2.8-hd", reason: "fixed" });
    expect(resolveAiModel(legacyRuntime, "voice", "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "asr-one" });
    expect(resolveAiModel(legacyRuntime, "tts")).toMatchObject({ ok: true, capability: "tts", source: "mb", model: "minimax-speech-2.8-hd" });
    expect(resolveAiModel(legacyRuntime, "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "asr-one" });
    const legacyAsr = { ...mbSpeechCfg, ai: { takeover: false, caps: { voice: { mode: "fixed", modelId: "mb:future-asr-v9" } } } } as AppConfig;
    expect(resolveAiModel(legacyAsr, "voice", "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "future-asr-v9", reason: "fixed" });
    expect(resolveAiModel(legacyAsr, "voice", "tts")).toMatchObject({ ok: true, capability: "tts", source: "mb", model: "tts-one" });
  });

  it("resolves independent new tts/asr pins, leaves the other channel automatic, and keeps legacy voice as fallback only", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const both = { ...cfg, ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "mb:tts-one" }, asr: { mode: "fixed", modelId: "mb:asr-one" } } } } as AppConfig;
    expect(resolveAiModel(both, "tts")).toMatchObject({ ok: true, capability: "tts", source: "mb", model: "tts-one", reason: "fixed" });
    expect(resolveAiModel(both, "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "asr-one", reason: "fixed" });
    // Different sources per slot: own TTS and own ASR both follow their own explicit pins.
    const ownBoth = { ...cfg, ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "own:elevenlabs" }, asr: { mode: "fixed", modelId: "own:openai-transcribe" } } } } as AppConfig;
    expect(resolveAiModel(ownBoth, "tts")).toMatchObject({ ok: true, capability: "tts", source: "own", provider: "elevenlabs", reason: "fixed" });
    expect(resolveAiModel(ownBoth, "asr")).toMatchObject({ ok: true, capability: "asr", source: "own", provider: "openai-compatible", model: "asr-own", reason: "fixed" });
    const ttsOnly = { ...mbSpeechCfg, ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "mb:tts-one" } } } } as AppConfig;
    expect(resolveAiModel(ttsOnly, "tts")).toMatchObject({ ok: true, source: "mb", model: "tts-one", reason: "fixed" });
    expect(resolveAiModel(ttsOnly, "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });
    // Explicit new auto beats a legacy fixed TTS pin; the legacy pin is not allowed to leak into ASR.
    const explicitAuto = { ...mbSpeechCfg, ai: { takeover: false, caps: { tts: { mode: "auto" as const }, voice: { mode: "fixed" as const, modelId: "mb:tts-one" } } } } as AppConfig;
    expect(resolveAiModel(explicitAuto, "tts")).toMatchObject({ ok: true, source: "mb", model: "tts-one" });
    expect(resolveAiModel(explicitAuto, "tts")).not.toMatchObject({ reason: "fixed" });
    expect(resolveAiModel(explicitAuto, "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });
  });

  it("rejects structurally wrong models in explicit new speech slots instead of guessing", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const wrongTts = { ...mbSpeechCfg, ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "mb:asr-one" } } } } as AppConfig;
    expect(resolveAiModel(wrongTts, "tts")).toMatchObject({ ok: false, capability: "tts", code: "not-wired", reason: "not-wired" });
    expect(resolveAiModel(wrongTts, "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });
    const wrongAsr = { ...cfg, ai: { takeover: false, caps: { asr: { mode: "fixed", modelId: "mb:tts-one" } } } } as AppConfig;
    expect(resolveAiModel(wrongAsr, "asr")).toMatchObject({ ok: false, capability: "asr", code: "not-wired", reason: "not-wired" });
    expect(resolveAiModel(wrongAsr, "tts")).toMatchObject({ ok: true, source: "own", provider: "elevenlabs" });
    const unknownNew = { ...cfg, ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "mb:future-unknown-model" } } } } as AppConfig;
    expect(resolveAiModel(unknownNew, "tts")).toMatchObject({ ok: false, code: "not-wired" });
    const wrongOwnTts = { ...cfg, ai: { takeover: false, caps: { tts: { mode: "fixed", modelId: "own:deepseek-asr" } } } } as AppConfig;
    expect(resolveAiModel(wrongOwnTts, "tts")).toMatchObject({ ok: false, code: "not-wired" });
    const wrongOwnAsr = { ...cfg, ai: { takeover: false, caps: { asr: { mode: "fixed", modelId: "own:elevenlabs" } } } } as AppConfig;
    expect(resolveAiModel(wrongOwnAsr, "asr")).toMatchObject({ ok: false, code: "not-wired" });
  });

  it("never silently substitutes assigned/default models for wrong explicit speech slots while force takeover is on", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const forced = (caps: Record<string, unknown>, assigned: Record<string, string> = {}) => ({ ...cfg, ai: { takeover: true, forceTakeover: true, caps, assigned } }) as unknown as AppConfig;

    // Cross-slot mb pins: TTS cannot take the ASR model, ASR cannot take the TTS model, even with assigned fallbacks present.
    const ttsCross = forced({ tts: { mode: "fixed", modelId: "mb:wand-asr-v1" }, asr: { mode: "auto" } }, { tts: "mb:tts-one", asr: "mb:asr-one" });
    expect(resolveAiModel(ttsCross, "tts")).toMatchObject({ ok: false, capability: "tts", code: "not-wired", reason: "not-wired", modelId: "mb:wand-asr-v1" });
    expect(resolveAiModel(ttsCross, "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "asr-one", reason: "takeover-mengbot" });
    const asrCross = forced({ tts: { mode: "auto" }, asr: { mode: "fixed", modelId: "mb:minimax-speech-2.8-hd" } }, { tts: "mb:tts-one", asr: "mb:asr-one" });
    expect(resolveAiModel(asrCross, "asr")).toMatchObject({ ok: false, capability: "asr", code: "not-wired", modelId: "mb:minimax-speech-2.8-hd" });
    expect(resolveAiModel(asrCross, "tts")).toMatchObject({ ok: true, capability: "tts", source: "mb", model: "tts-one", reason: "takeover-mengbot" });

    // Unknown models in explicit new slots also fail rather than rolling over to assigned or mb[0].
    const unknownTts = forced({ tts: { mode: "fixed", modelId: "mb:future-tts" }, asr: { mode: "auto" } }, { tts: "mb:tts-one", asr: "mb:asr-one" });
    expect(resolveAiModel(unknownTts, "tts")).toMatchObject({ ok: false, capability: "tts", code: "not-wired", modelId: "mb:future-tts" });
    const unknownAsr = forced({ tts: { mode: "auto" }, asr: { mode: "fixed", modelId: "mb:future-asr" } }, { tts: "mb:tts-one", asr: "mb:asr-one" });
    expect(resolveAiModel(unknownAsr, "asr")).toMatchObject({ ok: false, capability: "asr", code: "not-wired", modelId: "mb:future-asr" });

    // Valid fixed mb models still hit the chosen model (not assigned), and auto slots still use assigned/defaults.
    const fixedHit = forced({ tts: { mode: "fixed", modelId: "mb:tts-one" }, asr: { mode: "fixed", modelId: "mb:asr-one" } }, { tts: "mb:asr-one", asr: "mb:tts-one" });
    expect(resolveAiModel(fixedHit, "tts")).toMatchObject({ ok: true, capability: "tts", source: "mb", model: "tts-one", reason: "takeover-mengbot" });
    expect(resolveAiModel(fixedHit, "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "asr-one", reason: "takeover-mengbot" });
    const autoAssigned = forced({ tts: { mode: "auto" }, asr: { mode: "auto" } }, { tts: "mb:tts-one", asr: "mb:asr-one" });
    expect(resolveAiModel(autoAssigned, "tts")).toMatchObject({ ok: true, source: "mb", model: "tts-one", reason: "takeover-mengbot" });
    expect(resolveAiModel(autoAssigned, "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one", reason: "takeover-mengbot" });

    // Historical legacy voice unknown pins keep the old permissive forced fallback; known legacy pins still match normally.
    const legacyUnknown = { ...cfg, ai: { takeover: true, forceTakeover: true, caps: { voice: { mode: "fixed", modelId: "mb:future-voice-model" } }, assigned: { voice: "mb:tts-one" } } } as unknown as AppConfig;
    expect(resolveAiModel(legacyUnknown, "voice", "tts")).toMatchObject({ ok: true, capability: "tts", source: "mb", model: "tts-one", reason: "takeover-mengbot" });
    expect(resolveAiModel(legacyUnknown, "voice", "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "asr-one", reason: "takeover-mengbot" });
    const legacyKnown = { ...cfg, ai: { takeover: true, forceTakeover: true, caps: { voice: { mode: "fixed", modelId: "mb:tts-one" } } } } as unknown as AppConfig;
    expect(resolveAiModel(legacyKnown, "voice", "tts")).toMatchObject({ ok: true, capability: "tts", source: "mb", model: "tts-one", reason: "takeover-mengbot" });
    expect(resolveAiModel(legacyKnown, "voice", "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "asr-one", reason: "takeover-mengbot" });
  });
});

describe("explicit self-configured speech wins; MengBot is only the fallback", () => {
  afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

  const ttsCases = [
    ["elevenlabs", { tts: { provider: "elevenlabs", key: "sk-el", voice: "v-1" } }, "elevenlabs", "elevenlabs"],
    ["fish", { tts: { provider: "fish", fishKey: "sk-fish", voice: "fish-voice" } }, "fish", "fish-audio"],
    ["gemini", { tts: { provider: "gemini", geminiKey: "sk-gem", voice: "Kore" } }, "gemini", "gemini-tts"],
    ["xai", { xai: { key: "sk-xai" }, tts: { provider: "xai", voice: "ara" } }, "xai", "xai-tts"],
    ["moss", { tts: { provider: "moss", mossKey: "sk-moss", voice: "v1" } }, "moss", "moss-tts-1.5-flash"],
    ["deepseek", { deepseek: { key: "sk-ds" }, tts: { provider: "deepseek", voice: "stella" } }, "deepseek", "deepseek-tts"],
    ["chatterbox", { tts: { provider: "chatterbox", baseUrl: "https://chatter.example/v1", voice: "alex" } }, "chatterbox", "chatterbox"],
  ] as const;

  it.each(ttsCases)("legacy %s TTS with usable own credentials stays own on a connected aggregate", (_name, over, provider, model) => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const input = { ...mbSpeechCfg, ...over, ai: { takeover: false, forceTakeover: false, caps: {} } } as unknown as AppConfig;
    expect(resolveAiModel(input, "voice", "tts")).toMatchObject({ ok: true, source: "own", provider, model });
    // Non-forced takeover does not hijack an explicitly configured legacy provider either.
    expect(resolveAiModel({ ...input, ai: { takeover: true, forceTakeover: false, caps: {} } } as AppConfig, "voice", "tts")).toMatchObject({ ok: true, source: "own", provider, model });
  });

  it.each([
    ["openai-compatible", { transcribe: { provider: "openai-compatible", baseUrl: "https://asr.own.example/v1", key: "sk-asr", model: "asr-own" } }, "openai-compatible", "asr-own"],
    ["moss", { tts: { provider: "elevenlabs", mossKey: "sk-moss" }, transcribe: { provider: "moss" } }, "moss", "moss-transcribe-1.0"],
    ["deepseek", { deepseek: { key: "sk-ds" }, transcribe: { provider: "deepseek" } }, "deepseek", "deepseek-asr"],
  ] as const)("legacy %s ASR with usable own credentials stays own on a connected aggregate", (_name, over, provider, model) => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const input = { ...mbSpeechCfg, ...over, ai: { takeover: false, forceTakeover: false, caps: {} } } as unknown as AppConfig;
    expect(resolveAiModel(input, "voice", "asr")).toMatchObject({ ok: true, source: "own", provider, model });
    expect(resolveAiModel({ ...input, ai: { takeover: true, forceTakeover: false, caps: {} } } as AppConfig, "voice", "asr")).toMatchObject({ ok: true, source: "own", provider, model });
  });

  it("an explicit fixed own TTS or ASR pin survives force takeover, while other capabilities are still forced to MengBot", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const pinned = { ...cfg, ai: { takeover: true, forceTakeover: true, caps: { image: { mode: "fixed", modelId: "own:gpt-image-2" }, voice: { mode: "fixed", modelId: "own:elevenlabs" } } } } as AppConfig;
    expect(resolveAiModel(pinned, "image", "image")).toMatchObject({ ok: true, source: "mb", model: "image-fast" });
    expect(resolveAiModel(pinned, "voice", "tts")).toMatchObject({ ok: true, source: "own", provider: "elevenlabs", reason: "fixed" });
    // The TTS pin does not also pin ASR: the other channel keeps the generic forced-takeover behaviour.
    expect(resolveAiModel(pinned, "voice", "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });

    const asrPinned = { ...cfg, ai: { takeover: true, forceTakeover: true, caps: { voice: { mode: "fixed", modelId: "own:openai-transcribe" } } } } as AppConfig;
    expect(resolveAiModel(asrPinned, "voice", "asr")).toMatchObject({ ok: true, source: "own", provider: "openai-compatible", reason: "fixed" });
    expect(resolveAiModel(asrPinned, "voice", "tts")).toMatchObject({ ok: true, source: "mb", model: "tts-one" });
  });

  it("an unavailable explicit fixed own pin still fails explicitly under force takeover instead of falling back to mb", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const broken = { ...mbSpeechCfg, ai: { takeover: true, forceTakeover: true, caps: { voice: { mode: "fixed", modelId: "own:elevenlabs" } } } } as AppConfig;
    expect(resolveAiModel(broken, "voice", "tts")).toMatchObject({ ok: false, code: "unavailable", reason: "fixed-unavailable" });
    expect(resolveAiModel(broken, "voice", "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one" });
  });

  it("honours independent new slots and new assigned keys under forced takeover, including legacy assigned.voice mapping", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const pinned = { ...cfg, ai: { takeover: true, forceTakeover: true, caps: { tts: { mode: "fixed" as const, modelId: "own:elevenlabs" }, asr: { mode: "auto" as const } }, assigned: { asr: "mb:asr-one" } } } as AppConfig;
    expect(resolveAiModel(pinned, "tts")).toMatchObject({ ok: true, capability: "tts", source: "own", provider: "elevenlabs", reason: "fixed" });
    expect(resolveAiModel(pinned, "asr")).toMatchObject({ ok: true, capability: "asr", source: "mb", model: "asr-one", reason: "takeover-mengbot" });

    // A legacy assigned.voice is classified into its real slot; the other auto slot takes the MB default.
    const legacyAssigned = { ...mbSpeechCfg, ai: { takeover: true, forceTakeover: true, caps: { tts: { mode: "auto" as const }, asr: { mode: "auto" as const } }, assigned: { voice: "mb:asr-one" } } } as AppConfig;
    expect(resolveAiModel(legacyAssigned, "tts")).toMatchObject({ ok: true, source: "mb", model: "tts-one", reason: "takeover-mengbot" });
    expect(resolveAiModel(legacyAssigned, "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one", reason: "takeover-mengbot" });

    // Explicit new pinned MB slots also stay on their chosen aggregate model while forced.
    const fixedMb = { ...mbSpeechCfg, ai: { takeover: true, forceTakeover: true, caps: { tts: { mode: "fixed" as const, modelId: "mb:tts-one" }, asr: { mode: "fixed" as const, modelId: "mb:asr-one" } }, assigned: { tts: "mb:asr-one" } } } as AppConfig;
    expect(resolveAiModel(fixedMb, "tts")).toMatchObject({ ok: true, source: "mb", model: "tts-one", reason: "takeover-mengbot" });
    expect(resolveAiModel(fixedMb, "asr")).toMatchObject({ ok: true, source: "mb", model: "asr-one", reason: "takeover-mengbot" });
  });

  it("an explicit local system TTS never resolves to the aggregate, even under force takeover", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const local = { ...mbSpeechCfg, tts: { provider: "system", voice: "Albert" }, ai: { takeover: true, forceTakeover: true, caps: {} } } as unknown as AppConfig;
    const result = resolveAiModel(local, "voice", "tts");
    if (process.platform === "win32" || process.platform === "darwin") expect(result).toMatchObject({ ok: true, source: "own", provider: "system" });
    else expect(result).toMatchObject({ ok: false, code: "unavailable", reason: "local-unavailable" });
  });

  it("keeps the original takeover-fallback for legacy own speech when the aggregate has no usable gateway or catalogue", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const disconnected = { ...cfg, mengbotAccount: undefined, openaiCompat: undefined, ai: { takeover: true, forceTakeover: false, caps: {} } } as unknown as AppConfig;
    expect(resolveAiModel(disconnected, "voice", "tts")).toMatchObject({ ok: true, source: "own", provider: "elevenlabs", model: "elevenlabs", reason: "takeover-fallback", fallback: { reason: "no-gateway" } });
    expect(resolveAiModel(disconnected, "voice", "asr")).toMatchObject({ ok: true, source: "own", provider: "openai-compatible", model: "asr-own", reason: "takeover-fallback", fallback: { reason: "no-gateway" } });
    // No aggregate channel published at all: the original no-model fallback still selects own.
    setAiCatalogForTesting(VENDOR_BUNDLES, "static");
    expect(resolveAiModel({ ...cfg, ai: { takeover: true, forceTakeover: false, caps: {} } } as AppConfig, "voice", "tts")).toMatchObject({ ok: true, source: "own", provider: "elevenlabs", reason: "takeover-fallback", fallback: { reason: "no-model" } });
  });
});

describe("generic instance model types in chat selection", () => {
  afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

  it("lists only effective chat models: default chat, declared chat and untyped extras on typed instances; never realtime", () => {
    const cfg = {
      instances: {
        mine: { driver: "openai-compat", access: "api", enabled: true, displayName: "Mine", config: { url: "https://mine.example/v1", model: "chat-m" }, modelTypes: { "chat-m": "chat", "rt-m": "realtime" } },
        rtOnly: { driver: "openai-compat", access: "api", enabled: true, displayName: "RT only", config: { url: "https://rt.example/v1", model: "only-rt" }, modelTypes: { "only-rt": "realtime" } },
        plain: { driver: "openai-compat", access: "api", enabled: true, displayName: "Plain", config: { url: "https://plain.example/v1", model: "plain-chat" } },
        typedOther: { driver: "openai-compat", access: "api", enabled: true, displayName: "TypedOther", config: { url: "https://other.example/v1", model: "legacy-chat" }, extraModels: ["voice-extra"], modelTypes: { "voice-extra": "realtime" } },
        unsupported: { driver: "claudeAgent", access: "api", enabled: true, displayName: "Unsupported", config: { model: "manual-rt" }, modelTypes: { "manual-rt": "realtime" } },
        off: { driver: "openai-compat", access: "api", enabled: false, displayName: "Off", config: { model: "off-chat" } },
        hidden: { driver: "openai-compat", access: "api", enabled: true, hidden: true, displayName: "Hidden", config: { model: "hidden-chat" } },
      },
    } as unknown as AppConfig;
    expect(ownChatModels(cfg)).toEqual([
      { id: "own:mine/chat-m", model: "chat-m", label: "Mine · chat-m", instanceId: "mine" },
      { id: "own:plain/plain-chat", model: "plain-chat", label: "Plain · plain-chat", instanceId: "plain" },
      { id: "own:typedOther/legacy-chat", model: "legacy-chat", label: "TypedOther · legacy-chat", instanceId: "typedOther" },
    ]);
  });

  it("pinnedOwnChatSelection accepts adapter/declared chat but rejects realtime, unsupported declarations and stale models", () => {
    const base = (modelTypes: Record<string, string> | undefined, modelId: string) => ({
      ai: { caps: { chat: { mode: "fixed" as const, modelId } } },
      instances: { mine: { driver: "openai-compat", access: "api", enabled: true, config: { url: "https://mine.example/v1", model: "chat-m" }, ...(modelTypes ? { modelTypes } : {}) } },
    }) as unknown as AppConfig;
    expect(pinnedOwnChatSelection(base({ "chat-m": "chat", "rt-m": "realtime" }, "own:mine/chat-m"))).toEqual({ instanceId: "mine", model: "chat-m" });
    expect(pinnedOwnChatSelection(base(undefined, "own:mine/chat-m"))).toEqual({ instanceId: "mine", model: "chat-m" });
    expect(pinnedOwnChatSelection(base({ "chat-m": "realtime" }, "own:mine/chat-m"))).toBeNull();
    expect(pinnedOwnChatSelection(base({ "chat-m": "chat", "rt-m": "realtime" }, "own:mine/rt-m"))).toBeNull();
    const unsupported = { ai: { caps: { chat: { mode: "fixed" as const, modelId: "own:claude/rt" } } }, instances: { claude: { driver: "claudeAgent", access: "subscription", enabled: true, config: { model: "rt" }, modelTypes: { rt: "realtime" } } } } as unknown as AppConfig;
    expect(pinnedOwnChatSelection(unsupported)).toBeNull();
  });

  it("forced takeover ignores a realtime pin and falls back to the aggregate chat model instead of using it for chat", () => {
    setAiCatalogForTesting(aggregateCatalog(), "aggregate");
    const cfg = (modelTypes: Record<string, string> | undefined, modelId = "own:mine/rt-m") => ({
      mengbotAccount: { connected: true, token: "mb-test", baseUrl: "https://gw.example/v1" },
      instances: {
        mengbotAccount: { driver: "openai-compat", access: "api", enabled: true, config: { url: "https://gw.example/v1", model: "account-chat" } },
        mine: { driver: "openai-compat", access: "api", enabled: true, config: { url: "https://mine.example/v1", model: "chat-m" }, ...(modelTypes ? { modelTypes } : {}) },
      },
      ai: { takeover: true, forceTakeover: true, caps: { chat: { mode: "fixed" as const, modelId } } },
    }) as unknown as AppConfig;
    // Realtime is not a chat pin: the forced selection does not choose mine/rt-m.
    expect(pinnedOwnChatSelection(cfg({ "chat-m": "realtime", "rt-m": "realtime" }))).toBeNull();
    expect(forcedChatSelection(cfg({ "chat-m": "realtime", "rt-m": "realtime" }))).toEqual({ instanceId: "mengbotAccount", model: "chat" });
    // Explicit chat survives force takeover, and legacy untyped instances keep their old chat pin behaviour.
    expect(forcedChatSelection(cfg({ "chat-m": "chat", "rt-m": "realtime" }, "own:mine/chat-m"))).toEqual({ instanceId: "mine", model: "chat-m" });
    expect(forcedChatSelection(cfg(undefined, "own:mine/chat-m"))).toEqual({ instanceId: "mine", model: "chat-m" });
    // A realtime declaration on an instance whose adapter cannot execute it is not routed either.
    const unsupported = cfg({ "chat-m": "realtime" }, "own:mine/chat-m");
    (unsupported.instances!.mine as { driver: string }).driver = "claudeAgent";
    expect(pinnedOwnChatSelection(unsupported)).toBeNull();
    expect(forcedChatSelection(unsupported)).toEqual({ instanceId: "mengbotAccount", model: "chat" });
  });
});
