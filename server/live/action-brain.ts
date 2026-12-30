// The Live call's action brain: the model the voice hands desktop/computer work to, chosen from MengBot's live
// catalogues instead of a fixed legacy deployment. Two public, credential-free answers are joined:
//   • the model directory (/api/v1/models?include=all) declares the exact id, chat protocol and CNY price components;
//   • the offers table (/api/mb/offers) declares whether that exact model is actually sold/available right now.
// Nothing here holds or prints a gateway key. Availability is never inferred: missing rows, another protocol, an
// unavailable offer or missing official CNY pricing all produce an explicit reason and no fallback model.

import { aggregateUseCases, gatewayCredential, warmAiCatalog } from "../ai-model-resolver.ts";
import type { AppConfig } from "../config.ts";
import type { ModelSelection } from "../../shared/wire.ts";
import { MENGBOT_OPERATE_TOOL_NAME } from "./live-bridge-tool.ts";
import {
  EXTRA_DESKTOP_ACTION_MODELS, LIVE_ACTION_BRAIN_MODELS, LIVE_ACTION_BRAIN_MODEL_IDS,
  type LiveActionBrainModelOption,
} from "../../shared/live-call-wire.ts";
import type { VendorUseCase } from "../model-catalog/capability-bundles.ts";
import {
  MODEL_DIRECTORY_FAILURE_TTL_MS, MODEL_DIRECTORY_TIMEOUT_MS, MODEL_DIRECTORY_TTL_MS, defaultModelDirectorySource,
  type ModelDirectoryEntry, type ModelDirectorySource, type ModelPricing,
} from "../model-catalog/model-directory.ts";

/** Default commercial Seed2.2 action model; all four Seed chat models are selectable desktop-control brains. */
export const ACTION_BRAIN_MODEL_IDS = LIVE_ACTION_BRAIN_MODEL_IDS;
export const ACTION_BRAIN_MODELS = LIVE_ACTION_BRAIN_MODELS;
export const ACTION_BRAIN_MODEL_ID: string = LIVE_ACTION_BRAIN_MODEL_IDS[0];
export function actionBrainModelId(cfg: Pick<AppConfig, "live">): string {
  const asked = cfg.live?.actionBrainModel;
  return typeof asked === "string" && asked.trim() ? asked.trim() : ACTION_BRAIN_MODEL_ID;
}

const DESKTOP_CONTROL_USE_CASE = "voice_assistant_desktop_control";

/** Models the live gateway tags as desktop-control action brains (x_use_cases); built-in list only as a legacy fallback. */
export function actionBrainCatalogModels(models: ReadonlyMap<string, ModelDirectoryEntry>, useCases?: readonly VendorUseCase[]): Array<{ id: string; label: string; order: number }> {
  const ordered: Array<{ id: string; label: string; order: number }> = [];
  const seen = new Set<string>();
  const group = useCases?.find((item) => item.id === DESKTOP_CONTROL_USE_CASE || item.kind === "voice_assistant_with_action_models");
  // use_case_groups is the gateway's authoritative order and model list (for example Seed2.2 first as the default).
  for (const id of group?.models ?? []) {
    const clean = id.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    ordered.push({ id: clean, label: clean, order: group?.order ?? 99 });
  }
  // Append any newer x_use_cases entries the group array did not mention, preserving directory order.
  for (const [id, entry] of models) {
    if (seen.has(id)) continue;
    const useCase = entry.useCases?.find((item) => item.id === DESKTOP_CONTROL_USE_CASE || item.kind === "voice_assistant_with_action_models");
    if (!useCase) continue;
    seen.add(id);
    ordered.push({ id, label: id, order: useCase.order ?? 99 });
  }
  // Multi-protocol compatibility: a chat model may also be chosen for desktop control without being removed from chat.
  for (const id of EXTRA_DESKTOP_ACTION_MODELS) {
    if (seen.has(id) || !models.has(id)) continue;
    seen.add(id);
    ordered.push({ id, label: id, order: 99 });
  }
  if (ordered.length) {
    // Before use_case_groups is warm, x_use_cases arrives in directory order; keep Seed2.2 as the stable default first.
    if (!group) ordered.sort((a, b) => a.id === ACTION_BRAIN_MODEL_ID ? -1 : b.id === ACTION_BRAIN_MODEL_ID ? 1 : 0);
    return ordered;
  }
  return ACTION_BRAIN_MODELS.map((model, index) => ({ id: model.id, label: model.label, order: index }));
}
export const ACTION_BRAIN_OFFERS_URL = "https://apikey.mengbot.com.cn/api/mb/offers";
export const ACTION_BRAIN_PROTOCOL = "openai-chat";
export const ACTION_BRAIN_OFFERS_URL_ENV = "MB_ACTION_BRAIN_OFFERS_URL";
export const ACTION_BRAIN_TTL_MS = MODEL_DIRECTORY_TTL_MS;

