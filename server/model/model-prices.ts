import type { ModelPrice, PriceList, PriceUnit, PricedTurn } from "../prices.ts";
import { billableFor, DOMESTIC_LIST_PRICES, unitBillableFor, unitOf, unitPriceFor } from "../prices.ts";
import type { ModelPriceView } from "../../shared/model-price.ts";

export interface ListPrice extends ModelPrice {
  asOf: string;
  source: string;
  changes?: ReadonlyArray<ModelPrice & { from: string }>;
}

const AS_OF = "2026-09-23";
const OPENAI = "https://developers.openai.com/api/docs/pricing";
const ANTHROPIC = "https://platform.claude.com/docs/en/about-claude/pricing";
const XAI = "https://docs.x.ai/developers/models";
const GOOGLE = "https://ai.google.dev/gemini-api/docs/pricing";
const MINIMAX = "https://platform.minimax.io/docs/guides/pricing-paygo";
// OpenRouter's live list discounts some models despite its FAQ, so these are read from that list, not copied from vendors.
const OPENROUTER = "https://openrouter.ai/api/v1/models";

const price = (source: string, input: number, cached: number, output: number, extra: Partial<ListPrice> = {}): ListPrice => ({
  inputPerMillion: input,
  cachedInputPerMillion: cached,
  outputPerMillion: output,
  asOf: AS_OF,
  source,
  ...extra,
});

