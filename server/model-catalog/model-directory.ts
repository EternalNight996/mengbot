// The gateway's public model catalogue (GET /api/v1/models?include=all): what each realtime model speaks and
// how it is priced. The routing catalogue (`/v1/catalog`, see bundles-remote.ts) says which relay path a model
// is mounted on and whether that relay is available; this directory supplies the per-model pricing the
// resolver, the live-call readout and the model picker all display. Nothing here contacts a vendor or holds a
// credential: the public directory needs none, and a failed read is cached for a short time instead of blocking.

/** Where the gateway publishes its prompt-visible model directory. */
export const DEFAULT_MODELS_DIRECTORY_URL = "https://apikey.mengbot.com.cn/api/v1/models?include=all";

/** Points a build (staging, a local gateway, a test double) at another directory. Must be https (or loopback http). */
export const MODELS_DIRECTORY_URL_ENV = "MB_MODEL_DIRECTORY_URL";

/** How long one good answer is reused. */
export const MODEL_DIRECTORY_TTL_MS = 5 * 60_000;
/** A failed read is remembered only briefly, so a boot-time network blip heals on the next refresh. */
export const MODEL_DIRECTORY_FAILURE_TTL_MS = 3_000;
/** A slow directory never holds up boot, a settings screen or a live call. */
export const MODEL_DIRECTORY_TIMEOUT_MS = 3_000;

export interface ModelPricingComponent {
  /** Gateway meter or tier id, for example `audio_output`, `voice`, `video`, `active`. */
  readonly meter: string;
  readonly label?: string;
  /** CNY price for one `unit`; finite and non-negative. */
  readonly priceCny: number;
  readonly unit: string;
}

/** Per-model pricing as the gateway declares it under `pricing`. Components keep their declared order. */
export interface ModelPricing {
  readonly unit?: string;
  /** ISO money code declared by the directory, for example CNY. */
  readonly currency?: string;
  /** `official_tokens` (Seeduplex), `official_voice_video` (SeedRealtime), `active_standby` (MOSS), ... */
  readonly billingMode?: string;
  readonly official?: boolean;
  readonly markupPercent?: number;
  /** `pricing.current.per_unit`, used by per-unit models such as TTS (per 1k chars) and ASR (per minute). */
  readonly perUnit?: number;
  readonly components: readonly ModelPricingComponent[];
  readonly tiers: readonly ModelPricingComponent[];
  /** Gateway-written tier summary. Only a fallback for shapes this formatter does not recognise. */
  readonly summary?: string;
}

/** `x_realtime`: the wire facts a gateway model declares. Absent fields stay absent; nothing is inferred. */
export interface ModelDirectoryRealtime {
  readonly protocol?: string;
  readonly driver?: string;
  readonly engine?: string;
  /** Gateway-relative relay path, already validated (no query, fragment or traversal). */
  readonly path?: string;
  readonly wireModel?: string;
  readonly supportsVideo?: boolean;
  readonly supportsAudio?: boolean;
  readonly billing?: string;
  readonly officialName?: string;
}

/** One use-case tag the gateway publishes on a model (`x_use_cases`). */
export interface ModelUseCaseRef {
  readonly id: string;
  readonly title?: string;
  readonly kind?: string;
  readonly order?: number;
  readonly role?: string;
  readonly primary?: boolean;
}

/** One model the gateway's directory lists. */
export interface ModelDirectoryEntry {
  readonly id: string;
  readonly capability?: string;
  readonly xProtocol?: string;
  readonly realtime?: ModelDirectoryRealtime;
  readonly pricing?: ModelPricing;
  readonly useCases?: readonly ModelUseCaseRef[];
}

const MODEL_ID = /^[A-Za-z0-9._:/-]{1,120}$/;
const PROTOCOL = /^[A-Za-z0-9._-]{1,40}$/;
const METER = /^[A-Za-z0-9_.:-]{1,64}$/;
const UNIT = /^[A-Za-z0-9_./-]{1,40}$/;
const WIRE_MODEL = /^[A-Za-z0-9._:-]{1,80}$/;
const RELAY_PATH = /^\/[A-Za-z0-9._~/-]{1,299}$/;

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const text = (value: unknown, max = 200): string => typeof value === "string" ? value.trim().slice(0, max) : "";
const safe = (value: unknown, pattern: RegExp, max = 80): string => {
  const raw = text(value, max);
  return pattern.test(raw) ? raw : "";
};
const money = (value: unknown): number | undefined => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

