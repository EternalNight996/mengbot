// Reads the effective speech routing (read-aloud, voice input, realtime call) without ever touching a credential.
// The server's /api/speech/routing is the source of truth; when it is unavailable the effective fields already present on
// /api/config are used as a quiet fallback so controls keep working.
import { useEffect, useRef, useState } from "react";
import type { ConfigStatus } from "@/state/config-status";

export type SpeechCapability = "tts" | "asr" | "realtime";
export type SpeechSource = "mb" | "own" | "local" | "none";

export interface SpeechVoiceOption {
  id: string;
  label: string;
}

/** A self-configured speech provider that stays selectable even when MengBot is the effective default. */
export interface SpeechOwnOption {
  id: string;
  provider: string;
  label: string;
  model?: string;
  ready: boolean;
}

export interface SpeechRouteStatus {
  capability: SpeechCapability;
  configured: boolean;
  ready: boolean;
  source: SpeechSource;
  provider: string;
  platformLabel: string;
  label?: string;
  model: string;
  modelLabel: string;
  voice?: string;
  voiceLabel?: string;
  voices?: SpeechVoiceOption[];
  price?: string;
  endpoint?: string;
  reason?: string;
  ownAvailable?: boolean;
  ownOptions?: SpeechOwnOption[];
  ownReason?: string;
}

export interface SpeechRouting {
  tts: SpeechRouteStatus;
  asr: SpeechRouteStatus;
  call: SpeechRouteStatus;
}

export interface SpeechRoutingView {
  tts: SpeechRouteStatus | null;
  asr: SpeechRouteStatus | null;
  call: SpeechRouteStatus | null;
  /** True when the live routing endpoint answered; false when these values come from /api/config fields. */
  detected: boolean;
}

type LiveConfig = NonNullable<ConfigStatus["live"]> & {
  source?: SpeechSource;
  platformLabel?: string;
  model?: string;
  modelLabel?: string;
  price?: string;
  reason?: string;
  ready?: boolean;
};

export interface SpeechConfigLike {
  tts?: ConfigStatus["tts"];
  transcribe?: ConfigStatus["transcribe"];
  live?: LiveConfig | null;
}

const PLATFORM_LABELS: Record<string, string> = {
  mengbot: "MengBot 聚合",
  elevenlabs: "ElevenLabs",
  fish: "Fish Audio",
  gemini: "Gemini",
  xai: "xAI",
  moss: "MOSS",
  deepseek: "DeepSeek",
  chatterbox: "Chatterbox",
  system: "本机语音",
  "openai-compatible": "OpenAI 兼容",
  openai: "OpenAI",
  azure: "Azure OpenAI",
  dashscope: "通义 Qwen",
  zhipu: "智谱 GLM",
  minimax: "MiniMax",
  volcengine: "火山引擎",
  xfyun: "讯飞",
};

export function speechPlatformName(provider: string): string {
  return PLATFORM_LABELS[provider] ?? (provider || "—");
}

const SOURCES: ReadonlySet<string> = new Set(["mb", "own", "local", "none"]);
const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown): string => typeof value === "string" ? value : "";
const maybeText = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value : undefined;
const sourceOf = (value: unknown, fallback: SpeechSource): SpeechSource =>
  typeof value === "string" && SOURCES.has(value) ? value as SpeechSource : fallback;

function voicesOf(value: unknown): SpeechVoiceOption[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const voices = value.flatMap((entry) => {
    const voice = asRecord(entry);
    const id = text(voice?.id);
    return id ? [{ id, label: text(voice?.label) || id }] : [];
  });
  return voices.length ? voices : undefined;
}

function ownOptionsOf(value: unknown): SpeechOwnOption[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const options = value.flatMap((entry) => {
    const option = asRecord(entry);
    const id = text(option?.id);
    if (!id) return [];
    const provider = text(option?.provider);
    const model = maybeText(option?.model);
    return [{
      id, provider, label: text(option?.label) || model || provider || id,
      ...(model ? { model } : {}),
      ready: Boolean(option?.ready ?? option?.available),
    }];
  });
  return options.length ? options : undefined;
}

