// The gateway model directory: wire metadata, pricing sentences and cache behaviour. Fixtures mirror the live
// GET /api/v1/models?include=all answer; no network or credential is involved.
import { describe, expect, it, vi } from "vitest";
import {
  createModelDirectorySource, DEFAULT_MODELS_DIRECTORY_URL, formatModelPricing, modelPriceLabel, modelsDirectoryUrl,
  parseModelsDirectory, pricingFromApi,
} from "./model-directory.ts";

const DUPLEX = {
  id: "doubao-seed-duplex-1.2.6.1", capabilities: ["realtime"], x_capability: "realtime", x_protocol: "seeduplex",
  pricing: {
    currency: "CNY", unit: "1M_tokens", billing_mode: "official_tokens", official: true, markup_percent: 0,
    components: [
      { meter: "input_text", label: "文本输入", price_cny: 10, unit: "1M_tokens" },
      { meter: "audio_input", label: "音频输入", price_cny: 80, unit: "1M_tokens" },
      { meter: "cached_input", label: "输入缓存命中", price_cny: 5, unit: "1M_tokens" },
      { meter: "output_text", label: "文本输出", price_cny: 80, unit: "1M_tokens" },
      { meter: "audio_output", label: "音频输出", price_cny: 300, unit: "1M_tokens" },
    ],
    current: { window: "flat", input_cache_miss: 10, input_cache_hit: 5, output: 300, audio_input: 80, text_output: 80 },
  },
  x_realtime: {
    protocol: "seeduplex", driver: "seeduplex", engine: "volc", path: "/api/v1/realtime/volc-duplex",
    legacy_paths: ["/api/v1/realtime/volc"], wire_model: "1.2.6.1", official_name: "Seeduplex",
    media: ["audio"], supports: { audio: true, video: false }, supports_video: false, billing: "official_tokens",
  },
};
const SEED_REALTIME = {
  id: "doubao-seed-realtime-1.0", x_capability: "realtime", x_protocol: "seed-realtime",
  pricing: {
    currency: "CNY", unit: "minute", billing_mode: "official_voice_video", official: true, markup_percent: 0,
    components: [
      { meter: "voice", label: "仅语音", price_cny: 0.2, unit: "minute" },
      { meter: "video", label: "视频（含语音）", price_cny: 0.4, unit: "minute" },
    ],
  },
  x_realtime: {
    protocol: "seed-realtime", driver: "volc-realtime", engine: "volc-realtime", path: "/api/v1/realtime/volc-realtime",
    wire_model: "1.3.0.0", official_name: "Doubao-Seed-Realtime-1.0", media: ["audio", "video"],
    supports: { audio: true, video: true }, supports_video: true, billing: "official_voice_video",
    video: { transport: "same-json-ws", event: "input_image_buffer.append", max_fps: 2 },
  },
};
const MOSS = {
  id: "moss-vl-realtime-1.0", x_capability: "realtime", x_protocol: "moss-live",
  pricing: {
    currency: "CNY", unit: "minute",
    current: { window: "flat", per_unit: 0.25 },
    tiered: { from: false, summary: "官方原价：活跃 ¥0.25/分钟；待机 ¥0.05/分钟", tiers: [
      { tier: "active", points: 25, cny: 0.25, unit: "minute", condition: {}, meter: "realtime.active_minute" },
      { tier: "standby", points: 5, cny: 0.05, unit: "minute", condition: {}, meter: "realtime.standby_minute" },
    ] },
  },
  x_realtime: { protocol: "moss-live", driver: "moss-live", engine: "moss", path: "/api/v1/realtime", media: ["audio"], supports: { audio: true, video: false }, supports_video: false, billing: "active_standby" },
};
const TTS = { id: "minimax-speech-2.8-hd", x_capability: "tts", x_protocol: "openai-speech", pricing: { currency: "CNY", unit: "1k_chars", current: { per_unit: 0.1 } } };
const ASR = { id: "wand-asr-v1", x_capability: "asr", x_protocol: "openai-transcribe", pricing: { currency: "CNY", unit: "minute", current: { per_unit: 0.02 } } };

const directory = parseModelsDirectory({ object: "list", data: [DUPLEX, SEED_REALTIME, MOSS, TTS, ASR] });