function relayPathOf(value: unknown): string | undefined {
  const path = text(value, 300);
  const traversal = path.split("/").some((segment) => segment === "." || segment === "..");
  return RELAY_PATH.test(path) && !path.includes("//") && !traversal ? path : undefined;
}

/** Components (`meter`, `price_cny`) and offer tiers (`tier`, `cny`) share one shape here. */
function priceRowsOf(input: unknown): ModelPricingComponent[] {
  if (!Array.isArray(input)) return [];
  const out: ModelPricingComponent[] = [];
  for (const raw of input.slice(0, 32)) {
    const row = record(raw);
    if (!row) continue;
    // Offer tiers carry both a short `tier` key (active, standby, voice, video, input_text, ...) and sometimes a
    // namespaced `meter` (realtime.active_minute); the short key is the stable label the formatter routes on.
    const rawMeter = safe(row.tier ?? row.meter ?? row.id, METER, 64);
    const meter = rawMeter === "realtime.active_minute" ? "active" : rawMeter === "realtime.standby_minute" ? "standby" : rawMeter;
    const priceCny = money(row.price_cny ?? row.cny ?? row.price);
    const unit = safe(row.unit, UNIT, 40);
    if (!meter || priceCny === undefined || !unit) continue;
    const label = text(row.label, 80);
    out.push({ meter, ...(label ? { label } : {}), priceCny, unit });
  }
  return out;
}

/** Reads a `pricing` object from /v1/models or the same object embedded in an offer row. */
export function pricingFromApi(input: unknown, billingHint?: string): ModelPricing | undefined {
  const raw = record(input);
  if (!raw) return undefined;
  const current = record(raw.current);
  const tiered = record(raw.tiered);
  const components = priceRowsOf(raw.components);
  const tiers = priceRowsOf(tiered?.tiers);
  const perUnit = money(current?.per_unit);
  const unit = safe(raw.unit, UNIT, 40) || undefined;
  const hint = safe(billingHint, PROTOCOL, 40) || undefined;
  const billingMode = safe(raw.billing_mode, PROTOCOL, 40) || hint;
  const summary = text(tiered?.summary, 240) || undefined;
  const standard = record(raw.standard);
  const official = typeof raw.official === "boolean" ? raw.official : typeof standard?.official === "boolean" ? standard.official : undefined;
  const markupPercent = money(raw.markup_percent) ?? money(standard?.markup_percent);
  const currency = safe(raw.currency, UNIT, 12) || undefined;
  // A price needs at least one readable number or tier; a bare unit or billing hint is not a price.
  if (!components.length && !tiers.length && perUnit === undefined && !summary) return undefined;
  return {
    ...(unit ? { unit } : {}),
    ...(currency ? { currency } : {}),
    ...(billingMode ? { billingMode } : {}),
    ...(official !== undefined ? { official } : {}),
    ...(markupPercent !== undefined ? { markupPercent } : {}),
    ...(perUnit !== undefined ? { perUnit } : {}),
    components,
    tiers,
    ...(summary ? { summary } : {}),
  };
}

const UNIT_SUFFIX: Readonly<Record<string, string>> = { minute: "分钟", second: "秒", "1k_chars": "千字", image: "张", "1M_tokens": "M" };
const unitSuffix = (unit: string | undefined): string => unit ? UNIT_SUFFIX[unit] ?? (UNIT.test(unit) ? unit : "次") : "次";
/** Trims trailing zeros so official token prices read ¥10, ¥80, ¥300. */
const compact = (value: number): string => value.toFixed(4).replace(/\.?0+$/, "");
const fixed2 = (value: number): string => value.toFixed(2);

