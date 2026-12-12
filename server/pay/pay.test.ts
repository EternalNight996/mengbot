import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { mintUnlockCode, SKU_PRICES_FEN } from "./mint.ts";
import { createOrderStore } from "./orders.ts";
import { createSign, md5Lower, notifyAmountMatches, notifySign, verifyNotify } from "./xorpay.ts";
import { currentSubscription, desktopEntitlement, SUBSCRIPTION_PLANS } from "./subscriptions.ts";
import { marketResources, planCatalog } from "./resources.ts";
import { adminAllows, adminPermissionFor } from "./permissions.ts";
import { signSession, verifySession } from "./admin-auth.ts";

describe("XorPay protocol", () => {
  it("signs a create request as name+pay_type+price+order_id+notify_url+secret", () => {
    const secret = "s3cret";
    const sign = createSign({ name: "扩展解锁", payType: "native", price: "9.00", orderId: "MB1", notifyUrl: "https://pay.example/notify", secret });
    expect(sign).toBe(md5Lower("扩展解锁" + "native" + "9.00" + "MB1" + "https://pay.example/notify" + secret));
  });

  it("signs Alipay's channel with its own pay_type", () => {
    const secret = "s3cret";
    const sign = createSign({ name: "至尊永久", payType: "alipay", price: "299.00", orderId: "MB2", notifyUrl: "https://pay.example/notify", secret });
    expect(sign).toBe(md5Lower("至尊永久" + "alipay" + "299.00" + "MB2" + "https://pay.example/notify" + secret));
  });

  it("verifies a callback signature and rejects a changed amount", () => {
    const secret = "s3cret";
    const fields = { aoid: "a1", order_id: "MB1", pay_price: "9.00", pay_time: "2026-11-08 21:00:00" };
    const sign = notifySign({ ...fields, orderId: fields.order_id, payPrice: fields.pay_price, payTime: fields.pay_time, secret });
    expect(verifyNotify({ ...fields, sign }, secret)).toBe(true);
    expect(verifyNotify({ ...fields, pay_price: "0.01", sign }, secret)).toBe(false);
  });

  it("never treats an unconfigured secret as a valid signature", () => {
    const fields = { aoid: "a1", order_id: "MB1", pay_price: "9.00", pay_time: "2026-11-08 21:00:00" };
    // The old manual-mode hole: md5 over the fields + "" was computable by anyone.
    const forged = md5Lower(fields.aoid + fields.order_id + fields.pay_price + fields.pay_time + "");
    expect(verifyNotify({ ...fields, sign: forged }, "")).toBe(false);
  });

  it("only settles an order whose price matches the signed callback", () => {
    expect(notifyAmountMatches("9.00", 900)).toBe(true);
    expect(notifyAmountMatches("79.00", 7900)).toBe(true);
    expect(notifyAmountMatches("0.01", 900)).toBe(false);
    expect(notifyAmountMatches("", 900)).toBe(false);
    expect(notifyAmountMatches("abc", 900)).toBe(false);
  });
});

describe("minting a paid unlock", () => {
  it("mints a code the app can verify", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
    const code = mintUnlockCode({ sku: "extend-v1", id: "MB-1", privateKeyPem: pem });
    const [prefix, body, signature] = code.split(".");
    expect(prefix).toBe("MBU1");
    expect(JSON.parse(Buffer.from(body!, "base64url").toString("utf8"))).toEqual({ sku: "extend-v1", id: "MB-1" });
    expect(verify(null, Buffer.from(body!, "base64url"), publicKey, Buffer.from(signature!, "base64url"))).toBe(true);
  });

  it("prices the three SKUs in fen", () => {
    expect(SKU_PRICES_FEN).toEqual({ "extend-v1": 900, "plus-lifetime": 9900, "supreme-lifetime": 29900 });
  });
});

describe("admin RBAC", () => {
  it("lets support manage users but not money, settings or administrators", async () => {
    expect(await adminAllows("support", "users", "write")).toBe(true);
    expect(await adminAllows("support", "settings", "read")).toBe(false);
    expect(await adminAllows("support", "orders", "write")).toBe(false);
    expect(await adminAllows("support", "admins", "read")).toBe(false);
    expect(await adminAllows("ops", "market", "write")).toBe(true);
    expect(await adminAllows("ops", "settings", "write")).toBe(false);
    expect(await adminAllows("super_admin", "settings", "write")).toBe(true);
    expect(await adminAllows("nobody", "users", "read")).toBe(false);
  });

  it("maps console routes to resources and read/write", () => {
    expect(adminPermissionFor("POST", "/api/admin/refund")).toEqual({ resource: "orders", action: "write" });
    expect(adminPermissionFor("GET", "/api/admin/orders")).toEqual({ resource: "orders", action: "read" });
    expect(adminPermissionFor("GET", "/api/admin/admins")).toEqual({ resource: "admins", action: "read" });
    expect(adminPermissionFor("PUT", "/api/admin/market/item")).toEqual({ resource: "market", action: "write" });
    expect(adminPermissionFor("GET", "/api/admin/settings")).toEqual({ resource: "settings", action: "read" });
  });
});