export const LIST_PRICES: Readonly<Record<string, ListPrice>> = {
  // OpenAI, Standard tier, short context (<272K input tokens).
  "gpt-6-astra": price(OPENAI, 10, 1, 50),
  // Labelled promotional pricing on the source page, with no end date given.
  "gpt-5.6-sol": price(OPENAI, 4, 0.4, 20),
  "gpt-5.6-terra": price(OPENAI, 2, 0.2, 12),
  "gpt-5.6-luna": price(OPENAI, 0.2, 0.02, 1.2),
  "gpt-5.5": price(OPENAI, 5, 0.5, 30),
  "gpt-5.4": price(OPENAI, 2.5, 0.25, 15),
  "gpt-5.4-mini": price(OPENAI, 0.75, 0.075, 4.5),
  "gpt-5.3-codex": price(OPENAI, 1.75, 0.175, 14),
  // gpt-5.3-codex-spark has no published API price: unpriced.

  // Anthropic: base input, cache hit, output. No long-context tier, except that a Haiku 5.5 prompt over 100,000 tokens costs 5x.
  "claude-fable-5-1": price(ANTHROPIC, 10, 0.25, 50),
  "claude-fable-5": price(ANTHROPIC, 10, 1, 50),
  "claude-opus-5": price(ANTHROPIC, 5, 0.5, 25),
  "claude-sonnet-5": price(ANTHROPIC, 2, 0.2, 10),
  "claude-haiku-5-5": price(ANTHROPIC, 0.1, 0.01, 0.5, { asOf: "2026-10-27" }),
  "claude-haiku-4-5": price(ANTHROPIC, 1, 0.1, 5),
  "claude-haiku-4-5-20251001": price(ANTHROPIC, 1, 0.1, 5),

  // xAI, under 200k prompt tokens. grok-4, grok-4-fast and grok-3-mini are retired or unlisted: unpriced.
  "grok-4.7": price(XAI, 2, 0.5, 6),
  "grok-4.6": price(XAI, 2, 0.5, 6),
  "grok-4.5": price(XAI, 2, 0.3, 6),

  // Google Gemini API, paid tier, prompts up to 200k tokens.
  "gemini-2.5-pro": price(GOOGLE, 1.25, 0.125, 10),
  "gemini-2.5-flash": price(GOOGLE, 0.3, 0.03, 2.5),
  "gemini-3.1-pro-preview": price(GOOGLE, 2, 0.2, 12),
  "gemini-3.8-flash": price(GOOGLE, 0.75, 0.075, 3.75, {
    changes: [{ from: "2027-01-01", inputPerMillion: 1.5, cachedInputPerMillion: 0.15, outputPerMillion: 7.5 }],
  }),

  // MiniMax, international pay-as-you-go, Standard, M3 up to 512k input tokens, at the price charged (shown as 50% off).
  "minimax-m3": price(MINIMAX, 0.3, 0.06, 1.2),
  "minimax-m2.7": price(MINIMAX, 0.3, 0.06, 1.2),
  "minimax-m2.7-highspeed": price(MINIMAX, 0.6, 0.06, 2.4),

  // OpenRouter ids, as its live model list prices them.
  "openai/gpt-6-astra": price(OPENROUTER, 10, 1, 50),
  "openai/gpt-5.6-sol": price(OPENROUTER, 2, 0.2, 10),
  "openai/gpt-5.6-terra": price(OPENROUTER, 2, 0.2, 12),
  "openai/gpt-5.6-luna": price(OPENROUTER, 0.2, 0.02, 1.2),
  "openai/gpt-5.5": price(OPENROUTER, 5, 0.5, 30),
  "openai/gpt-5.4": price(OPENROUTER, 2.5, 0.25, 15),
  "openai/gpt-5.4-mini": price(OPENROUTER, 0.75, 0.075, 4.5),
  "openai/gpt-5.3-codex": price(OPENROUTER, 1.75, 0.175, 14),
  "anthropic/claude-fable-5.1": price(OPENROUTER, 10, 0.25, 50),
  "anthropic/claude-fable-5": price(OPENROUTER, 10, 1, 50),
  "anthropic/claude-opus-5": price(OPENROUTER, 5, 0.5, 25),
  "anthropic/claude-sonnet-5": price(OPENROUTER, 2, 0.2, 10),
  "anthropic/claude-haiku-4.5": price(OPENROUTER, 1, 0.1, 5),
  "x-ai/grok-4.7": price(OPENROUTER, 1.6, 0.4, 4.8),
  "x-ai/grok-4.6": price(OPENROUTER, 2, 0.5, 6),
  "x-ai/grok-4.5": price(OPENROUTER, 2, 0.3, 6),
  "google/gemini-2.5-pro": price(OPENROUTER, 1.25, 0.125, 10),
  "google/gemini-2.5-flash": price(OPENROUTER, 0.3, 0.03, 2.5),
  "google/gemini-3.1-pro-preview": price(OPENROUTER, 2, 0.2, 12),
  "google/gemini-3.8-flash": price(OPENROUTER, 0.75, 0.075, 3.75),
  "minimax/minimax-m3": price(OPENROUTER, 0.3, 0.06, 1.2),
  "minimax/minimax-m2.7": price(OPENROUTER, 0.3, 0.06, 1.2),

  ...DOMESTIC_LIST_PRICES,
};

/** The Antigravity picker offers Gemini 3.8 Flash at three thinking levels. */
const ALIASES: Readonly<Record<string, string>> = {
  // Codex reports some models with the vendor as a prefix; the price is the bare model's.
  "openai::gpt-6-astra": "gpt-6-astra",
  "gemini-3.8-flash-high": "gemini-3.8-flash",
  "gemini-3.8-flash-medium": "gemini-3.8-flash",
  "gemini-3.8-flash-low": "gemini-3.8-flash",
};

