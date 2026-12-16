/**
 * The five model capabilities behind Settings → AI. A capability either stays automatic (the
 * first available model, MengBot aggregate before the person's own accounts) or pins one model.
 *
 * This module is deliberately pure: the screen, the tests and any future call-site resolver read
 * the same answer from the same inputs. No network here.
 */
import type { ConfigStatus } from "@/state/store";
import type { AggregateUsage } from "@/lib/aggregate-quota";
import type { AiCapabilityChoice, AiCapabilityId, AiSettingsView } from "../../shared/ai-settings";
import { aiModelName, aiModelSource } from "../../shared/ai-settings";
import type { KeyId } from "@/components/keys/key-catalog";
import type { LocaleKey } from "@/locales";

export interface AiModel {
  /** `mb:` or `own:` plus the provider's own model id; persisted as the override. */
  id: string;
  capability: AiCapabilityId;
  label: string;
  source: AiModelSource;
  /** What the row says under the name, e.g. “图片 · 按张”. */
  kind: string;
  /** The translated label for `kind`; the settings page uses this, never a hardcoded sentence. */
  kindKey?: LocaleKey;
  /** The translated name for a generic row; product names keep `label`. */
  labelKey?: LocaleKey;
  /** The vendor in words; the source prefix never replaces this. */
  provider: string;
  priority: number;
  /** Only for entries the server listed from a configured instance: whether that instance may run it now. */
  connected?: boolean;
  /** The gateway listed the model but its upstream channel is not open yet. */
  upstreamOff?: boolean;
  /** That channel's reason, in the gateway's words. */
  upstreamReason?: string;
  /** The vendor, for the row's icon. */
  vendor?: string;
  /** Short per-unit price from the gateway, e.g. "¥0.20/张". */
  priceLabel?: string;
  /** Where “去配置” lands when this model is not connected. */
  keyId?: KeyId;
  /** Short reason this model exists, shown only in the effective line. */
  why?: string;
  /** This row came from the compiled fallback, not the aggregate's live catalogue. */
  offline?: boolean;
  operation?: "chat" | "image" | "video" | "call" | "tts" | "asr" | "judge";
}

export interface AiCatalogModel {
  id: string;
  model: string;
  label: string;
  provider: string;
  operation: "chat" | "image" | "video" | "call" | "tts" | "asr" | "judge";
  protocol?: string;
  price?: string;
  /** Absent on the gateway's own rows; "own" marks a model the server found on a configured instance. */
  source?: "mengbot" | "own";
  /** Whether that instance may run it now, decided by the server that can see the instances. */
  connected?: boolean;
  /** The gateway's own probe: false means the upstream channel is not open yet. */
  available?: boolean;
  /** Why that channel is closed, in the gateway's words ("上游未开通"). */
  reason?: string;
  /** The vendor the gateway attributes the model to, for its icon ("deepseek", "bytedance"). */
  vendor?: string;
}

export interface AiCatalogResponse {
  origin: "aggregate" | "static";
  capabilities: {
    chat: AiCatalogModel[];
    image: AiCatalogModel[];
    video: AiCatalogModel[];
    call: AiCatalogModel[];
    voice: { tts: AiCatalogModel[]; asr: AiCatalogModel[] };
    judge: AiCatalogModel[];
  };
  recent?: Array<{ at: number; capability: AiCapabilityId; operation: string; source: "mb" | "own" | "none"; model: string; reason: string; fallbackFrom?: string }>;
}

export const CAPABILITY_LABEL_KEY: Record<AiCapabilityId, LocaleKey> = {
  chat: "settings.ai.capability.chat",
  image: "settings.ai.capability.image",
  video: "settings.ai.capability.video",
  call: "settings.ai.capability.call",
  voice: "settings.ai.capability.voice",
  judge: "settings.ai.capability.judge",
};

export const CAPABILITY_DESCRIPTION_KEY: Record<AiCapabilityId, LocaleKey> = {
  chat: "settings.ai.capability.chat.desc",
  image: "settings.ai.capability.image.desc",
  video: "settings.ai.capability.video.desc",
  call: "settings.ai.capability.call.desc",
  voice: "settings.ai.capability.voice.desc",
  judge: "settings.ai.capability.judge.desc",
};

