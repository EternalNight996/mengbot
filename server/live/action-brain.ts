// The Live call's action brain: the model the voice hands desktop/computer work to, chosen from MengBot's live
// catalogues instead of a fixed legacy deployment. Two public, credential-free answers are joined:
//   • the model directory (/api/v1/models?include=all) declares the exact id, chat protocol and CNY price components;
//   • the offers table (/api/mb/offers) declares whether that exact model is actually sold/available right now.
// Nothing here holds or prints a gateway key. Availability is never inferred: missing rows, another protocol, an
// unavailable offer or missing official CNY pricing all produce an explicit reason and no fallback model.

import { gatewayCredential } from "../ai-model-resolver.ts";
import type { AppConfig } from "../config.ts";
import type { ModelSelection } from "../../shared/wire.ts";
import { MENGBOT_OPERATE_TOOL_NAME } from "./live-bridge-tool.ts";
import {
  MODEL_DIRECTORY_FAILURE_TTL_MS, MODEL_DIRECTORY_TIMEOUT_MS, MODEL_DIRECTORY_TTL_MS, defaultModelDirectorySource,
  type ModelDirectoryEntry, type ModelDirectorySource, type ModelPricing,
} from "../model-catalog/model-directory.ts";

/** The commercial Seed2.2 action model requested for Live computer-use turns. It is a selector, never a fallback. */
export const ACTION_BRAIN_MODEL_ID = "doubao-seed-2-2-turbo-261215";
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
  /** The exact model's offer row, when the offers table contained it. */
  readonly offer?: ActionBrainOffer;
  /** True only when both live answers were read successfully. */
  readonly loaded: boolean;
  readonly reason?: string;
}

export interface ActionBrainResolution {
  /** Saved policy: auto targets Seed2.2; off explicitly keeps the bot's own selected model. */
  readonly mode: ActionBrainMode;
  readonly model: string;
  readonly available: boolean;
  readonly protocol?: string;
  readonly price?: string;
  readonly official?: boolean;
  readonly markupPercent?: number;
  readonly components?: ModelPricing["components"];
  readonly reason?: string;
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
    let offersOk = false;
    let offersReason: string | undefined;
    try {
      const response = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": "MengBot" }, signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok) {
        const body = await response.json() as unknown;
        // A well-formed offers table without our row is a valid answer: the model is not being sold.
        offersOk = Array.isArray(record(body)?.items);
        if (!offersOk) offersReason = "网关销售目录格式无效";
        else offer = parseActionBrainOffer(body);
      } else offersReason = `网关销售目录读取失败（HTTP ${response.status}）`;
    } catch { offersReason = "网关销售目录暂时无法读取"; }
    let entries: ReadonlyMap<string, ModelDirectoryEntry> = new Map();
    try { entries = await models.models(); } catch { /* directory source already tolerates failures */ }
    const modelsOk = entries.size > 0;
    const ok = offersOk && modelsOk;
    if (ok) {
      const snapshot: ActionBrainDirectorySnapshot = { models: entries, ...(offer ? { offer } : {}), loaded: true };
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
  const entry = snapshot.models.get(ACTION_BRAIN_MODEL_ID);
  const price = formatActionBrainPrice(entry?.pricing);
  const base: ActionBrainResolution = {
    mode, model: ACTION_BRAIN_MODEL_ID, available: false,
    ...(entry?.xProtocol ? { protocol: entry.xProtocol } : {}),
    ...(price ? { price } : {}),
    ...(entry?.pricing?.official !== undefined ? { official: entry.pricing.official } : {}),
    ...(entry?.pricing?.markupPercent !== undefined ? { markupPercent: entry.pricing.markupPercent } : {}),
    ...(entry?.pricing?.components.length ? { components: entry.pricing.components } : {}),
  };
  const unavailable = (reason: string): ActionBrainResolution => ({ ...base, reason });
  if (cfg.mengbotAccount?.connected !== true || !gatewayCredential(cfg)) return unavailable("需要连接 MengBot 聚合账号才能使用行动大脑");
  if (!snapshot.loaded) return unavailable(snapshot.reason || "行动模型目录尚未加载");
  if (!entry) return unavailable(`网关模型目录未发布行动模型 ${ACTION_BRAIN_MODEL_ID}`);
  if (entry.capability !== "chat" || entry.xProtocol !== ACTION_BRAIN_PROTOCOL) return unavailable(`目录声明的能力/协议（${entry.capability ?? "未知"}/${entry.xProtocol ?? "未知"}）当前客户端无法执行`);
  if (!price) return unavailable("目录未公布该模型的人民币（CNY）官方分项价格");
  if (!snapshot.offer) return unavailable("网关销售目录未返回该行动模型");
  if (!snapshot.offer.available) return unavailable(snapshot.offer.reason || "网关当前未开放该行动模型");
  return { ...base, available: true, ...(mode === "auto" ? { selection: { instanceId: "mengbotAccount" as const, model: ACTION_BRAIN_MODEL_ID } } : {}) };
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