describe("reading x_protocol, x_realtime and pricing from the model directory", () => {
  it("keeps Seeduplex's declared relay facts separate from the commercial model id", () => {
    expect(directory.get("doubao-seed-duplex-1.2.6.1")).toMatchObject({
      id: "doubao-seed-duplex-1.2.6.1", capability: "realtime", xProtocol: "seeduplex",
      realtime: { protocol: "seeduplex", driver: "seeduplex", engine: "volc", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", supportsVideo: false, supportsAudio: true, billing: "official_tokens", officialName: "Seeduplex" },
      pricing: { unit: "1M_tokens", billingMode: "official_tokens", official: true, markupPercent: 0 },
    });
    expect(directory.get("doubao-seed-duplex-1.2.6.1")?.pricing?.components.map((row) => [row.meter, row.priceCny])).toEqual([
      ["input_text", 10], ["audio_input", 80], ["cached_input", 5], ["output_text", 80], ["audio_output", 300],
    ]);
  });

  it("reads camera support, MOSS active pricing and per-unit speech pricing without guessing from names", () => {
    expect(directory.get("doubao-seed-realtime-1.0")?.realtime).toMatchObject({ protocol: "seed-realtime", driver: "volc-realtime", engine: "volc-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", supportsVideo: true });
    expect(directory.get("moss-vl-realtime-1.0")?.realtime).toMatchObject({ driver: "moss-live", engine: "moss", path: "/api/v1/realtime", supportsVideo: false, billing: "active_standby" });
    expect(directory.get("moss-vl-realtime-1.0")?.pricing?.perUnit).toBe(0.25);
    expect(directory.get("minimax-speech-2.8-hd")?.pricing).toMatchObject({ unit: "1k_chars", perUnit: 0.1 });
    expect(directory.get("wand-asr-v1")?.pricing).toMatchObject({ unit: "minute", perUnit: 0.02 });
  });

  it("drops malformed rows and unsafe relay paths instead of trusting remote data", () => {
    const parsed = parseModelsDirectory({ data: [
      null, "text", { id: "" }, { id: "bad id with spaces" },
      { id: "evil", x_realtime: { protocol: "seeduplex", path: "//evil.example/x", wire_model: "1.2.6.1" } },
      { id: "traversal", x_realtime: { protocol: "seeduplex", path: "/api/../x" } },
      { id: "huge", pricing: { unit: "minute", current: { per_unit: -1 } } },
    ] });
    expect([...parsed.keys()].sort()).toEqual(["evil", "traversal"]);
    expect(parsed.get("evil")?.realtime).toEqual({ protocol: "seeduplex", wireModel: "1.2.6.1" });
    expect(parsed.get("traversal")?.realtime).toEqual({ protocol: "seeduplex" });
    // A negative price is dropped; a row with nothing else readable never enters the directory.
    expect(parsed.get("huge")).toBeUndefined();
    expect(parseModelsDirectory(null).size).toBe(0);
    expect(parseModelsDirectory({ data: "nope" }).size).toBe(0);
  });
});

describe("price sentences come only from the directory's numbers", () => {
  it("renders Seeduplex official token components, never a flat per-minute or per-call rate", () => {
    const label = modelPriceLabel(directory.get("doubao-seed-duplex-1.2.6.1"));
    expect(label).toBe("官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额");
  });

  it("renders SeedRealtime voice and video tiers per minute", () => {
    expect(modelPriceLabel(directory.get("doubao-seed-realtime-1.0"))).toBe("仅语音 ¥0.20/分钟；视频含语音 ¥0.40/分钟");
  });

  it("renders MOSS active and standby prices from the directory's namespaced realtime tiers", () => {
    expect(modelPriceLabel(directory.get("moss-vl-realtime-1.0"))).toBe("活跃 ¥0.25/分钟、待机 ¥0.05/分钟");
    expect(directory.get("moss-vl-realtime-1.0")?.pricing?.tiers.map((row) => [row.meter, row.priceCny])).toEqual([["active", 0.25], ["standby", 0.05]]);
    const withStandby = pricingFromApi({ unit: "minute", billing_mode: "active_standby", components: [
      { meter: "active", label: "活跃", price_cny: 0.25, unit: "minute" },
      { meter: "standby", label: "待机", price_cny: 0.05, unit: "minute" },
    ] });
    expect(formatModelPricing(withStandby)).toBe("活跃 ¥0.25/分钟、待机 ¥0.05/分钟");
    // The same short meters arrive from an offer row whose tier carries the namespaced realtime meter id.
    expect(formatModelPricing(pricingFromApi({ unit: "minute", tiered: { tiers: [
      { tier: "active", cny: 0.25, unit: "minute", meter: "realtime.active_minute" },
      { tier: "standby", cny: 0.05, unit: "minute", meter: "realtime.standby_minute" },
    ] } }, "active_standby"))).toBe("活跃 ¥0.25/分钟、待机 ¥0.05/分钟");
    // No active tier: the directory's current per-minute price is still reported as the active rate.
    expect(formatModelPricing(pricingFromApi({ unit: "minute", current: { per_unit: 0.3 } }, "active_standby"))).toBe("活跃 ¥0.30/分钟");
  });

  it("keeps per-unit speech pricing and omits a sentence when nothing readable was declared", () => {
    expect(modelPriceLabel(directory.get("minimax-speech-2.8-hd"))).toBe("¥0.10/千字");
    expect(modelPriceLabel(directory.get("wand-asr-v1"))).toBe("¥0.02/分钟");
    expect(formatModelPricing(undefined)).toBeUndefined();
    expect(modelPriceLabel({ id: "unpriced", pricing: { components: [], tiers: [] } })).toBeUndefined();
  });

  it("formats the same sentences from an offer row's embedded price when the directory is not loaded", () => {
    const duplexOffer = { unit: "1M_tokens", tiered: { tiers: [
      { tier: "input_text", label: "文本输入", cny: 10, unit: "1M_tokens" },
      { tier: "audio_input", label: "音频输入", cny: 80, unit: "1M_tokens" },
      { tier: "cached_input", label: "输入缓存命中", cny: 5, unit: "1M_tokens" },
      { tier: "output_text", label: "输出文本", cny: 80, unit: "1M_tokens" },
      { tier: "audio_output", label: "音频输出", cny: 300, unit: "1M_tokens" },
    ] } };
    expect(formatModelPricing(pricingFromApi(duplexOffer, "official_tokens"))).toBe("官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额");
    const realtimeOffer = { cny: 0.2, unit: "minute", components: [{ meter: "voice", label: "仅语音", price_cny: 0.2, unit: "minute" }, { meter: "video", label: "视频（含语音）", price_cny: 0.4, unit: "minute" }] };
    expect(formatModelPricing(pricingFromApi(realtimeOffer, "official_voice_video"))).toBe("仅语音 ¥0.20/分钟；视频含语音 ¥0.40/分钟");
  });
});

describe("cached directory reader: TTL, failure cache and non-blocking fallback", () => {
  const okResponse = () => ({ ok: true, status: 200, json: async () => ({ data: [DUPLEX, MOSS] }) });

  it("reuses a good answer for its TTL and asks again after it", async () => {
    let now = 1_000;
    const fetchImpl = vi.fn(async () => okResponse());
    const source = createModelDirectorySource({ fetchImpl: fetchImpl as unknown as typeof fetch, url: "https://gateway.example/api/v1/models?include=all", ttlMs: 1_000, failureTtlMs: 100, now: () => now });
    expect(source.peek().size).toBe(0);
    const first = await source.models();
    expect(first.get("doubao-seed-duplex-1.2.6.1")?.realtime?.wireModel).toBe("1.2.6.1");
    expect(source.origin()).toBe("aggregate");
    expect(source.peek()).toBe(first);
    await source.models();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    now += 1_001;
    await source.models();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl).toHaveBeenCalledWith("https://gateway.example/api/v1/models?include=all", expect.objectContaining({ headers: expect.objectContaining({ accept: "application/json" }) }));
  });

  it("caches a failure briefly, keeps the last good answer, and recovers after the failure TTL", async () => {
    let now = 5_000;
    let available = true;
    const fetchImpl = vi.fn(async () => { if (!available) throw new Error("gateway down"); return okResponse(); });
    const source = createModelDirectorySource({ fetchImpl: fetchImpl as unknown as typeof fetch, url: "https://gateway.example/api/v1/models?include=all", ttlMs: 1_000, failureTtlMs: 200, now: () => now });
    const good = await source.models();
    expect(good.size).toBe(2);
    available = false;
    now += 1_001;
    const stale = await source.models();
    expect(stale).toBe(good);
    expect(stale.size).toBe(2);
    expect(source.origin()).toBe("aggregate");
    // Failure cache: no second request inside failureTtlMs.
    await source.models();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    now += 201;
    available = true;
    const recovered = await source.models();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(recovered.size).toBe(2);
  });

  it("returns an empty directory on failure, never throws, and treats non-OK or empty answers as failures", async () => {
    let now = 0;
    const responses = [
      async () => { throw new Error("offline"); },
      async () => ({ ok: false, status: 503, json: async () => ({}) }),
      async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
    ];
    const fetchImpl = vi.fn(async () => responses.shift()!());
    const source = createModelDirectorySource({ fetchImpl: fetchImpl as unknown as typeof fetch, url: "https://gateway.example/models", failureTtlMs: 100, now: () => now });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(source.models()).resolves.toBeInstanceOf(Map);
      expect(source.peek().size).toBe(0);
      expect(source.origin()).toBe("empty");
      now += 101;
    }
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    source.invalidate();
    expect(source.origin()).toBe("empty");
  });

  it("accepts only https (or loopback http) directory overrides", () => {
    expect(modelsDirectoryUrl({})).toBe(DEFAULT_MODELS_DIRECTORY_URL);
    expect(modelsDirectoryUrl({ MB_MODEL_DIRECTORY_URL: "https://staging.example/api/v1/models?include=all" })).toBe("https://staging.example/api/v1/models?include=all");
    expect(modelsDirectoryUrl({ MB_MODEL_DIRECTORY_URL: "http://127.0.0.1:8787/models" })).toBe("http://127.0.0.1:8787/models");
    expect(modelsDirectoryUrl({ MB_MODEL_DIRECTORY_URL: "http://evil.example/models" })).toBe(DEFAULT_MODELS_DIRECTORY_URL);
    expect(modelsDirectoryUrl({ MB_MODEL_DIRECTORY_URL: "not a url" })).toBe(DEFAULT_MODELS_DIRECTORY_URL);
  });
});
