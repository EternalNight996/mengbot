// server/pay/cloud-desktop.ts —— 第三方云桌面租用：provider 适配 + 实例状态机 + 开通/对账/回收
//
// 业务前提：我们不自建云电脑。订阅付款成功后，由这里向第三方云桌面厂商（provider）
// 开通一台实例；续费延长、到期先停用再回收。我们只存「外部 id + 状态镜像」，
// 真实状态以 provider 为准，定时对账覆盖本地缓存。
//
// 约束（与 docs/design/cloud/cloud-desktop-architecture.md 一致）：
// 1. 支付成功绝不等待 provider：开通是最终一致的副作用，失败可重试。
// 2. 一单只开一台：order_id 唯一键，支付回调重放天然幂等。
// 3. 凭据只在服务端；浏览器只拿到 connectUrl。
// 4. provider 可替换：mock（本地/预发）与 generic（REST，接无影/腾讯云桌面等）。

export type DesktopStatus = "pending" | "provisioning" | "ready" | "suspended" | "failed" | "released"
  // 人工履约（无影个人版没有开放 API，只能在控制台开通）：开通与状态都是这一档。
  | "pending_manual";

export interface DesktopRow {
  id: string;
  user_id: string;
  email: string;
  order_id: string | null;
  plan_sku: string;
  provider: string;
  external_id: string | null;
  status: DesktopStatus;
  connect_url: string | null;
  region: string | null;
  expires_at: string | Date | null;
  grace_until: string | Date | null;
  attempts: number;
  last_error: string | null;
  meta: unknown;
  created_at: string | Date;
  updated_at: string | Date;
}

/** 只依赖 query，测试里可用假实现；生产传 pg Pool。 */
export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount?: number | null }>;
}

export interface CloudDesktopProvider {
  name: string;
  create(input: { email: string; planSku: string; region?: string; idempotencyKey: string }): Promise<{ externalId: string; connectUrl?: string; status?: DesktopStatus; meta?: unknown }>;
  get(externalId: string): Promise<{ status: DesktopStatus; connectUrl?: string; meta?: unknown }>;
  suspend(externalId: string): Promise<void>;
  resume(externalId: string): Promise<void>;
  destroy(externalId: string): Promise<void>;
}

export interface CloudDesktopEnv {
  provider: string;
  apiBase: string;
  apiToken: string;
  /** 哪些订阅档含云桌面（sku 或 tier 都认） */
  skus: string[];
  graceDays: number;
  releaseDays: number;
  maxPerUser: number;
  maxAttempts: number;
}

export function desktopEnv(env: Record<string, string | undefined> = process.env): CloudDesktopEnv {
  // 云电脑不随订阅赠送：未配置或配成空串/纯空白一律视为空。
  // 新销售只走 kind=addon 云电脑加购单；这里的 skus 只保留给存量台账/查账，不参与订阅发货。
  const configured = env.CLOUD_DESKTOP_SKUS ?? "";
  const list = configured.trim() === ""
    ? []
    : configured.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    provider: (env.CLOUD_DESKTOP_PROVIDER || "mock").trim().toLowerCase(),
    apiBase: (env.CLOUD_DESKTOP_API_BASE || "").trim().replace(/\/+$/, ""),
    apiToken: (env.CLOUD_DESKTOP_API_TOKEN || "").trim(),
    skus: list,
    graceDays: Number(env.CLOUD_DESKTOP_GRACE_DAYS || 3) || 3,
    releaseDays: Number(env.CLOUD_DESKTOP_RELEASE_DAYS || 7) || 7,
    maxPerUser: Number(env.CLOUD_DESKTOP_MAX_PER_USER || 1) || 1,
    maxAttempts: Number(env.CLOUD_DESKTOP_MAX_ATTEMPTS || 4) || 4,
  };
}

/** 订阅档是否包含云桌面：按 sku 或 tier 命中（tier 更稳，换套餐名不用改配置）。 */
export function planHasDesktop(planSku: string, tier: string | undefined, env: CloudDesktopEnv): boolean {
  if (!planSku) return false;
  const candidates = [planSku, tier].filter(Boolean).map((v) => String(v).toLowerCase());
  return candidates.some((value) => env.skus.includes(value));
}

/**
 * 订阅付款后是否应开云电脑：**永远否**。
 * 产品口径：订阅本身不含云电脑，新销售只走 kind=addon 加购单。
 * 无论 CLOUD_DESKTOP_SKUS 配成未配置、空串，还是旧的默认值 `pro,max`，都不自动开通。
 */
