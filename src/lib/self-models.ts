/**
 * One read-only catalogue of self-configured models, independent of their credentials.
 * The server owns discovery, type classification and readiness; this module only validates what
 * crosses the wire and keeps the last good answer while refreshing.
 */
import { useEffect, useState } from "react";
import {
  AI_SELF_MODEL_TYPES as SELF_MODEL_TYPES, type AiSelfModelType, type SelfModelMeta, type SelfModelRecord, type SelfModelRegistry,
  type SelfModelSource, type SelfModelTypeSource,
} from "../../shared/self-models";
import { MODEL_TYPES_CHANGED_EVENT } from "./model-types";

export { SELF_MODEL_TYPES };
export type SelfModelType = AiSelfModelType;
export type { SelfModelMeta, SelfModelRecord, SelfModelRegistry, SelfModelSource, SelfModelTypeSource };
export type SelfModelCounts = Record<SelfModelType, number>;
/** Alias kept for the panel/tests: the validated GET /api/self-models answer. */
export type SelfModelRegistryResponse = SelfModelRegistry;

export const SELF_MODELS_PATH = "/api/self-models";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isSelfModelType(value: unknown): value is SelfModelType {
  return typeof value === "string" && (SELF_MODEL_TYPES as readonly string[]).includes(value);
}

function allowedSelfModelTypes(value: unknown): SelfModelType[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(isSelfModelType))];
}

