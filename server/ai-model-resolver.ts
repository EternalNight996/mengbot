// The one server-side answer to "which model actually runs this capability?".
//
// The settings screen picks a source and, optionally, a fixed model. Every real call site reads
// this resolver instead of the old `imageGen` / `videoGen` / `tts` / `live` / `decider` field
// directly, so a fixed model changes the request and a takeover really changes routing.
import type { AppConfig } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { isOurGateway } from "./gateway-account.ts";
import { defaultBundleSource, type BundleSource } from "./model-catalog/bundles-remote.ts";
import { VENDOR_BUNDLES, type Capability, type CapabilityDefault, type CapabilityVoice, type VendorBundle, type VendorUseCase } from "./model-catalog/capability-bundles.ts";
import type { AiCapabilityId, AiCapabilityChoice, AiSpeechCapabilityId, AiStoredCapabilityId } from "../shared/ai-settings.ts";
import { aiModelName, aiModelSource, canonicalAiSettings } from "../shared/ai-settings.ts";
import { transcriptionProvider } from "./transcribe-choice.ts";
import { asrOwnAdapters, legacySpeechOwnAvailable, localSystemSpeechAvailable, ttsCredentialAvailable, ttsOwnAdapters, ttsOwnModel, ttsProviderFromConfig } from "./speech-own-config.ts";
import { selfModelRoutesAs } from "./self-model-types.ts";
import { usableLiveKey } from "./live/live-config.ts";
import { classifyGatewayRealtime, type GatewayRealtimeTransport } from "./live/gateway-realtime.ts";
import { modelPriceLabel, peekModelDirectory } from "./model-catalog/model-directory.ts";

export type AiOperation = "chat" | "image" | "video" | "call" | "tts" | "asr" | "judge";

export type AiReasonCode =
  | "takeover-mengbot"
  | "takeover-fallback"
  | "own-auto"
  | "fixed"
  | "fixed-unavailable"
  | "not-wired"
  | "no-model"
  | "no-gateway"
  | "plan-off"
  | "local-unavailable";

export interface GatewayCredential {
  baseUrl: string;
  token: string;
}

export interface ResolvedAiModel {
  ok: true;
  capability: AiCapabilityId;
  operation: AiOperation;
  source: "mb" | "own";
  /** The actual model id sent to the provider. */
  model: string;
  label: string;
  reason: AiReasonCode;
  /** Present for `mb`: where and with which key the request goes. */
  gateway?: GatewayCredential;
  /** Present for `own`: which existing adapter the call site should use. */
  provider?: string;
  /** Video only: the endpoint family the model speaks. */
  protocol?: string;
  /** Realtime over the gateway only: the relay path the gateway declared for this model. */
  relayPath?: string;
  /** Realtime over the gateway only: the wire model id the client driver must name in its own first frame. */
  wireModel?: string;
  /** A fallback that happened before this answer, for the 24h trail. */
  fallback?: { from: string; to: string; reason: AiReasonCode };
}

export interface AiResolveFailure {
  ok: false;
  capability: AiCapabilityId;
  operation: AiOperation;
  modelId?: string;
  code: "unavailable" | "not-wired" | "no-model";
  reason: AiReasonCode;
}

export type AiResolution = ResolvedAiModel | AiResolveFailure;

export interface CatalogEntry {
  id: string;
  model: string;
  label: string;
  baseUrl: string;
  protocol?: string;
  priceLabel?: string;
  /** Realtime only: the model-level transport the gateway declared and whether this build can drive it. */
  transport?: GatewayRealtimeTransport;
  /** Set when this build cannot execute the entry for its operation; the text is fit for the settings screen. */
  unavailableReason?: string;
}

interface OwnEntry {
  id: string;
  model: string;
  label: string;
  provider: string;
  available: boolean;
}

const OPERATION_CAPABILITY: Record<AiOperation, Capability> = {
  chat: "chat", image: "image", video: "video", call: "realtime", tts: "tts", asr: "asr", judge: "decision",
};

const SETTING_CAPABILITY: Record<AiOperation, AiCapabilityId> = {
  chat: "chat", image: "image", video: "video", call: "call", tts: "tts", asr: "asr", judge: "judge",
};

const MB_VENDOR = "mengbot";

/** The last catalogue answer, kept once so a synchronous call site (a Live call's settings read) can use it. */
let catalogSnapshot: readonly VendorBundle[] = VENDOR_BUNDLES;
let catalogOrigin: "aggregate" | "static" = "static";
let warming: Promise<readonly VendorBundle[]> | null = null;

export function aiCatalogSnapshot(): { bundles: readonly VendorBundle[]; origin: "aggregate" | "static" } {
  return { bundles: catalogSnapshot, origin: catalogOrigin };
}

/** Gateway-published use-case groups for the aggregate vendor (empty on the static fallback). */
export function aggregateUseCases(): readonly VendorUseCase[] {
  return catalogSnapshot.find((bundle) => bundle.id === MB_VENDOR)?.useCases ?? [];
}

