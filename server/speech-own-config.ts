// Pure, server-only inspection of self-configured speech adapters. No resolver/TTS imports here, so both the
// model resolver and the TTS/ASR status readouts can share one answer without a module cycle. Nothing returned
// by the OwnSpeech* helpers contains a key, token or Authorization header.
import type { AppConfig } from "./config.ts";
import { voiceCredential } from "./included-services.ts";
import { transcriptionConfigured } from "./transcribe-choice.ts";
import * as gemini from "./tts/gemini.ts";
import * as deepseek from "./tts/deepseek.ts";
import * as moss from "./tts/moss.ts";

export type SpeechOwnOperation = "tts" | "asr";
export type TtsOwnProvider = "elevenlabs" | "fish" | "system" | "chatterbox" | "xai" | "gemini" | "moss" | "deepseek";

export interface OwnSpeechOption {
  /** The exact `own:<model>` id to store in `ai.caps.voice.modelId` when pinning this adapter. */
  id: string;
  provider: string;
  label: string;
  model?: string;
  /** Credentials (and, for TTS, a usable voice) are present, so this adapter can actually serve a request. */
  ready: boolean;
}

export interface OwnSpeechAvailability {
  ownAvailable: boolean;
  ownOptions: OwnSpeechOption[];
  ownReason?: string;
}

export interface OwnSpeechAdapter {
  id: string;
  provider: string;
  label: string;
  model: string;
  /** Credentials are present (TTS readiness also needs a voice and is reported separately as `ready`). */
  available: boolean;
  /** Credentials and voice are usable now. ASR has no separate voice pick, so it equals `available`. */
  ready: boolean;
}

const LABELS: Record<string, string> = {
  mengbot: "MengBot 聚合", elevenlabs: "ElevenLabs", fish: "Fish Audio", gemini: "Gemini", xai: "xAI",
  moss: "MOSS", deepseek: "DeepSeek", chatterbox: "Chatterbox", system: "本机语音",
  "openai-compatible": "OpenAI 兼容", openai: "OpenAI", azure: "Azure OpenAI", dashscope: "通义 Qwen",
  zhipu: "智谱 GLM", minimax: "MiniMax", volcengine: "火山引擎", xfyun: "讯飞",
};

export function speechPlatformLabel(provider: string): string {
  return LABELS[provider] ?? provider;
}

/** The only platforms with a built-in speech engine: macOS `say`, Windows SAPI through PowerShell. */
export function localSystemSpeechAvailable(platform: NodeJS.Platform | string = process.platform): boolean {
  return platform === "darwin" || platform === "win32";
}

/** Legacy `tts.provider`, with the same default (ElevenLabs) the old voice settings used. */
export function ttsProviderFromConfig(cfg: AppConfig): TtsOwnProvider {
  const provider = cfg.tts?.provider;
  return provider === "gemini" || provider === "xai" || provider === "fish" || provider === "system" || provider === "chatterbox" || provider === "moss" || provider === "deepseek" ? provider : "elevenlabs";
}

const TTS_MODELS: Record<TtsOwnProvider, (cfg: AppConfig) => string> = {
  elevenlabs: () => "elevenlabs",
  fish: () => "fish-audio",
  gemini: (cfg) => cfg.tts?.model?.trim() || "gemini-tts",
  moss: (cfg) => cfg.tts?.model?.trim() || moss.DEFAULT_MOSS_TTS_MODEL,
  deepseek: () => deepseek.DEEPSEEK_TTS_MODEL,
  chatterbox: (cfg) => cfg.tts?.model?.trim() || "chatterbox",
  xai: () => "xai-tts",
  system: () => "system-voice",
};

export function ttsOwnModel(cfg: AppConfig, provider: TtsOwnProvider = ttsProviderFromConfig(cfg)): string {
  return TTS_MODELS[provider](cfg);
}

/** Credentials for one TTS adapter (no network). ElevenLabs may use its included relay credential. */
export function ttsCredentialAvailable(cfg: AppConfig, provider: TtsOwnProvider = ttsProviderFromConfig(cfg)): boolean {
  if (provider === "gemini") return Boolean(cfg.tts?.geminiKey);
  if (provider === "xai") return Boolean(cfg.xai?.key);
  if (provider === "system") return localSystemSpeechAvailable();
  if (provider === "chatterbox") return Boolean(cfg.tts?.baseUrl?.trim());
  if (provider === "fish") return Boolean(cfg.tts?.fishKey);
  if (provider === "moss") return Boolean(cfg.tts?.mossKey);
  if (provider === "deepseek") return Boolean(cfg.deepseek?.key);
  return Boolean(voiceCredential(cfg.tts?.key));
}