export const CAPABILITY_ICON: Record<AiCapabilityId, string> = {
  chat: "message",
  image: "image",
  video: "video",
  call: "phone",
  voice: "mic",
  judge: "scan",
};

/** The order the rows are shown in. */
export const CAPABILITY_ORDER: readonly AiCapabilityId[] = ["chat", "image", "video", "call", "voice", "judge"];

/** The aggregate capability that has to be switched on for a MengBot model to be usable. */
export const AGGREGATE_CAPABILITY: Record<AiCapabilityId, string> = {
  chat: "chat",
  image: "image",
  video: "video",
  call: "realtime",
  voice: "tts",
  judge: "decision",
};

/**
 * The capabilities the aggregate can answer right now: a reachable, entitled gateway whose
 * entitlement explicitly says true. A failed or unconfigured gateway enables nothing, and a cap
 * that is absent or false is never inferred to be usable.
 */
export function aggregateUsableCapabilities(usage: AggregateUsage | null | undefined): AiCapabilityId[] {
  if (usage?.configured !== true || usage.failure !== null) return [];
  return CAPABILITY_ORDER.filter((capability) => usage.caps?.[AGGREGATE_CAPABILITY[capability]] === true);
}

/** Takeover (plain or forced) may only be switched on while at least one aggregate capability answers. */
export function aggregateCanTakeover(usage: AggregateUsage | null | undefined): boolean {
  return aggregateUsableCapabilities(usage).length > 0;
}

/**
 * The one shape of "turn takeover off": force takeover is always cleared, and when force was on
 * the choices snapshotted before it are put back and the force assignments are dropped. Shared by
 * the takeover switch and the automatic zero-capability repair so both write the same thing.
 */
export function takeoverOffPatch(
  ai: Pick<AiSettingsView, "forceTakeover" | "capsBeforeForce">,
): Partial<AiSettingsView> {
  const restoring = ai.forceTakeover === true;
  return {
    takeover: false,
    forceTakeover: false,
    ...(restoring ? { caps: ai.capsBeforeForce ?? {} } : {}),
    capsBeforeForce: {},
    assigned: {},
  };
}

