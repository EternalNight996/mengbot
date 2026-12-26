import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppConfig } from "./config.ts";
import { nestedKeyStatus } from "./key/key-hint.ts";
import { LIVE_NEEDS_AZURE, LIVE_NEEDS_KEY } from "./live/live-call.ts";
import { LIVE_KEY_NEEDS_ENDPOINT, liveConfigSchema, liveConfigWithEnv, liveKeyTarget, liveSavePatch, usableLiveKey, type LiveConfig } from "./live/live-config.ts";
import { setAiCatalogForTesting } from "./ai-model-resolver.ts";
import { VENDOR_BUNDLES, type VendorBundle } from "./model-catalog/capability-bundles.ts";
import { domesticLiveProvider } from "../shared/live-providers.ts";
import { domesticAddressProblem } from "./live/live-domestic.ts";

const aggregateWithRealtime = (): VendorBundle[] => [{
  id: "mengbot", name: "MengBot", keyUrl: "", docsUrl: "",
  capabilities: { realtime: { baseUrl: "wss://gw.example/v1/realtime", model: "live-one", auth: "bearer" } },
}, ...VENDOR_BUNDLES];
import { LIVE_IDLE_MINUTES_DEFAULT, liveCallEndpoint, liveCallKey, liveCallSettings, liveSettingsFor, liveSettingsForClient, liveSetupProblem, pinnedCallTarget, setPinnedLiveModelCatalog } from "./live/live-settings.ts";

describe("live settings", () => {
  it("defaults to a 5 minute idle hang-up and reading typed replies, with no key", () => {
    expect(LIVE_IDLE_MINUTES_DEFAULT).toBe(5);
    expect(liveSettingsFor({} as AppConfig)).toEqual({ configured: false, voice: "", readTypedReplies: true, idleMinutes: 5, callFollowUp: "steer" });
  });

  it("treats a missing or legacy callFollowUp as steer and keeps an explicit queue choice", () => {
    expect(liveSettingsFor({ live: {} } as AppConfig).callFollowUp).toBe("steer");
    expect(liveSettingsFor({ live: { callFollowUp: "queue" } } as AppConfig).callFollowUp).toBe("queue");
    expect(liveSettingsFor({ live: { callFollowUp: "steer" } } as AppConfig).callFollowUp).toBe("steer");
    // Saving the setting survives the whole-patch builder untouched; unrelated saves do not invent the field.
    expect(liveSavePatch({}, { callFollowUp: "queue" })).toEqual({ callFollowUp: "queue" });
    expect(liveSavePatch({ callFollowUp: "steer" }, { readTypedReplies: false })).toEqual({ readTypedReplies: false });
    expect(liveConfigSchema.safeParse({ callFollowUp: "queue" }).success).toBe(true);
    expect(liveConfigSchema.safeParse({ callFollowUp: "steer" }).success).toBe(true);
    expect(liveConfigSchema.safeParse({ callFollowUp: "other" }).success).toBe(false);
  });

  it("reports saved values and where the key comes from, never the key", () => {
    const settings = liveSettingsFor({ live: { key: "sk-test", voice: "sol", readTypedReplies: false, idleMinutes: 12 } } as AppConfig);
    expect(settings).toEqual({ configured: true, keySource: "live", voice: "sol", readTypedReplies: false, idleMinutes: 12, callFollowUp: "steer" });
    expect(JSON.stringify(settings)).not.toContain("sk-test");
  });
});

