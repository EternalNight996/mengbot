// 订阅点数 outbox：pay 收款 → 网关梦币账本。
//
// 为什么要 outbox：支付回调里直接 POST 网关，网关抖一下这笔点数就丢了；而支付状态
// 又不能因为发点失败而回滚。所以先把"该发多少、发给谁、什么时候到期"落成一张
// credit_fulfillment 表，再由后台重试，直到网关确认（网关侧按 pay:<orderId> 幂等）。
//
// 身份口径：
//   · pay 是 accounts.mengbot.com.cn 的 OIDC 签发方，sub = pay 的 users.id，因此
//     网关用户 id 就是 `oidc:<payUserId>`；这是签发方主体，不是按邮箱猜。
//   · 映射单独落在 gateway_identity 表，发点时先查表；只有表里没有时才写入
//     `oidc:<payUserId>`，之后可被真实绑定覆盖。
//   · 订单没带 userId 的老数据，才回退到 pay 自己的 users 表按邮箱找 pay 用户；
//     绝不拿邮箱去网关匹配用户，也绝不把邮箱拼成 gatewayUserId。
import { createHmac } from "node:crypto";

import { CREDIT_PACKS, SUBSCRIPTION_PLANS, type SubscriptionPlan } from "../../packages/contracts/src/index.ts";
import type { PayOrder } from "./orders.ts";
import { planCreditsForPlan } from "./plan-credits.ts";

export interface QueryResultLike<T = Record<string, unknown>> {
  rows: T[];
  rowCount?: number | null;
}

/** pay 的 pg.Pool 只需要 query；测试用同形状的 fake 即可。 */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResultLike<T>>;
}

export type CreditFulfillmentStatus = "pending" | "pending_identity" | "retry" | "sent" | "failed";