export const AI_MODEL_CATALOG: readonly AiModel[] = [
  // Language / chat: the four stable MengBot aliases. The live catalogue replaces this list.
  { id: "mb:mengbot-deepseek-flash", capability: "chat", label: "mengbot-deepseek-flash", kind: "对话", source: "mengbot", provider: "MengBot 聚合", priority: 0, operation: "chat" },
  { id: "mb:mengbot-deepseek-pro", capability: "chat", label: "mengbot-deepseek-pro", kind: "对话", source: "mengbot", provider: "MengBot 聚合", priority: 1, operation: "chat" },
  { id: "mb:mengbot-hunyuan", capability: "chat", label: "mengbot-hunyuan", kind: "对话", source: "mengbot", provider: "MengBot 聚合", priority: 2, operation: "chat" },
  { id: "mb:mengbot-hunyuan-flash", capability: "chat", label: "mengbot-hunyuan-flash", kind: "对话", source: "mengbot", provider: "MengBot 聚合", priority: 3, operation: "chat" },
  // Pictures
  { id: "mb:seedream-image-v5.0-flash", capability: "image", label: "Seedream 5.0 Flash", kind: "图片 · 按张", source: "mengbot", provider: "MengBot 聚合", priority: 0, why: "支持图片、余额可用、优先级最高" },
  { id: "mb:seedream-image-v5.0-pro", capability: "image", label: "Seedream 5.0 Pro", kind: "图片 · 按张", source: "mengbot", provider: "MengBot 聚合", priority: 1 },
  { id: "own:gpt-image-2", capability: "image", label: "GPT Image 2", kind: "图片 · 按张", source: "own", provider: "OpenAI", priority: 0, keyId: "openai" },
  { id: "own:grok-imagine-image-2.0", capability: "image", label: "Grok Imagine 2.0", kind: "图片 · 按张", source: "own", provider: "xAI", priority: 1, keyId: "xai" },
  { id: "own:custom-image", capability: "image", label: "Custom image model", labelKey: "settings.ai.fallback.customImage", kind: "custom", kindKey: "settings.ai.kind.imageCustom", source: "own", provider: "custom", priority: 2, keyId: "imageCustom" },
  // Video
  { id: "mb:Seedance-1.0-Pro", capability: "video", label: "Seedance 1.0 Pro", kind: "视频 · 按秒", source: "mengbot", provider: "MengBot 聚合", priority: 0, why: "支持视频、余额可用、优先级最高" },
  { id: "mb:Kling-2.1", capability: "video", label: "Kling 2.1", kind: "视频 · 按秒", source: "mengbot", provider: "MengBot 聚合", priority: 1 },
  { id: "own:veo-3", capability: "video", label: "Veo 3", kind: "视频 · 按秒", source: "own", provider: "Google", priority: 0, keyId: "videoModel" },
  { id: "own:custom-video", capability: "video", label: "Custom video model", labelKey: "settings.ai.fallback.customVideo", kind: "custom", kindKey: "settings.ai.kind.videoCustom", source: "own", provider: "custom", priority: 1, keyId: "videoModel" },
  // Calls
  { id: "mb:hy-realtime-2.0", capability: "call", label: "HY Realtime 2.0", kind: "实时语音", source: "mengbot", provider: "MengBot 聚合", priority: 0, why: "支持实时通话、余额可用、优先级最高" },
  { id: "mb:mengbot-realtime", capability: "call", label: "MengBot Realtime", kind: "实时语音", source: "mengbot", provider: "MengBot 聚合", priority: 1 },
  { id: "own:gpt-realtime", capability: "call", label: "GPT Realtime", kind: "实时语音", source: "own", provider: "OpenAI", priority: 0, keyId: "liveCalls" },
  { id: "own:qwen3-omni-flash-realtime", capability: "call", label: "Qwen3 Omni Flash Realtime", kind: "实时语音", source: "own", provider: "通义千问", priority: 1, keyId: "liveDomestic" },
  { id: "own:glm-realtime", capability: "call", label: "GLM Realtime", kind: "实时语音", source: "own", provider: "智谱", priority: 2, keyId: "liveDomestic" },
  { id: "own:minimax-realtime", capability: "call", label: "MiniMax Realtime", kind: "实时语音", source: "own", provider: "MiniMax", priority: 3, keyId: "liveDomestic" },
  { id: "own:moss-realtime", capability: "call", label: "MOSS Realtime", kind: "实时语音", source: "own", provider: "MOSS", priority: 4, keyId: "liveDomestic" },
  // Speech
  { id: "mb:minimax-speech-2.8-hd", capability: "voice", label: "MiniMax Speech 2.8 HD", kind: "语音合成", source: "mengbot", provider: "MengBot 聚合", priority: 0, why: "支持语音、余额可用、优先级最高" },
  { id: "mb:minimax-speech-2.8-turbo", capability: "voice", label: "MiniMax Speech 2.8 Turbo", kind: "语音合成", source: "mengbot", provider: "MengBot 聚合", priority: 1 },
  { id: "mb:wand-asr-v1", capability: "voice", label: "Wand ASR v1", kind: "录音转写", source: "mengbot", provider: "MengBot 聚合", priority: 2 },
  { id: "own:elevenlabs", capability: "voice", label: "ElevenLabs", kind: "语音合成", source: "own", provider: "ElevenLabs", priority: 0, keyId: "elevenlabs" },
  { id: "own:fish-audio", capability: "voice", label: "Fish Audio", kind: "语音合成", source: "own", provider: "Fish Audio", priority: 1, keyId: "fishAudio" },
  { id: "own:gemini-tts", capability: "voice", label: "Gemini TTS", kind: "语音合成", source: "own", provider: "Gemini", priority: 2, keyId: "geminiTts" },
  { id: "own:moss-tts", capability: "voice", label: "MOSS TTS", kind: "语音合成", source: "own", provider: "MOSS", priority: 3, keyId: "mossVoice" },
  { id: "own:system-voice", capability: "voice", label: "System voice", labelKey: "settings.ai.fallback.systemVoice", kind: "system", kindKey: "settings.ai.kind.tts", source: "own", provider: "system", priority: 4 },
  // Judgement and extraction
  { id: "mb:DeepSeek-V4.1-Flash", capability: "judge", label: "DeepSeek V4.1 Flash", kind: "判断 · 便宜快", source: "mengbot", provider: "MengBot 聚合", priority: 0, why: "支持判断与提取、余额可用、优先级最高" },
  { id: "mb:GLM-5.3-FlashX", capability: "judge", label: "GLM-5.3 FlashX", kind: "判断 · 快速", source: "mengbot", provider: "MengBot 聚合", priority: 1 },
  { id: "mb:hy4-flash", capability: "judge", label: "HY4 Flash", kind: "判断 · 快速", source: "mengbot", provider: "MengBot 聚合", priority: 2 },
  { id: "own:deepseek", capability: "judge", label: "DeepSeek", kind: "判断 · 自配密钥", source: "own", provider: "DeepSeek", priority: 0, keyId: "deciderHelper" },
  { id: "own:openrouter", capability: "judge", label: "OpenRouter", kind: "判断 · 自配网关", source: "own", provider: "OpenRouter", priority: 1, keyId: "deciderHelper" },
  { id: "own:workersai", capability: "judge", label: "Workers AI", kind: "判断 · Cloudflare", source: "own", provider: "Cloudflare", priority: 2, keyId: "deciderHelper" },
  { id: "own:jev", capability: "judge", label: "Jev", kind: "判断 · 自配密钥", source: "own", provider: "Jev", priority: 3, keyId: "deciderHelper" },
];

