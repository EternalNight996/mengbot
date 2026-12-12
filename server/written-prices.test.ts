import { describe, expect, it } from "vitest";
import { ledgerUnitCost } from "./model/model-prices.ts";
import { toModelPrice, unitOf, unitPriceFor, writtenPriceList } from "./prices.ts";

describe("运营方自己写的价目：两种口径", () => {
  it("按百万 token 的条目原样变成价目", () => {
    const list = writtenPriceList({ "claudeAgent/claude-sonnet-5": { inputPerMillion: 3, outputPerMillion: 15, cachedInputPerMillion: 0.3 } });
    expect(list!["claudeAgent/claude-sonnet-5"]).toMatchObject({ inputPerMillion: 3, outputPerMillion: 15, cachedInputPerMillion: 0.3 });
    expect(unitOf(list!["claudeAgent/claude-sonnet-5"])).toBe("token");
  });

  it("按单位的条目：token 数字清零，计费单位与单价保留", () => {
    const price = toModelPrice({ unit: "second", unitPrice: 0.0004 });
    expect(price).toMatchObject({ unit: "second", unitPrice: 0.0004, inputPerMillion: 0, outputPerMillion: 0 });
    expect(unitOf(price)).toBe("second");
  });

  it("一张图、一千字符、一分钟都能写", () => {
    for (const [unit, rate] of [["image", 0.02], ["character", 0.00001], ["minute", 0.02]] as const) {
      expect(toModelPrice({ unit, unitPrice: rate })).toMatchObject({ unit, unitPrice: rate });
    }
  });

  it("空表与缺省都回 null，不造一个空价目", () => {
    expect(writtenPriceList(undefined)).toBeNull();
    expect(writtenPriceList({})).toBeNull();
  });

  it("单位价进账本：数量 × 单价，标为估算", () => {
    const prices = writtenPriceList({ "live/moss-live-1.0": { unit: "second", unitPrice: 0.0004 } })!;
    expect(ledgerUnitCost({ driverKind: "live", model: "moss-live-1.0", units: 90, costUsd: null }, prices))
      .toEqual({ costUsd: expect.closeTo(0.036, 6), costSource: "estimated" });
  });

  it("没有单价的模型仍然不给数字", () => {
    expect(unitPriceFor("不存在的模型")).toBeNull();
    expect(ledgerUnitCost({ driverKind: "live", model: "不存在的模型", units: 90, costUsd: null }, null))
      .toEqual({ costUsd: null });
  });
});
