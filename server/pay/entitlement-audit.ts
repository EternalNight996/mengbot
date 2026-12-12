// 订阅权益核对：把"库里的订单"和"由订单推导出的权益"对一遍，找出数据层面的不一致。
//
// 为什么需要它：webhook 只覆盖"事件发生的那一刻"。如果漏推、或者订单被手工改过、或者套餐契约换代
// 导致某档位不再映射，用户在两端看到的状态就会长期错位，而没人会发现。这个模块把差异显式列出来。
//
// 纯函数：不读 DB、不写日志，输入订单数组 + 时间，输出 findings，方便单测与复用。
import { SUBSCRIPTION_PLANS, currentSubscription, desktopEntitlement, type PaidSubscription } from "./subscriptions.ts";

export type FindingLevel = "error" | "warn";

export interface AuditFinding {
  level: FindingLevel;
  code: string;
  email?: string;
  orderId?: string;
  message: string;
}

export interface AuditOrder extends PaidSubscription {
  id: string;
  kind?: string;
  status?: string;
  email?: string | null;
}

export interface AuditReport {
  generatedAt: number;
  scanned: number;
  findings: AuditFinding[];
  counts: { error: number; warn: number };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 按邮箱分组的已支付订阅订单（只有这些会影响权益推导）。 */
function paidSubscriptionOrders(orders: readonly AuditOrder[]): Map<string, AuditOrder[]> {
  const byEmail = new Map<string, AuditOrder[]>();
  for (const order of orders) {
    if (order.kind !== "subscription") continue;
    if (order.status !== "paid") continue;
    const email = String(order.email ?? "").trim().toLowerCase();
    if (!email) continue;
    const list = byEmail.get(email) ?? [];
    list.push(order);
    byEmail.set(email, list);
  }
  return byEmail;
}

/**
 * 核对规则：
 * 1. paid 的订阅订单必须能推导出订阅（否则是契约/SKU 漂移）；
 * 2. 推导出的订阅必须有 caps.cards（否则对方只能按 seats 兜底）；
 * 3. 退款额已达订单价、状态却仍是 paid（对账口径不一致）；
 * 4. paid 但没有 paidAt（时间轴缺失，续期与排期都会算错）。
 */
export function auditEntitlements(
  orders: readonly AuditOrder[],
  options: { now?: number; expiringWithinDays?: number } = {},
): AuditReport {
  const now = options.now ?? Date.now();
  const expiringWithinDays = options.expiringWithinDays ?? 7;
  const findings: AuditFinding[] = [];
  const byEmail = paidSubscriptionOrders(orders);

  for (const order of orders) {
    if (order.status === "paid" && !order.paidAt) {
      findings.push({
        level: "error",
        code: "paid-without-time",
        orderId: order.id,
        email: order.email ?? undefined,
        message: "订单状态为已支付但没有 paid_at，权益推导会把这一期算丢",
      });
    }
    const refunded = order.refundedFen ?? 0;
    if (order.status === "paid" && refunded >= order.priceFen && order.priceFen > 0) {
      findings.push({
        level: "error",
        code: "refund-not-settled",
        orderId: order.id,
        email: order.email ?? undefined,
        message: "退款额已达订单金额，状态却仍是 paid",
      });
    }
  }

  for (const [email, list] of byEmail) {
    const view = currentSubscription(list, now);
    if (!view) {
      findings.push({
        level: "error",
        code: "subscription-not-derived",
        email,
        message: "有已支付的订阅订单，但推导不出有效订阅（SKU 不在契约里，或全部已过期/已退款）",
      });
      continue;
    }
    const plan = SUBSCRIPTION_PLANS[view.sku];
    if (!plan) {
      findings.push({
        level: "error",
        code: "sku-not-in-contract",
        email,
        message: "订阅用的 SKU 不在套餐契约里：" + view.sku,
      });
      continue;
    }
    if (plan.cards == null || plan.rpm == null || plan.vaults == null) {
      findings.push({
        level: "warn",
        code: "caps-missing",
        email,
        message: "套餐 " + plan.id + " 没有显式 caps（cards/rpm/vaults），第三方只能按 seats 兜底",
      });
    }
    const entitlement = desktopEntitlement(list, now);
    if (entitlement.plan !== "pro" || entitlement.status !== "active") {
      findings.push({
        level: "error",
        code: "entitlement-inactive",
        email,
        message: "有有效订阅但 entitlement 不是 active/pro（推导链路异常）",
      });
    }
    const daysLeft = view.daysLeft;
    if (daysLeft <= expiringWithinDays) {
      findings.push({
        level: "warn",
        code: "expiring-soon",
        email,
        message: "订阅 " + daysLeft + " 天后到期（" + view.activeUntil + "）",
      });
    }
  }

  const counts = findings.reduce((acc, f) => {
    if (f.level === "error") acc.error += 1;
    else acc.warn += 1;
    return acc;
  }, { error: 0, warn: 0 });

  return { generatedAt: now, scanned: byEmail.size, findings, counts };
}

export { DAY_MS };
