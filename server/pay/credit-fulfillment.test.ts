import { describe, expect, it } from "vitest";

import {
  MAX_CREDIT_ATTEMPTS,
  buildGrantPayload,
  classifyGrantResponse,
  creditRetryDelayMs,
  enqueueCreditPackFulfillment,
  enqueuePlanCreditFulfillment,
  fetchGatewayCredits,
  processCreditFulfillments,
  resolveGatewayIdentity,
  signCreditGrant,
  type CreditFulfillmentRow,
  type Queryable,
  type QueryResultLike,
} from "./credit-fulfillment.ts";

const NOW = Date.parse("2026-11-25T00:00:00.000Z");

class FakePool implements Queryable {
  mappings = new Map<string, string>();
  rows = new Map<string, CreditFulfillmentRow>();
  calls: Array<{ sql: string; params: unknown[] }> = [];

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResultLike<T>> {
    const s = sql.replace(/\s+/g, " ").trim();
    this.calls.push({ sql: s, params });

    if (s.startsWith("select gateway_user_id from gateway_identity")) {
      const found = this.mappings.get(String(params[0]));
      return { rows: (found ? [{ gateway_user_id: found }] : []) as T[] };
    }
    if (s.startsWith("insert into gateway_identity")) {
      if (!this.mappings.has(String(params[0]))) this.mappings.set(String(params[0]), String(params[1]));
      return { rows: [] };
    }
    if (s.startsWith("insert into credit_fulfillment")) {
      const orderId = String(params[0]);
      if (!this.rows.has(orderId)) {
        this.rows.set(orderId, {
          order_id: orderId,
          gateway_user_id: (params[1] as string | null) ?? null,
          pay_user_id: (params[2] as string | null) ?? null,
          buyer_email: (params[3] as string | null) ?? null,
          points: Number(params[4]),
          plan_sku: String(params[5]),
          kind: params[6] as CreditFulfillmentRow["kind"],
          ref: String(params[7]),
          expires_at: (params[8] as string | null) ?? null,
          status: params[9] as CreditFulfillmentRow["status"],
          attempts: 0,
          last_error: (params[10] as string | null) ?? null,
          next_attempt_at: new Date(0).toISOString(),
        });
      }
      return { rows: [] };
    }
    if (s.startsWith("select * from credit_fulfillment")) {
      const maxAttempts = Number(params[0] ?? MAX_CREDIT_ATTEMPTS);
      const due = [...this.rows.values()].filter((row) =>
        ["pending", "retry", "pending_identity"].includes(row.status)
        && row.attempts < maxAttempts
        && new Date(row.next_attempt_at ?? 0).getTime() <= Date.now(),
      );
      return { rows: due as T[] };
    }
    if (s.startsWith("update credit_fulfillment set gateway_user_id")) {
      const row = this.rows.get(String(params[0]));
      if (row) {
        row.gateway_user_id = String(params[1]);
        row.pay_user_id = (params[2] as string | null) ?? null;
      }
      return { rows: [] };
    }
    if (s.startsWith("update credit_fulfillment")) {
      const row = this.rows.get(String(params[0]));
      if (row) {
        row.attempts += 1;
        if (s.includes("status = 'sent'")) {
          row.status = "sent";
          row.last_error = null;
        } else if (s.includes("status = 'retry'")) {
          row.status = "retry";
          row.last_error = String(params[1] ?? "");
          row.next_attempt_at = String(params[2] ?? "");
        } else if (s.includes("status = 'failed'")) {
          row.status = "failed";
          row.last_error = String(params[1] ?? "");
        } else if (s.includes("status = 'pending_identity'")) {
          row.status = "pending_identity";
          row.last_error = String(params[1] ?? "");
          row.next_attempt_at = String(params[2] ?? "");
        }
      }
      return { rows: [] };
    }
    if (s.startsWith("select id from users where lower(email)")) {
      return { rows: [{ id: "usr_from_email" }] as T[] };
    }
    return { rows: [] };
  }
}

const order = (overrides: Partial<Parameters<typeof enqueuePlanCreditFulfillment>[1]> = {}) => ({
  id: "PAY-20261125-0001",
  sku: "sub-personal",
  kind: "subscription" as const,
  priceFen: 1800,
  status: "paid" as const,
  email: "buyer@example.com",
  userId: "usr_0123456789abcdef",
  createdAt: "2026-11-25T00:00:00.000Z",
  ...overrides,
});

const packOrder = (id = "PAY-PACK-1") => ({
  id,
  sku: "credit-2k",
  kind: "credit" as const,
  priceFen: 3000,
  status: "paid" as const,
  email: "buyer@example.com",
  userId: "usr_0123456789abcdef",
  createdAt: "2026-11-25T00:00:00.000Z",
});