export interface CreditFulfillmentRow {
  order_id: string;
  gateway_user_id: string | null;
  pay_user_id: string | null;
  buyer_email: string | null;
  points: number;
  plan_sku: string;
  /** subscription = 订阅点数（按 expiresAt 失效）；pack = 点数包（永不过期）。 */
  kind: "subscription" | "pack";
  ref: string;
  expires_at: string | null;
  status: CreditFulfillmentStatus;
  attempts: number;
  last_error: string | null;
  next_attempt_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface GatewayIdentity {
  gatewayUserId: string;
  payUserId: string;
  source: "mapping" | "oidc-sub";
}

export interface GrantPayload {
  gatewayUserId: string;
  points: number;
  orderId: string;
  expiresAt: string | null;
  ref: string;
}

export interface GrantResponseBody {
  ok?: boolean;
  ledgerId?: number;
  replayed?: boolean;
  points?: number;
  balance?: { micro: number; points: number; cny: number; usd: number };
  expiresAt?: string | null;
  code?: string;
  error?: string;
}

/** 最多尝试 10 次；按 30s/1m/2m/… 退避到 1 小时封顶。 */
export const MAX_CREDIT_ATTEMPTS = 10;
export const CREDIT_REQUEST_TIMEOUT_MS = 10_000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalizeEmail = (value: unknown): string => String(value ?? "").trim().toLowerCase();

/** 建表；`ensureReady()` 每次启动调用一次，幂等。 */
export async function ensureCreditFulfillmentSchema(pool: Queryable): Promise<void> {
  await pool.query(
    `create table if not exists gateway_identity (
       pay_user_id     text primary key,
       gateway_user_id text not null unique,
       source          text not null,
       verified_at     timestamptz,
       created_at      timestamptz not null default now()
     )`,
  );
  await pool.query(
    `create table if not exists credit_fulfillment (
       order_id        text primary key,
       gateway_user_id text,
       pay_user_id     text,
       buyer_email     text,
       points          integer not null check (points > 0),
       plan_sku        text not null,
       kind            text not null default 'subscription',
       ref             text not null,
       expires_at      timestamptz,
       status          text not null default 'pending',
       attempts        integer not null default 0,
       last_error      text,
       next_attempt_at timestamptz not null default now(),
       created_at      timestamptz not null default now(),
       updated_at      timestamptz not null default now()
     )`,
  );
  // 老库补列：点数包复用同一张 outbox，用 kind 区分订阅/加量包。
  await pool.query("alter table credit_fulfillment add column if not exists kind text not null default 'subscription'");
  await pool.query("create index if not exists credit_fulfillment_due on credit_fulfillment (status, next_attempt_at)");
}

/**
 * 解析网关身份。只按 pay 自己的 userId / users.email 找 pay 用户；
 * 找到后网关 id 固定为 `oidc:<payUserId>`，并写入映射表。
 */
export async function resolveGatewayIdentity(
  pool: Queryable,
  order: Pick<PayOrder, "userId" | "email">,
): Promise<GatewayIdentity | { error: "pay_user_missing"; payUserId: null }> {
  let payUserId = String(order.userId ?? "").trim();
  if (!payUserId) {
    const email = normalizeEmail(order.email);
    if (!EMAIL_RE.test(email)) return { error: "pay_user_missing", payUserId: null };
    // 只查 pay 的 users 表：这是订单归属的权威账号表，不是网关用户表。
    const found = await pool.query<{ id: string }>("select id from users where lower(email) = lower($1) limit 1", [email]);
    payUserId = String(found.rows[0]?.id ?? "").trim();
    if (!payUserId) return { error: "pay_user_missing", payUserId: null };
  }

  const mapped = await pool.query<{ gateway_user_id: string }>(
    "select gateway_user_id from gateway_identity where pay_user_id = $1",
    [payUserId],
  );
  if (mapped.rows[0]?.gateway_user_id) {
    return { gatewayUserId: String(mapped.rows[0].gateway_user_id), payUserId, source: "mapping" };
  }

  const gatewayUserId = "oidc:" + payUserId;
  await pool.query(
    `insert into gateway_identity (pay_user_id, gateway_user_id, source, verified_at)
     values ($1, $2, 'oidc-sub', now())
     on conflict (pay_user_id) do nothing`,
    [payUserId, gatewayUserId],
  );
  const again = await pool.query<{ gateway_user_id: string }>(
    "select gateway_user_id from gateway_identity where pay_user_id = $1",
    [payUserId],
  );
  return {
    gatewayUserId: String(again.rows[0]?.gateway_user_id ?? gatewayUserId),
    payUserId,
    source: "oidc-sub",
  };
}

interface FulfillmentSpec {
  kind: "subscription" | "pack";
  points: number;
  planSku: string;
  ref: string;
  expiresAt: string | null;
}

/**
 * 写 outbox 的公共路径。同一 orderId 重复调用只落一行（on conflict do nothing），
 * 不会重置已经 sent 的状态，也不会改第一次算出的点数/到期时间。
 */
async function enqueueFulfillment(
  pool: Queryable,
  order: PayOrder,
  spec: FulfillmentSpec,
): Promise<{ status: CreditFulfillmentStatus | "skipped"; points: number; gatewayUserId?: string; error?: string }> {
  const identity = await resolveGatewayIdentity(pool, order);
  const hasIdentity = !("error" in identity);
  const gatewayUserId = hasIdentity ? identity.gatewayUserId : null;
  const payUserId = "payUserId" in identity ? identity.payUserId : null;
  const status: CreditFulfillmentStatus = hasIdentity ? "pending" : "pending_identity";
  const lastError = hasIdentity ? null : identity.error;

  await pool.query(
    `insert into credit_fulfillment
       (order_id, gateway_user_id, pay_user_id, buyer_email, points, plan_sku, kind, ref, expires_at, status, last_error)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     on conflict (order_id) do nothing`,
    [
      order.id,
      gatewayUserId,
      payUserId,
      normalizeEmail(order.email) || null,
      spec.points,
      spec.planSku,
      spec.kind,
      spec.ref,
      spec.expiresAt,
      status,
      lastError,
    ],
  );

  return { status, points: spec.points, gatewayUserId: gatewayUserId ?? undefined, error: lastError ?? undefined };
}

/** 订阅点数：按实付 40% 发，随订阅到期。 */
export async function enqueuePlanCreditFulfillment(
  pool: Queryable,
  order: PayOrder,
  now = Date.now(),
): Promise<{ status: CreditFulfillmentStatus | "skipped"; points: number; gatewayUserId?: string; error?: string }> {
  const plan: SubscriptionPlan | undefined = SUBSCRIPTION_PLANS[order.sku];
  if (!plan) return { status: "skipped", points: 0, error: "unknown_plan" };
  const points = planCreditsForPlan(plan, order.priceFen);
  if (points <= 0) return { status: "skipped", points: 0, error: "no_points" };
  const expiresAt = new Date(now + plan.days * 24 * 60 * 60 * 1000).toISOString();
  return enqueueFulfillment(pool, order, {
    kind: "subscription",
    points,
    planSku: order.sku,
    ref: "sub:" + order.sku,
    expiresAt,
  });
}

/** 点数包：一次性买、永不过期；同样走 outbox 送到网关，否则账户页读不到。 */
export async function enqueueCreditPackFulfillment(
  pool: Queryable,
  order: PayOrder,
): Promise<{ status: CreditFulfillmentStatus | "skipped"; points: number; gatewayUserId?: string; error?: string }> {
  const pack = CREDIT_PACKS[order.sku];
  if (!pack) return { status: "skipped", points: 0, error: "unknown_pack" };
  if (pack.points <= 0) return { status: "skipped", points: 0, error: "no_points" };
  return enqueueFulfillment(pool, order, {
    kind: "pack",
    points: pack.points,
    planSku: order.sku,
    ref: "pack:" + order.sku,
    expiresAt: null,
  });
}

export function buildGrantPayload(row: CreditFulfillmentRow): GrantPayload {
  return {
    gatewayUserId: String(row.gateway_user_id ?? ""),
    points: Number(row.points),
    orderId: row.order_id,
    // 点数包永不过期：null 原样送到网关，不能在这里补一个 30 天。
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    ref: row.ref,
  };
}

/** 与网关 `server/credits-grant.mjs` 的 signCreditsGrant 逐字节一致。 */
export function signCreditGrant(secret: string, timestamp: number, rawBody: string): string {
  return "sha256=" + createHmac("sha256", secret).update(String(timestamp)).update(".").update(rawBody).digest("hex");
}

export interface GrantHttpResult {
  ok: boolean;
  status: number;
  body: GrantResponseBody | null;
  code: string;
  retryable: boolean;
  error?: string;
}

/** 网关应答分类：哪些值得重试，哪些是永久失败。 */
export function classifyGrantResponse(status: number, body: GrantResponseBody | null): Omit<GrantHttpResult, "body"> & { body?: never } {
  if (status >= 200 && status < 300 && body?.ok) {
    return { ok: true, status, code: "ok", retryable: false };
  }
  const code = String(body?.code ?? (status ? "http_" + status : "network_error"));
  const retryable = status === 0 || status === 401 || status === 403 || status === 404
    || status === 408 || status === 425 || status === 429 || status >= 500;
  return { ok: false, status, code, retryable };
}

export async function sendCreditGrant(
  payload: GrantPayload,
  opts: {
    baseUrl: string;
    secret: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    now?: () => number;
  },
): Promise<GrantHttpResult> {
  const base = String(opts.baseUrl ?? "").trim().replace(/\/+$/, "");
  const secret = String(opts.secret ?? "").trim();
  if (!base || !secret) {
    return { ok: false, status: 0, body: null, code: "gateway_grant_not_configured", retryable: true, error: "CREDITS_GRANT_URL/SECRET 未配置" };
  }
  const rawBody = JSON.stringify(payload);
  const timestamp = Math.floor((opts.now?.() ?? Date.now()) / 1000);
  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(base + "/api/mb/internal/credits/grant", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mb-timestamp": String(timestamp),
        "x-mb-signature": signCreditGrant(secret, timestamp, rawBody),
      },
      body: rawBody,
      signal: AbortSignal.timeout(opts.timeoutMs ?? CREDIT_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, status: 0, body: null, code: "network_error", retryable: true, error: String((err as Error)?.message ?? err) };
  }
  let body: GrantResponseBody | null = null;
  try {
    body = (await res.json()) as GrantResponseBody;
  } catch {
    body = null;
  }
  const verdict = classifyGrantResponse(res.status, body);
  return {
    ...verdict,
    body,
    error: verdict.ok ? undefined : String(body?.error ?? body?.code ?? "gateway_" + res.status),
  };
}

