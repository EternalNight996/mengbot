// The resolver facing the gateway catalogue that has several realtime relays behind one capability.
// All inputs are fixtures; no gateway or vendor is contacted.
import { afterEach, describe, expect, it } from "vitest";
import type { AppConfig } from "./config.ts";
import { aggregateEntries, aggregateUsableCapabilityCount, resolveAiModel, setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { VENDOR_BUNDLES, type CapabilityDefault, type CapabilityModelRoute, type VendorBundle } from "./model-catalog/capability-bundles.ts";

const MOSS_MODEL = "moss-vl-realtime-1.0";
const DUPLEX_MODEL = "doubao-seed-duplex-1.2.6.1";
const SEED_REALTIME_MODEL = "doubao-seed-realtime-1.0";
const TTS_MODEL = "minimax-speech-2.8-hd";
const ASR_MODEL = "wand-asr-v1";

const DEFAULT_ROUTES: Readonly<Record<string, CapabilityModelRoute>> = {
  [MOSS_MODEL]: { protocol: "moss-live", path: "/api/v1/realtime", available: true },
  [DUPLEX_MODEL]: { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true },
  [SEED_REALTIME_MODEL]: { protocol: "seed-realtime", driver: "volc-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, available: true },
};

function realtime(overrides: Partial<CapabilityDefault> = {}): CapabilityDefault {
  return {
    baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime",
    model: MOSS_MODEL,
    auth: "bearer",
    protocol: "moss-live",
    models: [DUPLEX_MODEL, MOSS_MODEL],
    modelRoutes: DEFAULT_ROUTES,
    ...overrides,
  };
}

function gatewayCatalog(overrides: { realtime?: Partial<CapabilityDefault>; tts?: Partial<CapabilityDefault>; asr?: Partial<CapabilityDefault> } = {}): VendorBundle[] {
  return [{
    id: "mengbot", name: "MengBot 聚合", keyUrl: "", docsUrl: "",
    capabilities: {
      chat: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash", auth: "bearer" },
      realtime: realtime(overrides.realtime),
      tts: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: TTS_MODEL, auth: "bearer", protocol: "openai-speech", models: [TTS_MODEL], voices: [{ id: "female-shaonv", label: "女声·少女" }], ...overrides.tts },
      asr: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: ASR_MODEL, auth: "bearer", protocol: "openai-transcribe", models: [ASR_MODEL], ...overrides.asr },
    },
  }, ...VENDOR_BUNDLES];
}

/** Connected aggregate, no usable self-configured speech/live key, so the gateway answers. */
const cfg = {
  mengbotAccount: { connected: true, token: "mb-gateway-token", baseUrl: "https://apikey.mengbot.com.cn/api/v1" },
  ai: { takeover: false, caps: {} },
  tts: { provider: "elevenlabs" },
  transcribe: { provider: "openai-compatible" },
} as unknown as AppConfig;

function pinned(capability: "call" | "tts" | "asr", modelId: string, extra: Record<string, unknown> = {}): AppConfig {
  return { ...cfg, ai: { takeover: false, caps: { [capability]: { mode: "fixed", modelId } }, ...extra } } as unknown as AppConfig;
}

afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