export type ActionBrainMode = "auto" | "off";
export const actionBrainMode = (cfg: Pick<AppConfig, "live">): ActionBrainMode => cfg.live?.actionBrain === "off" ? "off" : "auto";

export interface ActionBrainOffer {
  readonly model: string;
  readonly capability: string;
  readonly available: boolean;
  readonly reason?: string;
}

export interface ActionBrainDirectorySnapshot {
  /** Model directory entries (id, protocol/capability and pricing), from the same public directory the settings read. */
  readonly models: ReadonlyMap<string, ModelDirectoryEntry>;
  /** The default model's offer row, when the offers table contained it (kept for older callers/tests). */
  readonly offer?: ActionBrainOffer;
  /** Offer rows for every selectable desktop-control model. */
  readonly offers?: ReadonlyMap<string, ActionBrainOffer>;
  /** Gateway use_case_groups, when the aggregate catalogue has been loaded. */
  readonly useCases?: readonly VendorUseCase[];
  /** True only when both live answers were read successfully. */
  readonly loaded: boolean;
  readonly reason?: string;
}

export interface ActionBrainResolution {
  /** Saved policy: auto targets the selected Seed action model; off explicitly keeps the bot's own selected model. */
  readonly mode: ActionBrainMode;
  readonly model: string;
  readonly label?: string;
  readonly available: boolean;
  readonly protocol?: string;
  readonly price?: string;
  readonly official?: boolean;
  readonly markupPercent?: number;
  readonly components?: ModelPricing["components"];
  readonly reason?: string;
  /** Every selectable desktop-control model with live availability/price/reason. */
  readonly models?: readonly LiveActionBrainModelOption[];
  /** Internal routing selection; present only for an enabled, available action brain. Never serialized to the page. */
  readonly selection?: { readonly instanceId: "mengbotAccount"; readonly model: string };
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const text = (value: unknown, max = 300): string => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Reads the exact offer row. Only an explicit available:true on a listed, non-deprecated chat offer counts. */
export function parseActionBrainOffer(body: unknown, modelId: string = ACTION_BRAIN_MODEL_ID): ActionBrainOffer | undefined {
  const items = Array.isArray(record(body)?.items) ? record(body)!.items as unknown[] : [];
  const raw = items.slice(0, 1000).map(record).find((item) => item && text(item.modelId, 120) === modelId);
  if (!raw) return undefined;
  const capability = text(raw.capability, 40).toLowerCase();
  const listed = raw.listed !== false;
  const deprecated = raw.deprecated === true;
  const available = raw.available === true && listed && !deprecated && capability === "chat";
  const reason = listed
    ? deprecated ? "该行动模型已弃用"
      : capability !== "chat" ? `该行动模型的能力为 ${capability || "未知"}，不是可执行的 chat 模型`
        : raw.available === true ? undefined : text(raw.availabilityReason, 240) || "网关当前未开放该模型"
    : "该行动模型尚未上架";
  return { model: modelId, capability, available, ...(reason ? { reason } : {}) };
}

const UNIT_LABEL: Readonly<Record<string, string>> = { "1M_tokens": "百万 tokens", "1M_tokens_hour": "百万 tokens·小时" };
const compact = (value: number): string => value.toFixed(6).replace(/\.?0+$/, "");

/**
 * Official CNY breakdown straight from the model directory's own components. Refuses to print a price for another
 * currency or an empty component list, so a stale/missing price never looks like a configured official tariff.
 */
export function formatActionBrainPrice(pricing: ModelPricing | undefined): string | undefined {
  if (!pricing || pricing.currency !== "CNY" || !pricing.components.length) return undefined;
  const parts = pricing.components.map((row) => `${row.label?.trim() || row.meter} ¥${compact(row.priceCny)}/${UNIT_LABEL[row.unit] ?? row.unit}`);
  if (!parts.length) return undefined;
  const markup = pricing.markupPercent === undefined ? "" : pricing.markupPercent === 0 ? "（0 加价）" : `（加价 ${compact(pricing.markupPercent)}%）`;
  return `${pricing.official ? "官方原价" : "目录参考价"}${markup}：${parts.join(" · ")}；按实际 tokens 扣余额`;
}

/** Rejects endpoints that could carry a credential somewhere other than HTTPS or a local test server. */
export function actionBrainOffersUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env[ACTION_BRAIN_OFFERS_URL_ENV] ?? "").trim();
  if (!configured) return `${ACTION_BRAIN_OFFERS_URL}?capability=chat`;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (url.protocol === "https:" || (url.protocol === "http:" && loopback)) return configured;
  } catch { /* fall through to the public offers endpoint */ }
  return `${ACTION_BRAIN_OFFERS_URL}?capability=chat`;
}