/** The list entry itself, with the day it spoke for; display-only callers read `asOf`. */
function listPriceEntryFor(model: string, at: Date = new Date()): ListPrice | null {
  const key = model.trim().toLowerCase();
  const entry = LIST_PRICES[ALIASES[key] ?? key];
  if (!entry) return null;
  const day = at.toISOString().slice(0, 10);
  const change = entry.changes?.filter((candidate) => candidate.from <= day).at(-1);
  const current = change ?? entry;
  return {
    ...entry,
    inputPerMillion: current.inputPerMillion,
    outputPerMillion: current.outputPerMillion,
    ...(current.cachedInputPerMillion !== undefined ? { cachedInputPerMillion: current.cachedInputPerMillion } : {}),
    // A model sold by the second, character or picture keeps its meter through the lookup, so no reader mistakes it for
    // a chat model whose tokens merely happen to be free.
    ...(current.unit !== undefined ? { unit: current.unit } : {}),
    ...(current.unitPrice !== undefined ? { unitPrice: current.unitPrice } : {}),
    // The day this figure spoke for: the change's own day, else the list's.
    asOf: change?.from ?? entry.asOf,
  };
}

/** The price a model row or the ledger uses: the list's figures, without the display-only day and source. */
export function listPriceFor(model: string, at: Date = new Date()): ModelPrice | null {
  const entry = listPriceEntryFor(model, at);
  if (!entry) return null;
  const { asOf: _asOf, source: _source, changes: _changes, ...price } = entry;
  return price;
}

export type CostSource = "reported" | "estimated";

/** The day the checked entry for a model was read; undefined for a model the table does not list. */
export function listPriceAsOf(model: string): string | undefined {
  const key = model.trim().toLowerCase();
  return LIST_PRICES[ALIASES[key] ?? key]?.asOf;
}

/**
 * Display-only USD→RMB rate for the model rows. Never used by the ledger: a turn's money is booked from the
 * operator's sell prices, so a moved exchange rate cannot rewrite a bill. Overridable per installation.
 */
export const USD_TO_CNY_FALLBACK = 7.2;
export const USD_TO_CNY_AS_OF = "2026-11-19";

export function usdToCnyRate(env: NodeJS.ProcessEnv = process.env): number {
  const configured = Number(env.MB_USD_CNY);
  return Number.isFinite(configured) && configured > 0 ? configured : USD_TO_CNY_FALLBACK;
}

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

export interface DisplayPriceOptions {
  /** The vendor's cost per million tokens from the bundled catalog, when it has one. */
  catalogCost?: { input?: number; output?: number };
  /** The catalog's own day; omitted when the catalog is empty. */
  catalogAsOf?: string;
  rate?: number;
}

/**
 * The RMB figure a model row shows, from the checked list first and the bundled catalog second. A model with no
 * figure on either side stays without one — an unknown price is never drawn as ¥0. OpenRouter's `:free` ids are a free
 * tier; a listed 0 is marked as such, because it can also mean "included in a plan".
 */
export function displayPriceFor(model: string, options: DisplayPriceOptions = {}): ModelPriceView | undefined {
  const id = model.trim();
  if (!id) return undefined;
  const rate = options.rate ?? usdToCnyRate();
  const catalogAsOf = options.catalogAsOf?.slice(0, 10) || USD_TO_CNY_AS_OF;
  if (id.endsWith(":free")) return { inputPerMillion: 0, outputPerMillion: 0, source: "list", asOf: catalogAsOf, free: "tier" };
  const list = listPriceFor(id);
  if (list && unitOf(list) === "token") {
    return {
      inputPerMillion: round4(list.inputPerMillion * rate),
      outputPerMillion: round4(list.outputPerMillion * rate),
      ...(list.cachedInputPerMillion !== undefined ? { cachedInputPerMillion: round4(list.cachedInputPerMillion * rate) } : {}),
      ...(list.offPeak ? { offPeak: {
        inputPerMillion: round4(list.offPeak.inputPerMillion * rate),
        outputPerMillion: round4(list.offPeak.outputPerMillion * rate),
        ...(list.offPeak.cachedInputPerMillion !== undefined ? { cachedInputPerMillion: round4(list.offPeak.cachedInputPerMillion * rate) } : {}),
      } } : {}),
      source: "list",
      asOf: listPriceAsOf(id) ?? USD_TO_CNY_AS_OF,
    };
  }
  const cost = options.catalogCost;
  if (cost && (cost.input !== undefined || cost.output !== undefined)) {
    const input = round4((cost.input ?? 0) * rate);
    const output = round4((cost.output ?? 0) * rate);
    return {
      inputPerMillion: input,
      outputPerMillion: output,
      source: "catalog",
      asOf: catalogAsOf,
      ...(input === 0 && output === 0 ? { free: "listed-zero" as const } : {}),
    };
  }
  return undefined;
}

