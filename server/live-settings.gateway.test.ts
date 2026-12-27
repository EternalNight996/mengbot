import { afterEach, describe, expect, it } from "vitest";
import type { AppConfig } from "./config.ts";
import { setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { VENDOR_BUNDLES, type CapabilityDefault, type CapabilityModelRoute, type VendorBundle } from "./model-catalog/capability-bundles.ts";
import { liveCallSettings, liveConfigForManualVideo, liveDomesticSettings, liveSettingsFor, liveSettingsForClient, liveSetupProblem } from "./live/live-settings.ts";
import { SEEDUPLEX_DEFAULT_VOICE } from "./live/live-seeduplex.ts";

const MOSS_MODEL = "moss-vl-realtime-1.0";
const DUPLEX_MODEL = "doubao-seed-duplex-1.2.6.1";
const SEED_REALTIME_MODEL = "doubao-seed-realtime-1.0";
const MOSS_VOICE = "6c3152b1-1d4f-4e49-ade3-09f447712fec";
const SEEDUPLEX_VOICE = "zh_female_xiaohe_jupiter_bigtts";

const ROUTES: Readonly<Record<string, CapabilityModelRoute>> = {
  [MOSS_MODEL]: { protocol: "moss-live", path: "/api/v1/realtime", available: true },
  [DUPLEX_MODEL]: { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true },
  [SEED_REALTIME_MODEL]: { protocol: "seed-realtime", driver: "volc-realtime", engine: "volc-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, available: true },
};

function gatewayCatalog(realtime: Partial<CapabilityDefault> = {}): VendorBundle[] {
  return [{
    id: "mengbot", name: "MengBot 聚合", keyUrl: "", docsUrl: "",
    capabilities: {
      realtime: {
        baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime",
        model: MOSS_MODEL, auth: "bearer", protocol: "moss-live",
        models: [DUPLEX_MODEL, MOSS_MODEL], modelRoutes: ROUTES,
        ...realtime,
      },
    },
  }, ...VENDOR_BUNDLES];
}

function config(options: { caps?: Record<string, unknown>; live?: Record<string, unknown> } = {}): AppConfig {
  return {
    mengbotAccount: { connected: true, token: "mb-gateway-token", baseUrl: "https://apikey.mengbot.com.cn/api/v1" },
    ai: { takeover: false, caps: options.caps ?? {} },
    live: { provider: "mengbot", voice: "", ...options.live },
  } as unknown as AppConfig;
}

const fixedCall = (model: string) => ({ call: { mode: "fixed", modelId: `mb:${model}` } });
const GATEWAY_DUPLEX_URL = "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex";
const GATEWAY_AV_URL = "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-realtime";

afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

describe("a fixed aggregate Seeduplex model runs on the gateway Seeduplex relay", () => {
  it("targets the declared route with gateway auth and the wire model, not the MOSS relay", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const cfg = config({ caps: fixedCall(DUPLEX_MODEL) });
    expect(liveDomesticSettings(cfg)).toEqual({
      provider: "mengbot", name: "MengBot", endpoint: GATEWAY_DUPLEX_URL, model: DUPLEX_MODEL,
      gateway: { protocol: "seeduplex", endpoint: GATEWAY_DUPLEX_URL, wireModel: "1.2.6.1", name: "MengBot 聚合 · Seeduplex" },
    });
    const settings = liveCallSettings(cfg);
    expect(settings).toMatchObject({
      key: "mb-gateway-token", endpoint: null, setupProblem: null,
      configured: true, keySource: "live", provider: "mengbot",
      liveEndpoint: GATEWAY_DUPLEX_URL, liveModel: DUPLEX_MODEL,
    });
    // liveCallSettings is the server-side start read and carries the key; what the page receives never does.
    expect(JSON.stringify(liveSettingsFor(cfg))).not.toContain("mb-gateway-token");
    expect(JSON.stringify(liveSettingsForClient(liveSettingsFor(cfg)))).not.toContain("mb-gateway-token");
  });

  it("also applies when the saved provider choice is the aggregate (provider=mengbot)", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const target = liveDomesticSettings(config({ caps: fixedCall(DUPLEX_MODEL), live: { provider: "mengbot" } }));
    expect(target?.gateway).toEqual({ protocol: "seeduplex", endpoint: GATEWAY_DUPLEX_URL, wireModel: "1.2.6.1", name: "MengBot 聚合 · Seeduplex" });
    expect(target?.endpoint).toBe(GATEWAY_DUPLEX_URL);
  });

  it("uses Seeduplex automatically for an unpinned aggregate call, with the commercial model id in status and the wire model only on the transport", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const cfg = config({ live: { voice: MOSS_VOICE } });
    expect(liveDomesticSettings(cfg)).toEqual({
      provider: "mengbot", name: "MengBot", endpoint: GATEWAY_DUPLEX_URL, model: DUPLEX_MODEL,
      gateway: { protocol: "seeduplex", endpoint: GATEWAY_DUPLEX_URL, wireModel: "1.2.6.1", name: "MengBot 聚合 · Seeduplex" },
    });
    const settings = liveCallSettings(cfg);
    expect(settings).toMatchObject({
      key: "mb-gateway-token", endpoint: null, setupProblem: null, configured: true, provider: "mengbot",
      liveEndpoint: GATEWAY_DUPLEX_URL, liveModel: DUPLEX_MODEL, voice: SEEDUPLEX_DEFAULT_VOICE,
    });
    // UI/status name the ledger's commercial model id and the Seeduplex voice list; the wire model stays on session.create.
    expect(settings.activeVoice).toMatchObject({ track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: DUPLEX_MODEL });
    expect(settings.activeVoice?.voices.some((voice) => voice.id === SEEDUPLEX_VOICE)).toBe(true);
    expect(settings.activeVoice?.voices.some((voice) => voice.id === MOSS_VOICE)).toBe(false);
    expect(JSON.stringify(liveSettingsForClient(liveSettingsFor(cfg)))).not.toContain("mb-gateway-token");
  });

  it("reports Seeduplex voices only, never forwarding a saved MOSS UUID to the Seeduplex session", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    expect(liveSettingsFor(config({ caps: fixedCall(DUPLEX_MODEL), live: { voice: MOSS_VOICE } })).voice).toBe(SEEDUPLEX_DEFAULT_VOICE);
    expect(liveSettingsFor(config({ caps: fixedCall(DUPLEX_MODEL), live: { voice: SEEDUPLEX_VOICE } })).voice).toBe(SEEDUPLEX_VOICE);
  });
});

