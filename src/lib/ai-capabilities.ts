/**
 * The seven model capabilities behind Settings → AI. A capability either stays automatic (the
 * first available model, MengBot aggregate before the person's own accounts) or pins one model.
 * Reading aloud (tts) and voice input (asr) are configured separately: each owns its model list,
 * entitlement and fixed choice.
 *
 * This module is deliberately pure: the screen, the tests and any future call-site resolver read
 * the same answer from the same inputs. No network here.
 */
import type { ConfigStatus } from "@/state/store";
import type { AggregateUsage } from "@/lib/aggregate-quota";
import type { SpeechRoutingView } from "@/lib/speech-routing";
import type { AiCapabilityChoice, AiCapabilityId, AiSettingsView } from "../../shared/ai-settings";
import { aiModelName, aiModelSource, legacyVoiceSlotForModel } from "../../shared/ai-settings";
import type { KeyId } from "@/components/keys/key-catalog";
import type { LocaleKey } from "@/locales";

/** Readiness projection for an aggregate model. Missing means legacy/unknown, never verified. */
export type ModelReadinessState = "verified" | "degraded" | "unavailable" | "unknown";
export interface ModelReadiness {
  state: ModelReadinessState;
  routeReady: boolean | null;
  reason: string | null;
  /** False for capabilities such as image/tts/asr/video/realtime that are not gateway-routed/model-diagnosed. */
  applicable?: boolean;
  reasonCodes?: string[];
  lastRealSuccessAt?: string | number | null;
  lastRealFailureAt?: string | number | null;
  recent?: { windowHours?: number; success?: number | null; error?: number | null; [key: string]: unknown } | null;
  observedAt?: string | number | null;
  stale?: boolean;
  source?: string;
  [key: string]: unknown;
}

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
  /** Server readiness projection. Only aggregate verified rows count as healthy for recommendation. */
  readiness?: ModelReadiness;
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
  /** Call rows only: gateway use-case id, label and order (e.g. native camera vs pure-voice assistant). */
  purpose?: string;
  purposeLabel?: string;
  purposeOrder?: number;
  operation?: "chat" | "image" | "video" | "call" | "tts" | "asr" | "judge";
  /** Call rows only: false when a desktop-action/chat model is listed in the call picker without a realtime relay. */
  callSupported?: boolean;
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
  /** Always present on a current server; same value as `reason` for compatibility. */
  availabilityReason?: string | null;
  /** Why that channel is closed, in the gateway's words ("上游未开通"). */
  reason?: string | null;
  availabilityScope?: string;
  upstreamHealth?: Record<string, unknown>;
  /** Recent real-traffic readiness from apikey. Absent on legacy servers → unknown. */
  readiness?: ModelReadiness;
  /** The vendor the gateway attributes the model to, for its icon ("deepseek", "bytedance"). */
  vendor?: string;
  /** Gateway use-case id, label and order for call rows (native camera vs pure voice vs desktop action). */
  purpose?: string;
  purposeLabel?: string;
  purposeOrder?: number;
  /** Call rows only: false when a desktop-action/chat model is merged into the call list without a realtime relay. */
  callSupported?: boolean;
}

export interface AiCatalogCapabilities {
  chat: AiCatalogModel[];
  image: AiCatalogModel[];
  video: AiCatalogModel[];
  call: AiCatalogModel[];
  /** Read aloud / speech synthesis. */
  tts: AiCatalogModel[];
  /** Voice input / transcription. */
  asr: AiCatalogModel[];
  judge: AiCatalogModel[];
}

export interface AiCatalogResponse {
  origin: "aggregate" | "static";
  capabilities: AiCatalogCapabilities;
  recent?: Array<{ at: number; capability: AiCapabilityId; operation: string; source: "mb" | "own" | "none"; model: string; reason: string; fallbackFrom?: string }>;
}