describe("aggregateEntries keeps each realtime model's transport", () => {
  it("lists pure-voice Seeduplex first, MOSS as the compatible fallback, and the executable SeedRealtime camera line after them", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const call = aggregateEntries("call");
    expect(call.map((entry) => entry.model)).toEqual([DUPLEX_MODEL, MOSS_MODEL, SEED_REALTIME_MODEL]);
    expect(call[0]).toMatchObject({ protocol: "seeduplex", transport: { driver: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true, executable: true } });
    expect(call[0]?.unavailableReason).toBeUndefined();
    expect(call[1]).toMatchObject({ protocol: "moss-live", transport: { driver: "moss", path: "/api/v1/realtime", available: true, executable: true } });
    expect(call[1]?.unavailableReason).toBeUndefined();
    // SeedRealtime is now driven by the AV connector: executable with camera support, but ranked after the pure-voice lines.
    expect(call[2]).toMatchObject({ protocol: "seed-realtime", transport: { driver: "seed-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, available: true, executable: true } });
    expect(call[2]?.unavailableReason).toBeUndefined();
  });

  it("keeps tts and asr entries executable only for the protocol their existing adapter speaks", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    expect(aggregateEntries("tts")[0]).toMatchObject({ model: TTS_MODEL, protocol: "openai-speech" });
    expect(aggregateEntries("tts")[0]?.unavailableReason).toBeUndefined();
    expect(aggregateEntries("asr")[0]).toMatchObject({ model: ASR_MODEL, protocol: "openai-transcribe" });
    expect(aggregateEntries("asr")[0]?.unavailableReason).toBeUndefined();
    setAiCatalogForTesting(gatewayCatalog({ tts: { protocol: "some-other-speech-wire" } }), "aggregate");
    expect(aggregateEntries("tts")[0]?.unavailableReason).toContain("some-other-speech-wire");
  });
});

describe("a pinned aggregate realtime model resolves only through an executable relay", () => {
  it("pins moss-vl-realtime-1.0 to the MOSS-Live relay", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    expect(resolveAiModel(pinned("call", `mb:${MOSS_MODEL}`), "call", "call")).toMatchObject({
      ok: true, source: "mb", model: MOSS_MODEL, protocol: "moss-live", relayPath: "/api/v1/realtime", gateway: { token: "mb-gateway-token" },
    });
    const ok = resolveAiModel(pinned("call", `mb:${MOSS_MODEL}`), "call", "call");
    expect(ok.ok && ok.wireModel).toBeUndefined();
  });

  it("pins doubao-seed-duplex-1.2.6.1 to the gateway Seeduplex relay with its wire model", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const result = resolveAiModel(pinned("call", `mb:${DUPLEX_MODEL}`), "call", "call");
    expect(result).toMatchObject({
      ok: true, capability: "call", operation: "call", source: "mb", model: DUPLEX_MODEL, reason: "fixed",
      protocol: "seeduplex", relayPath: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1",
      gateway: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", token: "mb-gateway-token" },
    });
  });

  it("pins SeedRealtime to the gateway AV relay with its wire model when the directory says available", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    expect(resolveAiModel(pinned("call", `mb:${SEED_REALTIME_MODEL}`), "call", "call")).toMatchObject({
      ok: true, capability: "call", operation: "call", source: "mb", model: SEED_REALTIME_MODEL, reason: "fixed",
      protocol: "seed-realtime", relayPath: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0",
      gateway: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", token: "mb-gateway-token" },
    });
    // The gateway's availability flag is respected: a listed but unavailable SeedRealtime relay is refused, never downgraded.
    setAiCatalogForTesting(gatewayCatalog({ realtime: { modelRoutes: { ...DEFAULT_ROUTES, [SEED_REALTIME_MODEL]: { ...DEFAULT_ROUTES[SEED_REALTIME_MODEL]!, available: false, reason: "上游未授权" } } } }), "aggregate");
    expect(resolveAiModel(pinned("call", `mb:${SEED_REALTIME_MODEL}`), "call", "call")).toMatchObject({ ok: false, capability: "call", code: "unavailable", reason: "fixed-unavailable", modelId: `mb:${SEED_REALTIME_MODEL}` });
  });

  it("refuses a model the catalogue does not publish at all, including an ASR-named model in the call slot", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    for (const model of ["doubao-seed-asr-realtime-2.0", "seed-asr-realtime-2.0", "future-realtime-9", "moss-vl-realtime-2.0"]) {
      const result = resolveAiModel(pinned("call", `mb:${model}`), "call", "call");
      expect(result, model).toMatchObject({ ok: false, capability: "call", code: "not-wired", reason: "not-wired", modelId: `mb:${model}` });
    }
  });

  it("reports unavailable when the declared route for a supported protocol is not available", () => {
    setAiCatalogForTesting(gatewayCatalog({
      realtime: { modelRoutes: { ...DEFAULT_ROUTES, [DUPLEX_MODEL]: { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: false, reason: "上游线路未授权" } } },
    }), "aggregate");
    expect(resolveAiModel(pinned("call", `mb:${DUPLEX_MODEL}`), "call", "call")).toMatchObject({
      ok: false, capability: "call", code: "unavailable", reason: "fixed-unavailable", modelId: `mb:${DUPLEX_MODEL}`,
    });
  });

  it("never substitutes another relay for a non-executable pinned call model under forced takeover", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const forcedAsr = { ...cfg, ai: { takeover: true, forceTakeover: true, caps: { call: { mode: "fixed", modelId: "mb:doubao-seed-asr-realtime-2.0" } } } } as unknown as AppConfig;
    expect(resolveAiModel(forcedAsr, "call", "call")).toMatchObject({ ok: false, capability: "call", code: "not-wired", modelId: "mb:doubao-seed-asr-realtime-2.0" });
    // A runnable pin under the same forced takeover still wins over the default relay: Seeduplex, and SeedRealtime AV too.
    const forcedDuplex = { ...cfg, ai: { takeover: true, forceTakeover: true, caps: { call: { mode: "fixed", modelId: `mb:${DUPLEX_MODEL}` } } } } as unknown as AppConfig;
    expect(resolveAiModel(forcedDuplex, "call", "call")).toMatchObject({ ok: true, source: "mb", model: DUPLEX_MODEL, protocol: "seeduplex", wireModel: "1.2.6.1" });
    const forcedAv = { ...cfg, ai: { takeover: true, forceTakeover: true, caps: { call: { mode: "fixed", modelId: `mb:${SEED_REALTIME_MODEL}` } } } } as unknown as AppConfig;
    expect(resolveAiModel(forcedAv, "call", "call")).toMatchObject({ ok: true, source: "mb", model: SEED_REALTIME_MODEL, protocol: "seed-realtime", wireModel: "1.3.0.0" });
  });

  it("defaults an automatic pure-voice call to Seeduplex when available, regardless of the gateway's list order", () => {
    // The live catalogue still names MOSS as the capability default; pure voice prefers the available Seeduplex relay.
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    expect(resolveAiModel(cfg, "call", "call")).toMatchObject({ ok: true, source: "mb", model: DUPLEX_MODEL, protocol: "seeduplex", relayPath: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", reason: "takeover-mengbot" });
    // An explicit MOSS pin is the person's choice and is never switched to Seeduplex.
    expect(resolveAiModel(pinned("call", `mb:${MOSS_MODEL}`), "call", "call")).toMatchObject({ ok: true, source: "mb", model: MOSS_MODEL, protocol: "moss-live", reason: "fixed" });
  });

  it("falls back to the MOSS-compatible relay only when Seeduplex is unavailable, and never switches an explicit Seeduplex pin", () => {
    setAiCatalogForTesting(gatewayCatalog({
      realtime: { modelRoutes: { ...DEFAULT_ROUTES, [DUPLEX_MODEL]: { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: false, reason: "上游线路未授权" } } },
    }), "aggregate");
    expect(resolveAiModel(cfg, "call", "call")).toMatchObject({ ok: true, source: "mb", model: MOSS_MODEL, protocol: "moss-live", relayPath: "/api/v1/realtime" });
    // A person who pinned Seeduplex gets a clear refusal with its reason; no silent downgrade to MOSS.
    const denied = resolveAiModel(pinned("call", `mb:${DUPLEX_MODEL}`), "call", "call");
    expect(denied).toMatchObject({ ok: false, capability: "call", code: "unavailable", reason: "fixed-unavailable", modelId: `mb:${DUPLEX_MODEL}` });
  });

  it("does not report a gateway call capability whose only relays this client cannot drive", () => {
    const onlyUnsupported: VendorBundle[] = [{
      id: "mengbot", name: "MengBot", keyUrl: "", docsUrl: "",
      capabilities: {
        realtime: realtime({
          model: "seed-asr-realtime-2.0", protocol: "openai-ws", models: ["seed-asr-realtime-2.0"],
          modelRoutes: { "seed-asr-realtime-2.0": { protocol: "openai-ws", path: "/api/v1/realtime/asr", available: true } },
        }),
      },
    }, ...VENDOR_BUNDLES];
    setAiCatalogForTesting(onlyUnsupported, "aggregate");
    expect(aggregateEntries("call").every((entry) => entry.unavailableReason !== undefined)).toBe(true);
    expect(aggregateUsableCapabilityCount()).toBe(0);
    const result = resolveAiModel(cfg, "call", "call");
    expect(result.ok).toBe(false);
    expect(result).not.toMatchObject({ source: "mb" });
  });

  it("uses the exact-id Seeduplex fallback when the route omits wire fields, but never guesses from a prefix", () => {
    setAiCatalogForTesting(gatewayCatalog({ realtime: { model: DUPLEX_MODEL, protocol: "seeduplex", models: [DUPLEX_MODEL], modelRoutes: { [DUPLEX_MODEL]: { protocol: "seeduplex", available: true } } } }), "aggregate");
    expect(resolveAiModel(pinned("call", `mb:${DUPLEX_MODEL}`), "call", "call")).toMatchObject({
      ok: true, source: "mb", protocol: "seeduplex", relayPath: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1",
    });
    setAiCatalogForTesting(gatewayCatalog({ realtime: { model: "doubao-seed-duplex-9.9.9", protocol: "seeduplex", models: ["doubao-seed-duplex-9.9.9"], modelRoutes: { "doubao-seed-duplex-9.9.9": { protocol: "seeduplex", available: true } } } }), "aggregate");
    expect(resolveAiModel(pinned("call", "mb:doubao-seed-duplex-9.9.9"), "call", "call")).toMatchObject({ ok: false, code: "not-wired" });
  });

  it("keeps a pre-relay MOSS-only catalogue working", () => {
    setAiCatalogForTesting(gatewayCatalog({ realtime: { model: "live-one", models: undefined, modelRoutes: undefined, protocol: undefined } }), "aggregate");
    expect(resolveAiModel(cfg, "call", "call")).toMatchObject({ ok: true, source: "mb", model: "live-one" });
    expect(resolveAiModel(pinned("call", "mb:live-one"), "call", "call")).toMatchObject({ ok: true, source: "mb", model: "live-one", protocol: "moss" });
  });
});

