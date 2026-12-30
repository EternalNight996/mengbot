// Periodic, read-only calibration against apikey's authoritative account usage feed (GET /v1/usage/recent).
//
// Security boundary: the mb_acct_ account token stays in this module's closure. It is sent only in the Authorization header
// to an origin that passes gateway-account's allowlist, never put in a URL, snapshot, cache file or log line. Rows are
// narrowed to display-safe fields before they enter memory or disk: userId/keyId/glKeyId/email and raw gateway payloads
// are dropped. This module never writes the local usage ledger or trace spans: it only publishes an independent snapshot.
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { AppConfig } from "../config.ts";
import { writeFileAtomic } from "../atomic.ts";
import { isOurGateway } from "../gateway-account.ts";
import type {
  ApikeyCalibrationErrorCode, ApikeyCalibrationItem, ApikeyUsageSnapshot,
} from "../../shared/apikey-usage.ts";

/** Optional override, in milliseconds; clamped to one to five minutes. */
export const USAGE_CALIBRATION_INTERVAL_ENV = "MB_USAGE_CALIBRATION_INTERVAL_MS";
export const USAGE_CALIBRATION_DEFAULT_INTERVAL_MS = 180_000;
export const USAGE_CALIBRATION_MIN_INTERVAL_MS = 60_000;
export const USAGE_CALIBRATION_MAX_INTERVAL_MS = 300_000;

const ACCOUNT_TOKEN_PREFIX = "mb_acct_";
const DEFAULT_ACCOUNT_GATEWAY = "https://apikey.mengbot.com.cn/v1";
const INITIAL_DELAY_MS = 1_500;
const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const MAX_ITEMS = MAX_PAGES * PAGE_SIZE;
const PAGE_TIMEOUT_MS = 8_000;
const TOTAL_TIMEOUT_MS = 20_000;
const AUTH_PAUSE_MS = 30 * 60_000;
const MAX_BACKOFF_MS = 30 * 60_000;
const CACHE_VERSION = 2;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const CACHE_PATH = ["usage", "apikey-calibration.json"] as const;

/** The configured calibration interval: default three minutes, env clamped to 60–300 seconds. */
export function calibrationIntervalMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = String(env[USAGE_CALIBRATION_INTERVAL_ENV] ?? "").trim();
  if (!raw) return USAGE_CALIBRATION_DEFAULT_INTERVAL_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return USAGE_CALIBRATION_DEFAULT_INTERVAL_MS;
  return Math.min(USAGE_CALIBRATION_MAX_INTERVAL_MS, Math.max(USAGE_CALIBRATION_MIN_INTERVAL_MS, Math.round(parsed)));
}

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);

/** Stable, irreversible binding of cached rows to one account token; never returned in a snapshot or logged. */
export function accountFingerprint(token: string): string {
  return createHash("sha256").update("mengbot-apikey-usage-calibration-account-v1\0").update(token).digest("hex");
}

function text(value: unknown, max: number): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value).slice(0, max);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

const nonNegative = (value: unknown, fallback = 0): number => {
  const parsed = finiteNumber(value);
  return parsed === null ? fallback : Math.max(0, parsed);
};
const integer = (value: unknown, fallback = 0): number => Math.trunc(nonNegative(value, fallback));

function nullableText(value: unknown, max: number): string | null {
  return text(value, max);
}

function countsOf(value: unknown): { chat: number; media: number } | null {
  if (!isRecord(value)) return null;
  if (value.chat === undefined && value.media === undefined) return null;
  return { chat: integer(value.chat), media: integer(value.media) };
}

/**
 * Narrow one apikey usage row to what the screen needs. Unknown shapes degrade to nulls, never to invented ids or money;
 * personally identifying gateway fields (userId, keyId, glKeyId, email, raw detail/pricing blobs) are never copied.
 */
