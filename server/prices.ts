// The operator's own sell prices, never a vendor rate card.

/**
 * What a model's meter counts. Chat models are sold per token; a voice model per second of the call or per character
 * spoken, a picture model per image. A per-million-token figure on one of those would make the usage page's cost
 * column lie, so a model sold by any of the others carries `unit` and `unitPrice` instead.
 */
export type PriceUnit = "token" | "second" | "character" | "image" | "minute";

export const PRICE_UNITS: readonly PriceUnit[] = ["token", "second", "character", "image", "minute"];

/** 分时价：厂商在空闲时段打折时，这三项替换高峰价。口径与上面三项一致（USD / 百万 token）。 */
export interface OffPeakPrice {
  inputPerMillion: number;
  outputPerMillion: number;
  cachedInputPerMillion?: number;
}

export interface ModelPrice {
  inputPerMillion: number;
  outputPerMillion: number;
  cachedInputPerMillion?: number;
  /** How this model is sold. Absent (or "token") means a per-token chat model, priced by the three fields above. */
  unit?: PriceUnit;
  /** USD for one `unit`: one second of a call, one character of speech, one picture. Never per million. */
  unitPrice?: number;
  /** 空闲时段价（DeepSeek：北京时间 00:30–08:30 五折）。缺省表示厂商没有分时价。 */
  offPeak?: OffPeakPrice;
}

/** Keyed by `driver/model`, by model id, or `default`. */
export type PriceList = Record<string, ModelPrice>;

/**
 * A price as an operator writes it in Settings: either the three per-million figures for a chat model, or one
 * per-unit figure for speech, pictures and clips. Stored in that shape; turned into a {@link ModelPrice} on read,
 * because the ledger wants one shape and a unit price has no token figures to give it.
 */
export type WrittenPrice =
  | { unit?: "token"; inputPerMillion: number; outputPerMillion: number; cachedInputPerMillion?: number }
  | { unit: Exclude<PriceUnit, "token">; unitPrice: number };

export function toModelPrice(written: WrittenPrice): ModelPrice {
  // 判据是「有没有 unitPrice」而不是 union 的 unit 字面量：两边的 unit 都是可选的，靠字面量收窄不可靠。
  if ("unitPrice" in written) {
    // The token figures stay zero on a unit price: every reader asks unitOf() first and never multiplies them.
    return { inputPerMillion: 0, outputPerMillion: 0, unit: written.unit, unitPrice: written.unitPrice };
  }
  return {
    inputPerMillion: written.inputPerMillion,
    outputPerMillion: written.outputPerMillion,
    ...(written.cachedInputPerMillion !== undefined ? { cachedInputPerMillion: written.cachedInputPerMillion } : {}),
    ...(written.unit ? { unit: written.unit } : {}),
  };
}

export function writtenPriceList(prices: Record<string, WrittenPrice> | null | undefined): PriceList | null {
  if (!prices || !Object.keys(prices).length) return null;
  const out: PriceList = {};
  for (const [key, written] of Object.entries(prices)) out[key] = toModelPrice(written);
  return out;
}

export interface PricedTurn {
  driverKind: string;
  model: string;
  input: number;
  output: number;
  cachedInput?: number;
}

export function priceFor(turn: Pick<PricedTurn, "driverKind" | "model">, prices: PriceList): ModelPrice | null {
  return prices[`${turn.driverKind}/${turn.model}`] ?? prices[turn.model] ?? prices.default ?? null;
}

const clean = (value: number | undefined): number => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0);

/** The meter a price is quoted in; a price with no `unit` is the per-token chat price this module has always meant. */
export function unitOf(price: Partial<ModelPrice> | null | undefined): PriceUnit {
  return price?.unit ?? "token";
}

/**
 * USD for a measured amount of a model sold by the second, character, picture or minute, or null when no rate is known.
 * A token-priced model answers null: its cost comes from `billableFor`, and multiplying a per-token figure by seconds
 * would invent a bill.
 */