function count(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** Empty totals, used when a valid response simply has no models yet. */
export function emptySelfModelCounts(): SelfModelCounts {
  return { chat: 0, image: 0, video: 0, tts: 0, asr: 0, realtime: 0, decision: 0 };
}

/**
 * Validates GET /api/self-models. An unknown model type is ignored (a newer server may add one),
 * absent lists become empty, and malformed records are dropped instead of failing the whole view.
 */
export function parseSelfModelRegistry(value: unknown): SelfModelRegistryResponse | null {
  if (!isRecord(value) || value.version !== 1) return null;
  const models: SelfModelRecord[] = [];
  const seen = new Set<string>();
  const computed = emptySelfModelCounts();
  const computedReady = emptySelfModelCounts();
  for (const raw of Array.isArray(value.models) ? value.models : []) {
    if (!isRecord(raw) || !isSelfModelType(raw.type)) continue;
    const id = text(raw.id);
    if (!id || seen.has(id)) continue;
    const connectionId = text(raw.connectionId) || text(raw.providerId);
    const providerId = text(raw.providerId) || connectionId;
    const providerLabel = text(raw.providerLabel) || providerId || connectionId || "Unknown provider";
    const displayName = text(raw.displayName) || text(raw.upstreamModel) || id;
    const upstreamModel = text(raw.upstreamModel) || text(raw.displayName) || id;
    const declaredType = text(raw.declaredType);
    const typeSource: SelfModelTypeSource = raw.typeSource === "declared" || raw.typeSource === "adapter" || raw.typeSource === "legacy" ? raw.typeSource : "legacy";
    const reason = text(raw.reason);
    const protocol = text(raw.protocol);
    const modelKey = text(raw.modelKey);
    // Only the bounded, non-secret annotations from the shared contract are kept; unknown meta keys are dropped.
    const rawMeta = isRecord(raw.meta) ? raw.meta : null;
    const meta: SelfModelMeta = {};
    if (rawMeta) {
      const voice = text(rawMeta.voice);
      if (voice) meta.voice = voice;
      if (typeof rawMeta.voicesCount === "number" && Number.isFinite(rawMeta.voicesCount) && rawMeta.voicesCount >= 0) meta.voicesCount = Math.floor(rawMeta.voicesCount);
      if (typeof rawMeta.custom === "boolean") meta.custom = rawMeta.custom;
      if (typeof rawMeta.disabled === "boolean") meta.disabled = rawMeta.disabled;
    }
    const record: SelfModelRecord = {
      id, scope: "self", connectionId, providerId, providerLabel,
      source: raw.source === "native-adapter" ? "native-adapter" : "instance",
      upstreamModel, displayName, type: raw.type, typeSource,
      allowedTypes: allowedSelfModelTypes(raw.allowedTypes),
      typeEditable: raw.typeEditable === true,
      routeId: text(raw.routeId),
      routable: raw.routable === true,
      enabled: raw.enabled !== false,
      ready: raw.ready === true,
      ...(reason ? { reason } : {}),
      ...(protocol ? { protocol } : {}),
      ...(modelKey ? { modelKey } : {}),
      ...(declaredType ? { declaredType } : {}),
      ...(Object.keys(meta).length ? { meta } : {}),
    };
    seen.add(id);
    models.push(record);
    computed[record.type] += 1;
    if (record.enabled && record.ready) computedReady[record.type] += 1;
  }
  const rawCounts = isRecord(value.counts) ? value.counts : {};
  // Server totals are authoritative; a missing total falls back to the rows this parser kept.
  const counts = emptySelfModelCounts();
  for (const type of SELF_MODEL_TYPES) counts[type] = count(rawCounts[type], computed[type]);
  const rawReady = isRecord(value.readyCounts) ? value.readyCounts : {};
  const readyCounts = emptySelfModelCounts();
  for (const type of SELF_MODEL_TYPES) readyCounts[type] = count(rawReady[type], computedReady[type]);
  const stamp = text(value.generatedAt) || (typeof value.generatedAt === "number" && Number.isFinite(value.generatedAt) ? new Date(value.generatedAt).toISOString() : "");
  return { version: 1, generatedAt: stamp, models, counts, readyCounts };
}

export type SelfModelRegistryStatus = "loading" | "ready" | "error" | "unsupported";

export interface SelfModelRegistryState {
  status: SelfModelRegistryStatus;
  /** Last good answer; kept when a later refresh fails. */
  registry: SelfModelRegistryResponse | null;
}

export type SelfModelFetchResult =
  | { status: "ready"; registry: SelfModelRegistryResponse }
  | { status: "unsupported" }
  | { status: "error" };

/** GET the registry. Only the public catalogue URL is requested; this module never reads or sends credentials. */
export async function fetchSelfModelRegistry(fetchImpl: typeof fetch | undefined = typeof fetch === "function" ? fetch : undefined): Promise<SelfModelFetchResult> {
  if (!fetchImpl) return { status: "error" };
  try {
    const response = await fetchImpl(SELF_MODELS_PATH, { method: "GET", headers: { accept: "application/json" }, cache: "no-store" });
    // Older servers do not have the endpoint: leave the rest of the self-configured page exactly as it was.
    if (response.status === 404 || response.status === 405 || response.status === 501) return { status: "unsupported" };
    if (!response.ok) return { status: "error" };
    const registry = parseSelfModelRegistry(await response.json());
    return registry ? { status: "ready", registry } : { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/**
 * Shared registry snapshot. It refreshes on mount, whenever config or the instance list changes,
 * when the window regains focus or becomes visible, and after a model type/list PATCH.
 * A failed refresh is silent to the rest of the page and keeps the previous snapshot.
 */
export function useSelfModelRegistry(config?: unknown, instances?: unknown): SelfModelRegistryState {
  const [state, setState] = useState<SelfModelRegistryState>({ status: "loading", registry: null });

  useEffect(() => {
    let alive = true;
    let sequence = 0;
    const load = () => {
      const mine = ++sequence;
      void fetchSelfModelRegistry().then((result) => {
        if (!alive || mine !== sequence) return;
        if (result.status === "ready") setState({ status: "ready", registry: result.registry });
        else if (result.status === "unsupported") setState({ status: "unsupported", registry: null });
        else setState((previous) => ({ status: "error", registry: previous.registry }));
      });
    };
    load();
    const onFocus = () => load();
    const onVisibility = () => { if (document.visibilityState === "visible") load(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(MODEL_TYPES_CHANGED_EVENT, onFocus);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(MODEL_TYPES_CHANGED_EVENT, onFocus);
    };
  }, [config, instances]);
  return state;
}