export function subscriptionGrantsDesktop(_planSku: string, _tier: string | undefined, _env: CloudDesktopEnv): boolean {
  return false;
}

/* ---------------- provider：mock ---------------- */

export function mockProvider(options?: { now?: () => number; latencyMs?: number }): CloudDesktopProvider {
  const now = options?.now ?? (() => Date.now());
  const latency = options?.latencyMs ?? 0;
  const wait = () => (latency > 0 ? new Promise((r) => setTimeout(r, latency)) : Promise.resolve());
  let seq = 0;
  return {
    name: "mock",
    async create(input: { email: string; planSku: string; region?: string; idempotencyKey: string }) {
      await wait();
      seq += 1;
      const externalId = "mock-" + String(seq).padStart(4, "0") + "-" + Buffer.from(input.email).toString("base64url").slice(0, 6);
      return {
        externalId,
        connectUrl: "https://cloud.mengbot.com.cn/mock-desktop/" + externalId + "?issued=" + now(),
        status: "ready",
        meta: { planSku: input.planSku, idempotencyKey: input.idempotencyKey, mock: true },
      };
    },
    async get(externalId) {
      await wait();
      return { status: "ready", connectUrl: "https://cloud.mengbot.com.cn/mock-desktop/" + externalId + "?issued=" + now(), meta: { mock: true } };
    },
    async suspend() { await wait(); },
    async resume() { await wait(); },
    async destroy() { await wait(); },
  };
}

/* ---------------- provider：generic REST ---------------- */
// POST {base}/desktops {email, planSku, region, idempotencyKey} → {id, status?, connectUrl?, meta?}
// GET  {base}/desktops/{id} → {status, connectUrl?, meta?}
// POST {base}/desktops/{id}/suspend | /resume ; DELETE {base}/desktops/{id}
export function genericProvider(config: { base: string; token: string; timeoutMs?: number }): CloudDesktopProvider {
  const timeout = config.timeoutMs ?? 12_000;
  async function call(path: string, init?: RequestInit) {
    const res = await fetch(config.base + path, {
      ...init,
      headers: { authorization: "Bearer " + config.token, "content-type": "application/json", accept: "application/json", ...init?.headers },
      signal: AbortSignal.timeout(timeout),
    });
    const text = await res.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) throw new Error("provider " + res.status + ": " + String(text).slice(0, 200));
    return body as Record<string, unknown> | null;
  }
  const statusOf = (value: unknown): DesktopStatus => {
    const raw = String(value ?? "").toLowerCase();
    if (raw === "running" || raw === "ready" || raw === "active") return "ready";
    if (raw === "suspended" || raw === "stopped") return "suspended";
    if (raw === "failed" || raw === "error") return "failed";
    if (raw === "deleted" || raw === "released") return "released";
    return "provisioning";
  };
  return {
    name: "generic",
    async create(input) {
      const body = await call("/desktops", { method: "POST", body: JSON.stringify(input) });
      const externalId = String(body?.id ?? body?.desktopId ?? "");
      if (!externalId) throw new Error("provider 没有返回实例 id");
      return { externalId, connectUrl: body?.connectUrl ? String(body.connectUrl) : undefined, status: statusOf(body?.status), meta: body };
    },
    async get(externalId) {
      const body = await call("/desktops/" + encodeURIComponent(externalId));
      return { status: statusOf(body?.status), connectUrl: body?.connectUrl ? String(body.connectUrl) : undefined, meta: body };
    },
    async suspend(externalId) { await call("/desktops/" + encodeURIComponent(externalId) + "/suspend", { method: "POST" }); },
    async resume(externalId) { await call("/desktops/" + encodeURIComponent(externalId) + "/resume", { method: "POST" }); },
    async destroy(externalId) { await call("/desktops/" + encodeURIComponent(externalId), { method: "DELETE" }); },
  };
}

/** 人工履约：无影个人版没有开放 API，只能在控制台给账号开通，这里只把状态置为 pending_manual。 */
function manualProvider(options?: { now?: () => number }): CloudDesktopProvider {
  const now = options?.now ?? (() => Date.now());
  return {
    name: "manual",
    async create(input: { email: string; planSku: string; region?: string; idempotencyKey: string }) {
      return { externalId: "", connectUrl: "", status: "pending_manual", meta: { manual: true, email: input.email, planSku: input.planSku, requestedAt: now() } } as never;
    },
    async get() { return { status: "pending_manual", connectUrl: "", meta: { manual: true } } as never; },
    async suspend() { return { status: "suspended" } as never; },
    async resume() { return { status: "pending_manual" } as never; },
    async destroy() { return { status: "released" } as never; },
  } as unknown as CloudDesktopProvider;
}

