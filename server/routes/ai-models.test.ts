import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "../config.ts";
import { setAiCatalogForTesting } from "../ai-model-resolver.ts";
import { VENDOR_BUNDLES, type VendorBundle } from "../model-catalog/capability-bundles.ts";
import { setModelDirectoryForTesting } from "../model-catalog/model-directory.ts";
import { catalogOfferRow, createAiModelRoutes, desktopActionModelIds, mergeDesktopActionCallRows, orderCallOffers, priceUnitLabel, staticCatalogRow, withClientReadiness } from "./ai-models.ts";

describe("the word after a price", () => {
  it("names the unit the gateway declared, and falls back to 次", () => {
    expect(priceUnitLabel("image")).toBe("张");
    expect(priceUnitLabel("1k_chars")).toBe("千字");
    expect(priceUnitLabel("minute")).toBe("分钟");
    expect(priceUnitLabel("second")).toBe("秒");
    for (const other of ["call", "video", "", undefined, null, 3]) expect(priceUnitLabel(other), String(other)).toBe("次");
  });
});

describe("the model catalogue without a gateway credential", () => {
  const configPath = () => join(DATA_DIR, "config.json");
  const callModels = async (options: Parameters<typeof createAiModelRoutes>[0] = {}) => {
    const route = createAiModelRoutes(options);
    let status = 0;
    let body: Record<string, unknown> | null = null;
    const headers: Record<string, string> = {};
    const ctx = {
      req: {} as never,
      res: { setHeader: (name: string, value: string) => { headers[name] = value; } } as never,
      url: new URL("http://127.0.0.1/api/ai-models"),
      path: "/api/ai-models",
      method: "GET",
      auth: {} as never,
      json: ((_res: unknown, code: number, value: Record<string, unknown>) => { status = code; body = value; return Promise.resolve(); }) as never,
      readBody: (async () => "") as never,
    };
    await route(ctx);
    return { status, body: body as unknown as { origin: string; capabilities: { chat: Array<Record<string, unknown>>; image: unknown[]; video: unknown[]; call: Array<Record<string, unknown>>; voice: { tts: unknown[]; asr: unknown[] }; judge: unknown[] }; recent: unknown[] }, headers };
  };

  it("returns no aggregate offers or cache when signed out, but keeps the person's own chat instance", async () => {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(configPath(), JSON.stringify({
      mengbotAccount: { connected: false },
      instances: {
        mine: { driver: "openai-compat", displayName: "My own gateway", access: "api", enabled: true, config: { model: "my-own-chat" } },
        // The app-managed account instance is account data: even if still enabled it must not leak out.
        mengbotAccount: { driver: "openai-compat", displayName: "MengBot account", access: "api", enabled: true, config: { model: "account-chat" } },
        off: { driver: "openai-compat", displayName: "Disabled own", access: "api", enabled: false, config: { model: "disabled-chat" } },
      },
    }));
    try {
      const { status, body, headers } = await callModels();
      expect(status).toBe(200);
      expect(headers["cache-control"]).toBe("no-store");
      expect(body.origin).toBe("aggregate");
      expect(body.capabilities.chat).toEqual([{ id: "own:mine/my-own-chat", model: "my-own-chat", label: "My own gateway · my-own-chat", provider: "mine", operation: "chat", source: "own", connected: true, modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true }]);
      expect(body.capabilities.image).toEqual([]);
      expect(body.capabilities.video).toEqual([]);
      expect(body.capabilities.call).toEqual([]);
      expect(body.capabilities.voice).toEqual({ tts: [], asr: [] });
      expect(body.capabilities.judge).toEqual([]);
      expect(body.recent).toEqual([]);
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("mb:");
      expect(serialized).not.toContain("account-chat");
      expect(serialized).not.toContain("disabled-chat");
    } finally {
      rmSync(configPath(), { force: true });
    }
  });

  it("answers with empty aggregate buckets when there is no config at all", async () => {
    rmSync(configPath(), { force: true });
    const { status, body } = await callModels();
    expect(status).toBe(200);
    expect(body.capabilities.chat).toEqual([]);
    expect(body.capabilities.image).toEqual([]);
    expect(body.capabilities.judge).toEqual([]);
    expect(body.recent).toEqual([]);
  });

  it("advertises a registry-discovered realtime model saved in typedModels only while the live catalog still offers it", async () => {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(configPath(), JSON.stringify({
      mengbotAccount: { connected: false },
      instances: {
        mine: {
          driver: "openai-compat", displayName: "Mine", access: "api", enabled: true, config: { model: "plain-default" },
          typedModels: ["dyn-rt"], modelTypes: { "dyn-rt": "realtime", "ghost-rt": "realtime" },
        },
      },
    }));
    let live = ["plain-default", "dyn-rt"];
    try {
      const present = await callModels({ liveModels: () => live });
      expect(present.status).toBe(200);
      expect(present.body.capabilities.call.map((row) => row.id)).toEqual(["own:mine/dyn-rt"]);
      expect(present.body.capabilities.call[0]).toMatchObject({ model: "dyn-rt", operation: "call", source: "own", connected: true, modelType: "realtime", declaredType: "realtime", typeSource: "declared", routable: true });
      // Not an extra/default, so it is never advertised as ordinary chat and its realtime declaration does not touch config.model.
      expect(present.body.capabilities.chat.map((row) => row.id)).toEqual(["own:mine/plain-default"]);
      expect(JSON.stringify(present.body)).not.toContain("ghost-rt");

      // Registry refresh drops the discovered model: the persisted snapshot no longer advertises a callable row.
      live = ["plain-default"];
      const removed = await callModels({ liveModels: () => live });
      expect(removed.status).toBe(200);
      expect(removed.body.capabilities.call).toEqual([]);
      const serialized = JSON.stringify(removed.body);
      expect(serialized).not.toContain("dyn-rt");
      expect(serialized).not.toContain("ghost-rt");
    } finally {
      rmSync(configPath(), { force: true });
    }
  });

  it("lists only effective chat models under chat and puts routable realtime-typed own models under call with type metadata", async () => {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(configPath(), JSON.stringify({
      mengbotAccount: { connected: false },
      instances: {
        mine: {
          driver: "openai-compat", displayName: "Mine", access: "api", enabled: true, config: { model: "chat-main" },
          extraModels: ["rt-main", "rt-extra"], disabledModels: ["disabled-rt"],
          modelTypes: { "chat-main": "chat", "rt-main": "realtime", "rt-extra": "realtime", "disabled-rt": "realtime", "ghost-rt": "realtime" },
        },
        rtDefault: { driver: "openai-compat", displayName: "RT only", access: "api", enabled: true, config: { model: "only-rt" }, modelTypes: { "only-rt": "realtime" } },
        plain: { driver: "openai-compat", displayName: "Plain", access: "api", enabled: true, config: { model: "plain-chat" } },
        hiddenRt: { driver: "openai-compat", displayName: "Hidden", access: "api", enabled: true, hidden: true, config: { model: "hidden-rt" }, modelTypes: { "hidden-rt": "realtime" } },
        offRt: { driver: "openai-compat", displayName: "Off", access: "api", enabled: false, config: { model: "off-rt" }, modelTypes: { "off-rt": "realtime" } },
        claudeish: { driver: "claudeAgent", displayName: "Claude", access: "subscription", enabled: true, config: { model: "c-rt" }, modelTypes: { "c-rt": "realtime" } },
      },
    }));
    try {
      const { status, body } = await callModels();
      expect(status).toBe(200);
      expect(body.capabilities.chat.map((row) => row.id)).toEqual(["own:mine/chat-main", "own:plain/plain-chat"]);
      expect(body.capabilities.chat.find((row) => row.id === "own:mine/chat-main")).toMatchObject({
        modelType: "chat", declaredType: "chat", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true, operation: "chat", source: "own", connected: true,
      });
      const plain = body.capabilities.chat.find((row) => row.id === "own:plain/plain-chat")!;
      expect(plain).toMatchObject({ modelType: "chat", typeSource: "adapter", availableTypes: ["chat", "realtime"], routable: true });
      expect(plain).not.toHaveProperty("declaredType");
      expect(body.capabilities.call.map((row) => row.id)).toEqual(["own:mine/rt-extra", "own:mine/rt-main", "own:rtDefault/only-rt"]);
      for (const row of body.capabilities.call) {
        expect(row).toMatchObject({ operation: "call", source: "own", connected: true, modelType: "realtime", declaredType: "realtime", typeSource: "declared", availableTypes: ["chat", "realtime"], routable: true });
      }
      expect(body.capabilities.call.find((row) => row.id === "own:mine/rt-main")).toMatchObject({ model: "rt-main", label: "Mine · rt-main", provider: "mine" });
      const serialized = JSON.stringify(body);
      for (const hidden of ["disabled-rt", "ghost-rt", "hidden-rt", "off-rt", "c-rt", "account-chat"]) expect(serialized).not.toContain(hidden);
      expect(body.capabilities.call.some((row) => row.id === "own:rtDefault/only-rt")).toBe(true);
      expect(body.capabilities.chat.some((row) => row.id === "own:rtDefault/only-rt")).toBe(false);
      expect(body.capabilities.chat.some((row) => row.id === "own:mine/rt-main")).toBe(false);
    } finally {
      rmSync(configPath(), { force: true });
    }
  });
});

