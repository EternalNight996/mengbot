import { describe, expect, it } from "vitest";
import {
  desktopEnv, planHasDesktop, subscriptionGrantsDesktop, mockProvider, providerFor,
  provisionDesktop, refreshDesktop, suspendDesktop, resumeDesktop, releaseDesktop, reconcileDesktops,
  listDesktops, findDesktop, type Queryable, type CloudDesktopProvider,
} from "./cloud-desktop.ts";

/** 极简内存版 pool：只实现本项目用到的 SQL 形状（select/insert/update）。 */
function fakePool() {
  const rows: Array<Record<string, any>> = [];
  const clone = (row: Record<string, any>) => ({ ...row });
  const pool: Queryable = {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
      const sql = text.replace(/\s+/g, " ").trim();
      if (sql.startsWith("create table") || sql.startsWith("create index")) return { rows: [] as T[], rowCount: 0 };
      if (sql.startsWith("insert into cloud_desktops")) {
        const [id, user_id, email, order_id, plan_sku, provider, region, expires] = params as any[];
        rows.push({
          id, user_id, email, order_id, plan_sku, provider, status: "pending", external_id: null,
          connect_url: null, region, expires_at: expires, grace_until: expires, attempts: 0, last_error: null,
          meta: null, created_at: new Date(), updated_at: new Date(),
        });
        return { rows: [] as T[], rowCount: 1 };
      }
      if (sql.startsWith("select count(*)")) {
        const [userId] = params as any[];
        const n = rows.filter((r) => r.user_id === userId && r.status !== "released").length;
        return { rows: [{ n: String(n) }] as unknown as T[], rowCount: 1 };
      }
      if (sql.startsWith("select") && sql.includes("where order_id")) {
        const found = rows.filter((r) => r.order_id === params[0]).map(clone);
        return { rows: found as unknown as T[], rowCount: found.length };
      }
      if (sql.startsWith("select") && sql.includes("where id = $1")) {
        const found = rows.filter((r) => r.id === params[0]).map(clone);
        return { rows: found as unknown as T[], rowCount: found.length };
      }
      if (sql.startsWith("select") && sql.includes("where user_id = $1") && sql.includes("status <> 'released'")) {
        const found = rows.filter((r) => r.user_id === params[0] && r.status !== "released").map(clone);
        return { rows: found as unknown as T[], rowCount: found.length };
      }
      if (sql.includes("status = 'failed' and attempts <")) {
        const max = Number(params[0]);
        const found = rows.filter((r) => r.status === "failed" && r.attempts < max);
        return { rows: found.map((r) => ({ id: r.id })) as unknown as T[], rowCount: found.length };
      }
      if (sql.includes("status = 'provisioning' order by")) {
        const found = rows.filter((r) => r.status === "provisioning");
        return { rows: found.map((r) => ({ id: r.id })) as unknown as T[], rowCount: found.length };
      }
      if (sql.includes("status = 'ready'") && sql.includes("expires_at")) {
        const now = new Date(params[0] as string).getTime();
        const days = Number(params[1]);
        const found = rows.filter((r) => r.status === "ready" && r.expires_at && new Date(r.expires_at).getTime() + days * 864e5 < now);
        return { rows: found.map((r) => ({ id: r.id })) as unknown as T[], rowCount: found.length };
      }
      if (sql.includes("status = 'suspended'") && sql.includes("expires_at")) {
        const now = new Date(params[0] as string).getTime();
        const days = Number(params[1]);
        const found = rows.filter((r) => r.status === "suspended" && r.expires_at && new Date(r.expires_at).getTime() + days * 864e5 < now);
        return { rows: found.map((r) => ({ id: r.id })) as unknown as T[], rowCount: found.length };
      }
      if (sql.startsWith("update cloud_desktops set")) {
        const id = params[0];
        const row = rows.find((r) => r.id === id);
        if (!row) return { rows: [] as T[], rowCount: 0 };
        if (sql.includes("status = 'provisioning', attempts = attempts + 1")) { row.status = "provisioning"; row.attempts += 1; }
        if (sql.includes("set status = 'suspended'")) row.status = "suspended";
        if (sql.includes("set status = 'released'")) { row.status = "released"; row.connect_url = null; }
        if (sql.includes("set provider = $2")) {
          row.provider = params[1]; row.external_id = params[2]; row.status = params[3];
          row.connect_url = params[4]; row.meta = params[5] ? JSON.parse(String(params[5])) : null; row.last_error = null;
        }
        if (sql.includes("set status = 'failed'")) { row.status = "failed"; row.last_error = params[1]; }
        if (sql.includes("set status = $2")) { row.status = params[1]; if (params[2]) row.connect_url = params[2]; }
        if (sql.includes("set status = 'ready'")) { row.status = "ready"; row.last_error = null; }
        row.updated_at = new Date();
        return { rows: [] as T[], rowCount: 1 };
      }
      throw new Error("fakePool 没实现这条 SQL: " + sql.slice(0, 80));
    },
  };
  return { pool, rows };
}