export function sanitizeUsageItem(raw: unknown, index = 0): ApikeyCalibrationItem | null {
  if (!isRecord(raw)) return null;
  const capability = text(raw.capability, 48) ?? text(raw.kind, 48) ?? "unknown";
  const explicitType = text(raw.recordType, 16)?.toLowerCase();
  const recordType: ApikeyCalibrationItem["recordType"] = explicitType === "chat" || explicitType === "media"
    ? explicitType
    : capability === "chat" || (raw.eventKey === undefined && raw.requestId !== undefined) ? "chat" : "media";
  const status = (text(raw.status, 48) ?? "").toLowerCase();
  const completed = finiteNumber(raw.completedAtMs);
  const completedAtMs = completed !== null && completed >= 0 ? completed : null;
  let at = text(raw.at, 64) ?? "";
  if (!at || !Number.isFinite(Date.parse(at))) at = completedAtMs !== null && completedAtMs > 0 ? new Date(completedAtMs).toISOString() : "";
  const pointsMicro = nonNegative(raw.pointsMicro, nonNegative(raw.chargedPointsMicro, 0));
  const pointsValue = finiteNumber(raw.points);
  const points = pointsValue === null ? pointsMicro / 10_000 : pointsValue;
  const cnyValue = finiteNumber(raw.cny);
  const cny = cnyValue === null ? points * 0.01 : cnyValue;
  const chargedValue = finiteNumber(raw.chargedPoints);
  const chargedPoints = chargedValue === null ? (recordType === "chat" ? points : pointsMicro / 10_000) : chargedValue;
  const chargedMicroValue = finiteNumber(raw.chargedPointsMicro);
  const chargedPointsMicro = chargedMicroValue === null ? Math.round(chargedPoints * 10_000) : Math.max(0, chargedMicroValue);
  const requestId = nullableText(raw.requestId, 300);
  const eventKey = nullableText(raw.eventKey, 300);
  const taskId = nullableText(raw.taskId, 200);
  const stable = recordType === "chat" ? requestId : eventKey ?? requestId ?? text(raw.id, 300)?.replace(/^media:/, "") ?? null;
  return {
    id: `${recordType}:${stable ?? `${at || "unknown"}:${index}`}`,
    recordType,
    capability,
    model: nullableText(raw.model, 200),
    status,
    statusCode: finiteNumber(raw.statusCode),
    estimated: raw.estimated === true || raw.estimated === 1 || status === "estimated",
    at,
    completedAtMs,
    inputTokens: integer(raw.inputTokens),
    outputTokens: integer(raw.outputTokens),
    cacheReadTokens: integer(raw.cacheReadTokens),
    cacheWriteTokens: integer(raw.cacheWriteTokens),
    durationMs: nonNegative(raw.durationMs),
    quantity: finiteNumber(raw.quantity) === null ? null : Math.max(0, finiteNumber(raw.quantity)!),
    unit: nullableText(raw.unit, 24),
    tier: nullableText(raw.tier, 80),
    unitPrice: finiteNumber(raw.unitPrice) === null ? null : Math.max(0, finiteNumber(raw.unitPrice)!),
    pointsMicro,
    points,
    cny,
    chargedPointsMicro,
    chargedPoints,
    refundedPoints: nonNegative(raw.refundedPoints),
    duePoints: finiteNumber(raw.duePoints),
    uncollectedPoints: nonNegative(raw.uncollectedPoints),
    estimatedPoints: finiteNumber(raw.estimatedPoints),
    taskId,
    eventKey,
    requestId,
  };
}

function errorText(code: ApikeyCalibrationErrorCode): string {
  switch (code) {
    case "not_connected": return "MengBot 账号未连接";
    case "unsupported_credential": return "账号凭据不是 mb_acct_ 令牌，未启用校准";
    case "not_our_gateway": return "账号网关不在允许列表中";
    case "network": return "无法连接 apikey 用量接口";
    case "timeout": return "请求 apikey 用量接口超时";
    case "aborted": return "校准请求已取消";
    case "unauthorized": return "apikey 账号鉴权失效，请重新登录";
    case "forbidden": return "apikey 拒绝了当前账号凭据，请重新登录";
    case "rate_limited": return "apikey 限流，稍后退避重试";
    case "server_error": return "apikey 服务暂时不可用";
    case "http_error": return "apikey 返回异常 HTTP 状态";
    case "bad_response": return "无法识别 apikey 返回的数据";
  }
}

