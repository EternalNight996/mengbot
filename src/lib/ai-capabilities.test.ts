import { describe, expect, it } from "vitest";

import type { ConfigStatus } from "@/state/store";
import type { AggregateUsage } from "@/lib/aggregate-quota";
import {
  aggregateCanTakeover, aggregateUsableCapabilities, allCapabilitiesAutomatic, CAPABILITY_ORDER, capabilityModels, choiceForMode, modelForId, normalizeAiCatalog, normalizeAiSettingsView, resolveAiSelection,
  pickerOptions, takeoverOffPatch, type AiCatalogResponse, type LegacyAiCatalogResponse, type ModelReadiness,
} from "./ai-capabilities";
import type { AiSettingsView } from "../../shared/ai-settings";

const config = {
  openai: { configured: true },
  xai: { configured: false },
  imageGen: { configured: true, provider: "openai", openaiConfigured: true },
  videoGen: { configured: true, model: "seedance-1-0-pro" },
  live: { configured: false },
  tts: { configured: true, ready: true, provider: "elevenlabs", voice: "alloy" },
  decider: { configured: true, provider: "openrouter", model: "deepseek/deepseek-v4-flash", enabled: true, jobs: { roomRouting: true } },
} as unknown as ConfigStatus;

const usage = {
  configured: true,
  caps: { image: true, video: true, realtime: false, tts: true, asr: true, decision: true, chat: true },
  unavailable: ["realtime"],
  failure: null,
  gateway: "apikey.mengbot.com.cn",
  model: null,
  plan: "Pro",
  activeUntil: null,
  dreamcoin: 100,
  cny: 10,
  period: null,
  usageByCapability: null,
} satisfies AggregateUsage;

describe("AI capability resolution", () => {
  it("lists connected models first and keeps disconnected rows for 去配置", () => {
    const models = capabilityModels("image", config, usage);
    expect(models[0]).toMatchObject({ id: "mb:seedream-image-v5.0-flash", connected: true });
    expect(models.find((model) => model.id === "own:grok-imagine-image-2.0")).toMatchObject({ connected: false });
    expect(models.find((model) => model.id === "own:gpt-image-2")).toMatchObject({ connected: true });
  });

  it("automatic mode picks MengBot first, and explains why", () => {
    const models = capabilityModels("image", config, usage);
    const selection = resolveAiSelection("image", { mode: "auto" }, models);
    expect(selection.status).toBe("auto");
    expect(selection.model?.id).toBe("mb:seedream-image-v5.0-flash");
    expect(selection.reason).toBe("auto-mengbot");
  });

  it("a fixed model that is unavailable never silently falls back", () => {
    const models = capabilityModels("image", config, usage);
    const selection = resolveAiSelection("image", { mode: "fixed", modelId: "own:grok-imagine-image-2.0" }, models);
    expect(selection.status).toBe("unavailable");
    expect(selection.fixedId).toBe("own:grok-imagine-image-2.0");
    expect(selection.reason).toBe("fixed-unavailable");
  });

  it("an unknown migrated model stays visible and unavailable", () => {
    const model = modelForId("own:old-gateway/model", "judge");
    expect(model).toMatchObject({ label: "old-gateway/model", source: "own" });
    const selection = resolveAiSelection("judge", { mode: "fixed", modelId: model.id }, capabilityModels("judge", config, usage));
    expect(selection.status).toBe("unavailable");
  });

  it("all-default clears every fixed override, while leaving the shape of the section intact", () => {
    const settings = {
      takeover: false, clientHosted: false, forceTakeover: false, capsBeforeForce: {}, assigned: {}, disabled: [], migrationVersion: 1, revision: 0,
      caps: { image: { mode: "fixed" as const, modelId: "own:gpt-image-2" }, video: { mode: "fixed" as const, modelId: "mb:Kling-2.1" } },
      advanced: { reasoning: "auto" as const, fallbackOrder: ["mengbot", "own", "error"] },
    };
    const next = allCapabilitiesAutomatic(settings);
    expect(next.caps.image).toEqual({ mode: "auto" });
    expect(next.caps.judge).toEqual({ mode: "auto" });
    // One entry per capability in CAPABILITY_ORDER: chat, image, video, call, tts, asr, judge.
    expect(Object.keys(next.caps).sort()).toEqual([...CAPABILITY_ORDER].sort());
  });

  it("clicking fixed without a model id stays automatic", () => {
    expect(choiceForMode("image", "fixed")).toEqual({ mode: "auto" });
    expect(choiceForMode("image", "fixed", "own:gpt-image-2")).toMatchObject({ mode: "fixed", modelId: "own:gpt-image-2" });
  });
});

