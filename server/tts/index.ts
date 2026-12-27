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
import { aggregateEntries, aggregateVoices, legacyVoiceSlotForConfig, resolveAiModel, type AiResolveFailure, type ResolvedAiModel } from "../ai-model-resolver.ts";
import { canonicalAiSettings, type AiSpeechCapabilityId } from "../../shared/ai-settings.ts";
import { transcriptionConfigured, transcriptionProvider } from "../transcribe-choice.ts";
import { liveSettingsFor } from "../live/live-settings.ts";
import { domesticLiveProvider } from "../../shared/live-providers.ts";
import { inspectOwnSpeech, speechPlatformLabel as platformLabelOf, ttsCredentialAvailable, ttsProviderFromConfig, ttsVoiceReadyFor, type OwnSpeechOption, type TtsOwnProvider } from "../speech-own-config.ts";

export type VoiceProvider = TtsOwnProvider;
const VOICE_PROVIDERS: readonly VoiceProvider[] = ["elevenlabs", "fish", "system", "chatterbox", "xai", "gemini", "moss", "deepseek"];

/** Whether the canonical tts/asr slot is explicitly pinned (legacy voice classified once, new slot always wins). */
function speechPinned(cfg: AppConfig, slot: AiSpeechCapabilityId): boolean {
  const ai = canonicalAiSettings(cfg.ai, { classifyLegacyVoice: (modelId) => legacyVoiceSlotForConfig(modelId, cfg) });
  return ai?.caps?.[slot]?.mode === "fixed";
}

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
  return ttsProviderFromConfig(cfg);
}

type EffectiveTts =
  | { kind: "mb"; resolved: ResolvedAiModel }
  | { kind: "own"; provider: VoiceProvider }
  | { kind: "unavailable"; message: string; provider?: VoiceProvider };

function knownVoiceProvider(value: string | undefined): VoiceProvider | undefined {
  return VOICE_PROVIDERS.find((provider) => provider === value);
}

/**
 * One TTS decision for status, voice listing, prepare and speak. An explicit local `system`
 * provider that is available stays offline; otherwise a resolved `mb` route wins. A fixed pin
 * that cannot run is reported unavailable instead of silently falling back to another provider.
 */
function effectiveTts(cfg: AppConfig): EffectiveTts {
  const selected = voiceProvider(cfg);
  // Explicit local system speech never becomes a cloud request: supported platforms run locally, others fail clearly.
  if (selected === "system") {
    return systemVoices.systemVoicesAvailable()
      ? { kind: "own", provider: "system" }
      : { kind: "unavailable", provider: "system", message: "这个平台没有可用的本机系统语音（仅支持 macOS 与 Windows SAPI）；请改用自配语音或关闭本机语音。" };
  }
  const resolved = resolveAiModel(cfg, "voice", "tts");
  if (resolved.ok && resolved.source === "mb") return resolved.gateway ? { kind: "mb", resolved } : { kind: "unavailable", message: "MengBot 聚合还没有可用的语音凭据。", provider: selected };
  const pinned = speechPinned(cfg, "tts");
  if (pinned) {
    if (!resolved.ok) return { kind: "unavailable", provider: selected, message: speechResolutionError(resolved) };
    if (resolved.source === "own") {
      const provider = knownVoiceProvider(resolved.provider);
      return provider ? { kind: "own", provider } : { kind: "unavailable", provider: selected, message: "这个固定语音模型还没接入调用；请换一个模型或改回自动适配。" };
    }
  }
  if (resolved.ok && resolved.source === "own") {
    const provider = knownVoiceProvider(resolved.provider);
    if (provider) return { kind: "own", provider };
  }
  // Legacy automatic own route (including an included ElevenLabs relay the resolver does not model): keep the selected provider.
  return { kind: "own", provider: selected };
}

/** Voice actually sent to the aggregate: the first whitelisted caller/bot/config pick, else the catalogue default.
 * The whitelist is the CURRENT TTS model's voice list, never another model's timbres. */
export function gatewayVoiceChoice(cfg: AppConfig, voiceId?: string): { id: string; label: string } {
  const effective = effectiveTts(cfg);
  const voices = aggregateVoices("tts", effective.kind === "mb" ? effective.resolved.model : undefined);
  const allowed = new Set(voices.map((voice) => voice.id));
  for (const candidate of [voiceId, cfg.tts?.voice]) {
    const id = typeof candidate === "string" ? candidate.trim() : "";
    if (id && allowed.has(id)) return { id, label: voices.find((voice) => voice.id === id)?.label || id };
  }
  const first = voices[0];
  return first ? { id: first.id, label: first.label || first.id } : { id: gateway.DEFAULT_GATEWAY_VOICE, label: gateway.DEFAULT_GATEWAY_VOICE };
}