function recentUsageEndpoint(baseUrl: string | undefined, env: NodeJS.ProcessEnv): { url: string; origin: string } | null {
  const raw = baseUrl?.trim() || DEFAULT_ACCOUNT_GATEWAY;
  if (!isOurGateway(raw, env)) return null;
  let parsed: URL;
  try { parsed = new URL(raw); } catch { return null; }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  const basePath = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = basePath.endsWith("/v1") ? `${basePath}/usage/recent` : `${basePath}/v1/usage/recent`;
  return { url: parsed.toString(), origin: parsed.origin };
}

interface PageData {
  items: unknown[];
  total: number | null;
  counts: { chat: number; media: number } | null;
  hasMore: boolean;
  basis: string | null;
}

function parsePage(payload: unknown, offset: number): PageData | null {
  if (!isRecord(payload) || payload.ok === false || !Array.isArray(payload.items)) return null;
  const parsedTotal = finiteNumber(payload.total);
  const total = parsedTotal !== null && parsedTotal >= 0 ? Math.trunc(parsedTotal) : null;
  const hasMore = typeof payload.hasMore === "boolean" ? payload.hasMore : total !== null ? offset + payload.items.length < total : false;
  return { items: payload.items, total, counts: countsOf(payload.counts), hasMore, basis: text(payload.basis, 40) };
}

type PullResult =
  | { ok: true; items: ApikeyCalibrationItem[]; total: number | null; counts: { chat: number; media: number } | null; hasMore: boolean; complete: boolean; fetchedPages: number; basis: string }
  | { ok: false; kind: "auth" | "failure"; code: ApikeyCalibrationErrorCode; message: string };

interface CacheFile {
  version: 2;
  /** SHA-256 of the account token (domain-separated); binds the cache to one account without storing the token. */
  accountFingerprint: string;
  savedAt: string;
  accountOrigin: string | null;
  lastSuccessAt: string;
  basis: string;
  items: ApikeyCalibrationItem[];
  total: number | null;
  counts: { chat: number; media: number } | null;
  hasMore: boolean;
  complete: boolean;
  fetchedPages: number;
}

export interface ApikeyCalibrationOptions {
  dataDir: string;
  config: () => Pick<AppConfig, "mengbotAccount">;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  initialDelayMs?: number;
  pageSize?: number;
  maxPages?: number;
  pageTimeoutMs?: number;
  totalTimeoutMs?: number;
  authPauseMs?: number;
  maxBackoffMs?: number;
}

export interface ApikeyUsageCalibration {
  start(): void;
  stop(): void;
  /** Forget all account rows and the disk cache now (sign-out, manual clear); an in-flight cycle is aborted. */
  clear(): void;
  /** Re-read the server config: when the account signed out or its token fingerprint changed, clear immediately. */
  setAccount(): boolean;
  /** A detached, JSON-safe copy of the current snapshot; safe to send to the renderer. */
  snapshot(): ApikeyUsageSnapshot;
  /** Runs one calibration cycle now (timer ticks and tests use the same single-flight entry point). */
  syncNow(): Promise<ApikeyUsageSnapshot>;
}