function failingProvider(error = "provider 503"): CloudDesktopProvider {
  let calls = 0;
  return {
    name: "flaky",
    async create() { calls += 1; throw new Error(error); },
    async get() { throw new Error(error); },
    async suspend() { throw new Error(error); },
    async resume() { throw new Error(error); },
    async destroy() { throw new Error(error); },
  };
}

const base = {
  userId: "u1",
  email: "alice@example.com",
  orderId: "o_1",
  planSku: "sub-pro",
  expiresAt: new Date(Date.now() + 20 * 864e5),
};

describe("cloud desktop：订阅档与 provider 选择", () => {
  it("默认不随订阅赠送：未配置/空串/纯空白都不回落成 pro,max", () => {
    for (const envInput of [{}, { CLOUD_DESKTOP_SKUS: "" }, { CLOUD_DESKTOP_SKUS: "   " }, { CLOUD_DESKTOP_SKUS: " , , " }]) {
      const env = desktopEnv(envInput);
      expect(env.skus, JSON.stringify(envInput)).toEqual([]);
      expect(subscriptionGrantsDesktop("sub-pro", "pro", env)).toBe(false);
      expect(subscriptionGrantsDesktop("sub-max-year", "max", env)).toBe(false);
      expect(planHasDesktop("sub-personal", "personal", env)).toBe(false);
      expect(planHasDesktop("sub-memory-basic", "memory_basic", env)).toBe(false);
    }
  });

  it("即使显式配了旧默认值 pro,max（或 max），订阅付款也不自动开", () => {
    for (const value of ["max", "pro,max", "pro, max", "personal,pro,max,merchant,merchant_pro"]) {
      const env = desktopEnv({ CLOUD_DESKTOP_SKUS: value });
      expect(subscriptionGrantsDesktop("sub-pro", "pro", env), value).toBe(false);
      expect(subscriptionGrantsDesktop("sub-max", "max", env), value).toBe(false);
      expect(subscriptionGrantsDesktop("sub-max-year", "max", env), value).toBe(false);
      expect(subscriptionGrantsDesktop("sub-memory-pro", "memory_pro", env), value).toBe(false);
    }
  });

  it("generic 缺 base/token 时回落到 mock", () => {
    expect(providerFor(desktopEnv({ CLOUD_DESKTOP_PROVIDER: "generic" })).name).toBe("mock");
    expect(providerFor(desktopEnv({ CLOUD_DESKTOP_PROVIDER: "generic", CLOUD_DESKTOP_API_BASE: "https://x", CLOUD_DESKTOP_API_TOKEN: "t" })).name).toBe("generic");
  });
});

