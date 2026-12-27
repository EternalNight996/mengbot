import { describe, expect, it } from "vitest";

import type { ConfigStatus } from "@/state/store";
import type { AggregateUsage } from "@/lib/aggregate-quota";
import { capabilityModels, pickerOptions, purposeGroups } from "./ai-capabilities";

const config = {
  openai: { configured: true },
  xai: { configured: false },
  imageGen: { configured: true, provider: "openai", openaiConfigured: true },
  videoGen: { configured: true, model: "seedance-1-0-pro" },
  live: { configured: false },
  tts: { configured: false },
  decider: { configured: false },
} as unknown as ConfigStatus;

const usage = {
  configured: true,
  caps: { image: true, video: true, realtime: false, tts: false, asr: false, decision: false, chat: true },
  unavailable: [], failure: null, gateway: "apikey.mengbot.com.cn", model: null, plan: "Pro", activeUntil: null,
  dreamcoin: 100, cny: 10, period: null, usageByCapability: null,
} satisfies AggregateUsage;


// What a picker may really offer: an unusable row is not a choice, so the dropdown and the
// "has a usable model" badge are judged from the same set.
describe("which rows a picker offers", () => {
  const shelf = {
    origin: "aggregate" as const,
    capabilities: {
      chat: [],
      image: [
        { id: "mb:doubao-seedream-5-5-261028", model: "doubao-seedream-5-5-261028", label: "Seedream 5.5", provider: "MengBot 聚合", operation: "image" as const },
        { id: "mb:gpt-image-2.6-flare", model: "gpt-image-2.6-flare", label: "GPT Image 2.6", provider: "MengBot 聚合", operation: "image" as const },
      ],
      video: [
        { id: "mb:doubao-seedance-2-5", model: "doubao-seedance-2-5", label: "seedance 2.5", provider: "MengBot 聚合", operation: "video" as const, available: false, reason: "上游未开通" },
      ],
      call: [], voice: { tts: [], asr: [] }, judge: [],
    },
  };

  it("offers the picture models the plan answers and keeps the closed one out of the choices", () => {
    const image = pickerOptions(capabilityModels("image", config, usage, shelf));
    const ids = image.selectable.map((model) => model.id);
    expect(ids).toContain("mb:doubao-seedream-5-5-261028");
    expect(ids).toContain("mb:gpt-image-2.6-flare");
    expect(image.upstreamClosed).toEqual([]);
    const video = pickerOptions(capabilityModels("video", config, usage, shelf));
    expect(video.selectable.map((model) => model.id)).not.toContain("mb:doubao-seedance-2-5");
    // Still findable, greyed, with the gateway's own reason.
    expect(video.upstreamClosed.map((model) => model.id)).toContain("mb:doubao-seedance-2-5");
  });

  it("never offers an own model whose provider is not set up", () => {
    const options = pickerOptions(capabilityModels("image", config, usage, shelf));
    expect(options.selectable.map((model) => model.id)).not.toContain("own:grok-imagine-image-2.0");
    expect(options.upstreamClosed.map((model) => model.id)).not.toContain("own:grok-imagine-image-2.0");
    expect(options.selectable.some((model) => model.id === "own:gpt-image-2")).toBe(true);
  });

  it("keeps gateway purpose metadata on call rows so the picker groups native camera vs pure voice correctly", () => {
    const usageCall = { ...usage, caps: { ...usage.caps, realtime: true } };
    const callShelf = {
      ...shelf,
      capabilities: {
        ...shelf.capabilities,
        call: [
          { id: "mb:doubao-seed-duplex-1.2.6.1", model: "doubao-seed-duplex-1.2.6.1", label: "Seeduplex", provider: "MengBot 聚合", operation: "call" as const, available: true, purpose: "voice_only_assistant_control", purposeLabel: "实时语音助手控制（纯语音）", purposeOrder: 3 },
          { id: "mb:doubao-seed-realtime-1.0", model: "doubao-seed-realtime-1.0", label: "SeedRealtime", provider: "MengBot 聚合", operation: "call" as const, available: true, purpose: "realtime_camera_conversation", purposeLabel: "原生实时看摄像头对话", purposeOrder: 1 },
        ],
      },
    };
    const rows = capabilityModels("call", config, usageCall, callShelf);
    const realtime = rows.find((model) => model.id === "mb:doubao-seed-realtime-1.0");
    expect(realtime).toMatchObject({ purpose: "realtime_camera_conversation", purposeLabel: "原生实时看摄像头对话", purposeOrder: 1 });
    const groups = purposeGroups(rows.filter((model) => model.connected));
    expect(groups.map((group) => [group.purpose, group.label, group.models.map((model) => model.id)])).toEqual([
      ["realtime_camera_conversation", "原生实时看摄像头对话", ["mb:doubao-seed-realtime-1.0"]],
      ["voice_only_assistant_control", "实时语音助手控制（纯语音）", ["mb:doubao-seed-duplex-1.2.6.1"]],
    ]);
  });

  it("keeps a closed aggregate row out of the upstream group when an own fix is all that is left", () => {
    const broken = { ...usage, failure: "gateway_error" as const };
    const options = pickerOptions(capabilityModels("image", config, broken, shelf));
    expect(options.selectable.every((model) => model.source === "own")).toBe(true);
    expect(options.upstreamClosed.every((model) => model.source === "mengbot")).toBe(true);
  });
});
