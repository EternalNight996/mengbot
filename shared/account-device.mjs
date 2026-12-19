// MengBot account device flow, shared by the Electron main process and its tests.
//
// The gateway issues a short-lived device grant; the person approves it in their browser; the client polls once
// per interval and stores the resulting `mb_acct_…` token in the OS credential store. Nothing here logs, echoes or
// persists a token or a device_code. The shapes are strict on purpose: a malformed grant or a mismatched
// verification URL must fail closed rather than send the person to a page the gateway does not own.

export const DEFAULT_API_BASE = "https://apikey.mengbot.com.cn";
export const DEFAULT_GATEWAY_BASE = "https://apikey.mengbot.com.cn/api/v1";
export const ACCOUNT_TOKEN_PREFIX = "mb_acct_";

export const DEVICE_START_PATH = "/api/mb/device/start";
export const DEVICE_TOKEN_PATH = "/api/mb/device/token";
export const DEVICE_REVOKE_PATH = "/api/mb/device/revoke";

const USER_CODE = /^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/;
const DEVICE_CODE = /^[A-Za-z0-9._~-]{8,512}$/;
const TOKEN = /^mb_acct_[A-Za-z0-9_-]{16,500}$/;

export class DeviceFlowError extends Error {
  /**
   * @param {string} code stable, language-neutral reason: network | invalid_response | invalid_request |
   *   denied | expired | consumed | revoked | rate_limited | server_error | cancelled
   * @param {string} message a short operator-facing fallback; never contains a token
   * @param {{ status?: number, retryAfterMs?: number, cause?: unknown }} [extra]
   */
  constructor(code, message, extra = {}) {
    super(message, extra.cause === undefined ? undefined : { cause: extra.cause });
    this.name = "DeviceFlowError";
    this.code = code;
    if (extra.status !== undefined) this.status = extra.status;
    if (extra.retryAfterMs !== undefined) this.retryAfterMs = extra.retryAfterMs;
  }
}

export function apiBaseFromGateway(gatewayBase = DEFAULT_GATEWAY_BASE) {
  return new URL(gatewayBase).origin;
}

function isLoopbackHost(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

/** The device page must be the same authority the API is on: a compromised or misconfigured gateway must not send
 * the person to a phishing page. Loopback HTTP is allowed only when the caller explicitly opted into the local mock. */
export function assertVerificationUri(value, { apiBase, allowLoopback = false, allowedHosts = [] } = {}) {
  if (typeof value !== "string" || !value.trim()) {
    throw new DeviceFlowError("invalid_response", "设备授权页地址缺失");
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new DeviceFlowError("invalid_response", "设备授权页地址不是合法网址");
  }
  if (url.username || url.password || url.hash) {
    throw new DeviceFlowError("invalid_response", "设备授权页地址包含不允许的部分");
  }
  const base = apiBase ? new URL(apiBase) : new URL(DEFAULT_API_BASE);
  const host = url.hostname.toLowerCase();
  const sameHost = host === base.hostname.toLowerCase() || allowedHosts.map((entry) => String(entry).toLowerCase()).includes(host);
  const https = url.protocol === "https:";
  const loopbackHttp = allowLoopback && url.protocol === "http:" && isLoopbackHost(host);
  if (!sameHost || (!https && !loopbackHttp)) {
    throw new DeviceFlowError("invalid_response", "设备授权页必须使用网关自身的 HTTPS 地址");
  }
  if (!url.pathname || url.pathname === "/") {
    throw new DeviceFlowError("invalid_response", "设备授权页地址缺少路径");
  }
  return url.href;
}

export function normalizeStartResponse(payload, options = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new DeviceFlowError("invalid_response", "设备授权响应不是对象");
  }
  const record = /** @type {Record<string, unknown>} */ (payload);
  const deviceCode = record.device_code;
  const userCode = record.user_code;
  const expiresIn = Number(record.expires_in);
  const interval = Number(record.interval);
  if (typeof deviceCode !== "string" || !DEVICE_CODE.test(deviceCode)) {
    throw new DeviceFlowError("invalid_response", "设备码格式不正确");
  }
  if (typeof userCode !== "string" || !USER_CODE.test(userCode)) {
    throw new DeviceFlowError("invalid_response", "用户码格式不正确");
  }
  if (!Number.isFinite(expiresIn) || expiresIn < 1 || expiresIn > 1800) {
    throw new DeviceFlowError("invalid_response", "设备授权有效期不在允许范围内");
  }
  if (!Number.isFinite(interval) || interval <= 0 || interval > 60) {
    throw new DeviceFlowError("invalid_response", "设备授权轮询间隔不在允许范围内");
  }
  // P0 returns both: `verification_uri` is the bare page, `verification_uri_complete` carries ?code=.
  // Opening the complete one saves the person a manual code entry; the bare one stays for display.
  const complete = record.verification_uri_complete === undefined || record.verification_uri_complete === null || record.verification_uri_complete === ""
    ? null
    : assertVerificationUri(record.verification_uri_complete, options);
  return {
    deviceCode,
    userCode: userCode.toUpperCase(),
    verificationUri: assertVerificationUri(record.verification_uri, options),
    verificationUriComplete: complete,
    expiresIn,
    interval,
  };
}