/** Ask the gateway once and keep its answer for the sync resolver. Never throws. */
export function warmAiCatalog(source: BundleSource = defaultBundleSource()): Promise<readonly VendorBundle[]> {
  if (warming) return warming;
  warming = source.bundles()
    .then((bundles) => {
      catalogSnapshot = bundles;
      catalogOrigin = source.origin?.() ?? "static";
      return bundles;
    })
    .catch(() => VENDOR_BUNDLES)
    .finally(() => { warming = null; });
  return warming;
}

/** Tests and an operator refresh: make the resolver read exactly this catalogue. */
export function setAiCatalogForTesting(bundles: readonly VendorBundle[], origin: "aggregate" | "static" = "aggregate"): void {
  catalogSnapshot = bundles;
  catalogOrigin = origin;
}

function ownGatewayBundle(): VendorBundle | undefined {
  return catalogSnapshot.find((bundle) => bundle.id === MB_VENDOR);
}

/** A short, human price for one model: "¥0.20/张" or "20 梦币/张". */
function priceLabelOf(price: { points?: number; cny?: number; unit?: string } | undefined): string | undefined {
  if (!price) return undefined;
  const unit = price.unit === "image" ? "张" : price.unit === "task" ? "次" : price.unit === "1k_chars" ? "千字" : price.unit ?? "次";
  if (typeof price.cny === "number" && Number.isFinite(price.cny)) return `¥${price.cny.toFixed(2)}/${unit}`;
  if (typeof price.points === "number" && Number.isFinite(price.points)) return `${price.points} 梦币/${unit}`;
  return undefined;
}

/**
 * Price sentence for one aggregate model, from the gateway model directory's own pricing when it priced the model.
 * Only realtime and the per-unit speech capabilities read it here; chat/image/video prices keep their existing labels.
 */
function directoryPriceLabel(model: string, operation: AiOperation): string | undefined {
  if (operation !== "call" && operation !== "tts" && operation !== "asr") return undefined;
  return modelPriceLabel(peekModelDirectory().get(model));
}

/** Pure-voice preference used for automatic calls and for the order the picker recommends: Seeduplex first, MOSS as the compatible fallback. */
function callPreference(entry: CatalogEntry): number {
  if (entry.unavailableReason !== undefined) return 10;
  if (entry.transport?.driver === "seeduplex") return 0;
  if (entry.transport?.driver === "moss") return 1;
  return 5;
}

/** The models the aggregate really publishes for one operation; empty when the gateway has no channel for it. */
export function aggregateEntries(operation: AiOperation): CatalogEntry[] {
  const capability = OPERATION_CAPABILITY[operation];
  const entry: CapabilityDefault | undefined = ownGatewayBundle()?.capabilities[capability];
  if (!entry) return [];
  const basePrice = priceLabelOf(entry.price);
  const models = entry.tiers?.length
    ? entry.tiers.map((tier) => ({ model: tier.model, label: tier.label || tier.model, priceLabel: priceLabelOf({ ...tier, unit: entry.price?.unit }) ?? basePrice }))
    : [{ model: entry.model, label: entry.model, priceLabel: basePrice }];
  // The gateway lists every callable model; tiers only label the priced defaults. Keep the whole
  // list so Settings can offer more than the first model, and de-duplicate by model id.
  for (const model of entry.models ?? []) {
    if (!models.some((row) => row.model === model)) models.push({ model, label: model, priceLabel: basePrice });
  }
  // Relays the gateway declares but cannot currently sell (for example an ungranted upstream) are left out of
  // `models`. Keep them in the catalogue view with their real route/availability so they are reported as
  // unavailable with a reason instead of vanishing or looking ready.
  for (const model of Object.keys(entry.modelRoutes ?? {})) {
    if (!models.some((row) => row.model === model)) models.push({ model, label: model, priceLabel: basePrice });
  }
  const seen = new Set<string>();
  const rows = models.flatMap(({ model, label, priceLabel }) => {
    if (!model || seen.has(model)) return [];
    seen.add(model);
    // Speech is priced per model: the gateway catalogue's `prices` table (or the model directory) wins over
    // the capability-level default price, so a cheaper/older model never shows the default model's price.
    const catalogModelPrice = operation === "tts" || operation === "asr"
      ? (entry.modelPrices?.[model] ? priceLabelOf(entry.modelPrices[model]!) : undefined)
      : undefined;
    const shownPrice = directoryPriceLabel(model, operation) ?? catalogModelPrice ?? priceLabel;
    const row: CatalogEntry = { id: `mb:${model}`, model, label, baseUrl: entry.baseUrl, ...(shownPrice ? { priceLabel: shownPrice } : {}) };
    if (operation === "call") {
      // Realtime relays are model-level: one gateway capability carries MOSS-Live, Seeduplex and others that must never
      // share a wire protocol. Unsupported or unavailable models stay listed with a reason; only entries without one route.
      const transport = classifyGatewayRealtime({ model: entry.model, protocol: entry.protocol, modelRoutes: entry.modelRoutes }, model);
      return [{
        ...row,
        ...(transport.protocol ? { protocol: transport.protocol } : {}),
        transport,
        ...(transport.executable ? {} : { unavailableReason: transport.reason ?? "当前客户端无法执行该实时线路" }),
      }];
    }
    if (operation === "tts" || operation === "asr") {
      // Each speech adapter speaks exactly one endpoint family; a catalogue entry that declares another is not executable.
      const expected = operation === "tts" ? "openai-speech" : "openai-transcribe";
      if (entry.protocol && entry.protocol !== expected) {
        return [{ ...row, protocol: entry.protocol, unavailableReason: `当前客户端尚不支持该${operation === "tts" ? "语音合成" : "语音识别"}协议（${entry.protocol}）` }];
      }
    }
    return [{ ...row, ...(entry.protocol ? { protocol: entry.protocol } : {}) }];
  });
  // Pure voice: an available Seeduplex relay is the default/recommended line; MOSS stays the compatible fallback.
  // Unavailable or unsupported relays keep their place after the executable ones, each with its own reason.
  return operation === "call" ? rows.sort((a, b) => callPreference(a) - callPreference(b)) : rows;
}