describe("a chat model the server listed from a configured instance", () => {
  const catalog = {
    origin: "aggregate" as const,
    capabilities: {
      chat: [
        { id: "mb:deepseek-v4-pro", model: "deepseek-v4-pro", label: "deepseek-v4-pro", provider: "MengBot 聚合", operation: "chat" as const },
        { id: "own:mine/qwen3-32b", model: "qwen3-32b", label: "我的 vLLM · qwen3-32b", provider: "mine", operation: "chat" as const, source: "own" as const, connected: true },
      ],
      image: [], video: [], call: [], voice: { tts: [], asr: [] }, judge: [],
    },
  };

  it("is listed as an own model under the instance's own name", () => {
    const models = capabilityModels("chat", config, usage, catalog);
    expect(models.find((model) => model.id === "own:mine/qwen3-32b")).toMatchObject({
      source: "own", provider: "mine", label: "我的 vLLM · qwen3-32b", connected: true,
    });
  });

  it("never wins by itself: automatic stays on MengBot even when the own model is connected", () => {
    const models = capabilityModels("chat", config, usage, catalog);
    const selection = resolveAiSelection("chat", { mode: "auto" }, models);
    expect(selection.status).toBe("auto");
    expect(selection.model?.id).toBe("mb:deepseek-v4-pro");
  });

  it("wins only when the person pinned it, and stays unavailable when the instance is offline", () => {
    const models = capabilityModels("chat", config, usage, catalog);
    expect(resolveAiSelection("chat", { mode: "fixed", modelId: "own:mine/qwen3-32b" }, models)).toMatchObject({
      status: "fixed", model: { id: "own:mine/qwen3-32b" },
    });
    const offline = { ...catalog, capabilities: { ...catalog.capabilities, chat: [catalog.capabilities.chat[0]!, { ...catalog.capabilities.chat[1]!, connected: false }] } };
    const down = capabilityModels("chat", config, usage, offline);
    expect(resolveAiSelection("chat", { mode: "fixed", modelId: "own:mine/qwen3-32b" }, down).status).toBe("unavailable");
  });
});

describe("a shelf that lists more than the plan names", () => {
  const shelf = {
    origin: "aggregate" as const,
    capabilities: {
      chat: [
        { id: "mb:deepseek-v4-pro", model: "deepseek-v4-pro", label: "deepseek-v4-pro", provider: "MengBot 聚合", operation: "chat" as const },
        { id: "mb:kimi-k3", model: "kimi-k3", label: "kimi-k3", provider: "MengBot 聚合", operation: "chat" as const },
      ],
      image: [], video: [
        { id: "mb:doubao-seedance-2-5", model: "doubao-seedance-2-5", label: "seedance 2.5", provider: "MengBot 聚合", operation: "video" as const, available: false, reason: "上游未开通" },
      ],
      call: [], voice: { tts: [], asr: [] }, judge: [],
    },
  };

  it("keeps a model whose upstream is closed, and says why instead of hiding it", () => {
    const models = capabilityModels("video", { ...config, ai: undefined } as unknown as ConfigStatus, { ...usage, caps: { video: true } }, shelf);
    const row = models.find((model) => model.id === "mb:doubao-seedance-2-5");
    expect(row).toMatchObject({ connected: false, note: "upstream-off", upstreamReason: "上游未开通" });
  });

  it("treats a capability the plan never mentions as usable when the shelf lists it", () => {
    const quiet = { ...usage, caps: {} };
    const models = capabilityModels("chat", config, quiet, shelf);
    expect(models.filter((model) => model.source === "mengbot").every((model) => model.connected)).toBe(true);
    expect(resolveAiSelection("chat", { mode: "auto" }, models).status).toBe("auto");
  });

  it("lets judgement borrow the conversation models when the shelf has no decision rows", () => {
    const models = capabilityModels("judge", config, usage, shelf);
    // The borrowed conversation models come first; the catalogue's own judge rows still follow them.
    expect(models.slice(0, 2).map((model) => model.id)).toEqual(["mb:deepseek-v4-pro", "mb:kimi-k3"]);
    expect(models[0]).toMatchObject({ capability: "judge", operation: "chat" });
    expect(resolveAiSelection("judge", { mode: "auto" }, models).status).toBe("auto");
  });
});