/** Validates one route from GET /api/speech/routing. Unknown or malformed input yields null (callers fall back). */
export function parseSpeechRoute(value: unknown, capability: SpeechCapability): SpeechRouteStatus | null {
  const route = asRecord(value);
  if (!route || route.capability !== capability) return null;
  const provider = text(route.provider);
  const platformLabel = text(route.platformLabel) || speechPlatformName(provider);
  if (!provider && !text(route.model) && !platformLabel) return null;
  const model = text(route.model);
  const voices = voicesOf(route.voices);
  const voice = maybeText(route.voice);
  const voiceLabel = maybeText(route.voiceLabel) ?? (voice ? voices?.find((option) => option.id === voice)?.label : undefined);
  const ownOptions = ownOptionsOf(route.ownOptions);
  return {
    capability,
    configured: Boolean(route.configured),
    ready: Boolean(route.ready),
    source: sourceOf(route.source, "none"),
    provider,
    platformLabel,
    ...(maybeText(route.label) ? { label: text(route.label) } : {}),
    model,
    modelLabel: text(route.modelLabel) || model || platformLabel,
    ...(voice ? { voice } : {}),
    ...(voiceLabel ? { voiceLabel } : {}),
    ...(voices ? { voices } : {}),
    ...(maybeText(route.price) ? { price: text(route.price) } : {}),
    ...(maybeText(route.endpoint) ? { endpoint: text(route.endpoint) } : {}),
    ...(maybeText(route.reason) ? { reason: text(route.reason) } : {}),
    ...(typeof route.ownAvailable === "boolean" ? { ownAvailable: route.ownAvailable } : {}),
    ...(ownOptions ? { ownOptions } : {}),
    ...(maybeText(route.ownReason) ? { ownReason: text(route.ownReason) } : {}),
  };
}

export function parseSpeechRouting(value: unknown): SpeechRouting | null {
  const body = asRecord(value);
  if (!body) return null;
  const tts = parseSpeechRoute(body.tts, "tts");
  const asr = parseSpeechRoute(body.asr, "asr");
  const call = parseSpeechRoute(body.call, "realtime");
  return tts && asr && call ? { tts, asr, call } : null;
}

export function ttsRouteFromConfig(tts: ConfigStatus["tts"]): SpeechRouteStatus | null {
  if (!tts) return null;
  const provider = tts.provider ?? "elevenlabs";
  const source = sourceOf(tts.source, provider === "mengbot" ? "mb" : provider === "system" ? "local" : tts.configured ? "own" : "none");
  const model = tts.model
    || (provider === "mengbot" ? "" : provider === "system" ? "system-voice" : provider === "elevenlabs" ? "elevenlabs" : provider === "fish" ? tts.fishModel || "s2.1-pro" : provider);
  const platformLabel = tts.platformLabel || speechPlatformName(provider);
  const ready = tts.ready ?? tts.configured;
  const voice = tts.voice || undefined;
  const ownOptions = ownOptionsOf(tts.ownOptions);
  return {
    capability: "tts", configured: Boolean(tts.configured), ready: Boolean(ready), source, provider,
    platformLabel, model, modelLabel: tts.modelLabel || model || platformLabel,
    ...(voice ? { voice } : {}),
    ...(tts.voiceLabel ? { voiceLabel: tts.voiceLabel } : {}),
    ...(tts.voices ? { voices: tts.voices } : {}),
    ...(tts.price ? { price: tts.price } : {}),
    ...(tts.reason ? { reason: tts.reason } : {}),
    ...(typeof tts.ownAvailable === "boolean" ? { ownAvailable: tts.ownAvailable } : {}),
    ...(ownOptions ? { ownOptions } : {}),
    ...(tts.ownReason ? { ownReason: tts.ownReason } : {}),
  };
}

export function asrRouteFromConfig(transcribe: ConfigStatus["transcribe"]): SpeechRouteStatus | null {
  if (!transcribe) return null;
  const provider = transcribe.provider;
  const source = sourceOf(transcribe.source, provider === "mengbot" ? "mb" : transcribe.configured ? "own" : "none");
  const fallbackModel = provider === "mengbot" ? "" : provider === "deepseek" ? "deepseek-asr" : provider === "moss" ? "moss-transcribe-1.0" : "openai-transcribe";
  const model = transcribe.model || fallbackModel;
  const platformLabel = transcribe.platformLabel || transcribe.label || speechPlatformName(provider);
  const ready = transcribe.ready ?? transcribe.configured;
  const ownOptions = ownOptionsOf(transcribe.ownOptions);
  return {
    capability: "asr", configured: Boolean(transcribe.configured), ready: Boolean(ready), source, provider,
    platformLabel, label: transcribe.label || platformLabel, model, modelLabel: transcribe.modelLabel || model || platformLabel,
    ...(transcribe.price ? { price: transcribe.price } : {}),
    ...(transcribe.reason ? { reason: transcribe.reason } : {}),
    ...(typeof transcribe.ownAvailable === "boolean" ? { ownAvailable: transcribe.ownAvailable } : {}),
    ...(ownOptions ? { ownOptions } : {}),
    ...(transcribe.ownReason ? { ownReason: transcribe.ownReason } : {}),
  };
}

