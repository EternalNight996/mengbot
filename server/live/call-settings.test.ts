import { afterEach, describe, expect, it } from "vitest";
import type { AppConfig } from "../config.ts";
import { setAiCatalogForTesting } from "../ai-model-resolver.ts";
import { VENDOR_BUNDLES, type CapabilityDefault, type CapabilityModelRoute, type VendorBundle } from "../model-catalog/capability-bundles.ts";
import { liveConfigSchema, liveRoleSchema } from "./live-config.ts";
import { liveSettingsFor, liveSettingsForClient } from "./live-settings.ts";
import { domesticLiveProvider } from "../../shared/live-providers.ts";

const MOSS_VOICE = "6c3152b1-1d4f-4e49-ade3-09f447712fec";
const SEED_VOICE = "zh_female_xiaohe_jupiter_bigtts";
const MOSS_MODEL = "moss-vl-realtime-1.0";
const DUPLEX_MODEL = "doubao-seed-duplex-1.2.6.1";
const ROUTES: Readonly<Record<string, CapabilityModelRoute>> = {
  [MOSS_MODEL]: { protocol: "moss-live", path: "/api/v1/realtime", available: true },
  [DUPLEX_MODEL]: { protocol: "seeduplex", path: "/api/v1/realtime/volc-duplex", wireModel: "1.2.6.1", available: true },
};
function gatewayCatalog(): VendorBundle[] {
  return [{
    id: "mengbot", name: "MengBot 聚合", keyUrl: "", docsUrl: "",
    capabilities: {
      realtime: {
        baseUrl: "wss://apikey.mengbot.com.cn/api/v1/realtime", model: MOSS_MODEL, auth: "bearer", protocol: "moss-live",
        models: [DUPLEX_MODEL, MOSS_MODEL], modelRoutes: ROUTES,
      } as CapabilityDefault,
    },
  }, ...VENDOR_BUNDLES];
}
function gatewayConfig(options: { caps?: Record<string, unknown>; live?: Record<string, unknown> } = {}): AppConfig {
  return {
    mengbotAccount: { connected: true, token: "mb-gateway-token", baseUrl: "https://apikey.mengbot.com.cn/api/v1" },
    ai: { takeover: false, caps: options.caps ?? {} },
    live: { provider: "mengbot", voice: "", ...options.live },
  } as unknown as AppConfig;
}
const fixedCall = (model: string) => ({ call: { mode: "fixed", modelId: `mb:${model}` } });
afterEach(() => setAiCatalogForTesting(VENDOR_BUNDLES, "static"));

describe("live config schema: tracks, memory and the action switch are strictly validated, old data still parses", () => {
  it("accepts the legacy role shape exactly as before", () => {
    expect(liveRoleSchema.parse({ name: " 小光 ", type: "gentle", prompt: "温柔", voice: MOSS_VOICE, greeting: "你好 {name}", greetingEnabled: false }))
      .toEqual({ name: "小光", type: "gentle", prompt: "温柔", voice: MOSS_VOICE, greeting: "你好 {name}", greetingEnabled: false });
    expect(liveConfigSchema.parse({ provider: "mengbot", roles: { bot1: { name: "旧角色", voice: MOSS_VOICE } } }).roles?.bot1).toEqual({ name: "旧角色", voice: MOSS_VOICE });
  });

  it("accepts per-track roles, memory settings and the per-bot action map", () => {
    const parsed = liveConfigSchema.parse({
      provider: "mengbot",
      allowCallActions: { bot1: true, bot2: false },
      roles: {
        bot1: {
          name: "旧名字", voice: MOSS_VOICE,
          tracks: {
            moss: { name: "MOSS 小光", voice: MOSS_VOICE, type: "calm" },
            seeduplex: { name: "豆包小光", voice: SEED_VOICE, prompt: "活泼一点", greeting: "嗨 {name}", greetingEnabled: true, type: "energetic" },
          },
          memory: { historyTurns: 20, historyChars: 30_000, includeLongTerm: false, rememberCall: false },
        },
        bot2: { memory: { historyTurns: 0, historyChars: 0 } },
      },
    });
    expect(parsed.roles?.bot1?.tracks?.seeduplex?.voice).toBe(SEED_VOICE);
    expect(parsed.roles?.bot1?.tracks?.moss?.voice).toBe(MOSS_VOICE);
    expect(parsed.roles?.bot1?.memory).toEqual({ historyTurns: 20, historyChars: 30_000, includeLongTerm: false, rememberCall: false });
    expect(parsed.roles?.bot2?.memory).toEqual({ historyTurns: 0, historyChars: 0 });
    expect(parsed.allowCallActions).toEqual({ bot1: true, bot2: false });
  });

  it("rejects unknown tracks, unknown fields, out-of-range memory and non-boolean switches", () => {
    const badRoles: unknown[] = [
      { tracks: { openai: { name: "x" } } },
      { tracks: { seeduplex: { voice: SEED_VOICE, extra: 1 } } },
      { tracks: { moss: { unknown: true } } },
      { memory: { historyTurns: 21 } },
      { memory: { historyTurns: -1 } },
      { memory: { historyTurns: 1.5 } },
      { memory: { historyChars: 30_001 } },
      { memory: { historyChars: -1 } },
      { memory: { includeLongTerm: "yes" } },
      { memory: { rememberCall: 1 } },
      { memory: { surprise: true } },
      { voice: "has space" },
    ];
    for (const role of badRoles) expect(liveRoleSchema.safeParse(role).success, JSON.stringify(role)).toBe(false);
    for (const allowCallActions of [{ bot1: "yes" }, { bot1: 1 }, { "bad id!": true }, ["bot1"]]) {
      expect(liveConfigSchema.safeParse({ allowCallActions }).success, JSON.stringify(allowCallActions)).toBe(false);
    }
  });
});

