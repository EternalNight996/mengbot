// Monthly subscription plans sold on the pay site, and the account's current subscription.
//
// A subscription is not a stored entitlement: it is derived from the paid orders that belong to the account.
// Each paid month buys the plan for that many days, and paying again before it ends stacks onto the end.

import { SUBSCRIPTION_PLANS, type SubscriptionPlan, type SubscriptionTier } from "../../packages/contracts/src/index.ts";

export { SUBSCRIPTION_PLANS };
export type { SubscriptionPlan, SubscriptionTier };

export interface SubscriptionView {
  sku: string;
  name: string;
  activeUntil: string;
  daysLeft: number;
  bots: number | null;
  apps: number | null;
  cards: number | null;
  rpm: number | null;
  vaults: number | null;
  tier: SubscriptionTier;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The shape the desktop's cloud session reads. Tier names match the app's plan selector. */
export interface DesktopEntitlement {
  plan: "free" | "pro";
  tier?: "personal" | "pro" | "max" | "merchant" | "merchant_pro" | "memory_basic" | "memory_pro";
  status: "active" | "inactive";
  expiresAt: number | null;
  /** 协议版本，恒 1，不用于比较新旧。 */
  version: 1;
  /** 权益状态最后一次变化的毫秒时间戳，单调递增；客户端缓存只接受更大的值。 */
  revision: number;
  /** seats 与 bots 同义；cards/rpm/vaults 是给记忆服务的显式配额（下发即生效）。 */
  caps?: {
    bots?: number | null;
    apps?: number | null;
    seats?: number | null;
    cards?: number | null;
    rpm?: number | null;
    vaults?: number | null;
  };
}

/** What the desktop app should treat this account as: the subscription, never a hard-coded free plan. */
export function desktopEntitlement(
  orders: ReadonlyArray<PaidSubscription>,
  now = Date.now(),
  /** 状态变更时间戳（支付/退款时写 kv）。不传就用最近一次支付时间，保证至少单调。 */
  revision?: number,
): DesktopEntitlement {
  const subscription = currentSubscription(orders, now);
  const stamp = revision ?? paidAtMs(orders.reduce<PaidSubscription>((latest, order) => (paidAtMs(order) > paidAtMs(latest) ? order : latest), orders[0] ?? { sku: "", priceFen: 0 }));
  const safeRevision = Number.isFinite(stamp) ? Math.max(0, stamp) : 0;
  if (!subscription) return { plan: "free", status: "inactive", expiresAt: null, version: 1, revision: safeRevision };
  return {
    plan: "pro",
    // 档位来自套餐契约本身（SUBSCRIPTION_PLANS[sku].tier），不在支付侧另存一张映射表。
    tier: subscription.tier,
    status: "active",
    expiresAt: new Date(subscription.activeUntil).getTime(),
    version: 1,
    revision: safeRevision,
    caps: {
      bots: subscription.bots,
      apps: subscription.apps,
      seats: subscription.bots,
      cards: subscription.cards,
      rpm: subscription.rpm,
      vaults: subscription.vaults,
    },
  };
}

export interface PaidSubscription {
  sku: string;
  priceFen: number;
  paidAt?: string | Date | null;
  refundedFen?: number;
}

const paidAtMs = (order: PaidSubscription): number => (order.paidAt ? new Date(order.paidAt).getTime() : Number.NaN);

/** The account's subscription now, from its paid orders: null when none is running. */
export function currentSubscription(orders: ReadonlyArray<PaidSubscription>, now = Date.now()): SubscriptionView | null {
  const paid = orders
    .filter((order) => order.paidAt && SUBSCRIPTION_PLANS[order.sku])
    // Refund relative to what this order actually paid, not today's list price: after a price change a fully
    // refunded old-price order must not stay active just because the new price is higher.
    .filter((order) => {
      const plan = SUBSCRIPTION_PLANS[order.sku]!;
      const paidFen = order.priceFen > 0 ? order.priceFen : plan.priceFen;
      return (order.refundedFen ?? 0) < paidFen;
    })
    .sort((a, b) => paidAtMs(a) - paidAtMs(b));
  if (!paid.length) return null;
  let until = 0;
  let latest: PaidSubscription | null = null;
  for (const order of paid) {
    const paidAt = paidAtMs(order);
    if (!Number.isFinite(paidAt)) continue;
    const plan = SUBSCRIPTION_PLANS[order.sku]!;
    // Paying early stacks, never overlaps: the next month starts when the current one ends.
    until = Math.max(until, paidAt) + plan.days * DAY_MS;
    latest = order;
  }
  if (!latest || until <= now) return null;
  const plan = SUBSCRIPTION_PLANS[latest.sku]!;
  return {
    sku: plan.id,
    name: plan.name,
    activeUntil: new Date(until).toISOString(),
    daysLeft: Math.max(1, Math.ceil((until - now) / DAY_MS)),
    bots: plan.bots,
    apps: plan.apps,
    cards: plan.cards,
    rpm: plan.rpm,
    vaults: plan.vaults,
  // 注意：vaults / rpm 目前在 memory-eternal 侧还没做限额校验（只做了 cards），
  // 订阅页已按此数值承诺，对方落地前这两个数是"宣称"而非"执行"。
  // 对方接入要求见 docs/memory-eternal-quota-request.md。
    tier: plan.tier,
  };
}
