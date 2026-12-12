import type { AppConfig } from "../config.ts";
import { voiceCredential } from "../included-services.ts";
import * as chatterbox from "./chatterbox.ts";
import * as elevenlabs from "./elevenlabs.ts";
import * as grok from "./grok.ts";
import * as fish from "./fish.ts";
import * as gemini from "./gemini.ts";
import * as moss from "./moss.ts";
import * as deepseek from "./deepseek.ts";
import * as systemVoices from "./system-voices.ts";
import * as gateway from "./gateway.ts";
import { resolveAiModel, type AiResolveFailure } from "../ai-model-resolver.ts";

export type VoiceProvider = "elevenlabs" | "fish" | "system" | "chatterbox" | "xai" | "gemini" | "moss" | "deepseek";

export class NoVoiceConfigured extends Error {
  // Not a parameter property: the harness runs under strip-only `node --experimental-strip-types`, which rejects one at load.
  readonly reason: "key" | "voice";

  constructor(reason: "key" | "voice", hint?: string) {
    super(
      hint ??
        (reason === "key"
          ? "Add an ElevenLabs key in Settings on the computer to turn on voice."
          : "Pick a voice in the agent profile."),
    );
    this.reason = reason;
  }
}

const elevenLabs = (cfg: AppConfig) => voiceCredential(cfg.tts?.key);

export function voiceProvider(cfg: AppConfig): VoiceProvider {
  const provider = cfg.tts?.provider;
  return provider === "gemini" || provider === "xai" || provider === "fish" || provider === "system" || provider === "chatterbox" || provider === "moss" || provider === "deepseek" ? provider : "elevenlabs";
}

export function providerConfigured(cfg: AppConfig): boolean {
  const provider = voiceProvider(cfg);
  if (provider === "gemini") return Boolean(cfg.tts?.geminiKey);
  if (provider === "xai") return Boolean(cfg.xai?.key);
  if (provider === "system") return systemVoices.systemVoicesAvailable();
  if (provider === "chatterbox") return Boolean(cfg.tts?.baseUrl?.trim());
  if (provider === "fish") return Boolean(cfg.tts?.fishKey);
  if (provider === "moss") return Boolean(cfg.tts?.mossKey);
  // DeepSeek 语音用设置里那把 DeepSeek API Key（与对话同一个账户），不另存一把。
  if (provider === "deepseek") return Boolean(cfg.deepseek?.key);
  return Boolean(elevenLabs(cfg));
}

export function voiceConfigured(cfg: AppConfig): boolean {
  const provider = voiceProvider(cfg);
  if (provider === "gemini") return Boolean(cfg.tts?.geminiKey && gemini.isSupportedVoice(cfg.tts?.voice));
  if (provider === "xai") return Boolean(cfg.xai?.key && cfg.tts?.voice);
  if (provider === "system") {
    return systemVoices.systemVoicesAvailable() && Boolean(cfg.tts?.voice);
  }
  if (provider === "chatterbox") return Boolean(cfg.tts?.baseUrl?.trim() && cfg.tts?.voice);
  if (provider === "fish") return Boolean(cfg.tts?.fishKey && cfg.tts?.voice);
  if (provider === "moss") return Boolean(cfg.tts?.mossKey && cfg.tts?.voice);
  if (provider === "deepseek") return Boolean(cfg.deepseek?.key && deepseek.isDeepSeekVoice(cfg.tts?.voice));
  return Boolean(elevenLabs(cfg) && cfg.tts?.voice);
}

export function voiceReady(cfg: AppConfig, voiceId?: string): boolean {
  const provider = voiceProvider(cfg);
  if (provider === "gemini") return Boolean(cfg.tts?.geminiKey && gemini.isSupportedVoice(voiceId || cfg.tts?.voice));
  if (provider === "xai") return Boolean(cfg.xai?.key && (voiceId || cfg.tts?.voice));
  if (provider === "system") {
    return systemVoices.systemVoicesAvailable() && Boolean(voiceId || cfg.tts?.voice);
  }
  if (provider === "chatterbox") return Boolean(cfg.tts?.baseUrl?.trim() && (voiceId || cfg.tts?.voice));
  if (provider === "fish") return Boolean(cfg.tts?.fishKey && (voiceId || cfg.tts?.voice));
  if (provider === "moss") return Boolean(cfg.tts?.mossKey && (voiceId || cfg.tts?.voice));
  if (provider === "deepseek") return Boolean(cfg.deepseek?.key && deepseek.isDeepSeekVoice(voiceId || cfg.tts?.voice));
  return Boolean(elevenLabs(cfg) && (voiceId || cfg.tts?.voice));
}

