// Unit-priced usage: a call is booked in seconds, speech in characters, a picture in images. The rule under test is
// that a quantity is only ever multiplied by a rate somebody can point at, and that nothing adds tokens to seconds.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ledgerUnitCost, listPriceFor, unitRateFor } from "./model/model-prices.ts";
import {
  DOMESTIC_UNIT_PRICES,
  PRICE_UNITS,
  billableFor,
  unitBillableFor,
  unitOf,
  unitPriceFor,
  type PriceList,
} from "./prices.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { appendUsage, flushUsageLedger, readUsage, summarizeUsage, usageCsv, type UsageRow } from "./usage/usage-ledger.ts";

/** $0.02 a second, $0.40 a thousand characters, $0.20 a picture: figures only a test may invent. */
const UNIT_PRICES: PriceList = {
  "moss-live-1.0": { inputPerMillion: 0, outputPerMillion: 0, unit: "second", unitPrice: 0.02 },
  "moss-tts-1.5-flash": { inputPerMillion: 0, outputPerMillion: 0, unit: "character", unitPrice: 0.0004 },
  "doubao-seedream-3-0-t2i-250415": { inputPerMillion: 0, outputPerMillion: 0, unit: "image", unitPrice: 0.2 },
};

function call(overrides: Partial<Omit<UsageRow, "at">> & { at?: string } = {}): Omit<UsageRow, "at"> & { at?: string } {
  return {
    botId: "b1",
    botName: "Ada",
    threadId: "t1",
    instanceId: "moss",
    driverKind: "live",
    model: "moss-live-1.0",
    input: 0,
    output: 0,
    unit: "second",
    units: 750,
    costUsd: null,
    trigger: { kind: "owner" },
    ...overrides,
  };
}

function tokenRow(overrides: Partial<Omit<UsageRow, "at">> & { at?: string } = {}): Omit<UsageRow, "at"> & { at?: string } {
  return call({ driverKind: "claudeAgent", model: "claude-sonnet-5", input: 1_000, output: 200, unit: undefined, units: undefined, costUsd: 0.5, ...overrides });
}