describe("readiness projection separates sellable, manually selectable and verified-for-auto", () => {
  const target = "mb:deepseek-v4-1-flash-261214";
  const row = (id: string, readiness?: ModelReadiness, available = true, operation: "chat" | "image" | "video" | "call" | "tts" | "asr" = "chat") => ({
    id: `mb:${id}`, model: id, label: id, provider: "MengBot 聚合", operation,
    available, availabilityReason: available ? null : "上游暂不可用", reason: available ? null : "上游暂不可用",
    availabilityScope: "catalog", upstreamHealth: { status: "unknown", healthChecked: false },
    ...(readiness ? { readiness } : {}),
  });
  const verified: ModelReadiness = { state: "verified", routeReady: true, reason: null, source: "traffic", recent: { windowHours: 24, success: 3, error: 0 } };
  const unknownRoutable: ModelReadiness = { state: "unknown", routeReady: true, reason: "尚无近期实测", source: "traffic" };
  const degraded: ModelReadiness = { state: "degraded", routeReady: true, reason: "最近真实调用失败：model_not_available", reasonCodes: ["model_not_available"], source: "traffic" };
  const unavailable: ModelReadiness = { state: "unavailable", routeReady: false, reason: "当前密钥未获该模型授权", reasonCodes: ["model_filtered"], source: "traffic" };
  const shelfFor = (operation: "chat" | "image" | "video" | "call" | "tts" | "asr", rows: ReturnType<typeof row>[]): AiCatalogResponse => ({
    origin: "aggregate",
    capabilities: {
      chat: [], image: [], video: [], call: [], tts: [], asr: [], judge: [], ...{ [operation]: rows },
    },
  });
  const shelf = (...rows: ReturnType<typeof row>[]): AiCatalogResponse => shelfFor("chat", rows);
  const notApplicable: ModelReadiness = {
    state: "unknown", applicable: false, routeReady: null, reason: null, reasonCodes: ["not_gateway_routed"],
    recent: { windowHours: 24, success: null, error: null }, observedAt: null, stale: false, source: "not_applicable",
  };

  it("normalizes and preserves readiness/availability metadata instead of dropping it", () => {
    const normalized = normalizeAiCatalog(shelf(row("deepseek-v4-1-flash-261214", verified)));
    expect(normalized?.capabilities.chat[0]).toMatchObject({ available: true, availabilityScope: "catalog", readiness: verified, upstreamHealth: { status: "unknown", healthChecked: false } });
  });

  it("a verified hardcoded target is healthy and wins; an unknown target never beats another verified model", () => {
    const models = capabilityModels("chat", config, usage, shelf(row("deepseek-v4-1-flash-261214", verified), row("other-verified", verified)));
    expect(models.find((model) => model.id === target)).toMatchObject({ connected: true, verified: true, readiness: { state: "verified" } });
    expect(resolveAiSelection("chat", { mode: "auto" }, models)).toMatchObject({ status: "auto", reason: "auto-mengbot", model: { id: target, verified: true } });

    const unknownFirst = capabilityModels("chat", config, usage, shelf(row("deepseek-v4-1-flash-261214", unknownRoutable), row("other-verified", verified)));
    const targetRow = unknownFirst.find((model) => model.id === target)!;
    expect(targetRow).toMatchObject({ connected: true, readiness: { state: "unknown" } });
    expect(Boolean(targetRow.verified)).toBe(false);
    expect(unknownFirst[0]?.id).toBe("mb:other-verified");
    expect(resolveAiSelection("chat", { mode: "auto" }, unknownFirst)).toMatchObject({ status: "auto", model: { id: "mb:other-verified", verified: true } });
  });

  it("unknown-but-routable stays manually selectable, yet is not auto-recommended when no verified aggregate exists", () => {
    const models = capabilityModels("chat", config, usage, shelf(row("deepseek-v4-1-flash-261214", unknownRoutable)));
    const targetRow = models.find((model) => model.id === target)!;
    expect(targetRow).toMatchObject({ connected: true, readiness: { state: "unknown", routeReady: true } });
    expect(Boolean(targetRow.verified)).toBe(false);
    expect(pickerOptions(models).selectable.some((model) => model.id === target)).toBe(true);
    expect(resolveAiSelection("chat", { mode: "auto" }, models)).toEqual({ status: "none", reason: "none" });
    expect(resolveAiSelection("chat", { mode: "fixed", modelId: target }, models)).toMatchObject({ status: "fixed", model: { id: target, verified: false } });
  });

  it("when no aggregate is verified, auto falls back to an actually connected own model rather than unknown aggregate", () => {
    const catalog: AiCatalogResponse = {
      origin: "aggregate",
      capabilities: {
        chat: [
          row("deepseek-v4-1-flash-261214", unknownRoutable),
          { id: "own:mine/qwen", model: "qwen", label: "Mine · qwen", provider: "mine", operation: "chat", source: "own", connected: true },
        ],
        image: [], video: [], call: [], tts: [], asr: [], judge: [],
      },
    };
    const selection = resolveAiSelection("chat", { mode: "auto" }, capabilityModels("chat", config, usage, catalog));
    expect(selection).toMatchObject({ status: "auto", reason: "auto-own", model: { id: "own:mine/qwen", source: "own" } });
  });

  it.each([
    ["degraded", degraded, "最近真实调用失败：model_not_available"],
    ["unavailable", unavailable, "当前密钥未获该模型授权"],
  ])("%s aggregate rows are not selectable and expose the concrete reason", (_label, readiness, expectedReason) => {
    const models = capabilityModels("chat", config, usage, shelf(row("deepseek-v4-1-flash-261214", readiness)));
    const targetRow = models.find((model) => model.id === target)!;
    expect(targetRow).toMatchObject({ connected: false, upstreamOff: true, upstreamReason: expectedReason, verified: false });
    expect(pickerOptions(models).upstreamClosed.some((model) => model.id === target)).toBe(true);
    expect(resolveAiSelection("chat", { mode: "fixed", modelId: target }, models)).toMatchObject({ status: "unavailable", reason: "fixed-unavailable", model: { upstreamReason: expectedReason } });
  });

  it("unknown with routeReady=false is closed locally and never auto-selected", () => {
    const notReady: ModelReadiness = { state: "unknown", routeReady: false, reason: "没有可用路由", source: "traffic" };
    const models = capabilityModels("chat", config, usage, shelf(row("deepseek-v4-1-flash-261214", notReady)));
    expect(models.find((model) => model.id === target)).toMatchObject({ connected: false, upstreamOff: true, upstreamReason: "没有可用路由", verified: false });
  });

  it("legacy apikey without readiness stays auto-compatible for rolling upgrades but is explicitly unverified", () => {
    const models = capabilityModels("chat", config, usage, shelf(row("legacy-chat")));
    const legacy = models.find((model) => model.id === "mb:legacy-chat")!;
    expect(legacy).toMatchObject({ connected: true, readiness: { state: "unknown", routeReady: true, source: "legacy" } });
    expect(Boolean(legacy.verified)).toBe(false);
    expect(resolveAiSelection("chat", { mode: "auto" }, models)).toMatchObject({ status: "auto", model: { id: "mb:legacy-chat", verified: false } });
  });

  it.each(["image", "video", "call", "tts", "asr"] as const)("non-applicable %s readiness keeps legacy availability, selection and automatic routing", (operation) => {
    const id = `mb:local-${operation}`;
    const variants: ModelReadiness[] = [
      notApplicable,
      // Even a malformed state on a row explicitly marked non-applicable must not activate gateway gates.
      { ...notApplicable, state: "degraded", reason: "不应生效的网关状态" },
    ];
    for (const readiness of variants) {
      const opUsage = operation === "call" ? { ...usage, caps: { ...usage.caps, realtime: true } } : usage;
      const models = capabilityModels(operation, config, opUsage, shelfFor(operation, [row(`local-${operation}`, readiness, true, operation)]));
      const item = models.find((model) => model.id === id)!;
      expect(item).toMatchObject({ connected: true, verified: false, readiness: { applicable: false, routeReady: null, source: "not_applicable" } });
      expect(item.upstreamOff).toBeUndefined();
      expect(item.note).toBeUndefined();
      expect(pickerOptions(models).selectable.some((model) => model.id === id)).toBe(true);
      expect(pickerOptions(models).upstreamClosed.some((model) => model.id === id)).toBe(false);
      expect(resolveAiSelection(operation, { mode: "fixed", modelId: id }, models)).toMatchObject({ status: "fixed", model: { id, verified: false } });
      const automatic = resolveAiSelection(operation, { mode: "auto" }, models);
      expect(automatic.status).toBe("auto");
      expect(automatic.model).toMatchObject({ id, source: "mengbot" });
      expect(Boolean(automatic.model?.verified)).toBe(false);
    }
  });

  it("non-applicable readiness does not override a real legacy available:false decision", () => {
    const models = capabilityModels("video", config, usage, shelfFor("video", [row("video-closed", notApplicable, false, "video")]));
    const item = models.find((model) => model.id === "mb:video-closed")!;
    expect(item).toMatchObject({ connected: false, upstreamOff: true, upstreamReason: "上游暂不可用", verified: false });
    expect(pickerOptions(models).selectable.some((model) => model.id === "mb:video-closed")).toBe(false);
  });

  it("keeps the concrete legacy reason when a non-applicable row's generic readiness text must not mask it", () => {
    const denied = "上游鉴权失败（HTTP 401）";
    const generic = "该能力由本地适配器直连或不适用网关路由诊断，尚未接入模型级实测就绪";
    const raw = row("video-auth", { ...notApplicable, reason: generic }, false, "video");
    raw.availabilityReason = denied;
    raw.reason = denied;
    const models = capabilityModels("video", config, usage, shelfFor("video", [raw]));
    expect(models.find((model) => model.id === "mb:video-auth")).toMatchObject({
      connected: false, upstreamOff: true, upstreamReason: denied, verified: false,
      readiness: { state: "unknown", applicable: false, source: "not_applicable", reason: generic },
    });
    expect(pickerOptions(models).upstreamClosed.some((model) => model.id === "mb:video-auth")).toBe(true);

    // Older payloads may only have the `reason` alias, so it is the first fallback before readiness.
    const aliasOnly = row("video-alias-only", { ...notApplicable, reason: generic }, false, "video");
    aliasOnly.availabilityReason = null;
    aliasOnly.reason = "旧接口给出的具体原因";
    const aliasModels = capabilityModels("video", config, usage, shelfFor("video", [aliasOnly]));
    expect(aliasModels.find((model) => model.id === "mb:video-alias-only")?.upstreamReason).toBe("旧接口给出的具体原因");
  });

  it("keeps gateway-applicable readiness explanations unchanged for verified, degraded and unavailable rows", () => {
    const degradedModels = capabilityModels("chat", config, usage, shelf(row("degraded", degraded)));
    expect(degradedModels.find((model) => model.id === "mb:degraded")).toMatchObject({ connected: false, upstreamOff: true, upstreamReason: degraded.reason });
    const unavailableModels = capabilityModels("chat", config, usage, shelf(row("unavailable", unavailable)));
    expect(unavailableModels.find((model) => model.id === "mb:unavailable")).toMatchObject({ connected: false, upstreamOff: true, upstreamReason: unavailable.reason });
    const verifiedWithReason: ModelReadiness = { ...verified, reason: "近期真实调用已成功" };
    const verifiedModels = capabilityModels("chat", config, usage, shelf(row("verified-closed", verifiedWithReason, false)));
    expect(verifiedModels.find((model) => model.id === "mb:verified-closed")).toMatchObject({ upstreamOff: true, upstreamReason: verifiedWithReason.reason });
  });

  it("non-chat non-applicable rows never make an unverified chat model look verified or auto-recommended", () => {
    const catalog: AiCatalogResponse = {
      origin: "aggregate",
      capabilities: {
        chat: [row("deepseek-v4-1-flash-261214", unknownRoutable)],
        image: [row("local-image", notApplicable, true, "image")],
        video: [row("local-video", notApplicable, true, "video")],
        call: [row("local-call", notApplicable, true, "call")],
        tts: [row("local-tts", notApplicable, true, "tts")],
        asr: [row("local-asr", notApplicable, true, "asr")],
        judge: [],
      },
    };
    const chat = capabilityModels("chat", config, usage, catalog);
    expect(chat.find((model) => model.id === target)).toMatchObject({ connected: true, verified: false, readiness: { state: "unknown", applicable: true } });
    expect(resolveAiSelection("chat", { mode: "auto" }, chat)).toEqual({ status: "none", reason: "none" });
    for (const operation of ["image", "video", "call", "tts", "asr"] as const) {
      const opUsage = operation === "call" ? { ...usage, caps: { ...usage.caps, realtime: true } } : usage;
      const selection = resolveAiSelection(operation, { mode: "auto" }, capabilityModels(operation, config, opUsage, catalog));
      expect(selection.status).toBe("auto");
      expect(Boolean(selection.model?.verified)).toBe(false);
    }
  });
});

