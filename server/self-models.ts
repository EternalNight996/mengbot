// Single read-only projection of every self-configured model into shared/self-models.ts types. This module only adapts
// existing authoritative helpers (describeInstances projection, self-model-types, speech-own-config, ownEntries); it does
// not resolve credentials, probe the network, change routing, bill anything, or persist. Output must remain secret-free.
import { persistableInstanceConfigs, type AppConfig } from "./config.ts";
import type { InstanceConfig } from "./contracts.ts";
import { AI_SELF_MODEL_TYPES, type AiSelfModelType, type SelfModelMeta, type SelfModelRecord, type SelfModelRegistry, type SelfModelTypeSource } from "../shared/self-models.ts";
import { availableSelfModelTypes, describeSelfModelType } from "./self-model-types.ts";
import { asrOwnAdapters, localSystemSpeechAvailable, speechPlatformLabel, ttsOwnAdapters, ttsVoiceReadyFor, ttsOwnModel } from "./speech-own-config.ts";
import { ownEntries } from "./ai-model-resolver.ts";
import { domesticLiveProvider } from "../shared/live-providers.ts";
import { mediaSettings } from "./media-generation.ts";
import { describeDecider } from "./decider/index.ts";
import { liveCallKey, liveSettingsFor, liveSetupProblem } from "./live/live-settings.ts";

/** The subset of a described/registry instance the projection needs (structurally satisfied by describeInstances rows). */
export interface SelfModelInstanceOption {
  id: string;
  label?: string;
  modelType?: string;
  declaredType?: string;
  typeSource?: string;
  availableTypes?: readonly string[];
  routable?: boolean;
  [key: string]: unknown;
}
export interface SelfModelInstanceProjection {
  instanceId: string;
  driverKind: string;
  displayName?: string;
  access?: string;
  enabled?: boolean;
  hidden?: boolean;
  disabledModels?: readonly string[];
  modelTypes?: Record<string, unknown>;
  models: { default: string; options: readonly SelfModelInstanceOption[] };
  snapshot?: { state?: string; authenticated?: boolean; freeFallback?: boolean; chatgptPlan?: boolean; account?: unknown };
}

export interface SelfModelProjectionOptions {
  /** Described instances from the live registry (describeInstances); omitted = no instance rows. */
  instances?: readonly SelfModelInstanceProjection[];
  /** Injectable clock for deterministic generatedAt in tests. */
  now?: number | string | Date;
}

/** App-managed accounts are not self-configured models. */
const MANAGED_INSTANCE_IDS = new Set(["mengbotAccount", "trial-credit"]);
const SELF_TYPES = new Set<string>(AI_SELF_MODEL_TYPES);
const TYPE_ORDER = new Map<string, number>(AI_SELF_MODEL_TYPES.map((type, index) => [type, index]));

const NATIVE_LABELS: Record<string, string> = {
  custom: "Custom endpoint", video: "Video endpoint", openrouter: "OpenRouter", workersai: "Cloudflare Workers AI",
  jev: "Jev", azure: "Azure OpenAI", system: "本机语音",
};

/** The exact shape saveConfig persists for an untouched fleet (persistable strips unresolved default config fields). */
const PERSISTED_DEFAULT_FLEET = persistableInstanceConfigs({} as AppConfig);

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameJson(item, b[index]));
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]));
}

