import { describe, expect, it } from "vitest";
import { SUBSCRIPTION_PLANS } from "../../packages/contracts/src/index.ts";
import {
  PLAN_CREDIT_RATE,
  creditCostFen,
  creditGrossMargin,
  planCreditsForAmount,
  planCreditsForPlan,
  planIncludesModelCredits,
} from "./plan-credits.ts";

/** 契约里全部 21 个订阅 SKU：15 个 MengBot 托管档 + 6 个记忆云端档。 */
const PLANS = Object.values(SUBSCRIPTION_PLANS);
const HOST_PLANS = PLANS.filter((plan) => planIncludesModelCredits(plan.tier));
const MEMORY_PLANS = PLANS.filter((plan) => plan.tier.startsWith("memory"));

/** 15 个 MengBot 托管档当前价目下应发的点数（写成常量，防止公式被悄悄改掉）。 */
const EXPECTED_POINTS: Record<string, number> = {
  "sub-personal": 720,
  "sub-personal-half": 3960,
  "sub-personal-year": 7200,
  "sub-pro": 4720,
  "sub-pro-half": 25960,
  "sub-pro-year": 47200,
  "sub-max": 15960,
  "sub-max-half": 87760,
  "sub-max-year": 159600,
  "sub-merchant": 7960,
  "sub-merchant-half": 43800,
  "sub-merchant-year": 79600,
  "sub-merchant-pro": 39960,
  "sub-merchant-pro-half": 219800,
  "sub-merchant-pro-year": 399600,
};

describe("订阅点数：15 个托管档按实付 40% 发，6 个记忆档不发", () => {
  it("契约里正好 21 个订阅 SKU：15 个托管档 + 6 个记忆档", () => {
    expect(PLANS).toHaveLength(21);
    expect(HOST_PLANS).toHaveLength(15);
    expect(MEMORY_PLANS).toHaveLength(6);
    expect(Object.keys(EXPECTED_POINTS).sort()).toEqual(HOST_PLANS.map((plan) => plan.id).sort());
  });

  it.each(HOST_PLANS.map((plan) => [plan.id, plan.priceFen, EXPECTED_POINTS[plan.id]!] as const))(
    "%s：实付 %i 分 → %i 点，成本占比 40%，毛利率 60%",
    (sku, priceFen, expectedPoints) => {
      const plan = SUBSCRIPTION_PLANS[sku]!;
      const points = planCreditsForPlan(plan, priceFen);
      expect(points).toBe(expectedPoints);
      expect(points).toBe(Math.floor(priceFen * PLAN_CREDIT_RATE));

      // 1 点 = ¥0.01：points × 0.01 ÷ (priceFen / 100) 必须正好是 0.40。
      const costShare = (points * 0.01) / (priceFen / 100);
      expect(costShare).toBeCloseTo(0.4, 10);
      expect(creditCostFen(points)).toBe(points * 1);
      expect(creditGrossMargin(priceFen, points)).toBeCloseTo(0.6, 10);
    },
  );

  it.each(MEMORY_PLANS.map((plan) => [plan.id, plan.priceFen] as const))(
    "%s：记忆云端 %i 分 → grant=0（不消耗 MengBot 模型额度）",
    (sku, priceFen) => {
      const plan = SUBSCRIPTION_PLANS[sku]!;
      expect(planIncludesModelCredits(plan.tier)).toBe(false);
      expect(planCreditsForPlan(plan, priceFen)).toBe(0);
    },
  );

  it("非整数/非法金额不发点；向下取整不会超过 40%", () => {
    expect(planCreditsForAmount(0)).toBe(0);
    expect(planCreditsForAmount(-100)).toBe(0);
    expect(planCreditsForAmount(Number.NaN)).toBe(0);
    expect(planCreditsForAmount(1999)).toBe(799);
    expect(creditGrossMargin(1999, 799)).toBeGreaterThanOrEqual(0.6);
  });
});
