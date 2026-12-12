// P1 account-direct contract: the exact shapes the client may accept from apikey.mengbot.com.cn.
// Everything here is deliberately strict: a malformed device grant must fail closed, and a token must
// never be echoed into a message, a log line or a test snapshot.

export const DEFAULT_API_BASE = "https://apikey.mengbot.com.cn";
export const DEFAULT_GATEWAY_BASE = "https://apikey.mengbot.com.cn/v1";
export const ACCOUNT_TOKEN_PREFIX = "mb_acct_";

export const DEVICE_START_PATH = "/api/mb/device/start";
export const DEVICE_TOKEN_PATH = "/api/mb/device/token";
export const DEVICE_VERIFY_PATH = "/device";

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
  const parsed = new URL(gatewayBase);
  return parsed.origin;
}

function isLoopbackHost(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

/** The device page must be the same authority the API is on: a compromised/misconfigured gateway must not
 * send the person to a phishing page. Loopback HTTP is allowed only when the caller explicitly opted in
 * for the local mock. */
export function assertVerificationUri(value, { apiBase, allowLoopback = false } = {}) {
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
  const sameHost = url.hostname.toLowerCase() === base.hostname.toLowerCase();
  const https = url.protocol === "https:";
  const loopbackHttp = allowLoopback && url.protocol === "http:" && isLoopbackHost(url.hostname.toLowerCase());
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
