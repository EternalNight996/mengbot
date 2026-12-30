import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApikeyUsageSnapshot } from "../../shared/apikey-usage.ts";
import { createUsageRoutes } from "../routes/usage.ts";
import { PASS } from "../routes/table.ts";
import {
  calibrationIntervalMs, createApikeyUsageCalibration, sanitizeUsageItem, USAGE_CALIBRATION_INTERVAL_ENV,
} from "./apikey-calibration.ts";

const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);
const SECRET = "mb_acct_this_is_a_test_account_token_1234567890";
const dirs: string[] = [];
const dataDir = () => { const dir = mkdtempSync(join(tmpdir(), "mengbot-apikey-cal-")); dirs.push(dir); return dir; };
afterEach(() => { vi.useRealTimers(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const account = (overrides: Record<string, unknown> = {}) => ({
  connected: true, token: SECRET, baseUrl: "https://apikey.mengbot.com.cn/v1", ...overrides,
});
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const chatRaw = (id = "req-1") => ({
  id: "usage:" + id, recordType: "chat", capability: "chat", kind: "chat", requestId: id, userId: "user-secret-id", keyId: 77, glKeyId: "gl-secret", email: "ada@example.test",
  model: "deepseek-account/deepseek-v4-pro", anomaly: "sk-should-not-leak", status: "success", inputTokens: 120, outputTokens: 30, cacheReadTokens: 40, cacheWriteTokens: 2, durationMs: 900,
  pointsMicro: 1_234, points: 0.1234, cny: 0.001234, at: "2026-12-19T11:58:00.000Z", completedAtMs: T0 - 120_000, quantity: 150, unit: "token", estimated: false,
  statusLabel: "成功", detail: { authorization: "Bearer leak-me" },
});
const mediaRaw = (overrides: Record<string, unknown> = {}) => ({
  id: "media:88", recordType: "media", capability: "video", kind: "video", requestId: "video:task:task-42", eventKey: "video:task:task-42", userId: "user-secret-id", keyId: 77, glKeyId: "gl-secret",
  model: "doubao-seedance-2-5-flash-261115", modelSource: "live", status: "estimated", billingPhase: "estimated", estimated: true,
  quantity: 4, unit: "second", tier: "720p", unitPrice: 25, pointsMicro: 1_000_000, points: 100, cny: 1,
  chargedPointsMicro: 1_000_000, chargedPoints: 100, duePointsMicro: 1_000_000, duePoints: 100, dueCny: 1, refundedPointsMicro: 0, refundedPoints: 0,
  estimatedPointsMicro: 1_000_000, estimatedPoints: 100, uncollectedPointsMicro: 0, uncollectedPoints: 0, adjustments: [{ ledgerRef: "ledger-secret", deltaPoints: 100 }],
  detail: { prompt: "private prompt", token: "leak" }, pricing: { internal: true }, note: "private note", taskId: "task-42", upstreamRequestId: "up-secret",
  ledgerId: 5, ledgerRef: "ledger-secret", at: "2026-12-19T11:59:00.000Z", completedAtMs: T0 - 60_000, ...overrides,
});
const page = (items: unknown[], total: number, offset: number, hasMore: boolean) => ({
  ok: true, scope: "account", keyId: 77, items, total, limit: 100, offset, hasMore, counts: { chat: total, media: 0 }, basis: "ledger-net", note: "server note",
});

describe("apikey calibration interval", () => {
  it("defaults to three minutes and clamps the env override to one to five minutes", () => {
    expect(calibrationIntervalMs({})).toBe(180_000);
    expect(calibrationIntervalMs({ [USAGE_CALIBRATION_INTERVAL_ENV]: "" })).toBe(180_000);
    expect(calibrationIntervalMs({ [USAGE_CALIBRATION_INTERVAL_ENV]: "not-a-number" })).toBe(180_000);
    expect(calibrationIntervalMs({ [USAGE_CALIBRATION_INTERVAL_ENV]: "1000" })).toBe(60_000);
    expect(calibrationIntervalMs({ [USAGE_CALIBRATION_INTERVAL_ENV]: "120000" })).toBe(120_000);
    expect(calibrationIntervalMs({ [USAGE_CALIBRATION_INTERVAL_ENV]: "9999999" })).toBe(300_000);
  });
});

describe("apikey calibration fetch, sanitization and last-known-good cache", () => {
  it("sends the account token only in the server Authorization header and keeps only whitelisted fields", async () => {
    const dir = dataDir();
    const fetchImpl = vi.fn(async () => json(page([chatRaw(), mediaRaw()], 2, 0, false)));
    const calibration = createApikeyUsageCalibration({ dataDir: dir, config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch });
    const snapshot = await calibration.syncNow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://apikey.mengbot.com.cn/v1/usage/recent?limit=100&offset=0");
    expect(url).not.toContain(SECRET);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer " + SECRET);
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(snapshot).toMatchObject({
      status: "ok", source: "apikey", scope: "account", basis: "ledger-net", accountOrigin: "https://apikey.mengbot.com.cn",
      intervalMs: 180_000, errorCode: null, errorMessage: null, total: 2, counts: { chat: 2, media: 0 }, hasMore: false, complete: true, fetchedPages: 1, stale: false,
    });
    expect(snapshot.items).toHaveLength(2);
    expect(snapshot.items[0]).toMatchObject({ id: "chat:req-1", recordType: "chat", capability: "chat", model: "deepseek-account/deepseek-v4-pro", status: "success", inputTokens: 120, outputTokens: 30, pointsMicro: 1_234, points: 0.1234, cny: 0.001234, chargedPoints: 0.1234, quantity: 150, unit: "token", requestId: "req-1" });
    expect(snapshot.items[1]).toMatchObject({ id: "media:video:task:task-42", recordType: "media", capability: "video", model: "doubao-seedance-2-5-flash-261115", status: "estimated", estimated: true, quantity: 4, unit: "second", tier: "720p", taskId: "task-42", pointsMicro: 1_000_000, points: 100, cny: 1, chargedPoints: 100, refundedPoints: 0 });
    const serialized = JSON.stringify(snapshot);
    for (const forbidden of [SECRET, "user-secret-id", "gl-secret", "ada@example.test", "sk-should-not-leak", "leak-me", "private prompt", "private note", "ledger-secret", "up-secret", "Bearer"]) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(Object.keys(snapshot.items[0]!)).not.toEqual(expect.arrayContaining(["userId", "keyId", "glKeyId", "email", "detail"]));
    // On-disk last-known-good keeps sanitized rows and timestamps only, never the credential or Authorization header.
    const cacheText = readFileSync(join(dir, "usage", "apikey-calibration.json"), "utf8");
    for (const forbidden of [SECRET, "user-secret-id", "gl-secret", "ada@example.test", "Authorization", "Bearer", "private prompt", "ledger-secret"]) expect(cacheText).not.toContain(forbidden);
    expect(JSON.parse(cacheText)).toMatchObject({ version: 2, accountFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/), accountOrigin: "https://apikey.mengbot.com.cn", total: 2, complete: true });
    expect(cacheText).not.toContain(SECRET);
    // A new process can show the cached success immediately, marked stale until its first sync.
    const restarted = createApikeyUsageCalibration({ dataDir: dir, config: () => ({ mengbotAccount: account() }), fetchImpl: vi.fn() as unknown as typeof fetch });
    expect(restarted.snapshot()).toMatchObject({ status: "idle", stale: true, lastSuccessAt: snapshot.lastSuccessAt, total: 2, complete: true });
    expect(restarted.snapshot().items).toHaveLength(2);
    expect(JSON.stringify(restarted.snapshot())).not.toContain(SECRET);
  });

  it("rejects raw shapes with no usable object instead of inventing rows", () => {
    expect(sanitizeUsageItem(null)).toBeNull();
    expect(sanitizeUsageItem("secret")).toBeNull();
    const sparse = sanitizeUsageItem({ recordType: "media", capability: "image", status: "adjustment_only", model: null });
    expect(sparse).toMatchObject({ recordType: "media", capability: "image", status: "adjustment_only", model: null, pointsMicro: 0, points: 0, cny: 0, quantity: null, estimatedPoints: null });
  });
});

describe("apikey calibration enablement and paging", () => {
  it("stays disabled without a connected mb_acct_ account or an allowlisted gateway, and never calls fetch", async () => {
    const fetchImpl = vi.fn();
    for (const [cfg, code] of [
      [{}, "not_connected"],
      [{ mengbotAccount: account({ connected: false }) }, "not_connected"],
      [{ mengbotAccount: account({ token: "sk-manual-gateway-key" }) }, "unsupported_credential"],
      [{ mengbotAccount: account({ token: "" }) }, "unsupported_credential"],
      [{ mengbotAccount: account({ baseUrl: "https://evil.example.com/v1" }) }, "not_our_gateway"],
    ] as const) {
      const calibration = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => cfg as never, fetchImpl: fetchImpl as unknown as typeof fetch });
      const snapshot = await calibration.syncNow();
      expect(snapshot).toMatchObject({ status: "disabled", errorCode: code, items: [], total: null, complete: false, stale: false });
      expect(snapshot.errorMessage).toBeTruthy();
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fetches every page when the feed fits and marks a capped feed partial instead of claiming completeness", async () => {
    const items = (from: number, count: number) => Array.from({ length: count }, (_, i) => chatRaw(`req-${from + i}`));
    const makeFetch = (total: number) => vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      const count = Math.max(0, Math.min(limit, total - offset));
      return json(page(items(offset, count), total, offset, offset + count < total));
    });
    const completeFetch = makeFetch(3);
    const complete = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => ({ mengbotAccount: account() }), fetchImpl: completeFetch as unknown as typeof fetch, pageSize: 2, maxPages: 5 });
    const full = await complete.syncNow();
    expect(full).toMatchObject({ status: "ok", complete: true, hasMore: false, fetchedPages: 2, total: 3 });
    expect(full.items.map((item) => item.requestId)).toEqual(["req-0", "req-1", "req-2"]);
    expect(completeFetch.mock.calls.map((call) => new URL(String(call[0])).searchParams.get("offset"))).toEqual(["0", "2"]);

    const cappedFetch = makeFetch(7);
    const capped = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => ({ mengbotAccount: account() }), fetchImpl: cappedFetch as unknown as typeof fetch, pageSize: 2, maxPages: 2 });
    const partial = await capped.syncNow();
    expect(partial).toMatchObject({ status: "ok", complete: false, hasMore: true, fetchedPages: 2, total: 7 });
    expect(partial.items).toHaveLength(4);
    expect(cappedFetch).toHaveBeenCalledTimes(2);
  });
});