const jsonResponse = (status: number, body: unknown): Response => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
} as unknown as Response);

describe("发点 outbox：身份与入队", () => {
  it("有 userId 时网关 id = oidc:<payUserId>，并写入映射表", async () => {
    const pool = new FakePool();
    const identity = await resolveGatewayIdentity(pool, { userId: "usr_abc", email: "a@b.com" });
    expect(identity).toMatchObject({ gatewayUserId: "oidc:usr_abc", payUserId: "usr_abc", source: "oidc-sub" });
    expect(pool.mappings.get("usr_abc")).toBe("oidc:usr_abc");
  });

  it("已有映射时优先用映射，不按邮箱重算", async () => {
    const pool = new FakePool();
    pool.mappings.set("usr_abc", "local:ops");
    const identity = await resolveGatewayIdentity(pool, { userId: "usr_abc", email: "a@b.com" });
    expect(identity).toMatchObject({ gatewayUserId: "local:ops", source: "mapping" });
    expect(pool.calls.some((c) => c.sql.startsWith("select id from users where lower(email)"))).toBe(false);
  });

  it("没有 userId 才回退到 pay 自己的 users 表按邮箱找 pay 用户", async () => {
    const pool = new FakePool();
    const identity = await resolveGatewayIdentity(pool, { email: "legacy@example.com" });
    expect(identity).toMatchObject({ gatewayUserId: "oidc:usr_from_email", payUserId: "usr_from_email" });
    // 只查 pay 的 users 表；没有查网关 users 表的任何 SQL
    expect(pool.calls.some((c) => c.sql.includes("from gateway_identity where gateway_user_id"))).toBe(false);
  });

  it("找不到 pay 用户时返回 pending_identity，不猜 id", async () => {
    const pool = new FakePool();
    const original = pool.query.bind(pool);
    pool.query = (async (sql: string, params: unknown[] = []) => {
      if (sql.includes("select id from users where lower(email)")) return { rows: [] };
      return original(sql, params);
    }) as Queryable["query"];
    const queued = await enqueuePlanCreditFulfillment(pool, order({ userId: undefined, email: "nobody@example.com" }), NOW);
    expect(queued.status).toBe("pending_identity");
    expect(pool.rows.get("PAY-20261125-0001")?.gateway_user_id).toBeNull();
  });

  it("订阅按实付 40% 入队：1800 分 → 720 点，到期时间 = 付款 + 30 天", async () => {
    const pool = new FakePool();
    const queued = await enqueuePlanCreditFulfillment(pool, order(), NOW);
    expect(queued).toMatchObject({ status: "pending", points: 720, gatewayUserId: "oidc:usr_0123456789abcdef" });
    const row = pool.rows.get("PAY-20261125-0001")!;
    expect(row.points).toBe(720);
    expect(row.expires_at).toBe("2026-12-25T00:00:00.000Z");
    expect(pool.calls.some((c) => c.sql.includes("on conflict (order_id) do nothing"))).toBe(true);
  });

  it("记忆云端档不发点：enqueue 返回 skipped，不落 outbox", async () => {
    const pool = new FakePool();
    const queued = await enqueuePlanCreditFulfillment(pool, order({ sku: "sub-memory-basic", priceFen: 1900 }), NOW);
    expect(queued).toMatchObject({ status: "skipped", points: 0, error: "no_points" });
    expect(pool.rows.size).toBe(0);
  });

  it("点数包 credit-2k 走 outbox：1,200 点、永不过期", async () => {
    const pool = new FakePool();
    const queued = await enqueueCreditPackFulfillment(pool, packOrder());
    expect(queued).toMatchObject({ status: "pending", points: 1200, gatewayUserId: "oidc:usr_0123456789abcdef" });
    const row = pool.rows.get("PAY-PACK-1")!;
    expect(row.kind).toBe("pack");
    expect(row.points).toBe(1200);
    expect(row.expires_at).toBeNull();
    expect(row.ref).toBe("pack:credit-2k");
  });

  it("点数包送网关时 expiresAt=null（不能被补成 30 天）", async () => {
    const pool = new FakePool();
    await enqueueCreditPackFulfillment(pool, packOrder());
    let sentBody: Record<string, unknown> | null = null;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sentBody = JSON.parse(String(init.body)) as Record<string, unknown>;
      return jsonResponse(200, { ok: true, replayed: false, ledgerId: 9 });
    }) as unknown as typeof fetch;

    await processCreditFulfillments(pool, { baseUrl: "https://gateway.test", secret: "s", fetchImpl, now: () => NOW });
    expect(sentBody).toMatchObject({
      orderId: "PAY-PACK-1",
      points: 1200,
      expiresAt: null,
      ref: "pack:credit-2k",
    });
  });

  it("同一 orderId 重复入队只落一行，不重置点数", async () => {
    const pool = new FakePool();
    await enqueuePlanCreditFulfillment(pool, order(), NOW);
    await enqueuePlanCreditFulfillment(pool, order({ priceFen: 999999 }), NOW);
    expect(pool.rows.size).toBe(1);
    expect(pool.rows.get("PAY-20261125-0001")!.points).toBe(720);
  });
});

