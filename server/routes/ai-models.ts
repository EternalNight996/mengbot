// The aggregate's real model list for the five AI settings capabilities. The settings screen no
// longer carries a hand-written catalogue: it asks this route, which reads the gateway's own
// /v1/catalog (through model-catalog/bundles-remote). A static answer is labelled as offline.
import { PASS, type RouteHandler } from "./table.ts";
import { aggregateEntries, aggregatePriceLabel, aggregateUseCases, aiCatalogSnapshot, gatewayCredential, ownChatModels, recentAiSelections, warmAiCatalog } from "../ai-model-resolver.ts";
import { defaultModelDirectorySource, formatModelPricing, pricingFromApi, warmModelDirectory } from "../model-catalog/model-directory.ts";
import { defaultBundleSource } from "../model-catalog/bundles-remote.ts";
import { defaultActionBrainSource, warmActionBrainDirectory } from "../live/action-brain.ts";
import { loadConfig } from "../config.ts";
import { configuredBaseOfferedModelIds, configuredOfferedModelIds, describeSelfModelType } from "../self-model-types.ts";
import { EXTRA_DESKTOP_ACTION_MODELS } from "../../shared/live-call-wire.ts";

/** The chat models the person configured themselves, listed only when they asked for one by name. */
function ownChatRows(options: { includeAccountInstance?: boolean } = {}): Array<Record<string, unknown>> {
  try {
    const cfg = loadConfig();
    return ownChatModels(cfg)
      // The app-managed account instance is not one of the person's own providers: it only exists
      // while a MengBot credential does, so a signed-out workspace never lists it as an own model.
      .filter((entry) => options.includeAccountInstance !== false || entry.instanceId !== "mengbotAccount")
      .map((entry) => {
        const instance = cfg.instances?.[entry.instanceId];
        const type = describeSelfModelType({ instanceId: entry.instanceId, driverKind: instance?.driver, access: instance?.access }, instance?.modelTypes, entry.model);
        return {
          id: entry.id,
          model: entry.model,
          label: entry.label,
          provider: entry.instanceId,
          operation: "chat" as const,
          source: "own" as const,
          connected: true,
          ...type,
        };
      });
  } catch {
    // A config that cannot be read is not a reason to empty the aggregate's own list.
    return [];
  }
}

/** Generic self-configured models explicitly declared `realtime` on an instance that can really dial pinned calls. */
function ownRealtimeRows(liveModels?: (instanceId: string) => readonly string[] | undefined): Array<Record<string, unknown>> {
  try {
    const cfg = loadConfig();
    const rows: Array<Record<string, unknown>> = [];
    for (const [instanceId, instance] of Object.entries(cfg.instances ?? {})) {
      if (!instance || instance.enabled === false || instance.hidden === true) continue;
      // Only models the saved configuration currently offers (default / manual extras / fixed lists) may be advertised;
      // orphan keys left behind by edits or a changed catalog are ignored rather than dialed.
      const knownModels = configuredOfferedModelIds(instance);
      const baseModels = configuredBaseOfferedModelIds(instance);
      const live = liveModels?.(instanceId);
      for (const modelId of Object.keys(instance.modelTypes ?? {})) {
        const model = modelId.trim();
        if (!model || instance.disabledModels?.includes(model) || !knownModels.has(model)) continue;
        // A registry-discovered model stored in typedModels is only advertised while the live registry still offers it.
        if (!baseModels.has(model) && live && !live.some((id) => id.trim() === model)) continue;
        const type = describeSelfModelType({ instanceId, driverKind: instance.driver, access: instance.access }, instance.modelTypes, model);
        if (type.modelType !== "realtime" || !type.routable) continue;
        rows.push({
          id: `own:${instanceId}/${model}`, model, label: `${instance.displayName?.trim() || instanceId} · ${model}`,
          provider: instanceId, operation: "call" as const, source: "own" as const, connected: true, ...type,
        });
      }
    }
    return rows.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  } catch {
    return [];
  }
}