/** Short names for Seeduplex's official token meters; an unknown meter keeps the gateway's own label. */
const TOKEN_METER_NAMES: Readonly<Record<string, string>> = {
  input_text: "文本入",
  audio_input: "音频入",
  cached_input: "缓存",
  output_text: "文本出",
  audio_output: "音频出",
};
const VOICE_METER_NAMES: Readonly<Record<string, string>> = { voice: "仅语音", video: "视频含语音", active: "活跃", standby: "待机" };

const rowsFor = (pricing: ModelPricing): readonly ModelPricingComponent[] => pricing.components.length ? pricing.components : pricing.tiers;

/**
 * The price sentence shown for one model, built from the directory's own numbers and never from a fixed rate:
 *  - official token billing (Seeduplex): `官方 tokens 原价：文本入 ¥10/M · …；按实际用量扣余额`;
 *  - voice/video per minute (SeedRealtime): `仅语音 ¥0.20/分钟；视频含语音 ¥0.40/分钟`;
 *  - active/standby per minute (MOSS): `活跃 ¥0.25/分钟` plus `、待机 ¥0.05/分钟` when the directory prices standby;
 *  - any other per-unit model (TTS/ASR): `¥0.10/千字`, `¥0.02/分钟`, …
 * Returns undefined when the directory gave nothing a person can read; callers then omit the price instead of inventing one.
 */
export function formatModelPricing(pricing: ModelPricing | undefined): string | undefined {
  if (!pricing) return undefined;
  const rows = rowsFor(pricing);
  const mode = pricing.billingMode ?? "";
  const tokens = mode === "official_tokens" || (mode === "" && pricing.unit === "1M_tokens" && rows.some((row) => row.meter in TOKEN_METER_NAMES));
  if (tokens) {
    const parts = rows.flatMap((row) => {
      const name = TOKEN_METER_NAMES[row.meter] ?? row.label ?? row.meter;
      return [ `${name} ¥${compact(row.priceCny)}/${unitSuffix(row.unit)}` ];
    });
    if (!parts.length) return undefined;
    return `官方 tokens 原价：${parts.join(" · ")}；按实际用量扣余额`;
  }
  const voiceVideo = mode === "official_voice_video" || rows.some((row) => row.meter === "voice" || row.meter === "video");
  if (voiceVideo) {
    const parts = rows
      .filter((row) => row.meter === "voice" || row.meter === "video")
      .map((row) => `${VOICE_METER_NAMES[row.meter] ?? row.label ?? row.meter} ¥${fixed2(row.priceCny)}/${unitSuffix(row.unit)}`);
    if (parts.length) return parts.join("；");
  }
  const activeStandby = mode === "active_standby" || rows.some((row) => row.meter === "active" || row.meter === "standby");
  if (activeStandby) {
    const active = rows.find((row) => row.meter === "active");
    const standby = rows.find((row) => row.meter === "standby");
    const parts: string[] = [];
    if (active) parts.push(`活跃 ¥${fixed2(active.priceCny)}/${unitSuffix(active.unit)}`);
    else if (pricing.perUnit !== undefined) parts.push(`活跃 ¥${fixed2(pricing.perUnit)}/${unitSuffix(pricing.unit)}`);
    if (standby) parts.push(`待机 ¥${fixed2(standby.priceCny)}/${unitSuffix(standby.unit)}`);
    if (parts.length) return parts.join("、");
  }
  if (pricing.perUnit !== undefined) return `¥${fixed2(pricing.perUnit)}/${unitSuffix(pricing.unit)}`;
  if (rows.length && mode === "") {
    // Unknown per-unit shape: show each declared row, still from the directory's own numbers.
    return rows.map((row) => `${row.label ?? row.meter} ¥${compact(row.priceCny)}/${unitSuffix(row.unit)}`).join(" · ");
  }
  return pricing.summary || undefined;
}