describe("new speech models are not claimed before the gateway publishes them for execution", () => {
  it("keeps automatic tts/asr on the catalogued, verified models", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    expect(resolveAiModel(cfg, "tts")).toMatchObject({ ok: true, source: "mb", model: TTS_MODEL, protocol: "openai-speech" });
    expect(resolveAiModel(cfg, "asr")).toMatchObject({ ok: true, source: "mb", model: ASR_MODEL, protocol: "openai-transcribe" });
  });

  it("reports not-wired for new offers-only tts/asr models pinned in their slots", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    for (const model of ["doubao-seed-tts-3.0", "seed-tts-2.0"]) {
      expect(resolveAiModel(pinned("tts", `mb:${model}`), "tts"), model).toMatchObject({ ok: false, capability: "tts", code: "not-wired", reason: "not-wired", modelId: `mb:${model}` });
    }
    for (const model of ["volc.bigtts.asr.v2", "seed-asr-realtime-2.0"]) {
      expect(resolveAiModel(pinned("asr", `mb:${model}`), "asr"), model).toMatchObject({ ok: false, capability: "asr", code: "not-wired", reason: "not-wired", modelId: `mb:${model}` });
    }
  });

  it("still pins the catalogued speech models, and refuses a catalogued tts model with a protocol the adapter cannot speak", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    expect(resolveAiModel(pinned("tts", `mb:${TTS_MODEL}`), "tts")).toMatchObject({ ok: true, source: "mb", model: TTS_MODEL, reason: "fixed" });
    expect(resolveAiModel(pinned("asr", `mb:${ASR_MODEL}`), "asr")).toMatchObject({ ok: true, source: "mb", model: ASR_MODEL, reason: "fixed" });
    setAiCatalogForTesting(gatewayCatalog({ tts: { protocol: "some-other-speech-wire" } }), "aggregate");
    expect(resolveAiModel(pinned("tts", `mb:${TTS_MODEL}`), "tts")).toMatchObject({ ok: false, code: "not-wired" });
    const automatic = resolveAiModel(cfg, "tts");
    expect(automatic.ok && automatic.source === "mb").toBe(false);
  });
});