function gatewayVoices(model?: string): Array<{ id: string; label: string }> {
  const out: Array<{ id: string; label: string }> = [];
  for (const voice of aggregateVoices("tts", model)) {
    if (!out.some((entry) => entry.id === voice.id)) out.push({ id: voice.id, label: voice.label || voice.id });
  }
  return out;
}

function legacyProviderConfigured(cfg: AppConfig, provider: VoiceProvider = voiceProvider(cfg)): boolean {
  return ttsCredentialAvailable(cfg, provider);
}

function legacyVoiceConfigured(cfg: AppConfig, provider: VoiceProvider = voiceProvider(cfg)): boolean {
  return ttsVoiceReadyFor(cfg, provider);
}

function legacyVoiceReady(cfg: AppConfig, voiceId?: string, provider: VoiceProvider = voiceProvider(cfg)): boolean {
  return ttsVoiceReadyFor(cfg, provider, voiceId);
}

function legacyDescribeVoice(cfg: AppConfig, provider: VoiceProvider = voiceProvider(cfg)) {
  const included = provider === "elevenlabs" && elevenLabs(cfg)?.included === true;
  return {
    configured: legacyProviderConfigured(cfg, provider),
    ready: legacyVoiceConfigured(cfg, provider),
    voice: cfg.tts?.voice ?? "",
    provider,
    baseUrl: provider === "chatterbox" ? (cfg.tts?.baseUrl ?? "") : "",
    model: provider === "gemini" ? (cfg.tts?.model || gemini.DEFAULT_GEMINI_MODEL) : provider === "chatterbox" ? (cfg.tts?.model ?? "") : provider === "deepseek" ? deepseek.DEEPSEEK_TTS_MODEL : "",
    ...(provider === "fish" ? { fishModel: cfg.tts?.fishModel ?? fish.DEFAULT_FISH_MODEL } : {}),
    ...(provider === "moss" ? { mossModel: cfg.tts?.model || moss.DEFAULT_MOSS_TTS_MODEL } : {}),
    ...(included ? { included: true as const } : {}),
  };
}

export function providerConfigured(cfg: AppConfig): boolean {
  const effective = effectiveTts(cfg);
  if (effective.kind === "mb") return true;
  if (effective.kind === "unavailable") return false;
  return legacyProviderConfigured(cfg, effective.provider);
}

export function voiceConfigured(cfg: AppConfig): boolean {
  const effective = effectiveTts(cfg);
  if (effective.kind === "mb") return true;
  if (effective.kind === "unavailable") return false;
  return legacyVoiceConfigured(cfg, effective.provider);
}

export function voiceReady(cfg: AppConfig, voiceId?: string): boolean {
  const effective = effectiveTts(cfg);
  if (effective.kind === "mb") return true;
  if (effective.kind === "unavailable") return false;
  return legacyVoiceReady(cfg, voiceId, effective.provider);
}

export interface VoiceDescription {
  configured: boolean;
  ready: boolean;
  voice: string;
  provider: string;
  baseUrl: string;
  model: string;
  fishModel?: string;
  mossModel?: string;
  included?: true;
  source?: "mb";
  platformLabel?: string;
  modelLabel?: string;
  voices?: Array<{ id: string; label: string }>;
  voiceLabel?: string;
  price?: string;
  reason?: string;
  ownAvailable?: boolean;
  ownReason?: string;
  ownOptions?: OwnSpeechOption[];
}

/** Never includes the key. In aggregate mode the legacy fields describe the real effective route too. */
export function describeVoice(cfg: AppConfig): VoiceDescription {
  const effective = effectiveTts(cfg);
  if (effective.kind === "mb") {
    const { resolved } = effective;
    const voices = gatewayVoices(resolved.model);
    const selected = gatewayVoiceChoice(cfg);
    const price = aggregateEntries("tts").find((entry) => entry.model === resolved.model)?.priceLabel;
    return {
      configured: true, ready: true, voice: selected.id, provider: "mengbot", baseUrl: "", model: resolved.model,
      source: "mb" as const, platformLabel: platformLabelOf("mengbot"), modelLabel: resolved.label || resolved.model,
      voices, ...(voices.some((voice) => voice.id === selected.id) ? { voiceLabel: selected.label } : {}),
      ...(price ? { price } : {}), ...inspectOwnSpeech(cfg, "tts"),
    };
  }
  const described = legacyDescribeVoice(cfg, effective.kind === "unavailable" ? (effective.provider ?? voiceProvider(cfg)) : effective.provider);
  if (effective.kind === "unavailable") {
    const { included: _included, ...legacy } = described;
    return { ...legacy, configured: false, ready: false, reason: effective.message, ...inspectOwnSpeech(cfg, "tts") };
  }
  return described;
}