/** Models a migrated config names that this build does not list yet: still visible, never silently
 * dropped, and reported as unavailable until the person reconnects or picks a listed model. */
export function modelForId(id: string, capability: AiCapabilityId): AiModel {
  const found = AI_MODEL_CATALOG.find((model) => model.id === id && model.capability === capability);
  if (found) return found;
  const source = aiModelSource(id) ?? "own";
  return {
    id, capability, label: aiModelName(id), source,
    kind: "model",
    provider: source === "mengbot" ? "MengBot" : "own",
    priority: 99,
  };
}

export interface ModelAvailability extends AiModel {
  connected: boolean;
  /** A code when disconnected, or when the aggregate has not opened this capability. */
  note?: "balance" | "not-connected" | "plan-off" | "not-configured" | "unknown-fixed" | "upstream-off";
}

function aggregateReady(usage: AggregateUsage | null | undefined): boolean {
  return Boolean(usage?.configured && !usage.failure);
}

/** Whether one own model's provider has what it needs. Each branch names the exact credential the
 * row's “去配置” would open, never a fuzzy “something is configured”. */
function ownModelConnected(model: AiModel, config: ConfigStatus | null | undefined): boolean {
  if (!config) return false;
  switch (model.id) {
    case "own:gpt-image-2": return config.imageGen?.openaiConfigured === true || config.openai?.configured === true;
    case "own:grok-imagine-image-2.0": return config.imageGen?.xaiConfigured === true || config.xai?.configured === true;
    case "own:custom-image": return config.imageGen?.provider === "custom" && config.imageGen.configured;
    case "own:veo-3": return config.videoGen?.configured === true && /veo/i.test(config.videoGen.model ?? "");
    case "own:custom-video": return config.videoGen?.configured === true;
    case "own:gpt-realtime": return config.live?.configured === true && (config.live.provider === undefined || config.live.provider === "openai");
    case "own:qwen3-omni-flash-realtime": return config.live?.configured === true && config.live.provider === "dashscope";
    case "own:glm-realtime": return config.live?.configured === true && config.live.provider === "zhipu";
    case "own:minimax-realtime": return config.live?.configured === true && config.live.provider === "minimax";
    case "own:moss-realtime": return config.live?.configured === true && config.live.provider === "moss";
    case "own:elevenlabs": return config.tts?.ready === true && config.tts.provider === "elevenlabs";
    case "own:fish-audio": return config.tts?.ready === true && config.tts.provider === "fish";
    case "own:gemini-tts": return config.tts?.ready === true && config.tts.provider === "gemini";
    case "own:moss-tts": return config.tts?.ready === true && config.tts.provider === "moss";
    case "own:system-voice": return config.tts?.ready === true && config.tts.provider === "system";
    case "own:deepseek": return config.decider?.configured === true && config.decider.provider === "jev" && config.deepseek?.configured === true;
    case "own:openrouter": return config.decider?.configured === true && config.decider.provider === "openrouter";
    case "own:workersai": return config.decider?.configured === true && config.decider.provider === "workersai";
    case "own:jev": return config.decider?.configured === true && config.decider.provider === "jev";
    default: return false;
  }
}