export function unitBillableFor(units: number, price: Partial<ModelPrice> | null | undefined): number | null {
  if (!price || unitOf(price) === "token") return null;
  const rate = price.unitPrice;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0) return null;
  return clean(units) * rate;
}

/** A price the operator publishes together with where it came from and the day it was read, as the list prices do. */
export interface DatedPrice extends ModelPrice {
  asOf: string;
  source: string;
}

/** The same, for a model sold per unit: `unit` says which unit `unitPrice` is quoted in. */
export interface DatedUnitPrice extends DatedPrice {
  unit: PriceUnit;
}

const perMillion = (source: string, input: number, cached: number, output: number, asOf = "2026-11-16"): DatedPrice => ({
  inputPerMillion: input,
  cachedInputPerMillion: cached,
  outputPerMillion: output,
  asOf,
  source,
});

const DEEPSEEK = "https://api-docs.deepseek.com/quick_start/pricing";
const MOONSHOT = "https://platform.moonshot.ai/docs/pricing/chat";
const QWEN = "https://help.aliyun.com/zh/model-studio/model-pricing";
const TOKENHUB = "https://cloud.tencent.com/document/product/1823/130055";
const MIMO = "https://mimo.mi.com/docs/zh-CN/price/pay-as-you-go";
const MOSS = "https://platform.moss.cn/docs";
const ARK = "https://www.volcengine.com/docs/82379";

/**
 * DeepSeek 官方人民币刊例价，按本模块的 USD 口径折算（÷ 7.2）：高峰是标准价，空闲时段（北京时间 00:30–08:30）五折。
 * 缓存命中价单独一行：DeepSeek 的缓存命中约为未命中的 1/50，旧表把它当成未命中的 1/10 会高估长上下文会话的成本。
 */
const deepSeekPrice = (inputCny: number, cachedCny: number, outputCny: number): DatedPrice => ({
  inputPerMillion: inputCny / 7.2,
  cachedInputPerMillion: cachedCny / 7.2,
  outputPerMillion: outputCny / 7.2,
  offPeak: {
    inputPerMillion: inputCny / 14.4,
    cachedInputPerMillion: cachedCny / 14.4,
    outputPerMillion: outputCny / 14.4,
  },
  asOf: "2026-11-23",
  source: DEEPSEEK,
});

/**
 * The operator's own default prices for the domestic engines MengBot ships with, in USD per million tokens — this
 * module's rule, so no vendor rate card is copied here. Keys are the model ids these engines report: the picker id with
 * its vendor prefix (`deepseek-account/deepseek-flash`), and the bare id the same engine sometimes reports, so a turn
 * booked under either spelling is priced. A model this table has no figure for stays unpriced rather than free; an
 * operator overrides any entry per instance through `billing.prices` (see `priceFor`).
 *
 * Voice and image models (moss-live, TTS, transcription, doubao-seedream) are not here on purpose: they are sold per
 * call, second or picture, not per token, and a per-token figure would make the usage page's cost column lie. The meter
 * each of them is sold by is `DOMESTIC_UNIT_PRICES` below.
 */