export interface ActionBrainDirectoryOptions {
  models?: Pick<ModelDirectorySource, "models" | "peek">;
  fetchImpl?: typeof fetch;
  offersUrl?: string;
  ttlMs?: number;
  failureTtlMs?: number;
  timeoutMs?: number;
  now?: () => number;
}
export interface ActionBrainDirectorySource {
  /** Fresh live answers within TTL; never throws. A failed refresh keeps the last good snapshot or reports unloaded. */
  refresh(): Promise<ActionBrainDirectorySnapshot>;
  peek(): ActionBrainDirectorySnapshot;
  invalidate(): void;
}

const EMPTY_SNAPSHOT: ActionBrainDirectorySnapshot = Object.freeze({ models: new Map(), loaded: false, reason: "行动模型目录尚未加载" });

/** Public offers + model directory, cached with the same bounded TTLs as the other catalogue readers. */
export function createActionBrainDirectorySource(options: ActionBrainDirectoryOptions = {}): ActionBrainDirectorySource {
  const models = options.models ?? defaultModelDirectorySource();
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const url = options.offersUrl ?? actionBrainOffersUrl();
  const ttlMs = options.ttlMs ?? ACTION_BRAIN_TTL_MS;
  const failureTtlMs = options.failureTtlMs ?? MODEL_DIRECTORY_FAILURE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? MODEL_DIRECTORY_TIMEOUT_MS;
  const now = options.now ?? (() => Date.now());
  let cached: { at: number; ok: boolean; snapshot: ActionBrainDirectorySnapshot } | null = null;
  let lastGood: ActionBrainDirectorySnapshot | null = null;
  let inflight: Promise<ActionBrainDirectorySnapshot> | null = null;

  async function load(): Promise<{ ok: boolean; snapshot: ActionBrainDirectorySnapshot }> {
    let offer: ActionBrainOffer | undefined;
    const offers = new Map<string, ActionBrainOffer>();
    let offersBody: unknown;
    let offersOk = false;
    let offersReason: string | undefined;
    try {
      const response = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": "MengBot" }, signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok) {
        const body = await response.json() as unknown;
        // A well-formed offers table without our row is a valid answer: the model is not being sold.
        offersOk = Array.isArray(record(body)?.items);
        if (!offersOk) offersReason = "网关销售目录格式无效";
        else offersBody = body;
      } else offersReason = `网关销售目录读取失败（HTTP ${response.status}）`;
    } catch { offersReason = "网关销售目录暂时无法读取"; }
    let entries: ReadonlyMap<string, ModelDirectoryEntry> = new Map();
    try { entries = await models.models(); } catch { /* directory source already tolerates failures */ }
    // Production warms the aggregate catalogue so use_case_groups supplies the authoritative model order/default;
    // injected test sources keep their own directory data and never touch the network.
    if (!options.models) { try { await warmAiCatalog(); } catch { /* catalog source never rejects; keep the directory fallback */ } }
    const useCases = aggregateUseCases();
    const modelsOk = entries.size > 0;
    const ok = offersOk && modelsOk;
    if (ok) {
      // Offer rows follow the gateway-published desktop-control model list, so newly added action models work without a client release.
      for (const candidate of actionBrainCatalogModels(entries, useCases)) {
        const parsed = parseActionBrainOffer(offersBody, candidate.id);
        if (parsed) offers.set(candidate.id, parsed);
      }
      offer = offers.get(ACTION_BRAIN_MODEL_ID);
      const snapshot: ActionBrainDirectorySnapshot = { models: entries, ...(offer ? { offer } : {}), offers, ...(useCases.length ? { useCases } : {}), loaded: true };
      lastGood = snapshot;
      return { ok: true, snapshot };
    }
    const reason = !modelsOk ? "网关模型目录暂时无法读取" : offersReason ?? "网关销售目录暂时无法读取";
    return { ok: false, snapshot: lastGood ?? { models: entries, loaded: false, reason } };
  }

  return {
    async refresh() {
      if (cached && now() - cached.at < (cached.ok ? ttlMs : failureTtlMs)) return cached.snapshot;
      if (!inflight) {
        inflight = load().then(({ ok, snapshot }) => {
          cached = { at: now(), ok, snapshot };
          inflight = null;
          return snapshot;
        }, () => {
          const snapshot = lastGood ?? EMPTY_SNAPSHOT;
          cached = { at: now(), ok: false, snapshot };
          inflight = null;
          return snapshot;
        });
      }
      return inflight;
    },
    peek() { return cached?.snapshot ?? lastGood ?? EMPTY_SNAPSHOT; },
    invalidate() { cached = null; inflight = null; lastGood = null; },
  };
}