function modelAvailability(model: AiModel, config: ConfigStatus | null | undefined, usage: AggregateUsage | null | undefined): ModelAvailability {
  // A model the server listed from a configured instance: only that server can see the instance, so its
  // answer is final. The local switch below only knows the built-in providers.
  // A row the server or the instance list already judged (own, or a subscription plan) keeps that answer; only the
  // aggregate shelf is re-judged here from the gateway's own usage.
  if (model.source !== "mengbot" && typeof model.connected === "boolean") {
    return { ...model, connected: model.connected, ...(model.connected ? {} : { note: "not-configured" as const }) };
  }
  if (model.source === "mengbot") {
    if (!aggregateReady(usage)) {
      return { ...model, connected: false, note: usage?.failure ? "balance" : "not-connected" };
    }
    // The gateway shelved it but its upstream channel is closed: list it, grey it, say why.
    if (model.upstreamOff) return { ...model, connected: false, note: "upstream-off" };
    const capability = model.operation === "asr" ? "asr" : AGGREGATE_CAPABILITY[model.capability];
    if (usage?.caps?.[capability] === true) return { ...model, connected: true };
    // A plan that does not mention the capability says nothing about it; a catalogue row that the
    // gateway listed and priced is callable. Only an explicit false hides it.
    if (usage?.caps && Object.hasOwn(usage.caps, capability)) return { ...model, connected: false, note: "plan-off" };
    return { ...model, connected: true };
  }
  const connected = ownModelConnected(model, config);
  return { ...model, connected, ...(connected ? {} : { note: "not-configured" }) };
}

/** Every model for a capability, connected first, then the catalog order. Disconnected rows stay
 * visible so “去配置” is always one click away. */
function kindOf(operation: AiModel["operation"]): { kind: string; kindKey: LocaleKey } {
  if (operation === "chat") return { kind: "chat", kindKey: "settings.ai.kind.chat" };
  if (operation === "tts") return { kind: "speech", kindKey: "settings.ai.kind.tts" };
  if (operation === "asr") return { kind: "transcription", kindKey: "settings.ai.kind.asr" };
  if (operation === "call") return { kind: "realtime", kindKey: "settings.ai.kind.call" };
  if (operation === "judge") return { kind: "judgement", kindKey: "settings.ai.kind.judge" };
  return operation === "image" ? { kind: "image", kindKey: "settings.ai.kind.image" } : { kind: "video", kindKey: "settings.ai.kind.video" };
}