export const DOMESTIC_LIST_PRICES: Readonly<Record<string, DatedPrice>> = {
  // DeepSeek Flash（deepseek-flash，实际由 DeepSeek-V4.1-Flash-1017 服务）：官方高峰价 ¥2 / 缓存命中 ¥0.04 / ¥8。
  "deepseek-account/deepseek-flash": deepSeekPrice(2, 0.04, 8),
  "deepseek-official/deepseek-flash": deepSeekPrice(2, 0.04, 8),
  "deepseek-flash": deepSeekPrice(2, 0.04, 8),
  // DeepSeek Pro / V4 Pro：官方高峰价 ¥9 / 缓存命中 ¥0.30 / ¥27。
  "deepseek-account/deepseek-v4-pro": deepSeekPrice(9, 0.3, 27),
  "deepseek-official/deepseek-v4-pro": deepSeekPrice(9, 0.3, 27),
  "deepseek-v4-pro": deepSeekPrice(9, 0.3, 27),
  // 旧 id deepseek-v4-flash 已下线，请求由 DeepSeek-V4.1-Flash-1017 服务并按 Flash 价计费（官方说明）。
  "deepseek-account/deepseek-v4-flash": deepSeekPrice(2, 0.04, 8),
  "deepseek-official/deepseek-v4-flash": deepSeekPrice(2, 0.04, 8),
  "deepseek-v4-flash": deepSeekPrice(2, 0.04, 8),
  // Kimi K3: Moonshot's coding model, at the Kimi K2 API rates until its own card is published.
  "kimi-code/k3": perMillion(MOONSHOT, 0.6, 0.15, 2.5),
  "kimi-k3": perMillion(MOONSHOT, 0.6, 0.15, 2.5),
  // Qwen on DashScope: mainland list prices in CNY per million tokens, divided by 7.1, at the ≤256K input tier.
  "qwen3.7-plus": perMillion(QWEN, 0.2817, 0.0563, 1.1268, "2026-11-20"),
  "qwen3.8-flash": perMillion(QWEN, 0.1127, 0.0141, 0.3803, "2026-11-20"),
  "qwen4-max": perMillion(QWEN, 1.4085, 0.0704, 4.2254, "2026-11-20"),
  // Tencent TokenHub: the Hunyuan platform itself stopped selling on 2026-09-30, so these are its current models.
  "hy4": perMillion(TOKENHUB, 0.8451, 0.0423, 2.5352, "2026-11-20"),
  "hy4-flash": perMillion(TOKENHUB, 0.0704, 0.0028, 0.2817, "2026-11-20"),
  // Xiaomi MiMo pay-as-you-go: CNY list prices divided by 7.1.
  "mimo-v2.6-pro": perMillion(MIMO, 0.4225, 0.0035, 0.8451, "2026-11-20"),
  "mimo-v2.6-flash": perMillion(MIMO, 0.1408, 0.0028, 0.2817, "2026-11-20"),
  // The LiteLLM gateway's aliases (deploy/aggregate/litellm): a turn MengBot sends through the proxy is booked under the
  // alias, so every family we price carries the same figures under its mengbot-* name. Kimi has no published card yet:
  // its two aliases stay unpriced rather than borrowing a sibling's rate.
  "mengbot-deepseek-flash": deepSeekPrice(2, 0.04, 8),
  "mengbot-deepseek-pro": deepSeekPrice(9, 0.3, 27),
  "mengbot-qwen-plus": perMillion(QWEN, 0.2817, 0.0563, 1.1268, "2026-11-20"),
  "mengbot-qwen-max": perMillion(QWEN, 1.4085, 0.0704, 4.2254, "2026-11-20"),
  "mengbot-hunyuan": perMillion(TOKENHUB, 0.8451, 0.0423, 2.5352, "2026-11-20"),
  "mengbot-hunyuan-flash": perMillion(TOKENHUB, 0.0704, 0.0028, 0.2817, "2026-11-20"),
  "mengbot-mimo-pro": perMillion(MIMO, 0.4225, 0.0035, 0.8451, "2026-11-20"),
  "mengbot-mimo-flash": perMillion(MIMO, 0.1408, 0.0028, 0.2817, "2026-11-20"),
};

const perUnit = (source: string, unit: PriceUnit): DatedUnitPrice => ({
  // A unit-priced model has no per-token rate at all: the zeros say so instead of looking like a free chat model.
  inputPerMillion: 0,
  outputPerMillion: 0,
  unit,
  asOf: "2026-11-16",
  source,
});

