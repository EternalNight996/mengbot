import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CREDIT_PACKS } from "../../packages/contracts/src/index.ts";

const here = new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const subscribeHtml = readFileSync(join(here, "subscribe.html"), "utf8");
const pricingHtml = readFileSync(join(here, "pricing.html"), "utf8");

/** 2026-11-25 产品决定：点数包只改点数，不改售价。 */
const EXPECTED: Record<string, { priceFen: number; points: number }> = {
  "credit-2k": { priceFen: 3000, points: 1200 },
  "credit-7k": { priceFen: 10000, points: 4000 },
  "credit-22k": { priceFen: 30000, points: 12000 },
};

describe("点数包：3 个 SKU 按实付 40% 发点，售价不变", () => {
  it("正好 3 个点数包，断言表一个不多一个不少", () => {
    expect(Object.keys(CREDIT_PACKS).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it.each(Object.entries(EXPECTED).map(([sku, value]) => [sku, value.priceFen, value.points] as const))(
    "%s：售价 %i 分、%i 点，成本占比 40%，毛利率 60%",
    (sku, priceFen, points) => {
      const pack = CREDIT_PACKS[sku]!;
      expect(pack.priceFen).toBe(priceFen);
      expect(pack.points).toBe(points);
      expect((pack.points * 0.01) / (pack.priceFen / 100)).toBeCloseTo(0.4, 10);
      expect(1 - (pack.points * 0.01) / (pack.priceFen / 100)).toBeCloseTo(0.6, 10);
    },
  );

  it("subscribe.html 的点数按梦币汇率折算，不再写死数值", () => {
    expect(subscribeHtml).toContain("var DREAM_POINT_CNY = 0.01");
    expect(subscribeHtml).toContain("var CREDIT_COST_RATE = 0.4");
    expect(subscribeHtml).toContain("var CREDIT_PRICES = { 'credit-2k': 30, 'credit-7k': 100, 'credit-22k': 300 }");
    expect(subscribeHtml).toContain("Math.floor((price / DREAM_POINT_CNY) * CREDIT_COST_RATE)");
    expect(pricingHtml).toContain("<b>1,200 点</b>");
    expect(pricingHtml).toContain("<b>4,000 点</b>");
    expect(pricingHtml).toContain("<b>12,000 点</b>");
  });
});
