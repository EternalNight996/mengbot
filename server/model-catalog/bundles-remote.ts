// The runtime capability catalogue.
//
// The static table in capability-bundles.ts can only promise what we have verified by hand. Our own gateway knows
// better: it has the channel routes, the model ids the upstream really serves and the abilities that are actually
// plugged in. GET /v1/catalog is that knowledge in the same shape, so this module asks the gateway and lets its answer
// win for the one vendor it speaks for — pictures, clips, speech, transcription and live calls appear the moment the
// gateway has a channel for them, without a client release.
//
// Failure is not an error here: an unreachable or malformed catalogue keeps the static table, so settings still open
// on a plane and a local build still fills chat and judgement.

import {
  CAPABILITIES,
  OWN_GATEWAY_BUNDLE_ID,
  VENDOR_BUNDLES,
  type AuthKind,
  type Capability,
  type CapabilityDefault,
  type CapabilityModelRoute,
  type CapabilityPrice,
  type CapabilityTier,
  type CapabilityVoice,
  type VendorBundle,
  type VendorUseCase,
} from "./capability-bundles.ts";
import { rechargeUrl } from "../../shared/account-endpoints.mjs";

/** Where the gateway publishes its catalogue. */
export const DEFAULT_CATALOG_URL = "https://apikey.mengbot.com.cn/api/v1/catalog";

/** The env var that points a build at another gateway (staging, a self-hosted instance, a test double). */
export const CATALOG_URL_ENV = "MB_CAPABILITY_CATALOG_URL";

/** How long one answer is reused. The gateway itself caches its upstream facts, so this only bounds staleness here. */
export const CATALOG_TTL_MS = 5 * 60 * 1000;

/** A failed lookup is retried soon: a boot-time network blip must not hide every realtime line for five minutes. */
export const CATALOG_FAILURE_TTL_MS = 2_000;

/** A catalogue must not hold up the settings screen. */
export const CATALOG_TIMEOUT_MS = 3_000;

/** A capability as the gateway describes it. Only the fields we can act on are read. */
interface RemoteCapability {
  base_url?: unknown;
  model?: unknown;
  auth?: unknown;
  protocol?: unknown;
  note?: unknown;
  models?: unknown;
  price?: unknown;
  tiers?: unknown;
  voices?: unknown;
  /** Speech capabilities price and voice each model separately; accept both gateway naming styles. */
  prices?: unknown;
  voicesByModel?: unknown;
  voices_by_model?: unknown;
  formatsByModel?: unknown;
  formats_by_model?: unknown;
  /** Per-model relay transport (realtime). `relays` is the older array form of the same declaration. */
  model_routes?: unknown;
  relays?: unknown;
}

interface RemoteVendor {
  id?: unknown;
  name?: unknown;
  key_url?: unknown;
  docs_url?: unknown;
  capabilities?: unknown;
}

const HTTPS = /^https:\/\//i;
const WSS = /^wss:\/\//i;
const LOCAL_HTTP = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i;

/** The endpoint families a setting can express. Anything else is dropped rather than written as an unknown value. */
const PROTOCOLS = new Set([
  "openai-chat",
  "openai-images",
  "openai-video",
  "ark-task",
  "openai-speech",
  "openai-transcribe",
  "openai-ws",
  "moss",
  "moss-live",
  "seeduplex",
  "seed-realtime",
]);

/** A base address we are willing to write into a setting: TLS, or plain HTTP only for a loopback gateway. */
function safeBaseUrl(value: unknown, realtime: boolean): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed.length > 2048) return null;
  if (HTTPS.test(trimmed)) return trimmed;
  if (realtime && WSS.test(trimmed)) return trimmed;
  if (LOCAL_HTTP.test(trimmed)) return trimmed;
  return null;
}

function text(value: unknown, max = 200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function authOf(value: unknown): AuthKind {
  return value === "app-id-and-token" ? "app-id-and-token" : "bearer";
}

/** A finite, non-negative number, or null. Prices arrive as JSON numbers from the gateway. */
function money(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The per-unit price, kept only when it names a unit and a price. */
function priceOf(input: unknown): CapabilityPrice | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const unit = text(raw.unit, 40);
  const points = money(raw.points);
  if (!unit || points === null) return undefined;
  const cny = money(raw.cny);
  // The gateway writes snake_case; a self-hosted or older build may write camelCase. Accept both.
  const chargedOn = text(raw.chargedOn ?? raw.charged_on, 40);
  const source = text(raw.source, 40);
  return {
    unit,
    points,
    ...(cny !== null ? { cny } : {}),
    ...(chargedOn ? { chargedOn } : {}),
    ...(source ? { source } : {}),
  };
}

/** Model ids the gateway lists for a capability. Kept in order, de-duplicated, bounded. */
function modelsOf(input: unknown): string[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of input.slice(0, 200)) {
    const model = text(value, 120);
    if (!model || seen.has(model)) continue;
    seen.add(model);
    out.push(model);
  }
  return out.length ? out : undefined;
}