/** The price sentence of one aggregate model for an operation, if the catalogue priced it. */
export function aggregatePriceLabel(operation: AiOperation, model: string): string | undefined {
  return aggregateEntries(operation).find((entry) => entry.model === model)?.priceLabel;
}

/** Voices the aggregate publishes for a speech capability, in catalogue order. When a model is named,
 * its own voice list from the gateway catalogue wins over the capability-level list (Seed TTS and
 * MiniMax ship different voices), so the picker never offers another model's timbre. */
export function aggregateVoices(operation: AiOperation, model?: string): readonly CapabilityVoice[] {
  const capability = OPERATION_CAPABILITY[operation];
  const entry = ownGatewayBundle()?.capabilities[capability];
  if (!entry) return [];
  const asked = typeof model === "string" ? model.trim() : "";
  const perModel = asked ? entry.modelVoices?.[asked] : undefined;
  return perModel?.length ? perModel : entry.voices ?? [];
}

/** One chat model a person configured on their own instance, as the settings screen lists it. */
export interface OwnChatModel {
  /** `own:<instanceId>/<model>`, the id a pinned `ai.caps.chat` choice stores. */
  id: string;
  model: string;
  label: string;
  instanceId: string;
}

/**
 * The chat models a person brought themselves: every enabled API instance that names a model.
 * Pinning one of these keeps that conversation off the gateway, which is what the pin is for.
 */