export function providerFor(env: CloudDesktopEnv): CloudDesktopProvider {
  if (env.provider === "tencent-cvd") {
    const config = tencentCvdConfig(process.env as Record<string, string | undefined>);
    if (!config) throw new Error("tencent-cvd 缺少 TENCENT_SECRET_ID / TENCENT_SECRET_KEY");
    return createTencentCvdProvider(config) as unknown as CloudDesktopProvider;
  }
  if (env.provider === "manual") return manualProvider();
  if (env.provider === "generic" && env.apiBase && env.apiToken) return genericProvider({ base: env.apiBase, token: env.apiToken });
  return mockProvider();
}

/* ---------------- schema ---------------- */

export async function ensureDesktopSchema(pool: Queryable): Promise<void> {
  // 云桌面用户池：控制台建的用户同步进来，每台实例领一个
  await pool.query(`create table if not exists cvd_users (
    user_id text primary key,
    user_name text,
    bound_desktop text,
    bound_email text,
    bound_at timestamptz,
    password text,
    updated_at timestamptz not null default now()
  )`);
  await pool.query("alter table cvd_users add column if not exists password text");
  await pool.query(`create table if not exists cloud_desktops (
    id text primary key,
    user_id text not null,
    email text not null,
    order_id text unique,
    plan_sku text not null,
    provider text not null,
    external_id text,
    status text not null default 'pending',
    connect_url text,
    region text,
    expires_at timestamptz,
    grace_until timestamptz,
    attempts integer not null default 0,
    last_error text,
    meta jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`);
  await pool.query("create index if not exists cloud_desktops_user on cloud_desktops (user_id)");
  await pool.query("create unique index if not exists cloud_desktops_external on cloud_desktops (provider, external_id) where external_id is not null");
}

/* ---------------- 读写 ---------------- */

const FIELDS = "id, user_id, email, order_id, plan_sku, provider, external_id, status, connect_url, region, expires_at, grace_until, attempts, last_error, meta, created_at, updated_at";

function newId(): string {
  return "cd_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function desktopView(row: DesktopRow) {
  return {
    id: row.id,
    status: row.status,
    planSku: row.plan_sku,
    provider: row.provider,
    connectUrl: row.connect_url || "",
    login: String((row.meta as Record<string, unknown> | null)?.login ?? ""),
    needsBind: Boolean((row.meta as Record<string, unknown> | null)?.needsBind),
    expiresAt: row.expires_at,
    graceUntil: row.grace_until,
    lastError: row.last_error || "",
    createdAt: row.created_at,
    readyAt: row.status === "ready" ? row.updated_at : null,
  };
}

export async function listDesktops(pool: Queryable, userId: string): Promise<DesktopRow[]> {
  const result = await pool.query<DesktopRow>(
    "select " + FIELDS + " from cloud_desktops where user_id = $1 and status <> 'released' order by created_at desc",
    [userId],
  );
  return result.rows;
}

export async function findDesktop(pool: Queryable, id: string): Promise<DesktopRow | null> {
  const result = await pool.query<DesktopRow>("select " + FIELDS + " from cloud_desktops where id = $1", [id]);
  return result.rows[0] ?? null;
}

/** 支付成功后开通：一单只开一台（order_id 唯一键）；失败落 failed 交给对账重试，绝不抛给支付流程。 */
export async function provisionDesktop(
  pool: Queryable,
  provider: CloudDesktopProvider,
  input: { userId: string; email: string; orderId: string; planSku: string; expiresAt: Date | null; region?: string; maxPerUser?: number },
): Promise<DesktopRow | null> {
  const existing = await pool.query<DesktopRow>("select " + FIELDS + " from cloud_desktops where order_id = $1", [input.orderId]);
  if (existing.rows[0]) return existing.rows[0];

  const limit = input.maxPerUser ?? 1;
  const count = await pool.query<{ n: string }>("select count(*)::text as n from cloud_desktops where user_id = $1 and status <> 'released'", [input.userId]);
  const used = Number(count.rows[0]?.n ?? "0");

  const id = newId();
  await pool.query(
    "insert into cloud_desktops (id, user_id, email, order_id, plan_sku, provider, status, region, expires_at, grace_until) values ($1,$2,$3,$4,$5,$6,'pending',$7,$8,$8)",
    [id, input.userId, input.email, input.orderId, input.planSku, provider.name, input.region ?? null, input.expiresAt],
  );
  if (used >= limit) {
    await pool.query("update cloud_desktops set status = 'failed', last_error = $2, updated_at = now() where id = $1", [id, "超出云桌面数量上限（" + used + " 台在用）"]);
    return findDesktop(pool, id);
  }
  return runProvision(pool, provider, id);
}

