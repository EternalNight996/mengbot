import type { LiveActiveVoice, LiveKeySource, LiveSettings } from "../../shared/wire.ts";
import { liveCallFollowUp, type LiveUseCaseView } from "../../shared/live-call-wire.ts";
import { liveTrackVoices, liveVoiceTrackFor } from "../../shared/live-role.ts";
import { saveConfig, syncCredentialEnv, type AppConfig } from "../config.ts";
import { azureLiveEndpoint, LIVE_NEEDS_AZURE, LIVE_NEEDS_KEY, openAiLiveEndpoint, type LiveEndpoint } from "./live-call.ts";
import { liveDomesticNeedsKey, liveSavePatch, usableLiveKey, type LiveConfig as LiveConfigSection } from "./live-config.ts";
import { domesticLiveProvider, isDomesticLiveProvider, type DomesticLiveProviderId } from "../../shared/live-providers.ts";
import { seeduplexVoice } from "./live-seeduplex.ts";
import { GATEWAY_SEED_REALTIME_MODEL, gatewayRelayUrl, gatewayRealtimeDriver } from "./gateway-realtime.ts";
import type { DomesticGatewayTransport } from "./live-domestic.ts";
import type { LiveCameraCapability } from "../../shared/live-call-wire.ts";
import { aggregateEntries, aggregateUseCases, gatewayCredential, resolveAiModel } from "../ai-model-resolver.ts";
import { availableSelfModelTypes, configuredBaseOfferedModelIds, declaredSelfModelType } from "../self-model-types.ts";
import { resolveActionBrain } from "./action-brain.ts";

export const LIVE_IDLE_MINUTES_DEFAULT = 5;

type LiveConfig = Pick<AppConfig, "live" | "openai">;

/**
 * Per-call view of the saved config for a manual Camera/Desktop request: the aggregate SeedRealtime route becomes
 * selectable and the AV session declares video, without persisting anything or changing the saved provider/pin later.
 * Pure-voice requests and every new normal call keep using the untouched saved configuration.
 */
export function liveConfigForManualVideo(cfg: AppConfig, manualVideo?: "camera" | "desktop" | null): AppConfig {
  if (manualVideo !== "camera" && manualVideo !== "desktop") return cfg;
  return {
    ...cfg,
    ai: { ...cfg.ai, caps: { ...cfg.ai?.caps, call: { mode: "auto" } } },
    live: { ...cfg.live, cameraMode: true },
  } as AppConfig;
}

/** A call the person pinned to one of their own API instances: where to dial, with what, on which model. */
export interface PinnedCallTarget {
  instanceId: string;
  /** The instance's API root, as typed (a trailing /v1 is kept, one /v1 is added when missing). */
  baseUrl: string;
  key: string;
  model: string;
}