function realtimeOf(raw: unknown): ModelDirectoryRealtime | undefined {
  const input = record(raw);
  if (!input) return undefined;
  const protocol = safe(input.protocol, PROTOCOL, 40) || undefined;
  const driver = safe(input.driver, PROTOCOL, 40) || undefined;
  const engine = safe(input.engine, PROTOCOL, 40) || undefined;
  const path = relayPathOf(input.path);
  const wireModel = safe(input.wire_model ?? input.wireModel, WIRE_MODEL, 80) || undefined;
  const supports = record(input.supports);
  const supportsVideo = typeof input.supports_video === "boolean" ? input.supports_video : typeof supports?.video === "boolean" ? supports.video : undefined;
  const supportsAudio = typeof supports?.audio === "boolean" ? supports.audio : undefined;
  const billing = safe(input.billing, PROTOCOL, 40) || undefined;
  const officialName = text(input.official_name, 80) || undefined;
  const out: ModelDirectoryRealtime = {
    ...(protocol ? { protocol } : {}),
    ...(driver ? { driver } : {}),
    ...(engine ? { engine } : {}),
    ...(path ? { path } : {}),
    ...(wireModel ? { wireModel } : {}),
    ...(supportsVideo !== undefined ? { supportsVideo } : {}),
    ...(supportsAudio !== undefined ? { supportsAudio } : {}),
    ...(billing ? { billing } : {}),
    ...(officialName ? { officialName } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/** Reads the gateway's per-model use-case tags; only bounded, well-formed entries survive. */
export function modelUseCasesOf(input: unknown): ModelUseCaseRef[] {
  if (!Array.isArray(input)) return [];
  const out: ModelUseCaseRef[] = [];
  for (const raw of input.slice(0, 16)) {
    const row = record(raw);
    if (!row) continue;
    const id = safe(row.id, /^[A-Za-z0-9_.:-]{1,100}$/, 100);
    if (!id) continue;
    const title = text(row.title, 120) || undefined;
    const kind = safe(row.kind, PROTOCOL, 40) || undefined;
    const order = typeof row.order === "number" && Number.isFinite(row.order) ? row.order : undefined;
    const role = safe(row.role, PROTOCOL, 40) || undefined;
    const primary = typeof row.primary === "boolean" ? row.primary : undefined;
    out.push({ id, ...(title ? { title } : {}), ...(kind ? { kind } : {}), ...(order !== undefined ? { order } : {}), ...(role ? { role } : {}), ...(primary !== undefined ? { primary } : {}) });
  }
  return out;
}

/** Validates one `/v1/models?include=all` answer into entries keyed by public model id. Invalid rows are dropped. */
export function parseModelsDirectory(body: unknown): ReadonlyMap<string, ModelDirectoryEntry> {
  const out = new Map<string, ModelDirectoryEntry>();
  const list = Array.isArray(body) ? body : record(body)?.data;
  if (!Array.isArray(list)) return out;
  for (const raw of list.slice(0, 1000)) {
    const item = record(raw);
    if (!item) continue;
    const id = safe(item.id, MODEL_ID, 120);
    if (!id) continue;
    const realtime = realtimeOf(item.x_realtime);
    const xProtocol = safe(item.x_protocol, PROTOCOL, 40) || undefined;
    const capability = safe(item.x_capability, PROTOCOL, 40) || undefined;
    const pricing = pricingFromApi(item.pricing, realtime?.billing);
    const useCases = modelUseCasesOf(item.x_use_cases);
    if (!realtime && !xProtocol && !pricing) continue;
    out.set(id, {
      id,
      ...(capability ? { capability } : {}),
      ...(xProtocol ? { xProtocol } : {}),
      ...(realtime ? { realtime } : {}),
      ...(pricing ? { pricing } : {}),
      ...(useCases.length ? { useCases } : {}),
    });
  }
  return out;
}

/** The formatted price sentence for one directory entry, or undefined when the directory priced nothing readable. */
export function modelPriceLabel(entry: ModelDirectoryEntry | undefined): string | undefined {
  return entry ? formatModelPricing(entry.pricing) : undefined;
}

export interface ModelDirectoryOptions {
  /** Tests pass a stub; production uses global fetch. */
  fetchImpl?: typeof fetch;
  url?: string;
  ttlMs?: number;
  failureTtlMs?: number;
  timeoutMs?: number;
  now?: () => number;
}

export interface ModelDirectorySource {
  /** The directory, from the gateway while its answer is fresh; the last good answer (or empty) after a failure. Never throws. */
  models(): Promise<ReadonlyMap<string, ModelDirectoryEntry>>;
  /** The last answer this source holds, synchronously, for call sites that cannot await. */
  peek(): ReadonlyMap<string, ModelDirectoryEntry>;
  /** Where the last answer came from: the gateway, or no good answer yet. */
  origin(): "aggregate" | "empty";
  invalidate(): void;
}

export function modelsDirectoryUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env[MODELS_DIRECTORY_URL_ENV] ?? "").trim();
  if (!configured) return DEFAULT_MODELS_DIRECTORY_URL;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (url.protocol === "https:" || (url.protocol === "http:" && loopback)) return configured;
  } catch { /* fall through to the public directory */ }
  return DEFAULT_MODELS_DIRECTORY_URL;
}