/** ready 之后补一次登录信息（CVD 的启动链接要单独取）。失败不阻塞开通。 */
/** 从用户池领一个空闲用户并绑定到实例；池空则返回 null（页面给客户端登录指引）。 */
async function claimCvdUser(pool: Queryable, provider: CloudDesktopProvider, desktopId: string, externalId: string, email: string): Promise<string | null> {
  const api = provider as unknown as { listUsers?: () => Promise<Array<{ userId: string; userName: string }>>; bind?: (id: string, uid: string) => Promise<{ bound: boolean }>; createUser?: (input: { name: string; password: string }) => Promise<{ userId: string }> };
  if (!api.listUsers) return null;
  try {
    const users = await api.listUsers();
    for (const user of users) {
      await pool.query(
        "insert into cvd_users (user_id, user_name) values ($1,$2) on conflict (user_id) do update set user_name = excluded.user_name, updated_at = now()",
        [user.userId, user.userName],
      );
    }
  } catch (error) {
    console.error("[cloud-desktop] 同步云桌面用户失败：" + (error instanceof Error ? error.message : String(error)));
    return null;
  }
  let free = await pool.query<{ user_id: string }>(
    "select user_id from cvd_users where bound_desktop is null order by updated_at asc limit 1",
  );
  if (!free.rows[0] && api.createUser) {
    // 池空：按需建一个（需要 TENCENT_CVD_PWD_KEY，否则会抛错，走 needsBind 兜底）
    const name = "mb-" + Math.random().toString(36).slice(2, 8);
    const password = "Mb#" + Math.random().toString(36).slice(2, 10);
    try {
      const created = await api.createUser({ name, password });
      if (created.userId) {
        await pool.query("insert into cvd_users (user_id, user_name, password) values ($1,$2,$3) on conflict (user_id) do update set password = excluded.password", [created.userId, name, password]);
        free = { rows: [{ user_id: created.userId }] } as never;
      }
    } catch (error) {
      console.error("[cloud-desktop] 自动建云桌面用户失败：" + (error instanceof Error ? error.message : String(error)));
    }
  }
  const picked = free.rows[0]?.user_id;
  if (!picked) return null;
  if (api.bind) {
    try {
      // 已经绑过的实例再绑会报错，这里不当成失败：真正是否绑上以取登录信息为准
      try {
        await api.bind(externalId, picked);
      } catch (error) {
        console.error("[cloud-desktop] 绑定返回错误（继续尝试取登录信息）：" + (error instanceof Error ? error.message : String(error)));
      }
    } catch (error) {
      console.error("[cloud-desktop] 绑定用户失败：" + (error instanceof Error ? error.message : String(error)));
      return null;
    }
  }
  await pool.query("update cvd_users set bound_desktop = $2, bound_email = $3, bound_at = now(), updated_at = now() where user_id = $1", [picked, desktopId, email]);
  return picked;
}

