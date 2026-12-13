import type { LiveKeySource, LiveSettings } from "../../shared/wire.ts";
import { saveConfig, syncCredentialEnv, type AppConfig } from "../config.ts";
import { azureLiveEndpoint, LIVE_NEEDS_AZURE, LIVE_NEEDS_KEY, openAiLiveEndpoint, type LiveEndpoint } from "./live-call.ts";
import { liveDomesticNeedsKey, liveSavePatch, usableLiveKey, type LiveConfig as LiveConfigSection } from "./live-config.ts";
import { domesticLiveProvider, isDomesticLiveProvider, type DomesticLiveProviderId } from "../../shared/live-providers.ts";
import { resolveAiModel } from "../ai-model-resolver.ts";

export const LIVE_IDLE_MINUTES_DEFAULT = 5;

type LiveConfig = Pick<AppConfig, "live" | "openai">;

/** A saved Live key goes only to the provider and host it was saved for (`usableLiveKey`), and the OpenAI API key only ever to OpenAI. */
export function liveCallKey(cfg: LiveConfig): { key: string; source: LiveKeySource } | null {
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
  // A China-hosted provider runs over its own WebSocket protocol, so there is no
  // OpenAI-style endpoint to build here.
  if (isDomesticLiveProvider(cfg.live?.provider)) return null;
  return cfg.live?.provider === "azure"
    ? azureLiveEndpoint(cfg.live.azureEndpoint, cfg.live.azureDeployment)
    : openAiLiveEndpoint(env);
}

/** The China-hosted provider a call would run on, with the address and model the settings saved. */
export function liveDomesticSettings(cfg: AppConfig): { provider: DomesticLiveProviderId; name: string; endpoint: string; model: string } | null {
  const resolved = resolveAiModel(cfg, "call", "call");
  if (cfg.ai?.caps?.call?.mode === "fixed" && !resolved.ok) return null;
  if (resolved.ok && resolved.source === "mb" && resolved.gateway) {
    return {
      provider: "mengbot",
      name: "MengBot",
      endpoint: resolved.gateway.baseUrl.replace(/^http/, "ws") + "/realtime",
      model: resolved.model,
    };
  }
  const provider = domesticLiveProvider(cfg.live?.provider);
  if (!provider) return null;
  return {
    provider: provider.id,
    name: provider.name,
    endpoint: (cfg.live?.liveEndpoint?.trim() || provider.endpoint).trim(),
    model: (cfg.live?.liveModel?.trim() || provider.model).trim(),
  };
}

export function liveSetupProblem(cfg: LiveConfig): string | null {
  const resolved = resolveAiModel(cfg as AppConfig, "call", "call");
  if ((cfg as AppConfig).ai?.caps?.call?.mode === "fixed" && !resolved.ok) {
    return "固定的通话模型当前不可用；请换一个模型或改回自动适配。";
  }
  if (resolved.ok && resolved.source === "mb") {
    // The gateway's relay counts as set up only when its provider entry says so. live-domestic refuses the same
    // session on the same flag, so this screen never reports "configured" for a call that would fail at the first frame.
    return domesticLiveProvider("mengbot")?.unavailable ?? null;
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

export function liveSettingsFor(cfg: AppConfig): LiveSettings {
  const minutes = cfg.live?.idleMinutes;
  const key = liveCallKey(cfg);
  const resolved = resolveAiModel(cfg, "call", "call");
  const mb = resolved.ok && resolved.source === "mb" ? resolved : null;
  const fixed = cfg.ai?.caps?.call?.mode === "fixed";
  const azure = cfg.live?.provider === "azure";
  const domestic = mb ? domesticLiveProvider("mengbot") : domesticLiveProvider(cfg.live?.provider);
  return {
    configured: fixed && !resolved.ok ? false : mb ? true : liveSetupProblem(cfg) === null,
    ...(key ? { keySource: key.source } : {}),
    ...(azure ? { provider: "azure" as const } : domestic ? { provider: domestic.id } : {}),
    ...(cfg.live?.azureEndpoint ? { azureEndpoint: cfg.live.azureEndpoint } : {}),
    ...(cfg.live?.azureDeployment ? { azureDeployment: cfg.live.azureDeployment } : {}),
    ...(domestic ? { liveEndpoint: mb ? (mb.gateway?.baseUrl ?? "").replace(/^http/, "ws") + "/realtime" : cfg.live?.liveEndpoint ?? "" } : {}),
    ...(domestic ? { liveModel: mb ? mb.model : cfg.live?.liveModel ?? "" } : {}),
    voice: cfg.live?.voice ?? "",
    readTypedReplies: cfg.live?.readTypedReplies ?? true,
    idleMinutes: Number.isInteger(minutes) && minutes! >= 1 && minutes! <= 60 ? minutes! : LIVE_IDLE_MINUTES_DEFAULT,
  };
}