describe("camera mode explicitly selects the SeedRealtime AV relay", () => {
  const cameraCfg = (extra: Record<string, unknown> = {}) => ({ ...cfg, live: { cameraMode: true, voice: "" }, ...extra }) as unknown as AppConfig;

  it("uses SeedRealtime for an automatic camera call while pure voice stays on Seeduplex", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    // Pure voice (default cameraMode absent) is unchanged: Seeduplex first.
    expect(resolveAiModel(cameraCfg({ live: { voice: "" } }), "call", "call")).toMatchObject({ ok: true, source: "mb", model: DUPLEX_MODEL, protocol: "seeduplex" });
    // Camera explicitly on: SeedRealtime wins even though Seeduplex and MOSS are available and executable.
    expect(resolveAiModel(cameraCfg(), "call", "call")).toMatchObject({
      ok: true, source: "mb", model: SEED_REALTIME_MODEL, protocol: "seed-realtime",
      relayPath: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", reason: "takeover-mengbot",
      gateway: { token: "mb-gateway-token" },
    });
  });

  it("never falls back to Seeduplex or MOSS when the SeedRealtime route is unavailable or cannot carry video", () => {
    setAiCatalogForTesting(gatewayCatalog({ realtime: { modelRoutes: { ...DEFAULT_ROUTES, [SEED_REALTIME_MODEL]: { ...DEFAULT_ROUTES[SEED_REALTIME_MODEL]!, available: false, reason: "上游未授权" } } } }), "aggregate");
    expect(resolveAiModel(cameraCfg(), "call", "call")).toMatchObject({ ok: false, capability: "call", code: "unavailable", reason: "fixed-unavailable", modelId: `mb:${SEED_REALTIME_MODEL}` });
    setAiCatalogForTesting(gatewayCatalog({ realtime: { modelRoutes: { ...DEFAULT_ROUTES, [SEED_REALTIME_MODEL]: { ...DEFAULT_ROUTES[SEED_REALTIME_MODEL]!, supportsVideo: false } } } }), "aggregate");
    expect(aggregateEntries("call").find((entry) => entry.model === SEED_REALTIME_MODEL)?.unavailableReason).toContain("不支持摄像头");
    expect(resolveAiModel(cameraCfg(), "call", "call")).toMatchObject({ ok: false, capability: "call", reason: "fixed-unavailable" });
  });

  it("keeps an explicit audio-only pin instead of silently overriding it, and honors an explicit SeedRealtime pin", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    for (const model of [MOSS_MODEL, DUPLEX_MODEL]) {
      expect(resolveAiModel({ ...cameraCfg(), ai: { takeover: false, caps: { call: { mode: "fixed", modelId: `mb:${model}` } } } } as unknown as AppConfig, "call", "call"), model)
        .toMatchObject({ ok: false, capability: "call", code: "unavailable", reason: "fixed-unavailable", modelId: `mb:${model}` });
    }
    expect(resolveAiModel({ ...cameraCfg(), ai: { takeover: false, caps: { call: { mode: "fixed", modelId: `mb:${SEED_REALTIME_MODEL}` } } } } as unknown as AppConfig, "call", "call"))
      .toMatchObject({ ok: true, source: "mb", model: SEED_REALTIME_MODEL, protocol: "seed-realtime", wireModel: "1.3.0.0", reason: "fixed" });
  });

  it("requires a connected gateway credential for camera calls", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const signedOut = { ...cameraCfg(), mengbotAccount: { connected: false }, instances: {} } as unknown as AppConfig;
    expect(resolveAiModel(signedOut, "call", "call")).toMatchObject({ ok: false, capability: "call", code: "unavailable", reason: "no-gateway" });
  });
});