async function attachLogin(pool: Queryable, provider: CloudDesktopProvider, row: DesktopRow | null): Promise<DesktopRow | null> {
  if (!row || !row.external_id || row.connect_url) return row;
  const withLogin = provider as unknown as { loginInfo?: (id: string) => Promise<{ connectUrl?: string; login?: string; meta?: Record<string, unknown> }>; bind?: (id: string, uid?: string) => Promise<{ bound: boolean }> };
  if (!withLogin.loginInfo) return row;
  // 没有固定用户就先去池里领一个（每台实例一个用户，避免串号）
  const already = await pool.query<{ user_id: string }>("select user_id from cvd_users where bound_desktop = $1 limit 1", [row.id]);
  if (!already.rows[0]) {
    const claimed = await claimCvdUser(pool, provider, row.id, row.external_id, row.email);
    if (!claimed) {
      await pool.query("update cloud_desktops set meta = coalesce(meta, '{}'::jsonb) || $2::jsonb, updated_at = now() where id = $1", [row.id, JSON.stringify({ needsBind: true })]);
      return findDesktop(pool, row.id);
    }
  }
  try {
    // 先绑定（CVD 必须绑定用户才给启动链接），没有用户时跳过
    if (withLogin.bind) {
      try { await withLogin.bind(row.external_id); } catch (error) { console.error("[cloud-desktop] 绑定用户失败：" + (error instanceof Error ? error.message : String(error))); }
    }
    // 绑定是异步的（BINDING → BOUND）：立刻取登录信息会报 UserResourceNotFound，重试几次
    let info: { connectUrl?: string; login?: string; meta?: Record<string, unknown> } | null = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        info = await withLogin.loginInfo(row.external_id);
        if (info?.connectUrl || info?.login) break;
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        if (!/UserResourceNotFound|InvalidInstanceBoundUser/i.test(text)) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
    if (!info) throw new Error("绑定后仍取不到登录信息");
    const patch = { login: info.login || "", ...info.meta };
    await pool.query(
      "update cloud_desktops set connect_url = coalesce(nullif($2,''), connect_url), meta = coalesce(meta, '{}'::jsonb) || $3::jsonb, updated_at = now() where id = $1",
      [row.id, info.connectUrl ?? "", JSON.stringify(patch)],
    );
  } catch (error) {
    console.error("[cloud-desktop] 取登录信息失败：" + (error instanceof Error ? error.message : String(error)));
  }
  return findDesktop(pool, row.id);
}

async function runProvision(pool: Queryable, provider: CloudDesktopProvider, id: string): Promise<DesktopRow | null> {
  const row = await findDesktop(pool, id);
  if (!row) return null;
  await pool.query("update cloud_desktops set status = 'provisioning', attempts = attempts + 1, updated_at = now() where id = $1", [id]);
  try {
    const created = await provider.create({
      email: row.email,
      planSku: row.plan_sku,
      region: row.region ?? undefined,
      idempotencyKey: row.order_id || row.id,
    });
    await pool.query(
      "update cloud_desktops set provider = $2, external_id = $3, status = $4, connect_url = $5, meta = $6, last_error = null, updated_at = now() where id = $1",
      [id, provider.name, created.externalId, created.status === "ready" ? "ready" : created.status === "pending_manual" ? "pending_manual" : "provisioning", created.connectUrl ?? null, created.meta ? JSON.stringify(created.meta) : null],
    );
  } catch (error) {
    await pool.query(
      "update cloud_desktops set status = 'failed', last_error = $2, updated_at = now() where id = $1",
      [id, error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300)],
    );
  }
  const done = await findDesktop(pool, id);
  return done && done.status === "ready" ? attachLogin(pool, provider, done) : done;
}

/** 向 provider 重取状态/连接地址（用户「重新连接」与对账都走这里）。 */
/** 运营在无影控制台开好后回填：标记已开通、写实例 ID 与连接说明、开始计到期。 */
export async function fulfillDesktop(pool: Queryable, id: string, input: { externalId?: string; connectUrl?: string; note?: string; expiresAt?: Date | null }): Promise<DesktopRow | null> {
  const row = await findDesktop(pool, id);
  if (!row) return null;
  await pool.query(
    "update cloud_desktops set status = 'ready', external_id = coalesce(nullif($2,''), external_id), connect_url = coalesce(nullif($3,''), connect_url), expires_at = coalesce($4, expires_at), last_error = null, meta = coalesce(meta, '{}'::jsonb) || $5::jsonb, updated_at = now() where id = $1",
    [id, input.externalId ?? "", input.connectUrl ?? "", input.expiresAt ?? null, JSON.stringify({ fulfilledAt: new Date().toISOString(), note: String(input.note ?? "").slice(0, 200) })],
  );
  return findDesktop(pool, id);
}

export async function refreshDesktop(pool: Queryable, provider: CloudDesktopProvider, id: string): Promise<DesktopRow | null> {
  const row = await findDesktop(pool, id);
  if (!row) return null;
  if (row.status === "failed" || row.status === "pending" || !row.external_id) return runProvision(pool, provider, id);
  try {
    const remote = await provider.get(row.external_id);
    await pool.query(
      "update cloud_desktops set status = $2, connect_url = coalesce($3, connect_url), meta = coalesce($4, meta), last_error = null, updated_at = now() where id = $1",
      [id, remote.status, remote.connectUrl ?? null, remote.meta ? JSON.stringify(remote.meta) : null],
    );
    const refreshed = await findDesktop(pool, id);
    if (refreshed?.status === "ready") return attachLogin(pool, provider, refreshed);
  } catch (error) {
    await pool.query("update cloud_desktops set last_error = $2, updated_at = now() where id = $1", [id, error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300)]);
  }
  return findDesktop(pool, id);
}