export function callRouteFromConfig(live: LiveConfig | null | undefined): SpeechRouteStatus | null {
  if (!live) return null;
  const configured = Boolean(live.configured);
  const provider = live.provider ?? (live.source === "mb" ? "mengbot" : "openai");
  const source = sourceOf(live.source, !configured ? "none" : provider === "mengbot" ? "mb" : "own");
  const platformLabel = live.platformLabel || speechPlatformName(provider);
  const model = live.model || live.liveModel || live.azureDeployment || "";
  return {
    capability: "realtime", configured, ready: live.ready ?? configured, source, provider,
    platformLabel, model, modelLabel: live.modelLabel || model || platformLabel,
    ...(live.price ? { price: live.price } : {}),
    ...(live.reason ? { reason: live.reason } : {}),
  };
}

export function speechRoutingFromConfig(config?: SpeechConfigLike | null): SpeechRoutingView {
  return {
    tts: ttsRouteFromConfig(config?.tts),
    asr: asrRouteFromConfig(config?.transcribe),
    call: callRouteFromConfig(config?.live),
    detected: false,
  };
}

/** Short, non-secret route text for tooltips: platform + complete model id when ready, otherwise the refusal reason. */
export function speechRouteText(route: SpeechRouteStatus | null | undefined): string {
  if (!route) return "";
  if (route.ready) return route.model ? `${route.platformLabel} · ${route.model}` : route.platformLabel;
  return route.reason || (route.model ? `${route.platformLabel} · ${route.model}` : route.platformLabel);
}

/** Full voice label with its id when the friendly name differs, so the selected id stays verifiable. */
export function speechVoiceText(route: SpeechRouteStatus | null | undefined): string {
  if (!route) return "";
  const id = route.voice || "";
  const friendly = route.voiceLabel || route.voices?.find((voice) => voice.id === id)?.label || "";
  if (!id) return friendly;
  return friendly && friendly !== id ? `${friendly} (${id})` : id;
}

// ---- Shared live cache: one request serves every speech control; mount/config/focus refreshes it quietly. ----
let cached: SpeechRouting | null = null;
let inflight: Promise<SpeechRouting | null> | null = null;
let refreshQueued = false;
const listeners = new Set<() => void>();

function publish(next: SpeechRouting): void {
  cached = next;
  for (const listener of listeners) listener();
}

async function requestSpeechRouting(): Promise<SpeechRouting | null> {
  if (typeof fetch !== "function") return null;
  const response = await fetch("/api/speech/routing", { method: "GET", headers: { accept: "application/json" }, cache: "no-store" });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  return parseSpeechRouting(await response.json().catch(() => null));
}

/** Refreshes the shared effective routing. Failures are silent and leave the last known snapshot in place. */
export function refreshSpeechRouting(): Promise<SpeechRouting | null> {
  if (inflight) {
    refreshQueued = true;
    return inflight;
  }
  inflight = (async () => {
    try {
      const next = await requestSpeechRouting();
      if (next) publish(next);
      return next ?? cached;
    } catch {
      return cached;
    } finally {
      inflight = null;
      if (refreshQueued) {
        refreshQueued = false;
        void refreshSpeechRouting();
      }
    }
  })();
  return inflight;
}

/** Test helper: forget any routing cached by an earlier test. */
export function resetSpeechRoutingCacheForTests(): void {
  cached = null;
  inflight = null;
  refreshQueued = false;
}

export function speechConfigKey(config?: SpeechConfigLike | null): string {
  return JSON.stringify([config?.tts ?? null, config?.transcribe ?? null, config?.live ?? null]);
}

/** Live routing when available, otherwise the effective fields already in config. Never throws or blocks rendering. */
export function useSpeechRouting(config?: SpeechConfigLike | null): SpeechRoutingView {
  const [live, setLive] = useState<SpeechRouting | null>(() => cached);
  const key = speechConfigKey(config);
  const lastKey = useRef(key);
  useEffect(() => {
    let alive = true;
    const apply = () => { if (alive) setLive(cached); };
    listeners.add(apply);
    apply();
    void refreshSpeechRouting();
    const onFocus = () => { void refreshSpeechRouting(); };
    const onVisibility = () => { if (document.visibilityState === "visible") void refreshSpeechRouting(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      listeners.delete(apply);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    void refreshSpeechRouting();
  }, [key]);
  const fallback = speechRoutingFromConfig(config);
  if (!live) return fallback;
  return {
    tts: live.tts ?? fallback.tts,
    asr: live.asr ?? fallback.asr,
    call: live.call ?? fallback.call,
    detected: true,
  };
}