const EMPTY: ReadonlyMap<string, ModelDirectoryEntry> = new Map();

/** One cached reader over the gateway model directory. Bounded TTL, short failure cache, never throws. */
export function createModelDirectorySource(options: ModelDirectoryOptions = {}): ModelDirectorySource {
  const url = options.url ?? modelsDirectoryUrl();
  const ttlMs = options.ttlMs ?? MODEL_DIRECTORY_TTL_MS;
  const failureTtlMs = options.failureTtlMs ?? MODEL_DIRECTORY_FAILURE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? MODEL_DIRECTORY_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());
  let cached: { at: number; value: ReadonlyMap<string, ModelDirectoryEntry>; ok: boolean } | null = null;
  let lastGood: ReadonlyMap<string, ModelDirectoryEntry> = EMPTY;
  let inflight: Promise<ReadonlyMap<string, ModelDirectoryEntry>> | null = null;

  const load = async (): Promise<{ ok: boolean; value: ReadonlyMap<string, ModelDirectoryEntry> }> => {
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    try {
      const res = await fetchImpl(url, {
        headers: { accept: "application/json", "user-agent": "MengBot" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return { ok: false, value: lastGood };
      const parsed = parseModelsDirectory(await res.json());
      // An empty or malformed answer is a failure, not a directory that says nothing is sold.
      if (!parsed.size) return { ok: false, value: lastGood };
      lastGood = parsed;
      return { ok: true, value: parsed };
    } catch {
      return { ok: false, value: lastGood };
    }
  };

  return {
    async models() {
      if (cached && now() - cached.at < (cached.ok ? ttlMs : failureTtlMs)) return cached.value;
      if (!inflight) {
        inflight = load().then((result) => {
          cached = { at: now(), value: result.value, ok: result.ok };
          inflight = null;
          return result.value;
        });
      }
      return inflight;
    },
    peek() { return cached?.value ?? lastGood; },
    origin() { return lastGood.size ? "aggregate" : "empty"; },
    invalidate() { cached = null; inflight = null; lastGood = EMPTY; },
  };
}

let shared: ModelDirectorySource | undefined;
/** One directory for the whole server: the resolver, the live readout and the model picker see the same answer. */
export function defaultModelDirectorySource(): ModelDirectorySource {
  shared ??= createModelDirectorySource();
  return shared;
}

/** Asks once and keeps the answer; never throws and never blocks the caller. */
export function warmModelDirectory(source: ModelDirectorySource = defaultModelDirectorySource()): Promise<ReadonlyMap<string, ModelDirectoryEntry>> {
  return source.models().catch(() => source.peek());
}

// Tests inject a fixed directory here; production reads the shared cached source.
let injected: ReadonlyMap<string, ModelDirectoryEntry> | null = null;

/** What synchronous call sites see: the injected test directory, else the last answer the gateway gave. */
export function peekModelDirectory(): ReadonlyMap<string, ModelDirectoryEntry> {
  return injected ?? shared?.peek() ?? EMPTY;
}

/** Tests only: pass raw directory rows (same shape as /v1/models data) to fix pricing, or null to restore the shared source. */
export function setModelDirectoryForTesting(rows: readonly unknown[] | null): void {
  injected = rows === null ? null : parseModelsDirectory({ data: rows });
}