describe("aggregate offer rows keep sales state and real-traffic readiness separate", () => {
  const base = {
    modelId: "deepseek-v4-1-flash-261214",
    displayName: "DeepSeek V4.1 Flash",
    vendor: "deepseek",
    available: true,
    availabilityReason: null,
    availabilityScope: "catalog",
    upstreamHealth: { status: "ok", healthChecked: true, checkedAt: "2026-12-21T00:00:00Z" },
  };
  const verified = { state: "verified", routeReady: true, reason: null, reasonCodes: [], recent: { windowHours: 24, success: 12, error: 0 }, observedAt: "2026-12-21T05:00:00Z", stale: false, source: "traffic" };

  it("explicit true stays boolean true and passes readiness/health structures through untouched", () => {
    const row = catalogOfferRow({ ...base, readiness: verified }, "chat");
    expect(row).toMatchObject({ id: "mb:deepseek-v4-1-flash-261214", model: "deepseek-v4-1-flash-261214", operation: "chat", available: true, availabilityReason: null, reason: null });
    expect(row.readiness).toBe(verified);
    expect(row.upstreamHealth).toBe(base.upstreamHealth);
    expect(row.availabilityScope).toBe("catalog");
  });

  it.each([
    ["degraded", true, "近期真实调用失败"],
    ["unavailable", false, "当前账号未获模型授权"],
    ["unknown", true, "尚无近期真实调用样本"],
  ] as const)("%s readiness is preserved without turning it into verified", (state, routeReady, reason) => {
    const readiness = { state, routeReady, reason, source: "traffic" };
    const row = catalogOfferRow({ ...base, readiness }, "chat");
    expect(row.available).toBe(true);
    expect(row.readiness).toBe(readiness);
    expect((row.readiness as { state: string }).state).not.toBe("verified");
  });

  it("passes a non-applicable readiness object through intact (routeReady:null, source/reasonCodes retained)", () => {
    const readiness = { state: "unknown", applicable: false, routeReady: null, reason: null, reasonCodes: ["not_gateway_routed"], recent: { windowHours: 24, success: null, error: null }, observedAt: null, stale: false, source: "not_applicable" };
    const row = catalogOfferRow({ ...base, readiness }, "image");
    expect(row.available).toBe(true);
    expect(row.availabilityReason).toBeNull();
    expect(row.reason).toBeNull();
    expect(row.readiness).toBe(readiness);
    expect(row.readiness).toMatchObject({ applicable: false, routeReady: null, source: "not_applicable", reasonCodes: ["not_gateway_routed"] });
  });

  it("explicit false carries the exact same reason in both compatibility fields", () => {
    const row = catalogOfferRow({ ...base, available: false, availabilityReason: "待定价", reason: "ignored alias" }, "chat");
    expect(row).toMatchObject({ available: false, availabilityReason: "待定价", reason: "待定价" });
  });

  it("missing available is never defaulted to healthy", () => {
    const { available: _omit, ...legacyWithoutState } = base;
    const row = catalogOfferRow({ ...legacyWithoutState, availabilityReason: undefined }, "chat");
    expect(row.available).toBe(false);
    expect(row.availabilityReason).toBe("网关未提供可用性状态");
    expect(row.reason).toBe(row.availabilityReason);
    expect(row.readiness).toBeUndefined();
  });

  it("legacy apikey true without readiness remains sellable but carries no verified readiness", () => {
    const row = catalogOfferRow({ modelId: "legacy-model", available: true }, "chat");
    expect(row).toMatchObject({ available: true, availabilityReason: null, reason: null });
    expect(row.readiness).toBeUndefined();
  });

  it("static fallback is explicitly unverified/unavailable and never pretends it probed upstream", () => {
    const row = staticCatalogRow({ id: "mb:old", model: "old", label: "Old", available: true }, "chat", "¥1/次");
    expect(row).toMatchObject({ id: "mb:old", available: false, availabilityReason: "离线目录，可用性尚未确认", reason: "离线目录，可用性尚未确认", price: "¥1/次" });
    expect(row.readiness).toMatchObject({ state: "unknown", routeReady: false, source: "static" });
  });
});