/** Never includes the key. */
export function describeVoice(cfg: AppConfig) {
  const provider = voiceProvider(cfg);
  const included = provider === "elevenlabs" && elevenLabs(cfg)?.included === true;
  return {
    configured: providerConfigured(cfg),
    ready: voiceConfigured(cfg),
    voice: cfg.tts?.voice ?? "",
    provider,
    baseUrl: provider === "chatterbox" ? (cfg.tts?.baseUrl ?? "") : "",
    model: provider === "gemini" ? (cfg.tts?.model || gemini.DEFAULT_GEMINI_MODEL) : provider === "chatterbox" ? (cfg.tts?.model ?? "") : provider === "deepseek" ? deepseek.DEEPSEEK_TTS_MODEL : "",
    ...(provider === "fish" ? { fishModel: cfg.tts?.fishModel ?? fish.DEFAULT_FISH_MODEL } : {}),
    ...(provider === "moss" ? { mossModel: cfg.tts?.model || moss.DEFAULT_MOSS_TTS_MODEL } : {}),
    ...(included ? { included: true as const } : {}),
  };
}

/** 记账用的模型 id：按字符计价时，价目表按这个名字找单价（DeepSeek 的语音合成有官方刊例价）。 */
export function billingModel(cfg: AppConfig): string {
  return voiceProvider(cfg) === "deepseek" ? deepseek.DEEPSEEK_TTS_MODEL : cfg.tts?.model?.trim() || "tts";
}

/** 记账用的数量：DeepSeek 按「汉字 2 计费字符、其他 1 个」算，别的厂商按字符数。 */
export function billingUnits(cfg: AppConfig, text: string): number {
  if (voiceProvider(cfg) !== "deepseek") return Array.from(text).length;
  let units = 0;
  for (const character of text) units += /\p{Script=Han}/u.test(character) ? 2 : 1;
  return units;
}

export function verifyKey(provider: "elevenlabs" | "fish", key: string) {
  return provider === "fish" ? fish.verifyKey(key) : elevenlabs.verifyKey(key);
}

export async function listVoices(
  cfg: AppConfig,
  run?: systemVoices.Runner,
  search?: fish.VoiceSearch,
): Promise<elevenlabs.Voice[]> {
  const provider = voiceProvider(cfg);
  if (provider === "gemini") return cfg.tts?.geminiKey ? gemini.listVoices() : [];
  if (provider === "xai") return cfg.xai?.key ? grok.listVoices(cfg.xai.key) : [];
  if (provider === "system") return systemVoices.listSystemVoices(run);
  if (provider === "chatterbox") {
    const baseUrl = cfg.tts?.baseUrl?.trim();
    return baseUrl ? chatterbox.listChatterboxVoices(baseUrl, cfg.tts?.compatKey) : [];
  }
  if (provider === "fish") {
    const key = cfg.tts?.fishKey;
    return key ? fish.listVoices(key, search) : [];
  }
  if (provider === "moss") {
    const key = cfg.tts?.mossKey;
    return key ? moss.listVoices(key) : [];
  }
  if (provider === "deepseek") return deepseek.listVoices(cfg.deepseek?.key ?? "");
  const credential = elevenLabs(cfg);
  if (!credential) return [];
  return elevenlabs.listVoices(credential.token, credential.api, search);
}

export async function addSharedVoice(cfg: AppConfig, publicOwnerId: string, voiceId: string, name: string): Promise<string> {
  const credential = voiceProvider(cfg) === "elevenlabs" ? elevenLabs(cfg) : null;
  if (!credential) throw new NoVoiceConfigured("key");
  return elevenlabs.addSharedVoice(credential.token, credential.api, publicOwnerId, voiceId, name);
}