/** Reads a response body with a hard cap before parsing JSON; a huge/streaming body cannot exhaust memory. */
async function readJsonLimited(response: Response): Promise<{ ok: true; payload: unknown } | { ok: false; reason: "too_large" | "invalid" }> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    try { await response.body?.cancel(); } catch { /* ignore */ }
    return { ok: false, reason: "too_large" };
  }
  try {
    if (!response.body) {
      const whole = await response.text();
      if (Buffer.byteLength(whole, "utf8") > MAX_RESPONSE_BYTES) return { ok: false, reason: "too_large" };
      return { ok: true, payload: JSON.parse(whole) as unknown };
    }
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) { try { await reader.cancel(); } catch { /* ignore */ } return { ok: false, reason: "too_large" }; }
      chunks.push(Buffer.from(value));
    }
    return { ok: true, payload: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

export function createApikeyUsageCalibration(options: ApikeyCalibrationOptions): ApikeyUsageCalibration {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const intervalMs = calibrationIntervalMs(env);
  const cachePath = join(options.dataDir, ...CACHE_PATH);
  const pageSize = Math.min(PAGE_SIZE, Math.max(1, Math.trunc(options.pageSize ?? PAGE_SIZE)));
  const maxPages = Math.max(1, Math.trunc(options.maxPages ?? MAX_PAGES));
  const maxItems = maxPages * pageSize;
  const pageTimeoutMs = Math.max(1, options.pageTimeoutMs ?? PAGE_TIMEOUT_MS);
  const totalTimeoutMs = Math.max(1, options.totalTimeoutMs ?? TOTAL_TIMEOUT_MS);
  const authPauseMs = Math.max(intervalMs, options.authPauseMs ?? AUTH_PAUSE_MS);
  const maxBackoffMs = Math.max(intervalMs, options.maxBackoffMs ?? MAX_BACKOFF_MS);
  const initialDelayMs = Math.max(0, options.initialDelayMs ?? INITIAL_DELAY_MS);

  let started = false;
  let stopped = false;
  let failures = 0;
  /** Bumped by start/stop/clear; a cycle may commit state, schedule or write cache only while its epoch is current. */
  let epoch = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activeController: AbortController | null = null;
  let inFlight: Promise<ApikeyUsageSnapshot> | null = null;
  /** Account the current in-memory rows belong to (SHA-256 fingerprint, never the token). */
  let boundFingerprint: string | null = null;
  /** Account whose cycle is currently in flight, including the very first fetch before anything is committed. */
  let activeFingerprint: string | null = null;

  const iso = (ms: number) => new Date(ms).toISOString();

  function baseSnapshot(): ApikeyUsageSnapshot {
    return {
      status: "idle", source: "apikey", scope: "account", basis: "ledger-net", accountOrigin: null, intervalMs,
      lastAttemptAt: null, lastSuccessAt: null, nextSyncAt: null, errorCode: null, errorMessage: null,
      items: [], total: null, counts: null, hasMore: false, complete: false, fetchedPages: 0, stale: false,
    };
  }

  function disabledSnapshot(reason: ApikeyCalibrationErrorCode): ApikeyUsageSnapshot {
    return { ...baseSnapshot(), status: "disabled", errorCode: reason, errorMessage: errorText(reason) };
  }

  function removeCache(): void {
    try { rmSync(cachePath, { force: true }); } catch { /* cache is optional */ }
  }

  type CurrentAccount = { token: string; fingerprint: string; endpoint: { url: string; origin: string } } | { error: ApikeyCalibrationErrorCode };

  function currentAccount(): CurrentAccount {
    const account = options.config().mengbotAccount;
    if (account?.connected !== true) return { error: "not_connected" };
    const token = typeof account.token === "string" ? account.token.trim() : "";
    if (!token || !token.startsWith(ACCOUNT_TOKEN_PREFIX) || token.length > 1_024) return { error: "unsupported_credential" };
    const endpoint = recentUsageEndpoint(account.baseUrl, env);
    if (!endpoint) return { error: "not_our_gateway" };
    return { token, fingerprint: accountFingerprint(token), endpoint };
  }

  function loadCache(fingerprint: string, origin: string): ApikeyUsageSnapshot | null {
    try {
      const raw: unknown = JSON.parse(readFileSync(cachePath, "utf8"));
      if (!isRecord(raw) || raw.version !== CACHE_VERSION || typeof raw.accountFingerprint !== "string" || raw.accountFingerprint !== fingerprint
        || typeof raw.accountOrigin !== "string" || raw.accountOrigin !== origin || !Array.isArray(raw.items) || typeof raw.lastSuccessAt !== "string") {
        removeCache();
        return null;
      }
      if (!Number.isFinite(Date.parse(raw.lastSuccessAt))) { removeCache(); return null; }
      const items = raw.items.map((entry, index) => sanitizeUsageItem(entry, index)).filter((entry): entry is ApikeyCalibrationItem => entry !== null).slice(0, MAX_ITEMS);
      const parsedTotal = finiteNumber(raw.total);
      return {
        ...baseSnapshot(), status: "idle", basis: text(raw.basis, 40) ?? "ledger-net", accountOrigin: origin,
        lastSuccessAt: raw.lastSuccessAt, items, total: parsedTotal !== null && parsedTotal >= 0 ? Math.trunc(parsedTotal) : null,
        counts: countsOf(raw.counts), hasMore: raw.hasMore === true, complete: raw.complete === true,
        fetchedPages: integer(raw.fetchedPages), stale: true,
      };
    } catch {
      return null;
    }
  }

  function persist(snapshot: ApikeyUsageSnapshot, fingerprint: string): void {
    try {
      mkdirSync(join(options.dataDir, "usage"), { recursive: true, mode: 0o700 });
      const file: CacheFile = {
        version: CACHE_VERSION, accountFingerprint: fingerprint, savedAt: iso(now()), accountOrigin: snapshot.accountOrigin, lastSuccessAt: snapshot.lastSuccessAt ?? "",
        basis: snapshot.basis, items: snapshot.items, total: snapshot.total, counts: snapshot.counts, hasMore: snapshot.hasMore,
        complete: snapshot.complete, fetchedPages: snapshot.fetchedPages,
      };
      writeFileAtomic(cachePath, JSON.stringify(file) + "\n", { mode: 0o600 });
    } catch {
      // A cache write failure never loses the in-memory last-good snapshot or fails a calibration.
    }
  }

  const initial = currentAccount();
  let snapshot: ApikeyUsageSnapshot;
  if ("error" in initial) snapshot = disabledSnapshot(initial.error);
  else {
    const cached = loadCache(initial.fingerprint, initial.endpoint.origin);
    snapshot = cached ?? { ...baseSnapshot(), accountOrigin: initial.endpoint.origin };
    if (cached) boundFingerprint = initial.fingerprint;
  }

  function clearTimer(): void {
    if (timer) { clearTimeout(timer); timer = null; }
  }

  function isCurrent(cycleEpoch: number): boolean {
    return cycleEpoch === epoch && !stopped;
  }

  function schedule(delayMs: number, cycleEpoch: number = epoch): void {
    clearTimer();
    if (cycleEpoch !== epoch || !started || stopped) {
      if (cycleEpoch === epoch) snapshot = { ...snapshot, nextSyncAt: null };
      return;
    }
    const delay = Math.max(0, Math.round(delayMs));
    snapshot = { ...snapshot, intervalMs, nextSyncAt: iso(now() + delay) };
    timer = setTimeout(() => { timer = null; void syncNow(); }, delay);
    timer.unref?.();
  }

  function disabled(reason: ApikeyCalibrationErrorCode, cycleEpoch: number = epoch): void {
    if (cycleEpoch !== epoch) return;
    failures = 0;
    boundFingerprint = null;
    activeFingerprint = null;
    snapshot = disabledSnapshot(reason);
    removeCache();
    if (started && !stopped) schedule(intervalMs, cycleEpoch);
  }

  /** Immediately drops every row and cache belonging to the previous account (or an unverified one) and aborts its cycle. */
  function resetForAccount(): void {
    epoch += 1;
    failures = 0;
    clearTimer();
    activeController?.abort();
    activeController = null;
    inFlight = null;
    activeFingerprint = null;
    boundFingerprint = null;
    removeCache();
    const current = currentAccount();
    snapshot = "error" in current ? disabledSnapshot(current.error) : { ...baseSnapshot(), accountOrigin: current.endpoint.origin };
    if (started && !stopped) schedule(initialDelayMs);
  }

  /** Compares the configured account with both committed and in-flight rows; clears synchronously on any mismatch. */
  function setAccount(): boolean {
    const current = currentAccount();
    const fingerprint = "error" in current ? null : current.fingerprint;
    const mismatch = (boundFingerprint !== null && boundFingerprint !== fingerprint) || (activeFingerprint !== null && activeFingerprint !== fingerprint);
    const resumed = fingerprint !== null && boundFingerprint === null && activeFingerprint === null && snapshot.status === "disabled" && snapshot.items.length === 0;
    const signedOut = fingerprint === null && snapshot.status !== "disabled";
    if (!mismatch && !resumed && !signedOut) return false;
    resetForAccount();
    return true;
  }

  async function pull(endpoint: string, token: string, controller: AbortController): Promise<PullResult> {
    let totalTimedOut = false;
    const totalTimer = setTimeout(() => { totalTimedOut = true; controller.abort(); }, totalTimeoutMs);
    totalTimer.unref?.();
    try {
      let offset = 0;
      let pages = 0;
      let total: number | null = null;
      let counts: { chat: number; media: number } | null = null;
      let lastHasMore = false;
      let basis: string | null = null;
      const seen = new Map<string, ApikeyCalibrationItem>();
      for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
        if (controller.signal.aborted) {
          const code: ApikeyCalibrationErrorCode = totalTimedOut ? "timeout" : "aborted";
          return { ok: false, kind: "failure", code, message: errorText(code) };
        }
        const url = new URL(endpoint);
        url.searchParams.set("limit", String(pageSize));
        url.searchParams.set("offset", String(offset));
        let pageTimedOut = false;
        const pageTimer = setTimeout(() => { pageTimedOut = true; controller.abort(); }, pageTimeoutMs);
        pageTimer.unref?.();
        try {
          let response: Response;
          try {
            response = await fetchImpl(url.toString(), {
              method: "GET", headers: { accept: "application/json", authorization: `Bearer ${token}` },
              signal: controller.signal, redirect: "error",
            });
          } catch {
            const code: ApikeyCalibrationErrorCode = totalTimedOut || pageTimedOut ? "timeout" : controller.signal.aborted ? "aborted" : "network";
            return { ok: false, kind: "failure", code, message: errorText(code) };
          }
          if (response.status === 401 || response.status === 403) {
            try { await response.body?.cancel(); } catch { /* ignore */ }
            const code: ApikeyCalibrationErrorCode = response.status === 401 ? "unauthorized" : "forbidden";
            return { ok: false, kind: "auth", code, message: errorText(code) };
          }
          if (!response.ok) {
            try { await response.body?.cancel(); } catch { /* ignore */ }
            const code: ApikeyCalibrationErrorCode = response.status === 429 ? "rate_limited" : response.status >= 500 ? "server_error" : "http_error";
            return { ok: false, kind: "failure", code, message: `${errorText(code)} (HTTP ${response.status})` };
          }
          const parsed = await readJsonLimited(response);
          if (!parsed.ok) {
            const code: ApikeyCalibrationErrorCode = totalTimedOut || pageTimedOut ? "timeout" : controller.signal.aborted ? "aborted" : "bad_response";
            return { ok: false, kind: "failure", code, message: errorText(code) };
          }
          const page = parsePage(parsed.payload, offset);
          if (!page) return { ok: false, kind: "failure", code: "bad_response", message: errorText("bad_response") };
          pages += 1;
          if (page.total !== null) total = page.total;
          if (page.counts) counts = page.counts;
          if (page.basis) basis = page.basis;
          lastHasMore = page.hasMore;
          page.items.forEach((entry, index) => {
            const item = sanitizeUsageItem(entry, offset + index);
            if (item && !seen.has(item.id)) seen.set(item.id, item);
          });
          if (!page.hasMore || page.items.length === 0) break;
          offset += page.items.length;
          if (seen.size >= maxItems) break;
        } finally {
          clearTimeout(pageTimer);
        }
      }
      const items = [...seen.values()].slice(0, maxItems);
      // Complete only when the upstream said there is no more, every reported row arrived, and the page cap was not hit.
      const complete = !lastHasMore && (total === null || items.length >= total);
      return { ok: true, items, total, counts, hasMore: lastHasMore, complete, fetchedPages: pages, basis: basis ?? "ledger-net" };
    } finally {
      clearTimeout(totalTimer);
    }
  }

  function failureDelay(code: ApikeyCalibrationErrorCode, attempt: number): number {
    if (code === "unauthorized" || code === "forbidden") return authPauseMs;
    return Math.min(maxBackoffMs, intervalMs * 2 ** Math.min(attempt, 5));
  }

  async function runCycle(cycleEpoch: number): Promise<ApikeyUsageSnapshot> {
    if (!isCurrent(cycleEpoch)) return structuredClone(snapshot);
    const at = now();
    const current = currentAccount();
    if ("error" in current) { disabled(current.error, cycleEpoch); return structuredClone(snapshot); }
    const { token, fingerprint, endpoint } = current;
    if (boundFingerprint !== null && boundFingerprint !== fingerprint) {
      resetForAccount();
      return structuredClone(snapshot);
    }
    boundFingerprint = fingerprint;
    activeFingerprint = fingerprint;
    snapshot = { ...snapshot, status: "connecting", accountOrigin: endpoint.origin, intervalMs, lastAttemptAt: iso(at), nextSyncAt: null, errorCode: null, errorMessage: null };
    const controller = new AbortController();
    activeController = controller;
    let result: PullResult;
    try {
      result = await pull(endpoint.url, token, controller);
    } catch {
      result = { ok: false, kind: "failure", code: "network", message: errorText("network") };
    } finally {
      if (activeController === controller) {
        activeController = null;
        if (isCurrent(cycleEpoch)) activeFingerprint = null;
      }
    }
    // A stop/restart or account switch while awaiting owns the state now: an old result may not commit, clear or schedule anything.
    if (!isCurrent(cycleEpoch)) return structuredClone(snapshot);

    if (result.ok) {
      failures = 0;
      const successAt = iso(now());
      snapshot = {
        ...snapshot, status: "ok", accountOrigin: endpoint.origin, basis: result.basis, lastSuccessAt: successAt,
        errorCode: null, errorMessage: null, items: result.items, total: result.total, counts: result.counts,
        hasMore: result.hasMore, complete: result.complete, fetchedPages: result.fetchedPages, stale: false,
      };
      persist(snapshot, fingerprint);
      if (isCurrent(cycleEpoch) && started && !stopped) schedule(intervalMs, cycleEpoch);
      return structuredClone(snapshot);
    }
    failures += 1;
    const status = result.kind === "auth" ? "auth_failed" : "error";
    snapshot = {
      ...snapshot, status, errorCode: result.code, errorMessage: result.message,
      stale: snapshot.lastSuccessAt !== null ? true : snapshot.stale,
    };
    if (isCurrent(cycleEpoch) && started && !stopped) schedule(failureDelay(result.code, failures), cycleEpoch);
    return structuredClone(snapshot);
  }

  function syncNow(): Promise<ApikeyUsageSnapshot> {
    if (stopped) return Promise.resolve(structuredClone(snapshot));
    // A stale account binding is cleared synchronously before any join or new request; old in-flight work becomes a dead epoch.
    setAccount();
    if (inFlight) return inFlight;
    const cycleEpoch = epoch;
    const task = runCycle(cycleEpoch).catch(() => {
      if (!isCurrent(cycleEpoch)) return structuredClone(snapshot);
      failures += 1;
      snapshot = { ...snapshot, status: "error", errorCode: "bad_response", errorMessage: errorText("bad_response"), stale: snapshot.lastSuccessAt !== null ? true : snapshot.stale };
      if (isCurrent(cycleEpoch) && started && !stopped) schedule(failureDelay("bad_response", failures), cycleEpoch);
      return structuredClone(snapshot);
    });
    inFlight = task;
    return task.finally(() => { if (inFlight === task) inFlight = null; });
  }

  return {
    start(): void {
      if (started) return;
      started = true;
      stopped = false;
      epoch += 1;
      setAccount();
      schedule(initialDelayMs);
    },
    stop(): void {
      epoch += 1;
      started = false;
      stopped = true;
      clearTimer();
      activeController?.abort();
      activeController = null;
      activeFingerprint = null;
      inFlight = null;
      if (snapshot.status === "connecting") {
        snapshot = { ...snapshot, status: snapshot.lastSuccessAt ? "ok" : "idle", nextSyncAt: null, stale: snapshot.lastSuccessAt ? true : snapshot.stale };
      } else snapshot = { ...snapshot, nextSyncAt: null };
    },
    clear(): void {
      resetForAccount();
    },
    setAccount,
    snapshot(): ApikeyUsageSnapshot {
      setAccount();
      return structuredClone(snapshot);
    },
    syncNow,
  };
}