describe("offers the gateway sells but this client cannot yet run stay visible and disabled", () => {
  const gateway: VendorBundle[] = [{
    id: "mengbot", name: "MengBot 聚合", keyUrl: "", docsUrl: "",
    capabilities: {
      chat: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash", auth: "bearer", protocol: "openai-chat" },
      realtime: {
        baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "moss-vl-realtime-1.0", auth: "bearer", protocol: "moss-live",
        models: ["doubao-seed-duplex-1.2.6.1", "moss-vl-realtime-1.0"],
        modelRoutes: {
          "moss-vl-realtime-1.0": { protocol: "moss-live", path: "/api/v1/realtime", available: true },
          "doubao-seed-duplex-1.2.6.1": { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true },
          "doubao-seed-realtime-1.0": { protocol: "seed-realtime", driver: "volc-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, available: true },
        },
      },
      tts: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "minimax-speech-2.8-hd", auth: "bearer", protocol: "openai-speech", models: ["minimax-speech-2.8-hd"], voices: [{ id: "female-shaonv", label: "女声·少女" }] },
      asr: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "wand-asr-v1", auth: "bearer", protocol: "openai-transcribe", models: ["wand-asr-v1"] },
    },
  }, ...VENDOR_BUNDLES];
  const verified = { state: "verified", routeReady: true, reason: null, source: "traffic" };
  const offer = (model: string, extra: Record<string, unknown> = {}) => ({ modelId: model, displayName: model, available: true, availabilityReason: null, readiness: verified, ...extra });

  afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

  it("keeps executable realtime relays ready and refuses every offer the client cannot drive", () => {
    setAiCatalogForTesting(gateway, "aggregate");
    const moss = catalogOfferRow(offer("moss-vl-realtime-1.0"), "call");
    expect(moss).toMatchObject({ model: "moss-vl-realtime-1.0", available: true, availabilityReason: null });
    expect(moss.readiness).toBe(verified);
    const duplex = catalogOfferRow(offer("doubao-seed-duplex-1.2.6.1", { capability: "realtime", x_protocol: "seeduplex", x_realtime: { path: "/api/v1/realtime/volc-duplex", wire_model: "1.2.6.1" } }), "call");
    expect(duplex).toMatchObject({ model: "doubao-seed-duplex-1.2.6.1", available: true });
    expect(duplex.readiness).toBe(verified);

    // SeedRealtime is now driven by the AV connector: available from the directory and executable, so the offer is ready.
    const seedRealtime = catalogOfferRow(offer("doubao-seed-realtime-1.0", { capability: "realtime", x_protocol: "seed-realtime" }), "call");
    expect(seedRealtime).toMatchObject({ id: "mb:doubao-seed-realtime-1.0", available: true, availabilityReason: null });
    expect(seedRealtime.readiness).toBe(verified);
    // An ASR-named realtime offer is not a call model even though the gateway marked it available.
    const seedAsr = catalogOfferRow(offer("seed-asr-realtime-2.0", { x_protocol: "openai-ws" }), "call");
    expect(seedAsr).toMatchObject({ available: false });
    expect(seedAsr.readiness).toMatchObject({ state: "unavailable" });
    expect(JSON.stringify(seedAsr)).not.toContain("verified");
    // Not in the catalogue at all: still listed, still disabled, with a reason.
    const unknown = catalogOfferRow(offer("future-realtime-9"), "call");
    expect(unknown).toMatchObject({ model: "future-realtime-9", available: false, readiness: { state: "unavailable", source: "client" } });
    expect(String(unknown.reason)).toContain("尚未接入");
    // A gateway refusal on an executable relay is never upgraded.
    const refused = catalogOfferRow({ ...offer("doubao-seed-duplex-1.2.6.1"), available: false, availabilityReason: "待定价" }, "call");
    expect(refused).toMatchObject({ available: false, availabilityReason: "待定价", reason: "待定价" });
  });

  it("keeps a directory-declared unavailable SeedRealtime offer disabled with its own reason and no verified badge", () => {
    const [ours] = gateway;
    const realtime = ours!.capabilities.realtime!;
    setAiCatalogForTesting([{ ...ours!, capabilities: { ...ours!.capabilities, realtime: { ...realtime, modelRoutes: { ...realtime.modelRoutes, "doubao-seed-realtime-1.0": { ...realtime.modelRoutes!["doubao-seed-realtime-1.0"]!, available: false, reason: "上游未授权" } } } } }, ...VENDOR_BUNDLES], "aggregate");
    const unavailable = catalogOfferRow(offer("doubao-seed-realtime-1.0", { capability: "realtime" }), "call");
    expect(unavailable).toMatchObject({ id: "mb:doubao-seed-realtime-1.0", available: false });
    expect(String(unavailable.reason)).toContain("上游未授权");
    expect(unavailable.availabilityReason).toBe(unavailable.reason);
    expect(unavailable.readiness).toMatchObject({ state: "unavailable", routeReady: false, source: "client" });
  });

  it("refuses speech offers the model catalogue has not published for execution, without a hardcoded new-model allowlist", () => {
    setAiCatalogForTesting(gateway, "aggregate");
    const tts = (model: string) => catalogOfferRow(offer(model), "tts");
    const asr = (model: string) => catalogOfferRow(offer(model), "asr");
    expect(tts("minimax-speech-2.8-hd")).toMatchObject({ available: true, availabilityReason: null });
    expect(asr("wand-asr-v1")).toMatchObject({ available: true, availabilityReason: null });
    for (const model of ["doubao-seed-tts-3.0", "seed-tts-2.0"]) {
      const row = tts(model);
      expect(row, model).toMatchObject({ id: `mb:${model}`, available: false, readiness: { state: "unavailable", source: "client" } });
      expect(String(row.reason), model).toMatch(/语音合成/);
      expect(String(row.availabilityReason), model).toBe(row.reason);
    }
    for (const model of ["volc.bigtts.asr.v2", "seed-asr-realtime-2.0"]) {
      const row = asr(model);
      expect(row, model).toMatchObject({ id: `mb:${model}`, available: false, readiness: { state: "unavailable", source: "client" } });
      expect(String(row.reason), model).toMatch(/语音识别/);
    }
  });

  it("leaves chat (and other untouched operations) exactly as the gateway reported them", () => {
    setAiCatalogForTesting(gateway, "aggregate");
    const chat = catalogOfferRow(offer("mengbot-deepseek-flash"), "chat");
    // withClientReadiness is a no-op for chat and never mutates the row.
    expect(withClientReadiness(chat, "chat")).toBe(chat);
    expect(withClientReadiness(chat, "chat")).toMatchObject({ available: true, readiness: verified });
  });
});
describe("realtime offer rows carry directory pricing and the Seeduplex-first recommendation", () => {
  const gateway: VendorBundle[] = [{
    id: "mengbot", name: "MengBot 聚合", keyUrl: "", docsUrl: "",
    capabilities: {
      realtime: {
        baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "moss-vl-realtime-1.0", auth: "bearer", protocol: "moss-live",
        models: ["doubao-seed-duplex-1.2.6.1", "doubao-seed-realtime-1.0", "moss-vl-realtime-1.0"],
        modelRoutes: {
          "moss-vl-realtime-1.0": { protocol: "moss-live", path: "/api/v1/realtime", available: true },
          "doubao-seed-duplex-1.2.6.1": { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true },
          "doubao-seed-realtime-1.0": { protocol: "seed-realtime", driver: "volc-realtime", engine: "volc-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, available: true },
        },
      },
    },
  }, ...VENDOR_BUNDLES];
  const DIRECTORY = [
    { id: "doubao-seed-duplex-1.2.6.1", x_capability: "realtime", x_protocol: "seeduplex",
      pricing: { unit: "1M_tokens", billing_mode: "official_tokens", official: true, components: [
        { meter: "input_text", price_cny: 10, unit: "1M_tokens" }, { meter: "audio_input", price_cny: 80, unit: "1M_tokens" },
        { meter: "cached_input", price_cny: 5, unit: "1M_tokens" }, { meter: "output_text", price_cny: 80, unit: "1M_tokens" },
        { meter: "audio_output", price_cny: 300, unit: "1M_tokens" },
      ] },
      x_realtime: { protocol: "seeduplex", driver: "seeduplex", engine: "volc", path: "/api/v1/realtime/volc-duplex", wire_model: "1.2.6.1", supports_video: false, billing: "official_tokens" } },
    { id: "moss-vl-realtime-1.0", x_capability: "realtime", x_protocol: "moss-live",
      pricing: { unit: "minute", current: { per_unit: 0.25 }, tiered: { tiers: [{ tier: "active", cny: 0.25, unit: "minute" }] } },
      x_realtime: { protocol: "moss-live", driver: "moss-live", engine: "moss", path: "/api/v1/realtime", supports_video: false, billing: "active_standby" } },
    { id: "doubao-seed-realtime-1.0", x_capability: "realtime", x_protocol: "seed-realtime",
      pricing: { unit: "minute", billing_mode: "official_voice_video", components: [{ meter: "voice", price_cny: 0.2, unit: "minute" }, { meter: "video", price_cny: 0.4, unit: "minute" }] },
      x_realtime: { protocol: "seed-realtime", driver: "volc-realtime", engine: "volc-realtime", path: "/api/v1/realtime/volc-realtime", wire_model: "1.3.0.0", supports_video: true, billing: "official_voice_video" } },
  ];
  const verified = { state: "verified", routeReady: true, reason: null, source: "traffic" };
  const offer = (model: string, extra: Record<string, unknown> = {}) => ({ modelId: model, displayName: model, available: true, availabilityReason: null, readiness: verified, ...extra });

  afterEach(() => { setAiCatalogForTesting(VENDOR_BUNDLES, "static"); setModelDirectoryForTesting(null); });

  it("shows Seeduplex official token components, MOSS active price and SeedRealtime voice/video tiers from the directory", () => {
    setAiCatalogForTesting(gateway, "aggregate");
    setModelDirectoryForTesting(DIRECTORY);
    const duplex = catalogOfferRow(offer("doubao-seed-duplex-1.2.6.1", { capability: "realtime", realtime: { billing: "official_tokens" } }), "call");
    expect(duplex).toMatchObject({ model: "doubao-seed-duplex-1.2.6.1", available: true, price: "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额" });
    const moss = catalogOfferRow(offer("moss-vl-realtime-1.0", { capability: "realtime", realtime: { billing: "active_standby" } }), "call");
    expect(moss).toMatchObject({ available: true, price: "活跃 ¥0.25/分钟" });
    // SeedRealtime is selectable now that the AV connector exists; its camera price comes from the same directory.
    const seedRealtime = catalogOfferRow(offer("doubao-seed-realtime-1.0", { capability: "realtime", realtime: { billing: "official_voice_video" } }), "call");
    expect(seedRealtime).toMatchObject({ available: true, availabilityReason: null, price: "仅语音 ¥0.20/分钟；视频含语音 ¥0.40/分钟" });
    expect(seedRealtime.reason).toBeNull();
    for (const value of [duplex.price, moss.price, seedRealtime.price]) expect(String(value)).not.toMatch(/¥1(\.00)?\/|¥?0\.35/);
  });

  it("formats an offer's own realtime components when the directory snapshot is not loaded yet", () => {
    setAiCatalogForTesting(gateway, "aggregate");
    const duplex = catalogOfferRow(offer("doubao-seed-duplex-1.2.6.1", { capability: "realtime", realtime: { billing: "official_tokens" }, price: { priced: true, cny: 10, unit: "1M_tokens", tiered: { tiers: [
      { tier: "input_text", cny: 10, unit: "1M_tokens" }, { tier: "audio_input", cny: 80, unit: "1M_tokens" }, { tier: "cached_input", cny: 5, unit: "1M_tokens" },
      { tier: "output_text", cny: 80, unit: "1M_tokens" }, { tier: "audio_output", cny: 300, unit: "1M_tokens" },
    ] } } }), "call");
    expect(duplex.price).toBe("官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额");
  });

  it("orders available pure-voice Seeduplex, MOSS, then SeedRealtime; unavailable or unsupported offers stay visible after them", () => {
    setAiCatalogForTesting(gateway, "aggregate");
    const rows = [
      { id: "mb:seed-asr-realtime-2.0", model: "seed-asr-realtime-2.0", available: false },
      { id: "mb:doubao-seed-realtime-1.0", model: "doubao-seed-realtime-1.0", available: true },
      { id: "mb:moss-vl-realtime-1.0", model: "moss-vl-realtime-1.0", available: true },
      { id: "mb:doubao-seed-duplex-1.2.6.1", model: "doubao-seed-duplex-1.2.6.1", available: true },
    ];
    // Camera-capable SeedRealtime is selectable but never recommended above the pure-voice Seeduplex line.
    expect(orderCallOffers(rows).map((row) => row.id)).toEqual(["mb:doubao-seed-duplex-1.2.6.1", "mb:moss-vl-realtime-1.0", "mb:doubao-seed-realtime-1.0", "mb:seed-asr-realtime-2.0"]);
    // An unavailable camera offer stays listed after the executable lines, with no recommendation.
    const cameraOff = rows.map((row) => row.id === "mb:doubao-seed-realtime-1.0" ? { ...row, available: false } : row);
    expect(orderCallOffers(cameraOff).map((row) => row.id)).toEqual(["mb:doubao-seed-duplex-1.2.6.1", "mb:moss-vl-realtime-1.0", "mb:seed-asr-realtime-2.0", "mb:doubao-seed-realtime-1.0"]);
    // A gateway-declared unavailable Seeduplex is never recommended: the available MOSS/SeedRealtime fallbacks lead, pure voice first.
    const fallback = rows.map((row) => row.id === "mb:doubao-seed-duplex-1.2.6.1" ? { ...row, available: false } : row);
    expect(orderCallOffers(fallback).map((row) => row.id)).toEqual(["mb:moss-vl-realtime-1.0", "mb:doubao-seed-realtime-1.0", "mb:seed-asr-realtime-2.0", "mb:doubao-seed-duplex-1.2.6.1"]);
  });
});

describe("one merged call shelf without call types", () => {
  const shelfGateway = [{
    id: "mengbot", name: "MengBot 聚合", keyUrl: "", docsUrl: "",
    capabilities: {
      realtime: {
        baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "moss-vl-realtime-1.0", auth: "bearer", protocol: "moss-live",
        models: ["doubao-seed-duplex-1.2.6.1", "doubao-seed-realtime-1.0", "moss-vl-realtime-1.0"],
        modelRoutes: {
          "moss-vl-realtime-1.0": { protocol: "moss-live", path: "/api/v1/realtime", available: true },
          "doubao-seed-duplex-1.2.6.1": { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true },
          "doubao-seed-realtime-1.0": { protocol: "seed-realtime", driver: "volc-realtime", engine: "volc-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, available: true },
        },
      },
    },
    useCases: [
      { id: "voice_assistant_desktop_control", kind: "voice_assistant_with_action_models", order: 2, models: ["doubao-seed-2-2-turbo-261215", "doubao-seed-evolving"] },
      { id: "voice_only_assistant_control", kind: "realtime_voice_only", order: 3, models: ["moss-vl-realtime-1.0"] },
    ],
  }, ...VENDOR_BUNDLES] as unknown as VendorBundle[];

  it("copies desktop-control chat offers into call while keeping their availability, price and chat rows untouched", () => {
    const chatRows = [
      { id: "mb:doubao-seed-2-2-turbo-261215", model: "doubao-seed-2-2-turbo-261215", operation: "chat", available: true, price: "¥3.00/M · ¥15.00/M" },
      { id: "mb:qwen4-35b-a3b", model: "qwen4-35b-a3b", operation: "chat", available: true, price: "¥0.40/M · ¥2.40/M" },
      { id: "mb:plain-chat", model: "plain-chat", operation: "chat", available: true },
    ];
    const callRows = [{ id: "mb:doubao-seed-duplex-1.2.6.1", model: "doubao-seed-duplex-1.2.6.1", operation: "call", available: true }];
    const merged = mergeDesktopActionCallRows(chatRows, callRows, new Set(["doubao-seed-2-2-turbo-261215", "qwen4-35b-a3b", "doubao-seed-duplex-1.2.6.1"]));
    expect(merged.map((row) => row.id)).toEqual(["mb:doubao-seed-duplex-1.2.6.1", "mb:doubao-seed-2-2-turbo-261215", "mb:qwen4-35b-a3b"]);
    expect(merged[1]).toMatchObject({ operation: "call", callSupported: false, available: true, price: "¥3.00/M · ¥15.00/M" });
    expect(merged[2]).toMatchObject({ operation: "call", callSupported: false, available: true });
    // The realtime relay row is not marked unsupported, and the chat shelf copy keeps no call flag.
    expect(merged[0]).not.toHaveProperty("callSupported");
    expect(chatRows[0]).toMatchObject({ operation: "chat" });
    expect(chatRows[0]).not.toHaveProperty("callSupported");
    expect(merged).toHaveLength(3);
  });

  it("lists available desktop action models after the preferred realtime lines and before unavailable offers", () => {
    setAiCatalogForTesting(shelfGateway, "aggregate");
    const rows = [
      { id: "mb:qwen-audio-3.1-live", model: "qwen-audio-3.1-live", available: false },
      { id: "mb:doubao-seed-duplex-1.2.6.1", model: "doubao-seed-duplex-1.2.6.1", available: true },
      { id: "mb:moss-vl-realtime-1.0", model: "moss-vl-realtime-1.0", available: true },
      { id: "mb:doubao-seed-realtime-1.0", model: "doubao-seed-realtime-1.0", available: true },
      { id: "mb:doubao-seed-2-2-turbo-261215", model: "doubao-seed-2-2-turbo-261215", available: true },
      { id: "mb:qwen4-35b-a3b", model: "qwen4-35b-a3b", available: true },
    ];
    expect(orderCallOffers(rows).map((row) => row.id)).toEqual([
      "mb:doubao-seed-duplex-1.2.6.1", "mb:moss-vl-realtime-1.0", "mb:doubao-seed-realtime-1.0",
      "mb:doubao-seed-2-2-turbo-261215", "mb:qwen4-35b-a3b", "mb:qwen-audio-3.1-live",
    ]);
  });

  it("derives desktop action models from the gateway use case and always includes qwen4-35b-a3b", () => {
    setAiCatalogForTesting(shelfGateway, "aggregate");
    const ids = desktopActionModelIds();
    expect(ids.has("doubao-seed-2-2-turbo-261215")).toBe(true);
    expect(ids.has("doubao-seed-evolving")).toBe(true);
    expect(ids.has("qwen4-35b-a3b")).toBe(true);
    expect(ids.has("moss-vl-realtime-1.0")).toBe(false);
  });
});


