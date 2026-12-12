import { describe, expect, it, vi } from "vitest";
import {
  AggregateKeyError,
  aggregateEnvFrom,
  aggregateKeyUsage,
  aliasFor,
  budgetForTier,
  deriveKey,
  issueAggregateKey,
  revokeAggregateKey,
} from "./aggregate-keys.ts";

const env = (fetchImpl: typeof fetch) => ({
  adminUrl: "http://gateway:3001",
  authKey: "auth-key",
  groupId: 1,
  keySecret: "server-secret",
  rate: 7.2,
  fetchImpl,
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const list = (items: unknown[]) => json(200, { code: 0, message: "ok", data: { items } });

describe("aggregate keys (gpt-load)", () => {
  it("derives one stable alias and a versioned key per account", () => {
    const alias = aliasFor("acct-1");
    expect(alias).toMatch(/^mb-[0-9a-f]{16}$/);
    expect(aliasFor("acct-1")).toBe(alias);
    expect(aliasFor("acct-2")).not.toBe(alias);
    const v1 = deriveKey("s", "acct-1", 1);
    expect(v1).toMatch(/^sk-mb-/);
    expect(deriveKey("s", "acct-1", 1)).toBe(v1);
    expect(deriveKey("s", "acct-1", 2)).not.toBe(v1);
  });

  it("prices plans in RMB and leaves free tiers without an allowance", () => {
    expect(budgetForTier("pro")).toBe(30);
    expect(budgetForTier("max")).toBe(150);
    expect(budgetForTier("free")).toBe(0);
    expect(budgetForTier(undefined)).toBe(0);
    expect(budgetForTier("pro", { pro: 12 })).toBe(12);
  });

  it("creates an AccessKey with a RMB budget converted to USD cost limits", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes("/api/access-keys?")) return list([]);
      return json(200, { code: 0, message: "ok", data: { id: 9 } });
    });
    const result = await issueAggregateKey({ userId: "acct-1", tier: "pro", version: 1 }, env(fetchImpl as unknown as typeof fetch));
    const [createUrl, init] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(createUrl).toBe("http://gateway:3001/api/access-keys");
    expect(body.key).toBe(deriveKey("server-secret", "acct-1", 1));
    expect(body.name).toBe(aliasFor("acct-1"));
    expect(body.filters.groups).toEqual([1]);
    expect(Number(body.cost_limit_rules[0].limit_usd)).toBeCloseTo(30 / 7.2, 3);
    expect(body.cost_limit_rules[1]).toMatchObject({ kind: "periodic", period_seconds: 2592000 });
    expect(result.budgetCny).toBe(30);
    expect(result.created).toBe(true);
  });

  it("returns the existing key instead of creating a second one", async () => {
    const fetchImpl = vi.fn(async () => list([{ id: 3, name: aliasFor("acct-1"), cost_limit_rules: [{ id: 2, kind: "periodic", limit_usd: "4.1667" }] }]));
    const result = await issueAggregateKey({ userId: "acct-1", tier: "pro", version: 1 }, env(fetchImpl as unknown as typeof fetch));
    expect(result.created).toBe(false);
    expect(result.budgetCny).toBeCloseTo(30, 0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refuses a plan without allowance and reports an unreachable gateway", async () => {
    await expect(issueAggregateKey({ userId: "u", tier: "free", version: 1 }, env(vi.fn() as unknown as typeof fetch)))
      .rejects.toMatchObject({ code: "no_plan" });
    const failing = vi.fn(async () => { throw new Error("ECONNREFUSED"); });
    await expect(issueAggregateKey({ userId: "u", tier: "pro", version: 1 }, env(failing as unknown as typeof fetch)))
      .rejects.toMatchObject({ code: "gateway" });
  });

  it("reads spend from nano-USD usage and reports it in RMB", async () => {
    const fetchImpl = vi.fn(async () => list([{
      id: 3,
      name: aliasFor("acct-1"),
      cost_limit_rules: [{ id: 2, kind: "periodic", limit_usd: "4.1667" }],
      usage: { estimated_cost_nano_usd: "3600000000" },
    }]));
    const usage = await aggregateKeyUsage({ userId: "acct-1", version: 1 }, env(fetchImpl as unknown as typeof fetch));
    expect(usage.spendCny).toBeCloseTo(3.6 * 7.2, 4);
    expect(usage.budgetCny).toBeCloseTo(30, 0);
  });

  it("revokes by looking the key up and deleting its id", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/api/access-keys?")) return list([{ id: 7, name: aliasFor("acct-1") }]);
      expect(init?.method).toBe("DELETE");
      return json(200, { code: 0, message: "ok" });
    });
    await expect(revokeAggregateKey({ userId: "acct-1", version: 1 }, env(fetchImpl as unknown as typeof fetch))).resolves.toBe(true);
    expect(String((fetchImpl.mock.calls[1] as unknown as [string])[0])).toBe("http://gateway:3001/api/access-keys/7");
  });

  it("needs the gateway URL, management key and group id before it will issue anything", async () => {
    const missing = aggregateEnvFrom({});
    expect(missing).toBeNull();
    const complete = aggregateEnvFrom({ AGGREGATE_ADMIN_URL: "http://gw:3001", AGGREGATE_AUTH_KEY: "k", AGGREGATE_KEY_SECRET: "s", AGGREGATE_GROUP_ID: "1" });
    expect(complete).toMatchObject({ adminUrl: "http://gw:3001", authKey: "k", groupId: 1 });
    await expect(issueAggregateKey({ userId: "u", tier: "pro", version: 1 }, { ...env(vi.fn() as unknown as typeof fetch), groupId: 0 }))
      .rejects.toBeInstanceOf(AggregateKeyError);
  });
});
