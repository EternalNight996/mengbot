// What a model row shows about money: RMB per million tokens, converted from the vendor's own currency for display.
// Settlement never reads this — the ledger prices a turn from the operator's sell prices (server/prices.ts).

/** One exchange rate for every money figure the app shows: RMB first, USD only on the wire. */
export const USD_TO_CNY_FALLBACK = 7.2;
export const USD_TO_CNY_AS_OF = "2026-11-19";

/** Convert a USD ledger figure to the RMB the UI prints. */
export function cnyFromUsd(usd: number, rate = USD_TO_CNY_FALLBACK): number {
  return Number.isFinite(usd) ? usd * (Number.isFinite(rate) && rate > 0 ? rate : USD_TO_CNY_FALLBACK) : Number.NaN;
}

/** Where the figures came from, so a reader can weigh them. */
export type ModelPriceSource = "list" | "catalog";

export interface ModelPriceView {
  /** RMB per million tokens, already converted for display. */
  inputPerMillion: number;
  outputPerMillion: number;
  cachedInputPerMillion?: number;
  /** 厂商的空闲时段价（人民币 / 百万 token）：DeepSeek 北京时间 00:30–08:30 五折。 */
  offPeak?: {
    inputPerMillion: number;
    outputPerMillion: number;
    cachedInputPerMillion?: number;
  };
  source: ModelPriceSource;
  /** ISO day the figures were read (or the catalog's own day). */
  asOf: string;
  /** `tier`: the vendor publishes a free tier for this model. `listed-zero`: the source lists 0, which can also be a
   * bundled plan; the row says so rather than calling it free. */
  free?: "tier" | "listed-zero";
}