function filled(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

/** Top-level workspace credentials/endpoints are injected into the matching default engine; count them as user config. */
function hasWorkspaceCredential(cfg: AppConfig, instanceId: string, driver: string): boolean {
  switch (driver) {
    case "openai-compat":
      if (instanceId === "openai") return filled(cfg.openai?.key);
      if (instanceId === "openrouter") return filled(cfg.openrouter?.key);
      return filled(cfg.openaiCompat?.key) || filled(cfg.openaiCompat?.url) || filled(cfg.openaiCompat?.model) || filled(cfg.openaiCompat?.provider);
    case "claudeAgent":
      return filled(cfg.anthropic?.key) && (instanceId === "claudeApi" || cfg.anthropic?.everyClaudeBot !== false);
    case "grok": return filled(cfg.xai?.key);
    case "mistral": return filled(cfg.mistral?.key);
    case "cerebras": return filled(cfg.cerebras?.key);
    case "groq": return filled(cfg.groq?.key);
    case "greenference": return filled(cfg.greenference?.key);
    case "meta": return filled(cfg.meta?.key);
    case "deepseekAgent": return filled(cfg.deepseek?.key);
    case "opencodeGo": return filled(cfg.opencodeGo?.apiKey) || Object.values(cfg.opencodeGo?.providerKeys ?? {}).some(filled);
    default: return false;
  }
}

/**
 * Runtime describe includes every DEFAULT_FLEET engine (often as unavailable shadows). A self-model is only real when:
 * - the persisted cfg.instances entry differs from the normalized persisted default fleet (saved custom/API/disabled/
 *   hidden/display settings), or
 * - workspace credentials/endpoints configure that engine, or
 * - it is a really signed-in/available personal account (never anonymous free fallback). This deliberately keeps real,
 *   enabled and available bundled engines such as dshDesktop/dshGui; only unconfigured default-fleet rows are dropped.
 */
function isSelfConfiguredInstance(cfg: AppConfig, instance: SelfModelInstanceProjection, entry: InstanceConfig | undefined): boolean {
  const id = instance.instanceId;
  const fleet = (PERSISTED_DEFAULT_FLEET as Record<string, unknown>)[id];
  if (entry && (fleet === undefined || !sameJson(entry, fleet))) return true;
  if (hasWorkspaceCredential(cfg, id, instance.driverKind || entry?.driver || "")) return true;
  const snapshot = instance.snapshot;
  if (!snapshot || snapshot.freeFallback === true || snapshot.authenticated === false) return false;
  return snapshot.authenticated === true || snapshot.account !== undefined || snapshot.chatgptPlan === true || snapshot.state === "available";
}

function nativeProviderLabel(provider: string): string {
  return domesticLiveProvider(provider)?.name ?? NATIVE_LABELS[provider] ?? speechPlatformLabel(provider);
}

function emptyCounts(): Record<AiSelfModelType, number> {
  return Object.fromEntries(AI_SELF_MODEL_TYPES.map((type) => [type, 0])) as Record<AiSelfModelType, number>;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function instanceRecords(cfg: AppConfig, instances: readonly SelfModelInstanceProjection[]): SelfModelRecord[] {
  const records: SelfModelRecord[] = [];
  for (const instance of instances) {
    const instanceId = typeof instance.instanceId === "string" ? instance.instanceId.trim() : "";
    if (!instanceId || MANAGED_INSTANCE_IDS.has(instanceId)) continue;
    const entry = cfg.instances?.[instanceId];
    // Hidden providers are deliberately left out of every offer/list. Disabled providers/models stay visible with enabled=false.
    if (instance.hidden === true || entry?.hidden === true) continue;
    if (!isSelfConfiguredInstance(cfg, instance, entry)) continue;
    const driver = instance.driverKind || entry?.driver || "";
    const access = entry?.access ?? instance.access;
    const info = { instanceId, driverKind: driver, access };
    const modelTypes = entry?.modelTypes ?? instance.modelTypes;
    const allowedFromProvider = availableSelfModelTypes(info) as AiSelfModelType[];
    const providerEnabled = instance.enabled !== false && entry?.enabled !== false;
    const disabledModels = new Set<string>([...(entry?.disabledModels ?? []), ...(instance.disabledModels ?? [])].map((id) => id.trim()).filter(Boolean));
    const providerLabel = (instance.displayName || entry?.displayName || instanceId).trim() || instanceId;
    let providerReady = false;
    let providerReason: string | undefined;
    if (instance.snapshot?.state === "available") {
      if (instance.snapshot.authenticated === false && access !== "custom") providerReason = "Provider is not signed in.";
      else providerReady = true;
    } else if (instance.snapshot?.authenticated === false && access !== "custom") providerReason = "Provider is not signed in.";
    else providerReason = "Provider is not available.";

    // Every currently projected option (registry/default/dynamic /models, manual extras) once, plus a default listed only by id.
    const options: SelfModelInstanceOption[] = [];
    const seen = new Set<string>();
    const addOption = (option: SelfModelInstanceOption) => {
      const id = typeof option.id === "string" ? option.id.trim() : "";
      if (!id || seen.has(id)) return;
      seen.add(id); options.push({ ...option, id });
    };
    for (const option of instance.models?.options ?? []) addOption(option);
    const defaultModel = instance.models?.default?.trim() ?? "";
    if (defaultModel) addOption({ id: defaultModel, label: defaultModel });

    for (const option of options) {
      const model = option.id;
      // DeepSeek Account rows are app-managed sign-in models, not self-configured endpoints.
      if (model.startsWith("deepseek-account/")) continue;
      const fromMap = describeSelfModelType(info, modelTypes, model);
      const optionDeclared = typeof option.declaredType === "string" && SELF_TYPES.has(option.declaredType) ? option.declaredType : undefined;
      const declared = fromMap.declaredType ?? (modelTypes === undefined ? optionDeclared : undefined);
      const optionType = typeof option.modelType === "string" && SELF_TYPES.has(option.modelType) ? option.modelType as AiSelfModelType : undefined;
      const type = (modelTypes === undefined && optionType) ? optionType : fromMap.modelType as AiSelfModelType;
      const optionAllowed = modelTypes === undefined && Array.isArray(option.availableTypes) ? option.availableTypes.filter((item): item is AiSelfModelType => typeof item === "string" && SELF_TYPES.has(item)) : undefined;
      const allowedTypes = optionAllowed?.length ? optionAllowed : [...allowedFromProvider];
      const routable = modelTypes === undefined && typeof option.routable === "boolean" ? option.routable : fromMap.routable;
      const typeSource: SelfModelTypeSource = declared ? "declared" : modelTypes !== undefined ? "adapter" : "legacy";
      const modelDisabled = disabledModels.has(model);
      const enabled = providerEnabled && !modelDisabled;
      const ready = enabled && routable && providerReady;
      const reason = !providerEnabled ? "Provider is switched off." : modelDisabled ? "Model is switched off for this provider."
        : !routable ? `Model type "${type}" is not supported by this provider.` : !providerReady ? providerReason : undefined;
      const routeId = `own:${instanceId}/${model}`;
      const meta: SelfModelMeta | undefined = modelDisabled ? { disabled: true } : undefined;
      const record: SelfModelRecord = {
        id: routeId, scope: "self", connectionId: `instance:${instanceId}`, providerId: instanceId, providerLabel,
        source: "instance", upstreamModel: model, displayName: (option.label || model).trim() || model,
        type, typeSource, allowedTypes, typeEditable: allowedTypes.includes("realtime"), routeId,
        routable, enabled, ready, ...(reason ? { reason } : {}), ...(driver ? { protocol: driver } : {}),
        modelKey: model, ...(declared ? { declaredType: declared } : {}), ...(meta ? { meta } : {}),
      };
      records.push(record);
    }
  }
  return records;
}

interface NativeSeed {
  type: AiSelfModelType; provider: string; providerLabel: string; upstreamModel: string; displayName: string;
  routeId: string; protocol?: string; enabled: boolean; ready: boolean; reason?: string; meta?: SelfModelMeta;
}

function nativeRecord(seed: NativeSeed): SelfModelRecord {
  const routable = true;
  const ready = seed.enabled && routable && seed.ready;
  const reason = !seed.enabled ? "Provider is switched off." : !seed.ready ? seed.reason ?? "Credentials or provider settings are not ready." : undefined;
  return {
    id: `adapter:${seed.type}:${seed.provider}:${seed.upstreamModel}`, scope: "self", connectionId: `adapter:${seed.provider}`,
    providerId: seed.provider, providerLabel: seed.providerLabel, source: "native-adapter", upstreamModel: seed.upstreamModel,
    displayName: seed.displayName || seed.upstreamModel, type: seed.type, typeSource: "adapter", allowedTypes: [seed.type],
    typeEditable: false, routeId: seed.routeId, routable, enabled: seed.enabled, ready, ...(reason ? { reason } : {}),
    ...(seed.protocol ? { protocol: seed.protocol } : {}), ...(seed.meta && Object.keys(seed.meta).length ? { meta: seed.meta } : {}),
  };
}

function speechRecords(cfg: AppConfig): SelfModelRecord[] {
  const out: SelfModelRecord[] = [];
  const voice = cfg.tts?.voice?.trim() || undefined;
  // Only adapters with configured credentials are listed. readiness (including voice) comes from the existing authority.
  for (const adapter of ttsOwnAdapters(cfg).filter((item) => item.available)) {
    out.push(nativeRecord({
      type: "tts", provider: adapter.provider, providerLabel: adapter.label, upstreamModel: adapter.model, displayName: adapter.label,
      routeId: adapter.id, protocol: adapter.provider, enabled: true, ready: adapter.ready,
      ...(!adapter.ready ? { reason: "Credentials are saved, but no usable voice is selected or the speech service is not ready yet." } : {}),
      ...(voice ? { meta: { voice } } : {}),
    }));
  }
  // Local system speech is not a cloud credential adapter; list it only when explicitly selected as the legacy provider.
  if (cfg.tts?.provider === "system") {
    const model = ttsOwnModel(cfg, "system");
    const ready = ttsVoiceReadyFor(cfg, "system");
    out.push(nativeRecord({
      type: "tts", provider: "system", providerLabel: nativeProviderLabel("system"), upstreamModel: model, displayName: nativeProviderLabel("system"),
      routeId: `own:${model}`, protocol: "system", enabled: true, ready,
      ...(!ready ? { reason: localSystemSpeechAvailable() ? "No usable local system voice is available." : "Local system speech is not supported on this platform." } : {}),
      ...(voice ? { meta: { voice } } : {}),
    }));
  }
  for (const adapter of asrOwnAdapters(cfg).filter((item) => item.available)) {
    out.push(nativeRecord({
      type: "asr", provider: adapter.provider, providerLabel: adapter.label, upstreamModel: adapter.model, displayName: adapter.label,
      routeId: adapter.id, protocol: adapter.provider, enabled: true, ready: adapter.ready,
      ...(!adapter.ready ? { reason: "Speech transcription endpoint credentials are not ready." } : {}),
    }));
  }
  return out;
}

function mediaRecords(cfg: AppConfig): SelfModelRecord[] {
  const out: SelfModelRecord[] = [];
  // Same pure authority the media generator uses: enabled is strictly === true; configured includes URL/model validity.
  const media = mediaSettings(cfg);
  // Image: ownEntries reports the selected provider only. Do not invent the default OpenAI row when nothing is configured.
  const imageConfigured = Boolean(cfg.imageGen && (cfg.imageGen.provider !== undefined || cfg.imageGen.key?.trim() || cfg.imageGen.customModel?.trim() || cfg.imageGen.customUrl?.trim() || cfg.imageGen.enabled === true));
  if (imageConfigured) {
    const enabled = media.image.enabled;
    for (const entry of ownEntries("image", cfg)) {
      const custom = entry.provider === "custom";
      const meta: SelfModelMeta = { ...(custom ? { custom: true } : {}), ...(!enabled ? { disabled: true } : {}) };
      out.push(nativeRecord({
        type: "image", provider: entry.provider, providerLabel: nativeProviderLabel(entry.provider), upstreamModel: entry.model, displayName: entry.label,
        routeId: entry.id, protocol: entry.provider, enabled, ready: entry.available && media.image.configured,
        ...(!entry.available ? { reason: "Image provider credentials are not ready." } : {}), ...(Object.keys(meta).length ? { meta } : {}),
      }));
    }
  }
  // Video: ownEntries lists a row only when a model is configured; readiness mirrors its base-URL availability.
  if (cfg.videoGen?.model?.trim()) {
    const enabled = media.video.enabled;
    for (const entry of ownEntries("video", cfg)) {
      out.push(nativeRecord({
        type: "video", provider: entry.provider, providerLabel: nativeProviderLabel(entry.provider), upstreamModel: entry.model, displayName: entry.label,
        routeId: entry.id, protocol: media.video.protocol, enabled, ready: entry.available && media.video.configured,
        ...(!entry.available ? { reason: "Video endpoint address is not configured." } : {}), ...(!enabled ? { meta: { disabled: true } } : {}),
      }));
    }
  }
  return out;
}

function liveAndDecisionRecords(cfg: AppConfig): SelfModelRecord[] {
  const out: SelfModelRecord[] = [];
  const live = ownEntries("call", cfg).filter((entry) => entry.provider !== "mengbot");
  const liveConfigured = Boolean(cfg.live && (cfg.live.provider !== undefined || cfg.live.key?.trim() || cfg.live.liveModel?.trim() || cfg.live.liveEndpoint?.trim() || cfg.live.azureEndpoint?.trim() || cfg.live.azureDeployment?.trim())) || live.some((entry) => entry.available);
  if (liveConfigured) {
    // Pure existing live authority: keyFor/endpoint/provider checks and setupProblem; no network or credential echo.
    const settings = liveSettingsFor(cfg);
    const setupProblem = liveSetupProblem(cfg);
    const hasCallKey = Boolean(liveCallKey(cfg));
    for (const entry of live) {
      const actualProvider = entry.provider === "openai" && cfg.live?.provider === "azure" ? "azure" : entry.provider;
      const domestic = domesticLiveProvider(actualProvider);
      // Domestic adapters historically pin routeId own:<provider> while the real upstream model comes from their defaults.
      const upstreamModel = cfg.live?.liveModel?.trim() || (actualProvider === "azure" ? cfg.live?.azureDeployment?.trim() || entry.model : domestic?.model || entry.model);
      const unavailableReason = domestic?.unavailable;
      const aggregateSelected = settings.provider === "mengbot";
      const matches = actualProvider === "azure" ? settings.provider === "azure" : actualProvider === "openai" ? settings.provider === undefined : settings.provider === actualProvider;
      const configured = settings.configured && matches && hasCallKey && !unavailableReason;
      const reason = aggregateSelected ? "MengBot aggregate realtime is selected instead of this own adapter."
        : setupProblem ?? (unavailableReason || "Realtime call settings are not complete.");
      out.push(nativeRecord({
        type: "realtime", provider: actualProvider, providerLabel: nativeProviderLabel(actualProvider), upstreamModel, displayName: upstreamModel,
        routeId: entry.id, protocol: actualProvider, enabled: true, ready: configured, ...(!configured ? { reason } : {}),
      }));
    }
  }
  // describeDecider is the real helpersOn(deciderAccount) read model: own keys need enabled===true, provider "off" is off.
  // Cloud's included relay is not the person's own provider and is never projected as a self model.
  const decision = describeDecider(cfg);
  if (decision.configured && !("included" in decision && decision.included === true)) {
    const provider = decision.provider;
    const legacy = ownEntries("judge", cfg).find((entry) => entry.provider === provider);
    const sharedModel = provider === "openrouter" ? (typeof decision.model === "string" ? decision.model.trim() : "") : "";
    const model = sharedModel || legacy?.model || (provider === "workersai" ? "workersai" : provider);
    const enabled = decision.enabled === true;
    out.push(nativeRecord({
      type: "decision", provider, providerLabel: nativeProviderLabel(provider), upstreamModel: model, displayName: legacy?.label ?? model,
      routeId: legacy?.id ?? `own:${model}`, protocol: provider, enabled, ready: true,
      ...(!enabled ? { meta: { disabled: true } } : {}),
    }));
  }
  return out;
}

/** Build the complete deterministic read-only registry snapshot. Never mutates cfg or performs I/O. */
export function buildSelfModelRegistry(cfg: AppConfig, options: SelfModelProjectionOptions = {}): SelfModelRegistry {
  const models: SelfModelRecord[] = [...instanceRecords(cfg, options.instances ?? []), ...speechRecords(cfg), ...mediaRecords(cfg), ...liveAndDecisionRecords(cfg)];
  models.sort((a, b) => (TYPE_ORDER.get(a.type) ?? 99) - (TYPE_ORDER.get(b.type) ?? 99)
    || (a.source === b.source ? 0 : a.source === "instance" ? -1 : 1)
    || compareText(a.providerId, b.providerId) || compareText(a.upstreamModel, b.upstreamModel) || compareText(a.id, b.id));
  const counts = emptyCounts();
  const readyCounts = emptyCounts();
  for (const record of models) { counts[record.type] += 1; if (record.ready) readyCounts[record.type] += 1; }
  const date = options.now === undefined ? new Date() : options.now instanceof Date ? options.now : new Date(options.now);
  return { version: 1, generatedAt: date.toISOString(), models, counts, readyCounts };
}