describe("liveSettingsFor.activeVoice describes the line calls actually open", () => {
  it("native 火山引擎 Seeduplex: seeduplex track, real provider and model, the official volcengine voices", () => {
    const settings = liveSettingsFor({ live: { provider: "volcengine" } } as AppConfig);
    const voices = domesticLiveProvider("volcengine")!.voices.map((voice) => ({ id: voice.id, label: voice.label }));
    expect(settings.activeVoice).toEqual({ track: "seeduplex", providerName: "火山引擎 豆包 Seeduplex", model: "1.2.6.1", voices });
    expect(settings.activeVoice?.voices).toHaveLength(3);
    expect(settings.activeVoice?.voices[0]).toEqual({ id: SEED_VOICE, label: "小何 2.0（女声）" });
    // The descriptor never carries a key.
    expect(JSON.stringify(settings)).not.toContain("volcengineKey");
  });

  it("gateway Seeduplex model: seeduplex track even though the provider id is the aggregate mengbot", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const cfg = gatewayConfig({ caps: fixedCall(DUPLEX_MODEL), live: { allowCallActions: { bot1: true, botX: false } } });
    const settings = liveSettingsFor(cfg);
    expect(settings.provider).toBe("mengbot");
    expect(settings.activeVoice).toEqual({
      track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: DUPLEX_MODEL,
      voices: domesticLiveProvider("volcengine")!.voices.map((voice) => ({ id: voice.id, label: voice.label })),
    });
    expect(settings.allowCallActions).toEqual({ bot1: true, botX: false });
    // The client view keeps the descriptor and switch map, and still carries no gateway token.
    const client = liveSettingsForClient(settings);
    expect(client.activeVoice?.track).toBe("seeduplex");
    expect(client.allowCallActions).toEqual({ bot1: true, botX: false });
    expect(JSON.stringify(settings)).not.toContain("mb-gateway-token");
  });

  it("gateway MOSS model pinned explicitly: moss track with the MOSS model and the mengbot voices", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const settings = liveSettingsFor(gatewayConfig({ caps: fixedCall(MOSS_MODEL) }));
    expect(settings.activeVoice).toEqual({
      track: "moss", providerName: "MengBot 聚合实时语音", model: MOSS_MODEL,
      voices: domesticLiveProvider("mengbot")!.voices.map((voice) => ({ id: voice.id, label: voice.label })),
    });
    expect(settings.activeVoice?.voices.map((voice) => voice.id)).toEqual([MOSS_VOICE, "6cc93520-3207-4f7a-bca9-2d560b9c306b"]);
  });

  it("an unpinned gateway call now opens the available Seeduplex line first, never the legacy MOSS relay", () => {
    setAiCatalogForTesting(gatewayCatalog(), "aggregate");
    const settings = liveSettingsFor(gatewayConfig());
    expect(settings.activeVoice).toEqual({
      track: "seeduplex", providerName: "MengBot 聚合 · Seeduplex", model: DUPLEX_MODEL,
      voices: domesticLiveProvider("volcengine")!.voices.map((voice) => ({ id: voice.id, label: voice.label })),
    });
    expect(settings).toMatchObject({ provider: "mengbot", liveModel: DUPLEX_MODEL, liveEndpoint: "wss://apikey.mengbot.com.cn/api/v1/realtime/volc-duplex" });
    expect(settings.voice).toBe(SEED_VOICE);
  });
  it("native MOSS-Live keeps its own provider name and configured model but offers the MOSS voices", () => {
    const settings = liveSettingsFor({ live: { provider: "moss", liveModel: "moss-live-custom" } } as AppConfig);
    expect(settings.activeVoice).toEqual({
      track: "moss", providerName: "MOSS-Live", model: "moss-live-custom",
      voices: domesticLiveProvider("mengbot")!.voices.map((voice) => ({ id: voice.id, label: voice.label })),
    });
  });

  it("is absent for OpenAI, Azure and openai-ws vendors, so old settings payloads are unchanged", () => {
    expect(liveSettingsFor({} as AppConfig)).not.toHaveProperty("activeVoice");
    expect(liveSettingsFor({ live: { provider: "azure" } } as AppConfig)).not.toHaveProperty("activeVoice");
    expect(liveSettingsFor({ live: { provider: "dashscope" } } as AppConfig)).not.toHaveProperty("activeVoice");
    expect(liveSettingsFor({ live: { provider: "xfyun" } } as AppConfig)).not.toHaveProperty("activeVoice");
    // allowCallActions is echoed only when saved; absent otherwise.
    expect(liveSettingsFor({ live: { provider: "volcengine" } } as AppConfig)).not.toHaveProperty("allowCallActions");
  });
});