export async function suspendDesktop(pool: Queryable, provider: CloudDesktopProvider, id: string): Promise<DesktopRow | null> {
  const row = await findDesktop(pool, id);
  if (!row) return null;
  if (row.external_id && (row.status === "ready" || row.status === "provisioning")) {
    try { await provider.suspend(row.external_id); } catch (error) {
      await pool.query("update cloud_desktops set last_error = $2, updated_at = now() where id = $1", [id, error instanceof Error ? error.message.slice(0, 300) : String(error)]);
    }
  }
  await pool.query("update cloud_desktops set status = 'suspended', updated_at = now() where id = $1", [id]);
  return findDesktop(pool, id);
}

export async function resumeDesktop(pool: Queryable, provider: CloudDesktopProvider, id: string): Promise<DesktopRow | null> {
  const row = await findDesktop(pool, id);
  if (!row) return null;
  if (!row.external_id) return runProvision(pool, provider, id);
  try {
    await provider.resume(row.external_id);
    await pool.query("update cloud_desktops set status = 'ready', last_error = null, updated_at = now() where id = $1", [id]);
  } catch (error) {
    await pool.query("update cloud_desktops set last_error = $2, updated_at = now() where id = $1", [id, error instanceof Error ? error.message.slice(0, 300) : String(error)]);
  }
  return findDesktop(pool, id);
}

/** 回收实例时把绑过的用户放回池。 */
async function releaseCvdUser(pool: Queryable, desktopId: string): Promise<void> {
  await pool.query("update cvd_users set bound_desktop = null, bound_email = null, bound_at = null, updated_at = now() where bound_desktop = $1", [desktopId]).catch(() => {});
}

export async function releaseDesktop(pool: Queryable, provider: CloudDesktopProvider, id: string): Promise<DesktopRow | null> {
  const row = await findDesktop(pool, id);
  if (!row) return null;
  if (row.external_id) {
    try { await provider.destroy(row.external_id); } catch { /* 回收失败也要落状态，对账会再来一次 */ }
  }
  await pool.query("update cloud_desktops set status = 'released', connect_url = null, updated_at = now() where id = $1", [id]);
  await releaseCvdUser(pool, id);
  return findDesktop(pool, id);
}

/**
 * 对账：每 5 分钟跑一次。
 * failed（未超重试上限）→ 重开；provisioning → 取真实状态；ready 过期+宽限 → 停用；suspended 超出回收期 → 释放。
 */
export async function reconcileDesktops(
  pool: Queryable,
  provider: CloudDesktopProvider,
  env: CloudDesktopEnv,
  now: Date = new Date(),
): Promise<{ retried: number; refreshed: number; suspended: number; released: number }> {
  const stats = { retried: 0, refreshed: 0, suspended: 0, released: 0 };
  const retry = await pool.query<{ id: string }>(
    "select id from cloud_desktops where status = 'failed' and attempts < $1 order by updated_at asc limit 20",
    [env.maxAttempts],
  );
  for (const row of retry.rows) { await runProvision(pool, provider, row.id); stats.retried += 1; }
  const provisioning = await pool.query<{ id: string }>("select id from cloud_desktops where status = 'provisioning' order by updated_at asc limit 50");
  for (const row of provisioning.rows) { await refreshDesktop(pool, provider, row.id); stats.refreshed += 1; }
  const dueSuspend = await pool.query<{ id: string }>(
    "select id from cloud_desktops where status = 'ready' and expires_at is not null and expires_at + ($2 || ' days')::interval < $1 limit 50",
    [now.toISOString(), String(env.graceDays)],
  );
  for (const row of dueSuspend.rows) { await suspendDesktop(pool, provider, row.id); stats.suspended += 1; }
  const dueRelease = await pool.query<{ id: string }>(
    "select id from cloud_desktops where status = 'suspended' and expires_at is not null and expires_at + ($2 || ' days')::interval < $1 limit 50",
    [now.toISOString(), String(env.releaseDays)],
  );
  for (const row of dueRelease.rows) { await releaseDesktop(pool, provider, row.id); stats.released += 1; }
  return stats;
}import { createTencentCvdProvider, tencentCvdConfig } from "./providers/tencent-cvd.ts";

