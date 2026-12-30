import { describe, expect, it, vi } from "vitest";
import { persistableInstanceConfigs, type AppConfig } from "./config.ts";
import { AI_SELF_MODEL_TYPES } from "../shared/self-models.ts";
import { buildSelfModelRegistry, type SelfModelInstanceProjection } from "./self-models.ts";
import { ttsVoiceReadyFor } from "./speech-own-config.ts";
import { createSelfModelRoutes } from "./routes/self-models.ts";
import { CLIENT_ALLOW } from "./request-auth.ts";
import { liveSavePatch } from "./live/live-config.ts";
import { liveSetupProblem } from "./live/live-settings.ts";
import { DEFAULT_FLEET, API_KEY_FLEET } from "./instance-fleets.ts";

const NOW = Date.UTC(2026, 11, 20, 3, 0, 0);
const asCfg = (value: Record<string, unknown>) => value as unknown as AppConfig;
const zeros = () => Object.fromEntries(AI_SELF_MODEL_TYPES.map((type) => [type, 0]));
const instance = (instanceId: string, driverKind: string, models: string[], over: Partial<SelfModelInstanceProjection> = {}): SelfModelInstanceProjection => ({
  instanceId, driverKind, displayName: instanceId, access: "api", enabled: true, snapshot: { state: "available", authenticated: true },
  models: { default: models[0] ?? "", options: models.map((id) => ({ id, label: id })) }, ...over,
});