let shared: ActionBrainDirectorySource | undefined;
export function defaultActionBrainSource(): ActionBrainDirectorySource {
  shared ??= createActionBrainDirectorySource();
  return shared;
}
/** Ask once at boot so the synchronous settings read sees the live directory; never throws. */
export function warmActionBrainDirectory(source: ActionBrainDirectorySource = defaultActionBrainSource()): Promise<ActionBrainDirectorySnapshot> {
  return source.refresh().catch(() => source.peek());
}

let injected: ActionBrainDirectorySnapshot | null = null;
/** Tests inject the exact snapshot; null restores the shared live source. */
export function setActionBrainSnapshotForTesting(snapshot: ActionBrainDirectorySnapshot | null): void {
  injected = snapshot;
}

/** Synchronous directory status for settings and the delegate preflight. Never substitutes another model. */
export function resolveActionBrain(cfg: Pick<AppConfig, "live" | "mengbotAccount" | "openaiCompat">, snapshot: ActionBrainDirectorySnapshot = injected ?? defaultActionBrainSource().peek()): ActionBrainResolution {
  const mode = actionBrainMode(cfg);
  const catalogModels = actionBrainCatalogModels(snapshot.models, snapshot.useCases);
  const asked = actionBrainModelId(cfg);
  const selected = catalogModels.some((option) => option.id === asked) ? asked : (catalogModels[0]?.id ?? ACTION_BRAIN_MODEL_ID);
  const connected = cfg.mengbotAccount?.connected === true && Boolean(gatewayCredential(cfg));
  const models: LiveActionBrainModelOption[] = catalogModels.map(({ id, label }) => {
    const entry = snapshot.models.get(id);
    const price = formatActionBrainPrice(entry?.pricing);
    const offer = snapshot.offers?.get(id) ?? (id === ACTION_BRAIN_MODEL_ID ? snapshot.offer : undefined);
    let reason: string | undefined;
    if (!connected) reason = "需要连接 MengBot 聚合账号才能使用行动大脑";
    else if (!snapshot.loaded) reason = snapshot.reason || "行动模型目录尚未加载";
    else if (!entry) reason = `网关模型目录未发布行动模型 ${id}`;
    else if (entry.capability !== "chat" || entry.xProtocol !== ACTION_BRAIN_PROTOCOL) reason = `目录声明的能力/协议（${entry.capability ?? "未知"}/${entry.xProtocol ?? "未知"}）当前客户端无法执行`;
    else if (!price) reason = "目录未公布该模型的人民币（CNY）官方分项价格";
    else if (!offer) reason = "网关销售目录未返回该行动模型";
    else if (!offer.available) reason = offer.reason || "网关当前未开放该行动模型";
    return {
      model: id, label, available: reason === undefined,
      ...(entry?.xProtocol ? { protocol: entry.xProtocol } : {}),
      ...(price ? { price } : {}),
      ...(reason ? { reason } : {}),
    };
  });
  const chosen = models.find((option) => option.model === selected) ?? models[0]!;
  const entry = snapshot.models.get(selected);
  const price = formatActionBrainPrice(entry?.pricing);
  const base: ActionBrainResolution = {
    mode, model: selected, label: chosen.label, available: chosen.available, models,
    ...(entry?.xProtocol ? { protocol: entry.xProtocol } : {}),
    ...(price ? { price } : {}),
    ...(entry?.pricing?.official !== undefined ? { official: entry.pricing.official } : {}),
    ...(entry?.pricing?.markupPercent !== undefined ? { markupPercent: entry.pricing.markupPercent } : {}),
    ...(entry?.pricing?.components.length ? { components: entry.pricing.components } : {}),
  };
  if (!chosen.available) return { ...base, reason: chosen.reason || "行动模型当前不可用" };
  return { ...base, ...(mode === "auto" ? { selection: { instanceId: "mengbotAccount" as const, model: selected } } : {}) };
}