function catalogModels(catalog: AiCatalogResponse, capability: AiCapabilityId): AiModel[] {
  const groups: AiCatalogModel[] = (capability === "voice"
    ? [...(catalog.capabilities.voice?.tts ?? []), ...(catalog.capabilities.voice?.asr ?? [])]
    : catalog.capabilities[capability]) ?? [];
  // Judgement is a chat model asked a yes/no question: when the shelf has no decision rows of its own,
  // the conversation models are what would answer it, so offer them rather than an empty list.
  const fallback = capability === "judge" && groups.length === 0 ? catalog.capabilities.chat ?? [] : null;
  return (fallback ?? groups).map((entry, index) => {
    const kind = kindOf(entry.operation);
    const source = entry.source === "own" ? "own" as const : "mengbot" as const;
    return {
      id: entry.id,
      capability,
      label: entry.label || entry.model,
      source,
      kind: kind.kind,
      kindKey: kind.kindKey,
      provider: entry.provider || (source === "mengbot" ? "MengBot" : ""),
      // A judge row borrowed from chat still runs as a chat model.
      ...(fallback ? { operation: "chat" as const } : {}),
      ...(typeof entry.connected === "boolean" ? { connected: entry.connected } : {}),
      ...(entry.vendor ? { vendor: entry.vendor } : {}),
      ...(entry.available === false ? { upstreamOff: true } : {}),
      ...(entry.reason ? { upstreamReason: entry.reason } : {}),
      priority: index,
      operation: entry.operation,
      ...(entry.price ? { priceLabel: entry.price } : {}),
    };
  });
}

export function capabilityModels(
  capability: AiCapabilityId,
  config: ConfigStatus | null | undefined,
  usage: AggregateUsage | null | undefined,
  catalog?: AiCatalogResponse | null,
  ownModels: readonly AiModel[] = [],
): ModelAvailability[] {
  const offline = catalog?.origin === "static";
  const aggregate = catalog
    ? (offline ? catalogModels(catalog, capability).map((model) => ({ ...model, offline: true })) : catalogModels(catalog, capability))
    : AI_MODEL_CATALOG.filter((model) => model.capability === capability && model.source === "mengbot").map((model) => ({ ...model, offline: true }));
  const defaultKind = capability === "chat" ? "settings.ai.kind.chat"
    : capability === "image" ? "settings.ai.kind.image"
    : capability === "video" ? "settings.ai.kind.video"
      : capability === "call" ? "settings.ai.kind.call"
        : capability === "judge" ? "settings.ai.kind.judge" : "settings.ai.kind.tts";
  const listed = [
    ...aggregate,
    ...AI_MODEL_CATALOG.filter((model) => model.capability === capability && model.source === "own"
      && !(capability === "image" && model.id === "own:custom-image" && config?.imageGen?.provider === "custom" && config.imageGen.customModel)
      && !(capability === "video" && model.id === "own:custom-video" && config?.videoGen?.model)),
    // The models of the providers this window can really run. They are live rows, not catalogue
    // entries: `own:<instanceId>/<model>` is the id the server resolves a pinned chat choice from.
    ...ownModels.filter((model) => model.capability === capability && !aggregate.some((row) => row.id === model.id)),
  ].map((model) => modelAvailability({
    ...model,
    kindKey: model.kindKey ?? (capability === "voice" && /asr|transcribe/i.test(model.id) ? "settings.ai.kind.asr" : defaultKind),
  } as AiModel, config, usage));
  // The old screens saved the provider's own model id. If this build's catalog does not list it,
  // add it from the saved config instead of hiding a working connection behind "去配置".
  const saved = capability === "image" ? config?.imageGen?.customModel?.trim()
    : capability === "video" ? config?.videoGen?.model?.trim() : "";
  if (saved) {
    const id = `own:${saved}`;
    if (!listed.some((model) => model.id === id)) {
      const connected = capability === "image" ? config?.imageGen?.configured === true : config?.videoGen?.configured === true;
      listed.push({
        id, capability, label: saved, source: "own", provider: "custom",
        kind: "custom", kindKey: capability === "image" ? "settings.ai.kind.imageCustom" : "settings.ai.kind.videoCustom",
        priority: 0, connected, ...(connected ? {} : { note: "not-configured" }),
      });
    }
  }
  return listed.sort((a, b) => Number(b.connected) - Number(a.connected) || a.priority - b.priority);
}

export type SelectionReason = "auto-mengbot" | "auto-own" | "fixed" | "unknown-fixed" | "fixed-unavailable" | "none";