describe("cloud desktop：开通", () => {
  it("开通成功后落 ready 且带连接地址", async () => {
    const { pool } = fakePool();
    const row = await provisionDesktop(pool, mockProvider(), base);
    expect(row?.status).toBe("ready");
    expect(row?.external_id).toMatch(/^mock-/);
    expect(row?.connect_url).toContain("mock-desktop");
    expect(row?.order_id).toBe("o_1");
  });

  it("同一订单重复开通只建一台（支付回调重放幂等）", async () => {
    const { pool, rows } = fakePool();
    await provisionDesktop(pool, mockProvider(), base);
    await provisionDesktop(pool, mockProvider(), base);
    expect(rows.length).toBe(1);
  });

  it("provider 失败落 failed + last_error，不抛异常给支付流程", async () => {
    const { pool } = fakePool();
    const row = await provisionDesktop(pool, failingProvider("厂商维护中"), base);
    expect(row?.status).toBe("failed");
    expect(row?.last_error).toContain("厂商维护中");
  });

  it("超过每账号实例上限时不开新实例，状态落 failed 并说明原因", async () => {
    const { pool, rows } = fakePool();
    await provisionDesktop(pool, mockProvider(), base);
    const second = await provisionDesktop(pool, mockProvider(), { ...base, orderId: "o_2", expiresAt: new Date(Date.now() + 30 * 864e5) });
    expect(second?.status).toBe("failed");
    expect(second?.last_error).toContain("上限");
    expect(rows.filter((r) => r.status === "ready").length).toBe(1);
  });
});

describe("cloud desktop：启停与回收", () => {
  it("停用 → suspended；启动 → ready", async () => {
    const { pool } = fakePool();
    const created = await provisionDesktop(pool, mockProvider(), base);
    const stopped = await suspendDesktop(pool, mockProvider(), created!.id);
    expect(stopped?.status).toBe("suspended");
    const started = await resumeDesktop(pool, mockProvider(), created!.id);
    expect(started?.status).toBe("ready");
  });

  it("重新连接会向 provider 取状态并刷新连接地址", async () => {
    const { pool } = fakePool();
    const created = await provisionDesktop(pool, mockProvider(), base);
    const refreshed = await refreshDesktop(pool, mockProvider(), created!.id);
    expect(refreshed?.status).toBe("ready");
    expect(refreshed?.connect_url).toContain("issued=");
  });

  it("失败状态下点重新连接 = 重试开通", async () => {
    const { pool } = fakePool();
    const failed = await provisionDesktop(pool, failingProvider(), base);
    expect(failed?.status).toBe("failed");
    const retried = await refreshDesktop(pool, mockProvider(), failed!.id);
    expect(retried?.status).toBe("ready");
    expect(retried?.external_id).toMatch(/^mock-/);
  });

  it("释放后从用户列表消失，状态为 released", async () => {
    const { pool } = fakePool();
    const created = await provisionDesktop(pool, mockProvider(), base);
    await releaseDesktop(pool, mockProvider(), created!.id);
    expect((await findDesktop(pool, created!.id))?.status).toBe("released");
    expect(await listDesktops(pool, "u1")).toHaveLength(0);
  });
});

describe("cloud desktop：对账", () => {
  it("过了宽限期先停用，超过回收期才释放", async () => {
    const env = desktopEnv({ CLOUD_DESKTOP_GRACE_DAYS: "3", CLOUD_DESKTOP_RELEASE_DAYS: "7" });
    const { pool } = fakePool();
    const created = await provisionDesktop(pool, mockProvider(), { ...base, expiresAt: new Date(Date.now() + 864e5) });
    const later = new Date(Date.now() + 6 * 864e5); // 到期后 5 天：超过 3 天宽限、未到 7 天
    const first = await reconcileDesktops(pool, mockProvider(), env, later);
    expect(first.suspended).toBe(1);
    expect((await findDesktop(pool, created!.id))?.status).toBe("suspended");
    const muchLater = new Date(Date.now() + 12 * 864e5);
    const second = await reconcileDesktops(pool, mockProvider(), env, muchLater);
    expect(second.released).toBe(1);
    expect((await findDesktop(pool, created!.id))?.status).toBe("released");
  });

  it("失败实例会被对账重试（未超过重试上限时）", async () => {
    const env = desktopEnv({ CLOUD_DESKTOP_MAX_ATTEMPTS: "3" });
    const { pool } = fakePool();
    const failed = await provisionDesktop(pool, failingProvider(), base);
    const stats = await reconcileDesktops(pool, failingProvider(), env);
    expect(stats.retried).toBe(1);
    expect((await findDesktop(pool, failed!.id))?.attempts).toBe(2);
  });
});
