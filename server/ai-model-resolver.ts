// The one server-side answer to "which model actually runs this capability?".
//
// The settings screen picks a source and, optionally, a fixed model. Every real call site reads
// this resolver instead of the old `imageGen` / `videoGen` / `tts` / `live` / `decider` field
// directly, so a fixed model changes the request and a takeover really changes routing.
import type { AppConfig } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { isOurGateway } from "./gateway-account.ts";
import { defaultBundleSource, type BundleSource } from "./model-catalog/bundles-remote.ts";
import { VENDOR_BUNDLES, type Capability, type CapabilityDefault, type VendorBundle } from "./model-catalog/capability-bundles.ts";
import type { AiCapabilityId, AiCapabilityChoice } from "../shared/ai-settings.ts";
import { aiModelName, aiModelSource } from "../shared/ai-settings.ts";
import { transcriptionProvider } from "./transcribe-choice.ts";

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
  | "plan-off";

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

interface CatalogEntry {
  id: string;
  model: string;
  label: string;
  baseUrl: string;
  protocol?: string;
  priceLabel?: string;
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
  chat: "chat", image: "image", video: "video", call: "call", tts: "voice", asr: "voice", judge: "judge",
};

const MB_VENDOR = "mengbot";

/** The last catalogue answer, kept once so a synchronous call site (a Live call's settings read) can use it. */
let catalogSnapshot: readonly VendorBundle[] = VENDOR_BUNDLES;
let catalogOrigin: "aggregate" | "static" = "static";
let warming: Promise<readonly VendorBundle[]> | null = null;

export function aiCatalogSnapshot(): { bundles: readonly VendorBundle[]; origin: "aggregate" | "static" } {
  return { bundles: catalogSnapshot, origin: catalogOrigin };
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
  const seen = new Set<string>();
  return models.flatMap(({ model, label, priceLabel }) => {
    if (!model || seen.has(model)) return [];
    seen.add(model);
    return [{ id: `mb:${model}`, model, label, baseUrl: entry.baseUrl, ...(entry.protocol ? { protocol: entry.protocol } : {}), ...(priceLabel ? { priceLabel } : {}) }];
  });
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
  return (["image", "video", "call", "voice", "judge"] as const).filter((capability) => {
    const operation: AiOperation = capability === "call" ? "call" : capability === "voice" ? "tts" : capability === "judge" ? "judge" : capability;
    return aggregateEntries(operation).length > 0;
  }).length;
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
  const provider = cfg.tts?.provider;
  return provider === "gemini" || provider === "xai" || provider === "fish" || provider === "system" || provider === "chatterbox" || provider === "moss" || provider === "deepseek" ? provider : "elevenlabs";
}

function ttsModel(cfg: AppConfig): string {
  const provider = ttsProvider(cfg);
  if (provider === "gemini") return cfg.tts?.model?.trim() || "gemini-tts";
  if (provider === "moss") return cfg.tts?.model?.trim() || "moss-tts-1.5-flash";
  if (provider === "deepseek") return "deepseek-tts";
  if (provider === "chatterbox") return cfg.tts?.model?.trim() || "chatterbox";
  return {
    elevenlabs: "elevenlabs", fish: "fish-audio", xai: "xai-tts", system: "system-voice",
  }[provider] ?? provider;
}

function ttsAvailable(cfg: AppConfig): boolean {
  const provider = ttsProvider(cfg);
  if (provider === "gemini") return Boolean(cfg.tts?.geminiKey);
  if (provider === "xai") return Boolean(cfg.xai?.key);
  if (provider === "system") return true;
  if (provider === "chatterbox") return Boolean(cfg.tts?.baseUrl?.trim());
  if (provider === "fish") return Boolean(cfg.tts?.fishKey);
  if (provider === "moss") return Boolean(cfg.tts?.mossKey);
  if (provider === "deepseek") return Boolean(cfg.deepseek?.key);
  return Boolean(cfg.tts?.key);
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
  if (provider === "mengbot") return cfg.live?.liveModel?.trim() || "mengbot-realtime";
  if (provider !== "openai") return cfg.live?.liveModel?.trim() || provider;
  return cfg.live?.provider === "azure" ? (cfg.live.azureDeployment?.trim() || "gpt-live-1") : "gpt-live-1";
}

function liveAvailable(cfg: AppConfig): boolean {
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
  return ownEntries(operation, cfg).find((entry) => entry.id === id || entry.model === name || entry.provider === name);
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
  return { ok: true, capability, operation, source: "mb", model: entry.model, label: entry.label, reason, gateway, ...(entry.protocol ? { protocol: entry.protocol } : {}), ...(fallback ? { fallback } : {}) };
}