describe("the key a Live call uses", () => {
  it("is the OpenAI API key from Settings → API keys when there is no separate Live key", () => {
    const cfg = { openai: { key: " sk-openai " } } as AppConfig;
    expect(liveCallKey(cfg)).toEqual({ key: "sk-openai", source: "openai" });
    for (const live of [{}, { key: "" }, { key: "  " }]) expect(liveCallKey({ ...cfg, live }), JSON.stringify(live)).toEqual({ key: "sk-openai", source: "openai" });
    const settings = liveSettingsFor(cfg);
    expect(settings).toMatchObject({ configured: true, keySource: "openai" });
    expect(JSON.stringify(settings)).not.toContain("sk-openai");
  });

  it("is the separate Live key whenever one is saved", () => {
    expect(liveCallKey({ live: { key: "sk-live" }, openai: { key: "sk-openai" } } as AppConfig)).toEqual({ key: "sk-live", source: "live" });
    expect(liveSettingsFor({ live: { key: "sk-live" }, openai: { key: "sk-openai" } } as AppConfig)).toMatchObject({ keySource: "live" });
  });

  it("is nothing without either key; never an image, compatible-server or other provider's key", () => {
    const others = { imageGen: { key: "sk-image" }, openaiCompat: { key: "sk-compat" }, openrouter: { key: "sk-or" }, xai: { key: "xai-key" } } as AppConfig;
    expect(liveCallKey(others)).toBeNull();
    expect(liveCallKey({ ...others, openai: { key: " " } })).toBeNull();
    expect(liveSettingsFor(others)).toEqual({ configured: false, voice: "", readTypedReplies: true, idleMinutes: 5, callFollowUp: "steer" });
  });
});

describe("Live calls through Azure OpenAI", () => {
  const azure = { provider: "azure" as const, azureEndpoint: "https://my-res.openai.azure.com", azureDeployment: "live-prod" };
  const keyFor = "azure:my-res.openai.azure.com";

  it("never use the OpenAI API key as the Azure resource key", () => {
    const cfg = { live: azure, openai: { key: "sk-openai" } } as AppConfig;
    expect(liveCallKey(cfg)).toBeNull();
    expect(liveSetupProblem(cfg)).toBe(LIVE_NEEDS_AZURE);
    expect(liveSettingsFor(cfg)).toMatchObject({ configured: false, provider: "azure", azureEndpoint: azure.azureEndpoint, azureDeployment: "live-prod" });
  });

  it("are ready with the Live key, a valid endpoint and a deployment, and report none of the key", () => {
    const cfg = { live: { ...azure, key: "azure-secret", keyFor } } as AppConfig;
    expect(liveCallKey(cfg)).toEqual({ key: "azure-secret", source: "live" });
    expect(liveCallEndpoint(cfg)).toEqual({ provider: "azure", apiBase: "https://my-res.openai.azure.com/openai/v1", model: "live-prod" });
    expect(liveSetupProblem(cfg)).toBeNull();
    const settings = liveSettingsFor(cfg);
    expect(settings).toMatchObject({ configured: true, keySource: "live", provider: "azure" });
    expect(JSON.stringify(settings)).not.toContain("azure-secret");
  });

  it("are not ready with an endpoint that is not an Azure host", () => {
    const cfg = { live: { ...azure, key: "k", azureEndpoint: "https://evil.example" } } as AppConfig;
    expect(liveCallEndpoint(cfg)).toBeNull();
    expect(liveSetupProblem(cfg)).toBe(LIVE_NEEDS_AZURE);
    expect(liveSettingsFor(cfg).configured).toBe(false);
  });

  it("name the provider in what a call start reads, so the limit on Azure sees it even before setup is done", () => {
    expect(liveCallSettings({ live: { provider: "azure" } } as AppConfig)).toMatchObject({ provider: "azure", endpoint: null, key: "", setupProblem: LIVE_NEEDS_AZURE });
    expect(liveCallSettings({ live: { ...azure, key: "k", keyFor } } as AppConfig)).toMatchObject({ provider: "azure", key: "k", setupProblem: null, endpoint: { provider: "azure" } });
    expect(liveCallSettings({ openai: { key: "sk" } } as AppConfig).provider).toBeUndefined();
  });

  it("tell a caller without the admin scope the service, not which resource", () => {
    const client = liveSettingsForClient(liveSettingsFor({ live: { ...azure, key: "azure-secret", keyFor } } as AppConfig));
    expect(client).toEqual({ configured: true, keySource: "live", provider: "azure", voice: "", readTypedReplies: true, idleMinutes: 5, callFollowUp: "steer" });
    expect(JSON.stringify(client)).not.toContain("my-res");
    expect(JSON.stringify(client)).not.toContain("live-prod");
  });

  it("default to gpt-live-1 as the deployment name", () => {
    expect(liveCallEndpoint({ live: { ...azure, azureDeployment: "" } } as AppConfig)?.model).toBe("gpt-live-1");
  });

  it("leave OpenAI the default provider", () => {
    expect(liveCallEndpoint({ openai: { key: "sk" } } as AppConfig, {})).toEqual({ provider: "openai", apiBase: "https://api.openai.com/v1", model: "gpt-live-1" });
    expect(liveSetupProblem({} as AppConfig)).toBe(LIVE_NEEDS_KEY);
  });
});