describe("发点 outbox：签名与应答分类", () => {
  it("签名覆盖 `<timestamp>.<rawBody>`，与网关口径一致", () => {
    const body = JSON.stringify({
      gatewayUserId: "oidc:usr_x",
      points: 720,
      orderId: "PAY-1",
      expiresAt: "2026-12-25T00:00:00.000Z",
      ref: "sub:personal",
    });
    expect(signCreditGrant("credits-test-secret", 1764000000, body))
      .toBe("sha256=53ea408fc24f800eafdc37d9cf7a32e5ee5338ead104f0fbdac9b91455e926d4");
  });

  it("200 + ok 是成功；replayed=true 仍然是成功", () => {
    expect(classifyGrantResponse(200, { ok: true, replayed: false })).toMatchObject({ ok: true, retryable: false });
    expect(classifyGrantResponse(200, { ok: true, replayed: true })).toMatchObject({ ok: true, retryable: false });
  });

  it("鉴权/网络/5xx 可重试；400/409 永久失败", () => {
    expect(classifyGrantResponse(401, { code: "bad_signature" }).retryable).toBe(true);
    expect(classifyGrantResponse(503, { code: "credits_grant_disabled" }).retryable).toBe(true);
    expect(classifyGrantResponse(0, null).retryable).toBe(true);
    expect(classifyGrantResponse(400, { code: "bad_points" }).retryable).toBe(false);
    expect(classifyGrantResponse(409, { code: "idem_conflict" }).retryable).toBe(false);
  });

  it("退避 30s 起、1 小时封顶", () => {
    expect(creditRetryDelayMs(0)).toBe(30_000);
    expect(creditRetryDelayMs(1)).toBe(60_000);
    expect(creditRetryDelayMs(7)).toBe(3_600_000);
    expect(creditRetryDelayMs(99)).toBe(3_600_000);
  });
});

describe("发点 outbox：重试与重放", () => {
  it("200 后置 sent；同一订单再跑一轮不会再发一次", async () => {
    const pool = new FakePool();
    await enqueuePlanCreditFulfillment(pool, order(), NOW);
    let sends = 0;
    const fetchImpl = (async () => {
      sends += 1;
      return jsonResponse(200, { ok: true, ledgerId: 7, replayed: false, points: 720 });
    }) as unknown as typeof fetch;

    const first = await processCreditFulfillments(pool, { baseUrl: "https://gateway.test", secret: "s", fetchImpl, now: () => NOW });
    expect(first).toMatchObject({ processed: 1, sent: 1, retried: 0, failed: 0 });
    expect(pool.rows.get("PAY-20261125-0001")?.status).toBe("sent");
    expect(sends).toBe(1);

    const second = await processCreditFulfillments(pool, { baseUrl: "https://gateway.test", secret: "s", fetchImpl, now: () => NOW });
    expect(second.processed).toBe(0);
    expect(sends).toBe(1);
  });

  it("网关 503 → retry，记 attempts/last_error/next_attempt_at", async () => {
    const pool = new FakePool();
    await enqueuePlanCreditFulfillment(pool, order(), NOW);
    const fetchImpl = (async () => jsonResponse(503, { code: "credits_grant_disabled", error: "未配置" })) as unknown as typeof fetch;
    const summary = await processCreditFulfillments(pool, { baseUrl: "https://gateway.test", secret: "s", fetchImpl, now: () => NOW });
    expect(summary).toMatchObject({ processed: 1, sent: 0, retried: 1, failed: 0 });
    const row = pool.rows.get("PAY-20261125-0001")!;
    expect(row.status).toBe("retry");
    expect(row.attempts).toBe(1);
    expect(row.last_error).toContain("credits_grant_disabled");
    expect(new Date(row.next_attempt_at!).getTime()).toBeGreaterThan(NOW);
  });

  it("409 幂等冲突 → failed，不再重试", async () => {
    const pool = new FakePool();
    await enqueuePlanCreditFulfillment(pool, order(), NOW);
    const fetchImpl = (async () => jsonResponse(409, { code: "idem_conflict" })) as unknown as typeof fetch;
    const summary = await processCreditFulfillments(pool, { baseUrl: "https://gateway.test", secret: "s", fetchImpl, now: () => NOW });
    expect(summary).toMatchObject({ processed: 1, failed: 1 });
    expect(pool.rows.get("PAY-20261125-0001")?.status).toBe("failed");
  });

  it("缺身份的行留在 pending_identity，pay 账号出现后下一轮能补上", async () => {
    const pool = new FakePool();
    const original = pool.query.bind(pool);
    let userExists = false;
    pool.query = (async (sql: string, params: unknown[] = []) => {
      if (sql.includes("select id from users where lower(email)")) {
        return { rows: userExists ? [{ id: "usr_from_email" }] : [] };
      }
      return original(sql, params);
    }) as Queryable["query"];

    await enqueuePlanCreditFulfillment(pool, order({ userId: undefined, email: "nobody@example.com" }), NOW);
    expect(pool.rows.get("PAY-20261125-0001")?.status).toBe("pending_identity");

    userExists = true;
    const fetchImpl = (async () => jsonResponse(200, { ok: true })) as unknown as typeof fetch;
    const summary = await processCreditFulfillments(pool, { baseUrl: "https://gateway.test", secret: "s", fetchImpl, now: () => NOW });
    expect(summary.sent).toBe(1);
    expect(pool.rows.get("PAY-20261125-0001")?.gateway_user_id).toBe("oidc:usr_from_email");
  });
});