function money(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** The word after the slash in a price. One table, so /v1/models and the offers list never disagree. */
export function priceUnitLabel(unit: unknown): string {
  if (unit === "image") return "张";
  if (unit === "1k_chars") return "千字";
  if (unit === "minute") return "分钟";
  if (unit === "second") return "秒";
  return "次";
}

function priceText(entry: Record<string, unknown>): string | undefined {
  const pricing = entry.pricing as Record<string, unknown> | undefined;
  if (!pricing) return undefined;
  const current = pricing.current as Record<string, unknown> | undefined;
  if (!current) return undefined;
  const perUnit = money(current.per_unit);
  if (perUnit !== null) return `¥${perUnit.toFixed(2)}/${priceUnitLabel(pricing.unit)}`;
  const input = money(current.input_cache_miss);
  const output = money(current.output);
  if (input !== null && output !== null) return `¥${input.toFixed(2)}/M · ¥${output.toFixed(2)}/M`;
  return undefined;
}

/** Human price from the offers table, which is the same source the pricing page reads. */
function offerPrice(item: Record<string, unknown>, operation?: CatalogOperation): string | undefined {
  const price = item.price as Record<string, unknown> | undefined;
  if (!price || price.priced !== true) return undefined;
  const cny = price.retailCny as Record<string, unknown> | undefined;
  const input = money(cny?.input);
  const output = money(cny?.output);
  if (input !== null && output !== null) return `¥${input.toFixed(2)}/M · ¥${output.toFixed(2)}/M`;
  // Realtime offers carry official per-token / per-minute components instead of one flat rate. Format them with the
  // same directory formatter the live readout uses, so a token-billed model never shows its first tier as a flat price.
  if (operation === "call") {
    const realtime = item.realtime as Record<string, unknown> | undefined;
    const structured = formatModelPricing(pricingFromApi(price, typeof realtime?.billing === "string" ? realtime.billing : undefined));
    if (structured) return structured;
  }
  const unitCny = money(price.cny);
  if (unitCny !== null) return `¥${unitCny.toFixed(2)}/${priceUnitLabel(price.unit)}`;
  return undefined;
}

type CatalogOperation = "chat" | "image" | "video" | "call" | "tts" | "asr" | "judge";

function availabilityText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * One aggregate offer → one wire row. Pure so the wire contract is testable without credentials/fetch.
 * `available` is always a boolean and is true only when apikey explicitly says true AND this build can run
 * the model (see withClientReadiness). Readiness/health objects are never upgraded here.
 */
const CALL_PURPOSE_KINDS = new Set(["realtime_audio_video", "realtime_voice_only"]);
const CALL_PURPOSE_IDS = new Set(["realtime_camera_conversation", "voice_only_assistant_control"]);

/** Purpose labels for the realtime call shelf, read from the gateway's use_case_groups first; legacy regex fallback. */
function callPurposeFields(model: string): Record<string, unknown> {
  const group = aggregateUseCases().find((useCase) => useCase.models?.includes(model)
    && ((useCase.kind !== undefined && CALL_PURPOSE_KINDS.has(useCase.kind)) || CALL_PURPOSE_IDS.has(useCase.id)));
  if (group) {
    return {
      purpose: group.id,
      ...(group.title ? { purposeLabel: group.title } : {}),
      ...(group.order !== undefined ? { purposeOrder: group.order } : {}),
    };
  }
  if (/seed-realtime/i.test(model)) return { purpose: "realtime_camera_conversation", purposeLabel: "原生实时看摄像头对话", purposeOrder: 1 };
  if (/duplex|moss-vl-realtime/i.test(model)) return { purpose: "voice_only_assistant_control", purposeLabel: "实时语音助手控制（纯语音）", purposeOrder: 3 };
  return {};
}

export function catalogOfferRow(item: Record<string, unknown>, operation: CatalogOperation): Record<string, unknown> {
  const model = typeof item.modelId === "string" ? item.modelId : "";
  const available = item.available === true;
  const reason = available
    ? null
    : availabilityText(item.availabilityReason) ?? availabilityText(item.reason)
      ?? (item.available === false ? "网关判定当前不可售" : "网关未提供可用性状态");
  // Realtime and speech rows prefer the directory's per-model price sentence (the same one the speech readout shows).
  const directoryPrice = operation === "call" || operation === "tts" || operation === "asr" ? aggregatePriceLabel(operation, model) : undefined;
  const price = directoryPrice ?? offerPrice(item, operation);
  return withClientReadiness({
    id: `mb:${model}`,
    model,
    label: typeof item.displayName === "string" && item.displayName ? item.displayName : model,
    provider: "MengBot 聚合",
    ...(typeof item.vendor === "string" && item.vendor ? { vendor: item.vendor } : {}),
    operation,
    ...(operation === "call" ? callPurposeFields(model) : {}),
    ...(price ? { price } : {}),
    available,
    availabilityReason: reason,
    reason,
    ...(item.readiness !== undefined ? { readiness: item.readiness } : {}),
    ...(item.availabilityScope !== undefined ? { availabilityScope: item.availabilityScope } : {}),
    ...(item.upstreamHealth !== undefined ? { upstreamHealth: item.upstreamHealth } : {}),
  }, operation);
}

/** A compiled/static fallback row is never evidence that the upstream was checked or is healthy. */
export function staticCatalogRow(entry: Record<string, unknown>, operation: CatalogOperation, price?: string): Record<string, unknown> {
  const reason = availabilityText(entry.reason) ?? "离线目录，可用性尚未确认";
  const model = typeof entry.model === "string" ? entry.model : "";
  return {
    id: typeof entry.id === "string" ? entry.id : `mb:${model}`,
    model,
    label: typeof entry.label === "string" && entry.label ? entry.label : model,
    provider: "MengBot 聚合",
    operation,
    ...(operation === "call" ? callPurposeFields(model) : {}),
    ...(price ? { price } : {}),
    ...(typeof entry.protocol === "string" && entry.protocol ? { protocol: entry.protocol } : {}),
    available: false,
    availabilityReason: reason,
    reason,
    readiness: { state: "unknown", routeReady: false, reason, source: "static" },
  };
}

const OFFER_CAPABILITY: Record<string, "chat" | "image" | "video" | "call" | "voice" | "judge"> = {
  chat: "chat", image: "image", video: "video", realtime: "call", tts: "voice", asr: "voice", decision: "judge",
};

/** Operations where the offers shelf alone is not enough: this build must also be able to run the model. */
const CLIENT_EXECUTABLE_OFFER_OPERATIONS: ReadonlySet<CatalogOperation> = new Set(["call", "tts", "asr"]);

const NOT_INTEGRATED_REASON = {
  call: "客户端尚未接入该实时模型（网关可执行目录中没有该线路）",
  tts: "客户端尚未验证该语音合成模型（网关模型目录未发布可执行线路与音色）",
  asr: "客户端尚未验证该语音识别模型（网关模型目录未发布可执行线路）",
} as const;

/**
 * Keeps a gateway offer row visible but marks it unavailable when this build cannot actually run it.
 * The offers table says what the gateway sells; only the resolver's executable catalogue says what the client
 * can dial. Realtime needs a model-level route whose protocol this build drives and which the gateway declares
 * available; speech needs a catalogued model whose protocol the existing adapter speaks. Chat, image, video and
 * judgement rows are left exactly as the gateway reported them, so chat enumeration is unchanged.
 */
export function withClientReadiness(row: Record<string, unknown>, operation: CatalogOperation): Record<string, unknown> {
  if (!CLIENT_EXECUTABLE_OFFER_OPERATIONS.has(operation)) return row;
  const model = typeof row.model === "string" ? row.model : "";
  const entry = aggregateEntries(operation).find((item) => item.model === model);
  let reason: string | null = null;
  if (!entry) reason = NOT_INTEGRATED_REASON[operation as keyof typeof NOT_INTEGRATED_REASON];
  else if (entry.unavailableReason) reason = entry.unavailableReason;
  // An executable model keeps the gateway's own availability and reason (a gateway "not yet" is never upgraded here).
  if (reason === null) return row;
  return {
    ...row,
    available: false,
    availabilityReason: reason,
    reason,
    // Never leave a gateway "verified"/healthy badge on a row this build cannot run.
    readiness: { state: "unavailable", routeReady: false, applicable: true, reason, source: "client", observedAt: null, stale: false },
  };
}

/**
 * Orders the one flat call shelf: the relays this build can drive come first in the same pure-voice preference
 * the resolver uses (Seeduplex, then MOSS), then other available choices (desktop action models), and only then
 * unavailable or unsupported offers. Stable within each group.
 */
export function orderCallOffers<T extends Record<string, unknown>>(rows: readonly T[]): T[] {
  const preference = aggregateEntries("call").filter((entry) => entry.unavailableReason === undefined).map((entry) => entry.model);
  return rows
    .map((row, index) => {
      const available = row.available === true && typeof row.model === "string";
      const preferred = available ? preference.indexOf(row.model as string) : -1;
      return { row, index, group: available ? 0 : 1, rank: preferred < 0 ? preference.length : preferred };
    })
    .sort((a, b) => a.group - b.group || a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.row);
}

const DESKTOP_CONTROL_USE_CASE = "voice_assistant_desktop_control";
const DESKTOP_CONTROL_KIND = "voice_assistant_with_action_models";

/** Model ids offered as desktop-control action models: the gateway use case plus explicit multi-protocol extras. */
export function desktopActionModelIds(): Set<string> {
  const ids = new Set<string>([...EXTRA_DESKTOP_ACTION_MODELS]);
  for (const useCase of aggregateUseCases()) {
    if (useCase.id !== DESKTOP_CONTROL_USE_CASE && useCase.kind !== DESKTOP_CONTROL_KIND) continue;
    for (const model of useCase.models ?? []) if (model) ids.add(model);
  }
  return ids;
}

/**
 * One merged call shelf: realtime relay rows plus every desktop-control model the gateway offers as chat.
 * Merged rows keep the chat offer's own gateway availability, price and readiness; only `operation` becomes
 * `call`, so the single call picker lists them without re-judging them as realtime relay protocols. The chat
 * shelf keeps the same rows, so a multi-protocol model stays selectable for dialogue too.
 */
export function mergeDesktopActionCallRows(
  chatRows: readonly Record<string, unknown>[],
  callRows: readonly Record<string, unknown>[],
  actionIds: ReadonlySet<string>,
): Array<Record<string, unknown>> {
  const merged = [...callRows];
  const seen = new Set(callRows.map((row) => typeof row.model === "string" ? row.model : ""));
  for (const row of chatRows) {
    const model = typeof row.model === "string" ? row.model : "";
    if (!model || !actionIds.has(model) || seen.has(model)) continue;
    seen.add(model);
    // These rows have no realtime relay driver: keep them listed and selectable, but mark them so the
    // UI never reports them as an effective call line and the call start reports not-wired.
    merged.push({ ...row, operation: "call", callSupported: false });
  }
  return merged;
}

const OFFER_CAPABILITIES = ["chat", "image", "video", "realtime", "tts", "asr", "decision"] as const;
// Default is fetch-once: the aggregate shelf stays cached for the app session/30 minutes, and only the explicit
// refresh button (`?refresh=1`) invalidates and fetches again. Opening settings repeatedly must not wait on the network.
const OFFERS_TTL_MS = 30 * 60_000;
const OFFERS_FAILURE_TTL_MS = 10_000;

/** Offers loader: one fast bare request first, per-capability fallback only if that fails; never empty the picker for one slow bucket. */
function createOffersLoader(): (force?: boolean) => Promise<Record<string, unknown>[] | null> {
  let cached: { at: number; ok: boolean; items: Record<string, unknown>[] | null } | null = null;
  let lastGood: Record<string, unknown>[] | null = null;
  let inflight: Promise<Record<string, unknown>[] | null> | null = null;

  async function fetchItems(url: string, timeoutMs: number): Promise<Record<string, unknown>[] | null> {
    try {
      const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) return null;
      const body = await response.json() as { items?: unknown };
      return Array.isArray(body.items) && body.items.length ? body.items as Record<string, unknown>[] : null;
    } catch { return null; }
  }

  async function fetchCapability(origin: string, capability: string): Promise<Record<string, unknown>[]> {
    for (const base of [...new Set([origin, "https://apikey.mengbot.com.cn"])]) {
      const items = await fetchItems(`${base}/api/mb/offers?capability=${encodeURIComponent(capability)}`, 3_000);
      if (items) return items;
    }
    return [];
  }

  return async (force = false) => {
    if (force) { cached = null; inflight = null; }
    if (cached && Date.now() - cached.at < (cached.ok ? OFFERS_TTL_MS : OFFERS_FAILURE_TTL_MS)) return cached.items;
    if (!inflight) {
      inflight = (async () => {
        const cfg = loadConfig();
        const base = gatewayCredential(cfg)?.baseUrl ?? "https://apikey.mengbot.com.cn/api/v1";
        let origin = "https://apikey.mengbot.com.cn";
        try { origin = new URL(base).origin; } catch { /* keep the public host */ }
        let items: Record<string, unknown>[] = [];
        // One request carries every capability and is typically <100 ms; the old fan-out could wait 8 s for one stalled bucket.
        for (const host of [...new Set([origin, "https://apikey.mengbot.com.cn"])]) {
          const all = await fetchItems(`${host}/api/mb/offers`, 4_500);
          if (all) { items = all; break; }
        }
        if (!items.length) {
          const lists = await Promise.all(OFFER_CAPABILITIES.map((capability) => fetchCapability(origin, capability)));
          const seen = new Set<string>();
          for (const item of lists.flat()) {
            const key = `${typeof item.capability === "string" ? item.capability : ""}:${typeof item.modelId === "string" ? item.modelId : ""}`;
            if (seen.has(key)) continue;
            seen.add(key);
            items.push(item);
          }
        }
        if (items.length) {
          lastGood = items;
          cached = { at: Date.now(), ok: true, items };
        } else {
          cached = { at: Date.now(), ok: false, items: lastGood };
        }
        return cached.items;
      })().catch(() => {
        cached = { at: Date.now(), ok: false, items: lastGood };
        return lastGood;
      }).finally(() => { inflight = null; });
    }
    return inflight;
  };
}

