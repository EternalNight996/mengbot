import { describe, expect, it } from "vitest";

import type { ConfigStatus } from "@/state/store";
import type { AggregateUsage } from "@/lib/aggregate-quota";
import {
  allCapabilitiesAutomatic, CAPABILITY_ORDER, capabilityModels, choiceForMode, modelForId, resolveAiSelection,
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
      takeover: false, forceTakeover: false, capsBeforeForce: {}, assigned: {}, disabled: [], migrationVersion: 1, revision: 0,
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