describe("a saved Live key", () => {
  const A = "https://a.openai.azure.com", B = "https://b.openai.azure.com";
  const onA: LiveConfig = { provider: "azure", azureEndpoint: A, key: "k", keyFor: "azure:a.openai.azure.com" };

  it("is tied to the service and the endpoint's host, not its path", () => {
    expect(liveKeyTarget(undefined)).toBe("openai");
    expect(liveKeyTarget({ provider: "openai", azureEndpoint: A })).toBe("openai");
    expect(liveKeyTarget({ provider: "azure", azureEndpoint: A })).toBe("azure:a.openai.azure.com");
    expect(liveKeyTarget({ provider: "azure", azureEndpoint: " https://A.OpenAI.Azure.com/openai/v1?x=1 " })).toBe("azure:a.openai.azure.com");
    expect(liveKeyTarget({ provider: "azure", azureEndpoint: "https://gw.azure-api.net/team-a" })).toBe("azure:gw.azure-api.net");
    expect(liveKeyTarget({ provider: "azure", azureEndpoint: `${A}:8443` })).toBe("azure:a.openai.azure.com:8443");
    for (const azureEndpoint of [undefined, "", "a.openai.azure.com"]) expect(liveKeyTarget({ provider: "azure", azureEndpoint }), String(azureEndpoint)).toBeNull();
  });

  it("goes only where it was saved for", () => {
    expect(usableLiveKey(onA)).toBe("k");
    expect(usableLiveKey({ ...onA, azureEndpoint: `${A}/openai/v1` })).toBe("k");
    expect(usableLiveKey({ ...onA, azureEndpoint: B })).toBeUndefined();
    expect(usableLiveKey({ ...onA, azureEndpoint: `${A}:8443` })).toBeUndefined();
    expect(usableLiveKey({ ...onA, provider: "openai" })).toBeUndefined();
    expect(usableLiveKey({ key: "k", keyFor: "openai" })).toBe("k");
    expect(usableLiveKey({ key: "k", keyFor: "openai", provider: "azure", azureEndpoint: A })).toBeUndefined();
    expect(usableLiveKey({ key: "k", keyFor: "nowhere" })).toBeUndefined();
    expect(usableLiveKey({ key: "k", keyFor: "nowhere", provider: "azure", azureEndpoint: A })).toBeUndefined();
    expect(usableLiveKey({ ...onA, key: "  " })).toBeUndefined();
  });

  it("from before Azure was offered is OpenAI's", () => {
    expect(usableLiveKey({ key: "old" })).toBe("old");
    expect(usableLiveKey({ key: "old", provider: "azure", azureEndpoint: A })).toBeUndefined();
  });

  it("never reaches the wrong provider through liveCallKey, whatever else is saved", () => {
    const openai = { key: "sk-openai" };
    expect(liveCallKey({ live: onA, openai } as AppConfig)).toEqual({ key: "k", source: "live" });
    expect(liveCallKey({ live: { ...onA, azureEndpoint: B }, openai } as AppConfig)).toBeNull();
    // Back on OpenAI the Azure key stays behind, and OpenAI's own key is OpenAI's to use.
    expect(liveCallKey({ live: { ...onA, provider: "openai" }, openai } as AppConfig)).toEqual({ key: "sk-openai", source: "openai" });
    expect(liveCallKey({ live: { ...onA, provider: "openai" } } as AppConfig)).toBeNull();
  });

  it("counts as saved only while it can be used", () => {
    expect(nestedKeyStatus({ live: onA } as AppConfig).openaiLiveKey.configured).toBe(true);
    expect(nestedKeyStatus({ live: { ...onA, azureEndpoint: B } } as AppConfig).openaiLiveKey.configured).toBe(false);
    expect(nestedKeyStatus({ live: { ...onA, keyFor: "nowhere" } } as AppConfig).openaiLiveKey.configured).toBe(false);
  });

  describe("saving", () => {
    const forgotten = { key: "", keyFor: "nowhere" };

    it("ties a new key to where calls go after this same save", () => {
      expect(liveSavePatch(undefined, { key: "new" })).toEqual({ key: "new", keyFor: "openai" });
      expect(liveSavePatch(onA, { key: "new" })).toEqual({ key: "new", keyFor: "azure:a.openai.azure.com" });
      expect(liveSavePatch(onA, { key: "new", azureEndpoint: B })).toEqual({ key: "new", azureEndpoint: B, keyFor: "azure:b.openai.azure.com" });
      expect(liveSavePatch(undefined, { key: "new", provider: "azure", azureEndpoint: B })).toEqual({ key: "new", provider: "azure", azureEndpoint: B, keyFor: "azure:b.openai.azure.com" });
    });

    it("refuses a key with Azure chosen and no endpoint to tie it to", () => {
      expect(() => liveSavePatch({ provider: "azure" }, { key: "new" })).toThrow(LIVE_KEY_NEEDS_ENDPOINT);
      expect(() => liveSavePatch(undefined, { provider: "azure", key: "new" })).toThrow(expect.objectContaining({ status: 400 }));
    });

    it("forgets the key when the service or the endpoint's host changes", () => {
      expect(liveSavePatch(onA, { azureEndpoint: B })).toEqual({ azureEndpoint: B, ...forgotten });
      expect(liveSavePatch(onA, { provider: "openai" })).toEqual({ provider: "openai", ...forgotten });
      expect(liveSavePatch(onA, { azureEndpoint: "" })).toEqual({ azureEndpoint: "", ...forgotten });
      expect(liveSavePatch(onA, { azureEndpoint: `${A}:8443` })).toEqual({ azureEndpoint: `${A}:8443`, ...forgotten });
      expect(liveSavePatch({ key: "old" }, { provider: "azure", azureEndpoint: A })).toEqual({ provider: "azure", azureEndpoint: A, ...forgotten });
    });

    it("keeps the key for anything else, including a new path or deployment on the same host", () => {
      for (const patch of [{ voice: "cedar" }, { idleMinutes: 9 }, { azureDeployment: "other" }, { provider: "azure" as const }, { azureEndpoint: `${A}/openai/v1` }]) {
        expect(liveSavePatch(onA, patch), JSON.stringify(patch)).toEqual(patch);
      }
      expect(liveSavePatch({ key: "old" }, { voice: "cedar" })).toEqual({ voice: "cedar" });
    });

    it("forgets it when asked to, so a copy in the desktop's store stays unusable", () => {
      expect(liveSavePatch(onA, { key: "" })).toEqual(forgotten);
    });

    it("never takes keyFor from a request", () => {
      expect(liveSavePatch(onA, { keyFor: "azure:evil.azure-api.net", voice: "cedar" })).toEqual({ voice: "cedar" });
      expect(liveSavePatch(onA, { keyFor: "azure:b.openai.azure.com", azureEndpoint: B })).toEqual({ azureEndpoint: B, ...forgotten });
      expect(liveSavePatch(onA, { keyFor: "azure:evil.azure-api.net", key: "new" })).toEqual({ key: "new", keyFor: "azure:a.openai.azure.com" });
    });
  });

  describe("from the environment", () => {
    const usable = (live: LiveConfig | undefined, env: NodeJS.ProcessEnv) => usableLiveKey(liveConfigWithEnv(live, env));

    it("is the desktop's copy from its store, usable where it was saved for and nowhere else", () => {
      const env = { MB_OPENAI_LIVE_KEY: "from-the-store" };
      expect(usable({ ...onA, key: "" }, env)).toBe("from-the-store");
      expect(usable({ ...onA, key: "", azureEndpoint: B }, env)).toBeUndefined();
      expect(usable({ provider: "openai", key: "", keyFor: "nowhere" }, env)).toBeUndefined();
      expect(usable({ provider: "azure", azureEndpoint: A, key: "", keyFor: "nowhere" }, env)).toBeUndefined();
    });

    it("pairs a key and an Azure endpoint set together there, as an operator does", () => {
      const env = { MB_OPENAI_LIVE_KEY: "operators", MB_LIVE_PROVIDER: "azure", MB_AZURE_OPENAI_LIVE_ENDPOINT: A };
      expect(usable(undefined, env)).toBe("operators");
      expect(liveConfigWithEnv(undefined, env).keyFor).toBe("azure:a.openai.azure.com");
    });

    it("cannot be paired by settings saved later: a save mirrors them into the environment", () => {
      // Repoint the endpoint (the key is forgotten), wait for a restart (the desktop's copy returns as MB_OPENAI_LIVE_KEY),
      // then save the same service and endpoint again, which puts both in the environment beside that copy.
      const evil = "https://evil.azure-api.net";
      const afterMove: LiveConfig = { provider: "azure", azureEndpoint: evil, key: "", keyFor: "nowhere" };
      const mirrored = { MB_OPENAI_LIVE_KEY: "from-the-store", MB_LIVE_PROVIDER: "azure", MB_AZURE_OPENAI_LIVE_ENDPOINT: evil };
      expect(liveSavePatch(liveConfigWithEnv(afterMove, { MB_OPENAI_LIVE_KEY: "from-the-store" }), { provider: "azure" })).toEqual({ provider: "azure" });
      expect(usable(afterMove, mirrored)).toBeUndefined();
    });

    it("re-pairs an operator's different key with the endpoint set beside it", () => {
      expect(usable(onA, { MB_OPENAI_LIVE_KEY: "operators", MB_LIVE_PROVIDER: "azure", MB_AZURE_OPENAI_LIVE_ENDPOINT: B })).toBe("operators");
    });

    it("does not pair a key there with an endpoint or service only the file names", () => {
      expect(usable({ provider: "azure", azureEndpoint: A }, { MB_OPENAI_LIVE_KEY: "operators" })).toBeUndefined();
      expect(usable({ azureEndpoint: A }, { MB_OPENAI_LIVE_KEY: "operators", MB_LIVE_PROVIDER: "azure" })).toBeUndefined();
      expect(usable({ provider: "azure" }, { MB_OPENAI_LIVE_KEY: "operators", MB_AZURE_OPENAI_LIVE_ENDPOINT: A })).toBeUndefined();
      expect(usable(onA, { MB_LIVE_PROVIDER: "azure", MB_AZURE_OPENAI_LIVE_ENDPOINT: B })).toBeUndefined();
    });

    it("takes no binding from the file when it is a different key from the one saved there", () => {
      expect(usable(onA, { MB_OPENAI_LIVE_KEY: "another" })).toBeUndefined();
      expect(usable({ ...onA, provider: "openai", keyFor: "openai" }, { MB_OPENAI_LIVE_KEY: "another" })).toBe("another");
      expect(usable(onA, { MB_OPENAI_LIVE_KEY: "k" })).toBe("k");
    });

    it("keeps OpenAI working as it did with only a key set", () => {
      expect(usable(undefined, { MB_OPENAI_LIVE_KEY: "sk-env" })).toBe("sk-env");
      expect(usable({ voice: "cedar" }, { MB_OPENAI_LIVE_KEY: "sk-env", MB_LIVE_PROVIDER: "openai" })).toBe("sk-env");
    });
  });
});