/** 网关余额查询结果：账户页只读，不建号、不发点。 */
export type GatewayCreditsResult =
  | { ok: true; points: number; nextExpiry: string | null }
  | { ok: false; code: string; retryable: boolean; error?: string };

/**
 * 读网关真实余额（pay 账户页用）。与发点共用同一套 HMAC；
 * 网关不可达时返回 `ok:false`，调用方回退本地 `credit_ledger`，页面不会 500。
 */
export async function fetchGatewayCredits(opts: {
  baseUrl: string;
  secret: string;
  gatewayUserId: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}): Promise<GatewayCreditsResult> {
  const base = String(opts.baseUrl ?? "").trim().replace(/\/+$/, "");
  const secret = String(opts.secret ?? "").trim();
  if (!base || !secret) {
    return { ok: false, code: "gateway_grant_not_configured", retryable: true, error: "CREDITS_GRANT_URL/SECRET 未配置" };
  }
  const rawBody = JSON.stringify({ gatewayUserId: opts.gatewayUserId });
  const timestamp = Math.floor((opts.now?.() ?? Date.now()) / 1000);
  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(base + "/api/mb/internal/credits/balance", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mb-timestamp": String(timestamp),
        "x-mb-signature": signCreditGrant(secret, timestamp, rawBody),
      },
      body: rawBody,
      signal: AbortSignal.timeout(opts.timeoutMs ?? CREDIT_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, code: "network_error", retryable: true, error: String((err as Error)?.message ?? err) };
  }

  let body: GrantResponseBody & { nextExpiry?: string | null } | null = null;
  try {
    body = (await res.json()) as GrantResponseBody & { nextExpiry?: string | null };
  } catch {
    body = null;
  }
  if (res.status >= 200 && res.status < 300 && body?.ok) {
    const points = Number(body.balance?.points);
    if (!Number.isFinite(points)) {
      return { ok: false, code: "bad_response", retryable: true, error: "网关余额不是数字" };
    }
    return { ok: true, points, nextExpiry: body.nextExpiry ?? null };
  }
  const code = String(body?.code ?? "http_" + res.status);
  const retryable = res.status === 0 || res.status === 401 || res.status === 403 || res.status === 404
    || res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500;
  return { ok: false, code, retryable, error: String(body?.error ?? code) };
}