/** Whether one TTS adapter can actually be spoken with right now (credential + a valid voice for that provider). */
export function ttsVoiceReadyFor(cfg: AppConfig, provider: TtsOwnProvider = ttsProviderFromConfig(cfg), voiceOverride?: string): boolean {
  const voice = voiceOverride || cfg.tts?.voice;
  if (provider === "gemini") return Boolean(cfg.tts?.geminiKey && gemini.isSupportedVoice(voice));
  if (provider === "xai") return Boolean(cfg.xai?.key && voice);
  if (provider === "system") return localSystemSpeechAvailable() && (process.platform === "win32" || Boolean(voice));
  if (provider === "chatterbox") return Boolean(cfg.tts?.baseUrl?.trim() && voice);
  if (provider === "fish") return Boolean(cfg.tts?.fishKey && voice);
  if (provider === "moss") return Boolean(cfg.tts?.mossKey && voice);
  if (provider === "deepseek") return Boolean(cfg.deepseek?.key && deepseek.isDeepSeekVoice(voice));
  return Boolean(voiceCredential(cfg.tts?.key) && voice);
}

/** Every cloud TTS adapter the user can pin, whether or not it has credentials right now. */
export function ttsOwnAdapters(cfg: AppConfig): OwnSpeechAdapter[] {
  const providers: TtsOwnProvider[] = ["elevenlabs", "fish", "gemini", "xai", "moss", "deepseek", "chatterbox"];
  return providers.map((provider) => {
    const model = ttsOwnModel(cfg, provider);
    return {
      id: `own:${model}`, provider, label: speechPlatformLabel(provider), model,
      available: ttsCredentialAvailable(cfg, provider), ready: ttsVoiceReadyFor(cfg, provider),
    };
  });
}

/** Every own ASR adapter the user can pin (OpenAI-compatible, MOSS direct, DeepSeek). */
export function asrOwnAdapters(cfg: AppConfig): OwnSpeechAdapter[] {
  const compatibleModel = cfg.transcribe?.model?.trim() || "openai-transcribe";
  return [
    { id: `own:${compatibleModel}`, provider: "openai-compatible", label: speechPlatformLabel("openai-compatible"), model: compatibleModel, available: Boolean(cfg.transcribe?.baseUrl?.trim() && cfg.transcribe?.key?.trim()) },
    { id: "own:moss-transcribe-1.0", provider: "moss", label: speechPlatformLabel("moss"), model: "moss-transcribe-1.0", available: Boolean(cfg.tts?.mossKey?.trim()) },
    { id: "own:deepseek-asr", provider: "deepseek", label: speechPlatformLabel("deepseek"), model: "deepseek-asr", available: Boolean(cfg.deepseek?.key?.trim()) },
  ].map((adapter) => ({ ...adapter, ready: adapter.available }));
}

/** True when the legacy self-config currently selected is really usable; such a selection beats the aggregate default. */
export function legacySpeechOwnAvailable(cfg: AppConfig, operation: SpeechOwnOperation): boolean {
  if (operation === "asr") return transcriptionConfigured(cfg);
  const provider = ttsProviderFromConfig(cfg);
  return provider !== "system" && ttsCredentialAvailable(cfg, provider);
}

/** Non-secret availability for the UI: only adapters with credentials are listed, with their real readiness. */
export function inspectOwnSpeech(cfg: AppConfig, operation: SpeechOwnOperation): OwnSpeechAvailability {
  const adapters = (operation === "tts" ? ttsOwnAdapters(cfg) : asrOwnAdapters(cfg)).filter((adapter) => adapter.available);
  const ownOptions: OwnSpeechOption[] = adapters.map((adapter) => ({ id: adapter.id, provider: adapter.provider, label: adapter.label, model: adapter.model, ready: adapter.ready }));
  const ownAvailable = ownOptions.some((option) => option.ready);
  if (ownAvailable) return { ownAvailable, ownOptions };
  return {
    ownAvailable, ownOptions,
    ownReason: ownOptions.length
      ? "已保存自配凭证，但还没有选择该服务可用的音色或服务器尚未就绪。"
      : operation === "tts" ? "还没有配置可用的自配语音合成服务（密钥或服务器地址）。" : "还没有配置可用的自配语音转写服务（地址与密钥）。",
  };
}