/** The instance's root as an OpenAI-style API base: `https://host/v1`. */
function apiBaseOf(root: string): string {
  const trimmed = root.replace(/\/+$/, "");
  return /\/v1$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

/**
 * Where a pinned own call model dials, or null when this build cannot dial it.
 *
 * The pin is `own:<instanceId>/<model>` in `ai.caps.call`, the same shape chat uses. The key is the
 * instance's own: the stored one, else whatever its `apiKeyEnv` names in the environment — this function
 * never reads a credentials file, so a key that is not in either place means "not configured".
 */
type PinnedLiveModels = (instanceId: string) => readonly string[] | undefined;
let pinnedLiveModels: PinnedLiveModels | null = null;

/** Runtime registration: ids the live registry currently offers for an instance, or undefined when it is not loaded. */
export function setPinnedLiveModelCatalog(resolver: PinnedLiveModels | null): void {
  pinnedLiveModels = resolver;
}

export function pinnedCallTarget(cfg: AppConfig, env: NodeJS.ProcessEnv = process.env): PinnedCallTarget | null {
  const choice = cfg.ai?.caps?.call;
  if (choice?.mode !== "fixed" || !choice.modelId?.startsWith("own:")) return null;
  const rest = choice.modelId.slice("own:".length);
  const cut = rest.indexOf("/");
  if (cut <= 0 || cut >= rest.length - 1) return null;
  const instanceId = rest.slice(0, cut);
  const model = rest.slice(cut + 1);
  const instance = cfg.instances?.[instanceId];
  if (!instance || instance.enabled === false || instance.hidden === true) return null;
  // Legacy pins saved before modelTypes existed keep working unchanged (no map at all). Once an instance carries typed
  // overrides, realtime is only executable through an OpenAI-compatible API instance the pinned-call transport can dial
  // and the pinned model must explicitly be `realtime`: explicit `chat` or an absent key (adapter chat default) never
  // becomes a call.
  if (instance.modelTypes !== undefined) {
    if (!availableSelfModelTypes({ instanceId, driverKind: instance.driver, access: instance.access }).includes("realtime")) return null;
    if (declaredSelfModelType(instance.modelTypes, model) !== "realtime") return null;
    // Typed realtime must still be a model this instance currently offers and has not switched off. Configured offers
    // (default/fixed lists/extras) stand on their own; a registry-discovered model persisted as typedModels must still be
    // present in the live catalog when the runtime can see it. Removed/refreshed-away models stop dialing immediately.
    const baseKnown = configuredBaseOfferedModelIds(instance).has(model);
    const snapshotKnown = Boolean(instance.typedModels?.some((id) => id.trim() === model));
    if (!baseKnown) {
      if (!snapshotKnown) return null;
      const live = pinnedLiveModels?.(instanceId);
      if (live && !live.some((id) => id.trim() === model)) return null;
    }
    if (instance.disabledModels?.includes(model)) return null;
  }
  const conf = (instance.config ?? {}) as { url?: unknown; baseUrl?: unknown; key?: unknown; apiKeyEnv?: unknown };
  const root = [conf.url, conf.baseUrl].find((value): value is string => typeof value === "string" && value.trim() !== "");
  if (!root) return null;
  const stored = typeof conf.key === "string" ? conf.key.trim() : "";
  const named = typeof conf.apiKeyEnv === "string" && conf.apiKeyEnv.trim() ? (env[conf.apiKeyEnv.trim()] ?? "").trim() : "";
  const key = stored || named;
  if (!key) return null;
  return { instanceId, baseUrl: apiBaseOf(root.trim()), key, model };
}

/** A saved Live key goes only to the provider and host it was saved for (`usableLiveKey`), and the OpenAI API key only ever to OpenAI. */
export function liveCallKey(cfg: LiveConfig): { key: string; source: LiveKeySource } | null {
  // Explicit Volcengine is a separate speech service, never the MengBot relay or an OpenAI-compatible instance.
  if (cfg.live?.provider === "volcengine") {
    const own = usableLiveKey(cfg.live);
    return own ? { key: own, source: "live" } : null;
  }
  // A pinned own call model dials its instance with that instance's key, not the OpenAI one.
  const pinned = pinnedCallTarget(cfg as AppConfig);
  if (pinned) return { key: pinned.key, source: "live" };
  const resolved = resolveAiModel(cfg as AppConfig, "call", "call");
  if (resolved.ok && resolved.source === "mb" && resolved.gateway) return { key: resolved.gateway.token, source: "live" };
  const live = usableLiveKey(cfg.live);
  if (live) return { key: live, source: "live" };
  // A China-hosted provider never borrows the OpenAI key: it is someone else's service.
  if (cfg.live?.provider === "azure" || isDomesticLiveProvider(cfg.live?.provider)) return null;
  const openai = cfg.openai?.key?.trim();
  return openai ? { key: openai, source: "openai" } : null;
}

/** null when Azure is chosen but its endpoint or deployment is missing or not valid. */
export function liveCallEndpoint(cfg: LiveConfig, env: NodeJS.ProcessEnv = process.env): LiveEndpoint | null {
  const pinned = pinnedCallTarget(cfg as AppConfig, env);
  if (pinned) return { provider: "openai", apiBase: pinned.baseUrl, model: pinned.model };
  // A China-hosted provider runs over its own WebSocket protocol, so there is no
  // OpenAI-style endpoint to build here.
  if (isDomesticLiveProvider(cfg.live?.provider)) return null;
  return cfg.live?.provider === "azure"
    ? azureLiveEndpoint(cfg.live.azureEndpoint, cfg.live.azureDeployment)
    : openAiLiveEndpoint(env);
}

/** Where a China-hosted call would go: the provider the page shows, its relay address and model, and — when the
 * resolved model runs over a MengBot gateway relay that speaks a vendor protocol — the internal gateway transport. */
export interface DomesticLiveTarget {
  provider: DomesticLiveProviderId;
  name: string;
  endpoint: string;
  model: string;
  gateway?: DomesticGatewayTransport;
}

/** The China-hosted provider a call would run on, with the address and model the settings saved. */
export function liveDomesticSettings(cfg: AppConfig): DomesticLiveTarget | null {
  const native = domesticLiveProvider(cfg.live?.provider);
  // Camera mode is an aggregate-only AV line: a vendor-direct Seeduplex provider is never silently used as a camera target.
  if (native?.protocol === "seeduplex") return cfg.live?.cameraMode === true ? null : { provider: native.id, name: native.name, endpoint: native.endpoint, model: native.model };
  const resolved = resolveAiModel(cfg, "call", "call");
  if (cfg.ai?.caps?.call?.mode === "fixed" && !resolved.ok) return null;
  if (resolved.ok && resolved.source === "mb" && resolved.gateway) {
    // The relay is chosen by the resolved model's catalogue transport, never by a model-name prefix. The
    // resolver only returns ok for relays this build can drive, but re-check here so an unknown protocol
    // can never fall into another protocol's state machine.
    const driver = gatewayRealtimeDriver(resolved.protocol);
    if (driver === "seed-realtime") {
      // Gateway relay forwarding Doubao-Seed-Realtime-1.0 (audio + camera JPEG frames): the AV connector dials the
      // declared route with the MengBot Bearer token and names the declared wire model (1.3.0.0) in session.create.
      const endpoint = gatewayRelayUrl(resolved.gateway.baseUrl, resolved.relayPath);
      const wireModel = resolved.wireModel?.trim() ?? "";
      if (!endpoint || !wireModel) return null;
      return {
        provider: "mengbot",
        name: "MengBot",
        endpoint,
        model: resolved.model,
        gateway: { protocol: "seed-realtime", endpoint, wireModel, name: "MengBot 聚合 · SeedRealtime" },
      };
    }
    if (driver === "seeduplex") {
      // Gateway relay forwarding 豆包 Seeduplex: same JSON-event state machine as the vendor-direct provider,
      // dialled at the route the catalogue declared and naming the vendor's wire model in session.create.
      const endpoint = gatewayRelayUrl(resolved.gateway.baseUrl, resolved.relayPath);
      const wireModel = resolved.wireModel?.trim() ?? "";
      if (!endpoint || !wireModel) return null;
      return {
        provider: "mengbot",
        name: "MengBot",
        endpoint,
        model: resolved.model,
        gateway: { protocol: "seeduplex", endpoint, wireModel, name: "MengBot 聚合 · Seeduplex" },
      };
    }
    if (driver === "moss") {
      // MOSS-Live relay: unchanged MOSS state machine. Use the declared relay path when present; older catalogues
      // have none and keep the aggregate's original /realtime suffix.
      const endpoint = gatewayRelayUrl(resolved.gateway.baseUrl, resolved.relayPath) ?? `${resolved.gateway.baseUrl.replace(/^http/, "ws")}/realtime`;
      return { provider: "mengbot", name: "MengBot", endpoint, model: resolved.model };
    }
    return null;
  }
  // Camera mode never falls through to a legacy audio-only MOSS/direct target when SeedRealtime cannot be resolved.
  if (cfg.live?.cameraMode === true) return null;
  const provider = domesticLiveProvider(cfg.live?.provider);
  if (!provider) return null;
  return {
    provider: provider.id,
    name: provider.name,
    endpoint: (cfg.live?.liveEndpoint?.trim() || provider.endpoint).trim(),
    model: (cfg.live?.liveModel?.trim() || provider.model).trim(),
  };
}

const CAMERA_NEEDS_AGGREGATE = "摄像头模式目前只支持 MengBot 聚合的 Doubao-Seed-Realtime-1.0 线路；请切回聚合通话，或关闭摄像头模式使用纯语音。";

/** Directory status of the aggregate camera line for the settings switch. Never includes a credential. */
function liveCameraCapability(cfg?: LiveConfig): LiveCameraCapability {
  const entry = aggregateEntries("call").find((candidate) => candidate.transport?.driver === "seed-realtime");
  if (!entry) return { model: GATEWAY_SEED_REALTIME_MODEL, available: false, reason: "网关模型目录未声明 SeedRealtime 摄像头线路" };
  const available = entry.unavailableReason === undefined && entry.transport?.available === true && entry.transport?.executable === true;
  const status: LiveCameraCapability = {
    model: entry.model,
    available,
    ...(!available ? { reason: entry.unavailableReason ?? entry.transport?.reason ?? "网关实时线路当前不可用" } : {}),
    ...(entry.priceLabel ? { price: entry.priceLabel } : {}),
  };
  if (!available || !cfg) return status;
  // A fixed audio-only pin cannot be silently overridden by turning the camera on: say so on the switch itself.
  const choice = (cfg as AppConfig).ai?.caps?.call;
  if (choice?.mode === "fixed" && choice.modelId) {
    if (!choice.modelId.startsWith("mb:")) return { ...status, available: false, reason: "摄像头模式仅支持 MengBot 聚合的 SeedRealtime 线路，当前固定的通话模型不支持摄像头" };
    const pinned = aggregateEntries("call").find((candidate) => candidate.id === choice.modelId);
    if (pinned && pinned.transport?.driver !== "seed-realtime") return { ...status, available: false, reason: `当前固定的通话模型 ${pinned.model} 不支持摄像头；请改回自动或选择 Doubao-Seed-Realtime-1.0` };
  }
  return status;
}

export function liveSetupProblem(cfg: LiveConfig): string | null {
  const cameraMode = cfg.live?.cameraMode === true;
  // The explicit native provider has its own endpoint, model and dedicated speech key; automatic gateway selection does not apply.
  if (cfg.live?.provider === "volcengine") {
    if (cameraMode) return CAMERA_NEEDS_AGGREGATE;
    return liveCallKey(cfg) ? null : liveDomesticNeedsKey(domesticLiveProvider("volcengine")!.name);
  }
  // A pinned own instance never touches the gateway, so it is answered before the aggregate is consulted.
  if ((cfg as AppConfig).ai?.caps?.call?.mode === "fixed" && (cfg as AppConfig).ai?.caps?.call?.modelId?.startsWith("own:")) {
    if (cameraMode) return CAMERA_NEEDS_AGGREGATE;
    return pinnedCallTarget(cfg as AppConfig) ? null : "固定的通话模型所在的实例不可用（实例被关闭、地址缺失或没有密钥）。";
  }
  const resolved = resolveAiModel(cfg as AppConfig, "call", "call");
  if ((cfg as AppConfig).ai?.caps?.call?.mode === "fixed" && !resolved.ok) {
    // A pin to one of the person's own instances resolves here instead of the aggregate: it needs its
    // instance to still exist, name an address, and carry a key.
    if (pinnedCallTarget(cfg as AppConfig)) return null;
    if ((cfg as AppConfig).ai?.caps?.call?.modelId?.startsWith("own:")) {
      return "固定的通话模型所在的实例不可用（实例被关闭、地址缺失或没有密钥）。";
    }
    const fixedId = (cfg as AppConfig).ai?.caps?.call?.modelId;
    if (fixedId?.startsWith("mb:")) {
      const entry = aggregateEntries("call").find((candidate) => candidate.id === fixedId);
      if (cameraMode && entry && entry.transport?.driver !== "seed-realtime") return "摄像头模式只能使用 Doubao-Seed-Realtime-1.0；请把通话模型改回自动、改选该模型，或关闭摄像头模式。";
      // Upstream-granted relays say why they cannot open (for example 上游未授权); never replace that with a generic line.
      if (entry?.unavailableReason) return `已上架 · 当前不可用：${entry.unavailableReason}。请换一个模型或改回自动适配。`;
      if (!entry) return cameraMode ? "网关实时目录中没有可用的 SeedRealtime 摄像头线路；请关闭摄像头模式或稍后重试。" : "该通话模型没有在网关实时目录中声明可用线路；请换一个模型或改回自动适配。";
    }
    if (cameraMode) return CAMERA_NEEDS_AGGREGATE;
    return "固定的通话模型当前不可用；请换一个模型或改回自动适配。";
  }
  if (cameraMode && !resolved.ok) {
    if (!gatewayCredential(cfg as AppConfig)) return "摄像头模式需要连接 MengBot 聚合账号（或保存聚合网关 Key）；当前没有可用凭据。";
    const camera = liveCameraCapability();
    return camera.available
      ? "摄像头模式当前不可用；请关闭摄像头模式或稍后重试。"
      : `摄像头模式当前不可用：${camera.reason ?? "SeedRealtime 线路不可用"}。请关闭摄像头模式或稍后重试。`;
  }
  if (resolved.ok && resolved.source === "mb") {
    // The gateway's relay counts as set up only when its provider entry says so. live-domestic refuses the same
    // session on the same flag, so this screen never reports "configured" for a call that would fail at the first frame.
    const relayProblem = domesticLiveProvider("mengbot")?.unavailable ?? null;
    if (relayProblem) return relayProblem;
    // A resolved model without a route this build can dial (for example a relay protocol it has no driver for) is not set up.
    return liveDomesticSettings(cfg as AppConfig) !== null ? null : "当前解析到的实时模型没有客户端可用的网关线路，请换一个模型或改回自动适配。";
  }
  const domestic = domesticLiveProvider(cfg.live?.provider);
  if (domestic) {
    if (!liveCallKey(cfg)) return liveDomesticNeedsKey(domestic.name);
    return liveDomesticSettings(cfg)?.endpoint ? null : liveDomesticNeedsKey(domestic.name);
  }
  const azure = cfg.live?.provider === "azure";
  if (!liveCallKey(cfg)) return azure ? LIVE_NEEDS_AZURE : LIVE_NEEDS_KEY;
  return liveCallEndpoint(cfg) ? null : LIVE_NEEDS_AZURE;
}

/** The environment follows the save, as for PUT /api/config: loadConfig prefers it over the file. */
export function saveLiveSettings(cfg: Pick<AppConfig, "live">, patch: LiveConfigSection): void {
  const live = liveSavePatch(cfg.live, patch);
  saveConfig({ live });
  syncCredentialEnv({ live });
}

/** What a call start reads, once: its key, endpoint and provider all come from this one reading. */
export function liveCallSettings(cfg: AppConfig) {
  return { key: liveCallKey(cfg)?.key ?? "", endpoint: liveCallEndpoint(cfg), setupProblem: liveSetupProblem(cfg), ...liveSettingsFor(cfg) };
}

/** A caller without the admin scope learns which service calls use, not which Azure resource. */
export function liveSettingsForClient({ azureEndpoint: _endpoint, azureDeployment: _deployment, liveEndpoint: _live, ...settings }: LiveSettings): LiveSettings {
  return settings;
}

/** Read-only voice descriptor for the line calls actually run on now; undefined for OpenAI/Azure/openai-ws vendors. */
function activeVoiceFor(target: DomesticLiveTarget | null): LiveActiveVoice | undefined {
  if (!target) return undefined;
  const track = liveVoiceTrackFor(target.provider, target.gateway?.protocol);
  if (!track) return undefined;
  if (track === "seeduplex") {
    const seed = domesticLiveProvider("volcengine")!;
    const gateway = target.gateway?.protocol === "seeduplex" || target.gateway?.protocol === "seed-realtime";
    const video = target.gateway?.protocol === "seed-realtime";
    return {
      track,
      providerName: gateway ? (target.gateway?.name?.trim() || (video ? "MengBot 聚合 · SeedRealtime" : "MengBot 聚合 · Seeduplex")) : seed.name,
      model: target.model.trim() || seed.model,
      voices: liveTrackVoices("seeduplex"),
      ...(video ? { video: true } : {}),
    };
  }
  const moss = domesticLiveProvider("mengbot")!;
  return {
    track,
    providerName: target.provider === "mengbot" ? moss.name : target.name,
    model: target.model.trim() || moss.model,
    voices: liveTrackVoices("moss"),
  };
}

/** Gateway realtime use-case groups with every published model and live availability (the 7 models are not only the 3 call rows). */
function liveUseCases(cfg: AppConfig): LiveUseCaseView[] {
  const groups = [...aggregateUseCases()].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  if (!groups.length) return [];
  const actionModels = resolveActionBrain(cfg).models ?? [];
  const calls = aggregateEntries("call");
  const out: LiveUseCaseView[] = [];
  for (const group of groups) {
    const rawIds = group.models ?? [];
    const isAction = group.id === "voice_assistant_desktop_control" || group.kind === "voice_assistant_with_action_models";
    // Multi-protocol: include extra chat models explicitly allowed for desktop control while keeping them in chat.
    const ids = isAction ? [...rawIds, ...actionModels.map((item) => item.model).filter((id) => !rawIds.includes(id))] : rawIds;
    if (!ids.length) continue;
    const models = ids.map((id) => {
      if (isAction) {
        const option = actionModels.find((item) => item.model === id);
        return {
          model: id, label: option?.label ?? id, available: option?.available === true,
          ...(option?.price ? { price: option.price } : {}), ...(option?.reason ? { reason: option.reason } : {}),
        };
      }
      const entry = calls.find((item) => item.model === id);
      return {
        model: id, label: entry?.label ?? id, available: entry !== undefined && entry.unavailableReason === undefined,
        ...(entry?.priceLabel ? { price: entry.priceLabel } : {}), ...(entry?.unavailableReason ? { reason: entry.unavailableReason } : {}),
      };
    });
    out.push({
      id: group.id, title: group.title ?? group.id,
      ...(group.order !== undefined ? { order: group.order } : {}),
      ...(group.kind ? { kind: group.kind } : {}), ...(group.description ? { description: group.description } : {}),
      ...(group.role ? { role: group.role } : {}), models,
    });
  }
  return out;
}

export function liveSettingsFor(cfg: AppConfig): LiveSettings {
  const minutes = cfg.live?.idleMinutes;
  const key = liveCallKey(cfg);
  const native = domesticLiveProvider(cfg.live?.provider);
  const ownNative = native?.protocol === "seeduplex";
  const resolved = ownNative ? null : resolveAiModel(cfg, "call", "call");
  const mb = resolved && resolved.ok && resolved.source === "mb" ? resolved : null;
  const fixed = cfg.ai?.caps?.call?.mode === "fixed";
  const azure = cfg.live?.provider === "azure";
  const domestic = ownNative ? native : mb ? domesticLiveProvider("mengbot") : native;
  // The aggregate relay speaks the protocol of the resolved model: a Seeduplex call has its own audio rates and
  // voice list, never MOSS UUID voices. `liveModel` stays the gateway's commercial model id for the settings row.
  const mbTarget = mb ? liveDomesticSettings(cfg) : null;
  // Seeduplex and SeedRealtime both speak on the official Seeduplex voice list; never show MOSS UUIDs for them.
  const gatewaySeedVoice = mbTarget?.gateway?.protocol === "seeduplex" || mbTarget?.gateway?.protocol === "seed-realtime";
  const mbConfigured = mb !== null && mbTarget !== null && (domesticLiveProvider("mengbot")?.unavailable ?? null) === null;
  // The voice line calls would actually open now, and what that line offers: used by the settings UI for the voice list.
  const voiceTarget = ownNative ? liveDomesticSettings(cfg) : mb ? mbTarget : domestic ? liveDomesticSettings(cfg) : null;
  const activeVoice = activeVoiceFor(voiceTarget);
  const allowCallActions = cfg.live?.allowCallActions;
  // Internal routing fields (instanceId/selection) never cross the wire: only the model id, public price and reason do.
  const { selection: _actionBrainSelection, ...actionBrain } = resolveActionBrain(cfg);
  const useCases = liveUseCases(cfg);
  return {
    configured: ownNative ? liveSetupProblem(cfg) === null : fixed && !resolved?.ok ? false : mb ? mbConfigured : liveSetupProblem(cfg) === null,
    ...(key ? { keySource: key.source } : {}),
    ...(azure ? { provider: "azure" as const } : domestic ? { provider: domestic.id } : {}),
    ...(cfg.live?.azureEndpoint ? { azureEndpoint: cfg.live.azureEndpoint } : {}),
    ...(cfg.live?.azureDeployment ? { azureDeployment: cfg.live.azureDeployment } : {}),
    ...(domestic ? { liveEndpoint: ownNative ? native?.endpoint ?? "" : mb ? mbTarget?.endpoint ?? "" : cfg.live?.liveEndpoint ?? "" } : {}),
    ...(domestic ? { liveModel: ownNative ? native?.model ?? "" : mb ? mb.model : cfg.live?.liveModel ?? "" } : {}),
    voice: ownNative || gatewaySeedVoice ? seeduplexVoice(cfg.live?.voice) : cfg.live?.voice ?? "",
    readTypedReplies: cfg.live?.readTypedReplies ?? true,
    idleMinutes: Number.isInteger(minutes) && minutes! >= 1 && minutes! <= 60 ? minutes! : LIVE_IDLE_MINUTES_DEFAULT,
    ...(cfg.live?.roles && Object.keys(cfg.live.roles).length ? { roles: structuredClone(cfg.live.roles) } : {}),
    ...(activeVoice ? { activeVoice } : {}),
    // Per-bot action permission map, echoed so the UI can show and edit it. Absent = every bot on by default; explicit false = off for that bot.
    ...(allowCallActions && Object.keys(allowCallActions).length ? { allowCallActions: { ...allowCallActions } } : {}),
    // Missing or older config means the default: messages sent during a call interject into the bot's running turn.
    callFollowUp: liveCallFollowUp(cfg.live?.callFollowUp),
    ...(cfg.live?.cameraMode === true ? { cameraMode: true } : {}),
    // Camera line status is for the settings switch and notice; only an aggregate credential can dial it.
    // Catalogue-backed read-only rows are shown only when this workspace has a gateway credential (same gate as camera).
    ...(gatewayCredential(cfg) ? { camera: liveCameraCapability(cfg), actionBrain, ...(useCases.length ? { useCases } : {}) } : {}),
  };
}