export function normalizeTokenResponse(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new DeviceFlowError("invalid_response", "令牌响应不是对象");
  }
  const record = /** @type {Record<string, unknown>} */ (payload);
  const token = record.token;
  if (typeof token !== "string" || !TOKEN.test(token)) {
    throw new DeviceFlowError("invalid_response", "网关返回的账号令牌格式不正确");
  }
  const userIn = record.user && typeof record.user === "object" && !Array.isArray(record.user)
    ? /** @type {Record<string, unknown>} */ (record.user) : {};
  const asText = (value, max) => {
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
  };
  return {
    token,
    user: {
      id: asText(userIn.id, 128),
      email: asText(userIn.email, 254),
      name: asText(userIn.name, 128),
    },
    device: record.device && typeof record.device === "object" && !Array.isArray(record.device)
      ? { id: asText(record.device.id, 128), name: asText(record.device.name, 128) }
      : null,
  };
}

/** Codes P0's `fail()` puts in `code`; some OAuth-shaped errors put it in `error` instead. */
const KNOWN_ERROR_CODES = new Set([
  "authorization_pending", "slow_down", "expired_token", "access_denied", "device_revoked",
  "code_missing", "code_expired", "code_consumed", "code_used", "code_race", "code_unbound",
  "token_consumed", "device_missing", "invalid_key", "unauthorized",
]);

function bodyErrorCode(body) {
  if (!body || typeof body !== "object") return "";
  const record = /** @type {Record<string, unknown>} */ (body);
  // P0: { error: "人话文案", code: "token_consumed" }
  if (typeof record.code === "string" && record.code) return record.code;
  // Some OAuth device endpoints: { error: "authorization_pending" }
  if (typeof record.error === "string" && KNOWN_ERROR_CODES.has(record.error)) return record.error;
  return "";
}

function bodyMessage(body) {
  if (!body || typeof body !== "object") return "";
  const record = /** @type {Record<string, unknown>} */ (body);
  for (const key of ["message", "error_description"]) {
    if (typeof record[key] === "string" && record[key].trim()) return record[key].trim().slice(0, 300);
  }
  // P0 puts the human sentence in `error`; a bare known code is not a sentence.
  if (typeof record.error === "string" && record.error.trim() && !KNOWN_ERROR_CODES.has(record.error)) {
    return record.error.trim().slice(0, 300);
  }
  return "";
}

export function parseRetryAfter(value, now = Date.now()) {
  if (typeof value !== "string" || !value.trim()) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, Math.min(date - now, 60_000));
  return null;
}

/**
 * One answer from POST /api/mb/device/token, classified. The caller only needs three terminal outcomes:
 * approved (a token), pending (poll again), or a DeviceFlowError naming what ended the grant.
 */