/**
 * The rows a picker may really offer. A row that cannot answer is not a choice: a MengBot model whose
 * upstream channel is still closed stays visible under “temporarily unavailable” so it can be found
 * again later, while an own model whose provider was never set up is not a model list item at all (its
 * provider is set up on the own-model page). `selectable` is exactly what “has a usable model” means,
 * so the capability badge and the picker can never disagree.
 */
export function pickerOptions(models: readonly ModelAvailability[]): {
  selectable: ModelAvailability[];
  upstreamClosed: ModelAvailability[];
} {
  return {
    selectable: models.filter((model) => model.connected),
    upstreamClosed: models.filter((model) => !model.connected && model.source === "mengbot"),
  };
}

export interface ResolvedAiSelection {
  status: "auto" | "fixed" | "unavailable" | "none";
  model?: ModelAvailability;
  /** The id a fixed choice names, even when it is unavailable. */
  fixedId?: string;
  reason: SelectionReason;
}

const SOURCE_ORDER: Record<AiModelSource, number> = { mengbot: 0, subscription: 1, own: 2 };

/** The single decision function the screen shows: automatic picks the first available model
 * (MengBot before own, then catalog priority); a fixed choice never silently falls back. */
export function resolveAiSelection(
  capability: AiCapabilityId,
  choice: AiCapabilityChoice | undefined,
  models: readonly ModelAvailability[],
): ResolvedAiSelection {
  if (choice?.mode === "fixed" && choice.modelId) {
    const asListed = models.find((model) => model.id === choice.modelId);
    if (!asListed) {
      return { status: "unavailable", fixedId: choice.modelId, model: { ...modelForId(choice.modelId, capability), connected: false, note: "unknown-fixed" }, reason: "unknown-fixed" };
    }
    if (!asListed.connected) {
      return { status: "unavailable", fixedId: choice.modelId, model: asListed, reason: "fixed-unavailable" };
    }
    return { status: "fixed", model: asListed, reason: "fixed" };
  }
  const available = models.filter((model) => model.connected)
    .sort((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] || a.priority - b.priority);
  if (available.length === 0) {
    return { status: "none", reason: "none" };
  }
  const picked = available[0]!;
  return {
    status: "auto",
    model: picked,
    reason: picked.source === "mengbot" ? "auto-mengbot" : "auto-own",
  };
}

/** Replace every capability with automatic: the five all default to MengBot, and each one can
 * still be overridden afterwards. */
export function allCapabilitiesAutomatic(settings: AiSettingsView): AiSettingsView {
  const caps: AiSettingsView["caps"] = {};
  for (const capability of CAPABILITY_ORDER) caps[capability] = { mode: "auto" };
  return { ...settings, caps };
}

/** The fixed choice to persist for a click, or an automatic one when the same row is clicked again. */
export function choiceForMode(
  _capability: AiCapabilityId,
  mode: "auto" | "fixed",
  modelId?: string,
): AiCapabilityChoice {
  return mode === "fixed" && modelId
    ? { mode: "fixed", modelId, updatedAt: Date.now() }
    : { mode: "auto" };
}
/** Where a listed model comes from. The picker's group title says this, so no row repeats it. */
export type AiModelSource = "mengbot" | "subscription" | "own";

/** "MengBot aggregate", "DeepSeek Harness subscription", "your own models": the order the picker lists them in. */
export const MODEL_GROUP_ORDER: readonly AiModelSource[] = ["mengbot", "subscription", "own"];

/** One picker section: a source, and the rows it owns. Empty sources are left out, never shown as an empty group. */
export interface ModelGroup {
  source: AiModelSource;
  models: ModelAvailability[];
}

/**
 * The picker's sections. The title carries the source, which is why a row underneath only needs its name and its
 * price: the same "own model" said once per row is exactly the repetition this shape removes.
 */
export function modelGroups(models: readonly ModelAvailability[]): ModelGroup[] {
  return MODEL_GROUP_ORDER
    .map((source) => ({ source, models: models.filter((model) => model.source === source) }))
    .filter((group) => group.models.length > 0);
}