/** 第 n 次失败后的等待时间：30s 起，指数退避，1 小时封顶。 */
export function creditRetryDelayMs(attempts: number): number {
  const n = Math.max(0, Math.min(7, Math.floor(attempts)));
  return Math.min(3_600_000, 30_000 * 2 ** n);
}

export interface CreditFulfillmentSummary {
  processed: number;
  sent: number;
  retried: number;
  failed: number;
  pendingIdentity: number;
}

/**
 * 跑一轮 outbox。网关侧幂等，所以即使两轮并发/超时重发也不会重复入账。
 * 只有 `sent` 是终态；`failed` 需要人工处理（鉴权/账单冲突等永久错误）。
 */
export async function processCreditFulfillments(
  pool: Queryable,
  opts: {
    baseUrl: string;
    secret: string;
    fetchImpl?: typeof fetch;
    maxAttempts?: number;
    limit?: number;
    now?: () => number;
  },
): Promise<CreditFulfillmentSummary> {
  const maxAttempts = opts.maxAttempts ?? MAX_CREDIT_ATTEMPTS;
  const limit = Math.max(1, Math.min(200, opts.limit ?? 50));
  const now = opts.now ?? (() => Date.now());
  const summary: CreditFulfillmentSummary = { processed: 0, sent: 0, retried: 0, failed: 0, pendingIdentity: 0 };

  const due = await pool.query<CreditFulfillmentRow>(
    `select * from credit_fulfillment
      where status in ('pending', 'retry', 'pending_identity')
        and attempts < $1
        and next_attempt_at <= now()
      order by created_at asc
      limit $2`,
    [maxAttempts, limit],
  );

  for (const row of due.rows) {
    summary.processed += 1;
    const attempts = Number(row.attempts ?? 0);
    let gatewayUserId = String(row.gateway_user_id ?? "").trim();

    if (!gatewayUserId) {
      const identity = await resolveGatewayIdentity(pool, {
        userId: row.pay_user_id ?? undefined,
        email: row.buyer_email ?? undefined,
      });
      if ("error" in identity) {
        const next = new Date(now() + creditRetryDelayMs(attempts + 2)).toISOString();
        await pool.query(
          `update credit_fulfillment
              set status = 'pending_identity', attempts = attempts + 1, last_error = $2,
                  next_attempt_at = $3::timestamptz, updated_at = now()
            where order_id = $1`,
          [row.order_id, identity.error, next],
        );
        summary.pendingIdentity += 1;
        continue;
      }
      gatewayUserId = identity.gatewayUserId;
      await pool.query(
        "update credit_fulfillment set gateway_user_id = $2, pay_user_id = $3, updated_at = now() where order_id = $1",
        [row.order_id, gatewayUserId, identity.payUserId],
      );
    }

    const result = await sendCreditGrant(buildGrantPayload({ ...row, gateway_user_id: gatewayUserId }), {
      baseUrl: opts.baseUrl,
      secret: opts.secret,
      fetchImpl: opts.fetchImpl,
      now,
    });

    if (result.ok) {
      await pool.query(
        "update credit_fulfillment set status = 'sent', attempts = attempts + 1, last_error = null, updated_at = now() where order_id = $1",
        [row.order_id],
      );
      summary.sent += 1;
      continue;
    }

    const nextAttempt = attempts + 1;
    if (result.retryable && nextAttempt < maxAttempts) {
      const next = new Date(now() + creditRetryDelayMs(nextAttempt)).toISOString();
      await pool.query(
        `update credit_fulfillment
            set status = 'retry', attempts = attempts + 1, last_error = $2,
                next_attempt_at = $3::timestamptz, updated_at = now()
          where order_id = $1`,
        [row.order_id, (result.code + " " + (result.error ?? "")).slice(0, 300), next],
      );
      summary.retried += 1;
    } else {
      await pool.query(
        `update credit_fulfillment
            set status = 'failed', attempts = attempts + 1, last_error = $2, updated_at = now()
          where order_id = $1`,
        [row.order_id, (result.code + " " + (result.error ?? "")).slice(0, 300)],
      );
      summary.failed += 1;
    }
  }

  return summary;
}