export function classifyTokenResponse({ status, body, retryAfter, now = Date.now() }) {
  const code = bodyErrorCode(body);
  const interval = Number(/** @type {Record<string, unknown> | null} */ (body)?.interval);
  if (status === 200) return { kind: "approved", payload: body };
  // P0 returns 202 { pending:true, status:"pending", interval, error:"authorization_pending" } + retry-after.
  if (status === 202 || status === 428) {
    return { kind: "pending", interval: Number.isFinite(interval) && interval > 0 ? interval : null };
  }
  if (status === 429) {
    return { kind: "rate_limited", retryAfterMs: parseRetryAfter(retryAfter, now) ?? 5_000 };
  }
  if (code === "code_unbound") throw new DeviceFlowError("invalid_request", "这次授权没有绑定用户，请重新登录", { status });
  if (status === 409 || ["token_consumed", "code_consumed", "code_used", "code_race"].includes(code)) {
    throw new DeviceFlowError("consumed", "这次设备授权已经取过令牌，请重新登录", { status });
  }
  if (status === 410 || code === "code_expired" || code === "expired_token") {
    throw new DeviceFlowError("expired", "设备授权已过期，请重新登录", { status });
  }
  if (status === 403 || code === "access_denied" || code === "denied") {
    if (code === "device_revoked") throw new DeviceFlowError("revoked", "设备已被吊销，请重新登录", { status });
    throw new DeviceFlowError("denied", "浏览器里拒绝了这次登录", { status });
  }
  if (status === 401) throw new DeviceFlowError("revoked", "登录凭据已失效，请重新登录", { status });
  if (status === 404 || code === "code_missing") {
    throw new DeviceFlowError("invalid_request", "设备授权不存在，请重新登录", { status });
  }
  if (code === "device_missing") throw new DeviceFlowError("revoked", "设备已被吊销，请重新登录", { status });
  if (status >= 500) throw new DeviceFlowError("server_error", "网关暂时不可用", { status });

  // OAuth device-flow bodies sometimes use 400 + error instead of 202/428; accept only the known ones.
  if (code === "authorization_pending") return { kind: "pending", interval: Number.isFinite(interval) && interval > 0 ? interval : null };
  if (code === "slow_down") return { kind: "rate_limited", retryAfterMs: 5_000 };
  if (code === "expired_token") throw new DeviceFlowError("expired", "设备授权已过期，请重新登录", { status });
  if (code === "access_denied") throw new DeviceFlowError("denied", "浏览器里拒绝了这次登录", { status });
  if (code === "device_revoked") throw new DeviceFlowError("revoked", "设备已被吊销，请重新登录", { status });
  throw new DeviceFlowError("invalid_response", bodyMessage(body) || "网关返回了无法识别的授权结果", { status });
}

/** Never print or persist a token: short prefix for diagnostics, nothing else. */
export function maskToken(token) {
  if (typeof token !== "string" || !token.startsWith(ACCOUNT_TOKEN_PREFIX)) return "—";
  return `${ACCOUNT_TOKEN_PREFIX}…${token.slice(-4)}`;
}

export function redactToken(text) {
  return String(text).replace(/mb_acct_[A-Za-z0-9_-]{8,}/g, "mb_acct_…");
}

const DEFAULT_SLEEP = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function aborted(signal) {
  return Boolean(signal?.aborted);
}

function cancelled() {
  return new DeviceFlowError("cancelled", "已取消登录");
}