/**
 * The models MengBot ships with that are sold by something other than the token, and the meter each one is sold by,
 * read from the vendor's own documentation on `asOf`. Keys are the ids those engines report (`capability-bundles.ts`).
 *
 * A `unitPrice` is written only where the vendor publishes one this module can vouch for (DeepSeek's 应用 API).
 * The rest stay without a figure: a guessed rate would be an invented bill, so a row for one of these models books the
 * seconds, characters or pictures it measured and stays **unpriced** — the usage page shows "—" rather than "$0", and
 * the CSV carries the quantity with an empty unit cost.
 */
export const DOMESTIC_UNIT_PRICES: Readonly<Record<string, DatedUnitPrice>> = {
  // DeepSeek 应用 API 的语音与识别：刊例价（语音合成 ¥3 / 万字符，语音识别 ¥0.78 / 小时），按本模块的 USD 口径折算。
  "deepseek-tts": { ...perUnit(DEEPSEEK, "character"), unitPrice: 3 / 10_000 / 7.2 },
  "deepseek-asr": { ...perUnit(DEEPSEEK, "second"), unitPrice: 0.78 / 3_600 / 7.2 },
  // Realtime voice: the call is sold by the second it stays open.
  "moss-live-1.0": perUnit(MOSS, "second"),
  // Speech: sold by the character spoken.
  "moss-tts-1.5-flash": perUnit(MOSS, "character"),
  // Transcription: sold by the second of audio sent.
  "moss-transcribe-1.0": perUnit(MOSS, "second"),
  // Pictures: sold by the image generated.
  "doubao-seedream-3-0-t2i-250415": perUnit(ARK, "image"),
  "doubao-seedream-5-0-260128": perUnit(ARK, "image"),
  "doubao-seedream-5-0-pro-260628": perUnit(ARK, "image"),
  "doubao-seedream-5-0-flash-260915": perUnit(ARK, "image"),
  "doubao-seedream-5-5-261028": perUnit(ARK, "image"),
  // 旧 preset 写过的 dotted ID，保留给已保存的配置，单位不变。
  "doubao-seedream-5.0-flash": perUnit(ARK, "image"),
  // Clips: sold by the second of the clip asked for.
  "doubao-seedance-1-0-pro": perUnit(ARK, "second"),
  "doubao-seedance-2-5-260628": perUnit(ARK, "second"),
  "doubao-seedance-2-5-flash-261115": perUnit(ARK, "second"),
};

/** The meter and (when known) the per-unit rate of a model sold by the second, character or picture; null if none. */
export function unitPriceFor(model: string): DatedUnitPrice | null {
  if (!model) return null;
  const key = model.trim().toLowerCase();
  return DOMESTIC_UNIT_PRICES[key] ?? null;
}

/**
 * 厂商是否在空闲时段打折：DeepSeek 的空闲时段是北京时间 00:30–08:30（UTC+8），价格是高峰的五折。
 * 只认北京时间的钟点，不看运行这台电脑的时区：账单按厂商的钟走。
 */
export function isOffPeak(at: Date): boolean {
  const minutes = (at.getUTCHours() * 60 + at.getUTCMinutes() + 8 * 60) % 1440;
  return minutes >= 30 && minutes < 8 * 60 + 30;
}

export function billableFor(turn: PricedTurn, prices: PriceList, at: Date = new Date()): number | null {
  const price = priceFor(turn, prices);
  if (!price) return null;
  // A model sold per second or per picture has no per-token bill: 0 tokens is not the same as $0. Its money comes from
  // `unitBillableFor` and the quantity the writer booked.
  if (unitOf(price) !== "token") return null;
  // 分时价：一笔账按它发生时的档位计价，事后改价不会重写历史账单（历史成本已落账）。
  const tier = price.offPeak && isOffPeak(at) ? price.offPeak : price;
  const input = clean(turn.input);
  const cached = Math.min(clean(turn.cachedInput), input);
  const fresh = input - cached;
  const cachedRate = tier.cachedInputPerMillion ?? tier.inputPerMillion;
  return (fresh * tier.inputPerMillion + cached * cachedRate + clean(turn.output) * tier.outputPerMillion) / 1_000_000;
}