describe("apikey calibration scheduling, failures and shutdown", () => {
  it("starts after a short delay, keeps one request in flight, and schedules the default three-minute period", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    let release: ((value: Response) => void) | null = null;
    const fetchImpl = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }));
    const calibration = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(calibration.snapshot()).toMatchObject({ status: "idle", intervalMs: 180_000, nextSyncAt: null });
    calibration.start();
    expect(calibration.snapshot().nextSyncAt).toBe(new Date(T0 + 1_500).toISOString());
    expect(fetchImpl).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(calibration.snapshot()).toMatchObject({ status: "connecting", lastAttemptAt: new Date(T0 + 1_500).toISOString(), nextSyncAt: null });
    // Timer ticks and direct calls while the first fetch is pending join it instead of opening another request.
    const joined = calibration.syncNow();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    release!(json(page([chatRaw()], 1, 0, false)));
    const result = await joined;
    expect(result).toMatchObject({ status: "ok", complete: true, stale: false });
    // Time kept moving while the request was pending: success is stamped when it completes, next sync is one period later.
    expect(result.lastSuccessAt).toBe(new Date(T0 + 1_500 + 600_000).toISOString());
    expect(result.nextSyncAt).toBe(new Date(T0 + 1_500 + 600_000 + 180_000).toISOString());
    calibration.stop();
    expect(calibration.snapshot().nextSyncAt).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps the last good rows through 5xx/network failures and backs off instead of hammering", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    let mode: "ok" | "503" | "network" = "ok";
    const fetchImpl = vi.fn(async () => {
      if (mode === "network") throw new TypeError("fetch failed");
      if (mode === "503") return json({ error: "unavailable" }, 503);
      return json(page([chatRaw()], 1, 0, false));
    });
    const calibration = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch, initialDelayMs: 50 });
    calibration.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(calibration.snapshot()).toMatchObject({ status: "ok", stale: false });
    const good = calibration.snapshot();
    expect(good.nextSyncAt).toBe(new Date(T0 + 50 + 180_000).toISOString());
    mode = "503";
    await vi.advanceTimersByTimeAsync(180_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    let failed = calibration.snapshot();
    expect(failed).toMatchObject({ status: "error", errorCode: "server_error", stale: true, lastSuccessAt: good.lastSuccessAt, items: good.items });
    expect(failed.errorMessage).toContain("503");
    // First failure waits twice the interval (six minutes at the default).
    expect(failed.nextSyncAt).toBe(new Date(T0 + 50 + 180_000 + 360_000).toISOString());
    await vi.advanceTimersByTimeAsync(100_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    mode = "network";
    await vi.advanceTimersByTimeAsync(260_000);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    failed = calibration.snapshot();
    expect(failed).toMatchObject({ status: "error", errorCode: "network", stale: true, lastSuccessAt: good.lastSuccessAt });
    expect(failed.items).toEqual(good.items);
    // Second consecutive failure waits four intervals.
    expect(failed.nextSyncAt).toBe(new Date(T0 + 50 + 180_000 + 360_000 + 720_000).toISOString());
    calibration.stop();
  });

  it("marks 401/403 as auth_failed, keeps last good rows, and pauses for a long cooldown", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    let status = 200;
    const fetchImpl = vi.fn(async () => status === 200 ? json(page([chatRaw()], 1, 0, false)) : json({ error: "invalid_key", message: "bad token " + SECRET }, status));
    const calibration = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch, initialDelayMs: 10 });
    calibration.start();
    await vi.advanceTimersByTimeAsync(10);
    const good = calibration.snapshot();
    status = 401;
    await vi.advanceTimersByTimeAsync(180_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    let snap = calibration.snapshot();
    expect(snap).toMatchObject({ status: "auth_failed", errorCode: "unauthorized", stale: true, lastSuccessAt: good.lastSuccessAt, items: good.items });
    expect(JSON.stringify(snap)).not.toContain(SECRET);
    const retryAt = Date.parse(snap.nextSyncAt!);
    expect(retryAt - Date.now()).toBe(30 * 60_000);
    await vi.advanceTimersByTimeAsync(29 * 60_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    calibration.stop();
    await vi.advanceTimersByTimeAsync(120 * 60_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("stop clears the timer and aborts an in-flight request", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    let signal: AbortSignal | undefined;
    const fetchImpl = vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      signal = init?.signal ?? undefined;
      signal?.addEventListener("abort", () => reject(new Error("stopped")));
    }));
    const calibration = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch, initialDelayMs: 10 });
    calibration.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(false);
    calibration.stop();
    expect(signal?.aborted).toBe(true);
    expect(calibration.snapshot()).toMatchObject({ status: "idle", nextSyncAt: null, stale: false });
    await vi.advanceTimersByTimeAsync(1_000_000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects an oversized response body without parsing it into memory", async () => {
    const huge = JSON.stringify({ ok: true, items: [], total: 0, hasMore: false, padding: "x".repeat(4 * 1024 * 1024 + 100) });
    const fetchImpl = vi.fn(async () => new Response(huge, { status: 200, headers: { "content-type": "application/json" } }));
    const calibration = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch });
    const snap = await calibration.syncNow();
    expect(snap).toMatchObject({ status: "error", errorCode: "bad_response", items: [], total: null, stale: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("aborts an in-flight timed-out request and reports timeout without throwing", async () => {
    const fetchImpl = vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    const calibration = createApikeyUsageCalibration({ dataDir: dataDir(), config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch, pageTimeoutMs: 25, totalTimeoutMs: 500 });
    const snapshot = await calibration.syncNow();
    expect(snapshot).toMatchObject({ status: "error", errorCode: "timeout", stale: false, items: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("account isolation and lifecycle epochs", () => {
  const TOKEN_B = "mb_acct_account_b_secret_token_abcdefghijklmnop";
  const cacheOf = (dir: string) => join(dir, "usage", "apikey-calibration.json");

  it("never loads account A cache for account B, deletes the mismatched file, and keeps B auth_failed empty", async () => {
    const dir = dataDir();
    const a = createApikeyUsageCalibration({ dataDir: dir, config: () => ({ mengbotAccount: account() }), fetchImpl: vi.fn(async () => json(page([chatRaw("from-a")], 1, 0, false))) as unknown as typeof fetch });
    expect((await a.syncNow()).items.map((item) => item.requestId)).toEqual(["from-a"]);
    expect(existsSync(cacheOf(dir))).toBe(true);
    const secretB = "mb_acct_account_b_secret_token_abcdefghijklmnop";
    const fetchB = vi.fn(async () => json({ error: "invalid_key", message: "bad token " + secretB }, 401));
    const b = createApikeyUsageCalibration({ dataDir: dir, config: () => ({ mengbotAccount: account({ token: secretB }) }), fetchImpl: fetchB as unknown as typeof fetch });
    // Before B first sync, A rows must neither be returned nor left on disk.
    expect(b.snapshot()).toMatchObject({ status: "idle", stale: false, items: [], total: null, lastSuccessAt: null });
    expect(existsSync(cacheOf(dir))).toBe(false);
    const failed = await b.syncNow();
    expect(failed).toMatchObject({ status: "auth_failed", errorCode: "unauthorized", items: [], total: null, lastSuccessAt: null, stale: false });
    expect(JSON.stringify(failed)).not.toContain("from-a");
    expect(JSON.stringify(failed)).not.toContain(SECRET);
    expect(JSON.stringify(failed)).not.toContain(secretB);
    expect(fetchB).toHaveBeenCalledTimes(1);
  });

  it("drops committed rows and cache immediately on token switch or sign-out, without waiting for the next timer", async () => {
    const dir = dataDir();
    let current = account();
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const auth = String((init?.headers as Record<string, string> | undefined)?.authorization ?? "");
      return json(page([chatRaw(auth.endsWith(TOKEN_B) ? "from-b" : "from-a")], 1, 0, false));
    });
    const calibration = createApikeyUsageCalibration({ dataDir: dir, config: () => ({ mengbotAccount: current }), fetchImpl: fetchImpl as unknown as typeof fetch });
    expect((await calibration.syncNow()).items[0]!.requestId).toBe("from-a");
    expect(existsSync(cacheOf(dir))).toBe(true);
    // Account switch: setAccount clears the old-account snapshot and cache synchronously, before any network call.
    current = account({ token: TOKEN_B });
    expect(calibration.setAccount()).toBe(true);
    expect(calibration.setAccount()).toBe(false);
    let snap = calibration.snapshot();
    expect(snap).toMatchObject({ status: "idle", items: [], total: null, lastSuccessAt: null, stale: false, nextSyncAt: null });
    expect(JSON.stringify(snap)).not.toContain("from-a");
    expect(existsSync(cacheOf(dir))).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // The new account syncs its own rows and cache.
    snap = await calibration.syncNow();
    expect(snap.items.map((item) => item.requestId)).toEqual(["from-b"]);
    expect(readFileSync(cacheOf(dir), "utf8")).toContain("from-b");
    // Reading the snapshot after a token change also clears lazily even if no config hook called setAccount.
    current = account({ token: "mb_acct_account_c_secret_token_zyxwvutsrqponmlk" });
    snap = calibration.snapshot();
    expect(snap).toMatchObject({ status: "idle", items: [], total: null, lastSuccessAt: null });
    expect(JSON.stringify(snap)).not.toContain("from-b");
    expect(existsSync(cacheOf(dir))).toBe(false);
    // Signing out turns into the compact disabled state with no rows from either account.
    current = account({ connected: false });
    expect(calibration.setAccount()).toBe(true);
    snap = calibration.snapshot();
    expect(snap).toMatchObject({ status: "disabled", errorCode: "not_connected", items: [], total: null, lastSuccessAt: null });
    expect(JSON.stringify(snap)).not.toContain("from-b");
  });

  it("discards a late old-epoch response after stop→start instead of overwriting the new account rows, timer or cache", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const pending: Array<{ resolve: (value: Response) => void; reject: (reason: unknown) => void }> = [];
    const fetchImpl = vi.fn(() => new Promise<Response>((resolve, reject) => { pending.push({ resolve, reject }); }));
    const dir = dataDir();
    const calibration = createApikeyUsageCalibration({ dataDir: dir, config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch, initialDelayMs: 10 });
    const flush = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
    calibration.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(pending).toHaveLength(1);
    calibration.stop();
    calibration.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(pending).toHaveLength(2);
    pending[1]!.resolve(json(page([chatRaw("new-epoch")], 1, 0, false)));
    await flush();
    const good = calibration.snapshot();
    expect(good).toMatchObject({ status: "ok", items: [{ requestId: "new-epoch" }], stale: false });
    expect(good.lastSuccessAt).toBe(new Date(T0 + 20).toISOString());
    expect(good.nextSyncAt).toBe(new Date(T0 + 20 + 180_000).toISOString());
    // The first request (epoch before stop) answers late: it must not commit rows, move the timer or rewrite cache.
    pending[0]!.resolve(json(page([chatRaw("old-epoch")], 1, 0, false)));
    await flush();
    const after = calibration.snapshot();
    expect(after).toMatchObject({ status: "ok", items: [{ requestId: "new-epoch" }], stale: false, lastSuccessAt: good.lastSuccessAt, nextSyncAt: good.nextSyncAt });
    expect(JSON.stringify(after)).not.toContain("old-epoch");
    expect(readFileSync(join(dir, "usage", "apikey-calibration.json"), "utf8")).not.toContain("old-epoch");
    calibration.stop();
  });

  it("discards a late old-epoch rejection after stop→start and leaves the new success, timer and cache intact", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const pending: Array<{ resolve: (value: Response) => void; reject: (reason: unknown) => void }> = [];
    const fetchImpl = vi.fn(() => new Promise<Response>((resolve, reject) => { pending.push({ resolve, reject }); }));
    const dir = dataDir();
    const calibration = createApikeyUsageCalibration({ dataDir: dir, config: () => ({ mengbotAccount: account() }), fetchImpl: fetchImpl as unknown as typeof fetch, initialDelayMs: 10 });
    const flush = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
    calibration.start();
    await vi.advanceTimersByTimeAsync(10);
    calibration.stop();
    calibration.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(pending).toHaveLength(2);
    pending[1]!.resolve(json(page([chatRaw("new-epoch")], 1, 0, false)));
    await flush();
    const good = calibration.snapshot();
    expect(good).toMatchObject({ status: "ok", items: [{ requestId: "new-epoch" }] });
    const timerBefore = good.nextSyncAt;
    // The aborted first request rejects only now, after the new epoch has already succeeded.
    pending[0]!.reject(new Error("late abort from old epoch"));
    await flush();
    const after = calibration.snapshot();
    expect(after).toMatchObject({ status: "ok", errorCode: null, items: [{ requestId: "new-epoch" }], lastSuccessAt: good.lastSuccessAt, nextSyncAt: timerBefore });
    expect(existsSync(join(dir, "usage", "apikey-calibration.json"))).toBe(true);
    // The new timer still fires on schedule: the old rejection neither cleared it nor scheduled a failure retry.
    await vi.advanceTimersByTimeAsync(180_000);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    calibration.stop();
  });
});

describe("GET /api/usage/apikey", () => {
  const snapshot: ApikeyUsageSnapshot = {
    status: "disabled", source: "apikey", scope: "account", basis: "ledger-net", accountOrigin: null, intervalMs: 180_000,
    lastAttemptAt: null, lastSuccessAt: null, nextSyncAt: null, errorCode: "not_connected", errorMessage: "未连接", items: [], total: null,
    counts: null, hasMore: false, complete: false, fetchedPages: 0, stale: false,
  };
  it("returns only the server-held snapshot, ignoring URLs or tokens in the request query", async () => {
    const provider = vi.fn(() => snapshot);
    const routes = createUsageRoutes({
      dataDir: dataDir(), prices: () => null, budget: () => null, currency: () => "CNY", recorder: { liveTurns: () => [] }, messages: () => [], liveBot: () => null,
      canSee: () => () => true, apikeyCalibration: provider,
    });
    const headers: Record<string, string> = {};
    let answer: { status: number; body: unknown } | null = null;
    const res = { setHeader: (name: string, value: string) => { headers[name] = value; } };
    const reply = (response: unknown, status: number, body: unknown) => { answer = { status, body }; return response as never; };
    const ctx = {
      req: {} as never, res: res as never, url: new URL("http://127.0.0.1/api/usage/apikey?url=https://evil.example/v1/usage/recent&token=injected&origin=https://evil.example"),
      path: "/api/usage/apikey", method: "GET", auth: {} as never, json: reply as never, readBody: vi.fn() as never,
    };
    const result = await routes(ctx);
    expect(result).not.toBe(PASS);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(headers["cache-control"]).toBe("no-store");
    expect(answer).toEqual({ status: 200, body: snapshot });
    expect(JSON.stringify(answer)).not.toContain("evil.example");
    expect(JSON.stringify(answer)).not.toContain("injected");
  });
});