export function ownChatModels(cfg: AppConfig): OwnChatModel[] {
  const out: OwnChatModel[] = [];
  for (const [instanceId, instance] of Object.entries(cfg.instances ?? {})) {
    if (!instance || instance.enabled === false || instance.hidden === true) continue;
    if (instance.access !== "api") continue;
    const configured = (instance.config ?? {}) as { model?: unknown };
    const model = typeof configured.model === "string" ? configured.model.trim() : "";
    if (!model) continue;
    // Explicitly typed non-chat models (for example a realtime-only voice model) are never chat offerings.
    if (!selfModelRoutesAs({ instanceId, driverKind: instance.driver, access: instance.access }, instance.modelTypes, model, "chat")) continue;
    out.push({ id: `own:${instanceId}/${model}`, model, label: `${instance.displayName?.trim() || instanceId} · ${model}`, instanceId });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** The instance and model a pinned own chat choice names, when that instance may still run it. */
export function pinnedOwnChatSelection(cfg: AppConfig): ModelSelection | null {
  const choice = cfg.ai?.caps?.chat;
  if (choice?.mode !== "fixed" || !choice.modelId?.startsWith("own:")) return null;
  const rest = choice.modelId.slice("own:".length);
  const cut = rest.indexOf("/");
  if (cut <= 0 || cut >= rest.length - 1) return null;
  const instanceId = rest.slice(0, cut);
  const model = rest.slice(cut + 1);
  const instance = cfg.instances?.[instanceId];
  if (!instance || instance.enabled === false || instance.hidden === true) return null;
  const configured = (instance.config ?? {}) as { model?: unknown };
  // The pin names a model this instance no longer offers: fall back rather than send it a stranger.
  if (typeof configured.model === "string" && configured.model.trim() && configured.model.trim() !== model) return null;
  if (!selfModelRoutesAs({ instanceId, driverKind: instance.driver, access: instance.access }, instance.modelTypes, model, "chat")) return null;
  return { instanceId, model };
}

/** A forced chat selection for the bot-level main conversation, or null when force takeover is off. */
export function forcedChatSelection(cfg: AppConfig): ModelSelection | null {
  if (cfg.ai?.takeover !== true || cfg.ai?.forceTakeover !== true) return null;
  if (cfg.ai?.disabled?.includes("chat")) return null;
  // A model pinned to the person's own instance runs there even under forced takeover — and keeps running
  // when the gateway is down, so the pin is checked before the aggregate is required to exist.
  const pinned = pinnedOwnChatSelection(cfg);
  if (pinned) return pinned;
  if (!gatewayCredential(cfg)) return null;
  if (!cfg.instances?.mengbotAccount) return null;
  const entries = aggregateEntries("chat");
  if (!entries.length) return null;
  // Inside forced takeover the person may still choose which aggregate chat model to use.
  const choice = cfg.ai?.caps?.chat;
  const requested = choice?.mode === "fixed" && choice.modelId?.startsWith("mb:")
    ? aiModelName(choice.modelId)
    : (cfg.ai?.assigned?.chat ?? "").replace(/^mb:/, "");
  const entry = requested ? entries.find((item) => item.model === requested) ?? entries[0] : entries[0];
  return { instanceId: "mengbotAccount", model: entry.model };
}

/** How many of the five capabilities the aggregate can currently serve. Zero must turn takeover off. */
export function aggregateUsableCapabilityCount(): number {
  // Only entries this build can actually execute count: a listed-but-unrouted realtime relay or an unsupported speech protocol is not a usable capability.
  return (["image", "video", "call", "tts", "asr", "judge"] as const).filter((operation) => aggregateEntries(operation).some((entry) => entry.unavailableReason === undefined)).length;
}

export function gatewayCredential(cfg: AppConfig): GatewayCredential | null {
  const account = cfg.mengbotAccount;
  if (account?.connected === true && account.token?.trim()) {
    return { baseUrl: (account.baseUrl?.trim() || "https://apikey.mengbot.com.cn/api/v1").replace(/\/+$/, ""), token: account.token.trim() };
  }
  const url = cfg.openaiCompat?.url?.trim();
  const key = cfg.openaiCompat?.key?.trim();
  if (url && key && isOurGateway(url)) return { baseUrl: url.replace(/\/+$/, ""), token: key };
  return null;
}

function ttsProvider(cfg: AppConfig): string {
  return ttsProviderFromConfig(cfg);
}

function ttsModel(cfg: AppConfig): string {
  return ttsOwnModel(cfg);
}

function ttsAvailable(cfg: AppConfig): boolean {
  const provider = ttsProviderFromConfig(cfg);
  return provider === "system" ? localSystemSpeechAvailable() : ttsCredentialAvailable(cfg, provider);
}

function asrProvider(cfg: AppConfig): string {
  return transcriptionProvider(cfg);
}

function asrModel(cfg: AppConfig): string {
  const provider = asrProvider(cfg);
  if (provider === "deepseek") return "deepseek-asr";
  if (provider === "moss") return "moss-transcribe-1.0";
  return cfg.transcribe?.model?.trim() || "openai-transcribe";
}

function asrAvailable(cfg: AppConfig): boolean {
  const provider = asrProvider(cfg);
  if (provider === "deepseek") return Boolean(cfg.deepseek?.key);
  if (provider === "moss") return Boolean(cfg.tts?.mossKey);
  return Boolean(cfg.transcribe?.baseUrl?.trim() && cfg.transcribe?.key?.trim());
}

function liveProviderId(cfg: AppConfig): string {
  return cfg.live?.provider && cfg.live.provider !== "azure" ? String(cfg.live.provider) : "openai";
}

function liveModel(cfg: AppConfig): string {
  const provider = liveProviderId(cfg);
  if (provider === "volcengine") return "1.2.6.1";
  if (provider === "mengbot") return cfg.live?.liveModel?.trim() || "mengbot-realtime";
  if (provider !== "openai") return cfg.live?.liveModel?.trim() || provider;
  return cfg.live?.provider === "azure" ? (cfg.live.azureDeployment?.trim() || "gpt-live-1") : "gpt-live-1";
}

function liveAvailable(cfg: AppConfig): boolean {
  if (cfg.live?.provider === "volcengine") return Boolean(usableLiveKey(cfg.live));
  if (cfg.live?.provider === "azure") return Boolean(cfg.live.key && cfg.live.azureEndpoint);
  if (cfg.live?.provider && cfg.live.provider !== "openai") return Boolean(cfg.live.key);
  return Boolean(cfg.live?.key || cfg.openai?.key);
}

function deciderProviderId(cfg: AppConfig): string {
  if (cfg.decider?.provider === "openrouter" && cfg.decider.openrouterKey?.trim()) return "openrouter";
  if (cfg.decider?.workersAiToken?.trim() && cfg.decider?.workersAiAccountId?.trim()) return "workersai";
  if (cfg.decider?.key?.trim()) return "jev";
  return "";
}

function deciderModelId(cfg: AppConfig): string {
  const provider = deciderProviderId(cfg);
  if (provider === "openrouter") return cfg.decider?.openrouterModel?.trim() || "openrouter-default";
  if (provider === "workersai") return "workersai";
  if (provider === "jev") return "jev";
  return "";
}

/** Own models the existing adapters can actually run, in the order the configuration names them. */
export function ownEntries(operation: AiOperation, cfg: AppConfig): OwnEntry[] {
  if (operation === "chat") return [];
  const out: OwnEntry[] = [];
  if (operation === "image") {
    const provider = cfg.imageGen?.provider ?? "openai";
    const custom = provider === "custom" && Boolean(cfg.imageGen?.customUrl?.trim() && cfg.imageGen?.customModel?.trim());
    if (custom) out.push({ id: `own:${cfg.imageGen!.customModel!.trim()}`, model: cfg.imageGen!.customModel!.trim(), label: cfg.imageGen!.customModel!.trim(), provider: "custom", available: Boolean(cfg.imageGen?.customApiKey?.trim() || cfg.imageGen?.customUrl?.trim()) });
    if (provider === "openai" || provider === undefined) out.push({ id: "own:gpt-image-2", model: "gpt-image-2", label: "GPT Image 2", provider: "openai", available: Boolean(cfg.imageGen?.key?.trim()) });
    if (provider === "xai") out.push({ id: "own:grok-imagine-image-2.0", model: "grok-imagine-image-2.0", label: "Grok Imagine 2.0", provider: "xai", available: Boolean(cfg.xai?.key?.trim()) });
  }
  if (operation === "video" && cfg.videoGen?.model?.trim()) {
    out.push({ id: `own:${cfg.videoGen.model.trim()}`, model: cfg.videoGen.model.trim(), label: cfg.videoGen.model.trim(), provider: "video", available: Boolean(cfg.videoGen.baseUrl?.trim()) });
  }
  if (operation === "tts") {
    const model = ttsModel(cfg);
    out.push({ id: `own:${model}`, model, label: model, provider: ttsProvider(cfg), available: ttsAvailable(cfg) });
  }
  if (operation === "asr") {
    const model = asrModel(cfg);
    out.push({ id: `own:${model}`, model, label: model, provider: asrProvider(cfg), available: asrAvailable(cfg) });
  }
  if (operation === "call") {
    const provider = liveProviderId(cfg);
    out.push({ id: `own:${provider === "openai" ? "gpt-realtime" : provider}`, model: liveModel(cfg), label: liveModel(cfg), provider, available: liveAvailable(cfg) });
  }
  if (operation === "judge") {
    const provider = deciderProviderId(cfg);
    if (provider) {
      const model = deciderModelId(cfg);
      out.push({ id: `own:${model}`, model, label: model, provider, available: true });
    }
  }
  return out;
}

function ownById(operation: AiOperation, id: string, cfg: AppConfig): OwnEntry | undefined {
  const name = aiModelName(id);
  const entries = ownEntries(operation, cfg);
  const exact = entries.find((entry) => entry.id === id || entry.model === name || entry.provider === name);
  if (exact) return exact;
  if (operation === "tts" || operation === "asr") {
    // A self-configured adapter pinned from Settings can differ from the legacy `tts.provider`/`transcribe.provider`.
    // Resolve it against every known adapter with its own credentials; never bind another provider's key.
    const adapters = operation === "tts" ? ttsOwnAdapters(cfg) : asrOwnAdapters(cfg);
    const aliasProvider = operation === "tts" ? (name === "moss-tts" ? "moss" : "")
      : name === "openai-transcribe" ? "openai-compatible" : name === "moss-transcribe" ? "moss" : name === "deepseek-asr" ? "deepseek" : "";
    const adapter = adapters.find((entry) => entry.id === id || entry.model === name || entry.provider === name || (aliasProvider !== "" && entry.provider === aliasProvider));
    if (adapter) return { id: adapter.id, model: adapter.model, label: adapter.label, provider: adapter.provider, available: adapter.available };
    return undefined;
  }
  // Older/migrated pins name the adapter rather than the concrete model: `own:moss-tts` and
  // `own:openai-transcribe` still select that configured adapter, they do not become not-wired.
  return undefined;
}

const HISTORY_LIMIT = 50;
const HISTORY_TTL_MS = 24 * 60 * 60_000;
export interface AiSelectionRecord {
  at: number;
  capability: AiCapabilityId;
  operation: AiOperation;
  source: "mb" | "own" | "none";
  model: string;
  reason: AiReasonCode;
  fallbackFrom?: string;
}
const history: AiSelectionRecord[] = [];

function remember(record: AiSelectionRecord): void {
  const cutoff = Date.now() - HISTORY_TTL_MS;
  while (history.length && (history[0]!.at < cutoff || history.length >= HISTORY_LIMIT)) history.shift();
  history.push(record);
}

/** Recent choices and fallbacks, newest first; the settings page shows the first three. */
export function recentAiSelections(limit = 3): AiSelectionRecord[] {
  const cutoff = Date.now() - HISTORY_TTL_MS;
  return history.filter((entry) => entry.at >= cutoff).slice(-limit).reverse();
}

function fail(capability: AiCapabilityId, operation: AiOperation, code: AiResolveFailure["code"], reason: AiReasonCode, modelId?: string): AiResolveFailure {
  remember({ at: Date.now(), capability, operation, source: "none", model: modelId ?? "", reason });
  return { ok: false, capability, operation, code, reason, ...(modelId ? { modelId } : {}) };
}

function mbResolution(capability: AiCapabilityId, operation: AiOperation, entry: CatalogEntry, cfg: AppConfig, reason: AiReasonCode, fallback?: ResolvedAiModel["fallback"]): AiResolution {
  const gateway = gatewayCredential(cfg);
  if (!gateway) return fail(capability, operation, "unavailable", "no-gateway", entry.id);
  remember({ at: Date.now(), capability, operation, source: "mb", model: entry.model, reason });
  return {
    ok: true, capability, operation, source: "mb", model: entry.model, label: entry.label, reason, gateway,
    ...(entry.protocol ? { protocol: entry.protocol } : {}),
    ...(entry.transport?.path ? { relayPath: entry.transport.path } : {}),
    ...(entry.transport?.wireModel ? { wireModel: entry.transport.wireModel } : {}),
    ...(fallback ? { fallback } : {}),
  };
}

function ownResolution(capability: AiCapabilityId, operation: AiOperation, entry: OwnEntry, reason: AiReasonCode, fallback?: { from: string; to: string; reason: AiReasonCode }): AiResolution {
  if (!entry.available) return fail(capability, operation, "unavailable", "fixed-unavailable", entry.id);
  remember({ at: Date.now(), capability, operation, source: "own", model: entry.model, reason, ...(fallback ? { fallbackFrom: fallback.from } : {}) });
  return { ok: true, capability, operation, source: "own", model: entry.model, label: entry.label, reason, provider: entry.provider, ...(fallback ? { fallback } : {}) };
}

/**
 * A pinned aggregate realtime model that cannot run: absent from the catalogue or speaking a protocol this build
 * has no driver for is `not-wired`; a supported protocol whose gateway route is declared unavailable is
 * `fixed-unavailable`. Either way it never silently becomes another model or another protocol.
 */
function fixedCallFailure(capability: AiCapabilityId, operation: AiOperation, fixedId: string, name: string, allMb: readonly CatalogEntry[]): AiResolveFailure {
  const catalog = allMb.find((entry) => entry.model === name);
  if (!catalog) return fail(capability, operation, "not-wired", "not-wired", fixedId);
  const transport = catalog.transport;
  if (!transport?.driver) return fail(capability, operation, "not-wired", "not-wired", fixedId);
  if (!transport.available) return fail(capability, operation, "unavailable", "fixed-unavailable", fixedId);
  return fail(capability, operation, "not-wired", "not-wired", fixedId);
}

/** True when a legacy voice pin structurally names an ASR model; all other legacy pins keep the TTS meaning. */
export function legacyVoiceSlotForConfig(fixedId: string, cfg: AppConfig): AiSpeechCapabilityId {
  return fixedSpeechOperation(fixedId, cfg) === "asr" ? "asr" : "tts";
}

/** The single decision every call site uses. Fixed wins; automatic never silently falls back. Historical `voice` stays
 * accepted: it is normalized to the independent tts/asr slots using the real catalogue/adapter classifier. */
export function resolveAiModel(cfg: AppConfig, requested: AiStoredCapabilityId, requestedOperation?: AiOperation): AiResolution {
  let capability: AiCapabilityId;
  let operation: AiOperation;
  if (requested === "voice") {
    operation = requestedOperation ?? "tts";
    capability = operation === "asr" ? "asr" : "tts";
  } else {
    capability = requested;
    operation = requestedOperation ?? requested as AiOperation;
  }
  // New tts/asr slots are authoritative; stored legacy voice only fills whichever speech slot was not explicitly set.
  const ai = canonicalAiSettings(cfg.ai, { classifyLegacyVoice: (modelId) => legacyVoiceSlotForConfig(modelId, cfg) }) ?? cfg.ai;
  const choice: AiCapabilityChoice | undefined = ai?.caps?.[capability];
  const fixedId = choice?.mode === "fixed" ? choice.modelId : undefined;
  // Unknown legacy pins kept the historical permissive TTS meaning; only an explicit new tts/asr slot is strict.
  const rawLegacyVoice = cfg.ai?.caps?.["voice"];
  const legacyVoiceOrigin = (capability === "tts" || capability === "asr") && cfg.ai?.caps?.[capability] === undefined
    && rawLegacyVoice?.mode === "fixed" && Boolean(fixedId) && rawLegacyVoice.modelId === fixedId;
  const own = ownEntries(operation, cfg);
  const allMb = aggregateEntries(operation);
  // Only entries this build can actually execute take part in automatic selection, forced takeover and fallbacks.
  const mb = allMb.filter((entry) => entry.unavailableReason === undefined);
  const fallbackOrder = ai?.takeover === true;
  const forced = fallbackOrder && ai?.forceTakeover === true && !ai?.disabled?.includes(capability);
  // An explicit local system voice is never a cloud capability, on any platform and even under force takeover.
  if (capability === "tts" && operation === "tts" && !fixedId && ttsProvider(cfg) === "system") {
    const systemEntry = own.find((entry) => entry.provider === "system");
    if (systemEntry && localSystemSpeechAvailable()) return ownResolution(capability, operation, systemEntry, "own-auto");
    return fail(capability, operation, "unavailable", "local-unavailable");
  }
  // Explicitly pinned own speech (either new slot, or a legacy pin normalized into it) is the user's choice, not an
  // automatic fallback: it survives force takeover. Chat/image/video/call and automatic speech keep existing behaviour.
  const pinnedOwnSpeech = (capability === "tts" || capability === "asr") && fixedId?.startsWith("own:") === true;
  // Camera mode is an explicit per-call choice: only an available, executable SeedRealtime relay may run it. It never
  // falls back to Seeduplex/MOSS audio-only (that would bill voice while pretending to show camera), and it never
  // overrides an explicit audio-only pin. cameraMode defaults off, so pure-voice selection above is unchanged.
  if (capability === "call" && (cfg as AppConfig).live?.cameraMode === true && !ai?.disabled?.includes("call")) {
    const cameraRelay = allMb.find((entry) => entry.transport?.driver === "seed-realtime");
    if (fixedId) {
      const fixedName = aiModelName(fixedId);
      const fixedCamera = aiModelSource(fixedId) === "mengbot" ? allMb.find((entry) => entry.model === fixedName && entry.transport?.driver === "seed-realtime") : undefined;
      if (!fixedCamera) return fail(capability, operation, "unavailable", "fixed-unavailable", fixedId);
      if (fixedCamera.unavailableReason !== undefined) return fixedCallFailure(capability, operation, fixedId, fixedName, allMb);
      if (!gatewayCredential(cfg)) return fail(capability, operation, "unavailable", "no-gateway", fixedId);
      return mbResolution(capability, operation, fixedCamera, cfg, "fixed");
    }
    if (!cameraRelay) return fail(capability, operation, "not-wired", "not-wired");
    if (cameraRelay.unavailableReason !== undefined) return fail(capability, operation, "unavailable", "fixed-unavailable", cameraRelay.id);
    if (!gatewayCredential(cfg)) return fail(capability, operation, "unavailable", "no-gateway", cameraRelay.id);
    return mbResolution(capability, operation, cameraRelay, cfg, "takeover-mengbot");
  }
  // Explicit force takeover: except for a speech operation explicitly pinned to own:* (above), fixed own
  // choices do not survive when the aggregate really has this capability. An assigned mb: model is kept.
  if (forced && !pinnedOwnSpeech && mb[0] && gatewayCredential(cfg)) {
    const assignedId = ai?.assigned?.[capability];
    const assigned = assignedId?.startsWith("mb:") ? mb.find((entry) => entry.model === aiModelName(assignedId)) : undefined;
    const fixedMb = fixedId?.startsWith("mb:") ? mb.find((entry) => entry.model === aiModelName(fixedId)) : undefined;
    // Forced takeover must not turn an explicitly pinned new speech slot into a silent substitution. A cross-slot or
    // unknown mb model fails clearly just like the non-forced branch; only historical legacy voice keeps its old
    // permissive fallback semantics.
    if ((capability === "tts" || capability === "asr") && fixedId?.startsWith("mb:") && !fixedMb && !legacyVoiceOrigin) {
      return fail(capability, operation, "not-wired", "not-wired", fixedId);
    }
    // A pinned aggregate realtime model the client cannot drive is never silently replaced by another relay/protocol.
    if (capability === "call" && fixedId?.startsWith("mb:") && !fixedMb) {
      return fixedCallFailure(capability, operation, fixedId, aiModelName(fixedId), allMb);
    }
    return mbResolution(capability, operation, fixedMb ?? assigned ?? mb[0], cfg, "takeover-mengbot");
  }

  if (fixedId) {
    if (aiModelSource(fixedId) === "mengbot") {
      const name = aiModelName(fixedId);
      const catalog = allMb.find((entry) => entry.model === name);
      // A pinned realtime model runs only when the catalogue declares a route this build can speak and the gateway says it is available.
      if (capability === "call") {
        if (!catalog || catalog.unavailableReason !== undefined) return fixedCallFailure(capability, operation, fixedId, name, allMb);
        return mbResolution(capability, operation, catalog, cfg, "fixed");
      }
      // A new speech slot only executes models its operation really publishes. Never guess a cross-operation model.
      if (!catalog && (capability === "tts" || capability === "asr") && !legacyVoiceOrigin) return fail(capability, operation, "not-wired", "not-wired", fixedId);
      // A published speech model whose declared protocol no existing adapter speaks is not wired either.
      if (catalog?.unavailableReason && (capability === "tts" || capability === "asr") && !legacyVoiceOrigin) return fail(capability, operation, "not-wired", "not-wired", fixedId);
      if (!catalog) return mbResolution(capability, operation, { id: fixedId, model: name, label: name, baseUrl: "" }, cfg, "fixed");
      return mbResolution(capability, operation, catalog, cfg, "fixed");
    }
    const entry = ownById(operation, fixedId, cfg);
    if (!entry) return fail(capability, operation, "not-wired", "not-wired", fixedId);
    return ownResolution(capability, operation, entry, "fixed");
  }

  // Speech: explicit self-configuration wins, the connected aggregate is only the default fallback.
  // A usable legacy provider (fish/elevenlabs/gemini/MOSS/DeepSeek/Chatterbox, or transcribe config) is
  // an explicit own choice and beats both automatic aggregate priority and a non-forced takeover.
  if (capability === "tts" || capability === "asr") {
    const explicitLegacyOwn = legacySpeechOwnAvailable(cfg, operation === "asr" ? "asr" : "tts");
    if (explicitLegacyOwn) {
      const ownEntry = own.find((entry) => entry.available);
      // Only pre-empt an aggregate that could otherwise win; with no connected aggregate/catalogue fall through to the
      // original own/fallback logic unchanged (own-auto, or takeover-fallback with its recorded fallback when takeover is on).
      if (ownEntry && mb[0] && gatewayCredential(cfg)) return ownResolution(capability, operation, ownEntry, "own-auto");
    }
    // Only with no explicit self-configuration does automatic speech prefer the connected aggregate's own channel.
    if (!fixedId && mb[0] && gatewayCredential(cfg) && !ai?.disabled?.includes(capability)) {
      return mbResolution(capability, operation, mb[0], cfg, "takeover-mengbot");
    }
  }

  if (fallbackOrder) {
    const preferred = mb[0];
    if (preferred) {
      if (gatewayCredential(cfg)) return mbResolution(capability, operation, preferred, cfg, "takeover-mengbot");
      const ownEntry = own[0];
      if (ownEntry?.available) {
        return ownResolution(capability, operation, ownEntry, "takeover-fallback", {
          from: preferred.label, to: ownEntry.label, reason: "no-gateway",
        });
      }
      return fail(capability, operation, "unavailable", "no-gateway");
    }
    const ownEntry = own.find((entry) => entry.available);
    if (ownEntry) {
      return ownResolution(capability, operation, ownEntry, "takeover-fallback", {
        from: "MengBot aggregate", to: ownEntry.label, reason: "no-model",
      });
    }
    return fail(capability, operation, "no-model", "no-model");
  }

  // Realtime is its own gateway capability, not chat takeover: when MengBot publishes an executable call relay and
  // the account is connected, a call uses it even while chat takeover is off. A fixed call model was handled above.
  if (capability === "call" && !ai?.disabled?.includes("call") && gatewayCredential(cfg)) {
    // `mb` is already limited to executable relays, in catalogue order (the gateway's default relay first).
    const preferredCall = mb[0];
    if (preferredCall) return mbResolution(capability, operation, preferredCall, cfg, "takeover-mengbot");
  }
  const ownEntry = own.find((entry) => entry.available);
  if (ownEntry) return ownResolution(capability, operation, ownEntry, "own-auto");
  return fail(capability, operation, "no-model", "no-model");
}

const SPEECH_ASR_HINT = /asr|transcrib|whisper|sensevoice|paraformer|funasr|(^|[-_./])stt($|[-_./])|speech[-_./]?to[-_./]?text/i;
const SPEECH_TTS_HINT = /tts|speech|voice|elevenlabs|fish|gemini|chatterbox|xai|cosyvoice|audio/i;

/**
 * Which speech operation(s) one fixed voice model controls. `mb:` pins are classified by the live
 * aggregate catalogue first (the same list the picker showed), then by unambiguous family words.
 * `own:` pins name an adapter/model: ASR adapters never speak and TTS adapters never transcribe.
 * An unknown model keeps the historical TTS meaning so existing pins do not silently move.
 */
export function fixedSpeechOperation(fixedId: string, cfg: AppConfig): "tts" | "asr" | "both" {
  const name = aiModelName(fixedId).toLowerCase();
  if (aiModelSource(fixedId) === "mengbot") {
    const listsTts = aggregateEntries("tts").some((entry) => entry.model.toLowerCase() === name);
    const listsAsr = aggregateEntries("asr").some((entry) => entry.model.toLowerCase() === name);
    if (listsTts || listsAsr) return listsTts && listsAsr ? "both" : listsTts ? "tts" : "asr";
    return SPEECH_ASR_HINT.test(name) ? "asr" : "tts";
  }
  if (SPEECH_ASR_HINT.test(name)) return "asr";
  if (SPEECH_TTS_HINT.test(name)) return "tts";
  const speaks = Boolean(ownById("tts", fixedId, cfg));
  const transcribes = Boolean(ownById("asr", fixedId, cfg));
  if (speaks && transcribes) return "both";
  if (transcribes) return "asr";
  return "tts";
}

/** True when the canonical slot for this speech operation is explicitly fixed (legacy voice is classified once). */
export function fixedAppliesTo(operation: AiOperation, cfg: AppConfig): boolean {
  if (operation !== "tts" && operation !== "asr") return false;
  const ai = canonicalAiSettings(cfg.ai, { classifyLegacyVoice: (modelId) => legacyVoiceSlotForConfig(modelId, cfg) });
  const choice = ai?.caps?.[operation];
  return choice?.mode === "fixed" && Boolean(choice.modelId);
}

export function settingCapabilityFor(operation: AiOperation): AiCapabilityId {
  return SETTING_CAPABILITY[operation];
}