describe("the aggregate MOSS relay stays available as the explicit compatible choice", () => {
  it("keeps the MOSS target, URL, commercial model and saved voice for an explicit MOSS pin", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const cfg = config({ caps: fixedCall(MOSS_MODEL), live: { voice: MOSS_VOICE } });
    const target = liveDomesticSettings(cfg);
    expect(target).toEqual({ provider: "mengbot", name: "MengBot", endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: MOSS_MODEL });
    expect(target).not.toHaveProperty("gateway");
    expect(liveSettingsFor(cfg)).toMatchObject({ configured: true, provider: "mengbot", liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", liveModel: MOSS_MODEL, voice: MOSS_VOICE });
    expect(liveSettingsFor(cfg).activeVoice).toMatchObject({ track: "moss", model: MOSS_MODEL });
  });
});

describe("real relays this build cannot run are never reported as ready", () => {
  it("fails setup for an unavailable seed-realtime model with the gateway reason instead of falling back to MOSS", () => {
    setAiCatalogForTesting(gatewayCatalog({ modelRoutes: { ...ROUTES, [SEED_REALTIME_MODEL]: { ...ROUTES[SEED_REALTIME_MODEL]!, available: false, reason: "上游未授权" } } }), "aggregate");
    const cfg = config({ caps: fixedCall(SEED_REALTIME_MODEL) });
    expect(liveDomesticSettings(cfg)).toBeNull();
    const settings = liveCallSettings(cfg);
    expect(settings.setupProblem).toEqual(expect.any(String));
    expect(settings.configured).toBe(false);
    expect(liveSetupProblem(cfg)).toContain("已上架 · 当前不可用");
    expect(liveSetupProblem(cfg)).toContain("上游未授权");
    expect(liveSettingsFor(cfg).configured).toBe(false);
  });

  it("gives the gateway's own availabilityReason when a pinned Seeduplex relay is declared unavailable", () => {
    setAiCatalogForTesting(gatewayCatalog({ modelRoutes: { ...ROUTES, [DUPLEX_MODEL]: { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: false, reason: "上游线路未授权" } } }), "aggregate");
    const cfg = config({ caps: fixedCall(DUPLEX_MODEL) });
    expect(liveDomesticSettings(cfg)).toBeNull();
    expect(liveCallSettings(cfg)).toMatchObject({ configured: false, setupProblem: expect.stringContaining("上游线路未授权") });
    expect(liveCallSettings(cfg).setupProblem).toContain("已上架 · 当前不可用");
  });

  it("fails setup for an aggregate call model that is absent from the catalogue", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const cfg = config({ caps: fixedCall("doubao-seed-asr-realtime-2.0") });
    expect(liveDomesticSettings(cfg)).toBeNull();
    expect(liveSetupProblem(cfg)).toContain("没有在网关实时目录中声明可用线路");
    expect(liveSettingsFor(cfg).configured).toBe(false);
  });

  it("keeps an automatic call off a non-executable relay and falls back to MOSS only when Seeduplex is unavailable", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    expect(liveDomesticSettings(config())?.model).toBe(DUPLEX_MODEL);
    setAiCatalogForTesting(gatewayCatalog({ modelRoutes: { ...ROUTES, [DUPLEX_MODEL]: { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: false, reason: "上游线路未授权" } } }), "aggregate");
    expect(liveDomesticSettings(config())).toEqual({ provider: "mengbot", name: "MengBot", endpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: MOSS_MODEL });
  });
});