/** Price tiers (image economy / quality). A tier without an id, a model or a price is dropped: it cannot be chosen. */
function tiersOf(input: unknown): CapabilityTier[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const out: CapabilityTier[] = [];
  for (const entry of input.slice(0, 8)) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    const id = text(raw.id, 40);
    const label = text(raw.label, 60);
    const model = text(raw.model, 120);
    const points = money(raw.points);
    if (!id || !model || points === null) continue;
    const cny = money(raw.cny);
    out.push({ id, label: label || id, model, points, ...(cny !== null ? { cny } : {}) });
  }
  return out.length ? out : undefined;
}

/** Voice ids a speech capability accepts. */
function voicesOf(input: unknown): CapabilityVoice[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const out: CapabilityVoice[] = [];
  for (const entry of input.slice(0, 64)) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    const id = text(raw.id, 80);
    if (!id) continue;
    out.push({ id, label: text(raw.label, 60) || id });
  }
  return out.length ? out : undefined;
}

/** Per-model price table (`prices`): keeps only model ids with a valid unit+points price. */
function priceMapOf(input: unknown): Record<string, CapabilityPrice> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const out: Record<string, CapabilityPrice> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>).slice(0, 200)) {
    const model = text(key, 120);
    const price = priceOf(value);
    if (model && price) out[model] = price;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Per-model voices (`voicesByModel`): one valid voice list per speech model. */
function voicesByModelOf(input: unknown): Record<string, CapabilityVoice[]> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const out: Record<string, CapabilityVoice[]> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>).slice(0, 200)) {
    const model = text(key, 120);
    const voices = voicesOf(value);
    if (model && voices) out[model] = voices;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Per-model output formats (`formatsByModel`). */
function formatsByModelOf(input: unknown): Record<string, string[]> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>).slice(0, 200)) {
    const model = text(key, 120);
    const formats = stringListOf(value, 20);
    if (model && formats) out[model] = formats;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A relay path the client may later append to the gateway origin: relative, bounded, no query or fragment. */
const RELAY_PATH = /^\/[A-Za-z0-9._~/-]{1,299}$/;
function relayPathOf(value: unknown): string | undefined {
  const path = text(value, 300);
  const traversal = path.split("/").some((segment) => segment === "." || segment === "..");
  return RELAY_PATH.test(path) && !path.includes("//") && !traversal ? path : undefined;
}

/** One model-level transport declaration; null when it does not even name a model and a protocol. */
function modelRouteOf(model: string, value: unknown): [string, CapabilityModelRoute] | null {
  if (!model || !value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const protocol = text(raw.protocol, 40);
  if (!protocol) return null;
  const path = relayPathOf(raw.path);
  const wireModel = text(raw.wire_model ?? raw.wireModel, 120);
  const reason = text(raw.reason ?? raw.availabilityReason, 300);
  const driver = text(raw.driver, 40);
  const engine = text(raw.engine, 40);
  const billing = text(raw.billing, 60);
  const supports = raw.supports && typeof raw.supports === "object" && !Array.isArray(raw.supports) ? raw.supports as Record<string, unknown> : undefined;
  const supportsVideo = typeof raw.supports_video === "boolean" ? raw.supports_video : typeof supports?.video === "boolean" ? supports.video : undefined;
  return [model, {
    protocol,
    ...(driver ? { driver } : {}),
    ...(engine ? { engine } : {}),
    ...(path ? { path } : {}),
    ...(wireModel ? { wireModel } : {}),
    ...(supportsVideo !== undefined ? { supportsVideo } : {}),
    ...(billing ? { billing } : {}),
    // Readiness is never inferred: only an explicit boolean true from the gateway is available.
    available: raw.available === true,
    ...(reason ? { reason } : {}),
  }];
}

/** Per-model routes from `model_routes` (keyed by model), or from the `relays` array older gateway builds sent. */
function modelRoutesOf(entry: RemoteCapability): Readonly<Record<string, CapabilityModelRoute>> | undefined {
  const out: Record<string, CapabilityModelRoute> = {};
  const add = (route: [string, CapabilityModelRoute] | null): void => {
    if (route && !out[route[0]]) out[route[0]] = route[1];
  };
  const routes = entry.model_routes;
  if (routes && typeof routes === "object" && !Array.isArray(routes)) {
    for (const [key, value] of Object.entries(routes as Record<string, unknown>).slice(0, 200)) {
      const raw = value as Record<string, unknown> | null;
      // The map key is the public model id the client asks for; the route's own `model` is the same id when present.
      add(modelRouteOf(text(key, 120) || text(raw?.model, 120), value));
    }
  }
  if (!Object.keys(out).length && Array.isArray(entry.relays)) {
    for (const value of entry.relays.slice(0, 200)) {
      const raw = value as Record<string, unknown> | null;
      add(modelRouteOf(text(raw?.model, 120), value));
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/** One vendor's capabilities, keeping only entries a setting can actually call. */
function capabilitiesOf(input: unknown): Partial<Record<Capability, CapabilityDefault>> {
  const out: Partial<Record<Capability, CapabilityDefault>> = {};
  if (!input || typeof input !== "object") return out;
  for (const capability of CAPABILITIES) {
    const entry = (input as Record<string, RemoteCapability>)[capability];
    if (!entry || typeof entry !== "object") continue;
    const realtime = capability === "realtime";
    const baseUrl = safeBaseUrl(entry.base_url, realtime);
    const model = text(entry.model, 120);
    if (!baseUrl || !model) continue;
    const note = text(entry.note, 400);
    const protocol = text(entry.protocol, 40);
    const price = priceOf(entry.price);
    const tiers = tiersOf(entry.tiers);
    const models = modelsOf(entry.models);
    const voices = voicesOf(entry.voices);
    const speech = capability === "tts" || capability === "asr";
    const modelPrices = speech ? priceMapOf(entry.prices) : undefined;
    const modelVoices = speech ? voicesByModelOf(entry.voicesByModel ?? entry.voices_by_model) : undefined;
    const modelFormats = speech ? formatsByModelOf(entry.formatsByModel ?? entry.formats_by_model) : undefined;
    const modelRoutes = modelRoutesOf(entry);
    out[capability] = {
      baseUrl,
      model,
      auth: authOf(entry.auth),
      ...(PROTOCOLS.has(protocol) ? { protocol } : {}),
      ...(note ? { note } : {}),
      ...(price ? { price } : {}),
      ...(tiers ? { tiers } : {}),
      ...(models ? { models } : {}),
      ...(voices ? { voices } : {}),
      ...(modelPrices ? { modelPrices } : {}),
      ...(modelVoices ? { modelVoices } : {}),
      ...(modelFormats ? { modelFormats } : {}),
      ...(modelRoutes ? { modelRoutes } : {}),
    };
  }
  return out;
}

function stringListOf(value: unknown, max: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.flatMap((item) => { const v = text(item, max); return v ? [v] : []; }).slice(0, 100);
  return out.length ? out : undefined;
}

/** Gateway-published use-case groups (`use_case_groups` / `use_case_types`): labels, order and model membership stay data. */
export function useCasesOfCatalog(input: unknown): VendorUseCase[] {
  if (!Array.isArray(input)) return [];
  const out: VendorUseCase[] = [];
  for (const value of input.slice(0, 32)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const raw = value as Record<string, unknown>;
    const id = text(raw.id, 100);
    if (!id) continue;
    const order = typeof raw.order === "number" && Number.isFinite(raw.order) ? raw.order : undefined;
    const title = text(raw.title, 160) || undefined;
    const kind = text(raw.kind, 60) || undefined;
    const description = text(raw.description, 600) || undefined;
    const role = text(raw.role, 60) || undefined;
    const apiCapability = text(raw.api_capability, 40) || undefined;
    const realtimeApi = text(raw.realtime_api, 200) || undefined;
    const models = stringListOf(raw.models, 120);
    const protocols = stringListOf(raw.protocols, 60);
    const realtimeApis = stringListOf(raw.realtime_apis, 200);
    const voiceFrontends = stringListOf(raw.voice_frontends, 120);
    out.push({
      id,
      ...(order !== undefined ? { order } : {}),
      ...(title ? { title } : {}),
      ...(kind ? { kind } : {}),
      ...(description ? { description } : {}),
      ...(models ? { models } : {}),
      ...(role ? { role } : {}),
      ...(apiCapability ? { apiCapability } : {}),
      ...(realtimeApi ? { realtimeApi } : {}),
      ...(realtimeApis ? { realtimeApis } : {}),
      ...(protocols ? { protocols } : {}),
      ...(voiceFrontends ? { voiceFrontends } : {}),
    });
  }
  return out;
}

/**
 * The gateway's own vendor entry, as a bundle the table can merge.
 * Returns null when the catalogue has no entry for us, or one we cannot use at all.
 */
export function remoteBundleFromCatalog(catalog: unknown): VendorBundle | null {
  const vendors = (catalog as { vendors?: unknown })?.vendors;
  if (!Array.isArray(vendors)) return null;
  const wanted = vendors.find((vendor: RemoteVendor) => text(vendor?.id, 40) === OWN_GATEWAY_BUNDLE_ID) as RemoteVendor | undefined;
  if (!wanted) return null;
  const capabilities = capabilitiesOf(wanted.capabilities);
  if (!Object.keys(capabilities).length) return null;
  const keyUrl = text(wanted.key_url, 400);
  const docsUrl = text(wanted.docs_url, 400);
  const record = catalog && typeof catalog === "object" && !Array.isArray(catalog) ? catalog as Record<string, unknown> : undefined;
  const useCases = useCasesOfCatalog(record?.use_case_groups ?? record?.use_case_types);
  return {
    id: OWN_GATEWAY_BUNDLE_ID,
    name: text(wanted.name, 80) || "MengBot 聚合（自建）",
    keyUrl: HTTPS.test(keyUrl) ? keyUrl : rechargeUrl(),
    docsUrl: HTTPS.test(docsUrl) ? docsUrl : "https://mengbot.com.cn/docs/capabilities",
    capabilities,
    ...(useCases.length ? { useCases } : {}),
  };
}

/**
 * The static table with the gateway's answer taking its place. Order is the table's, so our own vendor stays first
 * and the settings screen keeps opening on it; a remote entry for a vendor we do not list is appended.
 */
export function mergeBundles(local: readonly VendorBundle[], remote: VendorBundle | null): readonly VendorBundle[] {
  if (!remote) return local;
  const merged = local.map((bundle) => (bundle.id === remote.id ? remote : bundle));
  if (!merged.some((bundle) => bundle.id === remote.id)) merged.push(remote);
  return merged;
}

export interface BundleSourceOptions {
  /** Settings screen calls this on every open; tests pass a stub. */
  fetchImpl?: typeof fetch;
  url?: string;
  ttlMs?: number;
  failureTtlMs?: number;
  timeoutMs?: number;
  now?: () => number;
  local?: readonly VendorBundle[];
}

export interface BundleSource {
  /** The table to draw: the gateway's answer when it arrives in time, the static one otherwise. Never throws. */
  bundles(): Promise<readonly VendorBundle[]>;
  /** Drops the cached answer, so the next call asks again (settings refresh, gateway switched). */
  invalidate(): void;
  /** Where the last answer came from: our gateway, or the table compiled into this build. */
  origin?(): "aggregate" | "static";
}

let sharedSource: BundleSource | undefined;

/** One catalogue for the whole server: the settings route and the model resolver must see the same answer. */
export function defaultBundleSource(): BundleSource {
  sharedSource ??= createBundleSource();
  return sharedSource;
}

export function catalogUrlOf(env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env[CATALOG_URL_ENV] ?? "").trim();
  if (!configured) return DEFAULT_CATALOG_URL;
  return safeBaseUrl(configured, true) ?? DEFAULT_CATALOG_URL;
}

export function createBundleSource(options: BundleSourceOptions = {}): BundleSource {
  const url = options.url ?? catalogUrlOf();
  const ttlMs = options.ttlMs ?? CATALOG_TTL_MS;
  const failureTtlMs = options.failureTtlMs ?? CATALOG_FAILURE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? CATALOG_TIMEOUT_MS;
  const local = options.local ?? VENDOR_BUNDLES;
  const now = options.now ?? (() => Date.now());

  let cached: { at: number; value: readonly VendorBundle[]; ok: boolean } | null = null;
  let lastGood: readonly VendorBundle[] | null = null;
  let inflight: Promise<readonly VendorBundle[]> | null = null;
  let origin: "aggregate" | "static" = "static";

  const load = async (): Promise<{ ok: boolean; value: readonly VendorBundle[] }> => {
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    try {
      const res = await fetchImpl(url, {
        headers: { accept: "application/json", "user-agent": "MengBot" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return { ok: false, value: lastGood ?? local };
      const remote = remoteBundleFromCatalog(await res.json());
      if (!remote) return { ok: false, value: lastGood ?? local };
      const merged = mergeBundles(local, remote);
      lastGood = merged;
      origin = "aggregate";
      return { ok: true, value: merged };
    } catch {
      return { ok: false, value: lastGood ?? local };
    }
  };

  return {
    async bundles() {
      const windowMs = cached?.ok ? ttlMs : failureTtlMs;
      if (cached && now() - cached.at < windowMs) return cached.value;
      // Two screens opening at once ask once, not twice.
      if (!inflight) {
        inflight = load().then((result) => {
          cached = { at: now(), value: result.value, ok: result.ok };
          if (!result.ok) origin = lastGood ? "aggregate" : "static";
          inflight = null;
          return result.value;
        }).catch(() => {
          cached = { at: now(), value: lastGood ?? local, ok: false };
          origin = lastGood ? "aggregate" : "static";
          inflight = null;
          return cached.value;
        });
      }
      return inflight;
    },
    origin() { return origin; },
    invalidate() {
      cached = null;
      inflight = null;
      lastGood = null;
      origin = "static";
    },
  };
}