describe("unified self-model registry", () => {
  it("returns an empty, fully-keyed snapshot when nothing is self-configured", () => {
    const registry = buildSelfModelRegistry(asCfg({}), { now: NOW });
    expect(registry).toEqual({ version: 1, generatedAt: new Date(NOW).toISOString(), models: [], counts: zeros(), readyCounts: zeros() });
    expect(Object.keys(registry.counts)).toEqual([...AI_SELF_MODEL_TYPES]);
    expect(Object.keys(registry.readyCounts)).toEqual([...AI_SELF_MODEL_TYPES]);
  });

  it("keeps an empty registry for describeInstances rows of the default fleet, even when those defaults were auto-persisted", () => {
    const fleetIds = [...new Set([...Object.keys(DEFAULT_FLEET), ...Object.keys(API_KEY_FLEET)])];
    // Shape mirrors ProviderRegistry.describeWith: shadow rows have empty models, live-but-unconfigured rows can still carry fixed lists.
    const fleetRows = fleetIds.map((id, index) => {
      const entry = (DEFAULT_FLEET as Record<string, { driver: string; displayName?: string; access?: string }>)[id]!;
      const shadow = index % 2 === 0;
      return {
        instanceId: id, driverKind: entry.driver, displayName: entry.displayName ?? entry.driver,
        snapshot: { state: "unavailable" as const, reason: "CLI is not installed or not signed in" },
        models: shadow ? { default: "", options: [] } : { default: `${id}-default`, options: [{ id: `${id}-default`, label: `${id} default` }] },
        capabilities: { computerMcp: false, agentsMcp: false, localComputerMcp: false },
        access: entry.access ?? (entry.driver === "openai-compat" ? "api" : "subscription"),
        install: {}, authentication: undefined, cli: null, cliDefault: null, cliCandidates: [],
      } as unknown as SelfModelInstanceProjection;
    });
    expect(buildSelfModelRegistry(asCfg({}), { instances: fleetRows, now: NOW }).models).toEqual([]);
    // Real PATCH persistence materializes the whole normalized fleet. This is NOT structuredClone(DEFAULT_FLEET): the
    // four engines with default config fields lose them in persistable output, so only the normalized baseline matches.
    const persisted = persistableInstanceConfigs(asCfg({}));
    expect(Object.keys(persisted)).toHaveLength(28);
    for (const id of ["chatgpt", "openai", "claudeApi", "openrouter"] as const) {
      expect(DEFAULT_FLEET[id]).toHaveProperty("config");
      expect(persisted[id]).not.toHaveProperty("config");
      expect(persisted[id]).not.toEqual(DEFAULT_FLEET[id]);
    }
    expect(buildSelfModelRegistry(asCfg({ instances: persisted }), { instances: fleetRows, now: NOW }).models).toEqual([]);
  });

  it("keeps real signed-in subscriptions, available bundled engines and saved API instances, but excludes anonymous fallback", () => {
    // Same shape a real instances PATCH persists: the full normalized fleet plus the saved custom API entry with its config.
    const savedCfg = asCfg({ instances: persistableInstanceConfigs(asCfg({ instances: { mine: { driver: "openai-compat", access: "api", enabled: true, config: { url: "https://saved-gateway.example/v1", key: "sk-saved-api-secret", model: "saved-chat" } } } })) });
    const offlineSaved = instance("mine", "openai-compat", ["saved-chat"], { displayName: "Saved API", access: "api", snapshot: { state: "unavailable" } });
    const saved = buildSelfModelRegistry(savedCfg, { instances: [offlineSaved], now: NOW });
    expect(saved.models).toHaveLength(1);
    expect(saved.models[0]).toMatchObject({ id: "own:mine/saved-chat", providerLabel: "Saved API", source: "instance", type: "chat", typeSource: "legacy", enabled: true, routable: true, ready: false, reason: "Provider is not available." });
    expect(JSON.stringify(saved)).not.toContain("sk-saved-api-secret");
    expect(JSON.stringify(saved)).not.toContain("saved-gateway.example");

    // No cfg.instances entry: a genuinely signed-in third-party subscription is still the person's own model.
    const signedIn = instance("claude", "claudeAgent", ["claude-opus"], { displayName: "Claude Code", access: "subscription", snapshot: { state: "available", authenticated: true, account: { email: "private@example.test", method: "login" } } });
    // Signed in but temporarily unavailable: account evidence keeps the row, ready reflects the snapshot.
    const offlineAccount = instance("codex", "codex", ["gpt-plan"], { displayName: "Codex Plan", access: "subscription", snapshot: { state: "unavailable", authenticated: true } });
    const accountRegistry = buildSelfModelRegistry(asCfg({}), { instances: [signedIn, offlineAccount], now: NOW });
    expect(accountRegistry.models.map((model) => model.id)).toEqual(["own:claude/claude-opus", "own:codex/gpt-plan"]);
    expect(accountRegistry.models.find((model) => model.id === "own:claude/claude-opus")).toMatchObject({ providerLabel: "Claude Code", typeSource: "legacy", allowedTypes: ["chat"], enabled: true, ready: true });
    expect(accountRegistry.models.find((model) => model.id === "own:codex/gpt-plan")).toMatchObject({ enabled: true, ready: false, reason: "Provider is not available." });
    expect(JSON.stringify(accountRegistry)).not.toContain("private@example.test");

    // Top-level credentials injected into a default-fleet engine count as user configuration even while the probe is unavailable.
    const topLevelCfg = asCfg({ openai: { key: "sk-top-level-secret" } });
    const topLevel = buildSelfModelRegistry(topLevelCfg, { instances: [instance("openai", "openai-compat", ["gpt-api"], { displayName: "OpenAI", snapshot: { state: "unavailable" } })], now: NOW });
    expect(topLevel.models.filter((model) => model.source === "instance")).toMatchObject([{ id: "own:openai/gpt-api", providerId: "openai", enabled: true, ready: false }]);

    // No login/key/config: anonymous free fallback is not the person's own model.
    const anonymous = instance("opencodeGo", "opencodeGo", ["free-model"], { access: "subscription", snapshot: { state: "available", authenticated: false, freeFallback: true } });
    expect(buildSelfModelRegistry(asCfg({}), { instances: [anonymous], now: NOW }).models).toEqual([]);

    // Real bundled engines that are enabled and available are the person's usable models and must stay, even with no persisted entry.
    const bundled = [
      instance("dshDesktop", "dshDesktop", ["bundled-model"], { displayName: "deepseek CLI · 应用内置", access: "custom", snapshot: { state: "available", authenticated: true } }),
      instance("dshGui", "dshGui", ["desktop-model"], { displayName: "deepseek 桌面端", access: "custom", snapshot: { state: "available", authenticated: true } }),
    ];
    const bundledRegistry = buildSelfModelRegistry(asCfg({}), { instances: bundled, now: NOW });
    expect(bundledRegistry.models.map((model) => model.id)).toEqual(["own:dshDesktop/bundled-model", "own:dshGui/desktop-model"]);
    expect(bundledRegistry.models.every((model) => model.enabled && model.ready && model.type === "chat" && model.source === "instance")).toBe(true);
    expect(bundledRegistry.readyCounts.chat).toBe(2);

    // Turning off a default-fleet entry is a saved user change: keep it visible as disabled.
    const disabledCfg = asCfg({ instances: persistableInstanceConfigs(asCfg({ instances: { claude: { driver: "claudeAgent", enabled: false } } })) });
    const disabled = buildSelfModelRegistry(disabledCfg, { instances: [instance("claude", "claudeAgent", ["claude-opus"], { access: "subscription", snapshot: { state: "unavailable" } })], now: NOW });
    expect(disabled.models).toMatchObject([{ id: "own:claude/claude-opus", enabled: false, ready: false, reason: "Provider is switched off." }]);

    // A real persisted displayName change (fleet still expanded) is user configuration and keeps only that changed engine.
    const renamedCfg = asCfg({ instances: persistableInstanceConfigs(asCfg({ instances: { claude: { driver: "claudeAgent", displayName: "My Claude" } } })) });
    const renamedRow = instance("claude", "claudeAgent", ["claude-opus"], { displayName: "My Claude", access: "subscription", snapshot: { state: "unavailable" } });
    const renamed = buildSelfModelRegistry(renamedCfg, { instances: [renamedRow], now: NOW });
    expect(renamed.models).toMatchObject([{ id: "own:claude/claude-opus", providerLabel: "My Claude", enabled: true, ready: false, reason: "Provider is not available." }]);
  });

  it("projects described instances: default, dynamic, extra and typedModels models with declared/adapter/legacy types, readiness and switches", () => {
    const cfg = asCfg({
      instances: {
        mine: { driver: "openai-compat", access: "api", displayName: "Mine Gateway", enabled: true, config: { model: "chat", apiKey: "sk-self-secret" }, disabledModels: ["disabled"], extraModels: ["rt-extra"], typedModels: ["rt", "dyn-chat", "dyn-rt"], modelTypes: { rt: "realtime", "dyn-chat": "chat", "dyn-rt": "realtime", "rt-extra": "realtime", disabled: "chat", "gone-dyn": "realtime" } },
        legacy: { driver: "codex", access: "subscription", displayName: "Legacy Codex" },
        off: { driver: "openai-compat", access: "api", enabled: false, config: { model: "off-model", apiKey: "sk-off-secret" } },
        hidden: { driver: "openai-compat", access: "api", hidden: true, config: { model: "hidden-model" } },
        signedout: { driver: "openai-compat", access: "api", config: { model: "signedout-model", apiKey: "sk-signedout-secret" } },
        official: { driver: "openai-compat", access: "api", displayName: "OpenAI API", config: { model: "gpt-api", apiKey: "sk-official-secret" } },
        mengbotAccount: { driver: "openai-compat", access: "api", config: { model: "account-chat", apiKey: "sk-account-secret" } },
        "trial-credit": { driver: "openai-compat", access: "api", config: { model: "trial-chat" } },
        deepseek: { driver: "deepseekAgent", access: "subscription" },
      },
    });
    const instances: SelfModelInstanceProjection[] = [
      instance("mine", "openai-compat", ["rt", "disabled", "dyn-chat", "dyn-rt", "rt-extra", "chat"], {
        displayName: "Mine Gateway", access: "api",
        models: { default: "chat", options: [
          { id: "chat", label: "Chat Default" }, { id: "rt", label: "Realtime Voice" }, { id: "dyn-chat", label: "Discovered Chat" },
          { id: "dyn-rt" }, { id: "rt-extra", label: "Manual Extra RT" }, { id: "disabled", label: "Switched Off Chat" },
        ] },
      }),
      instance("legacy", "codex", ["gpt-legacy"], { displayName: "Legacy Codex", access: "subscription" }),
      instance("off", "openai-compat", ["off-model"], { enabled: false, displayName: "Off Provider" }),
      instance("hidden", "openai-compat", ["hidden-model"], { hidden: true }),
      instance("signedout", "openai-compat", ["signedout-model"], { displayName: "Signed Out", snapshot: { state: "available", authenticated: false } }),
      { instanceId: "openai", driverKind: "openai-compat", displayName: "OpenAI API", access: "api", enabled: true, snapshot: { state: "available", authenticated: true }, models: { default: "gpt-api", options: [{ id: "gpt-api", label: "GPT API" }] } },
      instance("mengbotAccount", "openai-compat", ["account-chat"], { displayName: "MengBot account" }),
      instance("trial-credit", "openai-compat", ["trial-chat"], { displayName: "Trial credit" }),
      instance("deepseek", "deepseekAgent", ["deepseek-account/chat"], { access: "subscription", displayName: "DeepSeek Account" }),
    ];
    const registry = buildSelfModelRegistry(cfg, { instances, now: NOW });
    const byId = new Map(registry.models.map((model) => [model.id, model]));
    expect(registry.models).toHaveLength(10);
    expect(registry.counts).toEqual({ ...zeros(), chat: 7, realtime: 3 });
    expect(registry.readyCounts).toEqual({ ...zeros(), chat: 4, realtime: 3 });
    // Type order is the shared AI_SELF_MODEL_TYPES order: all chats before all realtimes.
    expect(registry.models.map((model) => model.type)).toEqual([...Array(7).fill("chat"), ...Array(3).fill("realtime")]);

    expect(byId.get("own:mine/chat")).toMatchObject({ id: "own:mine/chat", scope: "self", connectionId: "instance:mine", providerId: "mine", providerLabel: "Mine Gateway", source: "instance", upstreamModel: "chat", displayName: "Chat Default", type: "chat", typeSource: "adapter", allowedTypes: ["chat", "realtime"], typeEditable: true, routeId: "own:mine/chat", routable: true, enabled: true, ready: true, protocol: "openai-compat", modelKey: "chat" });
    expect(byId.get("own:mine/chat")).not.toHaveProperty("declaredType");
    expect(byId.get("own:mine/rt")).toMatchObject({ type: "realtime", typeSource: "declared", declaredType: "realtime", allowedTypes: ["chat", "realtime"], typeEditable: true, routeId: "own:mine/rt", enabled: true, ready: true, modelKey: "rt", protocol: "openai-compat" });
    expect(byId.get("own:mine/dyn-chat")).toMatchObject({ displayName: "Discovered Chat", type: "chat", typeSource: "declared", declaredType: "chat", ready: true });
    expect(byId.get("own:mine/dyn-rt")).toMatchObject({ displayName: "dyn-rt", type: "realtime", typeSource: "declared", declaredType: "realtime", ready: true });
    expect(byId.get("own:mine/rt-extra")).toMatchObject({ type: "realtime", typeSource: "declared", declaredType: "realtime", ready: true });
    expect(byId.has("own:mine/gone-dyn")).toBe(false);
    expect(byId.get("own:mine/disabled")).toMatchObject({ type: "chat", typeSource: "declared", enabled: false, routable: true, ready: false, reason: "Model is switched off for this provider.", meta: { disabled: true } });
    expect(byId.get("own:legacy/gpt-legacy")).toMatchObject({ providerLabel: "Legacy Codex", type: "chat", typeSource: "legacy", allowedTypes: ["chat"], typeEditable: false, routable: true, enabled: true, ready: true, protocol: "codex" });
    expect(byId.get("own:legacy/gpt-legacy")).not.toHaveProperty("declaredType");
    expect(byId.get("own:off/off-model")).toMatchObject({ providerLabel: "Off Provider", typeSource: "legacy", enabled: false, ready: false, reason: "Provider is switched off." });
    expect(byId.get("own:signedout/signedout-model")).toMatchObject({ type: "chat", enabled: true, routable: true, ready: false, reason: "Provider is not signed in." });
    expect(byId.get("own:openai/gpt-api")).toMatchObject({ providerLabel: "OpenAI API", type: "chat", allowedTypes: ["chat"], typeEditable: false, ready: true });
    expect(byId.has("own:hidden/hidden-model")).toBe(false);
    const serialized = JSON.stringify(registry);
    for (const hidden of ["sk-self-secret", "sk-off-secret", "sk-signedout-secret", "sk-official-secret", "sk-account-secret", "account-chat", "trial-chat", "deepseek-account/chat", "MengBot account", "Trial credit", "hidden-model"]) expect(serialized).not.toContain(hidden);
  });

  it("projects every configured native TTS/ASR adapter with unique ids for equal upstream models on different providers", () => {
    const cfg = asCfg({
      tts: { key: "el-secret-key", fishKey: "fish-secret-key", geminiKey: "gem-secret-key", mossKey: "moss-secret-key", baseUrl: "http://127.0.0.1:4111", compatKey: "compat-secret-key", voice: "Kore", provider: "system", model: "shared-model" },
      xai: { key: "xai-secret-key" }, deepseek: { key: "deepseek-secret-key" },
      transcribe: { provider: "openai-compatible", baseUrl: "https://asr.example/v1", key: "asr-secret-key", model: "whisper-x" },
    });
    const registry = buildSelfModelRegistry(cfg, { now: NOW });
    expect(registry.counts).toEqual({ ...zeros(), tts: 8, asr: 3 });
    const systemReady = ttsVoiceReadyFor(cfg, "system");
    expect(registry.readyCounts).toEqual({ ...zeros(), tts: 6 + (systemReady ? 1 : 0), asr: 3 });
    expect(registry.models).toHaveLength(11);
    expect(new Set(registry.models.map((model) => model.id)).size).toBe(11);
    expect(registry.models.map((model) => model.type)).toEqual([...Array(8).fill("tts"), ...Array(3).fill("asr")]);
    const tts = registry.models.filter((model) => model.type === "tts");
    expect(tts.map((model) => model.providerId)).toEqual(["chatterbox", "deepseek", "elevenlabs", "fish", "gemini", "moss", "system", "xai"]);
    // Same upstream model, three different providers: ids and connections stay distinct even though the legacy routeId is shared.
    const shared = registry.models.filter((model) => model.upstreamModel === "shared-model");
    expect(shared.map((model) => model.providerId)).toEqual(["chatterbox", "gemini", "moss"]);
    expect(shared.map((model) => model.id)).toEqual(["adapter:tts:chatterbox:shared-model", "adapter:tts:gemini:shared-model", "adapter:tts:moss:shared-model"]);
    expect(shared.every((model) => model.routeId === "own:shared-model" && model.typeSource === "adapter" && model.typeEditable === false && model.allowedTypes.length === 1 && model.ready)).toBe(true);
    expect(new Set(shared.map((model) => model.connectionId)).size).toBe(3);
    const gemini = registry.models.find((model) => model.id === "adapter:tts:gemini:shared-model")!;
    expect(gemini).toMatchObject({ providerLabel: "Gemini", protocol: "gemini", routeId: "own:shared-model", displayName: "Gemini", meta: { voice: "Kore" }, enabled: true, ready: true });
    const deepseekTts = registry.models.find((model) => model.id === "adapter:tts:deepseek:deepseek-tts")!;
    expect(deepseekTts).toMatchObject({ type: "tts", providerId: "deepseek", upstreamModel: "deepseek-tts", enabled: true, ready: false });
    expect(deepseekTts.reason).toContain("no usable voice");
    const system = registry.models.find((model) => model.id === "adapter:tts:system:system-voice")!;
    expect(system).toMatchObject({ routeId: "own:system-voice", providerLabel: "本机语音", protocol: "system", ready: systemReady });
    const asr = registry.models.filter((model) => model.type === "asr");
    expect(asr.map((model) => [model.providerId, model.upstreamModel, model.routeId, model.ready])).toEqual([
      ["deepseek", "deepseek-asr", "own:deepseek-asr", true],
      ["moss", "moss-transcribe-1.0", "own:moss-transcribe-1.0", true],
      ["openai-compatible", "whisper-x", "own:whisper-x", true],
    ]);
    expect(asr.map((model) => model.id)).toEqual(["adapter:asr:deepseek:deepseek-asr", "adapter:asr:moss:moss-transcribe-1.0", "adapter:asr:openai-compatible:whisper-x"]);
    expect(asr.every((model) => model.connectionId.startsWith("adapter:") && model.typeSource === "adapter" && model.routable && model.enabled)).toBe(true);
    const serialized = JSON.stringify(registry);
    for (const secret of ["el-secret-key", "fish-secret-key", "gem-secret-key", "moss-secret-key", "compat-secret-key", "xai-secret-key", "deepseek-secret-key", "asr-secret-key", "127.0.0.1:4111", "asr.example"]) expect(serialized).not.toContain(secret);
  });

  it("projects native image, video, domestic realtime and decision adapters with their real protocols and route ids", () => {
    const savedLive = liveSavePatch(undefined, { provider: "dashscope", key: "live-secret-key", liveEndpoint: "wss://live.example/realtime" });
    const cfg = asCfg({
      imageGen: { provider: "custom", enabled: true, customUrl: "https://img.example/v1", customApiKey: "img-secret-key", customModel: "flux-pro" },
      videoGen: { enabled: true, protocol: "openai-video", baseUrl: "https://video.example/v1", apiKey: "vid-secret-key", model: "sora-2" },
      live: savedLive,
      decider: { enabled: true, provider: "openrouter", openrouterKey: "or-secret-key", openrouterModel: "openai/gpt-4o-mini" },
    });
    const registry = buildSelfModelRegistry(cfg, { now: NOW });
    expect(registry.models.map((model) => model.type)).toEqual(["image", "video", "realtime", "decision"]);
    expect(registry.counts).toEqual({ ...zeros(), image: 1, video: 1, realtime: 1, decision: 1 });
    expect(registry.readyCounts).toEqual({ ...zeros(), image: 1, video: 1, realtime: 1, decision: 1 });
    expect(registry.models[0]).toMatchObject({ id: "adapter:image:custom:flux-pro", connectionId: "adapter:custom", providerId: "custom", providerLabel: "Custom endpoint", upstreamModel: "flux-pro", displayName: "flux-pro", type: "image", typeSource: "adapter", allowedTypes: ["image"], typeEditable: false, routeId: "own:flux-pro", protocol: "custom", routable: true, enabled: true, ready: true, meta: { custom: true } });
    expect(registry.models[1]).toMatchObject({ id: "adapter:video:video:sora-2", connectionId: "adapter:video", providerId: "video", providerLabel: "Video endpoint", upstreamModel: "sora-2", displayName: "sora-2", type: "video", routeId: "own:sora-2", protocol: "openai-video", ready: true, enabled: true });
    // Domestic defaults: legacy pin id stays own:<provider>, while upstreamModel is the real default model.
    expect(registry.models[2]).toMatchObject({ id: "adapter:realtime:dashscope:qwen3-omni-flash-realtime", connectionId: "adapter:dashscope", providerId: "dashscope", providerLabel: "通义 Qwen-Omni Realtime", upstreamModel: "qwen3-omni-flash-realtime", displayName: "qwen3-omni-flash-realtime", type: "realtime", allowedTypes: ["realtime"], typeEditable: false, routeId: "own:dashscope", protocol: "dashscope", routable: true, enabled: true, ready: true });
    expect(registry.models[3]).toMatchObject({ id: "adapter:decision:openrouter:openai/gpt-4o-mini", connectionId: "adapter:openrouter", providerId: "openrouter", providerLabel: "OpenRouter", upstreamModel: "openai/gpt-4o-mini", displayName: "openai/gpt-4o-mini", type: "decision", routeId: "own:openai/gpt-4o-mini", protocol: "openrouter", ready: true, enabled: true });
    const serialized = JSON.stringify(registry);
    for (const secret of ["img-secret-key", "vid-secret-key", "live-secret-key", "or-secret-key", "img.example", "video.example", "live.example"]) expect(serialized).not.toContain(secret);
  });

  it("uses the real configured live model over domestic defaults and reflects explicitly disabled native adapters without hiding them", () => {
    const savedMoss = liveSavePatch(undefined, { provider: "moss", key: "secret", liveModel: "moss-live-custom" });
    const customLive = buildSelfModelRegistry(asCfg({ live: savedMoss }), { now: NOW });
    expect(customLive.models).toHaveLength(1);
    expect(customLive.models[0]).toMatchObject({ type: "realtime", providerId: "moss", upstreamModel: "moss-live-custom", routeId: "own:moss", protocol: "moss", ready: true });
    const officialAggregate = buildSelfModelRegistry(asCfg({ live: { provider: "mengbot", key: "secret" } }), { now: NOW });
    expect(officialAggregate.models).toEqual([]);

    const off = buildSelfModelRegistry(asCfg({
      imageGen: { provider: "openai", enabled: false, key: "img-secret" },
      videoGen: { enabled: false, baseUrl: "https://video.example/v1", apiKey: "vid-secret", model: "sora-2" },
      decider: { enabled: false, provider: "openrouter", openrouterKey: "or-secret", openrouterModel: "m" },
    }), { now: NOW });
    expect(off.models.map((model) => model.type)).toEqual(["image", "video", "decision"]);
    expect(off.models).toHaveLength(3);
    expect(off.models.every((model) => !model.enabled && !model.ready && model.routable && model.reason === "Provider is switched off." && model.meta?.disabled === true)).toBe(true);
    expect(off.readyCounts).toEqual(zeros());
  });

  it("requires the real enabled===true switches and availability for image, video and decider", () => {
    const imageUnenabled = buildSelfModelRegistry(asCfg({ imageGen: { provider: "openai", key: "img-secret-key" } }), { now: NOW });
    expect(imageUnenabled.models).toMatchObject([{ id: "adapter:image:openai:gpt-image-2", enabled: false, routable: true, ready: false, reason: "Provider is switched off.", meta: { disabled: true } }]);
    expect(imageUnenabled.readyCounts.image).toBe(0);
    const imageNoKey = buildSelfModelRegistry(asCfg({ imageGen: { provider: "openai", enabled: true } }), { now: NOW });
    expect(imageNoKey.models).toMatchObject([{ id: "adapter:image:openai:gpt-image-2", enabled: true, routable: true, ready: false, reason: "Image provider credentials are not ready." }]);
    const imageReady = buildSelfModelRegistry(asCfg({ imageGen: { provider: "openai", enabled: true, key: "img-secret-key" } }), { now: NOW });
    expect(imageReady.models).toMatchObject([{ id: "adapter:image:openai:gpt-image-2", enabled: true, ready: true }]);

    const videoUnenabled = buildSelfModelRegistry(asCfg({ videoGen: { baseUrl: "https://video.example/v1", model: "sora-2" } }), { now: NOW });
    expect(videoUnenabled.models).toMatchObject([{ id: "adapter:video:video:sora-2", enabled: false, routable: true, ready: false, reason: "Provider is switched off.", meta: { disabled: true }, protocol: "ark-task" }]);
    expect(videoUnenabled.readyCounts.video).toBe(0);
    const videoNoAddress = buildSelfModelRegistry(asCfg({ videoGen: { enabled: true, model: "sora-2" } }), { now: NOW });
    expect(videoNoAddress.models).toMatchObject([{ id: "adapter:video:video:sora-2", enabled: true, routable: true, ready: false, reason: "Video endpoint address is not configured." }]);
    const videoReady = buildSelfModelRegistry(asCfg({ videoGen: { enabled: true, baseUrl: "https://video.example/v1", model: "sora-2" } }), { now: NOW });
    expect(videoReady.models).toMatchObject([{ id: "adapter:video:video:sora-2", enabled: true, ready: true }]);

    const decisionUnenabled = buildSelfModelRegistry(asCfg({ decider: { provider: "openrouter", openrouterKey: "or-secret-key", openrouterModel: "openai/gpt-4o-mini" } }), { now: NOW });
    expect(decisionUnenabled.models).toMatchObject([{ id: "adapter:decision:openrouter:openai/gpt-4o-mini", enabled: false, routable: true, ready: false, reason: "Provider is switched off.", meta: { disabled: true } }]);
    expect(decisionUnenabled.readyCounts.decision).toBe(0);
    const decisionReady = buildSelfModelRegistry(asCfg({ decider: { enabled: true, provider: "openrouter", openrouterKey: "or-secret-key", openrouterModel: "openai/gpt-4o-mini" } }), { now: NOW });
    expect(decisionReady.models).toMatchObject([{ id: "adapter:decision:openrouter:openai/gpt-4o-mini", enabled: true, ready: true }]);
    // Shared OpenRouter key + explicit decider switch is real helpersOn readiness even without decider.openrouterKey.
    const decisionShared = buildSelfModelRegistry(asCfg({ openrouter: { key: "shared-or-key" }, decider: { enabled: true, provider: "openrouter", openrouterModel: "shared-model" } }), { now: NOW });
    expect(decisionShared.models).toMatchObject([{ id: "adapter:decision:openrouter:shared-model", providerId: "openrouter", enabled: true, ready: true, routeId: "own:shared-model" }]);
    expect(JSON.stringify(decisionShared)).not.toContain("shared-or-key");
  });

  it("judges live readiness by liveCallKey/keyFor/endpoint/liveSettingsFor, not merely by a saved key or provider name", () => {
    const incomplete = asCfg({ live: { provider: "moss", key: "moss-secret-without-key-for" } });
    const incompleteRegistry = buildSelfModelRegistry(incomplete, { now: NOW });
    expect(incompleteRegistry.models).toHaveLength(1);
    expect(incompleteRegistry.models[0]).toMatchObject({ type: "realtime", providerId: "moss", routeId: "own:moss", enabled: true, routable: true, ready: false });
    expect(incompleteRegistry.models[0]!.reason).toBe(liveSetupProblem(incomplete));
    expect(incompleteRegistry.models[0]!.reason).toBeTruthy();
    expect(incompleteRegistry.readyCounts.realtime).toBe(0);
    expect(JSON.stringify(incompleteRegistry)).not.toContain("moss-secret-without-key-for");

    const noKey = asCfg({ live: { provider: "moss" } });
    const noKeyRegistry = buildSelfModelRegistry(noKey, { now: NOW });
    expect(noKeyRegistry.models).toMatchObject([{ type: "realtime", providerId: "moss", enabled: true, ready: false }]);
    expect(noKeyRegistry.models[0]!.reason).toBe(liveSetupProblem(noKey));
    expect(noKeyRegistry.readyCounts.realtime).toBe(0);

    const azureMissingEndpoint = asCfg({ live: { provider: "azure", key: "azure-secret", keyFor: "azure:example.openai.azure.com" } });
    const azureRegistry = buildSelfModelRegistry(azureMissingEndpoint, { now: NOW });
    expect(azureRegistry.models).toMatchObject([{ type: "realtime", providerId: "azure", protocol: "azure", routeId: "own:gpt-realtime", enabled: true, ready: false }]);
    expect(azureRegistry.models[0]!.reason).toBe(liveSetupProblem(azureMissingEndpoint));
    expect(azureRegistry.readyCounts.realtime).toBe(0);

    const complete = asCfg({ live: liveSavePatch(undefined, { provider: "dashscope", key: "dash-secret" }) });
    const completeRegistry = buildSelfModelRegistry(complete, { now: NOW });
    expect(completeRegistry.models).toMatchObject([{ id: "adapter:realtime:dashscope:qwen3-omni-flash-realtime", providerId: "dashscope", routeId: "own:dashscope", enabled: true, ready: true }]);
    expect(completeRegistry.models[0]).not.toHaveProperty("reason");
    expect(completeRegistry.readyCounts.realtime).toBe(1);
  });

  it("is deterministic and never exposes credentials or endpoints", () => {
    const cfg = asCfg({
      instances: { mine: { driver: "openai-compat", access: "api", config: { url: "https://gateway.example/v1", key: "sk-gateway-secret", model: "chat" } } },
      imageGen: { provider: "custom", enabled: true, customUrl: "https://img.example/v1", customApiKey: "img-secret-key", customModel: "flux-pro" },
      videoGen: { enabled: true, protocol: "ark-task", baseUrl: "https://video.example/v1", apiKey: "vid-secret-key", model: "seedance" },
      live: { provider: "moss", key: "live-secret-key", liveEndpoint: "wss://live.example/realtime", liveModel: "moss-live-custom" },
      decider: { enabled: true, provider: "openrouter", openrouterKey: "or-secret-key", openrouterModel: "openai/gpt-4o-mini" },
    });
    const instances = [instance("mine", "openai-compat", ["chat"], { displayName: "Gateway" })];
    const first = buildSelfModelRegistry(cfg, { instances, now: NOW });
    const second = buildSelfModelRegistry(cfg, { instances, now: NOW });
    expect(second).toEqual(first);
    expect(first.generatedAt).toBe(new Date(NOW).toISOString());
    const serialized = JSON.stringify(first);
    for (const secret of ["sk-gateway-secret", "gateway.example", "img-secret-key", "img.example", "vid-secret-key", "video.example", "live-secret-key", "live.example", "or-secret-key"]) expect(serialized).not.toContain(secret);
    expect(serialized).not.toMatch(/apiKey|api_key|token|password|authorization|baseUrl|liveEndpoint|customUrl/i);
  });
});