/** The historical wire shape nested read-aloud and voice-input under `voice`; read compatibility only. */
export interface LegacyAiCatalogCapabilities {
  chat?: AiCatalogModel[]; image?: AiCatalogModel[]; video?: AiCatalogModel[]; call?: AiCatalogModel[];
  /** Optional split keys: a new server's own answer, or absent on an old one. */
  tts?: AiCatalogModel[]; asr?: AiCatalogModel[];
  voice?: { tts?: AiCatalogModel[]; asr?: AiCatalogModel[] }; judge?: AiCatalogModel[];
}
export interface LegacyAiCatalogResponse {
  origin: "aggregate" | "static";
  capabilities: LegacyAiCatalogCapabilities;
  recent?: AiCatalogResponse["recent"];
}
export type AiCatalogInput = AiCatalogResponse | LegacyAiCatalogResponse;

/** One shelf, accepting both the split response and an older server's nested `voice` buckets. */
export function catalogRows(capabilities: AiCatalogCapabilities | LegacyAiCatalogCapabilities | undefined, capability: AiCapabilityId): AiCatalogModel[] {
  const caps = capabilities as LegacyAiCatalogCapabilities | undefined;
  const own = caps?.[capability];
  // A new key wins whenever it is present (even as an empty list), so a server that sends both
  // shapes never duplicates or resurrects legacy rows.
  if (Array.isArray(own)) return own;
  if (capability === "tts" || capability === "asr") {
    const legacy = caps?.voice?.[capability];
    if (Array.isArray(legacy)) return legacy;
  }
  return [];
}

/** Canonical seven-shelf view: legacy `voice.tts` / `voice.asr` become independent tts / asr shelves. */
export function normalizeAiCatalog(catalog: AiCatalogInput | null | undefined): AiCatalogResponse | null {
  if (!catalog || typeof catalog !== "object") return null;
  const caps = catalog.capabilities as LegacyAiCatalogCapabilities | undefined;
  const rows = (value: unknown): AiCatalogModel[] => Array.isArray(value) ? [...value as AiCatalogModel[]] : [];
  return {
    origin: catalog.origin === "static" ? "static" : "aggregate",
    capabilities: {
      chat: rows(caps?.chat), image: rows(caps?.image), video: rows(caps?.video), call: rows(caps?.call),
      tts: rows(catalogRows(caps, "tts")), asr: rows(catalogRows(caps, "asr")), judge: rows(caps?.judge),
    },
    ...(Array.isArray(catalog.recent) ? { recent: catalog.recent } : {}),
  };
}

export const CAPABILITY_LABEL_KEY: Record<AiCapabilityId, LocaleKey> = {
  chat: "settings.ai.capability.chat",
  image: "settings.ai.capability.image",
  video: "settings.ai.capability.video",
  call: "settings.ai.capability.call",
  tts: "settings.ai.capability.tts",
  asr: "settings.ai.capability.asr",
  judge: "settings.ai.capability.judge",
};

export const CAPABILITY_DESCRIPTION_KEY: Record<AiCapabilityId, LocaleKey> = {
  chat: "settings.ai.capability.chat.desc",
  image: "settings.ai.capability.image.desc",
  video: "settings.ai.capability.video.desc",
  call: "settings.ai.capability.call.desc",
  tts: "settings.ai.capability.tts.desc",
  asr: "settings.ai.capability.asr.desc",
  judge: "settings.ai.capability.judge.desc",
};

export const CAPABILITY_ICON: Record<AiCapabilityId, string> = {
  chat: "message",
  image: "image",
  video: "video",
  call: "phone",
  tts: "volume",
  asr: "mic",
  judge: "scan",
};

/** The order the rows are shown in: read-aloud and voice-input each have their own card. */
export const CAPABILITY_ORDER: readonly AiCapabilityId[] = ["chat", "image", "video", "call", "tts", "asr", "judge"];