export function estimatePriceFor(turn: Pick<PricedTurn, "driverKind" | "model">, operatorPrices: PriceList | null, at: Date = new Date()): ModelPrice | null {
  return operatorPrices?.[`${turn.driverKind}/${turn.model}`] ?? operatorPrices?.[turn.model] ??
    listPriceFor(turn.model, at) ?? operatorPrices?.default ?? null;
}

export function ledgerCost(
  turn: PricedTurn & { costUsd: number | null | undefined },
  operatorPrices: PriceList | null,
  at: Date = new Date(),
): { costUsd: number | null; costSource?: CostSource } {
  if (typeof turn.costUsd === "number" && Number.isFinite(turn.costUsd) && turn.costUsd >= 0) {
    return { costUsd: turn.costUsd, costSource: "reported" };
  }
  const unit = estimatePriceFor(turn, operatorPrices, at);
  if (!unit) return { costUsd: null };
  return { costUsd: billableFor(turn, { [turn.model]: unit }, at), costSource: "estimated" };
}

/**
 * The per-unit price of a model sold by the second, character or picture: the operator's own entry for it first, then
 * the list, then the meter table the domestic vendors' models are declared in. Null when no rate is known, which is the
 * usual case today — the vendors publish the meter but not a figure this module can vouch for.
 */
export function unitRateFor(
  model: string,
  operatorPrices: PriceList | null = null,
  at: Date = new Date(),
): ModelPrice | null {
  const operator = operatorPrices?.[model] ?? operatorPrices?.[model.trim().toLowerCase()];
  if (operator && unitOf(operator) !== "token") return operator;
  const list = listPriceFor(model, at);
  if (list && unitOf(list) !== "token") return list;
  return unitPriceFor(model);
}

/** The meter a model is sold by, whatever its price: token for a chat model, seconds/characters/images for the rest. */
export function unitOfModel(model: string, operatorPrices: PriceList | null = null): PriceUnit {
  return unitOf(unitRateFor(model, operatorPrices));
}

/**
 * What the ledger books for a call, a piece of speech, a picture or a clip: the money a measured quantity costs.
 *
 * Pass `costUsd` when the provider reported one and it is kept as reported. Otherwise the quantity is multiplied by the
 * per-unit rate, and marked `estimated` because that figure came from a price table rather than a receipt. A model whose
 * rate is unknown books `costUsd: null` — unpriced, never a silent zero, which is why a guessed rate is worse than none.
 */
export function ledgerUnitCost(
  turn: Pick<PricedTurn, "driverKind" | "model"> & { costUsd?: number | null; units: number },
  operatorPrices: PriceList | null,
  at: Date = new Date(),
): { costUsd: number | null; costSource?: CostSource } {
  if (typeof turn.costUsd === "number" && Number.isFinite(turn.costUsd) && turn.costUsd >= 0) {
    return { costUsd: turn.costUsd, costSource: "reported" };
  }
  // 运营方可以按 `driver/model` 或裸模型名写：两种都认，和 token 价的 priceFor 一致。
  const keyed = operatorPrices?.[`${turn.driverKind}/${turn.model}`] ?? operatorPrices?.[turn.model.trim().toLowerCase()];
  const rate = keyed && unitOf(keyed) !== "token" ? keyed : unitRateFor(turn.model, operatorPrices, at);
  const cost = unitBillableFor(turn.units, rate);
  return cost === null ? { costUsd: null } : { costUsd: cost, costSource: "estimated" };
}
