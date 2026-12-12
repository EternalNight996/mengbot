import { describe, expect, it } from "vitest";

import { createEntitlementNotifier, signWebhook } from "./entitlement-webhook.ts";
import type { DesktopEntitlement } from "./subscriptions.ts";

const entitlement: DesktopEntitlement = {
  plan: "pro",
  tier: "pro",
  status: "active",
  expiresAt: 1797000000000,
  version: 1,
  revision: 1796400000000,
  caps: { bots: 10, apps: 5 },
};

function recorder(statuses: number[]) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let index = 0;
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const status = statuses[Math.min(index, statuses.length - 1)] ?? 200;
    index += 1;
    return new Response("", { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const noSleep = async () => {};

describe("entitlement webhook", () => {
  it("is disabled without url/secret and never calls fetch", async () => {
    const { calls, fetchImpl } = recorder([200]);
    const notifier = createEntitlementNotifier({ fetchImpl, sleep: noSleep });
    expect(notifier.enabled).toBe(false);
    const result = await notifier.notify({ event: "entitlement.updated", email: "a@b.com", entitlement });
    expect(result.ok).toBe(false);
    expect(result.error).toBe("webhook not configured");
    expect(calls).toHaveLength(0);
  });

  it("posts the partner contract: t=,v1= signature, account/version/caps.seats", async () => {
    const { calls, fetchImpl } = recorder([200]);
    const notifier = createEntitlementNotifier({
      url: "https://partner.example.test/hook",
      secret: "s3cret",
      now: () => 1_796_400_000_000,
      fetchImpl,
      sleep: noSleep,
    });
    const result = await notifier.notify({
      event: "entitlement.updated",
      email: "a@b.com",
      userId: "u_1",
      sku: "sub-pro",
      entitlement,
      id: "evt_fixed",
      occurredAt: 1_796_400_000_000,
    });
    expect(result).toMatchObject({ ok: true, attempts: 1, status: 200 });

    const headers = calls[0]!.init.headers as Record<string, string>;
    const body = String(calls[0]!.init.body);
    const parsed = JSON.parse(body);
    expect(parsed).toMatchObject({
      id: "evt_fixed",
      event: "entitlement.updated",
      account: "a@b.com",
      plan: "pro",
      status: "active",
      expiresAt: "2026-12-11T14:40:00.000Z",
      version: 1796400000000,
      caps: { seats: 10, apps: 5 },
    });
    expect(headers["x-mengbot-event"]).toBe("entitlement.updated");
    expect(headers["x-mengbot-event-id"]).toBe("evt_fixed");
    const ts = Number(headers["x-mengbot-timestamp"]);
    expect(headers["x-mengbot-signature"]).toBe(signWebhook("s3cret", ts, body));
    expect(headers["x-mengbot-signature"]).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
  });

  it("retries three times on 5xx then gives up", async () => {
    const { calls, fetchImpl } = recorder([500, 500, 500, 500]);
    const notifier = createEntitlementNotifier({
      url: "https://partner.example.test/hook",
      secret: "s3cret",
      fetchImpl,
      sleep: noSleep,
    });
    const result = await notifier.notify({ event: "subscription.canceled", email: "a@b.com", entitlement });
    expect(result.ok).toBe(false);
    expect(result.attempts).toBe(4);
    expect(calls).toHaveLength(4);
  });

  it("does not retry a 4xx", async () => {
    const { calls, fetchImpl } = recorder([401]);
    const notifier = createEntitlementNotifier({
      url: "https://partner.example.test/hook",
      secret: "s3cret",
      fetchImpl,
      sleep: noSleep,
    });
    const result = await notifier.notify({ event: "subscription.expired", email: "a@b.com", entitlement });
    expect(result).toMatchObject({ ok: false, attempts: 1, status: 401 });
    expect(calls).toHaveLength(1);
  });

  it("dedupes the same event id within the window", async () => {
    const { calls, fetchImpl } = recorder([200]);
    const notifier = createEntitlementNotifier({
      url: "https://partner.example.test/hook",
      secret: "s3cret",
      now: () => 1_796_400_000_000,
      fetchImpl,
      sleep: noSleep,
    });
    const input = { event: "entitlement.updated" as const, email: "a@b.com", entitlement, id: "evt_same" };
    expect((await notifier.notify(input)).ok).toBe(true);
    expect((await notifier.notify(input)).duplicate).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("sends a free entitlement with null expiresAt when the subscription is gone", async () => {
    const { calls, fetchImpl } = recorder([200]);
    const notifier = createEntitlementNotifier({
      url: "https://partner.example.test/hook",
      secret: "s3cret",
      fetchImpl,
      sleep: noSleep,
    });
    const free: DesktopEntitlement = { plan: "free", status: "inactive", expiresAt: null, version: 1, revision: 1796400000000 };
    await notifier.notify({ event: "subscription.canceled", email: "a@b.com", entitlement: free });
    const parsed = JSON.parse(String(calls[0]!.init.body));
    expect(parsed).toMatchObject({ plan: "free", status: "inactive", expiresAt: null, caps: { seats: null, apps: null } });
  });
});