describe("takeover eligibility and consistent off state", () => {
  it("counts only explicit true capabilities of a configured, reachable gateway", () => {
    expect(aggregateUsableCapabilities(usage)).toEqual(["chat", "image", "video", "tts", "asr", "judge"]);
    expect(aggregateCanTakeover(usage)).toBe(true);
    expect(aggregateUsableCapabilities({ ...usage, caps: { ...usage.caps, realtime: true, decision: true, chat: true } })).toEqual(["chat", "image", "video", "call", "tts", "asr", "judge"]);
    // TTS and ASR are independent entitlements: one being true never turns the other on.
    expect(aggregateUsableCapabilities({ ...usage, caps: { tts: true, asr: false } })).toEqual(["tts"]);
    expect(aggregateUsableCapabilities({ ...usage, caps: { tts: false, asr: true } })).toEqual(["asr"]);
    expect(aggregateUsableCapabilities({ ...usage, caps: { chat: false, image: false, video: false, realtime: false, tts: false, asr: false, decision: false } })).toEqual([]);
    expect(aggregateUsableCapabilities({ ...usage, caps: {} })).toEqual([]);
    expect(aggregateUsableCapabilities({ ...usage, failure: "unauthorized", caps: { chat: true } })).toEqual([]);
    expect(aggregateUsableCapabilities({ ...usage, configured: false, caps: { chat: true } })).toEqual([]);
    expect(aggregateUsableCapabilities(null)).toEqual([]);
    for (const blocked of [undefined, null, { ...usage, caps: { chat: false } }, { ...usage, failure: "gateway_error" as const }]) {
      expect(aggregateCanTakeover(blocked)).toBe(false);
    }
  });

  it("builds the same off patch for both the takeover switch and stale-flag repair", () => {
    const snapshot = { image: { mode: "fixed" as const, modelId: "own:gpt-image-2" } };
    expect(takeoverOffPatch({ forceTakeover: true, capsBeforeForce: snapshot })).toEqual({
      takeover: false, forceTakeover: false, caps: snapshot, capsBeforeForce: {}, assigned: {},
    });
    // Plain takeover off keeps the person's current capability choices.
    const plain = takeoverOffPatch({ forceTakeover: false, capsBeforeForce: snapshot });
    expect(plain).toEqual({ takeover: false, forceTakeover: false, capsBeforeForce: {}, assigned: {} });
    expect(plain).not.toHaveProperty("caps");
  });
});

