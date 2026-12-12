// The seller-side payment page. Two modes:
//   manual  - a personal WeChat/Alipay receiving QR: the buyer marks paid, the seller confirms once,
//             and the signed unlock code is minted then. No merchant account and no activation fee.
//   xorpay  - automatic: create a native order, verify the callback, mint on the spot.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { siteUrl } from "../runtime/site-domain.ts";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { PassThrough } from "node:stream";

import { mintUnlockCode, priceLabelFen, SKU_PRICES_FEN } from "./mint.ts";
import { UNLOCK_SKUS, CLOUD_ADDON_SKUS, TEAM_SEAT_SKUS, CREDIT_PACKS, type UnlockSku } from "../../packages/contracts/src/index.ts";
import { createOrderStore, type PayOrder } from "./orders.ts";
import { createNativeOrder, notifyAmountMatches, queryOrder, refundOrder, verifyNotify, xorpayErrorText, type PayChannel, type XorPayConfig } from "./xorpay.ts";
import { adminSecretProblem, cookieValue, signSession, verifySession, type AdminSession } from "./admin-auth.ts";
import { alertRequestAllowed } from "./machine-auth.ts";
import { forwardedClientIp } from "./rate-limit.ts";
import { ADMIN_PAGE_HEADERS } from "./admin-page-headers.ts";
import { apiOrderVisible, webOrderVisible } from "./order-access.ts";
import { adminCsrfAllowed } from "./admin-csrf.ts";
import { isEmailAddress } from "./email.ts";
import { newPasswordProblem, passwordChangeProblem } from "./password-policy.ts";
import { CHANNELS, declaredSource, noteWithSource, orderSourceToken, sourceChannel, sourceMatches } from "./order-source.ts";
import { promptMallCall, promptMallConfig, type PromptMallResult } from "./promptmall.ts";
import {
  desktopEnv, providerFor, ensureDesktopSchema, provisionDesktop, listDesktops,
  findDesktop, refreshDesktop, suspendDesktop, resumeDesktop, releaseDesktop, reconcileDesktops, desktopView,
} from "./cloud-desktop.ts";
import { planCreditsForPlan } from "./plan-credits.ts";
import {
  ensureCreditFulfillmentSchema,
  enqueueCreditPackFulfillment,
  enqueuePlanCreditFulfillment,
  fetchGatewayCredits,
  processCreditFulfillments,
  resolveGatewayIdentity,
} from "./credit-fulfillment.ts";
import {
  adminRank, canActOn, canAssignRole, countSystem007, guardAdminPatch, passwordChangeRequired, roleOptions,
  SYSTEM_007_ROLE,
} from "./admin-roles.ts";
import { adminAllows, adminPermissionFor, policyMatrix, rolePermissions, normalizeScopes, scopeAllows, ADMIN_RESOURCES, ADMIN_RESOURCE_LABELS, ADMIN_ROLE_LABELS, ADMIN_ROLES } from "./permissions.ts";

import { loadSettings, mergeSettings, saveSettings, viewSettings, type PaySettings } from "./settings.ts";
import { createLeadStore, LeadError, leadsToCsv, parseLeadInput, parseLeadPatch, type LeadStore } from "./leads.ts";
import { AdSettingsError, loadAdSettings, mergeAdSettings, saveAdSettings, viewAdSettings, type AdSettings } from "./ads.ts";
import { createFileInboxStore, createPgInboxStore, normalizeInboxDraft, type InboxStore } from "./admin-inbox.ts";
import { loadSiteSettings, mergeSiteSettings, saveSiteSettings, SiteSettingsError, viewSiteSettings, type SiteSettings } from "./site.ts";
import {
  createPgInboxSink, ensureInboxPopupSchema, listInboxRecipients, markInboxPopupsRead, notifyClaim,
  readInboxPopups, sendInboxPopups, sendMailTo, sendNotifyText,
} from "./notify.ts";
import { createCmbOrder } from "./cmb.ts";
import { createPgOrderStore, createPool, loadKv, saveKv } from "./db.ts";
import { handleAggregateRoute, runAggregateAction } from "./aggregate-routes.ts";
import { currentSubscription, desktopEntitlement, SUBSCRIPTION_PLANS, type DesktopEntitlement } from "./subscriptions.ts";
import { createEntitlementNotifier, type EntitlementEventKind } from "./entitlement-webhook.ts";
import { auditEntitlements, type AuditReport } from "./entitlement-audit.ts";
import {
  createOidcClient,
  deleteOidcClient,
  listOidcClients,
  revealOidcClientSecret,
  rotateOidcClientSecret,
  updateOidcClient,
} from "./oidc-clients.ts";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  listWebhookEndpoints,
  loadEnabledEndpoints,
  markWebhookDelivered,
  markWebhookFailed,
  rotateWebhookSecret,
  updateWebhookEndpoint,
} from "./webhook-endpoints.ts";
import { marketResources, planCatalog } from "./resources.ts";
import { dbMarketItems, dbMarketRows, ensureMarketStorageSchema, marketFileContentType, marketFilePath, marketStorageState, syncMarketStorage } from "./market-db.ts";
import { isMarketType, loadJson, loadMarketItems, loadOverrides, rebuildMarket, saveOverrides, writeOverridesSnapshot, type MarketAd, type MarketDownloads, type MarketItem, type MarketStore, type MarketType, type RebuildResult } from "./market.ts";
import { catalogOf, countRows, isMarketRegion, MARKET_TYPES, marketWireItem, parseMarketEvent, readMarketRows, type MarketCounts, type MarketRegion, type MarketWireItem } from "./market-api.ts";
import { createMarketSubmissions } from "./market-submissions.ts";
import { staffPackageMarkdown } from "./market-package.ts";
import { analyticsOverview, AnalyticsError, marketOverview } from "./analytics.ts";
import { createOidc, handleOidcInteraction } from "./oidc.ts";
import { brandIconDataUrl, withBrandIcon } from "./brand-icon.ts";
import { interactionExpiredPage } from "./oidc-expired.ts";

const here = import.meta.dirname;
const PORT = Number(process.env.PAY_PORT ?? 8788);
const PUBLIC_URL = (process.env.PAY_PUBLIC_URL ?? "").replace(/\/+$/, "");
const ORDER_FILE = process.env.PAY_ORDERS_FILE ?? "pay-orders.json";
const DATABASE_URL = process.env.DATABASE_URL ?? "";
const ROLE = process.env.ROLE ?? "all";
const API_TOKEN = process.env.UNIFIED_API_TOKEN ?? "";
// Never fall back to the client token: that made "one variable missing" silently grant admin scope, including
// reading any order and confirming/refunding it. Leave it empty and use a DB api_tokens admin row if needed.
const API_ADMIN_TOKEN = process.env.UNIFIED_API_ADMIN_TOKEN ?? "";

function tokenMatches(given: string | undefined, expected: string): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && a.equals(b);
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

type ApiScope = "client" | "admin";

async function apiAuth(req: IncomingMessage): Promise<{ scope: ApiScope; id?: string; rateLimit?: number } | null> {
  const token = bearerToken(req);
  if (!token) return null;
  if (tokenMatches(token, API_ADMIN_TOKEN)) return { scope: "admin" };
  if (tokenMatches(token, API_TOKEN)) return { scope: "client" };
  if (!pool) return null;
  try {
    const result = await pool.query("select id, scope, rate_limit from api_tokens where token_hash = $1 and revoked = false", [hashToken(token)]);
    const row = result.rows[0] as { id: string; scope: string; rate_limit: number | null } | undefined;
    if (!row) return null;
    void pool.query("update api_tokens set last_used_at = now() where id = $1", [row.id]).catch(() => {});
    return { scope: row.scope === "admin" ? "admin" : "client", id: row.id, rateLimit: row.rate_limit ?? undefined };
  } catch {
    return null;
  }
}

const API_RATE_CLIENT = Number(process.env.API_RATE_CLIENT ?? 300);
const API_RATE_ADMIN = Number(process.env.API_RATE_ADMIN ?? 1200);
const rateHits = new Map<string, { count: number; reset: number }>();

function overRate(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = rateHits.get(key);
  if (!bucket || bucket.reset < now) {
    rateHits.set(key, { count: 1, reset: now + windowMs });
    if (rateHits.size > 5000) {
      for (const [k, v] of rateHits) if (v.reset < now) rateHits.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

/** 来源地址：官网线索的限流、以及只留摘要不留明文 IP 的线索记录都用它。 */
function requestIp(req: IncomingMessage): string {
  // The last X-Forwarded-For hop was written by the trusted edge (Caddy); the first one is caller-controlled.
  return forwardedClientIp(req.headers, String(req.socket.remoteAddress ?? ""));
}

function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return "scrypt$" + salt.toString("base64url") + "$" + hash.toString("base64url");
}

function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltPart, hashPart] = stored.split("$");
  if (scheme !== "scrypt" || !saltPart || !hashPart) return false;
  const expected = Buffer.from(hashPart, "base64url");
  const actual = scryptSync(password, Buffer.from(saltPart, "base64url"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** CORS for the account/auth pages only: the four sibling origins, derived from the one site-domain setting.
 * No wildcard and no fixed localhost port: the response carries credentials. */
const AUTH_CORS_ORIGINS = new Set(["cloud", "pay", "admin", "api", "accounts"].map((sub) => siteUrl(sub)));
function allowedOrigin(origin: string | undefined): string {
  if (!origin) return "";
  return AUTH_CORS_ORIGINS.has(origin.replace(/\/+$/, "")) ? origin : "";
}

/** Public market calls: the storefront's own origin (and local previews) may read and write the counts. */
const PUBLIC_MARKET_ORIGIN = /^https:\/\/market\.mengbot\.com\.cn$|^http:\/\/(?:127\.0\.0\.1|localhost):\d{2,5}$/;
const publicHits = new Map<string, { count: number; reset: number }>();
/** A budget per address for the token-less routes; the process is one container, so memory is the right store. */
let marketRetentionTimer: NodeJS.Timeout | null = null;
let entitlementAuditTimer: NodeJS.Timeout | null = null;
let lastEntitlementAudit: AuditReport | null = null;
function overPublicMarketRate(ip: string, limit = 240, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = publicHits.get(ip);
  if (!entry || now >= entry.reset) {
    if (publicHits.size > 10_000) publicHits.clear();
    publicHits.set(ip, { count: 1, reset: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

/** The team directory as the storefront publishes it, fetched here so clients read one API host; the market site
 * still owns the file. Cached briefly, and kept when a refresh fails. */
let teamsCatalogCache: { at: number; value: unknown } | null = null;
/** The desktop contract's entitlement, derived from this account's paid subscription orders. */
async function desktopEntitlementFor(userId: string, email: string, merchant = "") {
  if (!pool) return desktopEntitlement([]);
  // 商户维度：传了 merchant 就只看这个商户的订阅；不传只看 MengBot 自营（merchant 为空）。
  const result = await pool.query(
    "select sku, price_fen, paid_at, refunded_fen from orders where kind = 'subscription' and status = 'paid' and coalesce(merchant,'') = $3 and (user_id = $1 or lower(email) = lower($2))",
    [userId, email, merchant || ""],
  );
  return desktopEntitlement(result.rows.map((row: { sku: string; price_fen: number; paid_at: string | null; refunded_fen: number }) => ({
    sku: row.sku,
    priceFen: Number(row.price_fen),
    paidAt: row.paid_at,
    refundedFen: Number(row.refunded_fen ?? 0),
  })));
}

/**
 * 商户套餐到期提醒：7/3/1 天前给商户负责人发一封邮件，同一天只发一次（kv 去重）。
 * 没配邮件时整体 no-op，绝不阻塞别的东西。
 */
async function remindMerchantRenewals(): Promise<number> {
  if (!pool || !settings.notify.email.enabled) return 0;
  const rows = await pool.query("select id, name, owner_email from merchants where status = 'active'");
  let sent = 0;
  for (const row of rows.rows as Array<{ id: string; name: string; owner_email: string }>) {
    const paid = await pool.query(
      "select sku, price_fen, paid_at, refunded_fen from orders where kind='subscription' and status='paid' and coalesce(merchant,'') = $1",
      [row.id],
    );
    const orders = (paid.rows as Array<{ sku: string; price_fen: number; paid_at: string | Date; refunded_fen: number }>).map((o) => ({
      sku: o.sku, priceFen: Number(o.price_fen), paidAt: o.paid_at, refundedFen: Number(o.refunded_fen ?? 0),
    }));
    const sub = currentSubscription(orders);
    if (!sub) continue;
    const days = sub.daysLeft;
    if (![7, 3, 1].includes(days)) continue;
    const marker = "merchant-renewal:" + row.id + ":" + days + ":" + new Date().toISOString().slice(0, 10);
    const seen = await loadKv<{ at: string }>(pool, marker);
    if (seen) continue;
    try {
      await sendMailTo(
        settings.notify.email,
        row.owner_email,
        "【MengBot】商户套餐 " + days + " 天后到期：" + row.name,
        [
          "商户：" + row.name + "（" + row.id + "）",
          "当前套餐：" + sub.name + "（" + sub.sku + "）",
          "到期时间：" + new Date(sub.activeUntil).toLocaleString("zh-CN", { hour12: false }),
          "剩余天数：" + days,
          "",
          "续费地址：https://pay.mengbot.com.cn/subscribe?merchant=" + encodeURIComponent(row.id),
          "到期后权益会降为 free，第三方接口会读到 plan=free。",
        ].join("\n"),
      );
      await saveKv(pool, marker, { at: new Date().toISOString() });
      sent += 1;
    } catch (error) {
      console.warn("[merchant-renewal] notify failed:", error instanceof Error ? error.message : String(error));
    }
  }
  return sent;
}

/** 权益变更通知器：未配置 MEMORY_WEBHOOK_URL/SECRET 时整体 no-op。 */
const entitlementNotifier = createEntitlementNotifier({
  url: process.env.MEMORY_WEBHOOK_URL?.trim() || undefined,
  secret: process.env.MEMORY_WEBHOOK_SECRET?.trim() || undefined,
});

/**
 * 权益变更通知：fire-and-forget，绝不阻塞或回滚支付。
 * 事件 id 由「订单 + 事件」派生，重复 markPaid 天然幂等；只有订阅订单会触发。
 */
function queueEntitlementEvent(order: PayOrder | null, event: EntitlementEventKind): void {
  if (!order || order.kind !== "subscription" || !pool) return;
  const email = (order.email ?? "").trim();
  if (!email) return;
  void (async () => {
    try {
      const entitlement = await desktopEntitlementFor("", email);
      const payload = { event, email, entitlement, sku: order.sku, id: "evt_" + order.id + "_" + event };
      // 优先按后台登记的接收方逐个投递（一家一份 secret、各自订阅事件）；
      // 表里没有配置时回落到 env 里的单一目标，保持老部署可用。
      const endpoints = await loadEnabledEndpoints(pool, oidcClientKey());
      if (!endpoints.length) {
        if (entitlementNotifier.enabled) await entitlementNotifier.notify(payload);
        return;
      }
      for (const endpoint of endpoints) {
        if (!endpoint.events.includes(event)) continue;
        const notifier = createEntitlementNotifier({ url: endpoint.url, secret: endpoint.secret });
        const result = await notifier.notify(payload);
        if (result.ok) await markWebhookDelivered(pool, endpoint.id);
        else await markWebhookFailed(pool, endpoint.id, result.error ?? "HTTP " + String(result.status ?? "?"));
      }
    } catch {
      // 通知失败不影响支付结果，也不在这里重试（模块内部已有三次）。
    }
  })();
}

async function teamsCatalog(): Promise<unknown | null> {
  const now = Date.now();
  if (teamsCatalogCache && now - teamsCatalogCache.at < 5 * 60_000) return teamsCatalogCache.value;
  try {
    const response = await fetch(`${marketPublicUrl}/files/catalog.json`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return teamsCatalogCache?.value ?? null;
    const raw = await response.text();
    if (raw.length > 512_000) return teamsCatalogCache?.value ?? null;
    const value = JSON.parse(raw);
    teamsCatalogCache = { at: now, value };
    return value;
  } catch {
    return teamsCatalogCache?.value ?? null;
  }
}

/** Every item's views, likes and installs, counted from the events table. */
async function marketCounts(): Promise<Map<string, MarketCounts>> {
  if (!pool) return new Map();
  try {
    const result = await pool.query("select type, item_id, kind, count(*)::int as n from market_events group by 1,2,3");
    return countRows(result.rows as Array<{ type: string; item_id: string; kind: string; n: number }>);
  } catch {
    return new Map();
  }
}

function authCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = allowedOrigin(req.headers.origin);
  if (origin) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "origin");
    res.setHeader("access-control-allow-credentials", "true");
    res.setHeader("access-control-allow-headers", "content-type, authorization");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  }
}

interface AccountUser { id: string; email: string; name: string; createdAt: string; lastLoginAt?: string; avatarUrl?: string }

async function maybeAlertLogin(userId: string, email: string, name: string, ip: string, userAgent: string): Promise<void> {
  if (!pool || !email || !settings?.notify?.email?.enabled) return;
  try {
    const prior = await pool.query("select 1 from user_sessions where user_id = $1 and ip = $2 and created_at > now() - interval '30 days'", [userId, ip]);
    if (prior.rowCount) return;
    const at = new Date().toLocaleString("zh-CN", { hour12: false });
    const text = (name ? name + "，" : "") + "你的 MengBot Cloud 账号在新设备登录。\n时间：" + at + "\nIP：" + (ip || "未知") + "\n设备：" + (userAgent || "未知") + "\n如非本人操作，请立即退出所有设备并修改密码。";
    await sendMailTo(settings.notify.email, email, "MengBot Cloud 新设备登录提醒", text);
  } catch { /* alert failures never block sign-in */ }
}

async function claimOrdersFor(user: AccountUser): Promise<void> {
  if (!pool) return;
  await pool.query("update orders set user_id = $1 where user_id is null and lower(email) = lower($2)", [user.id, user.email]).catch(() => {});
}

function accountView(row: { id: string; email: string; name: string; created_at: string | Date; last_login_at?: string | Date | null; avatar_url?: string | null }): AccountUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name || row.email.split("@")[0]!,
    createdAt: new Date(row.created_at).toISOString(),
    ...(row.last_login_at ? { lastLoginAt: new Date(row.last_login_at).toISOString() } : {}),
    ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}),
  };
}

async function createSession(userId: string, ip = "", userAgent = ""): Promise<string> {
  const token = "mbs_" + randomBytes(32).toString("base64url");
  await pool!.query("insert into user_sessions (id, user_id, token_hash, expires_at, ip, user_agent) values ($1,$2,$3, now() + interval '30 days', $4, $5)", ["ses_" + randomBytes(8).toString("hex"), userId, hashToken(token), ip, userAgent]);
  return token;
}

async function sessionUser(req: IncomingMessage): Promise<AccountUser | null> {
  if (!pool) return null;
  // One session, two carriers: the app and other origins send a Bearer token, the pages this API serves carry the
  // httpOnly cookie set on the same sign-in. Either reads the same user_sessions row.
  const token = bearerToken(req) ?? cookieValue(req.headers.cookie, SESSION_COOKIE);
  if (!token) return null;
  const result = await pool.query("select u.id, u.email, u.name, u.created_at, u.last_login_at, u.avatar_url from user_sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.revoked = false and s.expires_at > now() and u.disabled = false", [hashToken(token)]);
  const row = result.rows[0];
  return row ? accountView(row as never) : null;
}

function bearerToken(req: IncomingMessage): string | undefined {
  const header = String(req.headers.authorization ?? "");
  return header.startsWith("Bearer ") ? header.slice(7).trim() : undefined;
}
const PAY_INTERNAL_URL = process.env.PAY_INTERNAL_URL ?? "http://mengbot-pay:8788";
const pool = DATABASE_URL ? createPool(DATABASE_URL) : null;

const marketSubmissions = createMarketSubmissions(() => pool);
let deviceSchemaReady: Promise<void> | null = null;
function ensureDeviceSchema(): Promise<void> {
  deviceSchemaReady ??= (async () => {
    await pool!.query("create table if not exists device_codes (code_hash text primary key, user_code text unique not null, device_name text, platform text, user_id text, status text not null default 'pending', expires_at timestamptz not null, created_at timestamptz not null default now())");
    await pool!.query("create table if not exists device_tokens (token_hash text primary key, user_id text not null, device_id text not null, device_name text, expires_at timestamptz not null, created_at timestamptz not null default now(), revoked boolean not null default false)");
    await pool!.query("create index if not exists device_tokens_user on device_tokens(user_id)");
  })();
  return deviceSchemaReady;
}
const DEVICE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function deviceUserCode(): string {
  let out = "";
  for (let i = 0; i < 10; i += 1) out += DEVICE_ALPHABET[Math.floor(Math.random() * DEVICE_ALPHABET.length)];
  return out.slice(0, 5) + "-" + out.slice(5);
}
const CLOUD_PUBLIC_URL = process.env.CLOUD_PUBLIC_URL ?? siteUrl("cloud");

const MOCK = process.env.PAY_MOCK === "1";
/** 商户自助接入默认暂停：已有商户的只读订阅接口保留，但注册/领取/轮换与 /merchant 页面关闭。
 * 重新开启设 MERCHANT_SELF_SERVICE=on；管理台内部创建/审核不受影响。 */
const MERCHANT_SELF_SERVICE = String(process.env.MERCHANT_SELF_SERVICE ?? "").trim().toLowerCase() === "on";
// The mock channel lets anyone mark any order paid. It is a development switch; a production image (Docker sets
// NODE_ENV=production) must never start with it, even by accident.
if (MOCK && process.env.NODE_ENV === "production") {
  console.error("[pay] PAY_MOCK=1 is not allowed with NODE_ENV=production. Refusing to start: orders could be settled without payment.");
  process.exit(1);
}
/** The operations scripts' credential (daily-reconcile.sh / restore-verify.sh → POST /api/admin/alert). */
const alertToken = process.env.PAY_ALERT_TOKEN ?? "";
const adminPassword = process.env.PAY_ADMIN_PASSWORD ?? "";
// Fail closed: a console session is an HMAC over the role, so a missing or derived key is a forgeable console.
// There is deliberately no fallback to PAY_ADMIN_PASSWORD / PAY_ADMIN_TOKEN.
const adminSecretValue = String(process.env.PAY_ADMIN_SECRET ?? "");
const adminSecretIssue = adminSecretProblem(adminSecretValue);
if (adminSecretIssue) {
  console.error("[pay] " + adminSecretIssue + ". Refusing to start: admin sessions would be forgeable.");
  process.exit(1);
}
const adminSecret = adminSecretValue.trim();
const ADMIN_COOKIE = "pay_admin";
const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;
/** The one Cloud sign-in both /account and /cloud/desktop read: the same session the desktop token was made from. */
const SESSION_COOKIE = "mengbot_session";
const SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
/**
 * 官网在 www.mengbot.com.cn，账号在 cloud.mengbot.com.cn：会话 Cookie 默认是各子域各一份，官网认不出「已登录」。
 * 设置 MB_SESSION_COOKIE_DOMAIN=.mengbot.com.cn 后把 Cookie 提到父域，官网同源读 /api/auth/me 即可。
 * 留空 = 维持现状，官网显示未登录并给登录入口，其它功能不受影响。
 */
const SESSION_COOKIE_DOMAIN = (process.env.MB_SESSION_COOKIE_DOMAIN ?? "").trim();
function sessionCookieDomain(): string {
  if (!SESSION_COOKIE_DOMAIN) return "";
  return "; Domain=" + (SESSION_COOKIE_DOMAIN.startsWith(".") ? SESSION_COOKIE_DOMAIN : "." + SESSION_COOKIE_DOMAIN);
}

/** One-time desktop→market login tickets; memory is enough for the single pay process and they live five minutes. */
const marketHandoffs = new Map<string, { userId: string; email: string; expiresAt: number; used: boolean }>();
function sendMarketHtml(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}
function marketConsentPage(title: string, note: string, ticket: string, email = ""): string {
  const esc = (value: string) => value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
  const form = ticket ? `<form method="post" action="/api/market/desktop-login">
    <input type="hidden" name="ticket" value="${esc(ticket)}" />
    ${email ? `<p class="who">账号：${esc(email)}</p>` : ""}
    <div class="row"><button class="primary" name="decision" value="allow" type="submit">允许并继续</button>
    <button class="ghost" name="decision" value="cancel" type="submit">取消</button></div>
  </form>` : "";
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · MengBot 商城</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d10;color:#f4f4f5;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
.box{width:min(430px,calc(100vw - 32px));padding:30px;border-radius:20px;background:#18191d;border:1px solid #2c2f36}
h1{font-size:20px;margin:0 0 10px}p{color:#9a9ca3;font-size:14px;line-height:1.7;margin:0 0 18px}.who{color:#f4f4f5;font-size:13px;background:#202228;border-radius:10px;padding:10px 12px}
.row{display:flex;gap:10px}.row button{flex:1;padding:11px 14px;border-radius:11px;font-size:14px;font-weight:600;border:0;cursor:pointer}
.primary{background:linear-gradient(135deg,#ff9a62,#ff6a3d);color:#1b0e07}.ghost{background:#26282e;color:#f4f4f5}
</style><div class="box"><h1>${esc(title)}</h1><p>${esc(note)}</p>${form}</div></html>`;
}
const contact = process.env.PAY_CONTACT ?? "";
const settingsFile = process.env.PAY_SETTINGS_FILE ?? "pay-settings.json";
// 官网线索与官网联系信息：有数据库时线索进 leads 表，否则落到这个文件；官网配置始终是文件（没有密钥）。
const leadFile = process.env.PAY_LEADS_FILE ?? "pay-leads.json";
// 管理台收件箱：待确认订单、新的官网线索、待审的商城投稿都落这里（有库进表，没库落文件）。
const inboxFile = process.env.PAY_INBOX_FILE ?? "pay-inbox.json";
const siteFile = process.env.PAY_SITE_FILE ?? "pay-site.json";
// 广告与官网设置分开存：改广告不该碰联系方式，两个管理台页面也各存各的。
const adFile = process.env.PAY_ADS_FILE ?? "pay-ads.json";
const marketDir = process.env.MARKET_DATA_DIR ?? "/data/market";
const marketOverridesFile = process.env.MARKET_OVERRIDES_FILE ?? "/data/market-overrides.json";
const marketRebuildCommand = process.env.MARKET_REBUILD_CMD ?? "";
/** The copy of the publish state the storefront build reads; the console refreshes it on every save.
 * It sits next to the overrides file (the writable data directory the site build also mounts), never inside
 * the read-only market data mount. */
const marketOverridesSnapshot = process.env.MARKET_OVERRIDES_SNAPSHOT ?? join(dirname(marketOverridesFile), "overrides.json");
/** Collapses a burst of console clicks into one storefront build. */
const marketSyncDelayMs = Math.max(0, Number(process.env.MARKET_SYNC_DELAY_MS ?? 1500) || 0);
/** Rollback points for the storefront: at most one per ten minutes, whatever the console traffic. */
const MARKET_SNAPSHOT_INTERVAL_MS = 10 * 60_000;
/** The storefront host reports its builds with this token, so the console can say whether the site is current. */
const marketSiteToken = process.env.MARKET_SITE_TOKEN ?? "";
const marketStatsUrl = process.env.MARKET_STATS_URL ?? "http://stats:8080/api/stats";
const adImageDir = process.env.AD_IMAGE_DIR ?? "/market-site/uploads/ads";
const marketPublicUrl = (process.env.MARKET_PUBLIC_URL ?? "https://market.mengbot.com.cn").replace(/\/+$/, "");
/** The unified API's public address: resource manifests point clients back here. */
const publicApiUrl = (process.env.PUBLIC_API_URL ?? "https://apikey.mengbot.com.cn").replace(/\/+$/, "");
const marketSiteDir = process.env.MARKET_SITE_DIR ?? "/market-site";
const marketHistoryDir = process.env.MARKET_HISTORY_DIR ?? "/market-site/.history";

function snapshotMarket(): void {
  try {
    const cn = join(marketSiteDir, "cn");
    const globalDir = join(marketSiteDir, "global");
    if (!existsSync(cn)) return;
    // A save burst now auto-publishes, so snapshots are throttled: five rollback points an hour are enough, and
    // copying the whole site on every click would cost more than the rollback is worth.
    const newest = existsSync(marketHistoryDir)
      ? readdirSync(marketHistoryDir).filter((name) => /^\d+$/.test(name)).sort().pop()
      : undefined;
    if (newest && Date.now() - Number(newest) < MARKET_SNAPSHOT_INTERVAL_MS) return;
    const id = String(Date.now());
    const target = join(marketHistoryDir, id);
    mkdirSync(target, { recursive: true });
    cpSync(cn, join(target, "cn"), { recursive: true });
    if (existsSync(globalDir)) cpSync(globalDir, join(target, "global"), { recursive: true });
    const ids = readdirSync(marketHistoryDir).filter((name) => /^\d+$/.test(name)).sort();
    for (const old of ids.slice(0, Math.max(0, ids.length - 5))) rmSync(join(marketHistoryDir, old), { recursive: true, force: true });
  } catch (error) {
    console.warn("market snapshot failed: " + String(error));
  }
}

function listReleases() {
  if (!existsSync(marketHistoryDir)) return [];
  return readdirSync(marketHistoryDir)
    .filter((name) => /^\d+$/.test(name))
    .sort((left, right) => Number(right) - Number(left))
    .slice(0, 5)
    .map((id) => ({ id, at: new Date(Number(id)).toISOString() }));
}

function rollbackMarket(id: string): boolean {
  if (!/^\d+$/.test(id)) return false;
  const source = join(marketHistoryDir, id);
  if (!existsSync(join(source, "cn"))) return false;
  for (const part of ["cn", "global"]) {
    const target = join(marketSiteDir, part);
    if (!existsSync(join(source, part))) continue;
    mkdirSync(target, { recursive: true });
    for (const name of readdirSync(target)) rmSync(join(target, name), { recursive: true, force: true });
    cpSync(join(source, part), target, { recursive: true });
  }
  return true;
}
const keyFile = process.env.UNLOCK_KEY_FILE ?? "";
const keyPem = process.env.UNLOCK_PRIVATE_KEY ?? (keyFile ? readFileSync(keyFile, "utf8") : "");

/** The buyout tiers as the account page lists them. Built from the contract table so a new SKU needs no second edit. */
const UNLOCK_CATALOG = Object.entries(UNLOCK_SKUS).map(([sku, entry]) => ({
  sku,
  label: entry.label,
  priceFen: entry.priceFen,
  bots: entry.bots,
  apps: entry.apps,
  tasks: entry.tasks,
  devices: entry.devices,
}));

function imageSource(value: string): string {
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  if (!existsSync(value)) return "";
  const ext = extname(value).toLowerCase();
  const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
  return "data:" + mime + ";base64," + readFileSync(value).toString("base64");
}

let store: ReturnType<typeof createOrderStore>;
let settings!: PaySettings;
let marketStore!: MarketStore;
// 官网：线索（客服跟进）与联系信息（官网页脚），两者都只在这里读写。
let leadStore!: LeadStore;
let inboxStore!: InboxStore;
let siteSettings!: SiteSettings;
let adSettings!: AdSettings;
let readyPromise: Promise<void> | null = null;

async function ensureReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      if (pool) {
        await pool.query("create table if not exists api_tokens (id text primary key, name text not null, token_hash text not null unique, scope text not null default 'client', rate_limit integer, created_at timestamptz not null default now(), last_used_at timestamptz, revoked boolean not null default false)");
        await pool.query("create table if not exists api_logs (id bigserial primary key, token_id text, scope text, method text, path text, status integer, ip text, ms integer, created_at timestamptz not null default now())");
        await pool.query("create index if not exists api_logs_created_idx on api_logs (created_at desc)");
        // A fresh self-hosted install has no provisioned schema: these two are the only tables the service owns outright.
        await pool.query("create table if not exists orders (id text primary key, sku text not null, kind text not null default 'unlock', price_fen integer not null, phone text, email text, status text not null default 'new', aoid text, qr text, code text, refunded_fen integer not null default 0, test boolean not null default false, created_at timestamptz not null default now(), paid_at timestamptz, user_id text)");
        await pool.query("create table if not exists kv (key text primary key, value jsonb, updated_at timestamptz not null default now())");
        await pool.query("alter table orders add column if not exists user_id text");
        await pool.query("alter table orders add column if not exists api_token_id text");
        // The purchase page asks for a free-text note instead of a phone number: buyers already have an account
        // email, and the note is what the seller reads when matching a personal-QR payment.
        await pool.query("alter table orders add column if not exists note text");
        await pool.query("alter table users add column if not exists avatar_url text");
        await pool.query("create index if not exists orders_user_idx on orders (user_id)");
        // The storefront's interactions (views, likes, installs): the only place they are counted, for the web and the app alike.
        await pool.query("create table if not exists market_events (id bigserial primary key, type text not null, item_id text not null, kind text not null, actor text not null, client text not null default 'api', version text not null default '', at timestamptz not null default now())");
        await pool.query("create index if not exists market_events_item_idx on market_events (type, item_id)");
        // 第三方云桌面：我们只存外部 id 与状态镜像（见 docs/design/cloud/cloud-desktop-architecture.md）
        await ensureDesktopSchema(pool);
        // 订阅点数 outbox：pay 收款 → 网关梦币账本（见 server/pay/credit-fulfillment.ts）
        await ensureCreditFulfillmentSchema(pool);
        // 后台改过的云电脑设置：重启后从 kv 恢复到 process.env
        {
          const storedCloud = await loadKv<Record<string, string>>(pool, "cloud_settings").catch(() => null);
          if (storedCloud) for (const [key, value] of Object.entries(storedCloud)) if (value) process.env[key] = value;
        }
        // 团队席位：订单上记人数，另建一张「谁买了多少席」的表
        await pool.query("alter table orders add column if not exists seats integer not null default 1");
        await pool.query(`create table if not exists team_seats (
          id text primary key,
          owner_id text not null,
          owner_email text not null,
          kind text not null,
          sku text not null,
          seats integer not null,
          order_id text unique,
          status text not null default 'active',
          expires_at timestamptz,
          created_at timestamptz not null default now(),
          updated_at timestamptz not null default now()
        )`);
        await pool.query("create unique index if not exists market_events_like_once on market_events (type, item_id, actor) where kind = 'like'");
        // Counters grow without bound; keep a year of interactions and prune once a day.
        if (!marketRetentionTimer) {
          const prune = () => {
            void pool!.query("delete from market_events where at < now() - interval '365 days'").catch(() => {});
          };
          prune();
          marketRetentionTimer = setInterval(prune, 24 * 60 * 60 * 1_000);
          marketRetentionTimer.unref();
        }
        // 每日权益核对：把订单推导出的权益扫一遍，差异写日志并留给管理台查看。
        if (!entitlementAuditTimer) {
          const runAudit = () => {
            try {
              const report = auditEntitlements(store.all(), { now: Date.now() });
              lastEntitlementAudit = report;
              if (report.counts.error) console.warn("[entitlement-audit]", report.counts.error, "error /", report.counts.warn, "warn");
            } catch (error) {
              console.warn("[entitlement-audit] failed:", error instanceof Error ? error.message : String(error));
            }
          };
          // 首次执行要等 store / settings 就绪：这里只装定时器，启动完成后再补一次。
          entitlementAuditTimer = setInterval(() => {
            runAudit();
            void remindMerchantRenewals();
          }, 24 * 60 * 60 * 1_000);
          entitlementAuditTimer.unref();
          setTimeout(() => {
            runAudit();
            void remindMerchantRenewals();
          }, 30_000).unref();
        }
        // 站内弹窗（后台批量通知）的收件箱：与邮件/飞书那类推送分开存，客户端拉未读弹出来。
        await ensureInboxPopupSchema(pool);
        await pool.query("create table if not exists users (id text primary key, email text not null unique, name text not null default '', password_hash text not null, created_at timestamptz not null default now(), last_login_at timestamptz, disabled boolean not null default false)");
        await pool.query("alter table users add column if not exists disabled boolean not null default false");
        await pool.query("alter table users add column if not exists password_login_enabled boolean not null default true");
        await pool.query("alter table users add column if not exists deleted_at timestamptz");
        // 用户本人在账号页设置过密码的时间。为空表示还没在这里设置过（含历史账号和验证码
        // 自动注册的账号），账号页据此提供「设置密码」；一旦设置，改密就必须给出当前密码。
        await pool.query("alter table users add column if not exists password_set_at timestamptz");
        await pool.query("create table if not exists admin_audit (id bigserial primary key, actor text, action text, target_type text, target_id text, detail jsonb, ip text, created_at timestamptz not null default now())");
        await pool.query("alter table admin_users add column if not exists scopes text[]");
        // 商户角色绑定：merchant 角色的管理员只能看自己这个商户的订阅。
        await pool.query("alter table admin_users add column if not exists merchant_id text");
        // 订阅模板：管理台改过的板块与卡片，覆盖 subscribe-views.json 的出厂值。
        await pool.query("create table if not exists subscribe_templates (key text primary key, value jsonb not null, updated_at timestamptz not null default now())");
        const saved = await pool.query("select key, value from subscribe_templates");
        for (const row of saved.rows as Array<{ key: string; value: unknown }>) subscribeTemplates.set(row.key, row.value);
        await pool.query("alter table orders add column if not exists merchant text");
        await pool.query("create table if not exists merchant_members (id text primary key, merchant_id text not null, email text not null, role text not null default 'admin', created_at timestamptz not null default now(), unique (merchant_id, email))");
        await pool.query("create table if not exists merchants (id text primary key, name text not null, owner_email text not null, client_id text, plan_sku text, status text not null default 'active', created_at timestamptz not null default now())");
        await pool.query("alter table merchants add column if not exists key_hash text");
        await pool.query("alter table merchants add column if not exists key_prefix text");
        await pool.query("alter table merchants add column if not exists kind text not null default 'business'");
        await pool.query("create table if not exists admin_role_templates (id text primary key, name text not null unique, scopes text[] not null default '{}', write_scopes text[] not null default '{}', created_at timestamptz not null default now())");
        await pool.query("alter table admin_users add column if not exists must_change_password boolean not null default false");
        await pool.query("create table if not exists admin_users (id text primary key, email text not null unique, password_hash text not null, role text not null default 'support', disabled boolean not null default false, created_at timestamptz not null default now(), last_login_at timestamptz)");
        const builtinEmail = String(process.env.PAY_BUILTIN_SUPER_EMAIL ?? "").trim().toLowerCase();
        const builtinPassword = String(process.env.PAY_BUILTIN_SUPER_PASSWORD ?? "");
        if (builtinEmail && builtinPassword.length >= 8) {
          const builtinHash = hashPassword(builtinPassword);
          const hasUser = await pool.query("select 1 from users where email = $1", [builtinEmail]);
          if (!hasUser.rowCount) {
            await pool.query("insert into users (id, email, name, password_hash, password_set_at) values ($1,$2,$3,$4, now())", ["usr_builtin_super", builtinEmail, "MengBot 超级管理员", builtinHash]);
          }
          const hasAdmin = await pool.query("select 1 from admin_users where email = $1", [builtinEmail]);
          if (!hasAdmin.rowCount) {
            await pool.query("insert into admin_users (id, email, password_hash, role) values ($1,$2,$3,'super_admin')", ["adm_builtin_super", builtinEmail, builtinHash]);
          }
        }

        // 库级硬约束：007 只可能有一个账号持有。
        await pool.query("create unique index if not exists admin_users_single_007 on admin_users (role) where role = 'system_007'");
        // Bumping this column revokes every signed-in session of that admin on the next request.
        await pool.query("alter table admin_users add column if not exists session_version integer not null default 0");
        // Optional bootstrap: PAY_ADMIN_EMAIL + PAY_ADMIN_PASSWORD get a super-admin row on first boot.
        const seedEmail = String(process.env.PAY_ADMIN_EMAIL ?? "").trim().toLowerCase();
        if (seedEmail && adminPassword) {
          await pool.query("insert into admin_users (id, email, password_hash, role) values ($1,$2,$3,'super_admin') on conflict (email) do nothing", ["adm_" + randomBytes(8).toString("hex"), seedEmail, hashPassword(adminPassword)]);
        }
        // 007：全局唯一的最高角色，只在运维显式提供邮箱与口令时引导创建。仓库里没有默认账号，也没有默认口令；
        // 首次登录仍要求改密（门禁会拦下除改密/退出外的所有控制台请求）。
        const bossEmail = String(process.env.PAY_007_EMAIL ?? "").trim().toLowerCase();
        const bossPassword = String(process.env.PAY_007_PASSWORD ?? "");
        const bossExists = await pool.query("select 1 from admin_users where role = $1", [SYSTEM_007_ROLE]);
        if (!bossExists.rowCount) {
          if (!bossEmail || bossPassword.length < 8) {
            console.warn("[pay] system_007 not seeded: set PAY_007_EMAIL and PAY_007_PASSWORD (at least 8 chars) to create it");
          } else {
            const takenByUser = await pool.query("select id from users where lower(email) = lower($1)", [bossEmail]);
            const takenByAdmin = await pool.query("select role from admin_users where lower(email) = lower($1)", [bossEmail]);
            const ownerId = String((takenByUser.rows[0] as { id?: string } | undefined)?.id ?? "");
            if ((ownerId && ownerId !== "usr_builtin_007") || takenByAdmin.rowCount) {
              console.warn("[pay] system_007 not seeded: " + bossEmail + " already belongs to another account or admin");
            } else {
              const bossHash = hashPassword(bossPassword);
              await pool.query(
                "insert into users (id, email, name, password_hash, password_set_at) values ('usr_builtin_007',$1,'007',$2, now()) on conflict (email) do update set password_hash = excluded.password_hash, password_set_at = now()",
                [bossEmail, bossHash],
              );
              await pool.query(
                "insert into admin_users (id, email, password_hash, role, must_change_password) values ('adm_builtin_007',$1,$2,$3,true)",
                [bossEmail, bossHash, SYSTEM_007_ROLE],
              );
            }
          }
        }
        // Retire the pre-0.1.287 bootstrap password if a 007 row still accepts it. This is a detection string
        // only: it can never be used to sign in. No env password => disable the account instead of keeping a
        // credential the whole repository knows.
        //
        // The owner may pin that bootstrap password back on purpose (PAY_007_ALLOW_LEGACY_DEFAULT=1). Without the
        // escape hatch this block would disable the account again on the first restart, right after the password
        // was set by hand.
        if (process.env.PAY_007_ALLOW_LEGACY_DEFAULT !== "1") {
          const retired007 = await pool.query("select id, email, password_hash, disabled from admin_users where role = $1", [SYSTEM_007_ROLE]);
          const bossRow = retired007.rows[0] as { id: string; email: string; password_hash: string; disabled: boolean } | undefined;
          if (bossRow) {
            const bossUser = (await pool.query("select id, password_hash from users where lower(email) = lower($1)", [bossRow.email])).rows[0] as
              | { id: string; password_hash: string }
              | undefined;
            const knownDefault = verifyPassword("Work.123", bossRow.password_hash) || (bossUser ? verifyPassword("Work.123", bossUser.password_hash) : false);
            if (knownDefault) {
              const preferred = String(process.env.PAY_007_PASSWORD ?? "");
              if (preferred.length >= 8) {
                const hash = hashPassword(preferred);
                await pool.query("update users set password_hash = $2, password_set_at = now() where lower(email) = lower($1)", [bossRow.email, hash]);
                await pool.query("update admin_users set password_hash = $2, must_change_password = true, disabled = false, session_version = session_version + 1 where id = $1", [bossRow.id, hash]);
                console.warn("[pay] retired the legacy 007 default password; PAY_007_PASSWORD is now in effect");
              } else {
                const unusable = hashPassword(randomBytes(24).toString("base64url"));
                await pool.query("update users set password_hash = $2 where lower(email) = lower($1)", [bossRow.email, unusable]);
                await pool.query("update admin_users set password_hash = $2, disabled = true, session_version = session_version + 1 where id = $1", [bossRow.id, unusable]);
                console.warn("[pay] disabled the legacy 007 account: it still used the retired default password. Set PAY_007_PASSWORD (>=8 chars) and restart to restore it");
              }
            }
          }
        }
        await pool.query("create table if not exists email_codes (email text primary key, code_hash text not null, expires_at timestamptz not null, attempts integer not null default 0, created_at timestamptz not null default now())");
        await pool.query("create table if not exists user_sessions (id text primary key, user_id text not null references users(id) on delete cascade, token_hash text not null unique, created_at timestamptz not null default now(), expires_at timestamptz not null, revoked boolean not null default false)");
        await pool.query("alter table user_sessions add column if not exists ip text");
        await pool.query("alter table user_sessions add column if not exists user_agent text");
        store = (await createPgOrderStore(pool)) as unknown as ReturnType<typeof createOrderStore>;
        settings = (await loadKv<PaySettings>(pool, "settings")) ?? loadSettings(settingsFile, process.env);
        marketStore = (await loadKv<MarketStore>(pool, "market_overrides")) ?? loadOverrides(marketOverridesFile);
        leadStore = createLeadStore({ file: leadFile, pool });
        inboxStore = createPgInboxStore(pool);
        siteSettings = loadSiteSettings(siteFile);
        adSettings = loadAdSettings(adFile);
        // Keep the database copy of the catalog and the files it points at in step with this build. A failure here
        // must not take the API down: the JSON files below it are still served.
        try {
          await ensureMarketStorageSchema(pool);
          await syncMarketStorage(pool, marketDir);
        } catch (error) {
          console.error("market storage sync failed", error);
        }
      } else {
        store = createOrderStore(ORDER_FILE);
        settings = loadSettings(settingsFile, process.env);
        marketStore = loadOverrides(marketOverridesFile);
        leadStore = createLeadStore({ file: leadFile });
        inboxStore = createFileInboxStore(inboxFile);
        siteSettings = loadSiteSettings(siteFile);
        adSettings = loadAdSettings(adFile);
      }
    })();
  }
  return readyPromise;
}

async function flushOrders(): Promise<void> {
  const flush = (store as { flush?: () => Promise<void> | void }).flush;
  if (flush) await flush();
}

/** 文本入库前归一：NFC、去控制字符；已损坏的替换符不写进告警与账本。 */
function cleanText(value: string, max = 60): string {
  // 控制符（C0 与 DEL）换成空格；C1 段保持原样，匹配范围与旧字符类完全一致。
  const text = String(value ?? "").normalize("NFC").replace(/[\p{Cc}]/gu, (ch) => (ch.charCodeAt(0) <= 0x7f ? " " : ch)).trim();
  return (text.includes("\uFFFD") ? "编码异常" : text).slice(0, max);
}

/** 客户端真实 IP：优先 X-Forwarded-For 第一跳，退到 X-Real-IP。 */
function clientIpOf(req: IncomingMessage): string {
  const ip = forwardedClientIp(req.headers, String(req.socket.remoteAddress ?? ""));
  if (!ip || ip === "unknown") return "";
  return /^(10\.|127\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(ip) ? ip + "（内网）" : ip;
}

/** 敏感动作告警：走同一套通知渠道，失败只记日志。 */
function opsAlert(title: string, lines: string[], req?: IncomingMessage): void {
  const ip = req ? clientIpOf(req) : "";
  const text = ["【MengBot 告警】" + title, ...lines, ip ? "来源 IP：" + ip : "", "时间：" + new Date().toLocaleString("zh-CN", { hour12: false })].filter(Boolean).join("\n");
  void sendNotifyText(settings, text).catch((error) => console.error("[alert] 推送失败：" + String(error)));
}

async function persistSettings(): Promise<void> {
  if (pool) await saveKv(pool, "settings", settings);
  else saveSettings(settingsFile, settings);
}

/**
 * Save the market publish state, then hand it to the storefront.
 * A self-hosted run without Postgres keeps the same state in the overrides file the API reloads on boot.
 */
async function persistMarket(options: { publish?: boolean } = {}): Promise<void> {
  if (pool) await saveKv(pool, "market_overrides", marketStore);
  else saveOverrides(marketOverridesFile, marketStore);
  // A published or hidden item changes the team directory the clients read; do not wait out the cache.
  teamsCatalogCache = null;
  if (options.publish === false) return;
  marketStore.publishAt = new Date().toISOString();
  scheduleSiteSync();
}

let siteSyncTimer: NodeJS.Timeout | null = null;
/** One build at a time, in order: two clicks in a row must not produce two overlapping builds. */
let siteSyncQueue: Promise<RebuildResult | null> = Promise.resolve(null);

/** The console changed something the storefront shows; build the site once the clicking stops. */
function scheduleSiteSync(): void {
  if (siteSyncTimer) clearTimeout(siteSyncTimer);
  siteSyncTimer = setTimeout(() => {
    siteSyncTimer = null;
    void publishMarketSite("publish-state").catch((error) => console.error("market site publish failed", error));
  }, marketSyncDelayMs);
  siteSyncTimer.unref?.();
}

/**
 * Publish the saved publish state to market.mengbot.com.cn.
 * The snapshot always lands first: even with no rebuild command configured, the API and the next manual build
 * read the same hidden/featured choices. With a command, the build is handed the snapshot through the environment.
 */
function publishMarketSite(reason: string): Promise<RebuildResult | null> {
  const next = siteSyncQueue.then(() => runSiteSync(reason), () => runSiteSync(reason));
  siteSyncQueue = next.catch(() => null);
  return next;
}

async function runSiteSync(reason: string): Promise<RebuildResult> {
  // Deployment-controlled only: the console used to be able to replace this string and the build runs through a
  // shell with the container's environment in scope (market/ops write ⇒ container RCE + secret reads).
  const command = marketRebuildCommand;
  const snapshot = writeOverridesSnapshot(marketOverridesSnapshot, marketStore, reason);
  const at = new Date().toISOString();
  if (!command) {
    const output = snapshot.ok
      ? "状态已保存。未配置 MARKET_REBUILD_CMD：站点仍是上一版，请在能构建站点的主机上发布一次（deploy/market-rebuild.sh）"
      : "状态已保存，但发布状态快照写入失败：" + (snapshot.error ?? "");
    marketStore.site = { at, ok: false, reason, output, published: false, snapshot: snapshot.ok ? snapshot.file : "" };
    await persistMarket({ publish: false });
    return { ok: false, output, at };
  }
  snapshotMarket();
  const result = await rebuildMarket(command, undefined, snapshot.ok ? { MARKET_OVERRIDES_FILE: snapshot.file, MARKET_PUBLISH_REASON: reason } : { MARKET_PUBLISH_REASON: reason });
  lastRebuild = result;
  marketStore.lastRebuild = result;
  marketStore.history = [result, ...(marketStore.history ?? [])].slice(0, 5);
  marketStore.site = { at: result.at, ok: result.ok, reason, output: result.output.slice(0, 2000), published: result.ok, snapshot: snapshot.ok ? snapshot.file : "" };
  await persistMarket({ publish: false });
  return result;
}
const marketCache = new Map<MarketType, { items: MarketItem[]; at: number }>();
let lastRebuild: RebuildResult | null = null;

function marketItems(type: MarketType): MarketItem[] {
  const cached = marketCache.get(type);
  if (cached && Date.now() - cached.at < 60_000) return cached.items;
  const items = loadMarketItems(marketDir, type);
  marketCache.set(type, { items, at: Date.now() });
  return items;
}

function addedItems(type: MarketType): MarketItem[] {
  return (marketStore.added ?? []).filter((item) => item.type === type).map((item) => ({
    id: item.id, title: item.title, summary: item.summary, category: item.category, tags: item.tags, author: item.author ?? "MengBot",
    // 上架日期必须跟着条目走：没有它，客户端拿到的新条目 version 为空，既显示不出日期，也没法按「最新」排序。
    ...(item.published ? { published: item.published } : {}),
    ...(item.extra ? { extra: item.extra } : {}),
  }));
}

function allMarketItems(type: MarketType): MarketItem[] {
  return [...marketItems(type), ...addedItems(type)];
}

function marketKey(type: MarketType, id: string): string {
  return type + ":" + id;
}

function marketAds(): { note?: string; slots: MarketAd[] } {
  return marketStore.ads ?? loadJson<{ note?: string; slots: MarketAd[] }>(marketDir, "ads.json") ?? { slots: [] };
}

function suffixFromDataUrl(dataUrl: string): string {
  if (dataUrl.startsWith("data:image/png")) return "png";
  if (dataUrl.startsWith("data:image/webp")) return "webp";
  if (dataUrl.startsWith("data:image/gif")) return "gif";
  return "jpg";
}

function removeAdImages(id: string): void {
  if (!existsSync(adImageDir)) return;
  for (const name of readdirSync(adImageDir)) {
    if (name.startsWith(id + ".")) rmSync(join(adImageDir, name), { force: true });
  }
}

function marketDownloads(): MarketDownloads {
  return marketStore.downloads ?? loadJson<MarketDownloads>(marketDir, "downloads.json") ?? {
    releasePage: "", official: "", mirrorBase: "", platforms: [],
  };
}

function itemView(item: MarketItem, state: { hidden?: boolean; featured?: boolean; title?: string; summary?: string; tags?: string[]; version?: string }) {
  return {
    ...item,
    title: state.title ?? item.title,
    summary: state.summary ?? item.summary,
    tags: state.tags ?? item.tags,
    version: state.version ?? "",
    hidden: Boolean(state.hidden),
    featured: Boolean(state.featured),
  };
}

function qrData(kind: "wechat" | "alipay"): string {
  return imageSource(kind === "wechat" ? settings.payment.qrWechat : settings.payment.qrAlipay);
}

function channelMode(): "xorpay" | "manual" | "cmb" | "none" {
  if (settings.payment.channel === "xorpay" && settings.payment.xorpayAid && settings.payment.xorpaySecret) return "xorpay";
  if (settings.payment.channel === "cmb") return "cmb";
  if (qrData("wechat") || qrData("alipay") || MOCK) return "manual";
  return "none";
}

const skuNames: Record<string, string> = {
  "extend-v1": "MengBot 扩展解锁",
  "plus-lifetime": "MengBot 进阶永久",
  "supreme-lifetime": "MengBot 至尊永久",
};

const buyPage = readFileSync(join(here, "buy.html"), "utf8");
const subscribePage = readFileSync(join(here, "subscribe.html"), "utf8");
const merchantHtml = readFileSync(join(here, "merchant.html"), "utf8");
// 订阅页的通用模板：视图与卡片文案都在 JSON 里，改配置不改代码。
interface PeriodPlans { half?: string[]; year?: string[] }
interface MerchantView {
  title: string; subtitle?: string; hint: string; plans: string[]; icon?: string;
  cardSet?: string; theme?: string; unlocks?: string[];
  brandName?: string; brandLine?: string; includedTitle?: string; included?: string[];
  periodPlans?: PeriodPlans;
}
interface PlanCard {
  name: string; badge?: string; cta: string; fine: string; desc: string; features: string[];
  /** 卡片图标：emoji 或图片 URL（http/data: 开头按图片渲染）。 */
  icon?: string;
  /** 划线原价（元）；有值且高于现价时，卡片展示折扣。 */
  originalPrice?: number;
}
/** 订阅模板：文件是出厂默认值，管理台改过的版本存 subscribe_templates 表并覆盖它。 */
const subscribeViewsFile = JSON.parse(readFileSync(join(here, "subscribe-views.json"), "utf8")) as Record<string, unknown>;
type SubscribeViews = typeof subscribeViewsFile & {
  views: Record<string, { title: string; subtitle?: string; hint: string; plans: string[]; unlocks?: string[]; theme?: string; periodPlans?: PeriodPlans; icon?: string }>;
  cards: Record<string, PlanCard>;
  cardSets?: Record<string, Record<string, PlanCard>>;
  merchantViews?: Record<string, MerchantView>;
};
let subscribeTemplates = new Map<string, unknown>();
function subscribeViewsNow(): SubscribeViews {
  // 深拷贝：覆盖写在 merged 上，绝不能改到 subscribeViewsFile（那是出厂文件的内存镜像，
  // 一旦被改，「恢复出厂」删掉覆盖记录也回不去）。
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? {}));
  const merged = {
    ...subscribeViewsFile,
    views: { ...(subscribeViewsFile.views as object) },
    cards: { ...(subscribeViewsFile.cards as object) },
    cardSets: clone(subscribeViewsFile.cardSets),
    merchantViews: clone(subscribeViewsFile.merchantViews),
  } as unknown as SubscribeViews;
  for (const [key, value] of subscribeTemplates) {
    if (key.startsWith("views.")) merged.views[key.slice(6)] = value as SubscribeViews["views"][string];
    else if (key === "cards") merged.cards = value as SubscribeViews["cards"];
    else if (key.startsWith("cardSets.")) {
      merged.cardSets = merged.cardSets ?? {};
      merged.cardSets[key.slice(9)] = value as Record<string, PlanCard>;
    }
    else if (key.startsWith("merchantViews.")) {
      merged.merchantViews = merged.merchantViews ?? {};
      merged.merchantViews[key.slice(14)] = value as MerchantView;
    }
  }
  return merged;
}
export const subscribeViews = JSON.parse(readFileSync(join(here, "subscribe-views.json"), "utf8")) as {
  views: Record<string, { title: string; subtitle?: string; hint: string; plans: string[]; unlocks?: string[]; theme?: string; periodPlans?: PeriodPlans }>;
  cards: Record<string, PlanCard>;
  cardSets?: Record<string, Record<string, PlanCard>>;
  /** 按商户覆盖视图：同一个模板，memory-eternal 展示记忆会员而不是机器人托管。 */
  merchantViews?: Record<string, MerchantView>;
  periods?: Record<string, { label: string; note: string }>;
};
const merchantPage = () => withBrandIcon(merchantHtml, brandIconDataUrl());
const appIcon = readFileSync(join(here, "icon.png"));
const marketAdminJs = readFileSync(join(here, "market-admin.js"));
const apiAdminJs = readFileSync(join(here, "api-admin.js"));
const usersAdminJs = readFileSync(join(here, "users-admin.js"));
const siteAdminJs = readFileSync(join(here, "site-admin.js"));
// The brand icon goes in as a data URI: these pages used to draw /icon.png, which on the Cloud host fell through to
// the static web shell and came back as HTML, so the mark never showed (see brand-icon.ts).
const brandIcon = brandIconDataUrl();
const accountPage = withBrandIcon(readFileSync(join(here, "account.html"), "utf8"), brandIcon);
const pricingPage = withBrandIcon(readFileSync(join(here, "pricing.html"), "utf8"), brandIcon);
const registerPage = withBrandIcon(readFileSync(join(here, "register.html"), "utf8"), brandIcon);
const devicePage = withBrandIcon(readFileSync(join(here, "device.html"), "utf8"), brandIcon);
const adminPage = readFileSync(join(here, "admin.html"), "utf8");

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit = 64 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("body too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function adminSessionOf(req: IncomingMessage): AdminSession | null {
  // Only the signed console cookie authenticates an admin. A static header token is deliberately not accepted:
  // it cannot be revoked, carries no role, and every proxy in front of this service used to pass it through.
  return verifySession(cookieValue(req.headers.cookie, ADMIN_COOKIE), adminSecret);
}

interface AdminActor { id: string; email: string; role: string; legacy: boolean; scopes?: string[] | null; writeScopes?: string[] | null; merchantId?: string | null; mustChangePassword: boolean }
const adminActors = new WeakMap<IncomingMessage, AdminActor>();

/** Signature, then the database row: a disabled admin or a bumped session_version ends the session immediately. */
async function resolveAdminActor(req: IncomingMessage): Promise<AdminActor | null> {
  const session = adminSessionOf(req);
  if (!session) return null;
  if (!session.sub) {
    // The emergency env-password path has no admin_users row, so there is no stored flag to enforce.
    const actor: AdminActor = { id: "", email: session.email, role: session.role, legacy: true, mustChangePassword: false };
    adminActors.set(req, actor);
    return actor;
  }
  if (!pool) return null;
  const found = await pool.query("select id, email, role, disabled, session_version, scopes, merchant_id, must_change_password from admin_users where id = $1", [session.sub]);
  const row = found.rows[0] as { id: string; email: string; role: string; disabled: boolean; session_version: number; scopes: string[] | null; merchant_id: string | null; must_change_password: boolean } | undefined;
  if (!row || row.disabled || Number(row.session_version) !== Number(session.version)) return null;
  const actor: AdminActor = {
    id: row.id, email: row.email, role: row.role, legacy: false, scopes: row.scopes ?? null,
    merchantId: row.merchant_id ?? null, mustChangePassword: row.must_change_password === true,
  };
  // 角色模板：role 以 tpl_ 开头时，权限来自 admin_role_templates，而不是代码里的内置策略。
  if (row.role.startsWith("tpl_")) {
    const tpl = (await pool.query("select scopes, write_scopes from admin_role_templates where id = $1", [row.role])).rows[0] as
      | { scopes: string[]; write_scopes: string[] }
      | undefined;
    if (!tpl) return null;
    actor.scopes = tpl.scopes ?? [];
    actor.writeScopes = tpl.write_scopes ?? [];
  }
  adminActors.set(req, actor);
  return actor;
}

function adminActor(req: IncomingMessage): AdminActor | null {
  return adminActors.get(req) ?? null;
}

function adminAuthorized(req: IncomingMessage): boolean {
  return Boolean(adminSessionOf(req));
}

/** 管理端市场投稿接口：人工管理员会话，或 mba_/UNIFIED_API_ADMIN_TOKEN 机器人管理员令牌。
 * 只给投稿审核这几个端点用，不扩大到整个 /api/admin。 */
async function adminOrBot(req: IncomingMessage): Promise<boolean> {
  if (adminAuthorized(req)) return true;
  const api = await apiAuth(req);
  return api?.scope === "admin";
}

/** 二次确认：验证当前登录管理员自己的密码（用于查看密钥这类敏感操作）。 */
async function verifyCurrentAdminPassword(req: IncomingMessage, password: string): Promise<boolean> {
  const actor = adminActor(req);
  if (!actor || !password) return false;
  if (actor.legacy) return tokenMatches(password, adminPassword ?? "");
  if (!pool) return false;
  const row = (await pool.query("select password_hash, disabled from admin_users where id = $1", [actor.id]))
    .rows[0] as { password_hash?: string; disabled?: boolean } | undefined;
  if (!row || row.disabled || !row.password_hash) return false;
  return verifyPassword(password, String(row.password_hash));
}

/** 加密外部厂商 client_secret 的主密钥：独立变量优先，回落到 admin secret。 */
const oidcClientKey = (): string => {
  // Never fall back to a public literal: these secrets are encrypted at rest, and a known key would make the
  // ciphertext readable to anyone with a database dump. adminSecret is mandatory for the server to start.
  const key = process.env.OIDC_CLIENT_SECRET_KEY || process.env.OIDC_ADMIN_SECRET || adminSecret;
  if (!key) throw new Error("OIDC_CLIENT_SECRET_KEY is required to encrypt OIDC client secrets");
  return key;
};

function auditAdmin(req: IncomingMessage, action: string, targetType: string, targetId: string, detail: unknown = {}): void {
  if (!pool) return;
  const actor = adminActor(req);
  const label = actor ? actor.email || (actor.legacy ? "env-super" : actor.id) : "admin";
  const ip = requestIp(req);
  void pool.query("insert into admin_audit (actor, action, target_type, target_id, detail, ip) values ($1,$2,$3,$4,$5,$6)", [label, action, targetType, targetId, JSON.stringify({ ...(detail as object), actorId: actor?.id ?? null }), ip]).catch(() => {});
}

function setAdminCookie(res: ServerResponse, value: string, maxAgeSeconds: number): void {
  const secure = PUBLIC_URL.startsWith("https") ? "; Secure" : "";
  // Lax, not Strict: the Cloud sign-in comes back from accounts.mengbot.com.cn as a top-level GET, and a Strict
  // cookie is not sent on a cross-site navigation — the console then reads no session and bounces to the login page
  // again, so a signed-in admin can never get past it. Lax still keeps the cookie off cross-site POSTs.
  res.setHeader("set-cookie", ADMIN_COOKIE + "=" + encodeURIComponent(value) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAgeSeconds + secure);
}

/** The Cloud sign-in's cookie: Lax so the return trip from checkout (a top-level GET) keeps it, httpOnly so no page can read it. */
/**
 * 没有 pay 会话的客户端（桌面端）：用 Cloud 的访问令牌自证身份。
 * 令牌只交给颁发方核验（issuer 的 /me），本地不解析、不缓存内容；同一令牌 60 秒内复用结果。
 */
const bearerSeen = new Map<string, { at: number; id: string | null }>();
async function bearerCloudUser(req: IncomingMessage): Promise<{ id: string; email: string } | null> {
  const header = String(req.headers.authorization ?? "");
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token || !pool) return null;
  const hit = bearerSeen.get(token);
  const nowMs = Date.now();
  if (hit && nowMs - hit.at < 60_000) {
    if (!hit.id) return null;
    const row = (await pool.query("select id, email from users where id = $1", [hit.id])).rows[0] as { id: string; email: string } | undefined;
    return row ?? null;
  }
  const issuer = (process.env.OIDC_ISSUER || "https://accounts.mengbot.com.cn").replace(/\/+$/, "");
  let email = "";
  try {
    const me = await fetch(issuer + "/me", { headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(8_000) });
    if (me.ok) email = String(((await me.json()) as { email?: string }).email ?? "").trim().toLowerCase();
  } catch {
    return null;
  }
  const found = email ? await pool.query("select id, email from users where lower(email) = $1 and disabled = false", [email]) : { rows: [] };
  const row = (found.rows[0] ?? null) as { id: string; email: string } | null;
  if (bearerSeen.size > 512) bearerSeen.clear();
  bearerSeen.set(token, { at: nowMs, id: row?.id ?? null });
  return row;
}

/** 登录后允许回跳的站点：只认自家域名，其余一律丢掉（否则就是一个开放重定向）。 */
const RETURN_HOSTS = ["mengbot.com.cn", "www.mengbot.com.cn", "market.mengbot.com.cn", "prompt.mengbot.com.cn", "pay.mengbot.com.cn",
  // The ICP-filing domain stays allowed: a person on the old domain must still be returned.
  "mengbot.com.cn", "www.mengbot.com.cn", "mengbot.com.cn", "www.mengbot.com.cn", "market.mengbot.com.cn", "market.mengbot.com.cn", "prompt.mengbot.com.cn", "prompt.mengbot.com.cn", "pay.mengbot.com.cn", "pay.mengbot.com.cn", "admin.mengbot.com.cn", "admin.mengbot.com.cn", "cloud.mengbot.com.cn"];
function allowedReturnUrl(raw: string | null): string {
  const value = String(raw ?? "").trim().slice(0, 500);
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return "";
    const host = parsed.hostname.toLowerCase();
    if (!RETURN_HOSTS.some((allowed) => host === allowed || host.endsWith("." + allowed))) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

/** 登录后的站内回跳：只接受单斜杠路径，挡住 //evil.com 这种协议相对地址。 */
function localNext(raw: string | null, fallback: string): string {
  const value = String(raw ?? "").trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("\n")) return fallback;
  return value;
}

function setSessionCookie(res: ServerResponse, token: string): void {
  const secure = PUBLIC_URL.startsWith("https") ? "; Secure" : "";
  res.setHeader("set-cookie", SESSION_COOKIE + "=" + encodeURIComponent(token) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + SESSION_COOKIE_MAX_AGE + secure + sessionCookieDomain());
}

function clearSessionCookie(res: ServerResponse): void {
  const secure = PUBLIC_URL.startsWith("https") ? "; Secure" : "";
  res.setHeader("set-cookie", SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + secure + sessionCookieDomain());
}

function newOrderId(): string {
  // The id appears in links and logs and is used by the buyer's page, so keep a wide random part: the old 3
  // bytes left only 24 bits to guess once the creation second was known.
  return "MB" + Date.now().toString(36).toUpperCase() + randomBytes(8).toString("hex").toUpperCase();
}

async function qrImageData(text: string): Promise<string> {
  const qrcode = (await import("qrcode")).default;
  return await qrcode.toDataURL(text, { margin: 2, width: 320 });
}

type OrderView = PayOrder & { qrImage?: string; expiresIn?: number; remark?: string; qrWechat?: string; qrAlipay?: string };

// 订单来源归因见 ./order-source.ts（note 里的 source:<token>）。

async function createOrder(sku: string, channel: PayChannel, kind: "unlock" | "subscription" | "addon" | "seat" | "credit", phone: string, email: string, note = "", userId = "", merchant = "", source = "", seats = 1, apiTokenId = ""): Promise<{ order?: OrderView; error?: string }> {
  // 订阅看 SUBSCRIPTION_PLANS，云电脑加购看 CLOUD_ADDON_SKUS，其余是买断码
  const plan = kind === "subscription" ? SUBSCRIPTION_PLANS[sku] : undefined;
  const addon = kind === "addon" ? CLOUD_ADDON_SKUS[sku] : undefined;
  const seat = kind === "seat" ? TEAM_SEAT_SKUS[sku] : undefined;
  const pack = kind === "credit" ? CREDIT_PACKS[sku] : undefined;
  const seatCount = seat ? Math.max(seat.minSeats, Math.min(500, Math.trunc(seats) || seat.minSeats)) : 1;
  // 自定义金额的点数包：credit-x<分>，例如 credit-x3000 = ¥30。给 apikey 的「自定义充值」用。
  const customCredit = kind === "credit" && !pack ? /^credit-x(\d{1,6})$/.exec(sku) : null;
  const customFen = customCredit ? Number(customCredit[1]) : 0;
  if (customCredit && (!Number.isInteger(customFen) || customFen < 100 || customFen > 500000)) {
    return { error: "自定义金额需在 ¥1–¥5000 之间" };
  }
  const priceFen = plan ? plan.priceFen : addon ? addon.priceFen : seat ? seat.perSeatFen * seatCount : pack ? pack.priceFen : customFen || SKU_PRICES_FEN[sku];
  if (!priceFen) return { error: "未知档位" };
  if (kind === "unlock" && !keyPem) return { error: "服务端缺少解锁私钥（UNLOCK_KEY_FILE）" };
  const id = newOrderId();
  // The owner is part of the row from the first write: an order that exists for even a moment without its account
  // is an order the admin list can show as nobody's.
  // 旧 note 里已经带了 source:（API 接入方自己写的），先从备注里认出来，再统一归一成最终来源词。
  const attributed = noteWithSource(note, orderSourceToken(source || declaredSource(note), kind, merchant));
  const order = store.create({ id, sku, priceFen, kind, phone, email, note: attributed, userId: userId || undefined, apiTokenId: apiTokenId || undefined, merchant: merchant || undefined, seats: seatCount });
  // 收件箱只放标题与一句提示（金额 + 渠道），联系人、备注这些原样内容留在订单页点开看。
  void inboxStore.add(normalizeInboxDraft({
    kind: "order",
    title: id + " · " + sku,
    body: (channelMode() === "manual" ? "待确认" : "新订单") + " · " + (priceFen / 100).toFixed(2) + " 元" + (merchant ? " · 商户" : ""),
    target: { page: "orders", focus: id },
  })).catch(() => {});
  if (pool && !order.userId && email) {
    // API clients pass a contact instead of a session; attribute the order as soon as that email has an account.
    void pool.query("update orders set user_id = (select id from users where lower(email) = lower($1)) where id = $2 and user_id is null", [email, id]).catch(() => {});
  }
  if (channelMode() === "cmb") {
    try {
      const created = await createCmbOrder(settings.payment.cmb, {
        name: plan?.name ?? skuNames[sku] ?? sku,
        priceFen,
        orderId: id,
        notifyUrl: PUBLIC_URL + "/api/notify/cmb",
      });
      store.update(id, { qr: created.qr });
      const latest = store.get(id)!;
      return { order: { ...latest, qrImage: await qrImageData(created.qr) } };
    } catch (error) {
      store.update(id, { status: "expired" });
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
  if (channelMode() === "manual") {
    return { order: { ...order, remark: id.slice(-6), qrWechat: qrData("wechat"), qrAlipay: qrData("alipay") } };
  }
  const activeAid = settings.payment.xorpayAid;
  const activeSecret = settings.payment.xorpaySecret;
  if (channelMode() === "none" || !activeAid || !activeSecret || !PUBLIC_URL) {
    store.update(id, { status: "expired" });
    return { error: "支付服务未配置：设置 PAY_QR_WECHAT/PAY_QR_ALIPAY（手动收款）或 XPAY_AID/XPAY_SECRET（自动）" };
  }
  const cfg: XorPayConfig = { aid: activeAid, secret: activeSecret, notifyUrl: PUBLIC_URL + "/api/notify/xorpay" };
  try {
    const created = await createNativeOrder(cfg, { name: plan?.name ?? skuNames[sku] ?? sku, price: priceLabelFen(priceFen), orderId: id, payType: channel });
    store.update(id, { aoid: created.aoid, qr: created.qr });
    const latest = store.get(id)!;
    return { order: { ...latest, qrImage: await qrImageData(created.qr), expiresIn: created.expiresIn } };
  } catch (error) {
    store.update(id, { status: "expired" });
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

async function proxyAdmin(req: IncomingMessage, res: ServerResponse, pathAndQuery: string): Promise<void> {
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req, 8 * 1024 * 1024);
  const headers: Record<string, string> = {};
  // Machine credentials never cross the proxy hop: each service checks its own callers.
  const notForwarded = new Set(["host", "content-length", "x-admin-token", "x-alert-token"]);
  for (const [key, value] of Object.entries(req.headers)) {
    if (value && !notForwarded.has(key)) headers[key] = Array.isArray(value) ? value.join(", ") : String(value);
  }
  if (req.headers.cookie) headers.cookie = req.headers.cookie;
  const response = await fetch(PAY_INTERNAL_URL + pathAndQuery, { method: req.method, headers, body, redirect: "manual" });
  const out: Record<string, string> = {};
  response.headers.forEach((value, key) => { out[key] = value; });
  res.writeHead(response.status, out);
  res.end(Buffer.from(await response.arrayBuffer()));
}

let oidcProvider: any = null;
let oidcLoading: Promise<any> | null = null;
async function getOidc() {
  if (!pool) return null;
  if (oidcProvider) return oidcProvider;
  oidcLoading ??= createOidc({
    pool,
    adminSecret: process.env.OIDC_ADMIN_SECRET || adminSecret,
    cookieKeys: (process.env.OIDC_COOKIE_KEYS || adminSecret).split(","),
    clientSecretKey: oidcClientKey(),
  }).then((provider) => (oidcProvider = provider)).catch((error) => {
    console.error("[oidc] init failed", error);
    oidcLoading = null;
    return null;
  });
  return oidcLoading;
}

/** 后台改完客户端后调用：丢掉缓存，下次请求按最新的表重建 provider（无需重启容器）。 */
function resetOidcProvider(): void {
  oidcProvider = null;
  oidcLoading = null;
}

/** 记录客户端最近使用时间，5 分钟节流，够看板用又不写爆库。 */
const oidcClientTouched = new Map<string, number>();
function touchOidcClient(clientId: string | undefined): void {
  if (!clientId || !pool) return;
  const now = Date.now();
  if (now - (oidcClientTouched.get(clientId) ?? 0) < 5 * 60_000) return;
  oidcClientTouched.set(clientId, now);
  void pool
    .query("update oidc_clients set last_used_at = now() where client_id = $1", [clientId])
    .catch(() => {});
}

/* ---------------- 第三方云桌面：开通副作用 + 定时对账 ---------------- */

/**
 * 订阅点数：按实付 40% 写 outbox，由后台重试送到网关账本。
 * 不在支付回调里同步 POST：网关抖动不能影响支付结果，发点失败也不能回滚已收款订单。
 */
async function enqueuePlanCredits(order: PayOrder | null): Promise<void> {
  if (!pool || !order || order.kind !== "subscription") return;
  const plan = SUBSCRIPTION_PLANS[order.sku];
  if (!plan) return;
  const points = planCreditsForPlan(plan, order.priceFen);
  if (!points) return;
  try {
    await ensureReady();
    if (!pool) return;
    const queued = await enqueuePlanCreditFulfillment(pool, order);
    if (queued.status === "pending_identity") {
      console.warn("[credits] 发点待补身份：" + order.id + "（" + (queued.error ?? "") + "）");
    }
    // 不等定时器：支付成功后马上送一笔，用户几乎立刻能在网关看到余额。
    void runCreditFulfillmentPass();
  } catch (error) {
    console.error("[credits] outbox 写入失败：" + (error instanceof Error ? error.message : String(error)));
  }
}

/** 点数加量包：同样写 outbox，由后台送到网关；expires_at=null，永不过期。 */
async function enqueueCreditPack(order: PayOrder | null): Promise<void> {
  if (!pool || !order || order.kind !== "credit") return;
  try {
    await ensureReady();
    if (!pool) return;
    const queued = await enqueueCreditPackFulfillment(pool, order);
    if (queued.status === "pending_identity") {
      console.warn("[credits] 点数包待补身份：" + order.id + "（" + (queued.error ?? "") + "）");
    }
    void runCreditFulfillmentPass();
  } catch (error) {
    console.error("[credits] 点数包 outbox 写入失败：" + (error instanceof Error ? error.message : String(error)));
  }
}

/** 跑一轮 outbox；未配置 CREDITS_GRANT_URL/SECRET 时不动，留在 pending，绝不错发到生产。 */
async function runCreditFulfillmentPass(): Promise<void> {
  if (!pool) return;
  const baseUrl = String(process.env.CREDITS_GRANT_URL ?? "").trim();
  const secret = String(process.env.CREDITS_GRANT_SECRET ?? "").trim();
  if (!baseUrl || !secret) return;
  try {
    await ensureReady();
    if (!pool) return;
    const r = await processCreditFulfillments(pool, { baseUrl, secret, limit: 50 });
    if (r.sent || r.retried || r.failed || r.pendingIdentity) {
      console.log("[credits] 发点 " + JSON.stringify(r));
    }
  } catch (error) {
    console.error("[credits] 发点重试失败：" + (error instanceof Error ? error.message : String(error)));
  }
}

const cloudDesktopEnv = desktopEnv();
const cloudDesktopProvider = providerFor(cloudDesktopEnv);

/**
 * 支付成功后的副作用：订阅档含云桌面就向 provider 开一台。
 * fire-and-forget —— provider 慢或挂掉都不能影响支付结果；失败落 failed，交给对账任务重试。
 */
function afterOrderPaid(order: PayOrder | null): void {
  if (!pool || !order) return;

  // 1) 云电脑加购（kind=addon）：一次性买 30 天，直接开一台
  const addon = order.kind === "addon" ? CLOUD_ADDON_SKUS[order.sku] : undefined;
  if (addon) {
    const addonEmail = String(order.email ?? "").trim().toLowerCase();
    const addonUser = String(order.userId ?? "");
    if (!addonEmail || !addonUser) return;
    void (async () => {
      try {
        await ensureReady();
        if (!pool) return;
        const expiresAt = new Date(Date.now() + addon.days * 24 * 60 * 60 * 1000);
        const created = await provisionDesktop(pool, cloudDesktopProvider, {
          userId: addonUser, email: addonEmail, orderId: order.id, planSku: order.sku, expiresAt, maxPerUser: cloudDesktopEnv.maxPerUser,
        });
        if (created?.status === "pending_manual") {
          opsAlert("云电脑待人工开通", ["账号：" + addonEmail, "档位：" + order.sku, "订单：" + order.id, "到厂商控制台开通后，在后台「云电脑」页点「标记已开通」。"]);
        }
      } catch (error) {
        console.error("[cloud-desktop] 加购开通失败：" + (error instanceof Error ? error.message : String(error)));
      }
    })();
    return;
  }

  // 2) 团队席位（kind=seat）：记谁买了多少席、到期时间
  const seatSku = order.kind === "seat" ? TEAM_SEAT_SKUS[order.sku] : undefined;
  if (seatSku) {
    const seatEmail = String(order.email ?? "").trim().toLowerCase();
    const seatOwner = String(order.userId ?? "");
    if (!seatEmail || !seatOwner) return;
    void (async () => {
      try {
        await ensureReady();
        if (!pool) return;
        const seats = Math.max(seatSku.minSeats, Number(order.seats ?? seatSku.minSeats));
        const expiresAt = new Date(Date.now() + seatSku.days * 24 * 60 * 60 * 1000);
        await pool.query(
          "insert into team_seats (id, owner_id, owner_email, kind, sku, seats, order_id, expires_at) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (order_id) do update set seats = excluded.seats, expires_at = excluded.expires_at, updated_at = now()",
          ["ts_" + order.id.toLowerCase(), seatOwner, seatEmail, seatSku.kind, order.sku, seats, order.id, expiresAt],
        );
      } catch (error) {
        console.error("[team-seats] 记录失败：" + (error instanceof Error ? error.message : String(error)));
      }
    })();
    return;
  }

  // 3) 点数加量包（kind=credit）：走同一条 outbox 送网关，永不过期
  if (order.kind === "credit") {
    void enqueueCreditPack(order);
    return;
  }

  // 4) 订阅（kind=subscription）：点数按实付写 outbox；云电脑不随订阅赠送，只有 kind=addon 才开
  if (order.kind !== "subscription") return;
  void enqueuePlanCredits(order);
}

/** 每分钟：重试失败、同步开通中（新实例约 1 分钟就绪）、到期停用、超期回收。进程退出即停（unref）。 */
const cloudDesktopTimer = setInterval(() => {
  void (async () => {
    if (!pool) return;
    try {
      await ensureReady();
      if (!pool) return;
      const stats = await reconcileDesktops(pool, cloudDesktopProvider, cloudDesktopEnv);
      if (stats.retried || stats.refreshed || stats.suspended || stats.released) {
        console.log("[cloud-desktop] 对账 " + JSON.stringify(stats));
      }
    } catch (error) {
      console.error("[cloud-desktop] 对账失败：" + (error instanceof Error ? error.message : String(error)));
    }
  })();
}, 60_000);
if (typeof cloudDesktopTimer.unref === "function") cloudDesktopTimer.unref();

/** 每分钟跑一轮发点 outbox；启动 10 秒后再补一轮（上次进程退出时未送出的）。 */
const creditFulfillmentTimer = setInterval(() => { void runCreditFulfillmentPass(); }, 60_000);
if (typeof creditFulfillmentTimer.unref === "function") creditFulfillmentTimer.unref();
const creditFulfillmentKickoff = setTimeout(() => { void runCreditFulfillmentPass(); }, 10_000);
if (typeof creditFulfillmentKickoff.unref === "function") creditFulfillmentKickoff.unref();

const deviceReady = new Map<string, { code: string; at: number }>();
const DEVICE_READY_MS = 3 * 60_000;

function devicePreparePage(state: string): string {
  return "<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>正在准备登录 · MengBot</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d10;color:#f4f4f5;font-family:system-ui,sans-serif}.box{text-align:center;padding:32px}.spinner{width:30px;height:30px;border:3px solid #33363d;border-top-color:#ff8a55;border-radius:50%;margin:0 auto 18px;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}h1{font-size:20px;margin:0 0 8px}p{color:#9a9ca3;font-size:13px;line-height:1.7;margin:0}a{display:inline-block;margin-top:18px;color:#ff9a62;text-decoration:none}</style><div class=\"box\"><div class=\"spinner\"></div><h1>正在准备登录</h1><p>正在连接 MengBot Cloud，请稍候…</p><a href=\"mengbot://cloud\">返回 MengBot</a></div><script>var state=" + JSON.stringify(state) + ";var tries=0;function tick(){tries++;if(tries>120){document.querySelector('p').textContent='登录准备超时，请回到 MengBot 重试。';return;}fetch('/device-ready?state='+encodeURIComponent(state),{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){if(d&&d.user_code){location.replace('/device?user_code='+encodeURIComponent(d.user_code));}else{setTimeout(tick,300);}}).catch(function(){setTimeout(tick,600);});}setTimeout(tick,80);</script></html>";
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  // The operations scripts' machine credential is checked before the console gate: it is not a role and must
  // never reach any other /api/admin route. Everything else under /api/admin keeps the cookie + Casbin gate.
  const proxiedRequest = ["x-forwarded-for", "x-forwarded-proto", "x-forwarded-host", "x-real-ip", "forwarded"]
    .some((name) => req.headers[name] !== undefined);
  const alertAuth = alertRequestAllowed({
    method: req.method ?? "GET",
    path: url.pathname,
    token: typeof req.headers["x-alert-token"] === "string" ? req.headers["x-alert-token"] : undefined,
    proxied: proxiedRequest,
  }, alertToken);
  // SameSite=Lax does not separate sibling subdomains; every state-changing console route needs the console's own
  // Origin (or, for non-browser callers, no browser metadata at all). Machine alert calls are token-authenticated.
  const unsafeMethod = !["GET", "HEAD", "OPTIONS"].includes((req.method ?? "GET").toUpperCase());
  if (!alertAuth && unsafeMethod && url.pathname.startsWith("/api/admin/")) {
    const firstHeader = (name: string): string | undefined => {
      const value = req.headers[name];
      return Array.isArray(value) ? value[0] : value;
    };
    const csrfOk = adminCsrfAllowed({
      host: firstHeader("host"),
      forwardedProto: firstHeader("x-forwarded-proto"),
      origin: firstHeader("origin"),
      secFetchSite: firstHeader("sec-fetch-site"),
      referer: firstHeader("referer"),
    });
    if (!csrfOk) return json(res, 403, { error: "跨站管理请求被拒绝", code: "csrf_origin" });
  }
  // Bootstrap/retire credentials before any auth decision: the legacy 007 default password must be gone before the
  // first sign-in attempt can use it. The static specs do not need the stores; everything else (including /health,
  // which reports the payment mode) does. The proxy-only instance (ROLE=admin) has no local stores of its own.
  if (ROLE !== "admin" && url.pathname !== "/openapi.json" && url.pathname !== "/openapi-oidc.json") {
    try {
      await ensureReady();
    } catch (error) {
      console.error("[pay] initialisation failed", error);
      return json(res, 503, { error: "服务未就绪，请稍后重试" });
    }
  }
  // 对外契约：由 scripts/build-openapi.mjs 从 docs/openapi/*.yaml 生成并随镜像发布。
  // 外部集成方直接拉这两个地址，不再互相传文件。
  if (req.method === "GET" && (url.pathname === "/openapi.json" || url.pathname === "/openapi-oidc.json")) {
    const file = url.pathname === "/openapi.json" ? "openapi.cloud.json" : "openapi.oidc.json";
    try {
      const body = readFileSync(join(here, file));
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=300",
        "access-control-allow-origin": "*",
      });
      return res.end(body);
    } catch {
      return json(res, 503, { error: "openapi spec 未随镜像发布" });
    }
  }
  if (req.method === "GET" && url.pathname === "/device/prepare") {
    const state = String(url.searchParams.get("state") || "");
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(state)) return json(res, 400, { error: "invalid state" });
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(devicePreparePage(state));
  }
  if (req.method === "POST" && url.pathname === "/device-ready") {
    let body: { state?: string; user_code?: string };
    try {
      body = JSON.parse(await readBody(req)) as { state?: string; user_code?: string };
    } catch {
      return json(res, 400, { error: "invalid" });
    }
    const state = String(body.state || "");
    const code = String(body.user_code || "");
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(state) || !/^[A-Za-z0-9-]{4,64}$/.test(code)) return json(res, 400, { error: "invalid" });
    deviceReady.set(state, { code, at: Date.now() });
    return json(res, 200, { ok: true });
  }
  if (req.method === "GET" && url.pathname === "/device-ready") {
    const state = String(url.searchParams.get("state") || "");
    const entry = deviceReady.get(state);
    if (entry && Date.now() - entry.at < DEVICE_READY_MS) return json(res, 200, { user_code: entry.code });
    deviceReady.delete(state);
    return json(res, 200, { waiting: true });
  }
  const oidcPath = url.pathname === "/.well-known/openid-configuration" || url.pathname === "/jwks" || url.pathname === "/auth" || (url.pathname.startsWith("/auth/") && !url.pathname.startsWith("/auth/cloud/") && url.pathname !== "/auth/callback") || url.pathname === "/token" || url.pathname === "/token/introspection" || url.pathname === "/token/revocation" || url.pathname === "/me" || url.pathname === "/session/end" || url.pathname === "/device" || url.pathname.startsWith("/device/") || url.pathname === "/request" || url.pathname.startsWith("/interaction/");
  if (oidcPath) {
    const provider = await getOidc();
    if (!provider || !pool) return json(res, 503, { error: "OIDC 未配置" });
    if (req.method === "GET" && (url.pathname === "/device" || url.pathname === "/device/")) {
      const rawCode = String(url.searchParams.get("user_code") || "").trim();
      const normalized = rawCode.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      const known = normalized && pool ? await pool.query("select 1 from oidc_payloads where model='DeviceCode' and user_code=$1 and consumed_at is null and (expires_at is null or expires_at > now()) limit 1", [normalized]) : null;
      if (!normalized || !known?.rowCount) {
        res.writeHead(normalized ? 410 : 400, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>登录链接已失效</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d10;color:#f4f4f5;font-family:system-ui,sans-serif}.box{width:min(400px,calc(100vw - 32px));padding:30px;border-radius:20px;background:#18191d;border:1px solid #2c2f36;text-align:center}h1{font-size:20px;margin:0 0 8px}p{color:#9a9ca3;font-size:13px;line-height:1.7;margin:0 0 20px}a{display:inline-block;padding:11px 16px;border-radius:11px;background:linear-gradient(135deg,#ff9a62,#ff6a3d);color:#1b0e07;font-weight:700;text-decoration:none}</style><div class=\"box\"><h1>登录链接已失效</h1><p>这个设备登录链接已过期或缺少设备码。<br>请回到 MengBot 客户端，重新点击“登录”。</p><a href=\"mengbot://cloud\">返回 MengBot</a></div></html>");
        return;
      }
    }
    // 记录外部厂商客户端最近使用时间（看板用；5 分钟节流）。
    touchOidcClient(url.searchParams.get("client_id") ?? undefined);
    if (url.pathname.startsWith("/interaction/")) {
      // provider.interactionDetails throws when the interaction cookie is missing or expired (link opened in a new
      // browser, back button, or a long pause). Without this catch the whole process dies and every request 000s.
      try {
        await handleOidcInteraction(provider, req, res, pool, verifyPassword, () => sessionUser(req));
      } catch (error) {
        console.error("[oidc] interaction failed", JSON.stringify({
          message: error instanceof Error ? error.message : String(error),
          name: (error as { name?: string })?.name,
          error: (error as { error?: string })?.error,
          description: (error as { error_description?: string })?.error_description,
          status: (error as { status?: number })?.status,
          url: req.url,
          hasCookie: Boolean(req.headers.cookie),
          cookieLen: String(req.headers.cookie ?? "").length,
          bodyPreview: (req as unknown as { __preview?: string }).__preview ?? null,
          stack: String((error as { stack?: string })?.stack ?? "").split("\n").slice(0, 4).join(" | "),
        }));
        if (res.headersSent) return;
        res.writeHead(400, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(interactionExpiredPage);
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/device") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks).toString("utf8");
      const form = new URLSearchParams(body);
      const normalized = String(form.get("user_code") || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      const known = normalized && pool ? await pool.query("select 1 from oidc_payloads where model='DeviceCode' and user_code=$1 and consumed_at is null and (expires_at is null or expires_at > now()) limit 1", [normalized]) : null;
      if (!normalized || !known?.rowCount) {
        res.writeHead(normalized ? 410 : 400, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>登录链接已失效</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d10;color:#f4f4f5;font-family:system-ui,sans-serif}.box{width:min(400px,calc(100vw - 32px));padding:30px;border-radius:20px;background:#18191d;border:1px solid #2c2f36;text-align:center}h1{font-size:20px;margin:0 0 8px}p{color:#9a9ca3;font-size:13px;line-height:1.7;margin:0 0 20px}a{display:inline-block;padding:11px 16px;border-radius:11px;background:linear-gradient(135deg,#ff9a62,#ff6a3d);color:#1b0e07;font-weight:700;text-decoration:none}</style><div class=\"box\"><h1>登录链接已失效</h1><p>这个设备登录链接已过期或缺少设备码。<br>请回到 MengBot 客户端，重新点击“登录”。</p><a href=\"mengbot://cloud\">返回 MengBot</a></div></html>");
        return;
      }
      // 不再替用户点确认：没有 confirm / abort 时原样转发，让 provider 渲染我们的确认页，
      // 由人明确点一次「允许」。已登录也不例外。
      // 排障用：把原始表单挂到 req 上，转发出错时日志能带出来。
      (req as unknown as { __preview?: string }).__preview = body.slice(0, 300);
      const rewritten = Buffer.from(form.toString(), "utf8");
      const proxy = new PassThrough();
      Object.assign(proxy, {
        headers: { ...req.headers, "content-length": String(rewritten.length) },
        method: "POST",
        url: req.url,
        originalUrl: req.url,
        socket: req.socket,
        connection: req.socket,
        httpVersion: "1.1",
        complete: true,
      });
      proxy.end(rewritten);
      return provider.callback()(proxy as never, res);
    }
    return provider.callback()(req, res);
  }
  // Every console API except sign-in/sign-out is authorised here, before any handler sees it. Handlers still call
  // adminAuthorized for the session itself; this gate is the role check (Casbin: role, resource, read/write).
  const adminExempt = new Set(["/api/admin/login", "/api/admin/login-account", "/api/admin/login-session", "/api/admin/logout", "/api/admin/session", "/api/admin/password", "/api/admin/sso"]);
  if (!alertAuth && url.pathname.startsWith("/api/admin/") && !adminExempt.has(url.pathname)) {
    const actor = await resolveAdminActor(req);
    if (!actor) {
      // 机器人管理员令牌（mba_ / UNIFIED_API_ADMIN_TOKEN）只用于市场投稿审核这几个端点；
      // 它们是全权限令牌，因此在这里放行，不进入下面的角色 / 板块判断。
      const bot = await apiAuth(req);
      if (!bot || bot.scope !== "admin") return json(res, 403, { error: "没有权限" });
    } else {
    // An account still on its bootstrap password may only change it or sign out. Enforced here, not in the UI.
    if (passwordChangeRequired(actor, url.pathname)) {
      return json(res, 403, { error: "请先修改初始密码再使用控制台", code: "password_change_required" });
    }
    const permission = adminPermissionFor(req.method ?? "GET", url.pathname);
    const isTemplateRole = actor.role.startsWith("tpl_");
    if (isTemplateRole) {
      // 模板角色：读看 scopes，写看 writeScopes，两处都不经过 Casbin 的内置策略。
      const list = permission.action === "read" ? actor.scopes ?? [] : actor.writeScopes ?? [];
      if (!list.includes(permission.resource)) {
        const label = ADMIN_RESOURCE_LABELS[permission.resource] ?? permission.resource;
        return json(res, 403, { error: "当前角色模板没有「" + label + "」的" + (permission.action === "read" ? "查看" : "操作") + "权限" });
      }
    } else {
      if (!(await adminAllows(actor.role, permission.resource, permission.action))) {
        return json(res, 403, { error: "当前角色没有这个权限" });
      }
      // 板块分权：super_admin 全量；其他角色若配了 scopes，就只能进自己那几个板块。
      if (!scopeAllows(actor.role, actor.scopes, permission.resource)) {
        const label = ADMIN_RESOURCE_LABELS[permission.resource] ?? permission.resource;
        return json(res, 403, { error: "你的账号没有「" + label + "」板块的权限" });
      }
      // 商户角色：只能管自己商户的订阅；没绑商户直接拒绝（严禁越权）。
      if (actor.role === "merchant") {
        if (!actor.merchantId) return json(res, 403, { error: "这个账号还没有绑定商户，请联系超级管理员" });
        if (permission.resource !== "subscriptions") {
          return json(res, 403, { error: "商户账号只能管理自己商户的订阅" });
        }
      }
    }
    }
  }
  if (ROLE !== "admin") {
  if (url.pathname === "/api/admin/analytics/overview" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      return json(res, 200, await analyticsOverview(url.searchParams.get("range")));
    } catch (error) {
      const status = error instanceof AnalyticsError ? error.status : 502;
      return json(res, status, { error: error instanceof Error ? error.message : "统计服务不可用" });
    }
  }
  if (url.pathname === "/api/admin/audit" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 200, { audit: [] });
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
    const result = await pool.query("select id, actor, action, target_type, target_id, detail, ip, created_at from admin_audit order by id desc limit $1", [limit]);
    return json(res, 200, { audit: result.rows });
  }
  if (url.pathname === "/api/admin/users/export.csv" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 400, { error: "未启用数据库" });
    const result = await pool.query("select email, name, disabled, created_at, last_login_at from users order by created_at desc");
    const escape = (value: unknown) => '"' + String(value ?? "").replace(/"/g, '""') + '"';
    const lines = ["邮箱,昵称,状态,注册时间,最近登录"];
    for (const row of result.rows as Array<Record<string, unknown>>) {
      lines.push([row.email, row.name, row.disabled ? "已禁用" : "正常", row.created_at, row.last_login_at ?? ""].map(escape).join(","));
    }
    res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=mengbot-users.csv" });
    return res.end("\ufeff" + lines.join("\n") + "\n");
  }
  if (url.pathname === "/api/admin/users" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 200, { users: [] });
    const q = (url.searchParams.get("q") ?? "").trim();
    const result = await pool.query(
      "select u.id, u.email, u.name, u.created_at, u.last_login_at, u.disabled, (select count(*) from orders o where o.user_id = u.id or lower(o.email) = lower(u.email)) as orders, (select count(*) from device_tokens d where d.user_id = u.id and d.revoked = false and d.expires_at > now()) as devices from users u where u.deleted_at is null and ($1 = '' or u.email ilike '%'||$1||'%' or u.name ilike '%'||$1||'%') order by u.created_at desc limit 100",
      [q],
    );
    return json(res, 200, { users: result.rows });
  }
  // 批量站内弹窗：收件人分页（无限滚动用）与发送。都挂在 /api/admin/users 前缀下，
  // 用现有的 users 读写权限，不新起资源位。
  if (url.pathname === "/api/admin/users/recipients" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 200, { items: [], nextCursor: null, hasMore: false, limit: 20 });
    return json(res, 200, await listInboxRecipients(pool, {
      search: url.searchParams.get("q"),
      cursor: url.searchParams.get("cursor"),
      pageSize: url.searchParams.get("pageSize"),
    }));
  }
  if (url.pathname === "/api/admin/users/notices" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 400, { error: "未启用数据库" });
    let noticeBody: { ids?: unknown; title?: unknown; body?: unknown };
    try {
      noticeBody = JSON.parse(await readBody(req, 64 * 1024)) as { ids?: unknown; title?: unknown; body?: unknown };
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    const actor = await adminActor(req);
    const result = await sendInboxPopups(createPgInboxSink(pool), {
      recipientIds: noticeBody.ids,
      title: String(noticeBody.title ?? ""),
      body: String(noticeBody.body ?? ""),
      sender: actor?.email || "admin",
    });
    if (!result.ok) return json(res, 400, { error: result.error, invalid: result.invalid ?? [] });
    auditAdmin(req, "user.inbox.notice", "user", String(result.report.planned), {
      title: String(noticeBody.title ?? ""), sent: result.report.sent, failed: result.report.failed,
      truncated: result.report.truncated, ids: Array.isArray(noticeBody.ids) ? noticeBody.ids.slice(0, 20) : [],
    });
    return json(res, 200, result.report);
  }
  if (url.pathname === "/api/admin/users" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 400, { error: "未启用数据库" });
    const body = JSON.parse(await readBody(req)) as { id?: string; disabled?: boolean };
    if (!body.id) return json(res, 400, { error: "缺少用户" });
    await pool.query("update users set disabled = $2 where id = $1", [String(body.id), Boolean(body.disabled)]);
    if (body.disabled) {
      // Disabling must also end the desktop's 30-day device tokens, not only website sessions.
      await pool.query("update user_sessions set revoked = true where user_id = $1", [String(body.id)]);
      await pool.query("update device_tokens set revoked = true where user_id = $1", [String(body.id)]);
    }
    auditAdmin(req, body.disabled ? "user.disable" : "user.enable", "user", String(body.id));
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/api/admin/users" && req.method === "DELETE") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 400, { error: "未启用数据库" });
    const body = JSON.parse(await readBody(req)) as { id?: string };
    const id = String(body.id ?? "");
    if (!id) return json(res, 400, { error: "缺少用户" });
    // 注销 is a soft delete: keep orders/audit rows, hide the account, and end every live session/device token.
    await pool.query("update users set disabled = true, deleted_at = now() where id = $1", [id]);
    await pool.query("update user_sessions set revoked = true where user_id = $1", [id]);
    await pool.query("update device_tokens set revoked = true where user_id = $1", [id]);
    auditAdmin(req, "user.delete", "user", id);
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/api/admin/users/import" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 400, { error: "未启用数据库" });
    const body = JSON.parse(await readBody(req)) as { email?: string; name?: string; role?: string };
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!isEmailAddress(email)) return json(res, 400, { error: "请输入有效的邮箱" });
    const name = String(body.name ?? "").trim().slice(0, 80);
    const role = String(body.role ?? "");
    const actor = adminActor(req);
    if (!actor) return json(res, 403, { error: "没有权限" });
    if (role) {
      // This endpoint is a second door into admin_users: it must obey the same "only lower roles" rule as
      // /api/admin/admins. It used to accept any ADMIN_ROLES value, so a support account could import itself
      // as super_admin. Merchant also needs a merchant_id binding, which this endpoint does not carry.
      if (!(ADMIN_ROLES as string[]).includes(role)) return json(res, 400, { error: "角色不对" });
      if (role === "merchant") return json(res, 400, { error: "商户角色请到「管理员」页绑定商户" });
      const target = (await pool.query("select id, email, role from admin_users where lower(email)=$1", [email])).rows[0] as
        | { id: string; email: string; role: string }
        | undefined;
      if (target) {
        const takenRoles = (await pool.query("select role from admin_users")).rows.map((row) => String((row as { role: string }).role));
        const guard = guardAdminPatch(actor, target, { role }, { takenRoles });
        if (!guard.allowed) return json(res, 403, { code: guard.code, error: guard.error });
      } else {
        const grant = canAssignRole(actor, role, { takenRoles: [] });
        if (!grant.allowed) return json(res, 403, { code: grant.code, error: grant.error });
      }
    }
    const existing = await pool.query("select id from users where lower(email)=$1", [email]);
    let userId = existing.rows[0]?.id as string | undefined;
    if (!userId) {
      userId = "usr_" + randomBytes(8).toString("hex");
      // Imported external Cloud accounts sign in with OIDC; no local password is created.
      await pool.query("insert into users (id, email, name, password_hash, password_login_enabled) values ($1,$2,$3,'!',false)", [userId, email, name || email.split("@")[0]]);
    } else if (name) {
      await pool.query("update users set name=$2 where id=$1", [userId, name]);
    }
    if (role) {
      const hasAdmin = await pool.query("select id from admin_users where lower(email)=$1", [email]);
      if (hasAdmin.rowCount) {
        await pool.query("update admin_users set role=$2, disabled=false, session_version=session_version+1 where lower(email)=$1", [email, role]);
      } else {
        await pool.query("insert into admin_users (id, email, password_hash, role) values ($1,$2,'!',$3)", ["adm_" + randomBytes(8).toString("hex"), email, role]);
      }
    }
    auditAdmin(req, "user.import", "user", userId, { email, role: role || null, by: actor.email || actor.id });
    return json(res, 200, { ok: true, id: userId, email, role: role || null });
  }
  if (url.pathname === "/api/admin/roles" && req.method === "GET") {
    return json(res, 200, {
      roles: ADMIN_ROLES,
      labels: ADMIN_ROLE_LABELS,
      resources: ADMIN_RESOURCES,
      policies: await policyMatrix(),
    });
  }
  // 商户：接 MengBot 云端托管的第三方（如 memory-eternal）。商户有自己的 OIDC 客户端与套餐订单。
  if (url.pathname === "/api/admin/merchants") {
    if (!pool) return json(res, 200, { merchants: [] });
    if (req.method === "GET") {
      const status = String(url.searchParams.get("status") ?? "").trim();
      const result = status
        ? await pool.query("select id, name, owner_email, client_id, plan_sku, status, created_at from merchants where status = $1 order by created_at desc", [status])
        : await pool.query("select id, name, owner_email, client_id, plan_sku, status, created_at from merchants order by created_at desc");
      return json(res, 200, { merchants: result.rows });
    }
    if (req.method === "POST") {
      const body = JSON.parse(await readBody(req)) as { name?: string; ownerEmail?: string; planSku?: string };
      const name = String(body.name ?? "").trim().slice(0, 60);
      const ownerEmail = String(body.ownerEmail ?? "").trim().toLowerCase();
      const planSku = String(body.planSku ?? "").trim();
      if (!name) return json(res, 400, { error: "请填写商户名称" });
      if (!isEmailAddress(ownerEmail)) return json(res, 400, { error: "请填写商户负责人邮箱" });
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "merchant-" + randomBytes(4).toString("hex");
      try {
        await pool.query("insert into merchants (id, name, owner_email, plan_sku) values ($1,$2,$3,$4)", [id, name, ownerEmail, planSku || null]);
      } catch {
        return json(res, 409, { error: "商户标识已存在" });
      }
      // 商户凭据 mbo 是给商户实例服务端用的；只在创建/轮换时明文返回一次，库里存 sha256。
      const key = "mbz_" + randomBytes(24).toString("base64url");
      await pool.query("update merchants set key_hash = $2, key_prefix = $3 where id = $1", [id, hashToken(key), key.slice(0, 8)]);
      await pool.query("insert into merchant_members (id, merchant_id, email, role) values ($1,$2,$3,'admin') on conflict (merchant_id, email) do nothing", ["mm_" + randomBytes(6).toString("hex"), id, ownerEmail]);
      auditAdmin(req, "merchant.create", "merchant", id, { name, ownerEmail, planSku });
      return json(res, 200, { ok: true, id, name, ownerEmail, planSku, credential: key });
    }
  }
  // 编辑已有商户：名称、负责人、套餐与状态。商户 ID、凭据和订单不改。
  const merchantEdit = url.pathname.match(/^\/api\/admin\/merchants\/([\w-]+)$/);
  if (merchantEdit && req.method === "PUT") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    const id = merchantEdit[1]!;
    let body: { name?: string; ownerEmail?: string; planSku?: string; status?: string } = {};
    try { body = JSON.parse(await readBody(req)) as typeof body; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const name = String(body.name ?? "").trim().slice(0, 60);
    const ownerEmail = String(body.ownerEmail ?? "").trim().toLowerCase();
    const planSku = String(body.planSku ?? "").trim();
    const status = String(body.status ?? "").trim();
    if (!name) return json(res, 400, { error: "请填写商户名称" });
    if (!isEmailAddress(ownerEmail)) return json(res, 400, { error: "请填写负责人邮箱" });
    if (!["active", "pending", "disabled"].includes(status)) return json(res, 400, { error: "商户状态不合法" });
    const updated = await pool.query(
      "update merchants set name = $2, owner_email = $3, plan_sku = $4, status = $5 where id = $1 returning id, name, owner_email, plan_sku, status",
      [id, name, ownerEmail, planSku || null, status],
    );
    if (!updated.rowCount) return json(res, 404, { error: "商户不存在" });
    // The owner is the merchant's admin member; keep the membership in step without touching other members.
    await pool.query("update merchant_members set email = $2 where merchant_id = $1 and role = 'admin'", [id, ownerEmail]).catch(() => {});
    auditAdmin(req, "merchant.update", "merchant", id, { name, ownerEmail, planSku, status });
    return json(res, 200, { ok: true, merchant: updated.rows[0] });
  }
  // 人工审核自助商户：通过后写成员（OIDC 才开始给 claims），商户本人再到 /merchant 领取一次凭据。
  const merchantReview = url.pathname.match(/^\/api\/admin\/merchants\/([\w-]+)\/review$/);
  if (merchantReview && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    let body: { decision?: string } = {};
    try { body = JSON.parse(await readBody(req)) as { decision?: string }; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const decision = body.decision === "approved" ? "approved" : body.decision === "rejected" ? "rejected" : "";
    if (!decision) return json(res, 400, { error: "decision 只能是 approved / rejected" });
    const id = merchantReview[1]!;
    const decided = await pool.query(
      "update merchants set status = $2 where id = $1 and status = 'pending' returning id, name, owner_email, plan_sku, kind",
      [id, decision === "approved" ? "active" : "rejected"],
    );
    if (!decided.rowCount) {
      const exists = await pool.query("select status from merchants where id = $1", [id]);
      return json(res, exists.rowCount ? 409 : 404, { error: exists.rowCount ? "这个商户已经审核过了" : "商户不存在" });
    }
    const merchant = decided.rows[0] as { id: string; name: string; owner_email: string; plan_sku?: string; kind?: string };
    if (decision === "approved") {
      await pool.query("insert into merchant_members (id, merchant_id, email, role) values ($1,$2,$3,'admin') on conflict (merchant_id, email) do nothing",
        ["mm_" + randomBytes(6).toString("hex"), merchant.id, merchant.owner_email]);
    }
    const owner = await pool.query("select id from users where lower(email) = lower($1) limit 1", [merchant.owner_email]);
    const ownerId = (owner.rows[0] as { id?: string } | undefined)?.id;
    if (ownerId) {
      await sendInboxPopups(createPgInboxSink(pool), {
        recipientIds: [ownerId],
        title: decision === "approved" ? "商户申请已通过" : "商户申请未通过",
        body: decision === "approved"
          ? "「" + merchant.name + "」已通过审核，请到商户页领取一次商户凭据。"
          : "「" + merchant.name + "」的申请未通过；如有疑问请联系管理员。",
        sender: "MengBot",
      }).catch(() => {});
    }
    auditAdmin(req, "merchant.review", "merchant", id, { decision, name: merchant.name, ownerEmail: merchant.owner_email });
    return json(res, 200, { ok: true, id, status: decision === "approved" ? "active" : "rejected" });
  }
  // 商户成员：决定这个邮箱在某个商户里是 admin 还是 member（OIDC 会把结果带进 id_token/userinfo）。
  if (url.pathname === "/api/admin/merchant-members") {
    if (!pool) return json(res, 200, { members: [] });
    if (req.method === "GET") {
      const merchant = String(url.searchParams.get("merchant") ?? "").trim();
      const result = merchant
        ? await pool.query("select id, merchant_id, email, role, created_at from merchant_members where merchant_id = $1 order by created_at", [merchant])
        : await pool.query("select id, merchant_id, email, role, created_at from merchant_members order by created_at desc limit 200");
      return json(res, 200, { members: result.rows });
    }
    if (req.method === "POST") {
      const body = JSON.parse(await readBody(req)) as { merchantId?: string; email?: string; role?: string };
      const merchantId = String(body.merchantId ?? "").trim();
      const email = String(body.email ?? "").trim().toLowerCase();
      const role = body.role === "member" ? "member" : "admin";
      if (!merchantId) return json(res, 400, { error: "缺少商户" });
      if (!isEmailAddress(email)) return json(res, 400, { error: "邮箱不对" });
      const exists = await pool.query("select 1 from merchants where id = $1", [merchantId]);
      if (!exists.rowCount) return json(res, 404, { error: "商户不存在" });
      await pool.query(
        "insert into merchant_members (id, merchant_id, email, role) values ($1,$2,$3,$4) on conflict (merchant_id, email) do update set role = excluded.role",
        ["mm_" + randomBytes(6).toString("hex"), merchantId, email, role],
      );
      auditAdmin(req, "merchant.member", "merchant", merchantId, { email, role });
      return json(res, 200, { ok: true, merchantId, email, role });
    }
    if (req.method === "DELETE") {
      const id = String(url.searchParams.get("id") ?? "");
      if (!id) return json(res, 400, { error: "缺少成员" });
      await pool.query("delete from merchant_members where id = $1", [id]);
      return json(res, 200, { ok: true });
    }
  }
  // 角色模板：后台自定义名称 + 可读/可写板块；分配时 role 存 tpl_ 前缀的 id。
  if (url.pathname === "/api/admin/role-templates") {
    if (!pool) return json(res, 200, { templates: [] });
    if (req.method === "GET") {
      const result = await pool.query("select id, name, scopes, write_scopes, created_at from admin_role_templates order by created_at");
      return json(res, 200, { templates: result.rows, resources: ADMIN_RESOURCES, resourceLabels: ADMIN_RESOURCE_LABELS });
    }
    if (req.method === "POST") {
      const body = JSON.parse(await readBody(req)) as { name?: string; scopes?: unknown; writeScopes?: unknown };
      const name = String(body.name ?? "").trim().slice(0, 40);
      if (!name) return json(res, 400, { error: "请填写模板名称" });
      const scopes = normalizeScopes(body.scopes) ?? [];
      const writeScopes = (normalizeScopes(body.writeScopes) ?? []).filter((resource) => scopes.includes(resource));
      if (!scopes.length) return json(res, 400, { error: "至少勾选一个可查看板块" });
      const id = "tpl_" + randomBytes(6).toString("hex");
      try {
        await pool.query("insert into admin_role_templates (id, name, scopes, write_scopes) values ($1,$2,$3,$4)", [id, name, scopes, writeScopes]);
      } catch {
        return json(res, 409, { error: "模板名称已存在" });
      }
      auditAdmin(req, "role_template.create", "role_template", id, { name, scopes, writeScopes });
      return json(res, 200, { ok: true, id, name, scopes, writeScopes });
    }
    if (req.method === "PUT") {
      const body = JSON.parse(await readBody(req)) as { id?: string; name?: string; scopes?: unknown; writeScopes?: unknown };
      const id = String(body.id ?? "");
      if (!id.startsWith("tpl_")) return json(res, 400, { error: "缺少模板" });
      const sets: string[] = [];
      const values: unknown[] = [];
      if (body.name !== undefined) {
        const name = String(body.name).trim().slice(0, 40);
        if (!name) return json(res, 400, { error: "请填写模板名称" });
        values.push(name);
        sets.push("name = $" + values.length);
      }
      if (body.scopes !== undefined) {
        const scopes = normalizeScopes(body.scopes) ?? [];
        values.push(scopes);
        sets.push("scopes = $" + values.length);
      }
      if (body.writeScopes !== undefined) {
        values.push(normalizeScopes(body.writeScopes) ?? []);
        sets.push("write_scopes = $" + values.length);
      }
      if (!sets.length) return json(res, 400, { error: "没有要改的字段" });
      values.push(id);
      const updated = await pool.query("update admin_role_templates set " + sets.join(", ") + " where id = $" + values.length + " returning id", values);
      if (!updated.rowCount) return json(res, 404, { error: "模板不存在" });
      auditAdmin(req, "role_template.update", "role_template", id, body as Record<string, unknown>);
      return json(res, 200, { ok: true });
    }
    if (req.method === "DELETE") {
      const id = String(url.searchParams.get("id") ?? "");
      if (!id.startsWith("tpl_")) return json(res, 400, { error: "缺少模板" });
      const inUse = await pool.query("select 1 from admin_users where role = $1 limit 1", [id]);
      if (inUse.rowCount) return json(res, 409, { error: "还有管理员在用这个模板，先改他们的角色" });
      const removed = await pool.query("delete from admin_role_templates where id = $1 returning id", [id]);
      if (!removed.rowCount) return json(res, 404, { error: "模板不存在" });
      auditAdmin(req, "role_template.delete", "role_template", id, {});
      return json(res, 200, { ok: true });
    }
  }
  if (url.pathname === "/api/admin/admins" && req.method === "GET") {
    const self = await adminActor(req);
    if (!pool) return json(res, 200, { admins: [], roles: ADMIN_ROLES, labels: ADMIN_ROLE_LABELS, roleOptions: self ? roleOptions(self) : [], selfId: self?.id ?? "" });
    const result = await pool.query("select id, email, role, disabled, created_at, last_login_at, scopes, merchant_id from admin_users order by created_at");
    const rows = result.rows as Array<{ id: string; email: string; role: string }>;
    // 页面按服务端的结论渲染：能做不能做、等级多少，都不在前端再判一次。
    return json(res, 200, {
      admins: rows.map((row) => ({
        ...row,
        isSelf: self ? row.id === self.id : false,
        canChangeRole: self ? canActOn(self, row, "role").allowed : false,
        canDisable: self ? canActOn(self, row, "disable").allowed : false,
        rank: adminRank(row.role),
      })),
      roles: ADMIN_ROLES,
      labels: ADMIN_ROLE_LABELS,
      roleOptions: self ? roleOptions(self) : [],
      selfId: self?.id ?? "",
      has007: countSystem007(rows.map((row) => row.role)) > 0,
      resources: ADMIN_RESOURCES,
      resourceLabels: ADMIN_RESOURCE_LABELS,
    });
  }
  if (url.pathname === "/api/admin/admins" && req.method === "POST") {
    if (!pool) return json(res, 400, { error: "账号服务未启用数据库" });
    const body = JSON.parse(await readBody(req)) as { email?: string; role?: string; scopes?: unknown; merchantId?: string };
    const email = String(body.email ?? "").trim().toLowerCase();
    const role = String(body.role ?? "");
    const scopes = normalizeScopes(body.scopes);
    const merchantId = String(body.merchantId ?? "").trim() || null;
    if (role === "merchant" && !merchantId) return json(res, 400, { error: "商户角色必须绑定一个商户" });
    if (!isEmailAddress(email)) return json(res, 400, { error: "请输入有效的邮箱" });
    if (!(ADMIN_ROLES as string[]).includes(role)) return json(res, 400, { error: "角色不对" });
    const inviter = await adminActor(req);
    if (!inviter) return json(res, 403, { error: "没有权限" });
    const grant = canAssignRole(inviter, role, { takenRoles: [] });
    if (!grant.allowed) return json(res, 403, { code: grant.code, error: grant.error });
    const cloud = await pool.query("select id from users where lower(email)=$1 and disabled=false", [email]);
    if (!cloud.rowCount) return json(res, 400, { error: "该邮箱还没有 Cloud 账号，请先让对方注册 Cloud" });
    const id = "adm_" + randomBytes(8).toString("hex");
    try {
      // No local password: this row only records the admin role; login is via Cloud OIDC.
      await pool.query("insert into admin_users (id, email, password_hash, role, scopes, merchant_id) values ($1,$2,'!',$3,$4,$5)", [id, email, role, scopes, merchantId]);
    } catch {
      return json(res, 409, { error: "这个邮箱已经是管理员" });
    }
    auditAdmin(req, "admin.create", "admin", id, { email, role, scopes });
    return json(res, 200, { ok: true, id, email, role, scopes });
  }
  if (url.pathname === "/api/admin/admins" && req.method === "PUT") {
    if (!pool) return json(res, 400, { error: "账号服务未启用数据库" });
    const body = JSON.parse(await readBody(req)) as { id?: string; role?: string; disabled?: boolean; password?: string; scopes?: unknown; merchantId?: string };
    if (!body.id) return json(res, 400, { error: "缺少管理员" });
    if (body.role !== undefined && !(ADMIN_ROLES as string[]).includes(body.role)) return json(res, 400, { error: "角色不对" });
    // 三条铁律：不能动自己、不能动同级、不能动上级；改角色与重置密码同样按等级判。
    const actor = await adminActor(req);
    if (!actor) return json(res, 403, { error: "没有权限" });
    const targetRow = (await pool.query("select id, email, role from admin_users where id = $1", [body.id])).rows[0] as { id: string; email: string; role: string } | undefined;
    if (!targetRow) return json(res, 404, { error: "管理员不存在" });
    const takenRoles = (await pool.query("select role from admin_users")).rows.map((row) => String((row as { role: string }).role));
    const guard = guardAdminPatch(
      { id: actor.id, email: actor.email, role: actor.role },
      targetRow,
      { role: body.role, disabled: typeof body.disabled === "boolean" ? body.disabled : undefined },
      { takenRoles },
    );
    if (!guard.allowed) return json(res, 403, { code: guard.code, error: guard.error });
    if (body.password !== undefined) {
      const reset = canActOn({ id: actor.id, email: actor.email, role: actor.role }, targetRow, "role");
      if (!reset.allowed) return json(res, 403, { code: reset.code, error: "不能重置这个账号的密码" });
    }
    // Any change to role, disabled or password bumps session_version, which ends that admin's live sessions.
    if (body.role !== undefined) await pool.query("update admin_users set role = $2, session_version = session_version + 1 where id = $1", [body.id, body.role]);
    if (body.merchantId !== undefined) {
      await pool.query("update admin_users set merchant_id = $2, session_version = session_version + 1 where id = $1", [body.id, String(body.merchantId).trim() || null]);
    }
    if (body.scopes !== undefined) {
      const scopes = normalizeScopes(body.scopes);
      await pool.query("update admin_users set scopes = $2, session_version = session_version + 1 where id = $1", [body.id, scopes]);
    }
    if (typeof body.disabled === "boolean") await pool.query("update admin_users set disabled = $2, session_version = session_version + 1 where id = $1", [body.id, body.disabled]);
    auditAdmin(req, body.disabled === true ? "admin.disable" : "admin.update", "admin", body.id, { role: body.role, disabled: body.disabled });
    return json(res, 200, { ok: true });
  }
  // 外部厂商 OIDC 客户端：后台增删改，多家共用一套框架，不再改代码发版。
  // Webhook 接收方：一家厂商一个端点，各自 secret 与事件订阅。
  if (url.pathname === "/api/admin/webhook-endpoints" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    return json(res, 200, { endpoints: await listWebhookEndpoints(pool) });
  }
  if (url.pathname === "/api/admin/webhook-endpoints" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    const body = JSON.parse(await readBody(req)) as { name?: string; url?: string; events?: string[] };
    const result = await createWebhookEndpoint(pool, oidcClientKey(), {
      name: String(body.name ?? ""),
      url: String(body.url ?? ""),
      events: body.events,
    });
    if (!result.ok) return json(res, 400, { error: result.error });
    auditAdmin(req, "webhook.create", "webhook", result.endpoint.id, { name: result.endpoint.name, url: result.endpoint.url });
    return json(res, 200, { ok: true, endpoint: result.endpoint, secret: result.secret });
  }
  const webhookRoute = url.pathname.match(/^\/api\/admin\/webhook-endpoints\/([A-Za-z0-9._-]+)(\/rotate|\/test)?$/);
  if (webhookRoute) {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    const endpointId = webhookRoute[1]!;
    if (webhookRoute[2] === "/test" && req.method === "POST") {
      // 接入联调用：给这个接收方发一条样例事件，对方可以立刻验证签名与解析。
      const endpoints = await loadEnabledEndpoints(pool, oidcClientKey());
      const endpoint = endpoints.find((item) => item.id === endpointId);
      if (!endpoint) return json(res, 404, { error: "接收方不存在或已停用" });
      const sample: DesktopEntitlement = {
        plan: "pro",
        tier: "pro",
        status: "active",
        expiresAt: Date.now() + 30 * 86_400_000,
        version: 1,
        revision: Date.now(),
        caps: { bots: 10, apps: 5 },
      };
      const notifier = createEntitlementNotifier({ url: endpoint.url, secret: endpoint.secret });
      const sent = await notifier.notify({
        event: "entitlement.updated",
        email: "probe@mengbot.test",
        entitlement: sample,
        id: "evt_probe_" + Date.now(),
        occurredAt: Date.now(),
      });
      if (sent.ok) await markWebhookDelivered(pool, endpoint.id);
      else await markWebhookFailed(pool, endpoint.id, sent.error ?? "HTTP " + String(sent.status ?? "?"));
      return json(res, sent.ok ? 200 : 502, { ok: sent.ok, attempts: sent.attempts, status: sent.status ?? null, error: sent.error ?? null });
    }
    if (webhookRoute[2] === "/rotate" && req.method === "POST") {
      const result = await rotateWebhookSecret(pool, oidcClientKey(), endpointId);
      if (!result.ok) return json(res, 404, { error: result.error });
      auditAdmin(req, "webhook.rotate", "webhook", endpointId, {});
      return json(res, 200, { ok: true, secret: result.secret });
    }
    if (req.method === "PATCH" || req.method === "PUT") {
      const body = JSON.parse(await readBody(req)) as { name?: string; url?: string; events?: string[]; enabled?: boolean };
      const result = await updateWebhookEndpoint(pool, endpointId, body);
      if (!result.ok) return json(res, 400, { error: result.error });
      auditAdmin(req, "webhook.update", "webhook", endpointId, body);
      return json(res, 200, { ok: true });
    }
    if (req.method === "DELETE") {
      const removed = await deleteWebhookEndpoint(pool, endpointId);
      if (!removed) return json(res, 404, { error: "接收方不存在" });
      auditAdmin(req, "webhook.delete", "webhook", endpointId, {});
      return json(res, 200, { ok: true });
    }
  }
  if (url.pathname === "/api/admin/oidc-clients/reload" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    resetOidcProvider();
    auditAdmin(req, "oidc_client.reload", "oidc_client", "all", {});
    return json(res, 200, { ok: true, reloadedAt: Date.now() });
  }
  if (url.pathname === "/api/admin/oidc-clients" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    return json(res, 200, { clients: await listOidcClients(pool) });
  }
  if (url.pathname === "/api/admin/oidc-clients" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    const body = JSON.parse(await readBody(req)) as { name?: string; redirectUris?: string[]; scopes?: string[] };
    const result = await createOidcClient(pool, oidcClientKey(), {
      name: String(body.name ?? ""),
      redirectUris: body.redirectUris ?? [],
      scopes: body.scopes,
    });
    if (!result.ok) return json(res, 400, { error: result.error });
    auditAdmin(req, "oidc_client.create", "oidc_client", result.client.clientId, {
      name: result.client.name,
      redirectUris: result.client.redirectUris,
    });
    return json(res, 200, { ok: true, client: result.client });
  }
  const oidcClientRoute = url.pathname.match(/^\/api\/admin\/oidc-clients\/([A-Za-z0-9._-]+)(\/rotate|\/reveal)?$/);
  if (oidcClientRoute) {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    const clientId = oidcClientRoute[1]!;
    if (oidcClientRoute[2] === "/reveal" && req.method === "POST") {
      const body = JSON.parse(await readBody(req)) as { password?: string };
      if (!(await verifyCurrentAdminPassword(req, String(body.password ?? "")))) {
        return json(res, 401, { error: "管理员密码不正确" });
      }
      const result = await revealOidcClientSecret(pool, oidcClientKey(), clientId);
      if (!result.ok) return json(res, 404, { error: result.error });
      auditAdmin(req, "oidc_client.reveal", "oidc_client", clientId, {});
      return json(res, 200, { ok: true, clientSecret: result.secret });
    }
    if (oidcClientRoute[2] === "/rotate" && req.method === "POST") {
      const result = await rotateOidcClientSecret(pool, oidcClientKey(), clientId);
      if (!result.ok) return json(res, 404, { error: result.error });
      auditAdmin(req, "oidc_client.rotate", "oidc_client", clientId, {});
      return json(res, 200, { ok: true, clientSecret: result.clientSecret });
    }
    if (req.method === "PATCH" || req.method === "PUT") {
      const body = JSON.parse(await readBody(req)) as { name?: string; redirectUris?: string[]; scopes?: string[]; enabled?: boolean };
      const result = await updateOidcClient(pool, clientId, body);
      if (!result.ok) return json(res, 400, { error: result.error });
      auditAdmin(req, "oidc_client.update", "oidc_client", clientId, body);
      return json(res, 200, { ok: true });
    }
    if (req.method === "DELETE") {
      const removed = await deleteOidcClient(pool, clientId);
      if (!removed) return json(res, 404, { error: "客户端不存在" });
      auditAdmin(req, "oidc_client.delete", "oidc_client", clientId, {});
      return json(res, 200, { ok: true });
    }
  }
  if (url.pathname === "/api/admin/api-tokens" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 200, { tokens: [] });
    const result = await pool.query("select id, name, scope, rate_limit, created_at, last_used_at, revoked from api_tokens order by created_at desc");
    return json(res, 200, { tokens: result.rows });
  }
  if (url.pathname === "/api/admin/api-tokens" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 400, { error: "未启用数据库" });
    const body = JSON.parse(await readBody(req)) as { name?: string; scope?: string; rateLimit?: number };
    const name = String(body.name ?? "").trim();
    if (!name) return json(res, 400, { error: "请填写名称" });
    const scope: ApiScope = body.scope === "admin" ? "admin" : "client";
    const rateLimit = Number(body.rateLimit ?? 0);
    const limitValue = Number.isInteger(rateLimit) && rateLimit > 0 ? rateLimit : null;
    const token = (scope === "admin" ? "mba_" : "mbt_") + randomBytes(24).toString("base64url");
    const id = "tok_" + randomBytes(8).toString("hex");
    await pool.query("insert into api_tokens (id, name, token_hash, scope, rate_limit) values ($1,$2,$3,$4,$5)", [id, name, hashToken(token), scope, limitValue]);
    auditAdmin(req, "api_token.create", "api_token", id, { name, scope, rateLimit: limitValue });
    return json(res, 200, { ok: true, id, name, scope, token });
  }
  if (url.pathname === "/api/admin/api-logs" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 200, { logs: [] });
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
    const result = await pool.query("select id, token_id, scope, method, path, status, ip, ms, created_at from api_logs order by id desc limit $1", [limit]);
    return json(res, 200, { logs: result.rows });
  }
  if (url.pathname === "/api/admin/api-tokens" && req.method === "DELETE") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const id = url.searchParams.get("id") ?? "";
    if (!pool) return json(res, 400, { error: "未启用数据库" });
    await pool.query("update api_tokens set revoked = true where id = $1", [id]);
    return json(res, 200, { ok: true });
  }
  }
  // ── 官网 ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 官网是静态站（apps/www），服务端只给它两份东西：公开读的客服联系方式与公告、公开写的咨询线索。
  // 公开写这一路必须自己防护：蜜罐、按 IP 与联系方式的限流、只存 IP 摘要；带会话 Cookie 时把账号绑上，
  // 客服在后台就能看到「这是注册用户」，后续业务也顺着 user_id 接得上。
  if (req.method === "GET" && url.pathname === "/api/public/site") {
    await ensureReady();
    if (overRate("site-view:" + requestIp(req), 120, 60_000)) return json(res, 429, { error: "请求过于频繁，请稍后再试" });
    return json(res, 200, viewSiteSettings(siteSettings));
  }
  // 广告：前台只读一份，管理台读写。三个位置（商城/开箱商城/官网）由 surface 取。
  if (req.method === "GET" && url.pathname === "/api/public/ads") {
    await ensureReady();
    if (overRate("ads-view:" + requestIp(req), 120, 60_000)) return json(res, 429, { error: "请求过于频繁，请稍后再试" });
    const surface = url.searchParams.get("surface") ?? "";
    if (!surface) return json(res, 200, viewAdSettings(adSettings));
    const known = viewAdSettings(adSettings).surfaces.find((entry) => entry.id === surface);
    if (!known) return json(res, 404, { error: "没有这个投放位置" });
    return json(res, 200, { surface, ad: adSettings[known.id] });
  }
  if (req.method === "POST" && url.pathname === "/api/public/leads") {
    await ensureReady();
    const leadIp = requestIp(req);
    if (overRate("lead-ip:" + leadIp, 5, 600_000)) {
      return json(res, 429, { error: "提交过于频繁，请 10 分钟后再试；着急的话可以直接打电话给我们", retryAfter: 600 });
    }
    let leadBody: Record<string, unknown>;
    try {
      leadBody = JSON.parse(await readBody(req, 16 * 1024)) as Record<string, unknown>;
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    // 蜜罐：真人看不见这个字段。填了就按机器人处理，照样回 200，让对方看不出被拦。
    if (typeof leadBody.hp === "string" && leadBody.hp.trim()) return json(res, 200, { ok: true, id: "" });
    const leadUser = await sessionUser(req);
    let draft;
    try {
      draft = parseLeadInput(leadBody, { ip: leadIp, ua: String(req.headers["user-agent"] ?? ""), userId: leadUser?.id ?? null, userEmail: leadUser?.email ?? null });
    } catch (error) {
      if (error instanceof LeadError) return json(res, error.status, { error: error.message, code: error.code });
      throw error;
    }
    if (overRate("lead-contact:" + draft.contact.toLowerCase(), 3, 3_600_000)) {
      return json(res, 429, { error: "这个联系方式刚提交过，我们会尽快联系你，不用重复提交", retryAfter: 3600 });
    }
    await leadStore.add(draft);
    // 收件箱只放标题与一句提示（意向 + 联系方式类型），留言正文留在官网页点开看。
    void inboxStore.add(normalizeInboxDraft({
      kind: "lead",
      title: (draft.name || "未留名") + " · 官网线索",
      body: (draft.interest || "意向未填") + " · " + (draft.contactType || "联系方式"),
      target: { page: "site", focus: draft.id },
    })).catch(() => {});
    return json(res, 200, { ok: true, id: draft.id });
  }

  // ── 官网线索与官网设置（管理端） ─────────────────────────────────────────────────────────────────────────────────
  // 门禁在入口已按（角色, leads / site, 读 / 写）判过；这里只做业务，客服的每次改动都留审计。
  if (url.pathname === "/api/admin/leads/export.csv" && req.method === "GET") {
    await ensureReady();
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const status = url.searchParams.get("status") ?? "";
    const all = await leadStore.all();
    const picked = status && status !== "all" ? all.filter((item) => item.status === status) : all;
    res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="mengbot-leads.csv"', "cache-control": "no-store" });
    return res.end(leadsToCsv(picked));
  }
  if (url.pathname === "/api/admin/leads" && req.method === "GET") {
    await ensureReady();
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const page = await leadStore.list({
      status: url.searchParams.get("status") ?? "",
      interest: url.searchParams.get("interest") ?? "",
      q: url.searchParams.get("q") ?? "",
      page: Number(url.searchParams.get("page") ?? 1),
      pageSize: Number(url.searchParams.get("pageSize") ?? 20),
    });
    return json(res, 200, page);
  }
  if (url.pathname.startsWith("/api/admin/leads/") && (req.method === "PATCH" || req.method === "DELETE")) {
    await ensureReady();
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const id = decodeURIComponent(url.pathname.slice("/api/admin/leads/".length));
    if (!id) return json(res, 400, { error: "缺少线索编号" });
    if (req.method === "DELETE") {
      const removed = await leadStore.remove(id);
      if (!removed) return json(res, 404, { error: "线索不存在" });
      auditAdmin(req, "删除官网线索", "lead", id, {});
      return json(res, 200, { ok: true });
    }
    let patchBody: unknown;
    try {
      patchBody = JSON.parse(await readBody(req, 16 * 1024));
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    let patch;
    try {
      patch = parseLeadPatch(patchBody);
    } catch (error) {
      if (error instanceof LeadError) return json(res, error.status, { error: error.message, code: error.code });
      throw error;
    }
    const updated = await leadStore.update(id, patch);
    if (!updated) return json(res, 404, { error: "线索不存在" });
    auditAdmin(req, "跟进官网线索", "lead", id, { status: updated.status, owner: updated.owner });
    return json(res, 200, { ok: true, lead: updated });
  }
  // 收件箱：列表与已读。写入口在业务发生处（下单、线索、投稿），页面只读这里。
  if (url.pathname === "/api/admin/inbox" && req.method === "GET") {
    await ensureReady();
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const limit = Number(url.searchParams.get("limit") ?? 30);
    const page = await inboxStore.list({ limit: Number.isFinite(limit) ? limit : 30, unreadOnly: url.searchParams.get("unread") === "1" });
    res.setHeader("cache-control", "no-store");
    return json(res, 200, page);
  }
  if (url.pathname === "/api/admin/inbox/read" && req.method === "POST") {
    await ensureReady();
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    let markBody: { ids?: unknown; all?: unknown };
    try {
      markBody = JSON.parse(await readBody(req, 16 * 1024)) as { ids?: unknown; all?: unknown };
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    const updated = markBody?.all === true
      ? await inboxStore.markAllRead()
      : await inboxStore.markRead(Array.isArray(markBody?.ids) ? (markBody.ids as unknown[]).map(String).slice(0, 200) : []);
    return json(res, 200, { ok: true, updated });
  }
  if (url.pathname === "/api/admin/inbox/push" && req.method === "POST") {
    // 内部/服务间推送（投稿审核、对账异常等）：只有管理员能调，形状由 normalizeInboxDraft 收敛。
    await ensureReady();
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    let pushBody: unknown;
    try {
      pushBody = JSON.parse(await readBody(req, 16 * 1024));
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    try {
      const item = await inboxStore.add(normalizeInboxDraft(pushBody));
      return json(res, 200, { ok: true, item });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : "推送失败" });
    }
  }
  if (url.pathname === "/api/admin/ads" && (req.method === "GET" || req.method === "PUT")) {
    await ensureReady();
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (req.method === "GET") return json(res, 200, viewAdSettings(adSettings));
    let adBody: unknown;
    try {
      adBody = JSON.parse(await readBody(req, 32 * 1024));
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    try {
      adSettings = mergeAdSettings(adSettings, adBody);
    } catch (error) {
      if (error instanceof AdSettingsError) return json(res, 400, { error: error.message, code: error.code });
      throw error;
    }
    saveAdSettings(adFile, adSettings);
    auditAdmin(req, "修改广告配置", "ads", "ads", {
      market: adSettings.market.enabled, mall: adSettings.mall.enabled, site: adSettings.site.enabled,
    });
    return json(res, 200, { ok: true, ads: viewAdSettings(adSettings) });
  }
  if (url.pathname === "/api/admin/site" && (req.method === "GET" || req.method === "PUT")) {
    await ensureReady();
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (req.method === "GET") return json(res, 200, viewSiteSettings(siteSettings));
    let siteBody: unknown;
    try {
      siteBody = JSON.parse(await readBody(req, 16 * 1024));
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    try {
      siteSettings = mergeSiteSettings(siteSettings, siteBody);
    } catch (error) {
      if (error instanceof SiteSettingsError) return json(res, 400, { error: error.message, code: error.code });
      throw error;
    }
    saveSiteSettings(siteFile, siteSettings);
    auditAdmin(req, "修改官网设置", "site", "site", { notice: siteSettings.notice ? "已设置公告" : "无公告" });
    return json(res, 200, { ok: true, site: viewSiteSettings(siteSettings) });
  }

  // ── The public market API ──────────────────────────────────────────────────────────────────────────────────────
  // The storefront stays a static site: these answer with the same items, each item's static page address, and the
  // counts people add there (views, likes, installs). Reading needs no token; writing is limited per address and a
  // like is kept once per actor.
  if (url.pathname === "/api/v1/market" || url.pathname.startsWith("/api/v1/market/")) {
    const requestOrigin = req.headers.origin;
    if (requestOrigin && PUBLIC_MARKET_ORIGIN.test(requestOrigin)) {
      res.setHeader("access-control-allow-origin", requestOrigin);
      res.setHeader("vary", "origin");
      res.setHeader("access-control-allow-headers", "content-type");
      res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    }
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
    const ip = requestIp(req);
    if (overPublicMarketRate(ip)) return json(res, 429, { error: "请求过于频繁，请稍后再试" });
    const region: MarketRegion = isMarketRegion(url.searchParams.get("region")) ? (url.searchParams.get("region") as MarketRegion) : "cn";
    // One place tells every client where each asset kind's list lives. The lists themselves stay where they are,
    // and this answer needs no database, so a client can still discover addresses while the catalog is down.
    if (req.method === "GET" && url.pathname === "/api/v1/market/resources") {
      return json(res, 200, marketResources({ marketBase: marketPublicUrl, apiBase: publicApiUrl, region }));
    }
    // The purchase page renders names and prices from here, so a price change is one contract edit, not an HTML edit.
    if (req.method === "GET" && url.pathname === "/api/v1/market/plans") {
      return json(res, 200, planCatalog());
    }
    // The storefront's right rail: all-time / today's pageviews and the visitors of the last ten minutes. The page
    // reads this once per load (no polling); Umami is queried server side so the API key stays here.
    if (req.method === "GET" && url.pathname === "/api/v1/market/overview") {
      try {
        return json(res, 200, await marketOverview());
      } catch (error) {
        const status = error instanceof AnalyticsError ? error.status : 502;
        return json(res, status, { error: "站点统计暂不可用" });
      }
    }
    await ensureReady();
    const counts = await marketCounts();
    // What the database now holds: the same items and files the site build produced, for a quick check after a deploy.
    if (req.method === "GET" && url.pathname === "/api/v1/market/status") {
      if (!pool) return json(res, 200, { database: false, storage: null });
      return json(res, 200, { database: true, ...(await marketStorageState(pool)) });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/market/teams") {
      // The team directory's own shape (mengbot.catalog), so the desktop app reads it through the same API host.
      // Its files stay on the storefront: this only carries the index.
      const catalog = await teamsCatalog();
      if (!catalog || typeof catalog !== "object") return json(res, 502, { error: "团队目录暂时不可用" });
      const record = catalog as { teams?: Array<{ slug?: unknown }> } & Record<string, unknown>;
      const teams = Array.isArray(record.teams) ? record.teams : [];
      const visible = teams.filter((team) => !marketStore.items[`teams:${String(team?.slug ?? "")}`]?.hidden);
      return json(res, 200, { ...record, teams: visible });
    }
    if (req.method === "GET" && url.pathname === "/api/v1/market/items") {
      const wanted = String(url.searchParams.get("type") ?? "");
      const types = wanted === "all" ? [...MARKET_TYPES] : MARKET_TYPES.filter((type) => type === wanted);
      if (!types.length) return json(res, 400, { error: "需要 type（skills/apps/mcp/teams/staff/all）" });
      const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? 24) || 24));
      // Prefer the database copy: it was synced from the same files at startup, and serving it keeps the two in step.
      const items: MarketWireItem[] = [];
      for (const type of types) {
        const stored = pool ? await dbMarketItems(pool, type) : null;
        const storedRows = pool ? await dbMarketRows(pool, type) : null;
        items.push(...catalogOf({
          base: marketPublicUrl, region, type,
          items: stored ? [...stored, ...addedItems(type)] : allMarketItems(type),
          rows: storedRows ?? readMarketRows(marketDir, type),
          overrides: marketStore.items, counts,
        }));
      }
      const total = items.length;
      const pages = Math.max(1, Math.ceil(total / pageSize));
      const start = (page - 1) * pageSize;
      const totals: Record<string, number> = {};
      for (const item of items) totals[item.type] = (totals[item.type] ?? 0) + 1;
      return json(res, 200, {
        type: wanted, region, generatedAt: new Date().toISOString(),
        page, pageSize, total, pages, totals,
        items: items.slice(start, start + pageSize),
      });
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/v1/market/items/")) {
      const rest = url.pathname.slice("/api/v1/market/items/".length).split("/");
      const type = rest[0] ?? "";
      const id = decodeURIComponent(rest.slice(1).join("/"));
      if (!isMarketType(type) || !id) return json(res, 400, { error: "需要分类和 ID" });
      const stored = pool ? await dbMarketItems(pool, type) : null;
      const item = (stored ? [...stored, ...addedItems(type)] : allMarketItems(type)).find((entry) => entry.id === id || entry.id.replace(/\//g, "~") === id);
      if (!item) return json(res, 404, { error: "没有这个条目" });
      const override = marketStore.items[`${type}:${item.id}`];
      if (override?.hidden) return json(res, 404, { error: "没有这个条目" });
      const rows = (pool ? await dbMarketRows(pool, type) : null) ?? readMarketRows(marketDir, type);
      return json(res, 200, marketWireItem({
        base: marketPublicUrl, region, type, item,
        raw: rows.find((row) => String(row.id ?? "") === item.id) ?? (item.extra ? { id: item.id, extra: item.extra } : undefined),
        override, counts: counts.get(`${type}:${item.id}`),
      }));
    }
    if (req.method === "GET" && url.pathname === "/api/v1/market/stats") {
      const type = String(url.searchParams.get("type") ?? "");
      const id = String(url.searchParams.get("id") ?? "");
      if (type && id) return json(res, 200, { type, id, ...(counts.get(`${type}:${id}`) ?? { views: 0, likes: 0, installs: 0 }) });
      const all: Record<string, MarketCounts> = {};
      for (const [key, value] of counts) all[key] = value;
      return json(res, 200, { counts: all });
    }
    if (req.method === "POST" && url.pathname === "/api/v1/market/events") {
      let body: unknown;
      try { body = JSON.parse(await readBody(req, 16 * 1024)); } catch { return json(res, 400, { error: "请求格式不对" }); }
      const event = parseMarketEvent(body);
      if (!event) return json(res, 400, { error: "事件格式不对" });
      if (!pool) return json(res, 503, { error: "统计未启用" });
      if (!allMarketItems(event.type).some((item) => item.id === event.id)) return json(res, 404, { error: "没有这个条目" });
      // A hidden item is not on the market: its page is gone, so nothing may count against it.
      if (marketStore.items[event.type + ":" + event.id]?.hidden) return json(res, 404, { error: "没有这个条目" });
      try {
        await pool.query(
          "insert into market_events (type, item_id, kind, actor, client, version) values ($1,$2,$3,$4,$5,$6) on conflict do nothing",
          [event.type, event.id, event.kind, event.actor, event.client, event.version],
        );
      } catch (error) {
        return json(res, 500, { error: error instanceof Error ? error.message : String(error) });
      }
      const fresh = await marketCounts();
      return json(res, 201, { ok: true, stats: fresh.get(`${event.type}:${event.id}`) ?? { views: 0, likes: 0, installs: 0 } });
    }
    return json(res, 404, { error: "not found" });
  }
  // 商户自助接口用自己的凭据（mbz_），不走 mbt_ 的 apiAuth；必须放在统一门禁之前。
  const merchantSelfEarly = url.pathname.match(/^\/api\/v1\/merchants\/([^/]+)\/(subscription|accounts|self-check)$/);
  if (merchantSelfEarly && req.method === "GET") {
    if (!pool) return json(res, 503, { error: "订阅查询需要数据库" });
    const merchantId = decodeURIComponent(merchantSelfEarly[1] ?? "");
    const key = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    if (!key.startsWith("mbz_")) return json(res, 401, { error: "invalid_merchant_key" });
    const found = await pool.query("select id, name, plan_sku, status, key_prefix, kind from merchants where id = $1 and key_hash = $2", [merchantId, hashToken(key)]);
    const merchant = found.rows[0] as { id: string; name: string; plan_sku: string | null; status: string; key_prefix: string | null; kind: string | null } | undefined;
    if (!merchant) return json(res, 401, { error: "invalid_merchant_key" });
    // 联调自检：一次拿到「我这个商户现在被下发了什么」，对方配配额时第一件事就打这个。
    if (merchantSelfEarly[2] === "self-check") {
      const rows = await pool.query(
        "select sku, price_fen, refunded_fen, paid_at from orders where kind='subscription' and status='paid' and coalesce(merchant,'') = $1",
        [merchantId],
      );
      const orders = (rows.rows as Array<{ sku: string; price_fen: number; refunded_fen: number; paid_at: string | Date }>).map((row) => ({
        sku: row.sku, priceFen: Number(row.price_fen), refundedFen: Number(row.refunded_fen), paidAt: row.paid_at,
      }));
      const view = currentSubscription(orders);
      const plan = view ? SUBSCRIPTION_PLANS[view.sku] : undefined;
      const caps = { seats: plan?.bots ?? null, apps: plan?.apps ?? null, cards: plan?.cards ?? null, rpm: plan?.rpm ?? null, vaults: plan?.vaults ?? null };
      return json(res, 200, {
        ok: true,
        merchant: { id: merchant.id, name: merchant.name, kind: merchant.kind ?? "business", status: merchant.status },
        keyPrefix: merchant.key_prefix ?? null,
        subscription: view,
        caps,
        checks: [
          { field: "cards", value: caps.cards, enforcedByServer: true, meaning: "记忆卡片总数上限" },
          { field: "vaults", value: caps.vaults, enforcedByServer: false, meaning: "记忆库数量上限（服务端需自行校验）" },
          { field: "rpm", value: caps.rpm, enforcedByServer: false, meaning: "每分钟调用上限（服务端需自行限速）" },
        ],
        subscribeUrl: "https://pay.mengbot.com.cn/subscribe?merchant=" + encodeURIComponent(merchantId),
        checkedAt: new Date().toISOString(),
      });
    }
    if (merchantSelfEarly[2] === "accounts") {
      const members = await pool.query("select email, role, created_at from merchant_members where merchant_id = $1 order by created_at", [merchantId]);
      return json(res, 200, { merchantId, members: members.rows, total: members.rowCount ?? 0 });
    }
    const rows = await pool.query(
      "select sku, price_fen, refunded_fen, paid_at from orders where kind='subscription' and status='paid' and coalesce(merchant,'') = $1",
      [merchantId],
    );
    const orders = (rows.rows as Array<{ sku: string; price_fen: number; refunded_fen: number; paid_at: string | Date }>).map((row) => ({
      sku: row.sku, priceFen: Number(row.price_fen), refundedFen: Number(row.refunded_fen), paidAt: row.paid_at,
    }));
    return json(res, 200, {
      merchantId,
      merchant: { id: merchant.id, name: merchant.name, status: merchant.status },
      subscription: currentSubscription(orders),
      entitlement: desktopEntitlement(orders),
    });
  }
  // ── 聚合额度 ──────────────────────────────────────────────────────────────────────────────────────────────────
  // 登录账号把套餐换成网关的虚拟钥匙；用登录会话鉴权，必须排在 mbt_ 令牌路由之前。
  if (url.pathname === "/api/v1/aggregate/key" || url.pathname === "/api/v1/aggregate/usage" || url.pathname === "/api/v1/aggregate/rotate") {
    return handleAggregateRoute(req, res, url, {
      pool,
      sessionUser,
      entitlementFor: (user) => desktopEntitlementFor(user.id, user.email),
      json,
      readBody,
      loadKv,
      saveKv,
      env: process.env,
      publicBaseUrl: process.env.AGGREGATE_PUBLIC_URL ?? "https://apikey.mengbot.com.cn",
    });
  }
  if (url.pathname.startsWith("/api/v1/")) {
    const auth = await apiAuth(req);
    if (!auth) return json(res, 401, { error: "无效的 API 令牌" });
    const startedAt = Date.now();
    if (pool) {
      const method = req.method ?? "GET";
      const path = url.pathname;
      res.on("finish", () => {
        void pool!.query("insert into api_logs (token_id, scope, method, path, status, ip, ms) values ($1,$2,$3,$4,$5,$6,$7)", [auth.id ?? null, auth.scope, method, path, res.statusCode, requestIp(req), Date.now() - startedAt]).catch(() => {});
      });
    }
    const ip = requestIp(req);
    const rateKey = (auth.id ?? "env") + ":" + auth.scope + ":" + ip;
    if (overRate(rateKey, auth.rateLimit ?? (auth.scope === "admin" ? API_RATE_ADMIN : API_RATE_CLIENT))) {
      return json(res, 429, { error: "请求过于频繁，请稍后再试" });
    }
    if (url.pathname === "/api/v1/stats" && req.method === "GET") {
      if (auth.scope !== "admin") return json(res, 403, { error: "需要管理员令牌" });
      const all = store.all().filter((order) => !order.test);
      const paid = all.filter((order) => order.status === "paid");
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const today = paid.filter((order) => order.paidAt && new Date(order.paidAt) >= startOfDay);
      return json(res, 200, {
        orders: all.length,
        pending: all.filter((order) => order.status === "review").length,
        paid: paid.length,
        todayCount: today.length,
        todayFen: today.reduce((sum, order) => sum + order.priceFen - (order.refundedFen ?? 0), 0),
        totalFen: paid.reduce((sum, order) => sum + order.priceFen - (order.refundedFen ?? 0), 0),
      });
    }
    // Token introspection for external services: only the token's own properties, never account data.
    // memory-eternal-cloud uses it to verify an mbt_ token and cache the result (see MENGBOT-OIDC-WEBHOOK.md §2).
    if (url.pathname === "/api/v1/me" && req.method === "GET") {
      return json(res, 200, {
        ok: true,
        scope: auth.scope,
        tokenId: auth.id ?? null,
        rateLimit: auth.rateLimit ?? (auth.scope === "admin" ? API_RATE_ADMIN : API_RATE_CLIENT),
        cloudContractVersion: 1,
      });
    }
    if (url.pathname === "/api/v1/version" && req.method === "GET") {
      return json(res, 200, { ok: true, version: process.env.APP_VERSION ?? "0.1.0", runtime: "node" });
    }
    if (url.pathname === "/api/v1/health" && req.method === "GET") {
      return json(res, 200, { ok: true, mode: channelMode(), database: Boolean(pool) });
    }
    // The Cloud Admin's view of one account's monthly plan: the same derivation the account page uses, so the desktop
    // app's entitlement and the website can never disagree. Any API token may read it; it exposes only the running plan.
    // 商户自助：商户实例用 mbz_ 凭据查自己（不暴露其他商户）。
    const merchantSelf = url.pathname.match(/^\/api\/v1\/merchants\/([^/]+)\/(subscription|accounts|self-check)$/);
    if (merchantSelf && req.method === "GET") {
      if (!pool) return json(res, 503, { error: "订阅查询需要数据库" });
      const merchantId = decodeURIComponent(merchantSelf[1] ?? "");
      const key = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      if (!key.startsWith("mbz_")) return json(res, 401, { error: "invalid_merchant_key" });
      const found = await pool.query("select id, name, plan_sku, status, key_prefix, kind from merchants where id = $1 and key_hash = $2", [merchantId, hashToken(key)]);
      const merchant = found.rows[0] as { id: string; name: string; plan_sku: string | null; status: string; key_prefix: string | null; kind: string | null } | undefined;
      if (!merchant) return json(res, 401, { error: "invalid_merchant_key" });
      // 联调自检：一次拿到「我这个商户现在被下发了什么」，memory-eternal 配配额时第一件事就打这个。
      if (merchantSelf[2] === "self-check") {
        const rows = await pool.query(
          "select sku, price_fen, refunded_fen, paid_at from orders where kind='subscription' and status='paid' and coalesce(merchant,'') = $1",
          [merchantId],
        );
        const orders = (rows.rows as Array<{ sku: string; price_fen: number; refunded_fen: number; paid_at: string | Date }>).map((row) => ({
          sku: row.sku, priceFen: Number(row.price_fen), refundedFen: Number(row.refunded_fen), paidAt: row.paid_at,
        }));
        const view = currentSubscription(orders);
        const plan = view ? SUBSCRIPTION_PLANS[view.sku] : undefined;
        const caps = {
          seats: plan?.bots ?? null,
          apps: plan?.apps ?? null,
          cards: plan?.cards ?? null,
          rpm: plan?.rpm ?? null,
          vaults: plan?.vaults ?? null,
        };
        return json(res, 200, {
          ok: true,
          merchant: { id: merchant.id, name: merchant.name, kind: merchant.kind ?? "business", status: merchant.status },
          keyPrefix: merchant.key_prefix ?? null,
          subscription: view,
          caps,
          checks: [
            { field: "cards", value: caps.cards, enforcedByServer: true, meaning: "记忆卡片总数上限" },
            { field: "vaults", value: caps.vaults, enforcedByServer: false, meaning: "记忆库数量上限（服务端需自行校验）" },
            { field: "rpm", value: caps.rpm, enforcedByServer: false, meaning: "每分钟调用上限（服务端需自行限速）" },
          ],
          docs: "https://pay.mengbot.com.cn/docs/quota",
          checkedAt: new Date().toISOString(),
        });
      }
      if (merchantSelf[2] === "accounts") {
        const members = await pool.query("select email, role, created_at from merchant_members where merchant_id = $1 order by created_at", [merchantId]);
        return json(res, 200, { merchantId, members: members.rows, total: members.rowCount ?? 0 });
      }
      const rows = await pool.query(
        "select sku, price_fen, refunded_fen, paid_at from orders where kind='subscription' and status='paid' and coalesce(merchant,'') = $1",
        [merchantId],
      );
      const orders = (rows.rows as Array<{ sku: string; price_fen: number; refunded_fen: number; paid_at: string | Date }>).map((row) => ({
        sku: row.sku, priceFen: Number(row.price_fen), refundedFen: Number(row.refunded_fen), paidAt: row.paid_at,
      }));
      return json(res, 200, { merchantId, merchant: { id: merchant.id, name: merchant.name, status: merchant.status }, subscription: currentSubscription(orders), entitlement: desktopEntitlement(orders) });
    }
    const accountPlan = url.pathname.match(/^\/api\/v1\/accounts\/([^/]+)\/(subscription|entitlement)$/);
    if (accountPlan && req.method === "GET") {
      if (!pool) return json(res, 503, { error: "订阅查询需要数据库" });
      const email = decodeURIComponent(accountPlan[1] ?? "").trim().toLowerCase();
      if (!email) return json(res, 400, { error: "需要邮箱" });
      const merchant = String(url.searchParams.get("merchant") ?? "").trim().toLowerCase();
      const result = await pool.query("select sku, price_fen, refunded_fen, paid_at from orders where lower(email) = $1 and status = 'paid' and kind = 'subscription' and coalesce(merchant,'') = $2 order by paid_at", [email, merchant || ""]);
      const orders = (result.rows as Array<{ sku: string; price_fen: number; refunded_fen: number; paid_at: string | Date }>).map((row) => ({
        sku: row.sku, priceFen: row.price_fen, refundedFen: row.refunded_fen, paidAt: row.paid_at,
      }));
      // Cloud Admin can enforce the same caps the desktop sees: one call, both shapes.
      return json(res, 200, {
        email,
        subscription: currentSubscription(orders),
        entitlement: desktopEntitlement(orders),
      });
    }
    if (url.pathname === "/api/v1/orders" && req.method === "POST") {
      try {
        const body = JSON.parse(await readBody(req)) as { sku?: string; kind?: string; phone?: string; email?: string; note?: string; channel?: string };
        const channel: PayChannel = body.channel === "alipay" ? "alipay" : "native";
        const kind: "unlock" | "subscription" | "addon" | "seat" | "credit" = body.kind === "subscription" ? "subscription" : body.kind === "addon" ? "addon" : body.kind === "seat" ? "seat" : body.kind === "credit" ? "credit" : "unlock";
        // API clients authenticate with a token, not a browser session, so the order carries whatever contact the
        // caller supplies; the web page's own path (/api/order) is the one that insists on a signed-in account.
        const phone = String(body.phone ?? "").trim();
        const email = String(body.email ?? "").trim();
        const note = String(body.note ?? "").trim().slice(0, 120);
        const phoneOk = /^1[3-9]\d{9}$/.test(phone);
        const emailOk = isEmailAddress(email);
        const merchant = String((body as { merchant?: string }).merchant ?? "").trim().toLowerCase().slice(0, 40);
        // Remember which token created it: a client token may read only its own orders (the admin token may read all).
        const result = await createOrder(String(body.sku ?? ""), channel, kind, phoneOk ? phone : "", emailOk ? email : "", note, "", merchant, "", Number((body as { seats?: number }).seats ?? 1), auth.id ?? "env");
        if (result.error) return json(res, 400, { error: result.error });
        await flushOrders();
        return json(res, 200, result.order);
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
    const v1Order = url.pathname.match(/^\/api\/v1\/orders\/([A-Za-z0-9-]+)$/);
    if (v1Order && req.method === "GET") {
      const order = store.get(v1Order[1]!);
      // A client token reads only the orders it created; anything else is a 404 so ids cannot be probed.
      if (!order || !apiOrderVisible(order, auth.scope, auth.id)) return json(res, 404, { error: "订单不存在" });
      return json(res, 200, order);
    }
    const v1Claim = url.pathname.match(/^\/api\/v1\/orders\/([A-Za-z0-9-]+)\/claim$/);
    if (v1Claim && req.method === "POST") {
      const order = store.get(v1Claim[1]!);
      if (!order || !apiOrderVisible(order, auth.scope, auth.id)) return json(res, 404, { error: "订单不存在" });
      if (order.status === "new") { store.update(order.id, { status: "review" }); await flushOrders(); }
      return json(res, 200, { ok: true, status: store.get(order.id)!.status });
    }
    if (url.pathname === "/api/v1/orders" && req.method === "GET") {
      if (auth.scope !== "admin") return json(res, 403, { error: "需要管理员令牌" });
      const status = url.searchParams.get("status");
      const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
      const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get("pageSize") ?? 20) || 20));
      const filtered = store.all().filter((order) => status === "all" || order.status === (status ?? "review")).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return json(res, 200, { orders: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length, page, pageSize });
    }
    const v1Confirm = url.pathname.match(/^\/api\/v1\/orders\/([A-Za-z0-9-]+)\/confirm$/);
    if (v1Confirm && req.method === "POST") {
      if (!tokenMatches(bearerToken(req), API_ADMIN_TOKEN)) return json(res, 403, { error: "需要管理员令牌" });
      const order = store.get(v1Confirm[1]!);
      if (!order) return json(res, 404, { error: "订单不存在" });
      if (order.status === "paid") return json(res, 200, { ok: true, code: order.code, subscription: order.kind === "subscription" });
      if (order.kind === "subscription") {
        store.markPaid(order.id, order.aoid ?? "manual");
        queueEntitlementEvent(store.get(order.id), "entitlement.updated");
        afterOrderPaid(store.get(order.id));
        await flushOrders();
        return json(res, 200, { ok: true, subscription: true });
      }
      // 加购 / 席位 / 点数包：不铸买断码，直接走履约钩子
      if (order.kind === "addon" || order.kind === "seat" || order.kind === "credit") {
        store.markPaid(order.id, order.aoid ?? "manual");
        afterOrderPaid(store.get(order.id));
        await flushOrders();
        return json(res, 200, { ok: true, [order.kind]: true });
      }
      const code = order.kind === "unlock" ? (order.code ?? mintUnlockCode({ sku: order.sku, id: order.id, privateKeyPem: keyPem })) : undefined;
      store.markPaid(order.id, order.aoid ?? "manual", code);
      queueEntitlementEvent(store.get(order.id), "entitlement.updated");
      afterOrderPaid(store.get(order.id));
      await flushOrders();
      return json(res, 200, { ok: true, code });
    }
    const v1Refund = url.pathname.match(/^\/api\/v1\/orders\/([A-Za-z0-9-]+)\/refund$/);
    if (v1Refund && req.method === "POST") {
      if (auth.scope !== "admin") return json(res, 403, { error: "需要管理员令牌" });
      const order = store.get(v1Refund[1]!);
      if (!order || order.status !== "paid" || !order.aoid) return json(res, 400, { error: "订单不存在或未支付" });
      const body = JSON.parse(await readBody(req)) as { priceFen?: number };
      const fen = Number(body.priceFen ?? order.priceFen);
      if (!Number.isInteger(fen) || fen <= 0 || fen > order.priceFen - (order.refundedFen ?? 0)) {
        return json(res, 400, { error: "退款金额不合法" });
      }
      const nextRefunded = (order.refundedFen ?? 0) + fen;
      const fullRefund = nextRefunded >= order.priceFen;
      try {
        if (MOCK || channelMode() === "manual") {
          store.update(order.id, { refundedFen: nextRefunded, ...(fullRefund ? { status: "refunded" } : {}) });
        if (fullRefund) queueEntitlementEvent(store.get(order.id), "subscription.canceled");
        } else {
          const refund = await refundOrder({ aid: settings.payment.xorpayAid, secret: settings.payment.xorpaySecret, notifyUrl: "" }, { aoid: order.aoid, price: (fen / 100).toFixed(2) });
          if (!refund.ok) return json(res, 400, { error: xorpayErrorText(refund.status) });
          store.update(order.id, { refundedFen: nextRefunded, ...(fullRefund ? { status: "refunded" } : {}) });
        if (fullRefund) queueEntitlementEvent(store.get(order.id), "subscription.canceled");
        }
        await flushOrders();
        return json(res, 200, { ok: true, refundedFen: fen, refunded: fullRefund, totalRefundedFen: nextRefunded });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
    return json(res, 404, { error: "not found" });
  }
  if (ROLE === "admin") {
    if (url.pathname === "/health") return json(res, 200, { ok: true, role: "admin" });
    if (url.pathname === "/" || url.pathname === "/admin") {
      res.writeHead(200, ADMIN_PAGE_HEADERS);
      return res.end(adminPage);
    }
    if (url.pathname.startsWith("/api/admin")) {
      try {
        await proxyAdmin(req, res, url.pathname + url.search);
      } catch (error) {
        json(res, 502, { error: "转账服务不可用：" + (error instanceof Error ? error.message : String(error)) });
      }
      return;
    }
  } else {
    await ensureReady();
  }
  if (url.pathname.startsWith("/api/cloud/desktop/")) {
    if (!pool) return json(res, 503, { error: "device authorization needs a database" });
    await ensureDeviceSchema();
    const route = url.pathname.slice("/api/cloud/desktop/".length);
    try {
      // 聚合额度：桌面端拿 omc_ 设备令牌换虚拟钥匙（main 进程代发，渲染层拿不到令牌）
      const aggregate = /^aggregate\/(key|usage|rotate)$/.exec(route);
      if (aggregate) {
        const token = bearerToken(req);
        if (!token) return json(res, 401, { error: "invalid_token" });
        const expected = aggregate[1] === "usage" ? "GET" : "POST";
        if (req.method !== expected) return json(res, 405, { error: "method not allowed" });
        const found = await pool.query(
          "select u.id, u.email from device_tokens t join users u on u.id = t.user_id where t.token_hash = $1 and t.revoked = false and t.expires_at > now() and u.disabled = false",
          [hashToken(token)],
        );
        const row = found.rows[0] as { id: string; email: string } | undefined;
        if (!row) return json(res, 401, { error: "invalid_token" });
        await readBody(req).catch(() => "");
        const reply = await runAggregateAction(aggregate[1] as "key" | "usage" | "rotate", { id: row.id, email: row.email }, {
          pool,
          entitlementFor: (user) => desktopEntitlementFor(user.id, user.email),
          loadKv,
          saveKv,
          env: process.env,
          publicBaseUrl: process.env.AGGREGATE_PUBLIC_URL ?? "https://apikey.mengbot.com.cn",
        });
        return json(res, reply.status, reply.body);
      }
      if (route === "authorize" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { deviceName?: string; platform?: string; appVersion?: string };
        const deviceName = String(body.deviceName ?? "").slice(0, 100).trim();
        const platform = String(body.platform ?? "").slice(0, 20);
        if (!deviceName || !["win32", "darwin", "linux"].includes(platform)) return json(res, 400, { error: "invalid_device" });
        const deviceCode = randomBytes(32).toString("base64url");
        const userCode = deviceUserCode();
        await pool.query("insert into device_codes (code_hash, user_code, device_name, platform, expires_at) values ($1,$2,$3,$4, now() + interval '10 minutes')", [hashToken(deviceCode), userCode, deviceName, platform]);
        return json(res, 200, {
          cloudContractVersion: 1,
          deviceCode,
          userCode,
          verificationUriComplete: CLOUD_PUBLIC_URL + "/cloud/desktop?code=" + userCode,
          expiresIn: 600,
          interval: 5,
        });
      }
      if (route === "token" && req.method === "POST") {
        const body = JSON.parse(await readBody(req)) as { deviceCode?: string };
        const codeHash = hashToken(String(body.deviceCode ?? ""));
        const found = await pool.query("select user_code, user_id, status, expires_at from device_codes where code_hash = $1", [codeHash]);
        const row = found.rows[0] as { user_code: string; user_id: string | null; status: string; expires_at: string } | undefined;
        if (!row) return json(res, 400, { error: "invalid_grant" });
        if (new Date(row.expires_at) <= new Date()) return json(res, 400, { error: "expired_token" });
        if (row.status !== "approved" || !row.user_id) return json(res, 400, { error: "authorization_pending" });
        const user = (await pool.query("select id, email, avatar_url from users where id = $1 and disabled = false", [row.user_id])).rows[0] as { id: string; email: string; avatar_url?: string | null } | undefined;
        if (!user) return json(res, 400, { error: "access_denied" });
        const token = "omc_" + randomBytes(32).toString("base64url");
        const deviceId = "dev_" + randomBytes(8).toString("hex");
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await pool.query("insert into device_tokens (token_hash, user_id, device_id, device_name, expires_at) values ($1,$2,$3,$4,$5)", [hashToken(token), user.id, deviceId, row.user_code, expiresAt]);
        await pool.query("delete from device_codes where code_hash = $1", [codeHash]);
        return json(res, 200, {
          cloudContractVersion: 1,
          accessToken: token,
          expiresAt: expiresAt.getTime(),
          device: { id: deviceId },
          account: { id: user.id, email: user.email, ...(user.avatar_url ? { avatarUrl: user.avatar_url } : {}) },
          entitlement: await desktopEntitlementFor(user.id, user.email),
        });
      }
      if (route === "oidc/exchange" && req.method === "POST") {
        const access = bearerToken(req);
        if (!access) return json(res, 401, { error: "invalid_token" });
        const issuer = (process.env.OIDC_ISSUER || "https://accounts.mengbot.com.cn").replace(/\/+$/, "");
        const meResponse = await fetch(issuer + "/me", { headers: { authorization: "Bearer " + access }, signal: AbortSignal.timeout(15_000) });
        if (!meResponse.ok) return json(res, 401, { error: "invalid_token" });
        const me = await meResponse.json() as { sub?: string; email?: string };
        const subject = String(me.sub || "");
        const email = String(me.email || "").trim().toLowerCase();
        if (!subject && !email) return json(res, 401, { error: "invalid_token" });
        const foundUser = subject
          ? await pool.query("select id,email,avatar_url from users where id=$1 and disabled=false", [subject])
          : await pool.query("select id,email,avatar_url from users where lower(email)=$1 and disabled=false", [email]);
        const user = foundUser.rows[0] as { id: string; email: string; avatar_url?: string | null } | undefined;
        if (!user) return json(res, 401, { error: "invalid_token" });
        const body = JSON.parse(await readBody(req)) as { deviceName?: string; platform?: string };
        const deviceName = String(body.deviceName ?? "OIDC Desktop").slice(0, 100);
        const token = "omc_" + randomBytes(32).toString("base64url");
        const deviceId = "dev_" + randomBytes(8).toString("hex");
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await pool.query("insert into device_tokens (token_hash, user_id, device_id, device_name, expires_at) values ($1,$2,$3,$4,$5)", [hashToken(token), user.id, deviceId, deviceName, expiresAt]);
        return json(res, 200, {
          cloudContractVersion: 1,
          accessToken: token,
          expiresAt: expiresAt.getTime(),
          device: { id: deviceId },
          account: { id: user.id, email: user.email, ...(user.avatar_url ? { avatarUrl: user.avatar_url } : {}) },
          entitlement: await desktopEntitlementFor(user.id, user.email),
        });
      }
      // 桌面端/第三方发起升级：只建结账单并返回跳转地址，套餐变更一律等 webhook。
      if (route === "checkout" && req.method === "POST") {
        const token = bearerToken(req);
        if (!token) return json(res, 401, { error: "invalid_token" });
        const found = await pool.query("select u.id, u.email from device_tokens t join users u on u.id = t.user_id where t.token_hash = $1 and t.expires_at > now()", [hashToken(token)]);
        const row = found.rows[0] as { id: string; email: string } | undefined;
        if (!row) return json(res, 401, { error: "invalid_token" });
        let body: { plan?: string; source?: string } = {};
        try { body = JSON.parse(await readBody(req)) as { plan?: string; source?: string }; }
        catch { return json(res, 400, { error: "请求格式不对" }); }
        // 客户端会说自己从哪个位置点的（app_card / app_settings …），订单来源记得住它。
        const clientSource = String(body.source ?? "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 24);
        const requested = String(body.plan ?? "").trim().toLowerCase();
        // 接受 tier（personal/pro/max）或 sku（sub-personal/sub-pro/sub-max）
        const sku = requested.startsWith("sub-")
          ? requested
          : "sub-" + (requested || "pro");
        const plan = SUBSCRIPTION_PLANS[sku];
        if (!plan) return json(res, 400, { error: "unknown_plan", allowed: Object.values(SUBSCRIPTION_PLANS).map((p) => p.tier) });
        const created = await createOrder(sku, "native", "subscription", "", row.email, "", row.id, "", clientSource ? "client." + clientSource : "client");
        if (created.error || !created.order) return json(res, 400, { error: created.error || "create_order_failed" });
        const order = created.order;
        return json(res, 200, {
          cloudContractVersion: 1,
          ok: true,
          url: PUBLIC_URL + "/subscribe?sku=" + encodeURIComponent(sku) + "&order=" + encodeURIComponent(order.id) + "&source=client" + (clientSource ? "." + clientSource : ""),
          orderId: order.id,
          plan: plan.tier,
          sku,
          priceFen: plan.priceFen,
          expiresIn: 15 * 60,
        });
      }
      if (route === "approve" && req.method === "POST") {
        const user = await sessionUser(req);
        if (!user) return json(res, 401, { error: "unauthorized" });
        const body = JSON.parse(await readBody(req)) as { userCode?: string };
        const userCode = String(body.userCode ?? "").trim().toUpperCase();
        const updated = await pool.query("update device_codes set status = 'approved', user_id = $2 where user_code = $1 and status = 'pending' and expires_at > now() returning user_code", [userCode, user.id]);
        if (!updated.rowCount) return json(res, 400, { error: "invalid_or_expired_code" });
        return json(res, 200, { ok: true, email: user.email });
      }
      if (route === "session" && req.method === "GET") {
        const token = bearerToken(req);
        if (!token) return json(res, 401, { error: "invalid_token" });
        const found = await pool.query("select t.device_id, t.expires_at, u.id, u.email, u.avatar_url from device_tokens t join users u on u.id = t.user_id where t.token_hash = $1 and t.revoked = false and t.expires_at > now() and u.disabled = false", [hashToken(token)]);
        const row = found.rows[0] as { device_id: string; expires_at: string; id: string; email: string; avatar_url?: string | null } | undefined;
        if (!row) return json(res, 401, { error: "invalid_token" });
        return json(res, 200, {
          cloudContractVersion: 1,
          expiresAt: new Date(row.expires_at).getTime(),
          device: { id: row.device_id },
          account: { id: row.id, email: row.email, ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}) },
          entitlement: await desktopEntitlementFor(row.id, row.email),
        });
      }
      if (route === "revoke" && req.method === "POST") {
        const token = bearerToken(req);
        if (token) await pool.query("update device_tokens set revoked = true where token_hash = $1", [hashToken(token)]);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: "not_found" });
    } catch (error) {
      return json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  }
    // 改自己的密码：被 must_change_password 挡住的账号也只能走这条，所以它在网关豁免名单里。
    // 因为豁免了网关，这里必须自己解析 actor（旧的 adminActor(req) 在豁免路径上恒为 null）。
  if (url.pathname === "/api/admin/password" && req.method === "POST") {
    const changer = await resolveAdminActor(req);
    if (!changer || !pool) return json(res, 403, { error: "没有权限" });
    if (changer.legacy) return json(res, 400, { error: "应急口令由 PAY_ADMIN_PASSWORD 环境变量管理，不能在这里修改" });
    let passwordBody: { current?: unknown; next?: unknown };
    try {
      passwordBody = JSON.parse(await readBody(req, 8 * 1024)) as { current?: unknown; next?: unknown };
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    const nextPassword = String(passwordBody.next ?? "");
    // One rule for every password a person sets: 8 characters, see password-policy.ts.
    const problem = newPasswordProblem(nextPassword);
    if (problem) return json(res, 400, { error: problem });
    const stored = (await pool.query("select password_hash from admin_users where id = $1", [changer.id])).rows[0] as { password_hash: string } | undefined;
    if (!stored) return json(res, 404, { error: "管理员不存在" });
    // First sign-in with the bootstrap password: the session itself is the proof, so the forced change
    // does not ask for the password that was just typed. Afterwards the current password is required.
    if (!changer.mustChangePassword && !verifyPassword(String(passwordBody.current ?? ""), stored.password_hash)) {
      return json(res, 400, { error: "当前密码不对" });
    }
    const nextHash = hashPassword(nextPassword);
    await pool.query("update users set password_hash = $2, password_set_at = now() where lower(email) = lower($1)", [changer.email, nextHash]);
    const updated = await pool.query(
      "update admin_users set password_hash = $2, must_change_password = false, session_version = session_version + 1 where id = $1 returning session_version",
      [changer.id, nextHash],
    );
    // 会话版本刚被 +1，旧 Cookie 立即失效：重签一张，改密后不用再登录一次。
    const version = Number((updated.rows[0] as { session_version?: number } | undefined)?.session_version ?? 0);
    if (version > 0) {
      setAdminCookie(res, signSession(Date.now() + ADMIN_SESSION_MS, adminSecret, changer.role, changer.email, changer.id, version), ADMIN_SESSION_MS / 1000);
    }
    auditAdmin(req, "admin.password.change", "admin", changer.id, {});
    return json(res, 200, { ok: true });
  }

  if (url.pathname.startsWith("/api/auth/")) {
    authCors(req, res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    if (!pool) return json(res, 503, { error: "账号服务需要数据库" });
    const ip = requestIp(req);
    // One place decides whether an email code is good: sign-in, password reset and registration all consume the same
    // row, so a code that passed one path cannot be replayed on another, and no path can skip the check.
    type CodeVerdict = { ok: true } | { ok: false; status: number; error: string };
    const consumeEmailCode = async (email: string, code: string): Promise<CodeVerdict> => {
      if (!/^\d{8}$/.test(code)) return { ok: false, status: 400, error: "请输入 8 位验证码" };
      const found = await pool.query("select code_hash, expires_at, attempts from email_codes where email = $1", [email]);
      const row = found.rows[0] as { code_hash: string; expires_at: string; attempts: number } | undefined;
      if (!row || new Date(row.expires_at) < new Date()) return { ok: false, status: 400, error: "验证码已过期或已使用，请重新获取" };
      if (row.attempts >= 5) return { ok: false, status: 429, error: "尝试次数过多，请重新获取验证码" };
      if (hashToken(code) !== row.code_hash) {
        await pool.query("update email_codes set attempts = attempts + 1 where email = $1", [email]);
        return { ok: false, status: 400, error: "验证码不正确" };
      }
      await pool.query("delete from email_codes where email = $1", [email]);
      return { ok: true };
    };
    // A fresh page must not hand out a new code: the wait is measured from the code row itself, so a refresh, a new
    // tab or a second instance all hit the same clock.
    const secondsSinceLastCode = async (email: string): Promise<number> => {
      const issued = await pool.query("select 60 - floor(extract(epoch from (now() - created_at)))::int as wait from email_codes where email = $1 and created_at > now() - interval '60 seconds'", [email]);
      const wait = (issued.rows[0] as { wait: number } | undefined)?.wait;
      return typeof wait === "number" && wait > 0 ? wait : 0;
    };
    if (url.pathname === "/api/auth/email/start" && req.method === "POST") {
      try {
        const body = JSON.parse(await readBody(req)) as { email?: string };
        const email = String(body.email ?? "").trim().toLowerCase();
        if (!isEmailAddress(email)) return json(res, 400, { error: "请输入有效的邮箱地址" });
        if (overRate("email-start:" + email + ":" + ip, 5, 600_000)) return json(res, 429, { error: "发送过于频繁，请稍后再试", retryAfter: 600 });
        if (overRate("email-start-email:" + email, 10, 3_600_000)) return json(res, 429, { error: "该邮箱今天获取验证码次数过多，请稍后再试", retryAfter: 600 });
        const cooldown = await secondsSinceLastCode(email);
        if (cooldown > 0) return json(res, 429, { error: "验证码刚发过，请 " + cooldown + " 秒后再试", retryAfter: cooldown });
        if (!settings.notify.email.enabled || !settings.notify.email.host) {
          return json(res, 503, { error: "邮箱验证码未启用，请先在后台开启邮件通知，或改用密码登录" });
        }
        const code = String(Math.floor(10000000 + Math.random() * 90000000));
        await pool.query("insert into email_codes (email, code_hash, expires_at, attempts) values ($1,$2, now() + interval '10 minutes', 0) on conflict (email) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, created_at = now()", [email, hashToken(code)]);
        const text = "你的 MengBot Cloud 登录验证码是 " + code + "，10 分钟内有效。如非本人操作请忽略本邮件。";
        const html = [
          '<div style="margin:0;padding:32px 16px;background:#f6f3ea;font-family:-apple-system,BlinkMacSystemFont,%22Segoe UI%22,%22PingFang SC%22,%22Microsoft YaHei%22,sans-serif;color:#1c1c1c">',
          '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e6e1d6;border-radius:16px;overflow:hidden">',
          '<tr><td style="background:#111111;padding:22px 28px">',
          '<table role="presentation" cellpadding="0" cellspacing="0"><tr>',
          '<td style="padding-right:12px"><img src="https://pay.mengbot.com.cn/icon.png" width="40" height="40" alt="MengBot" style="display:block;border-radius:10px"></td>',
          '<td style="color:#ffffff;font-size:16px;font-weight:600;letter-spacing:.3px">MengBot Cloud</td>',
          '</tr></table></td></tr>',
          '<tr><td style="padding:32px 28px 8px">',
          '<h1 style="margin:0 0 8px;font-size:22px;line-height:1.35;font-weight:600;color:#111111">登录验证码</h1>',
          '<p style="margin:0;color:#5b5b5b;font-size:14px;line-height:1.7">你正在登录 MengBot Cloud，请在页面中输入以下验证码：</p>',
          '<div style="margin:24px 0;padding:18px 12px;text-align:center;background:#fffdf3;border:1px solid #f0d98a;border-radius:12px;font-size:34px;font-weight:700;letter-spacing:12px;color:#111111">' + code + '</div>',
          '<p style="margin:0 0 6px;color:#5b5b5b;font-size:14px;line-height:1.7">验证码 10 分钟内有效，仅可使用一次。</p>',
          '<p style="margin:0;color:#8a8a8a;font-size:13px;line-height:1.7">如果不是你本人操作，请忽略本邮件，你的账号不会被登录。</p>',
          '</td></tr>',
          '<tr><td style="padding:20px 28px 26px"><div style="border-top:1px solid #eee9df;padding-top:16px;color:#9a9a9a;font-size:12px;line-height:1.7">此邮件由 MengBot Cloud 自动发送，请勿直接回复。<br>MengBot · 云端账号</div></td></tr>',
          '</table></div>',
        ].join("");
        await sendMailTo(settings.notify.email, email, "MengBot Cloud 登录验证码", text, html);
        return json(res, 200, { ok: true, resendAfter: 60 });
      } catch (error) {
        return json(res, 502, { error: "验证码发送失败：" + (error instanceof Error ? error.message : String(error)) });
      }
    }
    if (url.pathname === "/api/auth/email/verify" && req.method === "POST") {
      try {
        const body = JSON.parse(await readBody(req)) as { email?: string; code?: string };
        const email = String(body.email ?? "").trim().toLowerCase();
        const code = String(body.code ?? "").trim();
        const verdict = await consumeEmailCode(email, code);
        if (!verdict.ok) return json(res, verdict.status, { error: verdict.error });
        let userRow = (await pool.query("select id, email, name, created_at, last_login_at, disabled from users where email = $1", [email])).rows[0];
        if (userRow?.disabled) return json(res, 403, { error: "账号已被禁用，请联系管理员" });
        if (!userRow) {
          const id = "usr_" + randomBytes(8).toString("hex");
          userRow = (await pool.query("insert into users (id, email, name, password_hash) values ($1,$2,$3,$4) returning id, email, name, created_at", [id, email, email.split("@")[0]!, hashPassword(randomBytes(24).toString("base64url"))])).rows[0];
        } else {
          await pool.query("update users set last_login_at = now() where id = $1", [userRow.id]);
        }
        const emailUser = accountView((await pool.query("select id, email, name, created_at, last_login_at from users where id = $1", [userRow.id])).rows[0] as never);
        await claimOrdersFor(emailUser);
        void maybeAlertLogin(emailUser.id, emailUser.email, emailUser.name, ip, String(req.headers["user-agent"] ?? ""));
        const token = await createSession(userRow.id as string, ip, String(req.headers["user-agent"] ?? ""));
        setSessionCookie(res, token);
        return json(res, 200, { token, user: accountView(userRow as never) });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (url.pathname === "/api/auth/register" && req.method === "POST") {
      try {
        if (overRate("register:" + ip, 5, 3_600_000)) return json(res, 429, { error: "注册过于频繁，请稍后再试" });
        const body = JSON.parse(await readBody(req)) as { email?: string; password?: string; name?: string; code?: string };
        const email = String(body.email ?? "").trim().toLowerCase();
        const password = String(body.password ?? "");
        const name = String(body.name ?? "").trim();
        const code = String(body.code ?? "").trim();
        if (!isEmailAddress(email)) return json(res, 400, { error: "请填写有效的邮箱" });
        if (password.length < 8) return json(res, 400, { error: "密码至少 8 位" });
        const exists = await pool.query("select 1 from users where email = $1", [email]);
        if (exists.rowCount) return json(res, 409, { error: "该邮箱已注册" });
        // Registration is only open to an address that proved it can receive mail: no code, no account.
        const verdict = await consumeEmailCode(email, code);
        if (!verdict.ok) return json(res, verdict.status, { error: verdict.error });
        const id = "usr_" + randomBytes(8).toString("hex");
        const inserted = await pool.query("insert into users (id, email, name, password_hash, password_set_at) values ($1,$2,$3,$4, now()) returning id, email, name, created_at", [id, email, name, hashPassword(password)]);
        const token = await createSession(id, ip, String(req.headers["user-agent"] ?? ""));
        setSessionCookie(res, token);
        return json(res, 200, { token, user: accountView(inserted.rows[0] as never) });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (url.pathname === "/api/auth/login" && req.method === "POST") {
      try {
        if (overRate("login:" + ip, 20, 60_000)) return json(res, 429, { error: "尝试次数过多，请稍后再试" });
        const body = JSON.parse(await readBody(req)) as { email?: string; password?: string };
        const email = String(body.email ?? "").trim().toLowerCase();
        const password = String(body.password ?? "");
        const found = await pool.query("select id, email, name, password_hash, created_at, last_login_at, disabled, password_login_enabled from users where email = $1", [email]);
        const row = found.rows[0] as { id: string; password_hash: string; disabled?: boolean; password_login_enabled?: boolean } | undefined;
        if (row?.disabled) return json(res, 403, { error: "账号已被禁用，请联系管理员" });
        if (!row || !verifyPassword(password, row.password_hash)) return json(res, 401, { error: "邮箱或密码不正确" });
        if (row.password_login_enabled === false) return json(res, 401, { error: "请使用 Cloud 授权登录" });
        await pool.query("update users set last_login_at = now() where id = $1", [row.id]);
        const loginUser = accountView((await pool.query("select id, email, name, created_at, last_login_at from users where id = $1", [row.id])).rows[0] as never);
        await claimOrdersFor(loginUser);
        void maybeAlertLogin(loginUser.id, loginUser.email, loginUser.name, ip, String(req.headers["user-agent"] ?? ""));
        const token = await createSession(row.id, ip, String(req.headers["user-agent"] ?? ""));
        setSessionCookie(res, token);
        const user = accountView((await pool.query("select id, email, name, created_at, last_login_at from users where id = $1", [row.id])).rows[0] as never);
        return json(res, 200, { token, user });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
  // 站内弹窗的客户端入口：未读列表与标记已读（只动自己的行）。
  // 浏览器用会话 Cookie；桌面端拿不到这个域的 Cookie，改用它已持有的 Cloud 访问令牌。
  if (url.pathname === "/api/auth/inbox" && req.method === "GET") {
    const inboxUser = (await sessionUser(req)) ?? (await bearerCloudUser(req));
    if (!inboxUser) return json(res, 401, { error: "未登录" });
    if (!pool) return json(res, 200, { items: [] });
    return json(res, 200, { items: await readInboxPopups(pool, inboxUser.id, { limit: url.searchParams.get("limit") }) });
  }
  if (url.pathname === "/api/auth/inbox/read" && req.method === "POST") {
    const inboxUser = (await sessionUser(req)) ?? (await bearerCloudUser(req));
    if (!inboxUser) return json(res, 401, { error: "未登录" });
    if (!pool) return json(res, 200, { ok: true, updated: 0 });
    let readBody2: { ids?: unknown };
    try {
      readBody2 = JSON.parse(await readBody(req, 16 * 1024)) as { ids?: unknown };
    } catch {
      return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
    }
    const ids = Array.isArray(readBody2.ids) ? readBody2.ids.map(String) : [];
    return json(res, 200, { ok: true, updated: await markInboxPopupsRead(pool, inboxUser.id, ids) });
  }
  if (url.pathname === "/api/auth/me" && req.method === "GET") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      // A token kept in a page's localStorage predates the shared cookie: put the same session into it, so /account's
      // return trip and /cloud/desktop's signed-in check agree with the page that just proved who it is.
      const presented = bearerToken(req);
      if (presented && !cookieValue(req.headers.cookie, SESSION_COOKIE)) setSessionCookie(res, presented);
      return json(res, 200, { user });
    }
    if (url.pathname === "/api/auth/logout" && req.method === "POST") {
      const token = bearerToken(req) ?? cookieValue(req.headers.cookie, SESSION_COOKIE);
      if (token) await pool.query("update user_sessions set revoked = true where token_hash = $1", [hashToken(token)]);
      clearSessionCookie(res);
      return json(res, 200, { ok: true });
    }
    if (url.pathname === "/api/auth/orders" && req.method === "GET") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      if (!pool) return json(res, 200, { orders: [] });
      await claimOrdersFor(user);
      const result = await pool.query("select id, sku, kind, price_fen, status, code, refunded_fen, created_at, paid_at from orders where user_id = $1 or lower(email) = lower($2) order by created_at desc limit 50", [user.id, user.email]);
      return json(res, 200, { orders: result.rows });
    }
    if (url.pathname === "/api/auth/plan" && req.method === "GET") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      if (!pool) return json(res, 200, { plan: null, caps: null, orders: [], subscription: null, unlocks: UNLOCK_CATALOG });
      await claimOrdersFor(user);
      const result = await pool.query("select id, sku, price_fen, refunded_fen, code, paid_at from orders where (user_id = $1 or lower(email) = lower($2)) and status = 'paid' order by paid_at desc", [user.id, user.email]);
      const rows = result.rows as Array<{ id: string; sku: string; price_fen: number; refunded_fen: number; code: string | null; paid_at: string }>;
      // Monthly plans have no signed code: their running term comes from the paid orders themselves, so a confirmed
      // payment shows up here (and on the account page) without anyone toggling a flag.
      const subscription = currentSubscription(rows.map((row) => ({ sku: row.sku, priceFen: row.price_fen, refundedFen: row.refunded_fen, paidAt: row.paid_at })));
      const caps: Record<string, number | null> = { bots: 0, apps: 0, tasks: 0, devices: 0 };
      let best: { sku: UnlockSku; label: string; priceFen: number } | null = null;
      let totalFen = 0;
      for (const row of rows) {
        totalFen += row.price_fen - (row.refunded_fen ?? 0);
        const entry = UNLOCK_SKUS[row.sku as UnlockSku];
        if (!entry) continue;
        if (!best || entry.priceFen > best.priceFen) best = { sku: row.sku as UnlockSku, label: entry.label, priceFen: entry.priceFen };
        for (const key of ["bots", "apps", "tasks", "devices"] as const) {
          const value = entry[key];
          if (value === null) caps[key] = null;
          else if (caps[key] !== null) caps[key] = Math.max(caps[key] as number, value);
        }
      }
      return json(res, 200, {
        plan: best ? { sku: best.sku, label: best.label } : null,
        caps: best ? caps : null,
        totalFen,
        subscription,
        unlocks: UNLOCK_CATALOG,
        orders: rows.map((row) => ({ id: row.id, sku: row.sku, code: row.code, paidAt: row.paid_at })),
      });
    }
    if (url.pathname === "/api/auth/login-history" && req.method === "GET") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      if (!pool) return json(res, 200, { history: [] });
      const result = await pool.query("select id, created_at, expires_at, revoked, ip, user_agent from user_sessions where user_id = $1 order by created_at desc limit 20", [user.id]);
      return json(res, 200, { history: result.rows });
    }
    if (url.pathname === "/api/auth/profile" && req.method === "PATCH") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      const body = JSON.parse(await readBody(req)) as { name?: string };
      const name = String(body.name ?? "").trim().slice(0, 40);
      await pool.query("update users set name = $2 where id = $1", [user.id, name]);
      return json(res, 200, { ok: true, user: { ...user, name: name || user.email.split("@")[0] } });
    }
    if (url.pathname === "/api/auth/avatar" && req.method === "POST") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "请先登录" });
      try {
        const body = JSON.parse(await readBody(req)) as { dataUrl?: string };
        const dataUrl = String(body.dataUrl ?? "");
        if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) return json(res, 400, { error: "头像格式不支持" });
        if (dataUrl.length > 400_000) return json(res, 400, { error: "头像太大" });
        await pool.query("update users set avatar_url = $1 where id = $2", [dataUrl, user.id]);
        return json(res, 200, { avatarUrl: dataUrl });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (url.pathname === "/api/auth/sessions" && req.method === "GET") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      const token = bearerToken(req) ?? "";
      const result = await pool.query("select id, created_at, expires_at, ip, user_agent from user_sessions where user_id = $1 and revoked = false and expires_at > now() order by created_at desc", [user.id]);
      const current = await pool.query("select id from user_sessions where token_hash = $1", [hashToken(token)]);
      const currentId = current.rows[0]?.id;
      return json(res, 200, { sessions: result.rows.map((row) => ({ ...row, current: row.id === currentId })) });
    }
    if (url.pathname === "/api/auth/sessions/revoke" && req.method === "POST") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      const body = JSON.parse(await readBody(req)) as { id?: string; all?: boolean };
      if (body.all) await pool.query("update user_sessions set revoked = true where user_id = $1", [user.id]);
      else if (body.id) await pool.query("update user_sessions set revoked = true where user_id = $1 and id = $2", [user.id, String(body.id)]);
      return json(res, 200, { ok: true });
    }
    // Forgotten password: the same email code that signs in, no old password needed. Resetting ends every session
    // and desktop device, so a stolen password cannot keep a foothold.
    if (url.pathname === "/api/auth/password/reset" && req.method === "POST") {
      try {
        const body = JSON.parse(await readBody(req)) as { email?: string; code?: string; password?: string };
        const email = String(body.email ?? "").trim().toLowerCase();
        const code = String(body.code ?? "").trim();
        const password = String(body.password ?? "");
        if (!isEmailAddress(email)) return json(res, 400, { error: "请填写有效的邮箱" });
        if (password.length < 8) return json(res, 400, { error: "新密码至少 8 位" });
        const account = await pool.query("select id from users where email = $1", [email]);
        const user = account.rows[0] as { id: string } | undefined;
        if (!user) return json(res, 404, { error: "该邮箱还没有账号，请先注册或直接用邮箱验证码登录" });
        const verdict = await consumeEmailCode(email, code);
        if (!verdict.ok) return json(res, verdict.status, { error: verdict.error });
        await pool.query("update users set password_hash = $2, password_set_at = now(), password_login_enabled = true where id = $1", [user.id, hashPassword(password)]);
        await pool.query("update user_sessions set revoked = true where user_id = $1", [user.id]);
        await ensureDeviceSchema();
        await pool.query("update device_tokens set revoked = true where user_id = $1", [user.id]);
        return json(res, 200, { ok: true });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (url.pathname === "/api/auth/devices" && req.method === "GET") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      const token = bearerToken(req) ?? "";
      const result = await pool.query("select device_id, device_name, created_at, expires_at from device_tokens where user_id = $1 and revoked = false and expires_at > now() order by created_at desc", [user.id]);
      const current = await pool.query("select device_id from device_tokens where token_hash = $1", [hashToken(token)]);
      const currentId = current.rows[0]?.device_id;
      return json(res, 200, { devices: (result.rows as Array<{ device_id: string }>).map((row) => ({ ...row, current: row.device_id === currentId })) });
    }
    if (url.pathname === "/api/auth/devices/revoke" && req.method === "POST") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      const body = JSON.parse(await readBody(req)) as { id?: string };
      if (body.id) await pool.query("update device_tokens set revoked = true where user_id = $1 and device_id = $2", [user.id, String(body.id)]);
      return json(res, 200, { ok: true });
    }

    /* ---- 模型点数：优先读网关真实余额；网关不可达回退本地 credit_ledger ---- */
    if (url.pathname === "/api/auth/credits" && req.method === "GET") {
      const creditUser = await sessionUser(req);
      if (!creditUser) return json(res, 401, { error: "未登录" });
      if (!pool) return json(res, 200, { balance: 0, nextExpiry: null, source: "local" });
      await ensureReady();
      const sum = await pool.query("select coalesce(sum(delta),0)::int as balance, min(expires_at) filter (where expires_at > now() and delta > 0) as next from credit_ledger where user_id = $1 and (expires_at is null or expires_at > now())", [creditUser.id]);
      const row = sum.rows[0] as { balance: number; next: string | null } | undefined;
      const local = { balance: row?.balance ?? 0, nextExpiry: row?.next ?? null, source: "local" as const };

      const baseUrl = String(process.env.CREDITS_GRANT_URL ?? "").trim();
      const secret = String(process.env.CREDITS_GRANT_SECRET ?? "").trim();
      if (baseUrl && secret) {
        const identity = await resolveGatewayIdentity(pool, { userId: creditUser.id, email: creditUser.email });
        if (!("error" in identity)) {
          const remote = await fetchGatewayCredits({ baseUrl, secret, gatewayUserId: identity.gatewayUserId });
          if (remote.ok) {
            return json(res, 200, {
              balance: Math.round(remote.points * 100) / 100,
              nextExpiry: remote.nextExpiry,
              source: "gateway",
            });
          }
          console.warn("[credits] 账户页读网关余额失败，回退本地账本：" + remote.code);
        }
      }
      return json(res, 200, local);
    }
    /* ---- 团队席位：买了多少、什么时候到期（机器由运营按席位开） ---- */
    if (url.pathname === "/api/auth/team-seats" && req.method === "GET") {
      const seatUser = await sessionUser(req);
      if (!seatUser) return json(res, 401, { error: "未登录" });
      if (!pool) return json(res, 200, { seats: [] });
      await ensureReady();
      const rows = await pool.query(
        "select sku, kind, seats, expires_at, status from team_seats where owner_id = $1 and status = 'active' order by created_at desc",
        [seatUser.id],
      );
      const seats = (rows.rows as Array<{ sku: string; kind: string; seats: number; expires_at: string; status: string }>);
      const total = seats.filter((r) => new Date(r.expires_at).getTime() > Date.now()).reduce((n, r) => n + Number(r.seats), 0);
      return json(res, 200, { total, seats });
    }
    /* ---- 第三方云桌面（订阅自带的租用实例，跑在第三方厂商那边） ---- */
    if (url.pathname === "/api/auth/cloud-desktops" && req.method === "GET") {
      const cloudUser = await sessionUser(req);
      if (!cloudUser) return json(res, 401, { error: "未登录" });
      if (!pool) return json(res, 200, { desktops: [] });
      await ensureReady();
      return json(res, 200, { desktops: (await listDesktops(pool, cloudUser.id)).map(desktopView) });
    }
    const cloudAction = url.pathname.match(/^\/api\/auth\/cloud-desktops\/([^/]+)\/(start|stop|reconnect)$/);
    if (cloudAction && req.method === "POST") {
      const cloudUser = await sessionUser(req);
      if (!cloudUser) return json(res, 401, { error: "未登录" });
      if (!pool) return json(res, 503, { error: "需要数据库" });
      await ensureReady();
      const row = await findDesktop(pool, cloudAction[1]!);
      if (!row || row.user_id !== cloudUser.id) return json(res, 404, { error: "云桌面不存在" });
      const action = cloudAction[2]!;
      const next = action === "start"
        ? await resumeDesktop(pool, cloudDesktopProvider, row.id)
        : action === "stop"
          ? await suspendDesktop(pool, cloudDesktopProvider, row.id)
          : await refreshDesktop(pool, cloudDesktopProvider, row.id);
      return json(res, 200, { desktop: next ? desktopView(next) : null });
    }
    // 账号页要区分「还没设过密码」和「改密码」：前者由已登录会话直接设置（邮箱验证码注册的
    // 账号本来就没有密码），后者必须给出当前密码。
    if (url.pathname === "/api/auth/password" && req.method === "GET") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      const row = (await pool.query("select password_set_at, password_login_enabled from users where id = $1", [user.id])).rows[0] as
        | { password_set_at: string | Date | null; password_login_enabled?: boolean }
        | undefined;
      return json(res, 200, {
        hasPassword: Boolean(row?.password_set_at),
        passwordLoginEnabled: row?.password_login_enabled !== false,
      });
    }
    if (url.pathname === "/api/auth/password" && req.method === "POST") {
      const user = await sessionUser(req);
      if (!user) return json(res, 401, { error: "未登录" });
      // scrypt is deliberately slow: a stolen session must not be able to grind guesses at this route.
      if (overRate("password:" + user.id, 10, 3_600_000)) return json(res, 429, { error: "操作过于频繁，请稍后再试" });
      let body: { oldPassword?: string; newPassword?: string };
      try {
        body = JSON.parse(await readBody(req, 16 * 1024)) as { oldPassword?: string; newPassword?: string };
      } catch {
        return json(res, 400, { error: "请求格式不对", code: "invalid_body" });
      }
      const oldPassword = String(body.oldPassword ?? "");
      const newPassword = String(body.newPassword ?? "");
      const row = (await pool.query("select password_hash, password_set_at from users where id = $1", [user.id])).rows[0] as
        | { password_hash: string; password_set_at: string | Date | null }
        | undefined;
      if (!row) return json(res, 404, { error: "账号不存在" });
      const hasPassword = Boolean(row.password_set_at);
      if (!hasPassword) {
        // A random hash backs accounts that never chose one; the session is the proof here.
        const problem = passwordChangeProblem({ hasPassword, newPassword, oldPasswordMatches: false, newPasswordMatchesOld: false });
        if (problem) return json(res, problem.status, { error: problem.error });
      } else {
        const oldPasswordMatches = verifyPassword(oldPassword, row.password_hash);
        const newPasswordMatchesOld = oldPasswordMatches && verifyPassword(newPassword, row.password_hash);
        const problem = passwordChangeProblem({ hasPassword, newPassword, oldPasswordMatches, newPasswordMatchesOld });
        if (problem) return json(res, problem.status, { error: problem.error });
      }
      // Setting one also lifts the "Cloud 授权登录 only" flag an imported account may carry: the person
      // just chose a password, so email + password must actually work.
      await pool.query(
        "update users set password_hash = $2, password_set_at = now(), password_login_enabled = true where id = $1",
        [user.id, hashPassword(newPassword)],
      );
      // A changed password ends every other session and desktop device; this browser gets a fresh one.
      await ensureDeviceSchema();
      await pool.query("update user_sessions set revoked = true where user_id = $1", [user.id]);
      await pool.query("update device_tokens set revoked = true where user_id = $1", [user.id]);
      const token = await createSession(user.id, ip, String(req.headers["user-agent"] ?? ""));
      setSessionCookie(res, token);
      return json(res, 200, { ok: true, token, hasPassword: true });
    }
    return json(res, 404, { error: "not found" });
  }
  if (req.method === "GET" && url.pathname === "/health") {
    return json(res, 200, { ok: true, mode: channelMode(), configured: Boolean(keyPem) && channelMode() !== "none" });
  }
  const qrRaw = url.pathname.match(/^\/qr-image\/(wechat|alipay)$/);
  if (req.method === "GET" && qrRaw) {
    const file = qrRaw[1] === "wechat" ? settings.payment.qrWechat : settings.payment.qrAlipay;
    if (!file || !existsSync(file)) return json(res, 404, { error: "not found" });
    res.writeHead(200, { "content-type": file.endsWith(".png") ? "image/png" : "image/jpeg", "cache-control": "no-store" });
    return res.end(readFileSync(file));
  }
  if (req.method === "GET" && url.pathname === "/icon.png") {
    res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=86400" });
    return res.end(appIcon);
  }
  if (req.method === "GET" && (url.pathname === "/cloud/desktop" || url.pathname === "/cloud/desktop/")) {
    // One sign-in for the whole Cloud: a visitor with no session is sent to /account, which signs in and comes back
    // here with ?next=, instead of the device page running a second login form of its own.
    if (pool && !(await sessionUser(req))) {
      const next = url.pathname + url.search;
      res.writeHead(302, { location: "/account?next=" + encodeURIComponent(next), "cache-control": "no-store" });
      return res.end();
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(devicePage);
  }
  if (req.method === "GET" && (url.pathname === "/register" || url.pathname === "/register/")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(registerPage);
  }
  // /cloud 曾是一个独立的“云端控制台”，与 /account 有 70% 面板重复（方案 / 订单 / 设备 / 会话 / 登录记录）。
  // 现在只有 /account 一个中枢：/cloud 保留为入口别名，旧书签与桌面端链接不会 404。
  // 注意 /cloud/desktop 是设备授权页，路由在上面，不受这条影响。
  if (req.method === "GET" && (url.pathname === "/cloud" || url.pathname === "/cloud/")) {
    res.writeHead(302, { location: "/account", "cache-control": "no-store" });
    return res.end();
  }
  if (req.method === "GET" && (url.pathname === "/pricing" || url.pathname === "/pricing/")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(pricingPage);
  }
  if (req.method === "GET" && (url.pathname === "/account" || url.pathname === "/account/")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(accountPage);
  }
  if (req.method === "GET" && (url.pathname === "/merchant" || url.pathname === "/merchant/")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    if (!MERCHANT_SELF_SERVICE) {
      return res.end("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><title>商户接入暂停 · MengBot</title>" +
        "<body style=\"font-family:system-ui,sans-serif;max-width:640px;margin:12vh auto;padding:0 24px;line-height:1.7;color:#111\">" +
        "<h1 style=\"font-size:24px\">商户自助接入暂停</h1>" +
        "<p>MengBot 正在专注个人版与团队版的稳定性，商户自助接入暂时关闭。</p>" +
        "<p>已有商户的订阅查询与权益接口不受影响。如需合作，请联系平台管理员。</p>" +
        "<p><a href=\"/account\">返回账号页</a></p></body></html>");
    }
    return res.end(merchantPage());
  }
  // 商户自助轮换凭据：只有该商户的 admin 成员能换；旧凭据立即失效。
  if (req.method === "POST" && url.pathname === "/api/merchant/rotate") {
    if (!MERCHANT_SELF_SERVICE) return json(res, 403, { error: "商户自助接入已暂停", code: "merchant_self_service_paused" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    const me = await sessionUser(req);
    if (!me) return json(res, 401, { error: "请先登录" });
    let body: { merchantId?: string } = {};
    try { body = JSON.parse(await readBody(req)) as { merchantId?: string }; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const merchantId = String(body.merchantId ?? "").trim();
    if (!merchantId) return json(res, 400, { error: "缺少商户" });
    const member = await pool.query(
      "select 1 from merchant_members where merchant_id = $1 and lower(email) = lower($2) and role = 'admin'",
      [merchantId, me.email],
    );
    if (!member.rowCount) return json(res, 403, { error: "你不是这个商户的管理员" });
    const key = "mbz_" + randomBytes(24).toString("base64url");
    const updated = await pool.query("update merchants set key_hash = $2, key_prefix = $3 where id = $1 returning id", [merchantId, hashToken(key), key.slice(0, 8)]);
    if (!updated.rowCount) return json(res, 404, { error: "商户不存在" });
    auditAdmin(req, "merchant.rotate", "merchant", merchantId, { by: me.email });
    return json(res, 200, { ok: true, merchantId, credential: key });
  }
  if (req.method === "POST" && url.pathname === "/api/merchant/register") {
    if (!MERCHANT_SELF_SERVICE) return json(res, 403, { error: "商户自助接入已暂停", code: "merchant_self_service_paused" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    const me = await sessionUser(req);
    if (!me) return json(res, 401, { error: "请先用 MengBot 账号登录" });
    let body: { name?: string; planSku?: string; kind?: string } = {};
    try { body = JSON.parse(await readBody(req)) as { name?: string; planSku?: string; kind?: string }; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const name = String(body.name ?? "").trim().slice(0, 60);
    if (!name) return json(res, 400, { error: "请填写商户名称" });
    // kind：business = 商户托管；client = 给 bot 客户端订阅用的主体（客户端配置 merchant_id + 凭据）。
    const kind = body.kind === "client" ? "client" : "business";
    const planSku = String(body.planSku ?? (kind === "client" ? "sub-pro" : "sub-merchant")).trim();
    if (!SUBSCRIPTION_PLANS[planSku] || !String(SUBSCRIPTION_PLANS[planSku]!.tier).startsWith("merchant")) {
      return json(res, 400, { error: "套餐不对" });
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
    const id = slug || "merchant-" + randomBytes(4).toString("hex");
    const existing = await pool.query("select id from merchants where id = $1", [id]);
    if (existing.rowCount) return json(res, 409, { error: "这个商户标识已被占用，换个名称" });
    // 自助注册只进入待审核：不生成凭据、不写成员，OIDC 也不会把未审核商户带进 claims。
    await pool.query("insert into merchants (id, name, owner_email, plan_sku, status, kind) values ($1,$2,$3,$4,'pending',$5)",
      [id, name, me.email, planSku, kind]);
    auditAdmin(req, "merchant.self_register", "merchant", id, { name, planSku, email: me.email, status: "pending" });
    opsAlert("商户申请待审核", ["名称：" + name, "申请人：" + me.email, "套餐：" + planSku, "标识：" + id], req);
    return json(res, 200, {
      ok: true, pending: true, id, name, planSku, kind,
      message: "已提交审核；通过后登录可领取一次商户凭据",
    });
  }
  // 审核通过后，商户本人在商户页领取一次 mbz_ 凭据；凭据只在这里明文返回一次。
  if (req.method === "POST" && url.pathname === "/api/merchant/claim") {
    if (!MERCHANT_SELF_SERVICE) return json(res, 403, { error: "商户自助接入已暂停", code: "merchant_self_service_paused" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    const me = await sessionUser(req);
    if (!me) return json(res, 401, { error: "请先登录" });
    let body: { merchantId?: string } = {};
    try { body = JSON.parse(await readBody(req)) as { merchantId?: string }; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const requested = String(body.merchantId ?? "").trim();
    const rows = requested
      ? await pool.query("select id, name, status, key_hash, kind, plan_sku from merchants where id = $1 and lower(owner_email) = lower($2)", [requested, me.email])
      : await pool.query("select id, name, status, key_hash, kind, plan_sku from merchants where lower(owner_email) = lower($1) order by created_at desc", [me.email]);
    if (!rows.rowCount) return json(res, 404, { error: "没有找到你的商户申请" });
    const active = rows.rows.find((row) => (row as { status?: string }).status === "active") as
      { id: string; name: string; key_hash?: string | null; kind?: string; plan_sku?: string } | undefined;
    if (!active) {
      const pending = rows.rows.some((row) => (row as { status?: string }).status === "pending");
      return json(res, pending ? 409 : 403, { error: pending ? "申请还在审核中" : "申请未通过" });
    }
    if (active.key_hash) return json(res, 409, { error: "凭据已领取；如需轮换请用轮换接口" });
    const key = "mbz_" + randomBytes(24).toString("base64url");
    const updated = await pool.query("update merchants set key_hash = $2, key_prefix = $3 where id = $1 and key_hash is null returning id", [active.id, hashToken(key), key.slice(0, 8)]);
    if (!updated.rowCount) return json(res, 409, { error: "凭据已被领取" });
    auditAdmin(req, "merchant.claim", "merchant", active.id, { by: me.email });
    const planSku = String(active.plan_sku ?? (active.kind === "client" ? "sub-pro" : "sub-merchant"));
    return json(res, 200, {
      ok: true, merchantId: active.id, name: active.name, credential: key,
      subscribeUrl: "/subscribe?view=" + (active.kind === "client" ? "client" : "merchant") +
        "&sku=" + encodeURIComponent(planSku) + "&merchant=" + encodeURIComponent(active.id) + "&source=" + encodeURIComponent(active.id),
    });
  }
  if (req.method === "GET" && (url.pathname === "/subscribe" || url.pathname === "/subscribe/")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(subscribePage);
  }
  // The same client-pullable files the storefront serves, mirrored from the image: one host for index and files.
  if (req.method === "GET" && url.pathname.startsWith("/files/")) {
    const relative = marketFilePath(decodeURIComponent(url.pathname.slice("/files/".length)));
    if (!relative) return json(res, 404, { error: "not found" });
    try {
      const body = readFileSync(join(marketDir, "files", ...relative.split("/")));
      res.writeHead(200, { "content-type": marketFileContentType(relative), "cache-control": "public, max-age=300" });
      return res.end(body);
    } catch {
      return json(res, 404, { error: "not found" });
    }
  }
  if (req.method === "GET" && url.pathname === "/users-admin.js") {
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
    return res.end(usersAdminJs);
  }
  if (req.method === "GET" && url.pathname === "/api-admin.js") {
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
    return res.end(apiAdminJs);
  }
  if (req.method === "GET" && url.pathname === "/market-admin.js") {
    res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" });
    return res.end(marketAdminJs);
  }
  if (req.method === "GET" && url.pathname === "/site-admin.js") {
    res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" });
    return res.end(siteAdminJs);
  }
  if (req.method === "GET" && (url.pathname === "/unlock" || url.pathname === "/unlock/")) {
    // The focused unlock-code purchase page, opened in the subscribe page's payment popup.
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(buyPage);
  }
  if (req.method === "GET" && url.pathname === "/") {
    const host = String(req.headers.host ?? "").toLowerCase();
    if (host.startsWith("admin.")) {
      res.writeHead(200, ADMIN_PAGE_HEADERS);
      return res.end(adminPage);
    }
    // accounts 是账号域：根就是「登录 / 我的账号」。以前这里跟 pay 一样一律 302 到 /subscribe，
    // 打开 accounts.mengbot.com.cn 会像进了订阅页，登录入口反而要自己猜。
    if (host.startsWith("accounts.")) {
      res.writeHead(302, { location: "/account", "cache-control": "no-store" });
      return res.end();
    }
    // The bare pay storefront is retired: plans live at /subscribe, the unlock page at /unlock.
    res.writeHead(302, { location: "/subscribe", "cache-control": "no-store" });
    return res.end();
  }
  if (req.method === "GET" && url.pathname === "/admin") {
    // The console lives on admin.mengbot.com.cn; the public pay host never serves it.
    if (String(req.headers.host ?? "").startsWith("pay.")) return json(res, 404, { error: "not found" });
    res.writeHead(200, ADMIN_PAGE_HEADERS);
    return res.end(adminPage);
  }
  if (req.method === "GET" && url.pathname === "/auth/cloud/start") {
    const silent = url.searchParams.get("silent") === "1";
    const state = randomBytes(16).toString("base64url");
    const verifier = randomBytes(48).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const next = url.searchParams.get("next") || "/";
    // as=user：这条路建的是「用户会话」（给商户页/购买页/官网登录用），不是管理台会话。
    const asUser = url.searchParams.get("as") === "user";
    // 官网这类另一个域名的页面：只认白名单里的站点，回来后先给一个「确认授权」页，符合预期才跳走。
    const back = asUser ? allowedReturnUrl(url.searchParams.get("return")) : "";
    const payload = Buffer.from(JSON.stringify({ state, verifier, silent, next, kind: asUser ? "user" : "admin", ...(back ? { back } : {}) })).toString("base64url");
    const signature = createHmac("sha256", adminSecret).update(payload).digest("base64url");
    res.setHeader("set-cookie", "pay_oidc=" + encodeURIComponent(payload + "." + signature) + "; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=600" + (String(req.headers.host || "").startsWith("admin.") ? "; Secure" : ""));
    const issuer = (process.env.OIDC_ISSUER || "https://accounts.mengbot.com.cn").replace(/\/+$/, "");
    // 用户级登录回到当前域名（pay 域的回调已在 admin 客户端的白名单里）；管理台仍回 admin 域。
    const host = String(req.headers.host || "").toLowerCase();
    const callback = asUser
      ? "https://" + (host || "pay.mengbot.com.cn") + "/auth/callback"
      : process.env.ADMIN_OIDC_CALLBACK || "https://admin.mengbot.com.cn/auth/callback";
    const authorize = new URL(issuer + "/auth");
    authorize.searchParams.set("client_id", "admin");
    authorize.searchParams.set("redirect_uri", callback);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("scope", "openid profile email");
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("code_challenge", challenge);
    authorize.searchParams.set("code_challenge_method", "S256");
    if (silent) authorize.searchParams.set("prompt", "none");
    res.writeHead(302, { location: authorize.toString() });
    return res.end();
  }
  // 登录完成后的「确认授权」页：点一下才回到官网，避免登录即被带去别的页面。
  // 放在 /confirm 而不是 /auth/confirm：/auth/* 整段是 OIDC provider 的，写在那里会被它先吃掉（返回 400）。
  if (req.method === "GET" && url.pathname === "/confirm") {
    const target = allowedReturnUrl(url.searchParams.get("to"));
    if (!target) {
      res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
      return res.end("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><title>回跳地址不对</title><body style=\"font-family:system-ui;background:#111;color:#eee;padding:40px\"><h1>回跳地址不对</h1><p>这次登录没有带合法的返回地址，直接去账号页看看。</p><p><a style=\"color:#7aa2ff\" href=\"https://cloud.mengbot.com.cn/account\">打开账号页</a></p></body></html>");
    }
    const safe = target.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>确认授权</title>" +
      "<body style=\"font-family:system-ui,-apple-system,'PingFang SC',sans-serif;background:#f6f4ef;color:#0b0d10;display:grid;place-items:center;min-height:100vh;margin:0\">" +
      "<main style=\"max-width:440px;padding:28px;border-radius:18px;background:#fff;border:1px solid #e6e0d4;box-shadow:0 18px 48px rgba(11,13,16,.12)\">" +
      "<h1 style=\"margin:0 0 8px;font-size:19px\">已登录，确认回到原页面？</h1>" +
      "<p style=\"margin:0 0 16px;font-size:13px;line-height:1.7;color:#5b5448\">你要回到 <code style=\"word-break:break-all\">" + safe + "</code>。确认后才会跳转。</p>" +
      "<div style=\"display:flex;gap:10px;flex-wrap:wrap\">" +
      "<a href=\"" + safe + "\" style=\"padding:10px 16px;border-radius:10px;background:#0b0d10;color:#fff;text-decoration:none;font-size:13px\">确认，回到原页面</a>" +
      "<a href=\"https://cloud.mengbot.com.cn/account\" style=\"padding:10px 16px;border-radius:10px;border:1px solid #d9d2c4;color:#0b0d10;text-decoration:none;font-size:13px\">先看我的账号</a>" +
      "</div></main></body></html>");
  }
  if (req.method === "GET" && url.pathname === "/auth/callback") {
    const issuer = (process.env.OIDC_ISSUER || "https://accounts.mengbot.com.cn").replace(/\/+$/, "");
    const callback = process.env.ADMIN_OIDC_CALLBACK || "https://admin.mengbot.com.cn/auth/callback";
    const raw = cookieValue(req.headers.cookie, "pay_oidc");
    let saved: { state?: string; verifier?: string; silent?: boolean; next?: string; kind?: string; back?: string } | null = null;
    if (raw) {
      const [payload, sig] = raw.split(".");
      if (payload && sig) {
        const expected = createHmac("sha256", adminSecret).update(payload).digest("base64url");
        if (expected.length === sig.length && timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) {
          try { saved = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); } catch {}
        }
      }
    }
    const error = url.searchParams.get("error");
    if (error) {
      const target = saved?.silent ? "/admin?cloud=login_required" : "/admin?cloud=error";
      res.writeHead(302, { location: target });
      return res.end();
    }
    if (!saved?.state || saved.state !== url.searchParams.get("state") || !saved.verifier) return json(res, 400, { error: "登录状态已失效" });
    const code = url.searchParams.get("code");
    if (!code) return json(res, 400, { error: "缺少授权码" });
    // 用户级登录：换取 token → 读 /me → 建用户会话（不碰 admin_users）。
    if (saved.kind === "user") {
      const secret = process.env.OIDC_ADMIN_SECRET || "";
      const basic = Buffer.from("admin:" + secret).toString("base64");
      const tokenResponse = await fetch(issuer + "/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + basic },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: "https://" + String(req.headers.host || "pay.mengbot.com.cn").toLowerCase() + "/auth/callback",
          code_verifier: saved.verifier,
        }).toString(),
        signal: AbortSignal.timeout(15_000),
      });
      if (!tokenResponse.ok) return json(res, 401, { error: "登录失败，请重试" });
      const tokens = (await tokenResponse.json()) as { access_token?: string };
      if (!tokens.access_token) return json(res, 401, { error: "登录失败，请重试" });
      const meResponse = await fetch(issuer + "/me", { headers: { authorization: "Bearer " + tokens.access_token }, signal: AbortSignal.timeout(15_000) });
      if (!meResponse.ok) return json(res, 401, { error: "登录失败，请重试" });
      const me = (await meResponse.json()) as { sub?: string; email?: string; name?: string };
      const email = String(me.email || "").trim().toLowerCase();
      if (!email || !pool) return json(res, 400, { error: "账号信息不完整" });
      const found = await pool.query("select id, disabled from users where lower(email) = $1", [email]);
      let userId = (found.rows[0] as { id: string; disabled?: boolean } | undefined)?.id;
      if (userId && (found.rows[0] as { disabled?: boolean }).disabled) return json(res, 403, { error: "账号已被禁用" });
      if (!userId) {
        userId = "usr_" + randomBytes(8).toString("hex");
        await pool.query("insert into users (id, email, name, password_hash) values ($1,$2,$3,'!') on conflict (email) do nothing", [userId, email, String(me.name || email.split("@")[0])]);
        userId = (await pool.query("select id from users where lower(email) = $1", [email])).rows[0]!.id as string;
      }
      await pool.query("update users set last_login_at = now() where id = $1", [userId]);
      const sessionToken = await createSession(userId, String(req.socket.remoteAddress ?? ""), String(req.headers["user-agent"] ?? ""));
      setSessionCookie(res, sessionToken);
      const target = localNext(saved.next ?? null, "/account");
      // 回别的站点（官网）前先确认一次：登录 ≠ 授权跳走，页面自己点「确认」才回去。
      if (saved.back) {
        res.writeHead(302, { location: "/confirm?to=" + encodeURIComponent(saved.back), "cache-control": "no-store" });
        return res.end();
      }
      res.writeHead(302, { location: target, "cache-control": "no-store" });
      return res.end();
    }
    const secret = process.env.OIDC_ADMIN_SECRET || "";
    const basic = Buffer.from("admin:" + secret).toString("base64");
    const tokenResponse = await fetch(issuer + "/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + basic },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: callback, code_verifier: saved.verifier }),
    });
    if (!tokenResponse.ok) return json(res, 502, { error: "Cloud 登录失败" });
    const tokens = await tokenResponse.json() as { access_token?: string };
    if (!tokens.access_token) return json(res, 502, { error: "Cloud 登录失败" });
    const meResponse = await fetch(issuer + "/me", { headers: { authorization: "Bearer " + tokens.access_token } });
    if (!meResponse.ok) return json(res, 502, { error: "Cloud 身份读取失败" });
    const me = await meResponse.json() as { sub?: string; email?: string };
    const email = String(me.email || "").trim().toLowerCase();
    if (!pool || !email) return json(res, 403, { error: "没有权限" });
    const found = await pool.query("select id,email,role,disabled,session_version from admin_users where lower(email)=$1", [email]);
    const row = found.rows[0] as { id: string; email: string; role: string; disabled: boolean; session_version: number } | undefined;
    if (!row || row.disabled) {
      res.writeHead(403, { "content-type": "text/html; charset=utf-8" });
      return res.end("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><title>无权限</title><body style=\"font-family:system-ui;background:#111;color:#eee;padding:40px\"><h1>没有访问管理端的权限</h1><p>当前 Cloud 账号没有管理角色，请联系管理员分配角色。</p><p><a style=\"color:#7aa2ff\" href=\"/\">返回登录</a></p></body></html>");
    }
    const role = (ADMIN_ROLES as string[]).includes(row.role) ? row.role : "support";
    await pool.query("update admin_users set last_login_at = now() where id = $1", [row.id]);
    // This request already proved the password; the next one re-reads must_change_password from the row.
    adminActors.set(req, { id: row.id, email: row.email, role, legacy: false, mustChangePassword: false });
    setAdminCookie(res, signSession(Date.now() + ADMIN_SESSION_MS, adminSecret, role, row.email, row.id, row.session_version), ADMIN_SESSION_MS / 1000);
    auditAdmin(req, "admin.login.cloud", "admin", row.id);
    res.writeHead(302, { location: localNext(saved.next ?? null, "/") });
    return res.end();
  }
  if (req.method === "POST" && url.pathname === "/api/admin/login") {
    let body: { email?: string; password?: string } = {};
    try { body = JSON.parse(await readBody(req)) as { email?: string; password?: string }; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const given = String(body.password ?? "");
    const email = String(body.email ?? "").trim().toLowerCase();
    if (email) {
      if (!pool) return json(res, 400, { error: "账号服务未启用数据库" });
      const found = await pool.query("select id, email, password_hash, role, disabled, session_version from admin_users where email = $1", [email]);
      const row = found.rows[0] as { id: string; email: string; password_hash: string; role: string; disabled: boolean; session_version: number } | undefined;
      if (!row || row.disabled || !verifyPassword(given, row.password_hash)) return json(res, 401, { error: "邮箱或密码不正确" });
      const role = (ADMIN_ROLES as string[]).includes(row.role) ? row.role : "support";
      await pool.query("update admin_users set last_login_at = now() where id = $1", [row.id]);
      adminActors.set(req, { id: row.id, email: row.email, role, legacy: false, mustChangePassword: false });
      setAdminCookie(res, signSession(Date.now() + ADMIN_SESSION_MS, adminSecret, role, row.email, row.id, row.session_version), ADMIN_SESSION_MS / 1000);
      auditAdmin(req, "admin.login", "admin", row.id);
      return json(res, 200, { ok: true, role, email: row.email });
    }
    // The env password stays as the emergency super-admin way in, and still works when no admin_users exist.
    if (!adminPassword) return json(res, 400, { error: "管理后台未设置密码（PAY_ADMIN_PASSWORD）" });
    const a = Buffer.from(given);
    const b = Buffer.from(adminPassword);
    if (a.length !== b.length || !a.equals(b)) return json(res, 401, { error: "密码不对" });
    setAdminCookie(res, signSession(Date.now() + ADMIN_SESSION_MS, adminSecret, "super_admin", ""), ADMIN_SESSION_MS / 1000);
    return json(res, 200, { ok: true, role: "super_admin", email: "" });
  }
  // 管理台登录走 account：凭据在 users 表（与 account.mengbot.com.cn 同一套），授权在 admin_users。
  // 账号密码只校验一次，签发的仍是 pay_admin 会话；不新增任何账号体系。
  if (req.method === "POST" && url.pathname === "/api/admin/login-account") {
    let body: { email?: string; password?: string } = {};
    try { body = JSON.parse(await readBody(req)) as { email?: string; password?: string }; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const email = String(body.email ?? "").trim().toLowerCase();
    const given = String(body.password ?? "");
    if (!email || !given) return json(res, 400, { error: "请填写账号与密码" });
    if (!pool) return json(res, 400, { error: "账号服务未启用数据库" });
    const found = await pool.query("select id, email, password_hash, disabled, password_login_enabled from users where email = $1", [email]);
    const account = found.rows[0] as { id: string; password_hash: string; disabled?: boolean; password_login_enabled?: boolean } | undefined;
    if (!account || account.disabled || !verifyPassword(given, account.password_hash)) return json(res, 401, { error: "账号或密码不正确" });
    if (account.password_login_enabled === false) return json(res, 401, { error: "该账号只能用 Cloud 授权登录" });
    const admins = await pool.query("select id, email, role, disabled, session_version from admin_users where lower(email) = $1", [email]);
    const admin = admins.rows[0] as { id: string; email: string; role: string; disabled: boolean; session_version: number } | undefined;
    if (!admin || admin.disabled) return json(res, 403, { error: "该账号没有管理台权限，请联系超级管理员授权" });
    const role = (ADMIN_ROLES as string[]).includes(admin.role) ? admin.role : "support";
    await pool.query("update admin_users set last_login_at = now() where id = $1", [admin.id]);
    await pool.query("update users set last_login_at = now() where id = $1", [account.id]);
    adminActors.set(req, { id: admin.id, email: admin.email, role, legacy: false, mustChangePassword: false });
    setAdminCookie(res, signSession(Date.now() + ADMIN_SESSION_MS, adminSecret, role, admin.email, admin.id, admin.session_version), ADMIN_SESSION_MS / 1000);
    auditAdmin(req, "admin.login.account", "admin", admin.id);
    return json(res, 200, { ok: true, role, email: admin.email, via: "account" });
  }
  // Email-code login finishes here: /api/auth/email/verify has already set the account cookie; this endpoint
  // only turns that verified account into an admin session when the account actually holds a role.
  if (req.method === "POST" && url.pathname === "/api/admin/login-session") {
    const user = await sessionUser(req);
    if (!user) return json(res, 401, { error: "登录已失效，请重新输入邮箱验证码" });
    if (!pool) return json(res, 503, { error: "账号服务未启用数据库" });
    const found = await pool.query("select id, email, role, disabled, session_version from admin_users where lower(email) = $1", [user.email]);
    const admin = found.rows[0] as { id: string; email: string; role: string; disabled: boolean; session_version: number } | undefined;
    if (!admin || admin.disabled) return json(res, 403, { error: "该账号没有管理台权限，请联系超级管理员授权" });
    const role = (ADMIN_ROLES as string[]).includes(admin.role) ? admin.role : "support";
    await pool.query("update admin_users set last_login_at = now() where id = $1", [admin.id]);
    adminActors.set(req, { id: admin.id, email: admin.email, role, legacy: false, mustChangePassword: false });
    setAdminCookie(res, signSession(Date.now() + ADMIN_SESSION_MS, adminSecret, role, admin.email, admin.id, admin.session_version), ADMIN_SESSION_MS / 1000);
    auditAdmin(req, "admin.login.email", "admin", admin.id);
    return json(res, 200, { ok: true, role, email: admin.email, via: "email" });
  }
  if (req.method === "POST" && url.pathname === "/api/admin/logout") {
    setAdminCookie(res, "", 0);
    return json(res, 200, { ok: true });
  }
  // One-click hand-off to a sibling console (the prompt mall). The signed session is the identity everywhere; this
  // endpoint only re-signs a 5-minute ticket so the other origin can verify it with the same shared secret.
  if (req.method === "GET" && url.pathname === "/api/admin/sso") {
    const actor = await resolveAdminActor(req);
    if (!actor) return json(res, 401, { error: "请先在 MengBot 管理台登录" });
    if (passwordChangeRequired(actor, url.pathname)) {
      return json(res, 403, { error: "请先修改初始密码再使用控制台", code: "password_change_required" });
    }
    const own = adminSessionOf(req);
    let target: URL;
    try { target = new URL(String(url.searchParams.get("redirect") ?? "")); }
    catch { return json(res, 400, { error: "redirect 不合法" }); }
    const allowedHosts = new Set(["prompt.mengbot.com.cn", "prompt.mengbot.com.cn", "market.mengbot.com.cn", "market.mengbot.com.cn", "admin.mengbot.com.cn", "admin.mengbot.com.cn"]);
    if (target.protocol !== "https:" || !allowedHosts.has(target.hostname)) return json(res, 400, { error: "redirect 不在白名单" });
    const ticket = signSession(Date.now() + 5 * 60 * 1000, adminSecret, actor.role, actor.email, actor.id, own ? own.version : 0);
    target.hash = "sso=" + encodeURIComponent(ticket);
    res.writeHead(302, { location: target.toString(), "cache-control": "no-store" });
    return res.end();
  }
  if (req.method === "GET" && url.pathname === "/api/admin/session") {
    const actor = await resolveAdminActor(req);
    const hasAdmins = pool ? Boolean((await pool.query("select 1 from admin_users limit 1")).rowCount) : false;
    return json(res, 200, {
      ok: Boolean(actor),
      configured: Boolean(adminPassword) || hasAdmins,
      role: actor?.role ?? null,
      email: actor?.email ?? "",
      legacy: actor?.legacy ?? false,
      scopes: actor?.scopes ?? null,
      merchantId: actor?.merchantId ?? null,
      permissions: actor ? await rolePermissions(actor.role) : {},
      roles: ADMIN_ROLES,
      labels: ADMIN_ROLE_LABELS,
      roleRank: actor ? adminRank(actor.role) : 0,
      roleOptions: actor ? roleOptions(actor) : [],
      merchantSelfService: MERCHANT_SELF_SERVICE,
      // 首次登录必须改密：页面据此先弹改密表单；门禁也会拦下除改密/退出外的接口。
      mustChangePassword: Boolean(actor?.mustChangePassword),
      resources: ADMIN_RESOURCES,
      resourceLabels: ADMIN_RESOURCE_LABELS,
    });
  }
  // 订阅页模板：一次请求拿到「用哪个视图 + 卡片文案 + 实时价格」。
  if (url.pathname === "/api/admin/subscription-templates" && req.method === "GET") {
    const actor = adminActor(req);
    if (!actor) return json(res, 403, { error: "没有权限" });
    const current = subscribeViewsNow();
    const scoped = actor.role === "merchant";
    // 商户专属视图（memory-eternal 那种）也算一个可编辑板块，key 用 merchant:<id>。
    const merchantEntries = Object.entries(current.merchantViews ?? {}).map(([id, view]) => ["merchant:" + id, view] as const);
    const list = [...Object.entries(current.views), ...merchantEntries]
      .filter(([key]) => !scoped || key === "merchant" || key === "client")
      .map(([key, view]) => ({
        key,
        title: view.title,
        icon: (view as { icon?: string }).icon ?? "",
        // cardSet 必须回传：少了它，保存后商户专属卡片会回落到全局 cards，文案就丢了。
        cardSet: (view as { cardSet?: string }).cardSet ?? "",
        // 是否被后台改过：给「恢复出厂」按钮提示用。
        customized: subscribeTemplates.has(key.startsWith("merchant:") ? "merchantViews." + key.slice(9) : "views." + key)
          || subscribeTemplates.has("cardSets." + ((view as { cardSet?: string }).cardSet ?? key)),
        hint: view.hint,
        subtitle: view.subtitle ?? "",
        plans: view.plans,
        periodPlans: view.periodPlans ?? {},
        detail: view.plans.map((sku) => ({
          sku,
          card: current.cardSets?.[(view as { cardSet?: string }).cardSet ?? key]?.[sku] ?? current.cardSets?.[key]?.[sku] ?? current.cards[sku] ?? null,
          plan: SUBSCRIPTION_PLANS[sku] ? { name: SUBSCRIPTION_PLANS[sku].name, priceFen: SUBSCRIPTION_PLANS[sku].priceFen, days: SUBSCRIPTION_PLANS[sku].days } : null,
        })),
      }));
    return json(res, 200, { views: list, editable: !scoped, skus: Object.keys(SUBSCRIPTION_PLANS) });
  }
  // 恢复出厂：删掉这个板块（以及它用到的卡片集）的覆盖记录，回到 subscribe-views.json。
  if (url.pathname === "/api/admin/subscription-templates" && req.method === "DELETE") {
    const actor = adminActor(req);
    if (!actor || !pool) return json(res, 403, { error: "没有权限" });
    if (actor.role === "merchant" || actor.role === "support") return json(res, 403, { error: "这个账号不能改模板" });
    const key = String(url.searchParams.get("key") ?? "").trim();
    if (!key) return json(res, 400, { error: "缺少 key" });
    const current = subscribeViewsNow();
    const targets: string[] = [];
    if (key === "all") {
      const rows = await pool.query("select key from subscribe_templates");
      for (const row of rows.rows as Array<{ key: string }>) targets.push(row.key);
    } else if (key.startsWith("merchant:")) {
      targets.push("merchantViews." + key.slice(9));
      const cardSet = current.merchantViews?.[key.slice(9)]?.cardSet;
      if (cardSet) targets.push("cardSets." + cardSet);
    } else {
      targets.push("views." + key);
      const cardSet = (current.views[key] as { cardSet?: string } | undefined)?.cardSet;
      if (cardSet) targets.push("cardSets." + cardSet);
      if (key === "merchant") targets.push("cardSets.merchant");
    }
    for (const target of targets) subscribeTemplates.delete(target);
    if (targets.length) {
      await pool.query("delete from subscribe_templates where key = any($1::text[])", [targets]);
    }
    auditAdmin(req, "subscription.template.reset", "view", key, { removed: targets });
    return json(res, 200, { ok: true, removed: targets });
  }
  // 一个板块一次保存：body { key, view?: {...}, cards?: { sku: card } }
  if (url.pathname === "/api/admin/subscription-templates" && req.method === "PUT") {
    const actor = adminActor(req);
    if (!actor || !pool) return json(res, 403, { error: "没有权限" });
    if (actor.role === "merchant") return json(res, 403, { error: "商户账号只能管自己的订阅，不能改模板" });
    let body: { key?: string; view?: unknown; cards?: Record<string, unknown>; cardSet?: string } = {};
    try { body = JSON.parse(await readBody(req)) as typeof body; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const key = String(body.key ?? "").trim();
    if (!key) return json(res, 400, { error: "缺少板块 key" });
    // merchant:<id> 写 merchantViews，其余写 views。
    const storeKey = key.startsWith("merchant:") ? "merchantViews." + key.slice(9) : "views." + key;
    const saved: string[] = [];
    if (body.view) {
      subscribeTemplates.set(storeKey, body.view);
      await pool.query(
        "insert into subscribe_templates (key, value, updated_at) values ($1,$2,now()) on conflict (key) do update set value = excluded.value, updated_at = now()",
        [storeKey, JSON.stringify(body.view)],
      );
      saved.push(storeKey);
    }
    if (body.cards) {
      const current = subscribeViewsNow();
      // 板块用 cardSet 时，卡片必须写进那套卡片集，否则读的时候仍取 cardSet 的旧文案。
      const cardSet = String((body.cardSet ?? "") || "").trim();
      const storeCards = cardSet ? "cardSets." + cardSet : "cards";
      const nextCards = cardSet
        ? { ...current.cardSets?.[cardSet], ...(body.cards as Record<string, PlanCard>) }
        : { ...current.cards, ...(body.cards as Record<string, PlanCard>) };
      subscribeTemplates.set(storeCards, nextCards);
      await pool.query(
        "insert into subscribe_templates (key, value, updated_at) values ($1,$2,now()) on conflict (key) do update set value = excluded.value, updated_at = now()",
        [storeCards, JSON.stringify(nextCards)],
      );
      saved.push(storeCards);
    }
    auditAdmin(req, "subscription.template", "view", key, { saved });
    return json(res, 200, { ok: true, saved });
  }
  // ── 定价查询（轻量）──────────────────────────────────────────────
  // 与 /api/subscribe/views 的区别：那边返回整页展示（文案、卡片、features、`fine` 模板），
  // 这边只回答「这个商户有哪些档、每档多少钱」，给面板、客户端、第三方对账用。
  // 不带 merchant 时是通用三档；带 merchant 时走该商户自己的视图（如 memory-eternal 的两档）。
  if (req.method === "GET" && url.pathname === "/api/pricing") {
    const liveViews = subscribeViewsNow();
    const requested = String(url.searchParams.get("view") ?? "").trim().toLowerCase();
    const merchant = String(url.searchParams.get("merchant") ?? "").trim().toLowerCase();
    const viewName = liveViews.views[requested] ? requested : merchant ? "merchant" : "personal";
    const merchantView = merchant ? liveViews.merchantViews?.[merchant] : undefined;
    const view: {
      title?: string; plans: string[]; unlocks?: string[];
      periodPlans?: PeriodPlans; cardSet?: string;
    } = merchantView ?? liveViews.views[viewName]!;
    const shape = (sku: string) => {
      const plan = SUBSCRIPTION_PLANS[sku];
      if (!plan) return null;
      const cardSet = (view as { cardSet?: string }).cardSet;
      const card = (cardSet ? liveViews.cardSets?.[cardSet]?.[sku] : undefined)
        ?? liveViews.cardSets?.[viewName]?.[sku]
        ?? liveViews.cards[sku];
      return {
        sku,
        name: card?.name ?? plan.name,
        priceFen: plan.priceFen,
        price: Math.round(plan.priceFen / 100),
        days: plan.days,
        tier: plan.tier,
        caps: { cards: plan.cards, rpm: plan.rpm, vaults: plan.vaults },
        backup: { days: plan.backupDays ?? 0, dr: Boolean(plan.dr) },
      };
    };
    const plans = view.plans.map(shape).filter(Boolean);
    const periodPlans: Record<string, unknown[]> = {};
    if (view.periodPlans?.half?.length) periodPlans.half = view.periodPlans.half.map(shape).filter(Boolean);
    if (view.periodPlans?.year?.length) periodPlans.year = view.periodPlans.year.map(shape).filter(Boolean);
    const unlocks = (view.unlocks ?? []).map((sku) => {
      const entry = UNLOCK_SKUS[sku as keyof typeof UNLOCK_SKUS];
      if (!entry) return null;
      const card = liveViews.cards[sku];
      return {
        sku,
        name: card?.name ?? entry.label,
        priceFen: entry.priceFen,
        price: Math.round(entry.priceFen / 100),
        days: null,
        caps: { bots: entry.bots, apps: entry.apps, tasks: entry.tasks, devices: entry.devices },
      };
    }).filter(Boolean);
    return json(res, 200, {
      merchant: merchant || null,
      view: merchantView ? "merchant" : viewName,
      currency: "CNY",
      plans,
      ...(Object.keys(periodPlans).length ? { periodPlans } : {}),
      ...(unlocks.length ? { unlocks } : {}),
    });
  }

  if (req.method === "GET" && url.pathname === "/api/subscribe/views") {
    const liveViews = subscribeViewsNow();
    const requested = String(url.searchParams.get("view") ?? "").trim().toLowerCase();
    const merchant = String(url.searchParams.get("merchant") ?? "").trim().toLowerCase();
    const viewName = liveViews.views[requested] ? requested : merchant ? "merchant" : "personal";
    const merchantView = merchant ? liveViews.merchantViews?.[merchant] : undefined;
    const view: {
      title: string; subtitle?: string; hint: string; plans: string[];
      unlocks?: string[]; theme?: string; cardSet?: string; periodPlans?: PeriodPlans;
    } = merchantView ?? liveViews.views[viewName]!;
    const buildPlans = (skus: string[]) => skus
      .map((sku: string) => {
        const plan = SUBSCRIPTION_PLANS[sku];
        // 同一 SKU 在不同视图可以有不同的展示（客户端视图把「个人版」写成「单设备」）。
        const cardSet = (view as { cardSet?: string }).cardSet;
        const card = (cardSet ? liveViews.cardSets?.[cardSet]?.[sku] : undefined)
          ?? liveViews.cardSets?.[viewName]?.[sku]
          ?? liveViews.cards[sku];
        if (!plan) return null;
        return {
          sku,
          name: card?.name ?? plan.name,
          icon: card?.icon ?? "",
          badge: card?.badge ?? "",
          cta: card?.cta ?? "选择",
          fine: (card?.fine ?? "今天 ¥{price}").replace("{price}", String(Math.round(plan.priceFen / 100))),
          desc: card?.desc ?? "",
          features: card?.features ?? [],
          priceFen: plan.priceFen,
          price: Math.round(plan.priceFen / 100),
          originalPrice: card?.originalPrice ?? null,
          discount: card?.originalPrice && card.originalPrice > Math.round(plan.priceFen / 100)
            ? Math.round((Math.round(plan.priceFen / 100) / card.originalPrice) * 100) / 10
            : null,
          days: plan.days,
          caps: { cards: plan.cards, rpm: plan.rpm, vaults: plan.vaults },
          // 自动云备份容灾：桌面端与 memory-eternal 都按这两个字段展示，避免各自硬编码。
          backup: { days: plan.backupDays ?? 0, dr: Boolean(plan.dr) },
        };
      })
      .filter(Boolean);
    const plans = buildPlans(view.plans);
    // 半年 / 年付：同一批档位的不同周期，价格来自契约里的 -half / -year SKU。
    const periodPlans: Record<string, unknown[]> = {};
    if (view.periodPlans) {
      if (view.periodPlans.half?.length) periodPlans.half = buildPlans(view.periodPlans.half);
      if (view.periodPlans.year?.length) periodPlans.year = buildPlans(view.periodPlans.year);
    }
    // 买断档（限时解锁）与订阅档走同一份配置，只是价格来自 UNLOCK_SKUS、按钮跳 /unlock。
    const unlocks = (view.unlocks ?? [])
      .map((sku) => {
        const entry = UNLOCK_SKUS[sku as keyof typeof UNLOCK_SKUS];
        const card = liveViews.cards[sku];
        if (!entry) return null;
        const price = Math.round(entry.priceFen / 100);
        return {
          sku,
          name: card?.name ?? entry.label,
          icon: card?.icon ?? "",
          badge: card?.badge ?? "",
          cta: card?.cta ?? "购买解锁码",
          fine: (card?.fine ?? "一次付费，永久有效").replace("{price}", String(price)),
          desc: card?.desc ?? "",
          features: card?.features ?? [],
          priceFen: entry.priceFen,
          price,
          originalPrice: card?.originalPrice ?? null,
          discount: card?.originalPrice && card.originalPrice > price
            ? Math.round((price / card.originalPrice) * 100) / 10
            : null,
        };
      })
      .filter(Boolean);
    return json(res, 200, {
      addons: Object.values(CLOUD_ADDON_SKUS),
      view: viewName,
      title: view.title.replace("{merchant}", merchant || "商户"),
      icon: (view as { icon?: string }).icon ?? "",
      subtitle: view.subtitle?.replace("{merchant}", merchant || "") ?? "",
      hint: view.hint.replace("{merchant}", merchant || ""),
      // 商户自定义的横幅与「包含项」：不传就用页面默认的 MengBot 文案。
      ...((view as { brandName?: string }).brandName ? { brandName: (view as { brandName?: string }).brandName } : {}),
      ...((view as { brandLine?: string }).brandLine ? { brandLine: (view as { brandLine?: string }).brandLine } : {}),
      ...((view as { includedTitle?: string }).includedTitle ? { includedTitle: (view as { includedTitle?: string }).includedTitle } : {}),
      ...((view as { included?: string[] }).included ? { included: (view as { included?: string[] }).included } : {}),
      theme: view.theme ?? viewName,
      merchant: merchant || null,
      plans,
      // 周期切换：month 用 plans，half / year 用 periodPlans；缺省时前端只显示月付。
      periods: [
        { id: "month", label: "月付", note: "" },
        ...(periodPlans.half ? [{ id: "half", label: "半年", note: "省半个月" }] : []),
        ...(periodPlans.year ? [{ id: "year", label: "年付", note: "省两个月" }] : []),
      ],
      periodPlans,
      unlocks,
    });
  }
  if (req.method === "GET" && url.pathname === "/api/config") {
    return json(res, 200, { mode: channelMode(), contact, requirePhone: settings.order.requirePhone, qrWechat: channelMode() === "manual" ? qrData("wechat") : "", qrAlipay: channelMode() === "manual" ? qrData("alipay") : "" });
  }
  if (req.method === "POST" && url.pathname === "/api/order") {
    try {
      const body = JSON.parse(await readBody(req)) as { sku?: string; channel?: string; kind?: string; phone?: string; email?: string; note?: string; source?: string; seats?: number };
      const channel: PayChannel = body.channel === "alipay" ? "alipay" : "native";
      const kind: "unlock" | "subscription" | "addon" | "seat" | "credit" = body.kind === "subscription" ? "subscription" : body.kind === "addon" ? "addon" : body.kind === "seat" ? "seat" : body.kind === "credit" ? "credit" : "unlock";
      // A subscription belongs to an account: the buyer's session token says which, so the order lands on that account
      // (and the plan opens on it) instead of on whatever contact the page happened to type.
      const buyer = await sessionUser(req);
      // Every purchase belongs to an account: the subscriber's plan and the unlock code both land on it, so there is
      // no signed-out path that would leave an order nobody owns.
      if (!buyer) {
        return json(res, 401, { error: "购买前请先登录账号。" });
      }
      const phone = String(body.phone ?? "").trim();
      const email = String(body.email ?? "").trim();
      // Nothing on the purchase page is mandatory any more: the note is optional, and a buyer who leaves it empty
      // still gets the code on the page. A signed-in buyer already carries their account email onto the order.
      const note = String(body.note ?? "").trim().slice(0, 120);
      const phoneOk = /^1[3-9]\d{9}$/.test(phone);
      const emailOk = isEmailAddress(email);
      const merchant = String((body as { merchant?: string }).merchant ?? "").trim().toLowerCase().slice(0, 40);
      const result = await createOrder(String(body.sku ?? ""), channel, kind, phoneOk ? phone : "", buyer?.email ?? (emailOk ? email : ""), note, buyer?.id ?? "", merchant, String(body.source ?? ""), Number((body as { seats?: number }).seats ?? 1));
      if (result.error) return json(res, 400, { error: result.error });
      await flushOrders();
      return json(res, 200, result.order);
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  const getOrder = url.pathname.match(/^\/api\/order\/([A-Za-z0-9-]+)$/);
  if (req.method === "GET" && getOrder) {
    // Polling is cheap, but this route also asks XorPay for the order state; bound it per address.
    if (overRate("order-get:" + requestIp(req), 120, 60_000)) return json(res, 429, { error: "请求过于频繁，请稍后再试" });
    const order = store.get(getOrder[1]!);
    // The id is not a credential: only the buyer's session (or a signed-in admin) may read the order and its code.
    if (!order) return json(res, 404, { error: "订单不存在" });
    const buyer = await sessionUser(req);
    const visible = webOrderVisible(order, buyer ?? null) || Boolean(await resolveAdminActor(req));
    if (!visible) return json(res, 404, { error: "订单不存在" });
    if (order.status === "new" && channelMode() === "xorpay" && order.aoid && settings.payment.xorpayAid && settings.payment.xorpaySecret) {
      const state = await queryOrder({ aid: settings.payment.xorpayAid, secret: settings.payment.xorpaySecret, notifyUrl: "" }, order.id).catch(() => "new");
      if (state === "payed" || state === "success") {
        const code = order.kind === "unlock" ? (order.code ?? mintUnlockCode({ sku: order.sku, id: order.id, privateKeyPem: keyPem })) : undefined;
        store.markPaid(order.id, order.aoid, code);
      queueEntitlementEvent(store.get(order.id), "entitlement.updated");
      afterOrderPaid(store.get(order.id));
      }
    }
    const latest = store.get(getOrder[1]!)!;
    return json(res, 200, {
      id: latest.id,
      sku: latest.sku,
      kind: latest.kind ?? "unlock",
      status: latest.status,
      ...(latest.status === "paid" ? { code: latest.code } : {}),
      ...(latest.refundedFen ? { refundedFen: latest.refundedFen } : {}),
    });
  }
  const claim = url.pathname.match(/^\/api\/order\/([A-Za-z0-9-]+)\/paid$/);
  if (req.method === "POST" && claim) {
    if (overRate("order-claim:" + requestIp(req), 30, 60_000)) return json(res, 429, { error: "请求过于频繁，请稍后再试" });
    const order = store.get(claim[1]!);
    if (!order) return json(res, 404, { error: "订单不存在" });
    const buyer = await sessionUser(req);
    const visible = webOrderVisible(order, buyer ?? null) || Boolean(await resolveAdminActor(req));
    if (!visible) return json(res, 404, { error: "订单不存在" });
    if (order.status === "new") {
      store.update(order.id, { status: "review" });
      await flushOrders();
      void notifyClaim(settings, { order: store.get(order.id)! }).catch(() => {});
    }
    return json(res, 200, { ok: true, status: store.get(order.id)!.status });
  }
  if (req.method === "POST" && url.pathname === "/api/admin/qr") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req, 6 * 1024 * 1024)) as { channel?: string; dataUrl?: string };
      const kind = body.channel === "alipay" ? "alipay" : "wechat";
      const match = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl ?? ""));
      if (!match) return json(res, 400, { error: "请上传 PNG 或 JPEG 图片" });
      const bytes = Buffer.from(match[2] ?? "", "base64");
      if (bytes.length > 4 * 1024 * 1024) return json(res, 400, { error: "图片太大（上限 4MB）" });
      if (bytes.length < 100) return json(res, 400, { error: "图片内容为空" });
      const ext = match[1] === "png" ? ".png" : ".jpg";
      const target = join(dirname(settingsFile || "pay-settings.json"), "qr-" + kind + ext);
      writeFileSync(target, bytes, { mode: 0o600 });
      const payment = kind === "wechat" ? { ...settings.payment, qrWechat: target } : { ...settings.payment, qrAlipay: target };
      settings = mergeSettings(settings, { payment });
      await persistSettings();
      return json(res, 200, { ok: true, qr: qrData(kind) });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (req.method === "POST" && url.pathname === "/api/admin/reveal") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req)) as { password?: string; target?: string };
      const given = Buffer.from(String(body.password ?? ""));
      const expected = Buffer.from(adminPassword);
      if (!adminPassword || given.length !== expected.length || !given.equals(expected)) {
        return json(res, 401, { error: "密码不对" });
      }
      if (body.target !== "feishu") return json(res, 400, { error: "未知的目标" });
      return json(res, 200, { secret: settings.notify.feishu.secret });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (url.pathname === "/api/admin/settings") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (req.method === "GET") return json(res, 200, { settings: viewSettings(settings) });
    if (req.method === "PUT") {
      try {
        const patch = JSON.parse(await readBody(req)) as Partial<PaySettings> & { notify?: { feishu?: { clearSecret?: boolean } } };
        const merged = mergeSettings(settings, patch);
        if (patch.notify?.feishu?.clearSecret) merged.notify.feishu.secret = "";
        if (merged.payment.channel === "xorpay" && (!merged.payment.xorpayAid || !merged.payment.xorpaySecret)) {
          return json(res, 400, { error: "切换到 XorPay 前，请先填写 AppID 和 Secret。" });
        }
        if (merged.payment.channel === "cmb" && (!merged.payment.cmb.merchantNo || !merged.payment.cmb.appId)) {
          return json(res, 400, { error: "切换到招行聚合支付前，请先填写商户号和 AppID。" });
        }
        if (merged.notify.qq.enabled) {
          if (merged.notify.qq.mode === "qmsg" && !merged.notify.qq.key) {
            return json(res, 400, { error: "QQ 通知缺少 Qmsg 酱 Key。" });
          }
          if (merged.notify.qq.mode === "official" && (!merged.notify.qq.appId || !merged.notify.qq.secret || !merged.notify.qq.groupOpenId)) {
            return json(res, 400, { error: "QQ 官方机器人需要 AppID、AppSecret 和群 OpenID。" });
          }
        }
        settings = merged;
        await persistSettings();
        return json(res, 200, { settings: viewSettings(settings) });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  if (req.method === "POST" && url.pathname === "/api/admin/test-notify") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    let channel = "";
    try {
      const body = JSON.parse(await readBody(req)) as { channel?: string };
      channel = String(body.channel ?? "");
    } catch { /* all channels */ }
    // Old test orders pile up quickly; keep at most the newest one.
    for (const order of store.all()) {
      if (order.test && order.status !== "paid") store.update(order.id, { status: "expired" });
    }
    const testOrder = store.create({ id: "TEST-" + Date.now().toString(36).toUpperCase(), sku: "extend-v1", priceFen: 900, kind: "unlock", phone: "13800000000", test: true });
    store.update(testOrder.id, { status: "review" });
    const scoped = structuredClone(settings);
    if (channel) {
      const n = scoped.notify;
      const keep = (name: string) => name === channel;
      n.email.enabled = keep("email") && n.email.enabled;
      n.feishu.enabled = keep("feishu") && n.feishu.enabled;
      n.wecom.enabled = keep("wecom") && n.wecom.enabled;
      n.dingtalk.enabled = keep("dingtalk") && n.dingtalk.enabled;
      n.pushplus.enabled = keep("pushplus") && n.pushplus.enabled;
      n.telegram.enabled = keep("telegram") && n.telegram.enabled;
      n.qq.enabled = keep("qq") && n.qq.enabled;
    }
    await notifyClaim(scoped, { order: testOrder }, (line) => console.warn(line), true)
      .then(() => json(res, 200, { ok: true }))
      .catch((error) => json(res, 400, { error: String(error) }));
    return;
  }
  // The publish state, for the host that builds the storefront: the static site is not built in this container,
  // so the builder reads the same overrides through this token-guarded endpoint.
  if (req.method === "GET" && url.pathname === "/api/market-site/overrides") {
    const given = req.headers["x-market-site-token"];
    if (!marketSiteToken || !tokenMatches(typeof given === "string" ? given : undefined, marketSiteToken)) {
      return json(res, 403, { error: "没有权限" });
    }
    return json(res, 200, {
      format: "mengbot.market.overrides",
      version: 1,
      at: new Date().toISOString(),
      items: marketStore.items ?? {},
      // 后台审核上架的新条目：站点构建器要它们才能生成详情页和安装文件，缺了这一步新投稿只会留在 API 里。
      added: marketStore.added ?? [],
    });
  }
  // The storefront may run on another host (this API is not where the static build happens). It reports each
  // build here with its own token, so the console shows "站点已同步" only after the pages really changed.
  if (req.method === "POST" && url.pathname === "/api/market-site/site") {
    const given = req.headers["x-market-site-token"];
    if (!marketSiteToken || !tokenMatches(typeof given === "string" ? given : undefined, marketSiteToken)) {
      return json(res, 403, { error: "没有权限" });
    }
    try {
      const body = JSON.parse(await readBody(req, 32 * 1024)) as { ok?: boolean; output?: string; at?: string };
      const ok = body.ok === true;
      const at = typeof body.at === "string" && !Number.isNaN(Date.parse(body.at)) ? new Date(body.at).toISOString() : new Date().toISOString();
      marketStore.site = {
        at,
        ok,
        reason: "site-report",
        output: String(body.output ?? "").slice(-2000),
        published: ok,
        snapshot: marketOverridesSnapshot,
      };
      await persistMarket({ publish: false });
      return json(res, 200, { ok: true });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  // ---- 开箱商城（管理面在 pay，商城只存内容与文件；调用走 60 秒服务票） ----
  if (url.pathname.startsWith("/api/admin/promptmall")) {
    const mall = promptMallConfig(process.env, adminSecret);
    // 商城存的是站内相对路径（/demos/…），补成绝对地址后管理台才能直接新窗口打开。
    const mallSite = (process.env.PROMPT_MALL_SITE || "https://prompt.mengbot.com.cn").replace(/\/+$/, "");
    const actor0 = adminActor(req);
    const actor = { email: actor0?.email ?? "", role: actor0?.role ?? "", id: actor0?.id ?? "" };
    type MallItem = Record<string, unknown>;
    type MallProjectsPage = { items?: MallItem[]; total?: number; page?: number; pageSize?: number };
    /** 商城自己的错误（400/404/409 + 中文提示 + code）原样带给前端，别包成一句“不可达”。 */
    const pass = <T,>(result: PromptMallResult<T>): void => json(res, result.status, result.body ?? {});
    const absolute = (value: unknown): string => {
      const text = String(value ?? "").trim();
      if (!text) return "";
      return /^https?:\/\//i.test(text) ? text : mallSite + (text.startsWith("/") ? text : "/" + text);
    };
    try {
      if (url.pathname === "/api/admin/promptmall/items" && req.method === "GET") {
        // 分页与关键词交给商城：在代理里 filter 会让 total、页码和真实结果对不上。
        const page = Math.max(1, Math.trunc(Number(url.searchParams.get("page") ?? 1)) || 1);
        const pageSize = Math.min(100, Math.max(1, Math.trunc(Number(url.searchParams.get("pageSize") ?? 20)) || 20));
        const query = new URLSearchParams({
          status: url.searchParams.get("status") || "all",
          q: url.searchParams.get("q") || "",
          page: String(page),
          pageSize: String(pageSize),
        });
        const result = await promptMallCall<MallProjectsPage>(mall, "GET", "/api/admin/projects?" + query.toString(), actor);
        if (result.status >= 300) return pass(result);
        const body = result.body ?? {};
        const items = Array.isArray(body.items) ? body.items : [];
        const total = Number(body.total);
        const actualPage = Number(body.page);
        const actualPageSize = Number(body.pageSize);
        return json(res, 200, {
          // previewUrl 由代理补齐：前端只管打开，不再自己拼域名。
          items: items.map((item) => ({ ...item, previewUrl: absolute(item.demoUrl || item.demo) })),
          // 商城老版本不回 total：退化成当前页条数，前端至少不会显示“共 0 条”。
          total: Number.isFinite(total) && total >= 0 ? total : items.length,
          page: Number.isFinite(actualPage) && actualPage > 0 ? actualPage : page,
          pageSize: Number.isFinite(actualPageSize) && actualPageSize > 0 ? actualPageSize : pageSize,
        });
      }
      if (url.pathname === "/api/admin/promptmall/overview" && req.method === "GET") {
        const result = await promptMallCall<Record<string, unknown>>(mall, "GET", "/api/admin/stats", actor);
        return pass(result);
      }
      if (url.pathname === "/api/admin/promptmall/audit" && req.method === "GET") {
        const limit = Math.min(200, Math.max(1, Math.trunc(Number(url.searchParams.get("limit") ?? 50)) || 50));
        // 商城的 audit 支持 ?type=project|login（不传=全部）；只放这两种值过去，别把任意字符串转给它。
        const kind = url.searchParams.get("type");
        const query = new URLSearchParams({ limit: String(limit) });
        if (kind === "project" || kind === "login") query.set("type", kind);
        const result = await promptMallCall<{ items?: unknown[] }>(mall, "GET", "/api/admin/audit?" + query.toString(), actor);
        if (result.status >= 300) return pass(result);
        return json(res, 200, { items: Array.isArray(result.body?.items) ? result.body.items : [] });
      }
      // 四个写操作形状一样（作品 id + 动作），一个入口里按动作组装请求体，不再四段复制粘贴。
      const write = /^\/api\/admin\/promptmall\/projects\/([^/]+)\/(review|status|featured|version)$/.exec(url.pathname);
      if (write && req.method === "POST") {
        const id = decodeURIComponent(write[1] ?? "");
        const kind = write[2] as "review" | "status" | "featured" | "version";
        let payload: Record<string, unknown>;
        try {
          const parsed = JSON.parse(await readBody(req)) as unknown;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(res, 400, { error: "请求体必须是 JSON 对象" });
          payload = parsed as Record<string, unknown>;
        } catch {
          return json(res, 400, { error: "请求体不是合法 JSON" });
        }
        const forward = async (action: string, body: Record<string, unknown>, auditAction: string, detail: Record<string, unknown>) => {
          const result = await promptMallCall<Record<string, unknown>>(mall, "POST", "/api/admin/projects/" + encodeURIComponent(id) + "/" + action, actor, body);
          if (result.status < 300) auditAdmin(req, auditAction, "project", id, detail);
          return pass(result);
        };
        if (kind === "review") {
          const decision = payload.decision === "reject" ? "reject" : "approve";
          const note = String(payload.note ?? "").trim();
          // 空原因的驳回，作者在商城里只看到“未通过”，客服也解释不了；这里先挡住。
          if (decision === "reject" && !note) return json(res, 400, { error: "驳回请填写原因（note）" });
          return forward("review", { decision, note }, "promptmall.review", { decision, note });
        }
        if (kind === "status") {
          if (payload.status !== "published" && payload.status !== "offline") return json(res, 400, { error: "status 只能取 published 或 offline" });
          return forward("status", { status: payload.status }, "promptmall.status", { status: payload.status });
        }
        if (kind === "featured") {
          // 商城要求严格布尔值：传字符串 "true" 会被它 400 掉。
          const featured = payload.featured === true || payload.featured === "true";
          return forward("featured", { featured }, "promptmall.featured", { featured });
        }
        const version = String(payload.version ?? "").trim();
        return forward("version", { version }, "promptmall.version", { version });
      }
      return json(res, 404, { error: "未知的商城接口" });
    } catch (error) {
      return json(res, 502, { error: "开箱商城不可达：" + (error instanceof Error ? error.message : String(error)) });
    }
  }
  if (url.pathname === "/api/admin/market/overview" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const types: MarketType[] = ["skills", "apps", "mcp", "teams", "staff"];
    const overview = types.map((type) => {
      const items = allMarketItems(type);
      let hidden = 0;
      let featured = 0;
      for (const item of items) {
        const state = marketStore.items[marketKey(type, item.id)];
        if (state?.hidden) hidden += 1;
        if (state?.featured) featured += 1;
      }
      // live is what the storefront and the client should be listing right now.
      return { type, total: items.length, live: items.length - hidden, hidden, featured };
    });
    const site = marketStore.site ?? null;
    // The console's changes are only on the site once a build after the last save succeeded.
    const pending = Boolean(marketStore.publishAt) && !(site?.ok === true && site.at >= String(marketStore.publishAt));
    return json(res, 200, {
      overview,
      rebuild: lastRebuild ?? marketStore.lastRebuild ?? null,
      history: marketStore.history ?? [],
      rebuildConfigured: Boolean(marketRebuildCommand),
      site,
      publishAt: marketStore.publishAt ?? null,
      pending,
      snapshot: marketOverridesSnapshot,
    });
  }
  if (req.method === "GET" && url.pathname === "/api/admin/market/items") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const type = String(url.searchParams.get("type") ?? "skills");
    if (!isMarketType(type)) return json(res, 400, { error: "未知分类" });
    const query = String(url.searchParams.get("q") ?? "").trim().toLowerCase();
    const status = String(url.searchParams.get("status") ?? "all");
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get("pageSize") ?? 20) || 20));
    const items = allMarketItems(type).filter((item) => {
      if (query && !(item.id + " " + item.title + " " + item.summary + " " + item.tags.join(" ")).toLowerCase().includes(query)) return false;
      const state = marketStore.items[marketKey(type, item.id)];
      if (status === "hidden") return Boolean(state?.hidden);
      if (status === "featured") return Boolean(state?.featured);
      if (status === "live") return !state?.hidden;
      return true;
    });
    const sorted = [...items].sort((left, right) => {
      const a = marketStore.items[marketKey(type, left.id)] ?? {};
      const b = marketStore.items[marketKey(type, right.id)] ?? {};
      if (Boolean(b.featured) !== Boolean(a.featured)) return b.featured ? 1 : -1;
      return 0;
    });
    const total = sorted.length;
    const slice = sorted.slice((page - 1) * pageSize, page * pageSize).map((item) => {
      const state = marketStore.items[marketKey(type, item.id)] ?? {};
      const added = (marketStore.added ?? []).some((entry) => entry.type === type && entry.id === item.id);
      return { ...itemView(item, state), added };
    });
    return json(res, 200, { items: slice, total, page, pageSize });
  }
  if (req.method === "POST" && url.pathname === "/api/admin/market/item-add") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req)) as { type?: string; id?: string; title?: string; summary?: string; category?: string; tags?: string[] };
      const type = String(body.type ?? "");
      const id = String(body.id ?? "").trim();
      const title = String(body.title ?? "").trim();
      if (!isMarketType(type) || !id || !title) return json(res, 400, { error: "类型、ID、标题必填" });
      if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) return json(res, 400, { error: "ID 只能包含字母、数字、点、下划线和短横线" });
      if (allMarketItems(type).some((item) => item.id === id)) return json(res, 400, { error: "该 ID 已存在" });
      marketStore.added = marketStore.added ?? [];
      marketStore.added.push({
        type, id, title,
        summary: String(body.summary ?? "").trim(),
        category: String(body.category ?? "").trim(),
        tags: Array.isArray(body.tags) ? body.tags.map(String).filter(Boolean).slice(0, 12) : [],
        author: "MengBot",
        published: new Date().toISOString().slice(0, 10),
      });
      await persistMarket();
      return json(res, 200, { ok: true });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  // ── 桌面端到商城的自动登录/授权 ───────────────────────────────
  // The desktop already holds a Cloud token. It exchanges that token for a one-time, short-lived handoff ticket;
  // the browser opens the ticket's consent page, the person approves once, and pay sets the same HttpOnly session
  // the market submit page reads. No Cloud token ever appears in a URL, and the ticket is single-use.
  if (req.method === "POST" && url.pathname === "/api/market/desktop-handoff") {
    const user = await bearerCloudUser(req);
    if (!user) return json(res, 401, { error: "请先在 MengBot 客户端登录账号" });
    const ticket = randomBytes(32).toString("base64url");
    const nowMs = Date.now();
    for (const [key, value] of marketHandoffs) if (value.expiresAt <= nowMs || value.used) marketHandoffs.delete(key);
    marketHandoffs.set(ticket, { userId: user.id, email: user.email, expiresAt: nowMs + 5 * 60_000, used: false });
    return json(res, 200, { url: marketPublicUrl + "/api/market/desktop-login?ticket=" + encodeURIComponent(ticket) });
  }
  if (req.method === "GET" && url.pathname === "/api/market/desktop-login") {
    const ticket = String(url.searchParams.get("ticket") ?? "");
    const grant = marketHandoffs.get(ticket);
    if (!grant || grant.used || grant.expiresAt <= Date.now()) return sendMarketHtml(res, 410, marketConsentPage("登录链接已失效", "这个链接已过期或已经用过。请回到 MengBot 重新点“投稿”。", ""));
    return sendMarketHtml(res, 200, marketConsentPage("登录商城并授权投稿", "MengBot 将用下面这个账号登录商城，并允许以你的账号投稿、查看自己的审核状态。", ticket, grant.email));
  }
  if (req.method === "POST" && url.pathname === "/api/market/desktop-login") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
    const ticket = String(form.get("ticket") ?? "");
    const grant = marketHandoffs.get(ticket);
    if (!grant || grant.used || grant.expiresAt <= Date.now()) return sendMarketHtml(res, 410, marketConsentPage("登录链接已失效", "这个链接已过期或已经用过。请回到 MengBot 重新点“投稿”。", ""));
    if (form.get("decision") !== "allow") {
      res.writeHead(303, { location: marketPublicUrl + "/submit/", "cache-control": "no-store" });
      res.end();
      return;
    }
    grant.used = true;
    marketHandoffs.delete(ticket);
    try {
      const token = await createSession(grant.userId);
      setSessionCookie(res, token);
    } catch {
      return sendMarketHtml(res, 503, marketConsentPage("商城暂时不可用", "商城需要数据库才能登录，请稍后再试。", ""));
    }
    res.writeHead(303, { location: marketPublicUrl + "/submit/", "cache-control": "no-store" });
    res.end();
    return;
  }

  // ── 商城投稿与审核 ─────────────────────────────────────────
  // 作者提交 → 管理端审核 → 通过后才走原有的 item-add 上架。审核只决定"可以上架"，
  // 不替管理员决定条目细节。
  // 投稿身份：浏览器会话 / 桌面端 Cloud 令牌 / 机器人 API 令牌（mbt_ 或 mba_）。
  async function marketActor(req: IncomingMessage): Promise<{ id: string; email: string } | null> {
    // API token first: a bot token must not wait on the Cloud issuer's /me round-trip.
    const api = await apiAuth(req);
    if (api) return { id: "api:" + (api.id ?? "env"), email: "bot@mengbot.local" };
    const user = (await sessionUser(req)) ?? (await bearerCloudUser(req));
    if (!user) return null;
    return { id: user.id, email: user.email };
  }

  if (req.method === "POST" && url.pathname === "/api/market/submit") {
    // Browser submissions use the shared cookie; the desktop app sends its Cloud token from main and never exposes it.
    const actor = await marketActor(req);
    if (!actor) return json(res, 401, { error: "请先登录后再投稿" });
    // File uploads travel as base64 in the JSON body; 16 MB covers the 8 MB file cap plus encoding and metadata.
    const raw = await readBody(req, 16 * 1024 * 1024).catch(() => null);
    try {
      const body = typeof raw === "string" ? (raw.trim() ? JSON.parse(raw) : null) : raw;
      const input = marketSubmissions.parseSubmission(body);
      if (input.status !== "draft") {
        // 同来源先判幂等：重跑导入应拿回原记录，而不是被标题查重挡住。
        const sameSource = await marketSubmissions.sourceDuplicate(input.sourceKey);
        if (!sameSource) {
          // Title is unique across pending/approved submissions and already published catalog entries.
          const title = input.title.toLowerCase();
          if (allMarketItems(input.type).some((item) => String(item.title ?? "").trim().toLowerCase() === title)) {
            return json(res, 409, { error: "商城里已有同名条目，请换一个标题。" });
          }
          const duplicate = await marketSubmissions.checkTitle(input.title);
          if (duplicate.taken) return json(res, 409, { error: "已经有同标题的投稿，请换一个标题。" });
        }
      }
      const result = await marketSubmissions.submit({ ...input, authorId: actor.id, authorEmail: actor.email });
      return json(res, 200, { ok: true, ...result });
    } catch (error) {
      const status = (error as { status?: number }).status ?? 400;
      return json(res, status, { error: error instanceof Error ? error.message : "投稿失败" });
    }
  }
  // 存草稿 / 改草稿 / 重新提交：只有作者本人能改 draft 或 rejected。
  const submissionEdit = /^\/api\/market\/submissions\/([^/]+)$/.exec(url.pathname);
  if (submissionEdit && (req.method === "PATCH" || req.method === "PUT")) {
    const actor = await marketActor(req);
    if (!actor) return json(res, 401, { error: "请先登录" });
    const raw = await readBody(req, 16 * 1024 * 1024).catch(() => null);
    try {
      const body = typeof raw === "string" ? (raw.trim() ? JSON.parse(raw) : null) : raw;
      const input = marketSubmissions.parseSubmission(body);
      const result = await marketSubmissions.update(decodeURIComponent(submissionEdit[1] ?? ""), actor.id, { ...input, authorId: actor.id, authorEmail: actor.email });
      if (!result) return json(res, 404, { error: "没有这条草稿，或当前状态不能修改" });
      return json(res, 200, { ok: true, ...result });
    } catch (error) {
      const status = (error as { status?: number }).status ?? 400;
      return json(res, status, { error: error instanceof Error ? error.message : "保存失败" });
    }
  }
  const submissionSubmit = /^\/api\/market\/submissions\/([^/]+)\/submit$/.exec(url.pathname);
  if (submissionSubmit && req.method === "POST") {
    const actor = await marketActor(req);
    if (!actor) return json(res, 401, { error: "请先登录" });
    const id = decodeURIComponent(submissionSubmit[1] ?? "");
    try {
      const rows = await marketSubmissions.mine(actor.id);
      const row = rows.find((entry) => String(entry.id) === id);
      if (!row) return json(res, 404, { error: "没有这条草稿" });
      const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload) ? row.payload as Record<string, unknown> : {};
      const input = marketSubmissions.parseSubmission({
        type: row.type, region: row.region, title: row.title, summary: row.summary,
        payload, status: "pending",
      });
      const duplicate = await marketSubmissions.checkTitle(input.title);
      if (duplicate.taken) return json(res, 409, { error: "已经有同标题的投稿，请换一个标题。" });
      const result = await marketSubmissions.update(id, actor.id, { ...input, authorId: actor.id, authorEmail: actor.email });
      if (!result) return json(res, 409, { error: "当前状态不能提交审核" });
      return json(res, 200, { ok: true, ...result });
    } catch (error) {
      const status = (error as { status?: number }).status ?? 400;
      return json(res, status, { error: error instanceof Error ? error.message : "提交失败" });
    }
  }
  if (req.method === "GET" && url.pathname === "/api/market/submissions/check") {
    const title = String(url.searchParams.get("title") ?? "").trim().slice(0, 120);
    if (title.length < 2) return json(res, 200, { taken: false, matches: [] });
    const submissions = await marketSubmissions.checkTitle(title);
    const catalog = MARKET_TYPES.flatMap((type) => allMarketItems(type))
      .filter((item) => String(item.title ?? "").trim().toLowerCase() === title.toLowerCase())
      .map((item) => String(item.title ?? ""));
    return json(res, 200, { taken: submissions.taken || catalog.length > 0, matches: [...catalog, ...submissions.matches].slice(0, 5) });
  }
  if (req.method === "GET" && url.pathname === "/api/market/my-submissions") {
    const user = (await sessionUser(req)) ?? (await bearerCloudUser(req));
    if (!user) return json(res, 401, { error: "请先登录" });
    return json(res, 200, { submissions: await marketSubmissions.mine(user.id) });
  }
  if (req.method === "GET" && url.pathname === "/api/admin/market/submissions") {
    if (!(await adminOrBot(req))) return json(res, 403, { error: "没有权限" });
    const wanted = String(url.searchParams.get("status") ?? "pending");
    const shown = ["pending", "approved", "rejected", "all"].includes(wanted) ? wanted : "pending";
    return json(res, 200, { submissions: await marketSubmissions.list(shown as "pending" | "approved" | "rejected" | "all") });
  }
  // 通过并上架：审核与上架合成一步，给管理员的快捷方式。审核仍会留下记录，
  // 上架走与 item-add 相同的校验，所以 ID 冲突、非法字符照样会被挡住。
  if (req.method === "POST" && url.pathname === "/api/admin/market/submissions/apply") {
    if (!(await adminOrBot(req))) return json(res, 403, { error: "没有权限" });
    const raw = await readBody(req).catch(() => null);
    try {
      const body = (typeof raw === "string" ? (raw.trim() ? JSON.parse(raw) : null) : raw) as { id?: string } | null;
      const submissionId = typeof body?.id === "string" ? body.id : "";
      if (!submissionId) return json(res, 400, { error: "缺少投稿 id" });
      const listed = await marketSubmissions.list("pending");
      const found = listed.find((row) => String(row.id) === submissionId);
      if (!found) return json(res, 409, { error: "这条投稿不是待审核状态" });
      const payload = found.payload;
      const fields = payload !== null && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
      const type = String(found.type ?? "");
      const id = String(fields.id ?? "").trim();
      const title = String(found.title ?? "").trim();
      if (!isMarketType(type)) return json(res, 400, { error: "投稿类型不合法" });
      if (!id) return json(res, 400, { error: "条目内容里缺少 id（上架需要它作为唯一标识）" });
      if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) return json(res, 400, { error: "id 只能包含字母、数字、点、下划线和短横线" });
      if (allMarketItems(type).some((item) => item.id === id)) return json(res, 409, { error: "该 ID 已存在，先改投稿里的 id" });
      // Publish approved attachments from staging to the static market tree. Metadata is still the admin's
      // decision; this only makes the reviewed file available where the storefront and installer can fetch it.
      const publishedFiles: string[] = [];
      const uploadRoot = process.env.MARKET_UPLOAD_DIR || "/opt/mengbot/market/uploads/submissions";
      const siteRoot = process.env.MARKET_SITE_DIR || "/opt/mengbot/market";
      let hasPackage = false;
      for (const file of Array.isArray(fields.files) ? fields.files : []) {
        const name = String((file as { name?: string }).name ?? "").slice(0, 120);
        if (!name) continue;
        const source = join(uploadRoot, submissionId, name);
        if (!existsSync(source)) continue;
        const extension = extname(name).toLowerCase();
        if (extension === ".md") hasPackage = true;
        const target = type === "skills" && extension === ".md"
          ? join(siteRoot, "files", "skills", id + ".md")
          : extension === ".md"
            ? join(siteRoot, "files", "packages", "zh", id + ".md")
            : join(siteRoot, "files", "submissions", id, name);
        mkdirSync(dirname(target), { recursive: true });
        cpSync(source, target);
        const relative = target.slice(siteRoot.length).replace(/\\/g, "/");
        publishedFiles.push(relative);
        // /files 实际由 teams-files 提供（站点构建也是同步到那里）：两份都写，审核通过后立即可安装，
        // 不用等下一次全站构建。
        if (relative.startsWith("/files/")) {
          const mirror = join(siteRoot, "teams-files", relative.slice("/files/".length));
          mkdirSync(dirname(mirror), { recursive: true });
          cpSync(target, mirror);
        }
        // 站点每次重建会用 dist 覆盖 teams-files/packages；把安装包同时写进构建源，重建后才不会消失。
        if (relative === "/files/packages/zh/" + id + ".md") {
          const packageSource = process.env.MARKET_PACKAGE_SOURCE_DIR || "/opt/mengbot/market-src/packages";
          if (existsSync(packageSource)) cpSync(target, join(packageSource, id + ".md"));
        }
      }
      // 员工模板：作者只填了提示词正文、没传文件时，上架这一步生成可安装的 BotMRR 包。
      // 这样“提示词正文”不是一段展示文本，而是客户端能直接装进员工的东西。
      if (type === "staff" && !hasPackage) {
        const prompt = String(fields.prompt ?? "").trim();
        if (!prompt) return json(res, 400, { error: "员工模板缺少提示词正文，无法生成安装包" });
        const target = join(siteRoot, "files", "packages", "zh", id + ".md");
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, staffPackageMarkdown({
          id,
          name: String(fields.name ?? title).trim() || title,
          position: String(fields.position ?? fields.role ?? "").trim(),
          summary: String(found.summary ?? "").trim(),
          category: String(fields.category ?? "").trim(),
          tags: Array.isArray(fields.tags) ? (fields.tags as unknown[]).map(String).filter(Boolean).slice(0, 12) : [],
          prompt,
          sourceRepo: String(fields.sourceRepo ?? "").trim(),
          sourceUrl: String(fields.sourceUrl ?? "").trim(),
          qualityNote: String(fields.qualityNote ?? "未评分").trim(),
        }), "utf8");
        const relative = target.slice(siteRoot.length).replace(/\\/g, "/");
        publishedFiles.push(relative);
        if (relative.startsWith("/files/")) {
          const mirror = join(siteRoot, "teams-files", relative.slice("/files/".length));
          mkdirSync(dirname(mirror), { recursive: true });
          cpSync(target, mirror);
        }
        const packageSource = process.env.MARKET_PACKAGE_SOURCE_DIR || "/opt/mengbot/market-src/packages";
        if (existsSync(packageSource)) cpSync(target, join(packageSource, id + ".md"));
      }
      const installUrl = publishedFiles.some((file) => file.endsWith("/files/skills/" + id + ".md"))
        ? "https://market.mengbot.com.cn/files/skills/" + id + ".md"
        : publishedFiles.some((file) => file.endsWith("/files/packages/zh/" + id + ".md"))
          ? "https://market.mengbot.com.cn/files/packages/zh/" + id + ".md"
          : "";
      const position = String(fields.position ?? fields.role ?? "").trim().slice(0, 120);
      const quality = String(fields.quality ?? "unscored").trim().slice(0, 20);
      const qualityNote = String(fields.qualityNote ?? "未评分").trim().slice(0, 40);
      const sourceRepo = String(fields.sourceRepo ?? "").trim().slice(0, 300);
      marketStore.added = marketStore.added ?? [];
      marketStore.added.push({
        type, id, title,
        summary: String(found.summary ?? "").trim(),
        category: String(fields.category ?? "").trim(),
        tags: Array.isArray(fields.tags) ? (fields.tags as unknown[]).map(String).filter(Boolean).slice(0, 12) : [],
        author: typeof found.author_email === "string" && found.author_email ? found.author_email : "MengBot",
        published: new Date().toISOString().slice(0, 10),
        extra: {
          ...(installUrl ? { installUrl } : {}),
          ...(publishedFiles.length ? { publishedFiles, files: fields.files } : {}),
          ...(position ? { position } : {}),
          ...(quality ? { quality } : {}),
          ...(qualityNote ? { qualityNote } : {}),
          ...(sourceRepo ? { sourceRepo } : {}),
          ...(typeof fields.sourceUrl === "string" && fields.sourceUrl ? { sourceUrl: fields.sourceUrl } : {}),
          ...(typeof fields.sourceKey === "string" && fields.sourceKey ? { sourceKey: fields.sourceKey } : {}),
        },
      });
      await persistMarket();
      await marketSubmissions.review(submissionId, "approved", "admin", "通过并上架");
      return json(res, 200, { ok: true, type, id, files: publishedFiles, installUrl });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : "上架失败" });
    }
  }
  if (req.method === "POST" && url.pathname === "/api/admin/market/submissions/review") {
    if (!(await adminOrBot(req))) return json(res, 403, { error: "没有权限" });
    const raw = await readBody(req).catch(() => null);
    const body = (typeof raw === "string" ? (raw.trim() ? JSON.parse(raw) : null) : raw) as { id?: string; decision?: string; note?: string } | null;
    const id = typeof body?.id === "string" ? body.id : "";
    const decision = body?.decision === "approved" || body?.decision === "rejected" ? body.decision : null;
    if (!id || !decision) return json(res, 400, { error: "缺少 id 或 decision" });
    const done = await marketSubmissions.review(id, decision, "admin", typeof body?.note === "string" ? body.note : "");
    return done ? json(res, 200, { ok: true }) : json(res, 409, { error: "这条投稿不是待审核状态" });
  }
  if (req.method === "DELETE" && url.pathname === "/api/admin/market/item") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const type = String(url.searchParams.get("type") ?? "");
    const id = String(url.searchParams.get("id") ?? "");
    if (!isMarketType(type) || !id) return json(res, 400, { error: "参数不对" });
    const before = (marketStore.added ?? []).length;
    marketStore.added = (marketStore.added ?? []).filter((item) => !(item.type === type && item.id === id));
    if (marketStore.added.length === before) return json(res, 404, { error: "只能删除后台新增的条目" });
    delete marketStore.items[marketKey(type, id)];
    await persistMarket();
    return json(res, 200, { ok: true });
  }
  if (req.method === "PUT" && url.pathname === "/api/admin/market/item") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req)) as { type?: string; id?: string; hidden?: boolean; featured?: boolean; title?: string; summary?: string; tags?: string[]; version?: string };
      const type = String(body.type ?? "");
      const id = String(body.id ?? "");
      if (!isMarketType(type) || !id) return json(res, 400, { error: "参数不对" });
      const key = marketKey(type, id);
      const state = marketStore.items[key] ?? {};
      if (typeof body.hidden === "boolean") state.hidden = body.hidden;
      if (typeof body.featured === "boolean") state.featured = body.featured;
      if (typeof body.title === "string" && body.title.trim()) state.title = body.title.trim();
      if (typeof body.summary === "string") state.summary = body.summary.trim();
      if (Array.isArray(body.tags)) state.tags = body.tags.map(String).map((tag) => tag.trim()).filter(Boolean).slice(0, 12);
      // The version the storefront and the client show; empty means "fall back to the item's own or its date".
      if (typeof body.version === "string") {
        const version = body.version.trim().slice(0, 40);
        if (version) state.version = version; else delete state.version;
      }
      marketStore.items[key] = state;
      await persistMarket();
      return json(res, 200, { ok: true });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (req.method === "GET" && url.pathname === "/api/admin/market/stats") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const response = await fetch(marketStatsUrl, { signal: AbortSignal.timeout(5000) });
      const stats = await response.json() as { counts?: Record<string, { views?: number; likes?: number }>; site?: { today?: number; total?: number } };
      const kindToType: Record<string, MarketType> = { skill: "skills", app: "apps", mcp: "mcp", team: "teams", staff: "staff" };
      const titles = new Map<string, string>();
      for (const type of ["skills", "apps", "mcp", "teams", "staff"] as MarketType[]) {
        for (const item of allMarketItems(type)) titles.set(type + ":" + item.id, item.title);
      }
      const rows = Object.entries(stats.counts ?? {}).map(([key, data]) => {
        const [kind, ...rest] = key.split(":");
        const type = kindToType[kind ?? ""] ?? "skills";
        const id = rest.join(":");
        // 下架的条目仍保留历史数据，但看板上标出来，免得以为它还在站上。
        return { key, title: titles.get(type + ":" + id) ?? id, views: Number(data.views ?? 0), likes: Number(data.likes ?? 0), hidden: Boolean(marketStore.items[type + ":" + id]?.hidden) };
      });
      const types: MarketType[] = ["skills", "apps", "mcp", "teams", "staff"];
      const byType = types.map((type) => {
        const prefix = Object.entries(kindToType).find(([, value]) => value === type)?.[0] ?? "";
        const typed = rows.filter((row) => row.key.startsWith(prefix + ":"));
        const items = allMarketItems(type);
        const hidden = items.filter((item) => Boolean(marketStore.items[type + ":" + item.id]?.hidden)).length;
        return {
          type,
          total: items.length,
          live: items.length - hidden,
          hidden,
          views: typed.reduce((sum, row) => sum + row.views, 0),
          likes: typed.reduce((sum, row) => sum + row.likes, 0),
        };
      });
      return json(res, 200, {
        site: { today: Number(stats.site?.today ?? 0), total: Number(stats.site?.total ?? 0) },
        byType,
        topViews: [...rows].sort((left, right) => right.views - left.views).slice(0, 10),
        topLikes: [...rows].sort((left, right) => right.likes - left.likes).slice(0, 10),
      });
    } catch (error) {
      return json(res, 200, { site: { today: 0, total: 0 }, topViews: [], topLikes: [], error: error instanceof Error ? error.message : String(error) });
    }
  }
  const adImageMatch = url.pathname.match(/^\/ad-image\/([A-Za-z0-9._-]+)$/);
  if (req.method === "GET" && adImageMatch) {
    const file = join(adImageDir, adImageMatch[1]!);
    if (!existsSync(file)) return json(res, 404, { error: "not found" });
    res.writeHead(200, { "content-type": "image/" + (file.endsWith(".png") ? "png" : file.endsWith(".webp") ? "webp" : file.endsWith(".gif") ? "gif" : "jpeg"), "cache-control": "public, max-age=86400" });
    return res.end(readFileSync(file));
  }
  if (req.method === "POST" && url.pathname === "/api/admin/market/ad-image") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req, 6 * 1024 * 1024)) as { id?: string; dataUrl?: string };
      const id = String(body.id ?? "").replace(/[^A-Za-z0-9_-]/g, "");
      const dataUrl = String(body.dataUrl ?? "");
      const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!id || !match) return json(res, 400, { error: "参数不对" });
      mkdirSync(adImageDir, { recursive: true });
      removeAdImages(id);
      const filename = id + "." + suffixFromDataUrl(dataUrl);
      writeFileSync(join(adImageDir, filename), Buffer.from(match[2] ?? "", "base64"), { mode: 0o600 });
      const url = marketPublicUrl + "/uploads/ads/" + filename;
      const ads = marketAds();
      const slot = ads.slots.find((entry) => entry.id === id);
      if (slot) { slot.image = url; marketStore.ads = { ...ads, slots: ads.slots }; await persistMarket(); }
      return json(res, 200, { ok: true, image: url });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (req.method === "DELETE" && url.pathname === "/api/admin/resource/ad") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const name = String(url.searchParams.get("name") ?? "");
    if (!/^[A-Za-z0-9._-]+$/.test(name)) return json(res, 400, { error: "文件名不合法" });
    const file = join(adImageDir, name);
    if (!existsSync(file)) return json(res, 404, { error: "文件不存在" });
    rmSync(file, { force: true });
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/api/admin/market/rail") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const current = marketStore.rail ?? { stats: true, hot: true, ads: true };
    if (req.method === "GET") return json(res, 200, current);
    if (req.method === "PUT") {
      try {
        const body = JSON.parse(await readBody(req)) as { stats?: boolean; hot?: boolean; ads?: boolean };
        marketStore.rail = { stats: body.stats ?? current.stats, hot: body.hot ?? current.hot, ads: body.ads ?? current.ads };
        await persistMarket();
        return json(res, 200, { ok: true });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  if (req.method === "POST" && url.pathname === "/api/admin/market/ad-add") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req)) as { placement?: string };
      const ads = marketAds();
      const id = "ad-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      ads.slots.push({ id, placement: body.placement === "banner" ? "banner" : "rail", size: "", title: "新广告", body: "", cta: "", href: "", enabled: true });
      marketStore.ads = { ...ads, slots: ads.slots };
      await persistMarket();
      return json(res, 200, { ok: true, ad: ads.slots[ads.slots.length - 1] });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (req.method === "DELETE" && url.pathname === "/api/admin/market/ad") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const id = String(url.searchParams.get("id") ?? "");
    if (!id) return json(res, 400, { error: "缺少 id" });
    const ads = marketAds();
    const before = ads.slots.length;
    ads.slots = ads.slots.filter((slot) => slot.id !== id);
    if (ads.slots.length === before) return json(res, 404, { error: "广告不存在" });
    marketStore.ads = { ...ads, slots: ads.slots };
    await persistMarket();
    removeAdImages(id);
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/api/admin/market/ads") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (req.method === "GET") return json(res, 200, marketAds());
    if (req.method === "PUT") {
      try {
        const body = JSON.parse(await readBody(req)) as { note?: string; slots?: MarketAd[] };
        if (!Array.isArray(body.slots)) return json(res, 400, { error: "slots 必须是数组" });
        marketStore.ads = { ...(marketAds().note ? { note: marketAds().note } : {}), slots: body.slots.slice(0, 20).map((slot) => ({
          id: String(slot.id ?? ""), placement: slot.placement === "banner" ? "banner" : "rail", size: String(slot.size ?? ""),
          title: String(slot.title ?? ""), body: String(slot.body ?? ""), cta: String(slot.cta ?? ""), href: String(slot.href ?? ""), image: String(slot.image ?? ""), enabled: slot.enabled !== false,
        })) };
        await persistMarket();
        return json(res, 200, { ok: true });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  if (url.pathname === "/api/admin/market/downloads") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (req.method === "GET") return json(res, 200, marketDownloads());
    if (req.method === "PUT") {
      try {
        const body = JSON.parse(await readBody(req)) as MarketDownloads;
        if (!Array.isArray(body.platforms)) return json(res, 400, { error: "platforms 必须是数组" });
        marketStore.downloads = {
          note: String(body.note ?? ""),
          releasePage: String(body.releasePage ?? ""),
          official: String(body.official ?? ""),
          mirrorBase: String(body.mirrorBase ?? ""),
          platforms: body.platforms.slice(0, 20).map((platform) => ({
            id: String(platform.id ?? ""), label: String(platform.label ?? ""), detail: String(platform.detail ?? ""),
            file: String(platform.file ?? ""), mirror: String(platform.mirror ?? ""),
          })),
        };
        await persistMarket();
        return json(res, 200, { ok: true });
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  if (url.pathname === "/api/admin/market/config") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    // Read-only report for the publish panel. The command itself is deployment configuration (MARKET_REBUILD_CMD)
    // and is deliberately not returned or editable: it runs through a shell with the container environment.
    if (req.method === "GET") {
      return json(res, 200, { configured: Boolean(marketRebuildCommand) });
    }
    return json(res, 405, { error: "重建命令由部署环境的 MARKET_REBUILD_CMD 决定，控制台不可修改" });
  }
  if (req.method === "PUT" && url.pathname === "/api/admin/market/items") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req)) as { type?: string; ids?: string[]; hidden?: boolean; featured?: boolean };
      const type = String(body.type ?? "");
      const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
      if (!isMarketType(type) || !ids.length) return json(res, 400, { error: "参数不对" });
      for (const id of ids) {
        const key = marketKey(type, id);
        const state = marketStore.items[key] ?? {};
        if (typeof body.hidden === "boolean") state.hidden = body.hidden;
        if (typeof body.featured === "boolean") state.featured = body.featured;
        marketStore.items[key] = state;
      }
      await persistMarket();
      return json(res, 200, { ok: true, updated: ids.length });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (req.method === "GET" && url.pathname === "/api/admin/market/releases") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    return json(res, 200, { releases: listReleases() });
  }
  if (req.method === "POST" && url.pathname === "/api/admin/market/rollback") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req)) as { id?: string };
      const ok = rollbackMarket(String(body.id ?? ""));
      if (!ok) return json(res, 400, { error: "快照不存在" });
      return json(res, 200, { ok: true });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (req.method === "POST" && url.pathname === "/api/admin/market/rebuild") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    // The same path the automatic publish takes: snapshot first, then the build that reads it.
    const result = await publishMarketSite("manual");
    if (!result) return json(res, 500, { ok: false, output: "发布失败", at: new Date().toISOString() });
    return json(res, result.ok ? 200 : 400, result);
  }
  if (req.method === "POST" && url.pathname === "/api/admin/clear-test") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    let removed = 0;
    for (const order of store.all()) {
      if (order.test && store.remove(order.id)) removed += 1;
    }
    await flushOrders();
    return json(res, 200, { ok: true, removed });
  }
  /* ---- 云桌面运维：看实例、重试开通、停用/恢复、回收 ---- */
  /* ---- 云电脑设置：后台可改，不用登机器改 .env ---- */
  if (url.pathname === "/api/admin/cloud-settings" && req.method === "GET") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const pick = (key: string, fallback = "") => String(process.env[key] ?? fallback);
    return json(res, 200, {
      settings: {
        provider: pick("CLOUD_DESKTOP_PROVIDER", "manual"),
        region: pick("TENCENT_REGION", "ap-guangzhou"),
        instanceType: pick("TENCENT_CVD_INSTANCE_TYPE"),
        imageId: pick("TENCENT_CVD_IMAGE_ID"),
        vpcId: pick("TENCENT_CVD_VPC_ID"),
        subnetId: pick("TENCENT_CVD_SUBNET_ID"),
        departmentId: pick("TENCENT_CVD_DEPARTMENT_ID"),
        defaultMail: pick("TENCENT_CVD_DEFAULT_MAIL"),
        passwordSet: Boolean(process.env.TENCENT_CVD_DEFAULT_PASSWORD),
        pwdKeySet: Boolean(process.env.TENCENT_CVD_PWD_KEY),
        maxPerUser: pick("CLOUD_DESKTOP_MAX_PER_USER", "1"),
      },
    });
  }
  if (url.pathname === "/api/admin/cloud-settings" && req.method === "PUT") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const body = JSON.parse(await readBody(req)) as Record<string, string | undefined>;
    const map: Record<string, string> = {
      provider: "CLOUD_DESKTOP_PROVIDER",
      region: "TENCENT_REGION",
      instanceType: "TENCENT_CVD_INSTANCE_TYPE",
      imageId: "TENCENT_CVD_IMAGE_ID",
      vpcId: "TENCENT_CVD_VPC_ID",
      subnetId: "TENCENT_CVD_SUBNET_ID",
      departmentId: "TENCENT_CVD_DEPARTMENT_ID",
      defaultMail: "TENCENT_CVD_DEFAULT_MAIL",
      defaultPassword: "TENCENT_CVD_DEFAULT_PASSWORD",
      pwdKey: "TENCENT_CVD_PWD_KEY",
      maxPerUser: "CLOUD_DESKTOP_MAX_PER_USER",
    };
    const saved: string[] = [];
    for (const [field, envKey] of Object.entries(map)) {
      const value = body[field];
      if (typeof value !== "string" || value === "") continue;
      process.env[envKey] = value;
      saved.push(envKey);
    }
    // 持久化到 kv，重启后 ensureReady 会读回来
    if (pool) {
      const existing = await loadKv<Record<string, string>>(pool, "cloud_settings").catch(() => null);
      const merged = { ...existing, ...Object.fromEntries(saved.map((key) => [key, process.env[key] ?? ""])) };
      await saveKv(pool, "cloud_settings", merged).catch(() => {});
    }
    auditAdmin(req, "cloud.settings.update", "settings", "cloud", { keys: saved });
    return json(res, 200, { ok: true, saved });
  }
  /* ---- 内部告警入口：对账脚本、外部巡检把异常推到这里 ---- */
  if (url.pathname === "/api/admin/alert" && req.method === "POST") {
    // Either a signed-in operator or the dedicated machine token (already validated above, no role attached).
    if (!alertAuth && !adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    let body: { title?: string; text?: string } = {};
    try { body = JSON.parse(await readBody(req)) as typeof body; } catch { return json(res, 400, { error: "请求格式不对" }); }
    const title = cleanText(String(body.title ?? ""), 80) || "内部告警";
    const text = cleanText(String(body.text ?? ""), 1200);
    if (!text) return json(res, 400, { error: "text 不能为空" });
    opsAlert(title, text.split("\n").slice(0, 20), req);
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/api/admin/credits/adjust" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    await ensureReady();
    const body = JSON.parse(await readBody(req)) as { email?: string; delta?: number; reason?: string };
    const email = String(body.email ?? "").trim().toLowerCase();
    const delta = Math.trunc(Number(body.delta ?? 0));
    if (!isEmailAddress(email) || !delta) return json(res, 400, { error: "邮箱或点数不对" });
    const found = await pool.query("select id from users where lower(email) = lower($1) limit 1", [email]);
    const userId = String((found.rows[0] as { id?: string } | undefined)?.id ?? "");
    if (!userId) return json(res, 404, { error: "没有这个账号" });
    await pool.query("insert into credit_ledger (user_id, delta, reason, ref) values ($1,$2,$3,$4)", [userId, delta, String(body.reason ?? "admin-adjust").slice(0, 60), "admin:" + Date.now()]);
    auditAdmin(req, "credits.adjust", "user", userId, { email, delta });
    const adjActor = adminActor(req);
    opsAlert("点数调整", ["账号：" + email, "变动：" + (delta > 0 ? "+" : "") + delta + " 点", "原因：" + String(body.reason ?? "admin-adjust"), "操作人：" + (adjActor?.email || "内部令牌")], req);
    return json(res, 200, { ok: true, email, delta });
  }
  if (req.method === "GET" && url.pathname === "/api/admin/cloud-desktops") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 200, { items: [] });
    await ensureReady();
    const status = String(url.searchParams.get("status") || "all");
    const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
    const rows = await pool.query(
      "select id, user_id, email, order_id, plan_sku, provider, external_id, status, connect_url, expires_at, attempts, last_error, created_at, updated_at from cloud_desktops order by created_at desc limit 300",
    );
    const items = (rows.rows as Array<Record<string, unknown>>).filter((row) => {
      if (status !== "all" && row.status !== status) return false;
      if (!q) return true;
      const hay = [row.id, row.email, row.plan_sku, row.external_id].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
    return json(res, 200, { items });
  }
  const adminCloud = url.pathname.match(/^\/api\/admin\/cloud-desktops\/([^/]+)\/(retry|suspend|resume|release)$/);
  if (adminCloud && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (!pool) return json(res, 503, { error: "需要数据库" });
    await ensureReady();
    const row = await findDesktop(pool, adminCloud[1]!);
    if (!row) return json(res, 404, { error: "云桌面不存在" });
    const op = adminCloud[2]!;
    const next = op === "retry"
      ? await refreshDesktop(pool, cloudDesktopProvider, row.id)
      : op === "suspend"
        ? await suspendDesktop(pool, cloudDesktopProvider, row.id)
        : op === "resume"
          ? await resumeDesktop(pool, cloudDesktopProvider, row.id)
          : await releaseDesktop(pool, cloudDesktopProvider, row.id);
    auditAdmin(req, "cloud-desktop." + op, "cloud_desktop", row.id, { email: row.email, planSku: row.plan_sku });
    return json(res, 200, { desktop: next ? desktopView(next) : null });
  }
  if (req.method === "GET" && url.pathname === "/api/admin/orders") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    // Abandoned checkouts should not clutter the list forever.
    for (const order of store.all()) {
      if (order.status === "new" && Date.now() - new Date(order.createdAt).getTime() > 30 * 60_000) {
        store.update(order.id, { status: "expired" });
      }
    }
    const status = url.searchParams.get("status");
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(5, Number(url.searchParams.get("pageSize") ?? 20) || 20));
    // 来源筛选：note 里的 source:xxx 归因（全部 / 指定标识 / 其他 / 无来源）
    const source = String(url.searchParams.get("source") ?? "all").trim().toLowerCase();
    const merchantFilter = String(url.searchParams.get("merchant") ?? "all").trim().toLowerCase();
    const sourceOf = (note: unknown): string => {
      const match = /(?:^|\s)source:([A-Za-z0-9._-]+)/.exec(String(note ?? ""));
      return match ? match[1]!.toLowerCase() : "";
    };
    const filtered = store.all()
      .filter((order) => status === "all" || order.status === (status ?? "review"))
      .filter((order) => {
        if (merchantFilter !== "all" && merchantFilter) {
          const value = String(order.merchant ?? "").toLowerCase();
          if (merchantFilter === "mengbot") { if (value) return false; }
          else if (value !== merchantFilter) return false;
        }
        if (source === "all" || !source) return true;
        const value = sourceOf(order.note);
        if (source === "none") return !value;
        if (source === "other") return Boolean(value) && !CHANNELS.has(sourceChannel(value)) && !value.startsWith("merchant-") && !value.startsWith("memory-eternal");
        if (source === "merchant") return value.startsWith("merchant-");
        // 渠道筛选按前缀：source=client 同时命中 client 与 client.app_card。
        return sourceMatches(value, source) || value === source;
      })
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const total = filtered.length;
    const orders = filtered.slice((page - 1) * pageSize, page * pageSize);
    // 每单附上云桌面状态，后台就能直接看到「确认收款后有没有开出来」
    let withDesktops: unknown = orders;
    if (pool && orders.length) {
      try {
        await ensureReady();
        const ids = orders.map((order) => order.id);
        const rows = await pool.query(
          "select order_id, id, status, provider, external_id, connect_url, last_error from cloud_desktops where order_id = any($1::text[])",
          [ids],
        );
        const byOrder = new Map<string, Record<string, unknown>>();
        for (const row of rows.rows as Array<Record<string, unknown>>) byOrder.set(String(row.order_id), row);
        withDesktops = orders.map((order) => ({ ...order, desktop: byOrder.get(order.id) ?? null }));
      } catch (error) {
        console.error("[admin] 附云桌面状态失败：" + (error instanceof Error ? error.message : String(error)));
      }
    }
    return json(res, 200, { orders: withDesktops, total, page, pageSize });
  }
  // 订阅与商户：超管/管理员看全部（可按商户筛），商户角色只看自己（强制 merchant_id）。
  if (url.pathname === "/api/admin/subscriptions" && req.method === "GET") {
    const actor = adminActor(req);
    if (!actor || !pool) return json(res, 403, { error: "没有权限" });
    const scoped = actor.role === "merchant";
    if (scoped && !actor.merchantId) return json(res, 403, { error: "账号未绑定商户" });
    const wanted = scoped ? actor.merchantId! : String(url.searchParams.get("merchant") ?? "").trim();
    const merchants = await pool.query("select id, name, owner_email, plan_sku, status from merchants order by created_at");
    const rows = await pool.query(
      "select coalesce(merchant,'') as merchant, lower(email) as email, sku, status, paid_at, refunded_fen from orders " +
        "where kind = 'subscription' and email is not null" + (wanted ? " and coalesce(merchant,'') = $1" : ""),
      wanted ? [wanted] : [],
    );
    // 按 (商户, 邮箱) 聚合成一条订阅视图
    const byKey = new Map<string, Array<{ sku: string; priceFen: number; paidAt: string | Date | null; refundedFen: number }>>();
    for (const row of rows.rows as Array<{ merchant: string; email: string; sku: string; status: string; paid_at: string | null; refunded_fen: number }>) {
      if (row.status !== "paid") continue;
      const key = row.merchant + "|" + row.email;
      const list = byKey.get(key) ?? [];
      list.push({ sku: row.sku, priceFen: SUBSCRIPTION_PLANS[row.sku]?.priceFen ?? 0, paidAt: row.paid_at, refundedFen: Number(row.refunded_fen ?? 0) });
      byKey.set(key, list);
    }
    const items = [...byKey.entries()].map(([key, orders]) => {
      const [merchant, email] = key.split("|");
      const view = currentSubscription(orders);
      return {
        merchant: merchant || "",
        merchantName: (merchants.rows as Array<{ id: string; name: string }>).find((m) => m.id === merchant)?.name ?? (merchant || "MengBot 自营"),
        email,
        sku: view?.sku ?? orders[orders.length - 1]?.sku ?? "",
        plan: view ? { name: view.name, tier: view.tier, daysLeft: view.daysLeft, activeUntil: view.activeUntil, cards: view.cards, rpm: view.rpm, vaults: view.vaults } : null,
        active: Boolean(view),
      };
    });
    return json(res, 200, {
      scoped,
      merchantId: scoped ? actor.merchantId : null,
      merchants: scoped ? (merchants.rows as Array<{ id: string; name: string }>).filter((m) => m.id === actor.merchantId) : merchants.rows,
      items,
      plans: Object.values(SUBSCRIPTION_PLANS).map((plan) => ({ sku: plan.id, name: plan.name, priceFen: plan.priceFen, days: plan.days, tier: plan.tier })),
    });
  }
  // 后台手动开通/赠期：插一条已支付订阅订单，权益按现有推导立刻生效。
  if (url.pathname === "/api/admin/subscriptions/grant" && req.method === "POST") {
    const actor = adminActor(req);
    if (!actor || !pool) return json(res, 403, { error: "没有权限" });
    let body: { merchant?: string; email?: string; sku?: string; note?: string } = {};
    try { body = JSON.parse(await readBody(req)) as typeof body; }
    catch { return json(res, 400, { error: "请求格式不对" }); }
    const scoped = actor.role === "merchant";
    if (scoped && !actor.merchantId) return json(res, 403, { error: "账号未绑定商户" });
    const merchant = scoped ? actor.merchantId! : String(body.merchant ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const sku = String(body.sku ?? "").trim();
    if (!isEmailAddress(email)) return json(res, 400, { error: "邮箱不对" });
    const plan = SUBSCRIPTION_PLANS[sku];
    if (!plan) return json(res, 400, { error: "套餐不存在" });
    if (scoped && !String(plan.tier).startsWith("memory") && !String(plan.tier).startsWith("merchant")) {
      return json(res, 403, { error: "商户账号只能开通本商户的套餐" });
    }
    const now = new Date().toISOString();
    const id = "MBG" + randomBytes(5).toString("hex").toUpperCase();
    await pool.query(
      "insert into orders (id, sku, kind, price_fen, phone, email, note, merchant, status, created_at, paid_at) values ($1,$2,'subscription',0,'',$3,$4,$5,'paid',$6,$6)",
      [id, sku, email, String(body.note ?? "后台开通").slice(0, 100), merchant || null, now],
    );
    afterOrderPaid({ id, sku, kind: "subscription", priceFen: 0, status: "paid", email, createdAt: now, paidAt: now } as PayOrder);
    auditAdmin(req, "subscription.grant", "order", id, { merchant, email, sku, by: actor.email });
    return json(res, 200, { ok: true, orderId: id, merchant, email, sku });
  }
  if (url.pathname === "/api/admin/merchant-renewal-check" && req.method === "POST") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const sent = await remindMerchantRenewals();
    return json(res, 200, { ok: true, sent });
  }
  if (url.pathname === "/api/admin/entitlement-audit") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    if (req.method === "POST") {
      lastEntitlementAudit = auditEntitlements(store.all(), { now: Date.now() });
      auditAdmin(req, "entitlement.audit", "entitlement", "all", { errors: lastEntitlementAudit.counts.error });
      return json(res, 200, lastEntitlementAudit);
    }
    if (req.method === "GET") {
      return json(res, 200, lastEntitlementAudit ?? auditEntitlements(store.all(), { now: Date.now() }));
    }
  }
  if (req.method === "GET" && url.pathname === "/api/admin/stats") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    const all = store.all().filter((order) => !order.test);
    const paid = all.filter((order) => order.status === "paid");
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const today = paid.filter((order) => order.paidAt && new Date(order.paidAt) >= startOfDay);
    return json(res, 200, {
      pending: all.filter((order) => order.status === "review").length,
      paid: paid.length,
      todayCount: today.length,
      todayFen: today.reduce((sum, order) => sum + order.priceFen - (order.refundedFen ?? 0), 0),
      totalFen: paid.reduce((sum, order) => sum + order.priceFen - (order.refundedFen ?? 0), 0),
    });
  }
  if (req.method === "POST" && url.pathname === "/api/admin/confirm") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有权限" });
    try {
      const body = JSON.parse(await readBody(req)) as { orderId?: string };
      const order = store.get(String(body.orderId ?? ""));
      if (!order) return json(res, 404, { error: "订单不存在" });
      if (order.status === "paid") return json(res, 200, { ok: true, code: order.code, subscription: order.kind === "subscription" });
      if (order.kind === "subscription") {
        store.markPaid(order.id, order.aoid ?? "manual");
        queueEntitlementEvent(store.get(order.id), "entitlement.updated");
        afterOrderPaid(store.get(order.id));
        await flushOrders();
        return json(res, 200, { ok: true, subscription: true });
      }
      const code = order.kind === "unlock" ? (order.code ?? mintUnlockCode({ sku: order.sku, id: order.id, privateKeyPem: keyPem })) : undefined;
      store.markPaid(order.id, order.aoid ?? "manual", code);
      queueEntitlementEvent(store.get(order.id), "entitlement.updated");
      afterOrderPaid(store.get(order.id));
      await flushOrders();
      return json(res, 200, { ok: true, code });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (req.method === "POST" && url.pathname === "/api/admin/refund") {
    if (!adminAuthorized(req)) return json(res, 403, { error: "没有退款权限" });
    try {
      const body = JSON.parse(await readBody(req)) as { orderId?: string; priceFen?: number };
      const order = store.get(String(body.orderId ?? ""));
      if (!order || order.status !== "paid" || !order.aoid) return json(res, 400, { error: "订单不存在或未支付" });
      const fen = Number(body.priceFen ?? order.priceFen);
      if (!Number.isInteger(fen) || fen <= 0 || fen > order.priceFen) return json(res, 400, { error: "退款金额不合法" });
      const nextRefunded = (order.refundedFen ?? 0) + fen;
      const fullRefund = nextRefunded >= order.priceFen;
      if (MOCK || channelMode() === "manual") {
        store.update(order.id, { refundedFen: nextRefunded, ...(fullRefund ? { status: "refunded" } : {}) });
        if (fullRefund) queueEntitlementEvent(store.get(order.id), "subscription.canceled");
        await flushOrders();
        return json(res, 200, { ok: true, refundedFen: fen, refunded: fullRefund });
      }
      const refund = await refundOrder({ aid: settings.payment.xorpayAid, secret: settings.payment.xorpaySecret, notifyUrl: "" }, { aoid: order.aoid, price: (fen / 100).toFixed(2) });
      if (!refund.ok) return json(res, 400, { error: xorpayErrorText(refund.status) });
      store.update(order.id, { refundedFen: nextRefunded, ...(fullRefund ? { status: "refunded" } : {}) });
        if (fullRefund) queueEntitlementEvent(store.get(order.id), "subscription.canceled");
      await flushOrders();
      return json(res, 200, { ok: true, refundedFen: fen, refunded: fullRefund });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (req.method === "POST" && url.pathname === "/api/notify/xorpay") {
    // Only the automatic XorPay channel has signed callbacks. In manual mode the secret is empty, and the old
    // code accepted a callback whose sign was computed over that empty secret (free unlock codes / subscriptions).
    if (channelMode() !== "xorpay" || !settings.payment.xorpaySecret) return json(res, 404, { error: "not found" });
    const text = await readBody(req);
    const fields = Object.fromEntries(new URLSearchParams(text)) as Record<string, string>;
    if (!verifyNotify(fields, settings.payment.xorpaySecret)) return json(res, 400, { error: "bad sign" });
    const id = fields.order_id ?? "";
    const order = store.get(id);
    if (!order) return json(res, 200, { ok: true, ignored: true });
    // The signed fields include the price, but the order row is what we credit: a callback for another amount
    // must not settle it. (XorPay sends yuan as a string, e.g. "9.00".)
    if (!notifyAmountMatches(fields.pay_price ?? "", order.priceFen)) {
      return json(res, 400, { error: "amount mismatch" });
    }
    // Refunded/paid orders are terminal for a callback: a late or replayed notification must not re-open them.
    if (order.status !== "paid" && order.status !== "refunded") {
      const code = order.kind === "unlock" ? mintUnlockCode({ sku: order.sku, id: order.id, privateKeyPem: keyPem }) : undefined;
      store.markPaid(order.id, fields.aoid ?? "", code);
      queueEntitlementEvent(store.get(order.id), "entitlement.updated");
      afterOrderPaid(store.get(order.id));
    }
    res.writeHead(200, { "content-type": "text/plain" });
    return res.end("ok");
  }
  if (MOCK && req.method === "POST" && url.pathname.startsWith("/api/mock/pay/")) {
    const id = url.pathname.slice("/api/mock/pay/".length);
    const order = store.get(id);
    if (!order) return json(res, 404, { error: "no order" });
    store.markPaid(id, "mock", order.kind === "unlock" ? mintUnlockCode({ sku: order.sku, id, privateKeyPem: keyPem }) : undefined);
    afterOrderPaid(store.get(id));
    await flushOrders();
    return json(res, 200, { ok: true });
  }
  json(res, 404, { error: "not found" });
});

server.listen(PORT, () => console.log("MengBot pay service on http://0.0.0.0:" + PORT + (DATABASE_URL ? " (postgres)" : "") + (MOCK ? " (mock)" : "")));