describe("the vendor-direct Volcengine Seeduplex provider is untouched by gateway routing", () => {
  it("keeps its own address, published wire model and dedicated speech key even when a gateway Seeduplex model is available", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const cfg = config({
      caps: fixedCall(DUPLEX_MODEL),
      live: { provider: "volcengine", volcengineKey: "volc-speech-secret", keyFor: "domestic:openspeech.bytedance.com", voice: SEEDUPLEX_VOICE },
    });
    expect(liveDomesticSettings(cfg)).toEqual({
      provider: "volcengine", name: "火山引擎 豆包 Seeduplex",
      endpoint: "wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue", model: "1.2.6.1",
    });
    expect(liveDomesticSettings(cfg)).not.toHaveProperty("gateway");
    expect(liveCallSettings(cfg)).toMatchObject({
      key: "volc-speech-secret", endpoint: null, setupProblem: null, configured: true, provider: "volcengine",
      liveEndpoint: "wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue", liveModel: "1.2.6.1", voice: SEEDUPLEX_VOICE,
    });
  });
});

describe("camera mode runs the aggregate on the SeedRealtime AV relay", () => {
  it("targets the declared AV route + wire model with the gateway token and seeds activeVoice as video", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const cfg = config({ live: { cameraMode: true, voice: MOSS_VOICE } });
    expect(liveDomesticSettings(cfg)).toEqual({
      provider: "mengbot", name: "MengBot", endpoint: GATEWAY_AV_URL, model: SEED_REALTIME_MODEL,
      gateway: { protocol: "seed-realtime", endpoint: GATEWAY_AV_URL, wireModel: "1.3.0.0", name: "MengBot 聚合 · SeedRealtime" },
    });
    const settings = liveCallSettings(cfg);
    expect(settings).toMatchObject({
      key: "mb-gateway-token", endpoint: null, setupProblem: null, configured: true, keySource: "live", provider: "mengbot",
      liveEndpoint: GATEWAY_AV_URL, liveModel: SEED_REALTIME_MODEL, voice: SEEDUPLEX_DEFAULT_VOICE, cameraMode: true,
    });
    // The catalogue's camera status and price are exposed to the settings switch without any credential.
    expect(settings.camera).toEqual({ model: SEED_REALTIME_MODEL, available: true });
    expect(settings.activeVoice).toMatchObject({ track: "seeduplex", providerName: "MengBot 聚合 · SeedRealtime", model: SEED_REALTIME_MODEL, video: true });
    expect(settings.activeVoice?.voices.some((voice) => voice.id === SEEDUPLEX_VOICE)).toBe(true);
    expect(settings.activeVoice?.voices.some((voice) => voice.id === MOSS_VOICE)).toBe(false);
    expect(JSON.stringify(liveSettingsForClient(liveSettingsFor(cfg)))).not.toContain("mb-gateway-token");
  });

  it("leaves camera off by default: same catalogue still resolves pure voice to Seeduplex with camera listed as available", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const settings = liveSettingsFor(config());
    expect(settings).toMatchObject({ configured: true, liveModel: DUPLEX_MODEL, camera: { model: SEED_REALTIME_MODEL, available: true } });
    expect(settings).not.toHaveProperty("cameraMode");
    expect(settings.activeVoice).not.toHaveProperty("video");
  });

  it("keeps camera mode off Seeduplex/MOSS when the directory marks SeedRealtime unavailable or audio-only", () => {
    setAiCatalogForTesting(gatewayCatalog({ modelRoutes: { ...ROUTES, [SEED_REALTIME_MODEL]: { ...ROUTES[SEED_REALTIME_MODEL]!, available: false, reason: "上游未授权" } } }), "aggregate");
    const cfg = config({ live: { cameraMode: true } });
    expect(liveDomesticSettings(cfg)).toBeNull();
    expect(liveSetupProblem(cfg)).toContain("摄像头模式当前不可用");
    expect(liveSetupProblem(cfg)).toContain("上游未授权");
    expect(liveSettingsFor(cfg)).toMatchObject({ configured: false, cameraMode: true, camera: { available: false, reason: expect.stringContaining("上游未授权") } });
    // A route that declares no video support is listed as unavailable for the camera switch too.
    setAiCatalogForTesting(gatewayCatalog({ modelRoutes: { ...ROUTES, [SEED_REALTIME_MODEL]: { ...ROUTES[SEED_REALTIME_MODEL]!, supportsVideo: false } } }), "aggregate");
    expect(liveDomesticSettings(cfg)).toBeNull();
    expect(liveSettingsFor(cfg).camera).toMatchObject({ available: false, reason: expect.stringContaining("不支持摄像头") });
  });

  it("never overrides an explicit audio-only pin or a vendor-direct provider with camera mode", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const pinnedMoss = config({ caps: fixedCall(MOSS_MODEL), live: { cameraMode: true } });
    expect(liveDomesticSettings(pinnedMoss)).toBeNull();
    expect(liveSetupProblem(pinnedMoss)).toContain("摄像头模式只能使用 Doubao-Seed-Realtime-1.0");
    expect(liveSettingsFor(pinnedMoss).configured).toBe(false);
    // The settings switch itself is told why the pinned audio-only model cannot run camera mode.
    expect(liveSettingsFor(pinnedMoss).camera).toMatchObject({ available: false, reason: expect.stringContaining("不支持摄像头") });
    // With camera off, the same pinned MOSS model remains a valid pure-voice call and camera is merely an option for auto.
    expect(liveSettingsFor(config({ caps: fixedCall(MOSS_MODEL) })).configured).toBe(true);
    const direct = config({ live: { provider: "volcengine", cameraMode: true, volcengineKey: "volc-speech-secret", keyFor: "domestic:openspeech.bytedance.com", voice: SEEDUPLEX_VOICE } });
    expect(liveDomesticSettings(direct)).toBeNull();
    expect(liveSetupProblem(direct)).toContain("摄像头模式目前只支持 MengBot 聚合");
    // A fixed SeedRealtime pin with camera mode on resolves to the same AV relay.
    const pinnedAv = config({ caps: fixedCall(SEED_REALTIME_MODEL), live: { cameraMode: true } });
    expect(liveDomesticSettings(pinnedAv)?.gateway).toEqual({ protocol: "seed-realtime", endpoint: GATEWAY_AV_URL, wireModel: "1.3.0.0", name: "MengBot 聚合 · SeedRealtime" });
    // The direct Volcengine provider stays byte-for-byte on its own official endpoint when camera mode is off.
    expect(liveDomesticSettings({ ...direct, live: { ...direct.live, cameraMode: false } })).toMatchObject({ provider: "volcengine", model: "1.2.6.1" });
  });
});
describe("manual Camera/Desktop requests select SeedRealtime only for that call without saving a choice", () => {
  it("turns a default pure-voice Seeduplex config into a SeedRealtime AV target for camera or desktop, leaving the original saved config untouched", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const saved = config({ live: { voice: MOSS_VOICE } });
    const before = JSON.stringify(saved);
    expect(liveDomesticSettings(saved)?.gateway).toMatchObject({ protocol: "seeduplex" });
    for (const source of ["camera", "desktop"] as const) {
      const callCfg = liveConfigForManualVideo(saved, source);
      expect(callCfg).not.toBe(saved);
      expect(callCfg.live?.cameraMode).toBe(true);
      expect(callCfg.ai?.caps?.call).toEqual({ mode: "auto" });
      expect(liveDomesticSettings(callCfg)).toEqual({
        provider: "mengbot", name: "MengBot", endpoint: GATEWAY_AV_URL, model: SEED_REALTIME_MODEL,
        gateway: { protocol: "seed-realtime", endpoint: GATEWAY_AV_URL, wireModel: "1.3.0.0", name: "MengBot 聚合 · SeedRealtime" },
      });
      expect(liveCallSettings(callCfg).key).toBe("mb-gateway-token");
      // Per-call view only: the persisted object and a later normal call still choose Seeduplex pure voice.
      expect(JSON.stringify(saved)).toBe(before);
      expect(saved.live?.cameraMode).toBeUndefined();
      expect(liveDomesticSettings(saved)?.gateway).toMatchObject({ protocol: "seeduplex" });
    }
    expect(liveConfigForManualVideo(saved, undefined)).toBe(saved);
    expect(liveConfigForManualVideo(saved, null)).toBe(saved);
  });

  it("lets a manual camera/desktop tap override an audio-only MOSS/Seeduplex pin for this call only; the saved pin stays MOSS for the next call", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    for (const pinned of [fixedCall(MOSS_MODEL), fixedCall(DUPLEX_MODEL)]) {
      const saved = config({ caps: pinned, live: { voice: MOSS_VOICE } });
      expect(liveDomesticSettings(saved)?.gateway).not.toMatchObject({ protocol: "seed-realtime" });
      const callCfg = liveConfigForManualVideo(saved, "desktop");
      expect(callCfg.ai?.caps?.call).toEqual({ mode: "auto" });
      expect(liveDomesticSettings(callCfg)?.gateway).toEqual({ protocol: "seed-realtime", endpoint: GATEWAY_AV_URL, wireModel: "1.3.0.0", name: "MengBot 聚合 · SeedRealtime" });
      expect(saved.ai?.caps?.call).toEqual(pinned.call);
      expect(liveDomesticSettings(saved)?.gateway?.protocol).not.toBe("seed-realtime");
    }
  });

  it("never invents a fallback when SeedRealtime is unavailable or the saved provider is vendor-direct", () => {
    const unavailable = { ...ROUTES[SEED_REALTIME_MODEL]!, available: false } as CapabilityModelRoute;
    setAiCatalogForTesting(gatewayCatalog({ modelRoutes: { ...ROUTES, [SEED_REALTIME_MODEL]: unavailable } }), "aggregate");
    const saved = config({ live: { voice: MOSS_VOICE } });
    expect(liveDomesticSettings(saved)?.gateway?.protocol).toBe("seeduplex");
    expect(liveDomesticSettings(liveConfigForManualVideo(saved, "camera"))).toBeNull();
    expect(liveDomesticSettings(liveConfigForManualVideo(saved, "desktop"))).toBeNull();
    // Vendor-direct deployment is not silently rerouted to the aggregate relay by a manual request.
    const direct = config({ live: { provider: "volcengine", voice: "", liveEndpoint: "wss://openspeech.bytedance.com/api/v3/realtime", liveModel: "1.2.6.1" } });
    expect(liveDomesticSettings(direct)).toMatchObject({ provider: "volcengine" });
    expect(liveDomesticSettings(liveConfigForManualVideo(direct, "camera"))).toBeNull();
  });
});

describe("a chat model pinned as the call line is reported as not wired, never in effect", () => {
  it("fails live setup with the no-realtime-route message and offers no fallback target", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    for (const model of ["qwen4-35b-a3b", "doubao-seed-2-2-turbo-261215"]) {
      const cfg = config({ caps: fixedCall(model) });
      expect(liveDomesticSettings(cfg)).toBeNull();
      const settings = liveCallSettings(cfg);
      expect(settings.setupProblem).toContain("该通话模型没有在网关实时目录中声明可用线路");
      expect(settings.configured).toBe(false);
    }
    // A real relay pin in the same catalogue still configures normally.
    expect(liveSettingsFor(config({ caps: fixedCall(DUPLEX_MODEL) })).configured).toBe(true);
  });
});

