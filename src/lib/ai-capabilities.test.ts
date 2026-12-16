import { describe, expect, it } from "vitest";

import type { ConfigStatus } from "@/state/store";
import type { AggregateUsage } from "@/lib/aggregate-quota";
import {
  aggregateCanTakeover, aggregateUsableCapabilities, allCapabilitiesAutomatic, CAPABILITY_ORDER, capabilityModels, choiceForMode, modelForId, resolveAiSelection,
  takeoverOffPatch,
} from "./ai-capabilities";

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
    // One entry per capability in CAPABILITY_ORDER: chat, image, video, voice, call, judge.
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

describe("takeover eligibility and consistent off state", () => {
  it("counts only explicit true capabilities of a configured, reachable gateway", () => {
    expect(aggregateUsableCapabilities(usage)).toEqual(["chat", "image", "video", "voice", "judge"]);
    expect(aggregateCanTakeover(usage)).toBe(true);
    expect(aggregateUsableCapabilities({ ...usage, caps: { ...usage.caps, realtime: true, decision: true, chat: true } })).toEqual(["chat", "image", "video", "call", "voice", "judge"]);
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
