import { describe, expect, it } from "vitest";
import { displayPriceFor, estimatePriceFor, LIST_PRICES, ledgerCost, listPriceFor, USD_TO_CNY_FALLBACK, usdToCnyRate } from "./model/model-prices.ts";
import { billableFor, DOMESTIC_LIST_PRICES, isOffPeak, type PriceList } from "./prices.ts";

const OFFICIAL = [
  "https://developers.openai.com/",
  "https://platform.claude.com/",
  "https://docs.x.ai/",
  "https://ai.google.dev/",
  "https://platform.minimax.io/",
  "https://openrouter.ai/",
  "https://api-docs.deepseek.com/",
  "https://platform.moonshot.ai/",
  "https://help.aliyun.com/",
  "https://cloud.tencent.com/",
  "https://mimo.mi.com/",
];

describe("built-in list prices", () => {
  it("names an official source and the day it was read for every entry, with sane numbers", () => {
    expect(Object.keys(LIST_PRICES).length).toBeGreaterThan(20);
    for (const [model, entry] of Object.entries(LIST_PRICES)) {
      expect(model, "keys are lower-case").toBe(model.toLowerCase());
      expect(entry.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(OFFICIAL.some((prefix) => entry.source.startsWith(prefix)), `${model}: ${entry.source}`).toBe(true);
      for (const period of [entry, ...(entry.changes ?? [])]) {
        expect(period.inputPerMillion).toBeGreaterThan(0);
        expect(period.outputPerMillion).toBeGreaterThan(0);
        expect(period.cachedInputPerMillion ?? 0).toBeLessThanOrEqual(period.inputPerMillion);
      }
      if (entry.offPeak) {
        expect(entry.offPeak.inputPerMillion).toBeLessThan(entry.inputPerMillion);
        expect(entry.offPeak.outputPerMillion).toBeLessThan(entry.outputPerMillion);
      }
    }
  });

  it("prices the domestic engines by the ids they report, without touching a vendor's own entry", () => {
    // Keys are the picker ids DeepSeek and Kimi report, so a turn booked under either spelling is priced.
    for (const model of [
      "deepseek-account/deepseek-flash", "deepseek-official/deepseek-flash", "deepseek-flash", "kimi-code/k3", "kimi-k3",
      "qwen3.7-plus", "qwen3.8-flash", "qwen4-max", "hy4", "hy4-flash", "mimo-v2.6-pro", "mimo-v2.6-flash",
      // The LiteLLM gateway's aliases bill at the upstream rate, so a proxied turn is priced too.
      "mengbot-deepseek-flash", "mengbot-deepseek-pro", "mengbot-qwen-plus", "mengbot-qwen-max",
      "mengbot-hunyuan", "mengbot-hunyuan-flash", "mengbot-mimo-pro", "mengbot-mimo-flash",
    ]) {
      expect(listPriceFor(model), model).not.toBeNull();
    }
    expect(listPriceFor("DeepSeek-Account/DeepSeek-Flash")).toMatchObject({
      inputPerMillion: 2 / 7.2, cachedInputPerMillion: 0.04 / 7.2, outputPerMillion: 8 / 7.2,
      offPeak: { inputPerMillion: 1 / 7.2, cachedInputPerMillion: 0.02 / 7.2, outputPerMillion: 4 / 7.2 },
    });
    // The domestic table only ever names a domestic model: a vendor id can never be overwritten by it.
    // Every id in this table belongs to a China-hosted engine we ship: DeepSeek, Kimi, Qwen, Tencent, Xiaomi.
    const domestic = ["deepseek", "kimi", "qwen", "hy4", "mimo", "mengbot"];
    for (const id of Object.keys(DOMESTIC_LIST_PRICES)) {
      expect(domestic.some((prefix) => id.startsWith(prefix)), id).toBe(true);
      expect(LIST_PRICES[id]).toBe(DOMESTIC_LIST_PRICES[id]);
    }
    // A gateway alias is the same meter as its upstream model, not a second price.
    for (const [alias, upstream] of [
      ["mengbot-deepseek-flash", "deepseek-flash"],
      ["mengbot-qwen-plus", "qwen3.7-plus"],
      ["mengbot-hunyuan-flash", "hy4-flash"],
      ["mengbot-mimo-pro", "mimo-v2.6-pro"],
    ] as const) {
      const proxied = DOMESTIC_LIST_PRICES[alias]!;
      const direct = DOMESTIC_LIST_PRICES[upstream]!;
      const figures = (entry: typeof proxied) => [entry.inputPerMillion, entry.cachedInputPerMillion, entry.outputPerMillion];
      expect(figures(proxied), alias).toEqual(figures(direct));
    }
  });

  it("looks models up case-insensitively, through catalog aliases, and follows announced price changes", () => {
    expect(listPriceFor("MiniMax-M3")).toEqual({ inputPerMillion: 0.3, cachedInputPerMillion: 0.06, outputPerMillion: 1.2 });
    expect(listPriceFor("gpt-5.5")).toEqual({ inputPerMillion: 5, cachedInputPerMillion: 0.5, outputPerMillion: 30 });
    expect(listPriceFor("gemini-3.8-flash-high", new Date("2026-12-31T23:00:00Z"))?.inputPerMillion).toBe(0.75);
    expect(listPriceFor("gemini-3.8-flash", new Date("2027-01-01T00:00:00Z"))).toEqual({ inputPerMillion: 1.5, cachedInputPerMillion: 0.15, outputPerMillion: 7.5 });
  });

  it("leaves models without a published price unpriced rather than guessing from a sibling", () => {
    for (const model of ["gpt-5.3-codex-spark", "grok-4", "grok-4-fast", "grok-3-mini", "meta-llama/llama-3.3-70b-instruct", "kimi-code/k4", "claude-fake", ""]) {
      expect(listPriceFor(model), model).toBeNull();
    }
  });
});

describe("what a model row shows in RMB", () => {
  it("converts the checked list price and keeps its own day and source", () => {
    expect(displayPriceFor("gpt-5.5", { rate: 7.2 })).toEqual({
      inputPerMillion: 36, outputPerMillion: 216, cachedInputPerMillion: 3.6, source: "list", asOf: "2026-09-23",
    });
  });

  it("falls back to the catalog's vendor cost, and marks a listed zero instead of calling it free", () => {
    const doubao = displayPriceFor("doubao-seed-1-6-251015", { catalogCost: { input: 0.11875, output: 1.18747 }, catalogAsOf: "2026-09-30T05:32:26.000Z", rate: 10 });
    expect(doubao).toMatchObject({ inputPerMillion: 1.1875, outputPerMillion: 11.8747, source: "catalog", asOf: "2026-09-30" });
    expect(displayPriceFor("glm-4.5-flash", { catalogCost: { input: 0, output: 0 }, catalogAsOf: "2026-09-30", rate: 7.2 }))
      .toMatchObject({ inputPerMillion: 0, outputPerMillion: 0, free: "listed-zero" });
  });

  it("treats OpenRouter's :free ids as a free tier, and leaves an unknown model without a price", () => {
    expect(displayPriceFor("nvidia/nemotron-3-super-120b-a12b:free", { rate: 7.2 })).toMatchObject({ free: "tier" });
    expect(displayPriceFor("claude-fake", { rate: 7.2 })).toBeUndefined();
    expect(displayPriceFor("", { rate: 7.2 })).toBeUndefined();
  });

  it("reads an installation's own rate and falls back to the checked one", () => {
    expect(usdToCnyRate({ MB_USD_CNY: "8" })).toBe(8);
    expect(usdToCnyRate({ MB_USD_CNY: "not-a-number" })).toBe(USD_TO_CNY_FALLBACK);
    expect(usdToCnyRate({})).toBe(USD_TO_CNY_FALLBACK);
  });

  it("shows DeepSeek's official RMB card: peak as the row, off-peak alongside", () => {
    expect(displayPriceFor("deepseek-flash", { rate: 7.2 })).toMatchObject({
      inputPerMillion: 2, outputPerMillion: 8, cachedInputPerMillion: 0.04,
      offPeak: { inputPerMillion: 1, outputPerMillion: 4, cachedInputPerMillion: 0.02 },
    });
    expect(displayPriceFor("deepseek-v4-pro", { rate: 7.2 })).toMatchObject({
      inputPerMillion: 9, outputPerMillion: 27, cachedInputPerMillion: 0.3,
      offPeak: { inputPerMillion: 4.5, outputPerMillion: 13.5 },
    });
  });
});

describe("DeepSeek 的高峰与空闲时段", () => {
  it("reads Beijing 00:30–08:30 as off-peak, whatever this computer's zone", () => {
    expect(isOffPeak(new Date("2026-11-22T16:29:00Z"))).toBe(false); // 00:29 北京
    expect(isOffPeak(new Date("2026-11-22T16:30:00Z"))).toBe(true); // 00:30
    expect(isOffPeak(new Date("2026-11-23T00:29:00Z"))).toBe(true); // 08:29
    expect(isOffPeak(new Date("2026-11-23T00:30:00Z"))).toBe(false); // 08:30
  });

  it("bills a DeepSeek turn at the tier its hour belongs to", () => {
    const prices: PriceList = { "deepseek-flash": DOMESTIC_LIST_PRICES["deepseek-flash"]! };
    const turn = { driverKind: "deepseekAgent", model: "deepseek-flash", input: 1_000_000, cachedInput: 900_000, output: 100_000 };
    // 12:00 北京：高峰价 ¥2 / 缓存 ¥0.04 / ¥8（USD 口径为 ÷7.2）。
    expect(billableFor(turn, prices, new Date("2026-11-23T04:00:00Z"))).toBeCloseTo((0.1 * 2 + 0.9 * 0.04 + 0.1 * 8) / 7.2, 9);
    // 04:00 北京：空闲五折 ¥1 / ¥0.02 / ¥4。
    expect(billableFor(turn, prices, new Date("2026-11-22T20:00:00Z"))).toBeCloseTo((0.1 * 1 + 0.9 * 0.02 + 0.1 * 4) / 7.2, 9);
  });

  it("keeps a model without an off-peak card at one price all day", () => {
    const prices: PriceList = { "gpt-5.5": { inputPerMillion: 5, outputPerMillion: 30 } };
    const turn = { driverKind: "codex", model: "gpt-5.5", input: 1_000_000, output: 100_000 };
    const day = billableFor(turn, prices, new Date("2026-11-23T04:00:00Z"));
    const night = billableFor(turn, prices, new Date("2026-11-22T20:00:00Z"));
    expect(night).toBe(day);
  });
});

describe("what the ledger books for a settled turn", () => {
  const codex = { driverKind: "codex", model: "gpt-5.5", input: 1_000_000, cachedInput: 400_000, output: 100_000 };
  // 600k fresh at $5, 400k cached at $0.50, 100k out at $30
  const codexListCost = 0.6 * 5 + 0.4 * 0.5 + 0.1 * 30;

  it("keeps an engine's own cost as reported", () => {
    expect(ledgerCost({ ...codex, costUsd: 0.42 }, null)).toEqual({ costUsd: 0.42, costSource: "reported" });
    expect(ledgerCost({ ...codex, costUsd: 0 }, null)).toEqual({ costUsd: 0, costSource: "reported" });
  });

  it("estimates a turn that reported tokens but no price from the list", () => {
    const booked = ledgerCost({ ...codex, costUsd: null }, null);
    expect(booked.costSource).toBe("estimated");
    expect(booked.costUsd).toBeCloseTo(codexListCost, 9);
    expect(ledgerCost({ ...codex, costUsd: Number.NaN }, null).costUsd).toBeCloseTo(codexListCost, 9);
    expect(ledgerCost({ ...codex, costUsd: -1 }, null).costSource).toBe("estimated");
    expect(ledgerCost({ driverKind: "openaiCompat", model: "x-ai/grok-4.7", input: 1_000_000, output: 1_000_000, costUsd: null }, null).costUsd).toBeCloseTo(1.6 + 4.8, 9);
  });

  it("lets the operator's price for that model replace the list, and uses their default only for unlisted models", () => {
    const operator: PriceList = {
      "codex/gpt-5.5": { inputPerMillion: 1, outputPerMillion: 2 },
      "grok-4.7": { inputPerMillion: 3, outputPerMillion: 3 },
      default: { inputPerMillion: 10, outputPerMillion: 10 },
    };
    expect(ledgerCost({ ...codex, costUsd: null }, operator).costUsd).toBeCloseTo(1 * 1 + 0.1 * 2, 9);
    expect(estimatePriceFor({ driverKind: "grok", model: "grok-4.7" }, operator)).toEqual({ inputPerMillion: 3, outputPerMillion: 3 });
    expect(estimatePriceFor({ driverKind: "codex", model: "gpt-5.4" }, operator)?.inputPerMillion).toBe(2.5);
    expect(ledgerCost({ driverKind: "acp", model: "fake-model", input: 1_000_000, output: 0, costUsd: null }, operator)).toEqual({ costUsd: 10, costSource: "estimated" });
  });

  it("books an unpriced model as unpriced, not as free", () => {
    expect(ledgerCost({ driverKind: "grokAgent", model: "fake-model", input: 5000, output: 100, costUsd: null }, null)).toEqual({ costUsd: null });
    expect(ledgerCost({ driverKind: "codex", model: "gpt-5.3-codex-spark", input: 5000, output: 100, costUsd: undefined }, { "claude-sonnet-5": { inputPerMillion: 1, outputPerMillion: 1 } })).toEqual({ costUsd: null });
  });
});