/** 记账用的模型 id：按字符计价时，价目表按这个名字找单价（DeepSeek 的语音合成有官方刊例价）。 */
export function billingModel(cfg: AppConfig): string {
  const effective = effectiveTts(cfg);
  if (effective.kind === "mb") return effective.resolved.model;
  const provider = effective.kind === "own" ? effective.provider : voiceProvider(cfg);
  return provider === "deepseek" ? deepseek.DEEPSEEK_TTS_MODEL : cfg.tts?.model?.trim() || "tts";
}

/** 记账用的数量：DeepSeek 按「汉字 2 计费字符、其他 1 个」算，别的厂商按字符数。 */
export function billingUnits(cfg: AppConfig, text: string): number {
  const effective = effectiveTts(cfg);
  const provider = effective.kind === "mb" ? "" : effective.kind === "own" ? effective.provider : voiceProvider(cfg);
  if (provider !== "deepseek") return Array.from(text).length;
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
  if (voiceProvider(cfg) === "system" && (systemVoices.systemVoicesAvailable() || run)) return systemVoices.listSystemVoices(run);
  const effective = effectiveTts(cfg);
  if (effective.kind === "mb") return gatewayVoices(effective.resolved.model);
  if (effective.kind === "unavailable") return [];
  const provider = effective.provider;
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
  // An explicit built-in system voice is local and keyless; it must not be diverted to the account store.
  if (voiceProvider(cfg) === "system" && (systemVoices.systemVoicesAvailable() || run)) {
    const voice = voiceId || cfg.tts?.voice;
    if (!voice && process.platform !== "win32") throw new NoVoiceConfigured("voice");
    return systemVoices.synthesizeSystem(text, voice, run);
  }
  const effective = effectiveTts(cfg);
  if (effective.kind === "mb") {
    const resolved = effective.resolved;
    if (!resolved.gateway) throw new NoVoiceConfigured("key", "MengBot 聚合还没有可用的语音凭据。");
    return gateway.synthesizeGateway(text, gatewayVoiceChoice(cfg, voiceId).id, resolved.model, resolved.gateway);
  }
  if (effective.kind === "unavailable") {
    // A pinned model that cannot run is an explicit error, never a different provider.
    throw new NoVoiceConfigured("key", effective.message);
  }
  const provider = effective.kind === "own" ? effective.provider : voiceProvider(cfg);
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
    if (!voice && process.platform !== "win32") throw new NoVoiceConfigured("voice");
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

export interface SpeechRouteStatus {
  capability: "tts" | "asr" | "realtime";
  configured: boolean;
  ready: boolean;
  source: "mb" | "own" | "local" | "none";
  provider: string;
  platformLabel: string;
  /** Alias of platformLabel used by `/api/config.transcribe` for older clients. */
  label?: string;
  model: string;
  modelLabel: string;
  voice?: string;
  voices?: Array<{ id: string; label: string }>;
  price?: string;
  endpoint?: string;
  reason?: string;
  /** Whether a self-configured adapter for this operation is really ready to pin right now. Never a key/token. */
  ownAvailable?: boolean;
  ownReason?: string;
  /** Non-secret self-config choices that have credentials; `id` is the exact `own:*` fixed modelId to store. */
  ownOptions?: OwnSpeechOption[];
}

/** Effective text-to-speech readout; the same decision `speak` and `prepare` use, without any credential. */
export function describeTtsRouting(cfg: AppConfig): SpeechRouteStatus {
  const effective = effectiveTts(cfg);
  const own = inspectOwnSpeech(cfg, "tts");
  if (effective.kind === "mb") {
    const { resolved } = effective;
    const selected = gatewayVoiceChoice(cfg);
    const price = aggregateEntries("tts").find((entry) => entry.model === resolved.model)?.priceLabel;
    return {
      capability: "tts", configured: true, ready: true, source: "mb", provider: "mengbot",
      platformLabel: platformLabelOf("mengbot"), model: resolved.model, modelLabel: resolved.label || resolved.model,
      voice: selected.id, voices: gatewayVoices(resolved.model), ...(price ? { price } : {}), ...own,
    };
  }
  const provider = effective.kind === "own" ? effective.provider : (effective.provider ?? voiceProvider(cfg));
  const configured = legacyProviderConfigured(cfg, provider);
  const ready = legacyVoiceConfigured(cfg, provider);
  let model = provider === "gemini" ? (cfg.tts?.model || gemini.DEFAULT_GEMINI_MODEL)
    : provider === "deepseek" ? deepseek.DEEPSEEK_TTS_MODEL
      : provider === "fish" ? (cfg.tts?.fishModel || fish.DEFAULT_FISH_MODEL)
        : provider === "moss" ? (cfg.tts?.model || moss.DEFAULT_MOSS_TTS_MODEL)
          : provider === "chatterbox" ? (cfg.tts?.model || "chatterbox")
            : provider === "xai" ? (cfg.tts?.model || "xai-tts")
              : provider === "system" ? "system-voice"
                : (cfg.tts?.model?.trim() || "elevenlabs");
  if (model === "gemini-tts" && provider === "gemini") model = cfg.tts?.model || gemini.DEFAULT_GEMINI_MODEL;
  const platformLabel = platformLabelOf(provider);
  const base = {
    capability: "tts" as const, configured, ready: effective.kind !== "unavailable" && ready,
    source: (effective.kind === "unavailable" || !configured ? "none" : provider === "system" ? "local" : "own") as SpeechRouteStatus["source"],
    provider, platformLabel, model, modelLabel: model || platformLabel,
    voice: cfg.tts?.voice?.trim() || "", voices: [] as Array<{ id: string; label: string }>,
    ...own,
  };
  if (effective.kind === "unavailable") return { ...base, configured: false, ready: false, reason: effective.message };
  if (base.ready) return base;
  return {
    ...base,
    reason: configured
      ? `已配置 ${platformLabel}，还需要选择一个可用音色。`
      : `还没有配置语音合成：请连接 MengBot，或在设置中配置 ${platformLabel} 等自配语音服务。`,
  };
}

function missingAsrReason(provider: string): string {
  if (provider === "openai-compatible") return "语音转写还没有地址或钥匙：请在设置里配置自配转写服务，或连接 MengBot。";
  if (provider === "deepseek") return "语音转写还没有钥匙：请在设置里填一把 DeepSeek API Key，或连接 MengBot。";
  return "语音转写还没有密钥：请在设置里填 MOSS 的 key，或连接 MengBot。";
}

/**
 * Effective speech-to-text readout. `/api/config.transcribe` and `/api/speech/routing.asr` both
 * read this function; `/api/transcribe` calls the same resolver, so the microphone never offers a
 * route the request would refuse (or hides one that would work).
 */
export function describeTranscribe(cfg: AppConfig): SpeechRouteStatus {
  const own = inspectOwnSpeech(cfg, "asr");
  const resolved = resolveAiModel(cfg, "voice", "asr");
  const legacyProvider = transcriptionProvider(cfg);
  const ownProvider = resolved.ok && resolved.source === "own" && (resolved.provider === "openai-compatible" || resolved.provider === "moss" || resolved.provider === "deepseek") ? resolved.provider : undefined;
  const provider = ownProvider ?? legacyProvider;
  const platformLabel = platformLabelOf(provider);
  const ownModel = provider === "deepseek" ? "deepseek-asr" : provider === "moss" ? "moss-transcribe-1.0" : (cfg.transcribe?.model?.trim() || "openai-transcribe");
  if (resolved.ok && resolved.source === "mb") {
    const price = aggregateEntries("asr").find((entry) => entry.model === resolved.model)?.priceLabel;
    return {
      capability: "asr", configured: true, ready: true, source: "mb", provider: "mengbot",
      platformLabel: platformLabelOf("mengbot"), label: platformLabelOf("mengbot"), model: resolved.model, modelLabel: resolved.label || resolved.model,
      ...(price ? { price } : {}), ...own,
    };
  }
  const pinned = speechPinned(cfg, "asr");
  if (resolved.ok && resolved.source === "own" && resolved.provider !== provider) {
    return {
      capability: "asr", configured: false, ready: false, source: "none", provider, platformLabel, label: platformLabel, model: resolved.model || ownModel, modelLabel: resolved.label || ownModel, ...own,
      reason: "这个固定语音模型还没接入转写；请换一个模型或改回自动适配。",
    };
  }
  if (resolved.ok && resolved.source === "own") {
    return { capability: "asr", configured: true, ready: true, source: "own", provider, platformLabel, label: platformLabel, model: ownModel, modelLabel: ownModel, ...own };
  }
  const failure = resolved.ok ? null : resolved;
  if (pinned && failure) {
    const reason = failure.code === "not-wired"
      ? "这个固定语音模型还没接入转写；请换一个模型或改回自动适配。"
      : failure.reason === "no-gateway"
        ? "已固定 MengBot 语音模型，但 MengBot 账户还没有连接或缺少可用凭据。"
        : failure.code === "no-model" ? missingAsrReason(provider)
          : "固定的语音模型当前不可用；请换一个模型或改回自动适配。";
    return { capability: "asr", configured: false, ready: false, source: "none", provider, platformLabel, label: platformLabel, model: ownModel, modelLabel: ownModel, reason, ...own };
  }
  // An own provider with a usable key is still called by the route when no aggregate applies.
  if (transcriptionConfigured(cfg)) {
    return { capability: "asr", configured: true, ready: true, source: "own", provider, platformLabel, label: platformLabel, model: ownModel, modelLabel: ownModel, ...own };
  }
  return { capability: "asr", configured: false, ready: false, source: "none", provider, platformLabel, label: platformLabel, model: ownModel, modelLabel: ownModel, reason: missingAsrReason(provider), ...own };
}

/** Strip userinfo/query/hash from an optional display endpoint; it must never carry a credential. */
function publicEndpoint(value: string | undefined): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.search || url.hash) return `${url.protocol}//${url.host}${url.pathname}`;
    return raw;
  } catch {
    return undefined;
  }
}