async function readBody(response) {
  const text = await response.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function requestJson({ fetchImpl, url, body, signal, method = "POST", token }) {
  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (cause) {
    if (aborted(signal)) throw cancelled();
    throw new DeviceFlowError("network", "连不上账号服务，请检查网络后重试", { cause });
  }
  return { response, body: await readBody(response) };
}

/** Step 1: ask the gateway for a code the person approves in their browser. The device_code never leaves memory. */
export async function startDeviceGrant({
  apiBase = DEFAULT_API_BASE,
  fetchImpl = globalThis.fetch,
  signal,
  allowLoopback = false,
  verificationHosts = [],
  deviceName,
} = {}) {
  if (aborted(signal)) throw cancelled();
  const name = typeof deviceName === "string" ? deviceName.trim().slice(0, 80) : "";
  const { response, body } = await requestJson({
    fetchImpl,
    url: new URL(DEVICE_START_PATH, apiBase).href,
    body: name ? { name } : {},
    signal,
  });
  if (!response.ok) {
    if (response.status === 429) {
      throw new DeviceFlowError("rate_limited", "请求太频繁，请稍后再试", { status: 429 });
    }
    if (response.status >= 500) {
      throw new DeviceFlowError("server_error", "账号服务暂时不可用", { status: response.status });
    }
    throw new DeviceFlowError("invalid_response", "账号服务没有返回设备授权", { status: response.status });
  }
  return normalizeStartResponse(body, { apiBase, allowLoopback, allowedHosts: verificationHosts });
}

/** Step 2: one poll. Pending is a normal answer, not an error. */
export async function pollDeviceGrant({
  apiBase = DEFAULT_API_BASE,
  deviceCode,
  fetchImpl = globalThis.fetch,
  signal,
  now = Date.now,
} = {}) {
  if (aborted(signal)) throw cancelled();
  if (typeof deviceCode !== "string" || !deviceCode) {
    throw new DeviceFlowError("invalid_request", "缺少设备码");
  }
  const { response, body } = await requestJson({
    fetchImpl,
    url: new URL(DEVICE_TOKEN_PATH, apiBase).href,
    body: { device_code: deviceCode },
    signal,
  });
  const classified = classifyTokenResponse({
    status: response.status,
    body,
    retryAfter: response.headers.get("retry-after"),
    now: now(),
  });
  if (classified.kind === "pending") return { status: "pending", interval: classified.interval ?? null };
  if (classified.kind === "rate_limited") {
    return { status: "rate_limited", retryAfterMs: classified.retryAfterMs };
  }
  return { status: "approved", ...normalizeTokenResponse(classified.payload) };
}

/**
 * The whole flow: start → announce the code to the UI/browser → poll at the gateway's interval until the
 * person approves, the grant expires, or the app cancels. Steps that cannot be retried (expired, denied,
 * consumed, revoked) end the flow immediately; only transient gateway/network failures back off.
 */
export async function runDeviceFlow({
  apiBase = DEFAULT_API_BASE,
  fetchImpl = globalThis.fetch,
  sleep = DEFAULT_SLEEP,
  now = Date.now,
  signal,
  allowLoopback = false,
  verificationHosts = [],
  deviceName,
  onCode = () => {},
  onPending = () => {},
  onSlowDown = () => {},
  onPhase = () => {},
  maxConsecutiveTransientErrors = 3,
} = {}) {
  const grant = await startDeviceGrant({ apiBase, fetchImpl, signal, allowLoopback, verificationHosts, deviceName });
  const expiresAtMs = now() + grant.expiresIn * 1000;
  const expiresAt = new Date(expiresAtMs).toISOString();
  /** @type {any} */
  const announced = {
    userCode: grant.userCode,
    verificationUri: grant.verificationUri,
    verificationUriComplete: grant.verificationUriComplete,
    expiresAt,
    interval: grant.interval,
  };
  onCode(announced);
  onPhase("waiting");

  let waitMs = Math.max(50, Math.round(grant.interval * 1000));
  let attempts = 0;
  let transient = 0;

  for (;;) {
    const remaining = expiresAtMs - now();
    if (remaining <= 0) throw new DeviceFlowError("expired", "设备授权已过期，请重新登录");
    await sleep(Math.min(waitMs, remaining));
    if (aborted(signal)) throw cancelled();
    if (now() >= expiresAtMs) throw new DeviceFlowError("expired", "设备授权已过期，请重新登录");

    attempts += 1;
    let result;
    try {
      result = await pollDeviceGrant({ apiBase, deviceCode: grant.deviceCode, fetchImpl, signal, now });
    } catch (error) {
      if (error instanceof DeviceFlowError && (error.code === "server_error" || error.code === "network")) {
        transient += 1;
        if (transient > maxConsecutiveTransientErrors) {
          throw new DeviceFlowError(error.code, redactToken(error.message), { status: error.status, cause: error });
        }
        waitMs = Math.min(30_000, waitMs * 2);
        continue;
      }
      throw error;
    }

    transient = 0;
    if (result.status === "pending") {
      // P0 may change the interval for a later poll (its 202 carries `interval`); follow it.
      if (result.interval) waitMs = Math.max(50, Math.round(result.interval * 1000));
      onPending({ attempts, expiresAt });
      continue;
    }
    if (result.status === "rate_limited") {
      waitMs = Math.max(waitMs, result.retryAfterMs ?? 5_000);
      onSlowDown({ waitMs });
      continue;
    }
    if (result.status === "approved") {
      if (!result.token?.startsWith(ACCOUNT_TOKEN_PREFIX)) {
        throw new DeviceFlowError("invalid_response", "网关没有返回账号令牌");
      }
      onPhase("approved");
      return result;
    }
    throw new DeviceFlowError("invalid_response", "未知的设备授权状态");
  }
}

/**
 * Uses the token to prove it works and to fill the settings card: model catalog + 梦币 balance. A 401/403 is the
 * one signal that matters for re-authorisation; everything else is "try again later".
 */
export async function fetchAccountSnapshot({
  apiBase = DEFAULT_API_BASE,
  token,
  fetchImpl = globalThis.fetch,
  signal,
} = {}) {
  if (typeof token !== "string" || !token.startsWith(ACCOUNT_TOKEN_PREFIX)) {
    return { status: "reauth-required", reason: "missing_token" };
  }
  const get = async (path) => {
    try {
      const response = await fetchImpl(new URL(path, apiBase).href, {
        method: "GET",
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
        signal,
      });
      return { response, body: await readBody(response) };
    } catch (cause) {
      if (aborted(signal)) throw cancelled();
      return { response: null, body: null, cause };
    }
  };

  const modelsAnswer = await get("/v1/models");
  if (modelsAnswer.response?.status === 401 || modelsAnswer.response?.status === 403) {
    const body = modelsAnswer.body && typeof modelsAnswer.body === "object" ? modelsAnswer.body : {};
    const reason = typeof body.code === "string" ? body.code
      : typeof body.error === "string" && !/\s/.test(body.error) ? body.error : "unauthorized";
    return { status: "reauth-required", reason };
  }
  if (!modelsAnswer.response?.ok) {
    return { status: "unavailable", error: modelsAnswer.response ? `models:${modelsAnswer.response.status}` : "models:network" };
  }

  const usageAnswer = await get("/v1/entitlements");
  if (usageAnswer.response?.status === 401 || usageAnswer.response?.status === 403) {
    return { status: "reauth-required", reason: "unauthorized" };
  }
  const models = Array.isArray(modelsAnswer.body?.data)
    ? modelsAnswer.body.data.map((entry) => entry && typeof entry.id === "string" ? entry.id : null).filter(Boolean)
    : [];
  const usage = usageAnswer.response?.ok && usageAnswer.body && typeof usageAnswer.body === "object" ? usageAnswer.body : {};
  const balance = usage.balance && typeof usage.balance === "object" ? usage.balance : {};
  let dreamcoin = Number(balance.dreamcoin);
  let cny = Number(balance.cny);
  // A gateway that reports the plan without a balance still has one at /v1/balance; never render a fake zero.
  if (!Number.isFinite(dreamcoin) && !Number.isFinite(cny)) {
    const balanceAnswer = await get("/v1/balance");
    if (balanceAnswer.response?.ok && balanceAnswer.body && typeof balanceAnswer.body === "object") {
      dreamcoin = Number(balanceAnswer.body.dreamcoin);
      cny = Number(balanceAnswer.body.equivalent_cny);
    }
  }
  // This month's requests per capability, summed: one number the card can show without inventing a bill.
  const monthAnswer = await get("/v1/usage?by=capability&period=month");
  let requests = null;
  if (monthAnswer.response?.ok && Array.isArray(monthAnswer.body?.items)) {
    const counts = monthAnswer.body.items
      .map((item) => Number(item?.requests))
      .filter((value) => Number.isFinite(value) && value >= 0);
    requests = counts.length ? counts.reduce((total, value) => total + value, 0) : null;
  }
  return {
    status: "ok",
    requests,
    models,
    defaultModel: models.includes("mengbot-deepseek-flash") ? "mengbot-deepseek-flash" : models[0] ?? null,
    plan: typeof usage.plan === "string" ? usage.plan : null,
    caps: usage.caps && typeof usage.caps === "object" ? usage.caps : {},
    dreamcoin: Number.isFinite(dreamcoin) ? dreamcoin : null,
    cny: Number.isFinite(cny) ? cny : null,
  };
}

/** Best-effort self-revocation with the account token. An older gateway may not serve it yet. */
export async function revokeDeviceToken({
  apiBase = DEFAULT_API_BASE,
  token,
  fetchImpl = globalThis.fetch,
  signal,
} = {}) {
  if (typeof token !== "string" || !token.startsWith(ACCOUNT_TOKEN_PREFIX)) {
    return { ok: false, status: 0, reason: "missing_token" };
  }
  const { response, body } = await requestJson({
    fetchImpl,
    url: new URL(DEVICE_REVOKE_PATH, apiBase).href,
    body: {},
    signal,
    token,
  });
  if (response.ok) return { ok: true, status: response.status, deviceId: body?.deviceId ?? null };
  const code = bodyErrorCode(body);
  return { ok: false, status: response.status, reason: code || bodyMessage(body) || "revoke_failed" };
}