export interface ActionBrainTurnContext {
  /** Tool name reported by the live bridge; only mengbot_operate is action-brain work. */
  readonly tool?: string;
  /** Present only for MengBot aggregate relays; vendor-direct calls have none and keep their existing model routing. */
  readonly gatewayProtocol?: string;
  readonly engineReady?: (instanceId: string) => boolean;
}
export interface ActionBrainTurnDecision {
  /** Server-internal per-turn override for acceptDirectSend/startTurn. Never persisted. */
  readonly modelOverride?: ModelSelection;
  /** User-safe refusal text; when present no turn may start and no other model is substituted. */
  readonly refusal?: string;
}

/**
 * The single decision the Live delegate uses. Only a fresh Seeduplex or SeedRealtime AV mengbot_operate turn on the
 * MengBot aggregate with actionBrain=auto targets Seed2.2. Explicit off, direct-vendor/MOSS calls and other tooling
 * return {} (legacy model routing). An enabled but unavailable/misconfigured target returns an honest refusal, never a
 * fallback model.
 */
export function actionBrainTurnDecision(cfg: Pick<AppConfig, "live" | "mengbotAccount" | "openaiCompat">, snapshot: ActionBrainDirectorySnapshot, context: ActionBrainTurnContext): ActionBrainTurnDecision {
  if (cfg.live?.actionBrain === "off") return {};
  if (context.tool !== MENGBOT_OPERATE_TOOL_NAME || (context.gatewayProtocol !== "seeduplex" && context.gatewayProtocol !== "seed-realtime")) return {};
  const brain = resolveActionBrain(cfg, snapshot);
  if (!brain.available || !brain.selection) return { refusal: `行动大脑当前不可用：${brain.reason?.trim() || "行动模型当前不可用"}。没有执行任何操作，也没有改用其他模型。` };
  if (!context.engineReady?.(brain.selection.instanceId)) return { refusal: "行动大脑当前不可用：行动模型执行实例尚未就绪。没有执行任何操作，也没有改用其他模型。" };
  return { modelOverride: brain.selection };
}

