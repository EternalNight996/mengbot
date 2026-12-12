import { describe, expect, it, vi } from "vitest";
import { handleAggregateRoute, AGGREGATE_DEFAULT_MODEL, type AggregateHttpDeps } from "./aggregate-routes.ts";
import { aliasFor } from "./aggregate-keys.ts";

const user = { id: "acct-1", email: "a@example.com" };

function deps(overrides: Partial<AggregateHttpDeps> = {}) {
  const json = vi.fn();
  const state: { status: number; body: any } = { status: 0, body: null };
  const base: AggregateHttpDeps = {
    pool: {} as AggregateHttpDeps["pool"],
    sessionUser: async () => user,
    entitlementFor: async () => ({ plan: "pro", tier: "pro", status: "active" }),
    json: (_res: any, status: number, body: unknown) => { state.status = status; state.body = body; json(status, body); },
    readBody: async () => "",
    loadKv: (async () => ({ version: 1 })) as unknown as AggregateHttpDeps["loadKv"],
    saveKv: vi.fn(async () => {}),
    aggregateEnv: {
      adminUrl: "http://gateway:4000",
      authKey: "auth-key",
      groupId: 1,
      keySecret: "secret",
      rate: 7.2,
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ key: "sk-mb-x" }), { status: 200 })),
    },
    publicBaseUrl: "https://apikey.mengbot.com.cn/",
    ...overrides,
  };
  return { deps: base, state, json };
}

const mkReq = (method = "POST") => ({ method, headers: {} } as any);
const req = mkReq();
const res = { writeHead: vi.fn(), end: vi.fn() } as any;

describe("aggregate routes", () => {
  it("refuses anonymous callers", async () => {
    const { deps: d, state } = deps({ sessionUser: async () => null });
    await handleAggregateRoute(req, res, new URL("http://x/api/v1/aggregate/key"), d);
    expect(state.status).toBe(401);
  });

  it("answers 503 when the gateway is not configured", async () => {
    const { deps: d, state } = deps({ aggregateEnv: null });
    await handleAggregateRoute(req, res, new URL("http://x/api/v1/aggregate/key"), d);
    expect(state.status).toBe(503);
    expect(state.body.code).toBe("not_configured");
  });

  it("refuses a plan with no allowance", async () => {
    const { deps: d, state } = deps({ entitlementFor: async () => ({ plan: "free", status: "inactive" }) });
    await handleAggregateRoute(req, res, new URL("http://x/api/v1/aggregate/key"), d);
    expect(state.status).toBe(403);
    expect(state.body.code).toBe("no_plan");
  });

  it("issues a key under the account's plan, with the public base URL and the default model", async () => {
    const { deps: d, state } = deps();
    await handleAggregateRoute(req, res, new URL("http://x/api/v1/aggregate/key"), d);
    expect(state.status).toBe(200);
    expect(state.body).toMatchObject({
      baseUrl: "https://apikey.mengbot.com.cn",
      model: AGGREGATE_DEFAULT_MODEL,
      budgetCny: 30,
      version: 1,
    });
    expect(state.body.key).toMatch(/^sk-mb-/);
    expect(state.body.baseUrl.endsWith("/v1")).toBe(false);
  });

  it("reports usage in RMB and rejects the wrong method", async () => {
    const item = { id: 7, name: aliasFor("acct-1"), cost_limit_rules: [{ id: 2, kind: "periodic", limit_usd: "4.1667" }], usage: { estimated_cost_nano_usd: "500000000" } };
    const usage = vi.fn(async () => new Response(JSON.stringify({ code: 0, data: { items: [item] } }), { status: 200 }));
    const { deps: d, state } = deps({
      aggregateEnv: { adminUrl: "http://g", authKey: "k", groupId: 1, keySecret: "s", rate: 7.2, fetchImpl: usage as any },
    });
    await handleAggregateRoute(mkReq("GET"), res, new URL("http://x/api/v1/aggregate/usage"), d);
    expect(state.status).toBe(200);
    expect(state.body.spendCny).toBeCloseTo(3.6, 6);
    const wrong = deps();
    await handleAggregateRoute({ method: "POST", headers: {} } as any, res, new URL("http://x/api/v1/aggregate/usage"), wrong.deps);
    expect(wrong.state.status).toBe(405);
  });

  it("rotates by revoking the old version and storing the next one", async () => {
    const item = { id: 7, name: aliasFor("acct-1"), cost_limit_rules: [{ id: 2, kind: "periodic", limit_usd: "4.1667" }] };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ code: 0, message: "ok", data: { items: [item] } }), { status: 200 }));
    const saveKv = vi.fn(async () => {});
    const { deps: d, state } = deps({
      saveKv,
      aggregateEnv: { adminUrl: "http://g", authKey: "k", groupId: 1, keySecret: "s", rate: 7.2, fetchImpl: fetchImpl as any },
    });
    await handleAggregateRoute(req, res, new URL("http://x/api/v1/aggregate/rotate"), d);
    expect(state.status).toBe(200);
    expect(state.body.version).toBe(2);
    expect(saveKv).toHaveBeenCalledWith(expect.anything(), "aggregate:key:acct-1", { version: 2 });
    expect(fetchImpl.mock.calls.some((call: unknown[]) => String(call[0]).includes("/api/access-keys/7"))).toBe(true);
  });
});