describe("admin session", () => {
  it("carries role, admin id and version, and rejects a tampered or foreign signature", () => {
    const token = signSession(Date.now() + 60_000, "secret", "ops", "o@example.com", "adm_1", 3);
    expect(verifySession(token, "secret")).toMatchObject({ role: "ops", email: "o@example.com", sub: "adm_1", version: 3 });
    expect(verifySession(token, "other-secret")).toBeNull();
    expect(verifySession(token.slice(0, -1) + "x", "secret")).toBeNull();
  });
});

describe("resource manifest", () => {
  const manifest = marketResources({ marketBase: "https://market.example/", apiBase: "https://api.example/", region: "cn", now: new Date("2026-11-10T00:00:00Z") });

  it("points every asset kind at its list, with team files on the storefront", () => {
    expect(manifest.format).toBe("mengbot.resources");
    expect(manifest.generatedAt).toBe("2026-11-10T00:00:00.000Z");
    expect(manifest.resources.map((entry) => entry.kind)).toEqual(["teams", "workflows", "skills", "apps", "mcp", "staff"]);
    expect(manifest.resources[0]).toEqual({
      kind: "teams",
      url: "https://api.example/api/v1/market/teams",
      format: "mengbot.catalog",
      files: "https://api.example/files",
    });
    expect(manifest.resources[2]!.url).toBe("https://api.example/api/v1/market/items?type=skills&pageSize=100&region=cn");
  });

  it("carries the region into every item list", () => {
    const global = marketResources({ marketBase: "https://market.example", apiBase: "https://api.example", region: "global" });
    for (const entry of global.resources.filter((item) => item.format === "market.items")) {
      expect(entry.url).toContain("region=global");
    }
  });
});

describe("plan catalog", () => {
  const catalog = planCatalog();

  it("publishes the same prices the pay service charges", () => {
    expect(catalog.format).toBe("mengbot.plans");
    // 档位表会随运营调整增删，所以这里比的是「每一个已发布档位与计费用的是同一份数字」，
    // 而不是写死三行；新增档位不再需要改测试。
    expect(catalog.plans.map((plan) => plan.sku)).toEqual(expect.arrayContaining(["sub-personal", "sub-pro", "sub-max"]));
    for (const plan of catalog.plans) {
      const charged = SUBSCRIPTION_PLANS[plan.sku];
      expect(charged, plan.sku).toBeDefined();
      expect(plan.priceFen, plan.sku).toBe(charged!.priceFen);
      expect(plan.days, plan.sku).toBe(charged!.days);
    }
    expect(catalog.unlocks.find((entry) => entry.sku === "extend-v1")?.priceFen).toBe(SKU_PRICES_FEN["extend-v1"]);
  });
});

describe("desktop entitlement", () => {
  const now = Date.parse("2026-11-10T00:00:00Z");

  it("is free without a running subscription", () => {
    expect(desktopEntitlement([], now)).toEqual({ plan: "free", status: "inactive", expiresAt: null, version: 1, revision: 0 });
    const expired = desktopEntitlement([{ sku: "sub-pro", priceFen: 7900, paidAt: "2026-09-01T00:00:00Z" }], now);
    expect(expired.plan).toBe("free");
  });

  it("carries the paid plan's tier, expiry and caps", () => {
    const entitlement = desktopEntitlement([{ sku: "sub-pro", priceFen: 7900, paidAt: "2026-11-09T00:00:00Z" }], now);
    expect(entitlement).toMatchObject({ plan: "pro", tier: "pro", status: "active", caps: { bots: 10, apps: 5 } });
    expect(entitlement.expiresAt).toBeGreaterThan(now);
  });

  it("takes the tier from the plan contract, one source for sku and tier", () => {
    expect(desktopEntitlement([{ sku: "sub-personal", priceFen: 3900, paidAt: "2026-11-09T00:00:00Z" }], now).tier).toBe("personal");
    expect(desktopEntitlement([{ sku: "sub-max", priceFen: 32900, paidAt: "2026-11-09T00:00:00Z" }], now)).toMatchObject({ tier: "max", caps: { bots: null, apps: null } });
  });

  it("carries a monotonic revision, larger after a newer payment", () => {
    const first = desktopEntitlement([{ sku: "sub-pro", priceFen: 7900, paidAt: "2026-11-09T00:00:00Z" }], now);
    const second = desktopEntitlement(
      [
        { sku: "sub-pro", priceFen: 7900, paidAt: "2026-11-09T00:00:00Z" },
        { sku: "sub-pro", priceFen: 7900, paidAt: "2026-11-10T00:00:00Z" },
      ],
      now,
    );
    expect(second.revision).toBeGreaterThan(first.revision);
    // 显式传入的变更时间戳优先，供支付/退款写入后使用。
    expect(desktopEntitlement([{ sku: "sub-pro", priceFen: 7900, paidAt: "2026-11-09T00:00:00Z" }], now, 1_800_000_000_000).revision).toBe(1_800_000_000_000);
  });

  it("ignores fully refunded orders", () => {
    const refunded = desktopEntitlement([{ sku: "sub-max", priceFen: 32900, paidAt: "2026-11-09T00:00:00Z", refundedFen: 32900 }], now);
    expect(refunded.plan).toBe("free");
  });
});

