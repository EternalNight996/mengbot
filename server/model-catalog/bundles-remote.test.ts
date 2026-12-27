import { describe, expect, it, vi } from "vitest";
import { VENDOR_BUNDLES } from "./capability-bundles.ts";
import {
  catalogUrlOf,
  createBundleSource,
  mergeBundles,
  remoteBundleFromCatalog,
  DEFAULT_CATALOG_URL,
  CATALOG_FAILURE_TTL_MS,
} from "./bundles-remote.ts";

const catalog = (capabilities: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  catalog_version: 1,
  vendors: [
    {
      id: "mengbot",
      name: "MengBot 聚合",
      key_url: "https://pay.mengbot.com.cn/subscribe",
      docs_url: "https://mengbot.com.cn/docs/capabilities",
      capabilities,
      ...extra,
    },
  ],
});

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("the gateway's own catalogue entry", () => {
  it("keeps only capabilities a setting can actually call", () => {
    const bundle = remoteBundleFromCatalog(
      catalog({
        chat: { base_url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" },
        image: { base_url: "https://apikey.mengbot.com.cn/api/v1", model: "hy-image" },
        tts: { base_url: "https://apikey.mengbot.com.cn/api/v1", model: "" },
        asr: { base_url: "not a url", model: "mengbot-asr" },
        realtime: { base_url: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "mengbot-realtime" },
        nonsense: { base_url: "https://x.example/v1", model: "nope" },
      }),
    )!;
    expect(Object.keys(bundle.capabilities).sort()).toEqual(["chat", "image", "realtime"]);
    expect(bundle.capabilities.realtime?.baseUrl).toBe("wss://apikey.mengbot.com.cn/api/v1/realtime");
    expect(bundle.capabilities.chat?.auth).toBe("bearer");
  });

  it("refuses an entry with nothing usable, or one that is not ours", () => {
    expect(remoteBundleFromCatalog(catalog({ chat: { base_url: "http://evil.example/v1", model: "x" } }))).toBeNull();
    expect(remoteBundleFromCatalog({ vendors: [{ id: "moss", capabilities: { chat: { base_url: "https://a.example/v1", model: "m" } } }] })).toBeNull();
    expect(remoteBundleFromCatalog({})).toBeNull();
    expect(remoteBundleFromCatalog(null)).toBeNull();
  });

  it("allows plain HTTP only for a loopback gateway", () => {
    const local = remoteBundleFromCatalog(catalog({ chat: { base_url: "http://127.0.0.1:8080/v1", model: "local-model" } }))!;
    expect(local.capabilities.chat?.baseUrl).toBe("http://127.0.0.1:8080/v1");
    expect(remoteBundleFromCatalog(catalog({ chat: { base_url: "http://example.com/v1", model: "m" } }))).toBeNull();
  });

  it("keeps the gateway's use_case_groups as data for purpose grouping and action-model selection", () => {
    const bundle = remoteBundleFromCatalog({
      ...catalog({ chat: { base_url: "https://apikey.mengbot.com.cn/api/v1", model: "m" } }),
      use_case_groups: [
        { schema: "mengbot.use_case.v1", id: "realtime_camera_conversation", order: 1, title: "原生实时看摄像头对话", kind: "realtime_audio_video", models: ["doubao-seed-realtime-1.0"], role: "primary_realtime_model" },
        { schema: "mengbot.use_case.v1", id: "voice_assistant_desktop_control", order: 2, title: "实时语音助手切换桌面控制", kind: "voice_assistant_with_action_models", models: ["doubao-seed-2-2-turbo-261215"], voice_frontends: ["doubao-seed-duplex-1.2.6.1"], api_capability: "chat" },
      ],
    })!;
    expect(bundle.useCases).toHaveLength(2);
    expect(bundle.useCases?.[0]).toMatchObject({ id: "realtime_camera_conversation", order: 1, title: "原生实时看摄像头对话", kind: "realtime_audio_video", models: ["doubao-seed-realtime-1.0"] });
    expect(bundle.useCases?.[1]).toMatchObject({ id: "voice_assistant_desktop_control", order: 2, voiceFrontends: ["doubao-seed-duplex-1.2.6.1"], apiCapability: "chat" });
  });
});

describe("merging the gateway's answer into the static table", () => {
  it("takes our gateway's place and keeps it first", () => {
    const remote = remoteBundleFromCatalog(catalog({ chat: { base_url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" } }))!;
    const merged = mergeBundles(VENDOR_BUNDLES, remote);
    expect(merged[0]?.id).toBe("mengbot");
    expect(merged).toHaveLength(VENDOR_BUNDLES.length);
    expect(merged[0]).toBe(remote);
  });

  it("leaves the table alone when the gateway said nothing", () => {
    expect(mergeBundles(VENDOR_BUNDLES, null)).toBe(VENDOR_BUNDLES);
  });
});

describe("the bundle source", () => {
  it("answers with the merged table and asks once per window", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(catalog({ chat: { base_url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" } })));
    let now = 1_000;
    const source = createBundleSource({ fetchImpl: fetchImpl as never, url: DEFAULT_CATALOG_URL, now: () => now });
    const first = await source.bundles();
    expect(first[0]?.capabilities.chat?.model).toBe("mengbot-deepseek-flash");
    await source.bundles();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    now += 6 * 60 * 1000;
    await source.bundles();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("falls back to the static table when the gateway is down or answers rubbish", async () => {
    const down = createBundleSource({ fetchImpl: (async () => { throw new Error("offline"); }) as never });
    expect(await down.bundles()).toBe(VENDOR_BUNDLES);

    const serverError = createBundleSource({ fetchImpl: (async () => jsonResponse({}, 503)) as never });
    expect(await serverError.bundles()).toBe(VENDOR_BUNDLES);

    const rubbish = createBundleSource({ fetchImpl: (async () => new Response("<html>", { status: 200 })) as never });
    expect(await rubbish.bundles()).toBe(VENDOR_BUNDLES);
  });

  it("retries a failed boot lookup after the short failure window and keeps the last good gateway table", async () => {
    let fail = true;
    const fetchImpl = vi.fn(async () => {
      if (fail) throw new Error("offline");
      return jsonResponse(catalog({ chat: { base_url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" } }));
    });
    let now = 1_000;
    const source = createBundleSource({ fetchImpl: fetchImpl as never, url: DEFAULT_CATALOG_URL, now: () => now });
    expect(await source.bundles()).toBe(VENDOR_BUNDLES);
    expect(source.origin?.()).toBe("static");

    now += CATALOG_FAILURE_TTL_MS;
    fail = false;
    const recovered = await source.bundles();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(recovered[0]?.capabilities.chat?.model).toBe("mengbot-deepseek-flash");
    expect(source.origin?.()).toBe("aggregate");

    fail = true;
    now += 6 * 60 * 1000;
    const stale = await source.bundles();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(stale[0]?.capabilities.chat?.model).toBe("mengbot-deepseek-flash");
    expect(source.origin?.()).toBe("aggregate");
  });

  it("asks once when two screens open together, and asks again after invalidate", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(catalog({ chat: { base_url: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash" } })));
    const source = createBundleSource({ fetchImpl: fetchImpl as never });
    await Promise.all([source.bundles(), source.bundles()]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    source.invalidate();
    await source.bundles();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("which catalogue URL a build uses", () => {
  it("defaults to the gateway and refuses a non-TLS override", () => {
    expect(catalogUrlOf({} as NodeJS.ProcessEnv)).toBe(DEFAULT_CATALOG_URL);
    expect(catalogUrlOf({ MB_CAPABILITY_CATALOG_URL: "https://staging.example/v1/catalog" } as NodeJS.ProcessEnv)).toBe("https://staging.example/v1/catalog");
    expect(catalogUrlOf({ MB_CAPABILITY_CATALOG_URL: "http://evil.example/v1/catalog" } as NodeJS.ProcessEnv)).toBe(DEFAULT_CATALOG_URL);
    expect(catalogUrlOf({ MB_CAPABILITY_CATALOG_URL: "http://127.0.0.1:9000/v1/catalog" } as NodeJS.ProcessEnv)).toBe("http://127.0.0.1:9000/v1/catalog");
  });
});

describe("realtime relays: model-level protocol, path, wire model and availability", () => {
  // Shape published by the gateway's /v1/catalog (realtime-protocols.mjs + catalog.mjs): one capability,
  // several relays. `models` lists only what is sellable; `relays`/`model_routes` declare every relay.
  const relayCapability = {
    base_url: "wss://apikey.mengbot.com.cn/api/v1/realtime",
    model: "moss-vl-realtime-1.0",
    auth: "bearer",
    protocol: "moss-live",
    route: "/api/v1/realtime",
    models: ["doubao-seed-duplex-1.2.6.1", "moss-vl-realtime-1.0"],
    relays: [
      { model: "moss-vl-realtime-1.0", engine: "moss", driver: "moss-live", protocol: "moss-live", path: "/api/v1/realtime", available: true, supports: { audio: true, video: false } },
      { model: "doubao-seed-duplex-1.2.6.1", official_name: "Seeduplex", engine: "volc", driver: "seeduplex", protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wire_model: "1.2.6.1", available: true, supports: { audio: true, video: false } },
      { model: "doubao-seed-realtime-1.0", official_name: "Doubao-Seed-Realtime-1.0", engine: "volc-realtime", driver: "volc-realtime", protocol: "seed-realtime", path: "/api/v1/realtime/volc-realtime", wire_model: "1.3.0.0", available: false, reason: "上游未授权", supports: { audio: true, video: true } },
    ],
    model_routes: {
      "moss-vl-realtime-1.0": { model: "moss-vl-realtime-1.0", protocol: "moss-live", path: "/api/v1/realtime", available: true },
      "doubao-seed-duplex-1.2.6.1": { model: "doubao-seed-duplex-1.2.6.1", protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wire_model: "1.2.6.1", available: true },
      "doubao-seed-realtime-1.0": { model: "doubao-seed-realtime-1.0", protocol: "seed-realtime", path: "/api/v1/realtime/volc-realtime", wire_model: "1.3.0.0", available: false, reason: "上游未授权" },
    },
  };

  it("keeps the capability protocol and every model's relay declaration", () => {
    const realtime = remoteBundleFromCatalog(catalog({ realtime: relayCapability }))!.capabilities.realtime!;
    // "moss-live" used to be dropped by the endpoint-family whitelist.
    expect(realtime.protocol).toBe("moss-live");
    expect(realtime.models).toEqual(["doubao-seed-duplex-1.2.6.1", "moss-vl-realtime-1.0"]);
    expect(realtime.modelRoutes).toEqual({
      "moss-vl-realtime-1.0": { protocol: "moss-live", path: "/api/v1/realtime", available: true },
      "doubao-seed-duplex-1.2.6.1": { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true },
      "doubao-seed-realtime-1.0": { protocol: "seed-realtime", path: "/api/v1/realtime/volc-realtime", wireModel: "1.3.0.0", available: false, reason: "上游未授权" },
    });
  });

  it("still reads relays from the older array form when model_routes is absent", () => {
    const { model_routes: _dropped, ...legacyShape } = relayCapability;
    const realtime = remoteBundleFromCatalog(catalog({ realtime: legacyShape }))!.capabilities.realtime!;
    expect(Object.keys(realtime.modelRoutes ?? {}).sort()).toEqual(["doubao-seed-duplex-1.2.6.1", "doubao-seed-realtime-1.0", "moss-vl-realtime-1.0"]);
    expect(realtime.modelRoutes?.["doubao-seed-duplex-1.2.6.1"]).toMatchObject({ protocol: "seeduplex", wireModel: "1.2.6.1", available: true });
    // The declared wire facts travel with the route: driver/engine identify the relay, supports_video and billing describe it.
    expect(realtime.modelRoutes?.["doubao-seed-duplex-1.2.6.1"]).toMatchObject({ protocol: "seeduplex", driver: "seeduplex", engine: "volc", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", supportsVideo: false, available: true });
    expect(realtime.modelRoutes?.["moss-vl-realtime-1.0"]).toMatchObject({ protocol: "moss-live", driver: "moss-live", engine: "moss", path: "/api/v1/realtime", supportsVideo: false });
    expect(realtime.modelRoutes?.["doubao-seed-realtime-1.0"]).toMatchObject({ protocol: "seed-realtime", driver: "volc-realtime", engine: "volc-realtime", wireModel: "1.3.0.0", supportsVideo: true, available: false, reason: "上游未授权" });
    const billed = remoteBundleFromCatalog(catalog({ realtime: { ...legacyShape, relays: [
      { model: "doubao-seed-duplex-1.2.6.1", driver: "seeduplex", engine: "volc", protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wire_model: "1.2.6.1", billing: "official_tokens", supports_video: false, available: true },
    ] } }))!.capabilities.realtime!;
    expect(billed.modelRoutes?.["doubao-seed-duplex-1.2.6.1"]).toMatchObject({ billing: "official_tokens", supportsVideo: false, engine: "volc", driver: "seeduplex" });
  });

  it("never infers availability, and drops relay paths that are not safe gateway-relative paths", () => {
    const realtime = remoteBundleFromCatalog(catalog({
      realtime: {
        base_url: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: "moss-vl-realtime-1.0", protocol: "moss-live",
        model_routes: {
          "moss-vl-realtime-1.0": { protocol: "moss-live", path: "/api/v1/realtime", available: "true" },
          "evil.example/x": { protocol: "seeduplex", path: "//evil.example/x", wire_model: "1.2.6.1", available: true },
          "evil2.example/x": { protocol: "seeduplex", path: "https://evil.example/x", wire_model: "1.2.6.1", available: true },
        },
      },
    }))!.capabilities.realtime!;
    expect(realtime.modelRoutes?.["moss-vl-realtime-1.0"]).toEqual({ protocol: "moss-live", path: "/api/v1/realtime", available: false });
    expect(realtime.modelRoutes?.["evil.example/x"]).toEqual({ protocol: "seeduplex", wireModel: "1.2.6.1", available: true });
    expect(realtime.modelRoutes?.["evil2.example/x"]).toEqual({ protocol: "seeduplex", wireModel: "1.2.6.1", available: true });
  });
});

describe("speech model tables from the gateway catalogue", () => {
  it("keeps per-model prices, voices and formats for TTS and ASR", () => {
    const bundle = remoteBundleFromCatalog(catalog({
      tts: {
        base_url: "https://apikey.mengbot.com.cn/api/v1", model: "minimax-speech-2.8-hd", protocol: "openai-speech",
        models: ["minimax-speech-2.8-hd", "doubao-seed-tts-3.0"],
        voices: [{ id: "female-shaonv", label: "女声·少女" }],
        prices: { "minimax-speech-2.8-hd": { unit: "1k_chars", points: 35, cny: 0.35 }, "doubao-seed-tts-3.0": { unit: "1k_chars", points: 15, cny: 0.15 } },
        voicesByModel: { "doubao-seed-tts-3.0": [{ id: "zh_female_seed", label: "小何 2.0（女声）" }, { id: "zh_male_seed", label: "小天 2.0（男声）" }] },
        formatsByModel: { "doubao-seed-tts-3.0": ["mp3", "pcm"] },
      },
      asr: {
        base_url: "https://apikey.mengbot.com.cn/api/v1", model: "wand-asr-v1", protocol: "openai-transcribe", models: ["wand-asr-v1"],
        prices: { "wand-asr-v1": { unit: "minute", points: 2, cny: 0.02 } },
      },
    }))!;
    const speech = bundle.capabilities.tts!;
    expect(speech.modelPrices?.["doubao-seed-tts-3.0"]).toMatchObject({ unit: "1k_chars", points: 15, cny: 0.15 });
    expect(speech.modelVoices?.["doubao-seed-tts-3.0"]).toEqual([{ id: "zh_female_seed", label: "小何 2.0（女声）" }, { id: "zh_male_seed", label: "小天 2.0（男声）" }]);
    // No model-specific list for MiniMax: the caller falls back to the capability-level voices.
    expect(speech.modelVoices?.["minimax-speech-2.8-hd"]).toBeUndefined();
    expect(speech.modelFormats?.["doubao-seed-tts-3.0"]).toEqual(["mp3", "pcm"]);
    expect(bundle.capabilities.asr?.modelPrices?.["wand-asr-v1"]).toMatchObject({ unit: "minute", points: 2, cny: 0.02 });
  });
});