describe("账户页余额：读网关", () => {
  it("200 → 返回点数与最近到期，签名头可复算", async () => {
    const at = Date.parse("2026-11-25T00:00:00.000Z");
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return jsonResponse(200, {
        ok: true,
        balance: { micro: 7_200_000, points: 720, cny: 7.2, usd: 1 },
        nextExpiry: "2026-12-25T00:00:00.000Z",
      });
    }) as unknown as typeof fetch;

    const result = await fetchGatewayCredits({
      baseUrl: "https://gateway.test/",
      secret: "credits-test-secret",
      gatewayUserId: "oidc:usr_x",
      fetchImpl,
      now: () => at,
    });
    expect(result).toEqual({ ok: true, points: 720, nextExpiry: "2026-12-25T00:00:00.000Z" });
    expect(calls[0]?.url).toBe("https://gateway.test/api/mb/internal/credits/balance");
    const firstCall = calls[0]!;
    const body = String(firstCall.init.body);
    expect((firstCall.init.headers as Record<string, string>)["x-mb-signature"])
      .toBe(signCreditGrant("credits-test-secret", Math.floor(at / 1000), body));
  });

  it("404 → user_missing，调用方回退本地账本", async () => {
    const fetchImpl = (async () => jsonResponse(404, { code: "user_missing" })) as unknown as typeof fetch;
    const result = await fetchGatewayCredits({
      baseUrl: "https://gateway.test",
      secret: "s",
      gatewayUserId: "oidc:usr_missing",
      fetchImpl,
      now: () => NOW,
    });
    expect(result).toMatchObject({ ok: false, code: "user_missing", retryable: true });
  });

  it("网络异常 → network_error，不抛给页面", async () => {
    const fetchImpl = (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    const result = await fetchGatewayCredits({
      baseUrl: "https://gateway.test",
      secret: "s",
      gatewayUserId: "oidc:usr_x",
      fetchImpl,
      now: () => NOW,
    });
    expect(result).toMatchObject({ ok: false, code: "network_error", retryable: true });
  });
});

describe("发点 outbox：构造网关入参", () => {
  it("buildGrantPayload 只带网关需要的五个字段", () => {
    const row: CreditFulfillmentRow = {
      order_id: "PAY-1",
      gateway_user_id: "oidc:usr_x",
      pay_user_id: "usr_x",
      buyer_email: null,
      points: 720,
      plan_sku: "sub-personal",
      kind: "subscription",
      ref: "sub:sub-personal",
      expires_at: "2026-12-25T00:00:00.000Z",
      status: "pending",
      attempts: 0,
      last_error: null,
    };
    expect(buildGrantPayload(row)).toEqual({
      gatewayUserId: "oidc:usr_x",
      points: 720,
      orderId: "PAY-1",
      expiresAt: "2026-12-25T00:00:00.000Z",
      ref: "sub:sub-personal",
    });
  });

  it("点数包 buildGrantPayload 保留 expiresAt=null", () => {
    const row: CreditFulfillmentRow = {
      order_id: "PAY-PACK-1",
      gateway_user_id: "oidc:usr_x",
      pay_user_id: "usr_x",
      buyer_email: null,
      points: 1200,
      plan_sku: "credit-2k",
      kind: "pack",
      ref: "pack:credit-2k",
      expires_at: null,
      status: "pending",
      attempts: 0,
      last_error: null,
    };
    expect(buildGrantPayload(row)).toMatchObject({ points: 1200, expiresAt: null, ref: "pack:credit-2k" });
  });
});