/** Effective realtime readout beside `liveSettingsFor`; no key, token or Authorization is included. */
export function describeCallRouting(cfg: AppConfig): SpeechRouteStatus {
  const settings = liveSettingsFor(cfg);
  const resolved = resolveAiModel(cfg, "call", "call");
  const ready = settings.configured === true;
  const source: SpeechRouteStatus["source"] = !ready ? "none" : resolved.ok ? resolved.source : "own";
  if (source === "mb" && resolved.ok) {
    const price = aggregateEntries("call").find((entry) => entry.model === resolved.model)?.priceLabel;
    const endpoint = publicEndpoint(settings.liveEndpoint);
    return {
      capability: "realtime", configured: true, ready: true, source: "mb", provider: "mengbot", platformLabel: platformLabelOf("mengbot"),
      model: resolved.model, modelLabel: resolved.label || resolved.model, ...(endpoint ? { endpoint } : {}), ...(price ? { price } : {}),
    };
  }
  const provider = String(settings.provider ?? (resolved.ok ? resolved.provider : undefined) ?? cfg.live?.provider ?? "openai");
  const domestic = domesticLiveProvider(provider);
  const model = ready
    ? (settings.liveModel?.trim() || (domestic ? (cfg.live?.liveModel?.trim() || domestic.model) : resolved.ok ? resolved.model : cfg.live?.azureDeployment?.trim() || "gpt-live-1"))
    : (resolved.ok ? resolved.model : cfg.live?.liveModel?.trim() || "");
  const endpoint = publicEndpoint(settings.liveEndpoint);
  const platformLabel = domestic?.name ?? platformLabelOf(provider);
  return {
    capability: "realtime", configured: ready, ready, source, provider, platformLabel, model, modelLabel: model || platformLabel,
    ...(endpoint ? { endpoint } : {}),
    ...(!ready ? { reason: cfg.ai?.caps?.call?.mode === "fixed" && !resolved.ok
      ? "固定的通话模型当前不可用；请检查设置或改回自动适配。"
      : "实时通话还没有配置好：请连接 MengBot，或在设置中配置自配通话模型。" } : {}),
  };
}

/** Read-only, non-secret snapshot of how speech really routes: the single source for UI labels. */
export function describeSpeechRouting(cfg: AppConfig): { tts: SpeechRouteStatus; asr: SpeechRouteStatus; call: SpeechRouteStatus } {
  return { tts: describeTtsRouting(cfg), asr: describeTranscribe(cfg), call: describeCallRouting(cfg) };
}

export type { Voice } from "./elevenlabs.ts";