describe("independent read-aloud (tts) and voice-input (asr) capabilities", () => {
  it("keeps TTS and ASR catalogue rows on separate shelves with their own kinds and automatic models", () => {
    const tts = capabilityModels("tts", config, usage);
    const asr = capabilityModels("asr", config, usage);
    expect(tts.filter((model) => model.source === "mengbot").map((model) => model.id)).toEqual(["mb:minimax-speech-2.8-hd", "mb:minimax-speech-2.8-turbo"]);
    expect(tts.some((model) => model.id === "mb:wand-asr-v1")).toBe(false);
    expect(tts.filter((model) => model.source === "own").map((model) => model.id)).toEqual(expect.arrayContaining(["own:elevenlabs", "own:fish-audio", "own:gemini-tts", "own:moss-tts", "own:system-voice"]));
    expect(tts.every((model) => model.capability === "tts" && model.kindKey === "settings.ai.kind.tts")).toBe(true);
    expect(asr.filter((model) => model.source === "mengbot").map((model) => model.id)).toEqual(["mb:wand-asr-v1"]);
    expect(asr.some((model) => model.capability === "tts" || model.id.includes("minimax-speech") || model.id === "own:elevenlabs")).toBe(false);
    expect(asr.every((model) => model.capability === "asr" && model.kindKey === "settings.ai.kind.asr")).toBe(true);
    expect(resolveAiSelection("tts", { mode: "auto" }, tts)).toMatchObject({ status: "auto", model: { id: "mb:minimax-speech-2.8-hd" } });
    expect(resolveAiSelection("asr", { mode: "auto" }, asr)).toMatchObject({ status: "auto", model: { id: "mb:wand-asr-v1" } });
    expect(resolveAiSelection("tts", { mode: "fixed", modelId: "mb:wand-asr-v1" }, tts)).toMatchObject({ status: "unavailable" });
    expect(resolveAiSelection("asr", { mode: "fixed", modelId: "mb:minimax-speech-2.8-hd" }, asr)).toMatchObject({ status: "unavailable" });
  });

  it("never guesses ASR from a model id when deciding a capability kind", () => {
    const catalog: AiCatalogResponse = {
      origin: "aggregate",
      capabilities: {
        chat: [], image: [], video: [], call: [], asr: [], judge: [],
        tts: [{ id: "own:acme/transcribe-style-voice", model: "transcribe-style-voice", label: "Transcribe-style voice", provider: "Acme", operation: "tts", source: "own", connected: true }],
      },
    };
    const tts = capabilityModels("tts", config, usage, catalog);
    const named = tts.find((model) => model.id === "own:acme/transcribe-style-voice");
    expect(named).toMatchObject({ capability: "tts", kindKey: "settings.ai.kind.tts", connected: true });
    expect(capabilityModels("asr", config, usage, catalog).some((model) => model.id === named!.id)).toBe(false);
  });

  it("maps an older server's nested voice response into tts/asr, and prefers new keys without duplicating rows", () => {
    const ttsRow = { id: "mb:legacy-tts", model: "legacy-tts", label: "Legacy TTS", provider: "MengBot", operation: "tts" as const };
    const asrRow = { id: "mb:legacy-asr", model: "legacy-asr", label: "Legacy ASR", provider: "MengBot", operation: "asr" as const };
    const legacy: LegacyAiCatalogResponse = {
      origin: "aggregate",
      capabilities: { chat: [], image: [], video: [], call: [], voice: { tts: [ttsRow], asr: [asrRow] }, judge: [] },
    };
    const normalized = normalizeAiCatalog(legacy)!;
    expect(normalized.capabilities.tts).toEqual([ttsRow]);
    expect(normalized.capabilities.asr).toEqual([asrRow]);
    expect(normalized.capabilities).not.toHaveProperty("voice");
    const asrModels = capabilityModels("asr", config, usage, legacy);
    expect(asrModels.find((model) => model.id === "mb:legacy-asr")).toMatchObject({ capability: "asr", kindKey: "settings.ai.kind.asr", operation: "asr", connected: true });
    expect(capabilityModels("tts", config, usage, legacy).some((model) => model.id === "mb:legacy-asr")).toBe(false);
    const freshTts = { ...ttsRow, id: "mb:fresh-tts", label: "Fresh TTS" };
    const freshAsr = { ...asrRow, id: "mb:fresh-asr", label: "Fresh ASR" };
    const both: LegacyAiCatalogResponse = {
      origin: "aggregate",
      capabilities: { chat: [], image: [], video: [], call: [], tts: [freshTts], asr: [freshAsr], voice: { tts: [ttsRow, freshTts], asr: [asrRow, freshAsr] }, judge: [] },
    };
    const preferred = normalizeAiCatalog(both)!;
    expect(preferred.capabilities.tts.map((model) => model.id)).toEqual(["mb:fresh-tts"]);
    expect(preferred.capabilities.asr.map((model) => model.id)).toEqual(["mb:fresh-asr"]);
    const ttsModels = capabilityModels("tts", config, usage, both);
    expect(ttsModels.filter((model) => model.id === "mb:fresh-tts")).toHaveLength(1);
    expect(ttsModels.some((model) => model.id === "mb:legacy-tts")).toBe(false);
  });

  it("supplements each speech shelf only from its own live adapters", () => {
    const speechConfig = {
      ...config,
      tts: { configured: true, ready: true, provider: "elevenlabs", voice: "alloy", ownOptions: [{ id: "own:xai-tts", provider: "xai", label: "xAI Voice", model: "xai-voice-1", ready: true }] },
      transcribe: { configured: true, ready: false, provider: "moss", ownOptions: [{ id: "own:moss-transcribe-1.0", provider: "moss", label: "MOSS ASR", model: "moss-transcribe-1.0", ready: false }] },
    } as unknown as ConfigStatus;
    const tts = capabilityModels("tts", speechConfig, usage);
    const asr = capabilityModels("asr", speechConfig, usage);
    expect(tts.find((model) => model.id === "own:xai-tts")).toMatchObject({ capability: "tts", kindKey: "settings.ai.kind.tts", connected: true, operation: "tts", label: "xAI Voice" });
    expect(tts.some((model) => model.id === "own:moss-transcribe-1.0")).toBe(false);
    expect(asr.find((model) => model.id === "own:moss-transcribe-1.0")).toMatchObject({ capability: "asr", kindKey: "settings.ai.kind.asr", connected: false, note: "not-configured", operation: "asr", label: "MOSS ASR" });
    expect(asr.some((model) => model.id === "own:xai-tts")).toBe(false);
  });
});