/** The aggregate entitlement that has to be switched on for a MengBot model to be usable. */
export const AGGREGATE_CAPABILITY: Record<AiCapabilityId, string> = {
  chat: "chat",
  image: "image",
  video: "video",
  call: "realtime",
  tts: "tts",
  asr: "asr",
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

/**
 * One frontend compatibility fold for a server view that still speaks the single `voice` slot.
 * New tts/asr fields always win; only when neither exists does a legacy fixed/auto voice choice
 * seed tts while asr starts automatic. The legacy key never travels back into a new save.
 */
export function normalizeAiSettingsView(raw: AiSettingsView): AiSettingsView {
  type ChoiceMap = Record<string, AiCapabilityChoice>;
  type TextMap = Record<string, string>;
  const legacy = raw as unknown as { caps?: ChoiceMap; capsBeforeForce?: ChoiceMap; assigned?: TextMap; disabled?: string[] };
  const withoutVoice = (source: ChoiceMap | undefined): ChoiceMap => { const next = { ...(source ?? {}) }; delete next.voice; return next; };
  const fillLegacyChoice = (map: ChoiceMap, legacyChoice: AiCapabilityChoice | undefined) => {
    if (!legacyChoice) return;
    // Explicit new slots always survive; the legacy choice only fills slots still unset.
    if (legacyChoice.mode === "auto") {
      for (const slot of ["tts", "asr"] as const) if (map[slot] === undefined) map[slot] = { ...legacyChoice };
      return;
    }
    const target = legacyVoiceSlotForModel(legacyChoice.modelId);
    const other = target === "tts" ? "asr" : "tts";
    if (map[target] === undefined) map[target] = legacyChoice;
    if (map[other] === undefined) map[other] = { mode: "auto" };
  };
  const caps = withoutVoice(legacy.caps);
  fillLegacyChoice(caps, legacy.caps?.voice);
  const before = withoutVoice(legacy.capsBeforeForce);
  fillLegacyChoice(before, legacy.capsBeforeForce?.voice);
  const assigned = { ...(legacy.assigned ?? {}) };
  const legacyAssigned = assigned.voice;
  delete assigned.voice;
  if (typeof legacyAssigned === "string" && legacyAssigned) {
    const target = legacyVoiceSlotForModel(legacyAssigned);
    if (assigned[target] === undefined) assigned[target] = legacyAssigned;
  }
  const rawDisabled = Array.isArray(legacy.disabled) ? legacy.disabled : [];
  const disabled: AiCapabilityId[] = [];
  for (const id of rawDisabled) {
    if (id === "voice") { for (const slot of ["tts", "asr"] as const) if (!disabled.includes(slot)) disabled.push(slot); }
    else if ((CAPABILITY_ORDER as readonly string[]).includes(id) && !disabled.includes(id as AiCapabilityId)) disabled.push(id as AiCapabilityId);
  }
  return {
    ...raw,
    caps: caps as AiSettingsView["caps"],
    capsBeforeForce: before as AiSettingsView["capsBeforeForce"],
    assigned: assigned as AiSettingsView["assigned"],
    disabled,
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
  // Read aloud / speech synthesis (tts)
  { id: "mb:minimax-speech-2.8-hd", capability: "tts", label: "MiniMax Speech 2.8 HD", kind: "语音合成", kindKey: "settings.ai.kind.tts", source: "mengbot", provider: "MengBot 聚合", priority: 0, operation: "tts", why: "支持语音合成、余额可用、优先级最高" },
  { id: "mb:minimax-speech-2.8-turbo", capability: "tts", label: "MiniMax Speech 2.8 Turbo", kind: "语音合成", kindKey: "settings.ai.kind.tts", source: "mengbot", provider: "MengBot 聚合", priority: 1, operation: "tts" },
  { id: "own:elevenlabs", capability: "tts", label: "ElevenLabs", kind: "语音合成", kindKey: "settings.ai.kind.tts", source: "own", provider: "ElevenLabs", priority: 0, operation: "tts", keyId: "elevenlabs" },
  { id: "own:fish-audio", capability: "tts", label: "Fish Audio", kind: "语音合成", kindKey: "settings.ai.kind.tts", source: "own", provider: "Fish Audio", priority: 1, operation: "tts", keyId: "fishAudio" },
  { id: "own:gemini-tts", capability: "tts", label: "Gemini TTS", kind: "语音合成", kindKey: "settings.ai.kind.tts", source: "own", provider: "Gemini", priority: 2, operation: "tts", keyId: "geminiTts" },
  { id: "own:moss-tts", capability: "tts", label: "MOSS TTS", kind: "语音合成", kindKey: "settings.ai.kind.tts", source: "own", provider: "MOSS", priority: 3, operation: "tts", keyId: "mossVoice" },
  { id: "own:system-voice", capability: "tts", label: "System voice", labelKey: "settings.ai.fallback.systemVoice", kind: "system", kindKey: "settings.ai.kind.tts", source: "own", provider: "system", priority: 4, operation: "tts" },
  // Voice input / transcription (asr)
  { id: "mb:wand-asr-v1", capability: "asr", label: "Wand ASR v1", kind: "录音转写", kindKey: "settings.ai.kind.asr", source: "mengbot", provider: "MengBot 聚合", priority: 0, operation: "asr", why: "支持语音转写、余额可用、优先级最高" },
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
  /** True only for an aggregate row with recent real-traffic verification. Own rows keep their own connection rule. */
  verified?: boolean;
  /** A code when disconnected, or when the aggregate has not opened this capability. */
  note?: "balance" | "not-connected" | "plan-off" | "not-configured" | "unknown-fixed" | "not-wired" | "upstream-off";
}

function aggregateReady(usage: AggregateUsage | null | undefined): boolean {
  return Boolean(usage?.configured && !usage.failure);
}

/** Whether one own model's provider has what it needs. Each branch names the exact credential the
 * row's “去配置” would open, never a fuzzy “something is configured”. */
const SPEECH_OWN_PROVIDERS: Record<string, string> = {
  "own:elevenlabs": "elevenlabs","own:fish-audio": "fish","own:gemini-tts": "gemini","own:moss-tts": "moss","own:system-voice": "system",
};

/** Read-aloud rows stay selectable while MengBot is the default when their self-configured TTS provider is available. */
function ownTtsModelConnected(modelId: string, config: ConfigStatus | null | undefined, routing?: Pick<SpeechRoutingView, "tts" | "asr"> | null): boolean {
  const provider = SPEECH_OWN_PROVIDERS[modelId];
  if (!provider) return false;
  const options = routing?.tts?.ownOptions ?? config?.tts?.ownOptions ?? [];
  const exact = options.find((option) => option.id === modelId) ?? options.find((option) => option.provider === provider)
    ?? (provider === "system" ? options.find((option) => option.provider === "local" || /system|sapi/i.test(option.id)) : undefined);
  if (exact) return exact.ready;
  const tts = routing?.tts ?? config?.tts;
  const ownAvailable = routing?.tts?.ownAvailable ?? config?.tts?.ownAvailable;
  if (provider === "system") return tts?.ready === true && tts.provider === "system";
  if (ownAvailable === false) return false;
  return tts?.ready === true && tts?.provider === provider;
}

/** Voice-input rows are judged only by the ASR route/options, never by the read-aloud provider. */
function ownAsrModelConnected(model: AiModel, config: ConfigStatus | null | undefined, routing?: Pick<SpeechRoutingView, "tts" | "asr"> | null): boolean {
  const options = routing?.asr?.ownOptions ?? config?.transcribe?.ownOptions ?? [];
  const exact = options.find((option) => option.id === model.id)
    ?? options.find((option) => option.provider === model.provider || (option.model && option.model === model.id.replace(/^own:/, "")));
  if (exact) return exact.ready;
  const asr = routing?.asr ?? config?.transcribe;
  const ownAvailable = routing?.asr?.ownAvailable ?? config?.transcribe?.ownAvailable;
  if (ownAvailable === false) return false;
  return asr?.ready === true && asr?.provider === model.provider;
}

function ownModelConnected(model: AiModel, config: ConfigStatus | null | undefined, routing?: Pick<SpeechRoutingView, "tts" | "asr"> | null): boolean {
  if (!config) return false;
  // Dynamically listed speech rows are judged against their own route, never a merged TTS/ASR pool.
  if (model.capability === "asr") return ownAsrModelConnected(model, config, routing);
  if (model.capability === "tts" && !SPEECH_OWN_PROVIDERS[model.id]) {
    const exact = (routing?.tts?.ownOptions ?? config.tts?.ownOptions ?? []).find((option) => option.id === model.id || (option.model && option.model === model.id.replace(/^own:/, "")));
    if (exact) return exact.ready;
  }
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
    case "own:elevenlabs":
    case "own:fish-audio":
    case "own:gemini-tts":
    case "own:moss-tts":
    case "own:system-voice": return ownTtsModelConnected(model.id, config, routing);
    case "own:deepseek": return config.decider?.configured === true && config.decider.provider === "jev" && config.deepseek?.configured === true;
    case "own:openrouter": return config.decider?.configured === true && config.decider.provider === "openrouter";
    case "own:workersai": return config.decider?.configured === true && config.decider.provider === "workersai";
    case "own:jev": return config.decider?.configured === true && config.decider.provider === "jev";
    default: return false;
  }
}

function modelAvailability(model: AiModel, config: ConfigStatus | null | undefined, usage: AggregateUsage | null | undefined, routing?: Pick<SpeechRoutingView, "tts" | "asr"> | null): ModelAvailability {
  // A model the server listed from a configured instance: only that server can see the instance, so its
  // answer is final. The local switch below only knows the built-in providers.
  // A row the server or the instance list already judged (own, or a subscription plan) keeps that answer; only the
  // aggregate shelf is re-judged here from the gateway's own usage.
  if (model.source !== "mengbot" && typeof model.connected === "boolean") {
    return { ...model, verified: false, connected: model.connected, ...(model.connected ? {} : { note: "not-configured" as const }) };
  }
  if (model.source === "mengbot") {
    if (!aggregateReady(usage)) {
      return { ...model, verified: false, connected: false, note: usage?.failure ? "balance" : "not-connected" };
    }
    const readiness = model.readiness ?? {
      state: "unknown" as const,
      routeReady: !model.upstreamOff,
      applicable: model.operation === "chat" || model.operation === "judge",
      reason: model.upstreamReason ?? (model.upstreamOff ? "上游暂不可用" : "尚未取得实测结果"),
      source: "legacy",
    };
    const gatewayReadiness = readiness.applicable !== false && readiness.source !== "not_applicable";
    // Degraded/unavailable or a non-routable unknown is not a choice, but only for gateway-applicable
    // readiness. Image/tts/asr/video/realtime keep their legacy availability and local-adapter rules.
    const blocked = model.upstreamOff || (gatewayReadiness && (readiness.state === "degraded" || readiness.state === "unavailable"
      || (readiness.state === "unknown" && readiness.routeReady !== true)));
    if (blocked) return { ...model, readiness, verified: false, connected: false, note: "upstream-off" };
    const capability = model.operation === "asr" ? "asr" : AGGREGATE_CAPABILITY[model.capability];
    if (usage?.caps?.[capability] === true) return { ...model, readiness, verified: gatewayReadiness && readiness.state === "verified", connected: true };
    // A plan that does not mention the capability says nothing about it; a catalogue row that the
    // gateway listed and priced is callable. Only an explicit false hides it.
    if (usage?.caps && Object.hasOwn(usage.caps, capability)) return { ...model, readiness, verified: false, connected: false, note: "plan-off" };
    return { ...model, readiness, verified: gatewayReadiness && readiness.state === "verified", connected: true };
  }
  const connected = ownModelConnected(model, config, routing);
  return { ...model, verified: false, connected, ...(connected ? {} : { note: "not-configured" }) };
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

/**
 * Keep the server's readiness in a defensive shape. A server predating readiness stays selectable as
 * an unknown legacy row when it was sellable, but is never promoted to verified.
 */
function readinessOf(entry: AiCatalogModel): ModelReadiness {
  const raw = entry.readiness;
  const fallbackReason = entry.availabilityReason || entry.reason || null;
  const legacyRouteReady = entry.available !== false;
  if (!raw || typeof raw !== "object") {
    const gatewayApplicable = entry.operation === "chat" || entry.operation === "judge";
    return {
      state: "unknown",
      routeReady: legacyRouteReady,
      applicable: gatewayApplicable,
      reason: gatewayApplicable ? (legacyRouteReady ? fallbackReason ?? "尚未取得实测结果" : fallbackReason ?? "网关未提供可用性状态") : fallbackReason,
      source: "legacy",
    };
  }
  const state: ModelReadinessState = raw.state === "verified" || raw.state === "degraded" || raw.state === "unavailable" || raw.state === "unknown"
    ? raw.state : "unknown";
  if (raw.applicable === false || raw.source === "not_applicable") {
    return {
      ...raw,
      state,
      routeReady: typeof raw.routeReady === "boolean" ? raw.routeReady : null,
      applicable: false,
      reason: typeof raw.reason === "string" && raw.reason.trim() ? raw.reason.trim() : null,
    };
  }
  const routeReady = raw.routeReady === true;
  return {
    ...raw,
    state,
    routeReady,
    applicable: true,
    reason: typeof raw.reason === "string" && raw.reason.trim()
      ? raw.reason.trim()
      : state === "verified" ? null : fallbackReason ?? (routeReady ? "尚未取得实测结果" : "网关未提供可用性状态"),
  };
}

function catalogModels(catalog: AiCatalogInput, capability: AiCapabilityId): AiModel[] {
  // Read one shelf only. Legacy `voice.tts/asr` are mapped in catalogRows; tts never borrows asr or vice versa.
  const groups: AiCatalogModel[] = catalogRows(catalog.capabilities, capability);
  // Judgement is a chat model asked a yes/no question: when the shelf has no decision rows of its own,
  // the conversation models are what would answer it, so offer them rather than an empty list.
  const fallback = capability === "judge" && groups.length === 0 ? (catalog.capabilities.chat ?? []) : null;
  return (fallback ?? groups).map((entry, index) => {
    const kind = kindOf(entry.operation);
    const source = entry.source === "own" ? "own" as const : "mengbot" as const;
    const readiness = source === "mengbot" ? readinessOf(entry) : undefined;
    const gatewayReadiness = readiness !== undefined && readiness.applicable !== false && readiness.source !== "not_applicable";
    const upstreamOff = source === "mengbot" && (
      entry.available === false || (gatewayReadiness && (readiness!.state === "degraded" || readiness!.state === "unavailable"
        || (readiness!.state === "unknown" && readiness!.routeReady !== true)))
    );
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
      ...(upstreamOff ? { upstreamOff: true } : {}),
      // Gateway-applicable readiness owns the health reason. Non-applicable rows were closed by the
      // legacy catalog/upstream check, so its concrete availability reason wins over the generic
      // "not gateway routed" readiness explanation.
      ...(upstreamOff ? { upstreamReason: gatewayReadiness
        ? readiness?.reason ?? entry.availabilityReason ?? entry.reason ?? "上游暂不可用"
        : entry.availabilityReason || entry.reason || readiness?.reason || "上游暂不可用" } : {}),
      ...(readiness ? { readiness } : {}),
      ...(entry.upstreamHealth ? { upstreamHealth: entry.upstreamHealth } : {}),
      ...(entry.availabilityScope ? { availabilityScope: entry.availabilityScope } : {}),
      // Product choice for Language & chat: put the preferred DeepSeek V4.1 Flash SKU first
      // only after real traffic verifies it. Merely being listed/sellable must not recommend it.
      // Other capabilities keep the gateway directory order.
      priority: capability === "chat" && entry.id === "mb:deepseek-v4-1-flash-261214" && gatewayReadiness && readiness?.state === "verified" && !upstreamOff ? -1 : index,
      operation: entry.operation,
      ...(entry.price ? { priceLabel: entry.price } : {}),
      // Purpose metadata is part of the call shelf contract; keep it through the catalog -> picker transform.
      ...(typeof entry.purpose === "string" && entry.purpose ? { purpose: entry.purpose } : {}),
      ...(typeof entry.purposeLabel === "string" && entry.purposeLabel ? { purposeLabel: entry.purposeLabel } : {}),
      ...(typeof entry.purposeOrder === "number" && Number.isFinite(entry.purposeOrder) ? { purposeOrder: entry.purposeOrder } : {}),
      ...(entry.callSupported === false ? { callSupported: false } : {}),
    };
  });
}

/** Dedicated speech adapters: TTS comes only from the read-aloud options and ASR only from voice-input options. */
function speechOwnRows(capability: "tts" | "asr", config: ConfigStatus | null | undefined, routing?: Pick<SpeechRoutingView, "tts" | "asr"> | null): AiModel[] {
  const options = capability === "tts"
    ? routing?.tts?.ownOptions ?? config?.tts?.ownOptions ?? []
    : routing?.asr?.ownOptions ?? config?.transcribe?.ownOptions ?? [];
  const seen = new Set<string>();
  return options.flatMap((option, index) => {
    const id = option.id.startsWith("own:") ? option.id : `own:${option.id}`;
    if (!option.id.trim() || seen.has(id)) return [];
    seen.add(id);
    return [{
      id, capability, label: option.label || option.model || option.provider || id, source: "own" as const,
      kind: capability === "tts" ? "speech" : "transcription",
      kindKey: capability === "tts" ? "settings.ai.kind.tts" as const : "settings.ai.kind.asr" as const,
      provider: option.label || option.provider || option.model || "", priority: 20 + index, connected: option.ready,
      ...(option.provider ? { vendor: option.provider } : {}), operation: capability,
    }];
  });
}

export function capabilityModels(
  capability: AiCapabilityId,
  config: ConfigStatus | null | undefined,
  usage: AggregateUsage | null | undefined,
  catalog?: AiCatalogInput | null,
  ownModels: readonly AiModel[] = [],
  speechRouting?: Pick<SpeechRoutingView, "tts" | "asr"> | null,
): ModelAvailability[] {
  const offline = catalog?.origin === "static";
  const aggregate = catalog
    ? (offline ? catalogModels(catalog, capability).map((model) => ({ ...model, offline: true })) : catalogModels(catalog, capability))
    : AI_MODEL_CATALOG.filter((model) => model.capability === capability && model.source === "mengbot").map((model) => ({ ...model, offline: true }));
  const defaultKind = capability === "chat" ? "settings.ai.kind.chat"
    : capability === "image" ? "settings.ai.kind.image"
    : capability === "video" ? "settings.ai.kind.video"
      : capability === "call" ? "settings.ai.kind.call"
        : capability === "tts" ? "settings.ai.kind.tts"
          : capability === "asr" ? "settings.ai.kind.asr"
            : "settings.ai.kind.judge";
  const staticOwn = AI_MODEL_CATALOG.filter((model) => model.capability === capability && model.source === "own"
    && !(capability === "image" && model.id === "own:custom-image" && config?.imageGen?.provider === "custom" && config.imageGen.customModel)
    && !(capability === "video" && model.id === "own:custom-video" && config?.videoGen?.model));
  // Live instance rows cover chat/realtime. Dedicated speech options fill the tts/asr shelves with the
  // adapters this computer can actually dial; a catalogue/static row with the same id stays the single row.
  const liveOwn = [
    ...ownModels.filter((model) => model.capability === capability),
    ...(capability === "tts" || capability === "asr" ? speechOwnRows(capability, config, speechRouting) : []),
  ].filter((model, index, all) => !aggregate.some((row) => row.id === model.id) && !staticOwn.some((row) => row.id === model.id)
    && all.findIndex((row) => row.id === model.id) === index);
  const listed = [
    ...aggregate,
    ...staticOwn,
    ...liveOwn,
  ].map((model) => modelAvailability({
    ...model,
    // TTS and ASR are explicit capabilities now; never guess one from a model id inside a merged shelf.
    kindKey: model.kindKey ?? defaultKind,
  } as AiModel, config, usage, speechRouting));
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
  // Per-model switches in the unified registry remove a model from global choices and auto candidates.
  // Existing conversations are not interrupted and provider credentials remain intact.
  const switchedOff = new Set(config?.ai?.disabledModels ?? []);
  const healthRank = (model: ModelAvailability) => model.source !== "mengbot" ? 0
    : model.readiness?.state === "verified" || model.readiness?.source === "legacy"
      || model.readiness?.applicable === false || model.readiness?.source === "not_applicable" ? 0 : 1;
  return listed.filter((model) => !switchedOff.has(model.id)).sort((a, b) => Number(b.connected) - Number(a.connected) || healthRank(a) - healthRank(b) || a.priority - b.priority);
}

export type SelectionReason = "auto-mengbot" | "auto-own" | "fixed" | "unknown-fixed" | "fixed-unavailable" | "not-wired" | "none";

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
    // A desktop-action/chat model merged into the call list has no realtime relay: it stays listed
    // for picking, but a fixed choice on it is reported as not wired instead of "in effect".
    if (capability === "call" && asListed.callSupported === false) {
      return { status: "unavailable", fixedId: choice.modelId, model: { ...asListed, note: "not-wired" }, reason: "not-wired" };
    }
    return { status: "fixed", model: asListed, reason: "fixed" };
  }
  // Automatic selection for call only considers real realtime relays: merged desktop-action rows
  // are manual choices and must never be named as the model that answers a call by default.
  const candidates = capability === "call" ? models.filter((model) => model.callSupported !== false) : models;
  // Auto/head-choice only accepts aggregate rows verified by recent real traffic; own rows keep
  // their existing configured/connected rule. Unknown aggregate rows stay manually selectable.
  const verifiedOrOwn = candidates.filter((model) => model.connected && (model.source !== "mengbot"
    || (model.readiness?.applicable !== false && model.readiness?.source !== "not_applicable" && model.readiness?.state === "verified")));
  const hasVerifiedAggregate = verifiedOrOwn.some((model) => model.source === "mengbot");
  // Non-gateway capabilities keep their legacy automatic rule. Legacy apikey rows without readiness
  // do too for rolling upgrades; both stay unverified (no badge/head priority). Explicit gateway-
  // applicable `unknown` from a current server never enters this fallback.
  const legacyAggregate = hasVerifiedAggregate ? []
    : candidates.filter((model) => model.connected && model.source === "mengbot" && (
      model.readiness?.applicable === false || model.readiness?.source === "not_applicable"
      || (model.readiness?.source === "legacy" && model.readiness.routeReady === true)));
  const available = (hasVerifiedAggregate ? verifiedOrOwn : [...verifiedOrOwn, ...legacyAggregate])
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

/** One purpose section for call models; keeps the native video line separate from pure-voice assistant lines. */
export interface ModelPurposeGroup {
  purpose: string;
  label: string;
  models: ModelAvailability[];
}

/** Groups call models by the gateway's declared purpose, ordered by purposeOrder (unknown last). */
export function purposeGroups(models: readonly ModelAvailability[]): ModelPurposeGroup[] {
  const groups = new Map<string, ModelPurposeGroup & { order: number }>();
  for (const model of models) {
    const purpose = model.purpose ?? "";
    const order = typeof model.purposeOrder === "number" && Number.isFinite(model.purposeOrder) ? model.purposeOrder : Number.MAX_SAFE_INTEGER;
    const existing = groups.get(purpose);
    if (existing) {
      existing.models.push(model);
      existing.order = Math.min(existing.order, order);
      if (!existing.label && model.purposeLabel) existing.label = model.purposeLabel;
    } else {
      groups.set(purpose, { purpose, label: model.purposeLabel ?? "", models: [model], order });
    }
  }
  return [...groups.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...group }) => group);
}