describe("current subscription", () => {
  const now = Date.parse("2026-11-09T12:00:00Z");
  // 价格只从契约来：写死一份曾经让「整月退全款」的用例在调价后误判成部分退款。
  const priceOf = (sku: string): number => SUBSCRIPTION_PLANS[sku]?.priceFen ?? 0;
  const paid = (sku: string, paidAt: string, refundedFen = 0) => ({ sku, priceFen: priceOf(sku), paidAt, refundedFen });

  it("runs 30 days from the payment and says how many are left", () => {
    const sub = currentSubscription([paid("sub-pro", "2026-11-01T00:00:00Z")], now);
    expect(sub).toMatchObject({ sku: "sub-pro", daysLeft: 22 });
    expect(sub!.activeUntil).toBe("2026-12-01T00:00:00.000Z");
  });

  it("is gone once the month ends", () => {
    expect(currentSubscription([paid("sub-personal", "2026-10-01T00:00:00Z")], now)).toBeNull();
  });

  it("stacks an early renewal after the running month, on the plan last paid for", () => {
    const sub = currentSubscription([paid("sub-personal", "2026-11-05T00:00:00Z"), paid("sub-pro", "2026-11-06T00:00:00Z")], now);
    expect(sub!.activeUntil).toBe("2027-01-04T00:00:00.000Z");
    expect(sub!.sku).toBe("sub-pro");
  });

  it("ignores a fully refunded month", () => {
    expect(currentSubscription([paid("sub-pro", "2026-11-01T00:00:00Z", priceOf("sub-pro"))], now)).toBeNull();
  });

  it("keeps a month that was only partly refunded", () => {
    expect(currentSubscription([paid("sub-pro", "2026-11-01T00:00:00Z", Math.floor(priceOf("sub-pro") / 2))], now)).not.toBeNull();
  });
});

describe("order store", () => {
  it("keeps orders across a reopen and marks paid once", () => {
    const file = join(mkdtempSync(join(tmpdir(), "mengbot-pay-")), "orders.json");
    const store = createOrderStore(file);
    store.create({ id: "MB1", sku: "extend-v1", priceFen: 900 });
    const paid = store.markPaid("MB1", "aoid-1", "MBU1.x.y");
    expect(paid).toMatchObject({ status: "paid", aoid: "aoid-1", code: "MBU1.x.y" });
    expect(store.markPaid("MB1", "aoid-1", "MBU1.other")?.code).toBe("MBU1.x.y");
    const reopened = createOrderStore(file);
    expect(reopened.get("MB1")?.status).toBe("paid");
  });

  it("keeps the buyer's optional note across a reopen, since that is what the seller reads", () => {
    const file = join(mkdtempSync(join(tmpdir(), "mengbot-pay-")), "orders.json");
    const store = createOrderStore(file);
    store.create({ id: "MB2", sku: "plus-lifetime", priceFen: 9900, note: "账号 buyer@example.com，升级进阶档" });
    store.create({ id: "MB3", sku: "extend-v1", priceFen: 900 });
    const reopened = createOrderStore(file);
    expect(reopened.get("MB2")?.note).toBe("账号 buyer@example.com，升级进阶档");
    // 没有备注的订单不该凭空多出一个字段。
    expect(reopened.get("MB3")?.note).toBeUndefined();
  });

  it("records the owning account on the order from the first write", () => {
    const file = join(mkdtempSync(join(tmpdir(), "mengbot-pay-")), "orders.json");
    const store = createOrderStore(file);
    const created = store.create({ id: "MB4", sku: "extend-v1", priceFen: 900, userId: "usr_buyer", email: "buyer@example.com" });
    expect(created.userId).toBe("usr_buyer");
    expect(createOrderStore(file).get("MB4")?.userId).toBe("usr_buyer");
  });
});