describe("GET /api/self-models", () => {
  it("serves the unified snapshot with no-store, delegates to the live instance projection, and is client-readable", async () => {
    const cfg = asCfg({ instances: { mine: { driver: "codex", access: "subscription", displayName: "My Codex", config: { token: "route-secret-token" } } } });
    const described = [instance("mine", "codex", ["gpt-legacy"], { displayName: "My Codex", access: "subscription" })];
    const describeInstances = vi.fn(async () => described);
    const route = createSelfModelRoutes({ config: () => cfg, describeInstances, now: () => NOW });
    let status = 0;
    let body: Record<string, unknown> | null = null;
    const headers: Record<string, string> = {};
    const ctx = {
      req: {} as never,
      res: { setHeader: (name: string, value: string) => { headers[name] = value; } } as never,
      url: new URL("http://127.0.0.1/api/self-models"), path: "/api/self-models", method: "GET", auth: {} as never,
      json: ((_res: unknown, code: number, value: Record<string, unknown>) => { status = code; body = value; return Promise.resolve(); }) as never,
      readBody: (async () => "") as never,
    };
    await route(ctx as never);
    expect(status).toBe(200);
    expect(headers["cache-control"]).toBe("no-store");
    expect(describeInstances).toHaveBeenCalledTimes(1);
    expect(body).toMatchObject({ version: 1, generatedAt: new Date(NOW).toISOString(), counts: { ...zeros(), chat: 1 }, readyCounts: { ...zeros(), chat: 1 } });
    const models = (body as unknown as { models: Array<Record<string, unknown>> }).models;
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({ id: "own:mine/gpt-legacy", routeId: "own:mine/gpt-legacy", providerLabel: "My Codex", type: "chat", typeSource: "legacy", ready: true });
    expect(JSON.stringify(body)).not.toContain("route-secret-token");
    expect(CLIENT_ALLOW.some((rule) => rule.methods.includes("GET") && rule.path.test("/api/self-models"))).toBe(true);
  });
});
