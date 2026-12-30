import { describe, expect, it } from "vitest";
import {
  asrRouteFromConfig, callRouteFromConfig, parseSpeechRouting, speechPlatformName, speechRouteText,
  speechRoutingFromConfig, speechVoiceText, ttsRouteFromConfig,
} from "./speech-routing";

const MB_ROUTING = {
  tts: {
    capability: "tts", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合",
    model: "minimax-speech-2.8-hd", modelLabel: "MiniMax Speech 2.8 HD", voice: "female-shaonv",
    voices: [{ id: "female-shaonv", label: "少女音" }], price: "¥0.10/千字",
  },
  asr: {
    capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合",
    label: "MengBot 聚合", model: "wand-asr-v1", modelLabel: "Wand ASR", price: "¥0.02/分钟",
  },
  call: {
    capability: "realtime", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合",
    model: "doubao-seed-duplex-1.2.6.1", modelLabel: "Seeduplex", price: "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额",
  },
};

describe("speech routing parsing", () => {
  it("accepts the server's effective MengBot routes, derives the voice label and keeps the real model ids", () => {
    const routing = parseSpeechRouting(MB_ROUTING)!;
    expect(routing.tts).toMatchObject({ capability: "tts", source: "mb", provider: "mengbot", platformLabel: "MengBot 聚合", model: "minimax-speech-2.8-hd", voice: "female-shaonv", voiceLabel: "少女音", price: "¥0.10/千字" });
    expect(routing.asr).toMatchObject({ capability: "asr", source: "mb", model: "wand-asr-v1", modelLabel: "Wand ASR", price: "¥0.02/分钟" });
    expect(routing.call).toMatchObject({ capability: "realtime", source: "mb", model: "doubao-seed-duplex-1.2.6.1", modelLabel: "Seeduplex", price: "官方 tokens 原价：文本入 ¥10/M · 音频入 ¥80/M · 缓存 ¥5/M · 文本出 ¥80/M · 音频出 ¥300/M；按实际用量扣余额" });
    expect(JSON.stringify(routing.call)).not.toMatch(/¥1(\/分钟|\.00\/分钟)|¥0\.35/);
    expect(speechRouteText(routing.tts)).toBe("MengBot 聚合 · minimax-speech-2.8-hd");
    expect(speechRouteText(routing.asr)).toBe("MengBot 聚合 · wand-asr-v1");
    expect(speechVoiceText(routing.tts)).toBe("少女音 (female-shaonv)");
  });

  it("rejects malformed or incomplete routing so callers fall back to config", () => {
    expect(parseSpeechRouting(null)).toBeNull();
    expect(parseSpeechRouting("nope")).toBeNull();
    expect(parseSpeechRouting({ tts: MB_ROUTING.tts, asr: MB_ROUTING.asr })).toBeNull();
    expect(parseSpeechRouting({ ...MB_ROUTING, asr: { ...MB_ROUTING.asr, capability: "tts" } })).toBeNull();
    expect(parseSpeechRouting({ ...MB_ROUTING, tts: { ...MB_ROUTING.tts, source: "weird" } })!.tts.source).toBe("none");
  });

  it("keeps self-configured availability and options while MengBot is the effective route", () => {
    const routing = parseSpeechRouting({
      ...MB_ROUTING,
      tts: { ...MB_ROUTING.tts, ownAvailable: true, ownOptions: [
        { id: "own:fish-audio", provider: "fish", label: "Fish Audio", model: "fish-audio", ready: true },
        { id: "own:moss-tts", provider: "moss", label: "MOSS", ready: false },
      ] },
      asr: { ...MB_ROUTING.asr, ownAvailable: true, ownOptions: [{ id: "own:moss-transcribe-1.0", provider: "moss", label: "MOSS ASR", ready: true }] },
    })!;
    expect(routing.tts.ownAvailable).toBe(true);
    expect(routing.tts.ownOptions).toEqual([
      { id: "own:fish-audio", provider: "fish", label: "Fish Audio", model: "fish-audio", ready: true },
      { id: "own:moss-tts", provider: "moss", label: "MOSS", ready: false },
    ]);
    expect(routing.asr.ownOptions?.[0]).toMatchObject({ id: "own:moss-transcribe-1.0", provider: "moss", ready: true });
    const fallback = speechRoutingFromConfig({ tts: { configured: true, ready: true, provider: "mengbot", voice: "female-shaonv", ownAvailable: true, ownOptions: [{ id: "own:fish-audio", provider: "fish", label: "Fish Audio", ready: true }] } });
    expect(fallback.tts?.ownAvailable).toBe(true);
    expect(fallback.tts?.ownOptions?.[0]).toMatchObject({ id: "own:fish-audio", ready: true });
  });
});

describe("effective speech config fallback", () => {
  it("reads self-configured TTS, transcription and calls from the older config shape", () => {
    const tts = ttsRouteFromConfig({ configured: true, ready: true, provider: "elevenlabs", voice: "rachel", model: "eleven_multilingual_v2" })!;
    expect(tts).toMatchObject({ source: "own", provider: "elevenlabs", platformLabel: "ElevenLabs", model: "eleven_multilingual_v2", voice: "rachel", ready: true });
    const asr = asrRouteFromConfig({ provider: "moss", configured: true })!;
    expect(asr).toMatchObject({ source: "own", provider: "moss", platformLabel: "MOSS", model: "moss-transcribe-1.0", ready: true });
    const call = callRouteFromConfig({ configured: true, provider: "azure", azureDeployment: "deploy-1", voice: "v", readTypedReplies: false, idleMinutes: 5 })!;
    expect(call).toMatchObject({ source: "own", provider: "azure", platformLabel: "Azure OpenAI", model: "deploy-1", ready: true });
    expect(speechPlatformName("mengbot")).toBe("MengBot 聚合");
    expect(speechPlatformName("system")).toBe("本机语音");
  });

  it("reports not-configured routes with their reason instead of guessing a provider", () => {
    const routing = speechRoutingFromConfig({
      tts: { configured: false, ready: false, provider: "moss", voice: "", reason: "还没有配置语音合成" },
      transcribe: { provider: "moss", configured: false, reason: "语音转写还没有密钥" },
      live: { configured: false, provider: "openai", voice: "v", readTypedReplies: false, idleMinutes: 5 },
    });
    expect(routing.detected).toBe(false);
    expect(routing.tts).toMatchObject({ source: "none", ready: false, platformLabel: "MOSS" });
    expect(speechRouteText(routing.tts)).toBe("还没有配置语音合成");
    expect(routing.asr).toMatchObject({ source: "none", ready: false });
    expect(speechRouteText(routing.asr)).toBe("语音转写还没有密钥");
    expect(routing.call).toMatchObject({ source: "none", ready: false, provider: "openai" });
    expect(speechRouteText(null)).toBe("");
  });
});
