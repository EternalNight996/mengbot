import { describe, expect, it } from "vitest";
import type { AppConfig } from "../config.ts";
import { nestedKeyStatus, withoutKeyHints } from "../key/key-hint.ts";
import { ownEntries } from "../ai-model-resolver.ts";
import { domesticLiveProvider } from "../../shared/live-providers.ts";
import { liveCallKey, liveSettingsFor } from "./live-settings.ts";
import { liveConfigSchema, liveConfigWithEnv, liveKeyTarget, liveSavePatch, usableLiveKey, type LiveConfig } from "./live-config.ts";

// Synthetic placeholders only. These tests never open a socket or read operator credentials.
const DEDICATED = "fixture-volc-dedicated-9f8e";
const OPENAI = "fixture-openai-live-7c6d";
const native = domesticLiveProvider("volcengine")!;
const CANONICAL = "domestic:openspeech.bytedance.com";
const saved = (current: LiveConfig | undefined, patch: Record<string, unknown>): LiveConfig => ({ ...current, ...liveSavePatch(current, liveConfigSchema.parse(patch)) });
const cfg = (live: LiveConfig, extra: Partial<AppConfig> = {}): AppConfig => ({ live, ...extra }) as AppConfig;

describe("Seeduplex native contract and credentials", () => {
  it("publishes only the pinned protocol contract and its three catalog voices", () => {
    expect(native).toMatchObject({ id: "volcengine", protocol: "seeduplex", model: "1.2.6.1", endpoint: "wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue" });
    expect(native.voices.map((voice) => voice.id)).toEqual(["zh_female_xiaohe_jupiter_bigtts", "zh_male_xiaotian_jupiter_bigtts", "zh_female_vv_jupiter_bigtts"]);
    expect(new Set(native.voices.map((voice) => voice.id)).size).toBe(native.voices.length);
  });

  it("accepts catalog voice ids and rejects malformed ids at the config boundary", () => {
    for (const voice of native.voices) expect(liveConfigSchema.safeParse({ voice: voice.id }).success).toBe(true);
    expect(liveConfigSchema.safeParse({ voice: "not a voice" }).success).toBe(false);
    expect(liveConfigSchema.safeParse({ idleMinutes: 0 }).success).toBe(false);
    expect(liveConfigSchema.safeParse({ idleMinutes: 61 }).success).toBe(false);
  });

  it("saves the dedicated key only in its own slot and binds it to the address the transport actually dials", () => {
    const next = saved(undefined, { provider: "volcengine", volcengineKey: ` ${DEDICATED} ` });
    expect(next).toMatchObject({ key: "", keyFor: CANONICAL, volcengineKey: DEDICATED, provider: "volcengine" });
    expect(usableLiveKey(next)).toBe(DEDICATED);
    expect(next.key).not.toContain(DEDICATED);
  });

  it("ignores a stale custom address inherited from another provider for binding and saving", () => {
    const inherited: LiveConfig = { provider: "moss", liveEndpoint: "wss://moss.invalid.test/realtime", liveModel: "moss-old", voice: "xiaohe", key: "fixture-moss-legacy" };
    expect(liveKeyTarget(inherited)).toBe("domestic:moss.invalid.test");
    const switched = saved(inherited, { provider: "volcengine", volcengineKey: DEDICATED });
    expect(liveKeyTarget(switched)).toBe(CANONICAL);
    expect(usableLiveKey(switched)).toBe(DEDICATED);
    const edited = saved(switched, { liveEndpoint: "wss://unrelated.invalid.test/socket", liveModel: "unrelated-model", voice: native.voices[1]!.id });
    expect(edited.keyFor).toBe(CANONICAL);
    expect(usableLiveKey(edited)).toBe(DEDICATED);
    expect((edited.volcengineKey ?? "").trim()).toBe(DEDICATED);
  });

  it("never borrows the generic live slot or the OpenAI/MengBot live mirror", () => {
    const genericOnly: LiveConfig = { provider: "volcengine", key: OPENAI, keyFor: CANONICAL };
    expect(usableLiveKey(genericOnly)).toBeUndefined();
    const envOnly = liveConfigWithEnv({ provider: "volcengine" }, { MB_OPENAI_LIVE_KEY: OPENAI });
    expect(envOnly.volcengineKey).toBeUndefined();
    expect(usableLiveKey(envOnly)).toBeUndefined();
  });

  it("keeps a dedicated key usable when an unrelated live endpoint arrives from the environment", () => {
    const persisted = saved(undefined, { provider: "volcengine", volcengineKey: DEDICATED });
    const loaded = liveConfigWithEnv(persisted, { MB_LIVE_ENDPOINT: "wss://unrelated.invalid.test/socket" });
    expect(liveKeyTarget(loaded)).toBe(CANONICAL);
    expect(usableLiveKey(loaded)).toBe(DEDICATED);
  });

  it("reads the native dedicated environment slot without turning it into an OpenAI/MengBot credential", () => {
    const loaded = liveConfigWithEnv({ provider: "volcengine" }, { MB_VOLCENGINE_LIVE_KEY: DEDICATED, MB_OPENAI_LIVE_KEY: OPENAI });
    expect(loaded.volcengineKey).toBe(DEDICATED);
    expect(usableLiveKey(loaded)).toBe(DEDICATED);
    expect(usableLiveKey(liveConfigWithEnv({ provider: "openai" }, { MB_VOLCENGINE_LIVE_KEY: DEDICATED }))).toBeUndefined();
  });

  it("lets the dedicated environment key override only its own slot", () => {
    const persisted = saved(undefined, { provider: "volcengine", volcengineKey: DEDICATED });
    const loaded = liveConfigWithEnv(persisted, { MB_VOLCENGINE_LIVE_KEY: `${DEDICATED}-operator`, MB_OPENAI_LIVE_KEY: OPENAI });
    expect(loaded.volcengineKey).toBe(`${DEDICATED}-operator`);
    expect(loaded.key).toBe(OPENAI);
    expect(loaded.keyFor).toBe(CANONICAL);
    expect(usableLiveKey(loaded)).toBe(`${DEDICATED}-operator`);
  });

  it("clears native credentials explicitly and forgets them on a provider switch", () => {
    const live = saved(undefined, { provider: "volcengine", volcengineKey: DEDICATED });
    expect(saved(live, { volcengineKey: "   " })).toMatchObject({ volcengineKey: "", key: "", keyFor: "nowhere" });
    const switched = saved(live, { provider: "moss", liveEndpoint: "wss://moss.invalid.test/realtime" });
    expect(switched.volcengineKey).toBe("");
    expect(usableLiveKey(switched)).toBeUndefined();
    expect(saved(switched, { volcengineKey: DEDICATED })).toMatchObject({ provider: "moss" });
    expect(usableLiveKey(saved(switched, { volcengineKey: DEDICATED }))).toBeUndefined();
  });

  it("ignores client-supplied bindings and retains the binding across non-secret setting saves", () => {
    const live = saved(undefined, { provider: "volcengine", volcengineKey: DEDICATED });
    const hijacked = liveConfigSchema.parse({ provider: "volcengine", keyFor: "openai", voice: native.voices[2]!.id });
    expect(saved(live, hijacked)).toMatchObject({ keyFor: CANONICAL, volcengineKey: DEDICATED });
    expect(usableLiveKey(saved(live, hijacked))).toBe(DEDICATED);
  });

  it("projects only native settings and does not present the dedicated key under an OpenAI slot", () => {
    const dedicated = saved(undefined, { provider: "volcengine", volcengineKey: DEDICATED });
    const config = cfg(dedicated);
    const settings = liveSettingsFor(config);
    expect(settings).toMatchObject({ configured: true, liveEndpoint: native.endpoint, liveModel: native.model, voice: native.voices[0]!.id });
    expect(JSON.stringify(settings)).not.toContain(DEDICATED);
    expect(liveCallKey(config)).toEqual({ key: DEDICATED, source: "live" });
    expect(nestedKeyStatus(config)).toMatchObject({ openaiLiveKey: { configured: false }, volcengineLiveKey: { configured: true } });
    expect(nestedKeyStatus(config).openaiLiveKey).not.toHaveProperty("last4");
    expect(JSON.stringify(withoutKeyHints(nestedKeyStatus(config)))).not.toMatch(/last4|fixture-volc/);

    const genericOnly = cfg({ provider: "volcengine", key: OPENAI, liveEndpoint: native.endpoint });
    expect(liveCallKey(genericOnly)).toBeNull();
    expect(liveSettingsFor(genericOnly).configured).toBe(false);
    expect(nestedKeyStatus(genericOnly)).toMatchObject({ openaiLiveKey: { configured: false }, volcengineLiveKey: { configured: false } });
    expect(liveSettingsFor(cfg(genericOnly.live!, { mengbotAccount: { connected: true, token: "fixture-gateway", baseUrl: "https://gw.invalid.test/v1" } }))).toMatchObject({ configured: false });
  });

  it("keeps the original OpenAI binding and slot inventory for non-native providers", () => {
    const openai = cfg(saved(undefined, { provider: "openai", key: OPENAI }));
    expect(nestedKeyStatus(openai)).toMatchObject({ openaiLiveKey: { configured: true }, volcengineLiveKey: { configured: false } });
    expect(liveKeyTarget(openai.live)).toBe("openai");
    expect(usableLiveKey(openai.live)).toBe(OPENAI);
    expect(openaiLiveKeyLastFour(openai)).toBe(OPENAI.slice(-4));
  });

  it("reports native call availability separately from generic and gateway credentials", () => {
    const generic = cfg({ provider: "volcengine", key: OPENAI, keyFor: CANONICAL });
    expect(ownEntries("call", generic)[0]).toMatchObject({ provider: "volcengine", model: native.model, available: false });
    const dedicated = cfg(saved(undefined, { provider: "volcengine", volcengineKey: DEDICATED }));
    expect(ownEntries("call", dedicated)[0]).toMatchObject({ provider: "volcengine", model: native.model, available: true });
  });
});

function openaiLiveKeyLastFour(config: AppConfig): string | undefined {
  return nestedKeyStatus(config).openaiLiveKey.last4;
}