function speechResolutionError(result: AiResolveFailure): string {
  if (result.code === "not-wired") return "这个固定语音模型还没接入调用；请换一个模型或改回自动适配。";
  if (result.code === "no-model") return "当前没有可用的语音模型；请连接 MengBot 或配置一个语音供应商。";
  return "固定的语音模型当前不可用；请换一个模型或改回自动适配。";
}

export function speak(cfg: AppConfig, text: string, voiceId?: string, run?: systemVoices.Runner) {
  const resolved = resolveAiModel(cfg, "voice", "tts");
  if (resolved.ok) {
    if (resolved.source === "mb") {
      if (!resolved.gateway) throw new NoVoiceConfigured("key", "MengBot 聚合还没有可用的语音凭据。");
      return gateway.synthesizeGateway(text, voiceId || cfg.tts?.voice || "alloy", resolved.model, resolved.gateway);
    }
    const provider = voiceProvider(cfg);
    if (resolved.provider && resolved.provider !== provider) {
      throw new NoVoiceConfigured("key", "这个固定语音模型还没接入调用；请换一个模型或改回自动适配。");
    }
  } else if (cfg.ai?.caps?.voice?.mode === "fixed") {
    // A pinned model that cannot run is an explicit error, never a different provider.
    throw new NoVoiceConfigured("key", speechResolutionError(resolved));
  }
  const provider = voiceProvider(cfg);
  if (provider === "gemini") {
    const key = cfg.tts?.geminiKey;
    if (!key) throw new NoVoiceConfigured("key", "Add a Gemini API key in Settings to use Gemini voice.");
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return gemini.synthesize(text, voice, key, cfg.tts?.model);
  }
  if (provider === "xai") {
    const key = cfg.xai?.key;
    if (!key) throw new NoVoiceConfigured("key", "Add an xAI key in Settings to use Grok voice.");
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return grok.synthesize(text, voice, key);
  }
  if (provider === "system") {
    const voice = voiceId || cfg.tts?.voice;
    if (!systemVoices.systemVoicesAvailable() && !run) throw new NoVoiceConfigured("key");
    if (!voice) throw new NoVoiceConfigured("voice");
    return systemVoices.synthesizeSystem(text, voice, run);
  }
  if (provider === "chatterbox") {
    const baseUrl = cfg.tts?.baseUrl?.trim();
    if (!baseUrl) {
      throw new NoVoiceConfigured(
        "key",
        "Add the address of your Chatterbox server in Settings on the computer to turn on voice.",
      );
    }
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return chatterbox.synthesizeChatterbox(text, voice, baseUrl, cfg.tts?.model, cfg.tts?.compatKey);
  }
  if (provider === "fish") {
    const key = cfg.tts?.fishKey;
    if (!key) {
      throw new NoVoiceConfigured(
        "key",
        "Add a Fish Audio key in Settings on the computer to turn on voice.",
      );
    }
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return fish.synthesize(text, voice, key, cfg.tts?.fishModel);
  }
  if (provider === "moss") {
    const key = cfg.tts?.mossKey;
    if (!key) {
      throw new NoVoiceConfigured(
        "key",
        "Add a MOSS key in Settings on the computer to turn on voice.",
      );
    }
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return moss.synthesize(text, voice, key, cfg.tts?.model);
  }
  if (provider === "deepseek") {
    const key = cfg.deepseek?.key;
    if (!key) {
      throw new NoVoiceConfigured(
        "key",
        "Add a DeepSeek API key in Settings on the computer to turn on DeepSeek voice.",
      );
    }
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return deepseek.synthesize(text, voice, key);
  }
  const credential = elevenLabs(cfg);
  if (!credential) throw new NoVoiceConfigured("key");
  const voice = voiceId || cfg.tts?.voice;
  if (!voice) throw new NoVoiceConfigured("voice");
  return elevenlabs.synthesize(text, voice, credential.token, credential.api).audio;
}

export type { Voice } from "./elevenlabs.ts";