/** The gateway's public model list already carries CNY prices; map them onto the catalog rows. */
async function loadPrices(): Promise<Record<string, string>> {
  const cfg = loadConfig();
  const credential = gatewayCredential(cfg);
  if (!credential) return {};
  try {
    const response = await fetch(`${credential.baseUrl.replace(/\/+$/, "")}/models`, {
      headers: { authorization: `Bearer ${credential.token}` },
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) return {};
    const body = await response.json() as { data?: Array<Record<string, unknown>> };
    const out: Record<string, string> = {};
    for (const item of body.data ?? []) {
      const id = typeof item.id === "string" ? item.id : "";
      const label = priceText(item);
      if (id && label) out[id] = label;
    }
    return out;
  } catch {
    return {};
  }
}

export function createAiModelRoutes(options: { liveModels?: (instanceId: string) => readonly string[] | undefined } = {}): RouteHandler {
  const loadOffers = createOffersLoader();
  return async ({ req, res, url, path, method, json }) => {
    if (method !== "GET" || path !== "/api/ai-models") return PASS;
    const refresh = req?.headers?.["x-mengbot-refresh"] === "1" || url?.searchParams.get("refresh") === "1";
    // Without a gateway credential (no connected MengBot account and no manual aggregate key) the
    // aggregate shelf is not this workspace's to show. Returning the public/cached offers here made
    // a signed-out settings page look like it still had the account's models cached. Only the
    // person's own chat instances survive; built-in own providers are added by the client itself.
    if (!gatewayCredential(loadConfig())) {
      res.setHeader("cache-control", "no-store");
      return json(res, 200, {
        origin: "aggregate" as const,
        capabilities: {
          chat: ownChatRows({ includeAccountInstance: false }),
          image: [],
          video: [],
        call: ownRealtimeRows(options.liveModels),
          voice: { tts: [], asr: [] },
          judge: [],
        },
        recent: [],
      });
    }
    if (refresh) {
      // Manual refresh bypasses every aggregate cache (catalog/use-cases, pricing directory, action models, offers).
      defaultBundleSource().invalidate();
      defaultModelDirectorySource().invalidate();
      defaultActionBrainSource().invalidate();
    }
    await Promise.all([warmAiCatalog(), warmModelDirectory(), refresh ? warmActionBrainDirectory() : Promise.resolve(null)]);
    const offered = await loadOffers(refresh);
    if (offered) {
      const groups: Record<string, Array<Record<string, unknown>>> = { chat: [], image: [], video: [], call: [], judge: [], tts: [], asr: [] };
      for (const item of offered) {
        if (item.listed === false) continue;
        // `available` is an upstream probe cache; a stale "上游未开通" flag must not
        // hide every listed model from the client. Only seller listing is authoritative.
        const model = typeof item.modelId === "string" ? item.modelId : "";
        const capability = typeof item.capability === "string" ? item.capability : "";
        if (!model || !capability) continue;
        const target = OFFER_CAPABILITY[capability];
        if (!target) continue;
        const bucket = target === "voice" ? (capability === "asr" ? "asr" : "tts") : target;
        const operation = target === "voice" ? (capability === "asr" ? "asr" : "tts") : target;
        groups[bucket]?.push({ ...catalogOfferRow(item, operation), sortWeight: Number(item.sortWeight ?? 0) });
      }
      for (const list of Object.values(groups)) list.sort((a, b) => Number(b.sortWeight ?? 0) - Number(a.sortWeight ?? 0));
      // One flat call shelf: realtime lines and desktop-control models together, no type split.
      // Recommended pure-voice line first: seeduplex when executable and available, else the MOSS fallback.
      groups.call = orderCallOffers(mergeDesktopActionCallRows(groups.chat, groups.call, desktopActionModelIds()));
      const withoutWeight = (list: Array<Record<string, unknown>>) => list.map(({ sortWeight: _weight, ...entry }) => entry);
      const response = {
        origin: "aggregate" as const,
        capabilities: {
          chat: [...withoutWeight(groups.chat), ...ownChatRows()],
          image: withoutWeight(groups.image),
          video: withoutWeight(groups.video),
          call: [...withoutWeight(groups.call), ...ownRealtimeRows(options.liveModels)],
          voice: { tts: withoutWeight(groups.tts), asr: withoutWeight(groups.asr) },
          judge: withoutWeight(groups.judge),
        },
        recent: recentAiSelections(3),
      };
      res.setHeader("cache-control", "no-store");
      return json(res, 200, response);
    }
    const prices = await loadPrices();
    const { origin } = aiCatalogSnapshot();
    const list = (operation: "chat" | "image" | "video" | "call" | "tts" | "asr" | "judge") =>
      aggregateEntries(operation).map((entry) => staticCatalogRow(
        { ...(entry as unknown as Record<string, unknown>), ...(entry.unavailableReason ? { reason: entry.unavailableReason } : {}) },
        operation,
        entry.priceLabel || prices[entry.model] ? entry.priceLabel ?? prices[entry.model] : undefined,
      ));
    res.setHeader("cache-control", "no-store");
    return json(res, 200, {
      origin,
      capabilities: {
        chat: [...list("chat"), ...ownChatRows()],
        image: list("image"),
        video: list("video"),
        call: [...list("call"), ...ownRealtimeRows(options.liveModels)],
        voice: { tts: list("tts"), asr: list("asr") },
        judge: list("judge"),
      },
      recent: recentAiSelections(3),
    });
  };
}