describe("what a model is sold by", () => {
  it("reads a price with no unit as the per-token chat price every row had before", () => {
    expect(PRICE_UNITS).toEqual(["token", "second", "character", "image", "minute"]);
    expect(unitOf(null)).toBe("token");
    expect(unitOf({ inputPerMillion: 1, outputPerMillion: 2 })).toBe("token");
    expect(unitOf({ inputPerMillion: 0, outputPerMillion: 0, unit: "second" })).toBe("second");
  });

  it("multiplies a quantity by its own unit price, and refuses to price one from tokens", () => {
    const perSecond = { inputPerMillion: 0, outputPerMillion: 0, unit: "second" as const, unitPrice: 0.02 };
    expect(unitBillableFor(750, perSecond)).toBeCloseTo(15, 9);
    expect(unitBillableFor(0, perSecond)).toBe(0);
    expect(unitBillableFor(-5, perSecond)).toBe(0);
    // A token-priced model has no per-unit rate, and a unit-priced model with no figure has no cost either.
    expect(unitBillableFor(60, { inputPerMillion: 1, outputPerMillion: 2 })).toBeNull();
    expect(unitBillableFor(60, { inputPerMillion: 0, outputPerMillion: 0, unit: "second" })).toBeNull();
    expect(unitBillableFor(60, null)).toBeNull();
  });

  it("keeps a per-token bill at zero tokens out of a per-second model", () => {
    // The price is per second: 0 tokens must not multiply into a confident $0.
    expect(billableFor({ driverKind: "live", model: "moss-live-1.0", input: 0, output: 0 }, UNIT_PRICES)).toBeNull();
    expect(billableFor({ driverKind: "claudeAgent", model: "claude-sonnet-5", input: 1_000, output: 0 }, { "claude-sonnet-5": { inputPerMillion: 3, outputPerMillion: 15 } })).toBeCloseTo(0.003, 9);
  });

  it("declares the meter of the domestic voice and picture models without inventing a figure", () => {
    expect(unitPriceFor("MOSS-Live-1.0")?.unit).toBe("second");
    expect(unitPriceFor("moss-tts-1.5-flash")?.unit).toBe("character");
    expect(unitPriceFor("doubao-seedream-3-0-t2i-250415")?.unit).toBe("image");
    for (const [id, entry] of Object.entries(DOMESTIC_UNIT_PRICES)) {
      expect(entry.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.source).toMatch(/^https:\/\//);
      // 只有厂商公开、我们核对过的单价才写进来（DeepSeek 的语音）；其余留空，行显示 unpriced 而不是 $0。
      if (entry.unitPrice !== undefined) {
        expect(id.startsWith("deepseek-"), id).toBe(true);
        expect(entry.unitPrice).toBeGreaterThan(0);
      }
    }
    // A voice model is not a chat model: it must not answer a per-token lookup with zeros.
    expect(listPriceFor("moss-live-1.0")).toBeNull();
    expect(unitRateFor("moss-live-1.0")).toMatchObject({ unit: "second" });
  });
});

describe("what the ledger books for a call, a piece of speech or a picture", () => {
  it("keeps a provider's own cost, prices a known rate from the quantity, and leaves an unknown rate unpriced", () => {
    expect(ledgerUnitCost({ driverKind: "live", model: "moss-live-1.0", units: 750, costUsd: 1.25 }, UNIT_PRICES)).toEqual({ costUsd: 1.25, costSource: "reported" });
    const estimated = ledgerUnitCost({ driverKind: "live", model: "moss-live-1.0", units: 750, costUsd: null }, UNIT_PRICES);
    expect(estimated.costSource).toBe("estimated");
    expect(estimated.costUsd).toBeCloseTo(15, 9);
    // The shipped table names the meter but no rate, so nothing is invented.
    expect(ledgerUnitCost({ driverKind: "live", model: "moss-live-1.0", units: 750, costUsd: null }, null)).toEqual({ costUsd: null });
    expect(ledgerUnitCost({ driverKind: "tts", model: "moss-tts-1.5-flash", units: 12_500, costUsd: null }, UNIT_PRICES).costUsd).toBeCloseTo(5, 9);
  });
});

describe("unit rows in the ledger", () => {
  let dataDir: string;
  beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "mengbot-units-")); });
  afterEach(async () => { await removeTempDir(dataDir); });

  const read = () => readUsage(dataDir, { from: new Date("2026-09-01T00:00:00Z"), to: new Date("2026-09-30T23:59:59Z") });

  it("books the seconds a call lasted, priced at the per-second rate it was given", async () => {
    await appendUsage(dataDir, call({ at: "2026-09-03T10:00:00.000Z" }), { prices: UNIT_PRICES });
    await flushUsageLedger(dataDir);
    const [row] = read();
    expect(row).toMatchObject({ unit: "second", units: 750, costSource: "estimated" });
    expect(row!.costUsd).toBeCloseTo(15, 9);
  });

  it("ignores a zero that a token price worked out for a row measured in seconds", async () => {
    // A caller that skipped the unit path books costUsd 0 (no tokens × a rate); the seconds are the real basis.
    await appendUsage(dataDir, call({ at: "2026-09-03T10:00:00.000Z", costUsd: 0, costSource: "reported" }), { prices: UNIT_PRICES });
    await flushUsageLedger(dataDir);
    const [row] = read();
    expect(row!.costUsd).toBeCloseTo(15, 9);
    expect(row).toMatchObject({ costSource: "estimated", unit: "second", units: 750 });
  });

  it("books the quantity and says unpriced when no rate is known, instead of guessing", async () => {
    await appendUsage(dataDir, call({ at: "2026-09-03T10:00:00.000Z", promptBytes: { stable: 4_000, volatile: 0 } }));
    await flushUsageLedger(dataDir);
    const [row] = read();
    // The prompt-estimate branch belongs to token rows: a call is not re-priced as tokens.
    expect(row).toMatchObject({ unit: "second", units: 750, input: 0, output: 0, costUsd: null });
    expect(row).not.toHaveProperty("costSource");
    expect(row).not.toHaveProperty("inputEstimated");
  });

  it("keeps a text turn a token row, and drops a meter the ledger does not know", async () => {
    await appendUsage(dataDir, tokenRow({ at: "2026-09-03T10:00:00.000Z" }));
    await appendUsage(dataDir, call({ at: "2026-09-03T11:00:00.000Z", unit: "furlong" as never, units: 3, costUsd: null, trigger: { kind: "user", email: "ada@example.test" } }));
    await flushUsageLedger(dataDir);
    const [tokens, dropped] = read();
    expect(tokens).not.toHaveProperty("unit");
    expect(tokens).not.toHaveProperty("units");
    expect(dropped).not.toHaveProperty("unit");
    expect(dropped).not.toHaveProperty("units");
  });

  it("sums money across meters but never sums the quantities into one number", async () => {
    const rows: UsageRow[] = [
      { ...call({ at: "2026-09-03T10:00:00.000Z", costUsd: 15, costSource: "estimated" }), at: "2026-09-03T10:00:00.000Z" } as UsageRow,
      {
        ...call({
          at: "2026-09-03T11:00:00.000Z", driverKind: "tts", model: "moss-tts-1.5-flash", unit: "character", units: 12_500, costUsd: 5,
          input: 0, output: 0,
        }),
        at: "2026-09-03T11:00:00.000Z",
      } as UsageRow,
      { ...tokenRow({ at: "2026-09-03T12:00:00.000Z" }), at: "2026-09-03T12:00:00.000Z" } as UsageRow,
    ];
    const summary = summarizeUsage(rows, "bot", UNIT_PRICES);
    const group = summary.groups[0]!;
    // The three quantities stay apart, each under its own meter.
    expect(group.units).toEqual({ second: 750, character: 12_500 });
    expect(group.unitCostUsd).toEqual({ second: 15, character: 5, token: 0.5 });
    expect(group.input).toBe(1_000);
    expect(group.output).toBe(200);
    expect(group.costUsd).toBeCloseTo(20.5, 9);
    // The operator's list prices the two unit rows; the chat model is not in it, so it adds nothing rather than a zero.
    expect(group.billableUsd).toBeCloseTo(20, 9);
  });

  it("writes unit columns only into a file that books a unit row", async () => {
    expect(usageCsv([{ ...tokenRow(), at: "2026-09-03T10:00:00.000Z" } as UsageRow]).split("\n")[0])
      .toBe("time,bot,model,engine,triggered_by,input_tokens,output_tokens,cached_input_tokens,cost_usd,cost_source,thread,department,person");
    const csv = usageCsv([
      { ...call({ at: "2026-09-03T10:00:00.000Z", costUsd: 15, costSource: "estimated" }), at: "2026-09-03T10:00:00.000Z" } as UsageRow,
      { ...tokenRow({ at: "2026-09-03T12:00:00.000Z" }), at: "2026-09-03T12:00:00.000Z" } as UsageRow,
    ]);
    const [header, priced, tokens] = csv.trim().split("\n");
    expect(header!.endsWith(",person,unit,units,unit_rate_usd")).toBe(true);
    expect(priced).toBe("2026-09-03T10:00:00.000Z,Ada,moss-live-1.0,live,This computer,0,0,0,15,estimated,t1,,,second,750,0.02");
    // A token row leaves the quantity empty: its counts are already in the token columns.
    expect(tokens!.endsWith(",t1,,,token,,")).toBe(true);
  });
});