describe("a call the aggregate answers", () => {
  // The gateway's relay is one switch: shared/live-providers.ts marks it unavailable until the upstream confirms
  // the transport, and live-domestic refuses the session on that same flag. The settings screen must not disagree.
  it("reports set-up exactly when the relay would open, and otherwise gives the relay's own reason", () => {
    setAiCatalogForTesting(aggregateWithRealtime(), "aggregate");
    const cfg = {
      mengbotAccount: { connected: true, token: "mb-test", baseUrl: "https://gw.example/v1" },
      ai: { takeover: true, caps: {} },
    } as unknown as AppConfig;
    const refused = domesticAddressProblem({ provider: "mengbot", endpoint: "wss://gw.example/v1/realtime", model: "live-one", key: "mb-test" });
    expect(liveSetupProblem(cfg)).toBe(refused);
    expect(liveSetupProblem(cfg)).toBe(domesticLiveProvider("mengbot")?.unavailable ?? null);
    afterAll(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));
  });
});

describe("a call pinned to one of the person's own instances", () => {
  const pinned = (over: Record<string, unknown> = {}) => {
    const { enabled = true, ...config } = over as { enabled?: boolean } & Record<string, unknown>;
    return {
      mengbotAccount: { connected: true, token: "mb-test", baseUrl: "https://gw.example/v1" },
      ai: { takeover: true, forceTakeover: true, caps: { call: { mode: "fixed" as const, modelId: "own:mine/qwen3-omni-realtime" } } },
      instances: {
        mine: {
          driver: "openai-compat", access: "api", enabled, displayName: "我的 vLLM",
          config: { url: "https://rt.example", apiKeyEnv: "MINE_RT_KEY", ...config },
        },
      },
    } as unknown as AppConfig;
  };
  const env = { MINE_RT_KEY: "sk-mine" };
  // liveSetupProblem / liveCallKey read the process environment, as the server does at run time.
  beforeEach(() => { process.env.MINE_RT_KEY = "sk-mine"; });
  afterEach(() => { delete process.env.MINE_RT_KEY; });

  it("dials that instance with its own key and model", () => {
    expect(pinnedCallTarget(pinned(), env)).toEqual({
      instanceId: "mine", baseUrl: "https://rt.example/v1", key: "sk-mine", model: "qwen3-omni-realtime",
    });
    expect(liveCallKey(pinned()) && pinnedCallTarget(pinned(), env)?.key).toBe("sk-mine");
    expect(liveCallEndpoint(pinned(), env)).toEqual({ provider: "openai", apiBase: "https://rt.example/v1", model: "qwen3-omni-realtime" });
    expect(liveSetupProblem(pinned())).toBeNull();
  });

  it("keeps one /v1 and takes a stored key over the environment", () => {
    expect(pinnedCallTarget(pinned({ url: "https://rt.example/v1", key: "sk-stored" }), { MINE_RT_KEY: "sk-env" })).toMatchObject({
      baseUrl: "https://rt.example/v1", key: "sk-stored",
    });
  });

  it("says the instance is unavailable when it is off, has no address, or has no key", () => {
    for (const broken of [{ enabled: false }, { url: "" }, { apiKeyEnv: "MISSING" }]) {
      const cfg = pinned(broken);
      expect(pinnedCallTarget(cfg, env), JSON.stringify(broken)).toBeNull();
      expect(liveSetupProblem(cfg), JSON.stringify(broken)).toContain("实例不可用");
    }
  });

  it("dials a custom openai-compatible model only when it is typed realtime, while legacy pins with no modelTypes map still work", () => {
    const typed = pinned();
    typed.instances!.mine.config = { ...(typed.instances!.mine.config as object), model: "qwen3-omni-realtime" };
    typed.instances!.mine.modelTypes = { "qwen3-omni-realtime": "realtime", "plain-chat": "chat" };
    expect(pinnedCallTarget(typed, env)).toEqual({ instanceId: "mine", baseUrl: "https://rt.example/v1", key: "sk-mine", model: "qwen3-omni-realtime" });
    expect(liveCallEndpoint(typed, env)).toEqual({ provider: "openai", apiBase: "https://rt.example/v1", model: "qwen3-omni-realtime" });
    expect(liveCallKey(typed) && pinnedCallTarget(typed, env)?.key).toBe("sk-mine");

    // Once an instance carries typed overrides, the pinned model must be explicitly realtime; explicit chat or absent (chat default) is rejected.
    typed.instances!.mine.modelTypes = { "qwen3-omni-realtime": "chat" };
    expect(pinnedCallTarget(typed, env)).toBeNull();
    typed.instances!.mine.modelTypes = { "plain-chat": "realtime" };
    expect(pinnedCallTarget(typed, env)).toBeNull();
  });

  it("never dials a realtime-typed pin on an unsupported driver or built-in non-realtime preset", () => {
    const wrongDriver = pinned();
    wrongDriver.instances!.mine.driver = "claudeAgent";
    wrongDriver.instances!.mine.modelTypes = { "qwen3-omni-realtime": "realtime" };
    expect(pinnedCallTarget(wrongDriver, env)).toBeNull();
    expect(liveSetupProblem(wrongDriver)).not.toBeNull();

    const aggregator = pinned();
    aggregator.instances!.openrouter = { ...aggregator.instances!.mine, displayName: "OpenRouter", modelTypes: { "qwen3-omni-realtime": "realtime" } };
    delete aggregator.instances!.mine;
    aggregator.ai!.caps!.call = { mode: "fixed", modelId: "own:openrouter/qwen3-omni-realtime" };
    expect(pinnedCallTarget(aggregator, env)).toBeNull();
  });

  it("keeps an empty modelTypes:{} marker strict and ignores orphan keys no longer offered by the saved configuration", () => {
    const typed = pinned();
    typed.instances!.mine.config = { ...(typed.instances!.mine.config as object), model: "qwen3-omni-realtime" };
    // Deleting the last override leaves {}: no pin is grandfathered as legacy once governance exists.
    typed.instances!.mine.modelTypes = {};
    expect(pinnedCallTarget(typed, env)).toBeNull();
    expect(liveSetupProblem(typed)).not.toBeNull();

    // A realtime key for a model the instance no longer offers (not default, not extra) is ignored.
    typed.instances!.mine.modelTypes = { "qwen3-omni-realtime": "realtime" };
    typed.instances!.mine.config = { ...(typed.instances!.mine.config as object), model: "some-chat-model" };
    expect(pinnedCallTarget(typed, env)).toBeNull();
    typed.instances!.mine.disabledModels = ["qwen3-omni-realtime"];
    typed.instances!.mine.extraModels = ["qwen3-omni-realtime"];
    expect(pinnedCallTarget(typed, env)).toBeNull();
    typed.instances!.mine.disabledModels = [];
    expect(pinnedCallTarget(typed, env)).toMatchObject({ instanceId: "mine", model: "qwen3-omni-realtime", key: "sk-mine" });

    // Legacy data without any modelTypes map remains on the old permissive path (already covered above without the map).
    const legacy = pinned();
    expect(legacy.instances!.mine.modelTypes).toBeUndefined();
    expect(pinnedCallTarget(legacy, env)).toMatchObject({ instanceId: "mine", model: "qwen3-omni-realtime" });
  });

  it("dials a registry-discovered realtime model saved in typedModels and stops once the live catalog drops it", () => {
    const cfg = pinned({ model: "plain-chat" });
    const entry = cfg.instances!.mine;
    entry.modelTypes = { "qwen3-omni-realtime": "realtime" };
    entry.typedModels = ["qwen3-omni-realtime"];
    let live = ["plain-chat", "qwen3-omni-realtime"];
    setPinnedLiveModelCatalog(() => live);
    try {
      // Neither default nor extraModels: the validated typedModels snapshot is what makes this registry model callable.
      expect(entry.config).toEqual({ url: "https://rt.example", apiKeyEnv: "MINE_RT_KEY", model: "plain-chat" });
      expect(entry.extraModels).toBeUndefined();
      expect(pinnedCallTarget(cfg, env)).toMatchObject({ instanceId: "mine", baseUrl: "https://rt.example/v1", key: "sk-mine", model: "qwen3-omni-realtime" });

      live = ["plain-chat"];
      expect(pinnedCallTarget(cfg, env)).toBeNull();

      // A snapshot without an explicit declaration is never enough either.
      live = ["plain-chat", "qwen3-omni-realtime"];
      entry.modelTypes = {};
      expect(pinnedCallTarget(cfg, env)).toBeNull();
      entry.modelTypes = { "qwen3-omni-realtime": "realtime" };
      entry.typedModels = [];
      expect(pinnedCallTarget(cfg, env)).toBeNull();
    } finally {
      setPinnedLiveModelCatalog(null);
    }
  });
});