describe("frontend compatibility for a legacy single voice view", () => {
  const view = (patch: Record<string, unknown>) => normalizeAiSettingsView({
    takeover: false, clientHosted: false, forceTakeover: false, caps: {}, capsBeforeForce: {}, assigned: {}, disabled: [],
    advanced: { reasoning: "auto", fallbackOrder: ["mengbot", "own", "error"] }, migrationVersion: 1, revision: 1, ...patch,
  } as unknown as AiSettingsView);

  it("maps a legacy fixed TTS or ASR pin to exactly one speech slot and leaves the other automatic", () => {
    const tts = view({ caps: { voice: { mode: "fixed", modelId: "mb:minimax-speech-2.8-hd", updatedAt: 9 } } });
    expect(tts.caps).toEqual({ tts: { mode: "fixed", modelId: "mb:minimax-speech-2.8-hd", updatedAt: 9 }, asr: { mode: "auto" } });
    expect(tts.caps).not.toHaveProperty("voice");
    const asr = view({ caps: { voice: { mode: "fixed", modelId: "mb:wand-asr-v1" } } });
    expect(asr.caps).toEqual({ asr: { mode: "fixed", modelId: "mb:wand-asr-v1" }, tts: { mode: "auto" } });
    expect(view({ caps: { voice: { mode: "auto" } } }).caps).toEqual({ tts: { mode: "auto" }, asr: { mode: "auto" } });
  });

  it("lets explicit new tts/asr choices win over a stale legacy key", () => {
    const next = view({ caps: { voice: { mode: "fixed", modelId: "own:elevenlabs" }, tts: { mode: "fixed", modelId: "own:fish-audio" }, asr: { mode: "auto" } } });
    expect(next.caps).toEqual({ tts: { mode: "fixed", modelId: "own:fish-audio" }, asr: { mode: "auto" } });
  });

  it("folds legacy force snapshots, assignments and disabled flags without leaking voice", () => {
    const next = view({
      capsBeforeForce: { voice: { mode: "fixed", modelId: "own:moss-transcribe-1.0" } },
      assigned: { voice: "own:moss-transcribe-1.0" }, disabled: ["voice", "image"],
    });
    expect(next.capsBeforeForce).toEqual({ asr: { mode: "fixed", modelId: "own:moss-transcribe-1.0" }, tts: { mode: "auto" } });
    expect(next.assigned).toEqual({ asr: "own:moss-transcribe-1.0" });
    expect(next.disabled).toEqual(["tts", "asr", "image"]);
    expect(view({ assigned: { voice: "own:fish-audio" } }).assigned).toEqual({ tts: "own:fish-audio" });
    // A legacy voice disabled flag always means both speech slots off; explicit new items are deduplicated.
    expect(view({ disabled: ["voice", "tts"] }).disabled).toEqual(["tts", "asr"]);
    // Explicit new choices are authoritative even beside a stale legacy voice assignment.
    expect(view({ assigned: { voice: "own:fish-audio", tts: "own:elevenlabs" } }).assigned).toEqual({ tts: "own:elevenlabs" });
    expect(view({ caps: { voice: { mode: "fixed", modelId: "own:fish-audio" }, asr: { mode: "fixed", modelId: "mb:wand-asr-v1" } } }).caps).toEqual({ tts: { mode: "fixed", modelId: "own:fish-audio" }, asr: { mode: "fixed", modelId: "mb:wand-asr-v1" } });
  });
});
