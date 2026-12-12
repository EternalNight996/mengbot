// 订阅点数发放规则：按实付金额折算，不再按档位固定值。
//
// 约定（2026-11-25 闸门②，产品决定）：
// - 1 点模型额度 = ¥0.01 成本（POINT_COST_FEN）。
// - 只有 MengBot 机器人托管档发点：5 档 × 月/半年/年 = 15 个 SKU，按实付 40% 发，剩 60% 毛利。
// - 记忆云端 6 档（memory_basic / memory_pro × 月/半年/年）卖的是记忆托管，
//   不是 MengBot 模型额度，grant=0；否则 40% 发点再叠加托管成本，毛利会掉到 60% 以下。
import type { SubscriptionPlan } from "../../packages/contracts/src/index.ts";

/** 1 点模型额度的成本（分）。 */
export const POINT_COST_FEN = 1;

/** 订阅实付中用于模型额度的比例：40% 成本 = 60% 毛利。 */
export const PLAN_CREDIT_RATE = 0.4;

/** 含模型额度的 MengBot 托管档位；记忆云端不在其中。 */
const MODEL_CREDIT_TIERS: ReadonlySet<string> = new Set([
  "personal",
  "pro",
  "max",
  "merchant",
  "merchant_pro",
]);

export function planIncludesModelCredits(tier: string | undefined | null): boolean {
  return Boolean(tier && MODEL_CREDIT_TIERS.has(tier));
}

/**
 * 按实付金额发点：floor(priceFen × 0.4)。
 * 向下取整只会让实际成本略低于 40%，不会超过；非正数/非法金额一律 0。
 */
export function planCreditsForAmount(priceFen: number): number {
  if (!Number.isFinite(priceFen) || priceFen <= 0) return 0;
  return Math.floor(priceFen * PLAN_CREDIT_RATE);
}

/** 某个订阅套餐按实付金额应发的点数；记忆云端/未知 tier 返回 0。 */
export function planCreditsForPlan(plan: Pick<SubscriptionPlan, "tier">, paidFen: number): number {
  if (!planIncludesModelCredits(plan.tier)) return 0;
  return planCreditsForAmount(paidFen);
}

/** 点数对应的模型成本（分）。 */
export function creditCostFen(points: number): number {
  if (!Number.isFinite(points) || points <= 0) return 0;
  return Math.floor(points) * POINT_COST_FEN;
}

/** 毛利率 = (实付 - 模型成本) / 实付；实付为 0 时返回 0，避免除零。 */
export function creditGrossMargin(paidFen: number, points: number): number {
  if (!Number.isFinite(paidFen) || paidFen <= 0) return 0;
  return (paidFen - creditCostFen(points)) / paidFen;
}
