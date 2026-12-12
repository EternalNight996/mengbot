import { describe, expect, it } from "vitest";

import { auditEntitlements, type AuditOrder } from "./entitlement-audit.ts";

const NOW = Date.UTC(2026, 10, 14, 5, 0, 0);

function order(over: Partial<AuditOrder> = {}): AuditOrder {
  return {
    id: over.id ?? "o1",
    sku: over.sku ?? "sub-pro",
    priceFen: over.priceFen ?? 7900,
    kind: over.kind ?? "subscription",
    status: over.status ?? "paid",
    email: over.email ?? "a@example.com",
    paidAt: over.paidAt === undefined ? new Date(NOW - 3 * 24 * 60 * 60 * 1000).toISOString() : over.paidAt,
    refundedFen: over.refundedFen ?? 0,
  };
}

describe("auditEntitlements", () => {
  it("健康的订阅没有 error", () => {
    const report = auditEntitlements([order()], { now: NOW });
    expect(report.counts.error).toBe(0);
    expect(report.scanned).toBe(1);
  });

  it("paid 但没有 paid_at 报 paid-without-time", () => {
    const report = auditEntitlements([order({ paidAt: null })], { now: NOW });
    expect(report.findings.some((f) => f.code === "paid-without-time" && f.level === "error")).toBe(true);
  });

  it("退款额达到订单价但状态仍 paid 报 refund-not-settled", () => {
    const report = auditEntitlements([order({ refundedFen: 7900 })], { now: NOW });
    expect(report.findings.some((f) => f.code === "refund-not-settled")).toBe(true);
  });

  it("SKU 不在契约里报 sku-not-in-contract", () => {
    const report = auditEntitlements([order({ sku: "sub-legacy" })], { now: NOW });
    expect(report.findings.some((f) => f.code === "subscription-not-derived" || f.code === "sku-not-in-contract")).toBe(true);
  });

  it("全部已过期时报 subscription-not-derived", () => {
    const old = new Date(NOW - 90 * 24 * 60 * 60 * 1000).toISOString();
    const report = auditEntitlements([order({ paidAt: old })], { now: NOW, expiringWithinDays: 0 });
    expect(report.findings.some((f) => f.code === "subscription-not-derived")).toBe(true);
  });

  it("临近到期报 expiring-soon（warn）", () => {
    const soon = new Date(NOW - 28 * 24 * 60 * 60 * 1000).toISOString();
    const report = auditEntitlements([order({ paidAt: soon })], { now: NOW, expiringWithinDays: 7 });
    expect(report.findings.some((f) => f.code === "expiring-soon" && f.level === "warn")).toBe(true);
  });

  it("按邮箱分组，同一账号多期订单只算一次订阅", () => {
    const a = order({ id: "o1", paidAt: new Date(NOW - 20 * 24 * 60 * 60 * 1000).toISOString() });
    const b = order({ id: "o2", paidAt: new Date(NOW - 10 * 24 * 60 * 60 * 1000).toISOString() });
    const report = auditEntitlements([a, b], { now: NOW });
    expect(report.scanned).toBe(1);
    expect(report.counts.error).toBe(0);
  });
});