function ownResolution(capability: AiCapabilityId, operation: AiOperation, entry: OwnEntry, reason: AiReasonCode, fallback?: { from: string; to: string; reason: AiReasonCode }): AiResolution {
  if (!entry.available) return fail(capability, operation, "unavailable", "fixed-unavailable", entry.id);
  remember({ at: Date.now(), capability, operation, source: "own", model: entry.model, reason, ...(fallback ? { fallbackFrom: fallback.from } : {}) });
  return { ok: true, capability, operation, source: "own", model: entry.model, label: entry.label, reason, provider: entry.provider, ...(fallback ? { fallback } : {}) };
}

/** The single decision the five call sites use. Fixed wins; automatic never silently falls back. */
export function resolveAiModel(cfg: AppConfig, capability: AiCapabilityId, operation: AiOperation = capability === "voice" ? "tts" : capability as AiOperation): AiResolution {
  const choice: AiCapabilityChoice | undefined = cfg.ai?.caps?.[capability];
  const fixedId = choice?.mode === "fixed" ? choice.modelId : undefined;
  const own = ownEntries(operation, cfg);
  const mb = aggregateEntries(operation);
  const fallbackOrder = cfg.ai?.takeover === true;
  const forced = fallbackOrder && cfg.ai?.forceTakeover === true && !cfg.ai?.disabled?.includes(capability);
  // Explicit force takeover: fixed own choices do not survive when the aggregate really has this
  // capability. An assigned aggregate model (mb:) is the one-time assignment and is kept.
  if (forced && mb[0] && gatewayCredential(cfg)) {
    const assignedId = cfg.ai?.assigned?.[capability];
    const assigned = assignedId?.startsWith("mb:") ? mb.find((entry) => entry.model === aiModelName(assignedId)) : undefined;
    const fixedMb = fixedId?.startsWith("mb:") ? mb.find((entry) => entry.model === aiModelName(fixedId)) : undefined;
    return mbResolution(capability, operation, fixedMb ?? assigned ?? mb[0], cfg, "takeover-mengbot");
  }

  // A fixed speech model applies only to the operation it supports: a TTS pick never transcribes.
  if (capability === "voice" && fixedId && !fixedAppliesTo(operation, cfg)) {
    const ownAuto = own.find((entry) => entry.available);
    if (ownAuto && !fallbackOrder) return ownResolution(capability, operation, ownAuto, "own-auto");
    if (fallbackOrder) {
      const mbAuto = mb[0];
      if (mbAuto && gatewayCredential(cfg)) return mbResolution(capability, operation, mbAuto, cfg, "takeover-mengbot");
    }
    return ownAuto ? ownResolution(capability, operation, ownAuto, "takeover-fallback") : fail(capability, operation, "no-model", "no-model");
  }

  if (fixedId) {
    if (aiModelSource(fixedId) === "mengbot") {
      const name = aiModelName(fixedId);
      const catalog = mb.find((entry) => entry.model === name) ?? { id: fixedId, model: name, label: name, baseUrl: "" };
      return mbResolution(capability, operation, catalog, cfg, "fixed");
    }
    const entry = ownById(operation, fixedId, cfg);
    if (!entry) return fail(capability, operation, "not-wired", "not-wired", fixedId);
    return ownResolution(capability, operation, entry, "fixed");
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

  // Realtime is its own gateway capability, not chat takeover: when MengBot publishes an openai-ws call channel and
  // the account is connected, a call uses it even while chat takeover is off. A fixed call model was handled above.
  if (capability === "call" && !cfg.ai?.disabled?.includes("call") && gatewayCredential(cfg)) {
    const preferredCall = mb.find((entry) => entry.protocol === "openai-ws") ?? mb[0];
    if (preferredCall) return mbResolution(capability, operation, preferredCall, cfg, "takeover-mengbot");
  }
  const ownEntry = own.find((entry) => entry.available);
  if (ownEntry) return ownResolution(capability, operation, ownEntry, "own-auto");
  return fail(capability, operation, "no-model", "no-model");
}

/** True when a fixed voice choice applies to this operation. A TTS-only model never transcribes. */
export function fixedAppliesTo(operation: AiOperation, cfg: AppConfig): boolean {
  const choice = cfg.ai?.caps?.voice;
  if (choice?.mode !== "fixed" || !choice.modelId) return false;
  const id = choice.modelId.toLowerCase();
  if (operation === "tts") return !/asr|transcribe/.test(id);
  return /asr|transcribe/.test(id);
}

export function settingCapabilityFor(operation: AiOperation): AiCapabilityId {
  return SETTING_CAPABILITY[operation];
}
