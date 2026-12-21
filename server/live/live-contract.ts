/**
 * The numbers the gateway contract fixes, and the words a refusal becomes.
 *
 * Agreed with mengbot-apikey: one Live call per account (a second one is refused at the handshake with 429),
 * a 30-minute hard stop on any single session, and the app's own 5-minute idle hang-up on top of it. The
 * numbers live here so the server, the prompt and the tests cannot drift apart.
 */

/** One call per account: the second concurrent session is refused, not queued. */
export const LIVE_MAX_CONCURRENT_PER_ACCOUNT = 1;

/** The gateway closes any single session at this length; the app's idle hang-up is separate and shorter. */
export const LIVE_MAX_SESSION_MINUTES = 30;

export const LIVE_MAX_SESSION_MS = LIVE_MAX_SESSION_MINUTES * 60_000;

/**
 * What the person should read when the gateway refuses the handshake, or null when this status says nothing
 * we can put into words (the caller then keeps its generic message).
 */
export function liveRefusalText(status: number, retryAfterSeconds?: number): string | null {
  if (status === 429) {
    const wait = Number.isFinite(retryAfterSeconds) && (retryAfterSeconds ?? 0) > 0
      ? `请等 ${Math.ceil(retryAfterSeconds!)} 秒后再试。`
      : "";
    return `该账号已有一路实时通话在进行，请先挂断。${wait}`;
  }
  if (status === 401 || status === 403) return "登录状态已失效，或这个账号没有实时通话权限。";
  if (status === 402) return "额度不足，无法开始实时通话。";
  if (status >= 500) return "实时通话网关暂时不可用，请稍后再试。";
  return null;
}


/** Which refusal a failed WebSocket handshake really was. The desktop must never call an upstream 429
 * "this account already has a call": only the gateway's own explicit codes say that. */
export type LiveRefusalCategory =
  | "gateway_session_limit"
  | "gateway_busy"
  | "gateway_rate_limited"
  | "upstream_rate_limited"
  | "auth"
  | "balance"
  | "permission"
  | "unavailable"
  | "rejected";

export interface LiveRefusalInput {
  status: number;
  /** Response headers, any case; only Retry-After is consulted here. */
  headers?: Record<string, string | string[] | undefined>;
  /** Limited, already collected response body text. */
  body?: string;
}

export interface LiveRefusalDiagnosis {
  category: LiveRefusalCategory;
  status: number;
  /** Who refused, as far as the explicit protocol/code tells us. */
  source: "gateway" | "upstream";
  /** Machine code from the body (or its error type), bounded. */
  code?: string;
  /** Sanitized one-line vendor message, bounded; never the raw body or headers. */
  detail?: string;
  retryAfter?: number;
  /** Words for the person, with the status/code kept for diagnosis. */
  text: string;
}

function headerOf(headers: LiveRefusalInput["headers"], name: string): string | undefined {
  if (!headers) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue;
    return Array.isArray(value) ? value[0] : value;
  }
  return undefined;
}

/* oxlint-disable no-control-regex -- deliberately scrub terminal control characters from vendor refusal text */
function cleanText(value: unknown, max: number): string {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
    : "";
}
/* oxlint-enable no-control-regex */

function secondsOf(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

interface ParsedRefusalBody {
  code?: string;
  detail?: string;
  retryAfter?: number;
}

/** Read the several shapes a gateway or an upstream uses for a refusal. Never throws on garbage. */
function parseRefusalBody(body: string): ParsedRefusalBody {
  const raw = body.trim();
  if (!raw) return {};
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch {
    const detail = cleanText(raw, 160);
    return detail ? { detail } : {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    const detail = cleanText(raw, 160);
    return detail ? { detail } : {};
  }
  const record = parsed as Record<string, unknown>;
  const nested = record.error && typeof record.error === "object" && !Array.isArray(record.error) ? record.error as Record<string, unknown> : null;
  const retryAfter = secondsOf(nested?.retry_after ?? nested?.retryAfter ?? record.retry_after ?? record.retryAfter ?? record.retry_after_seconds);
  if (nested) {
    const code = cleanText(nested.code, 64) || cleanText(nested.type, 64);
    const detail = cleanText(nested.message, 200) || cleanText(record.message, 200);
    return { ...(code ? { code } : {}), ...(detail ? { detail } : {}), ...(retryAfter !== undefined ? { retryAfter } : {}) };
  }
  const topCode = cleanText(record.code, 64);
  const errorText = typeof record.error === "string" ? cleanText(record.error, 200) : "";
  const detail = cleanText(record.message, 200) || cleanText(record.msg, 200) || cleanText(record.detail, 200) || cleanText(record.error_description, 200);
  if (topCode) {
    // Main gateway: {error: "<human message>", code: "too_many_sessions"}; data API: {error:"<code>"}.
    const message = detail || (errorText && errorText !== topCode ? errorText : "");
    return { code: topCode, ...(message ? { detail: message } : {}), ...(retryAfter !== undefined ? { retryAfter } : {}) };
  }
  if (errorText) {
    if (/^[A-Za-z][A-Za-z0-9_.-]{1,63}$/.test(errorText)) {
      // Data-plane style {error:"too_many_sessions"}.
      return { code: errorText, ...(detail ? { detail } : {}), ...(retryAfter !== undefined ? { retryAfter } : {}) };
    }
    return { ...(detail ? { detail } : { detail: errorText }), ...(retryAfter !== undefined ? { retryAfter } : {}) };
  }
  if (detail) return { detail, ...(retryAfter !== undefined ? { retryAfter } : {}) };
  return retryAfter !== undefined ? { retryAfter } : {};
}

/**
 * Turn a non-101 handshake response into one diagnosis. Local MengBot gateway codes win only when they are
 * explicitly present; every other 429 (including a bare upstream "Too Many Requests") is an upstream limit.
 */
export function diagnoseLiveRefusal(input: LiveRefusalInput): LiveRefusalDiagnosis {
  const status = Number(input.status) || 0;
  const headerRetry = parseRetryAfter(headerOf(input.headers, "retry-after"));
  const parsed = parseRefusalBody(input.body ?? "");
  const retryAfter = headerRetry ?? parsed.retryAfter;
  const retry = retryAfter !== undefined && retryAfter > 0 ? `请等 ${Math.ceil(retryAfter)} 秒后再试。` : "";
  const code = parsed.code;
  const key = (code ?? "").toLowerCase();
  const detail = parsed.detail;
  const base = { status, code, detail, ...(retryAfter !== undefined ? { retryAfter } : {}) };
  const suffix = [code, detail].filter(Boolean).join(": ");

  // Explicit codes issued by the MengBot gateway itself.
  if (key === "too_many_sessions") {
    return { ...base, category: "gateway_session_limit", source: "gateway", text: `该账号已有一路实时通话在进行，请先挂断。${retry}` };
  }
  if (key === "gateway_busy") {
    return { ...base, category: "gateway_busy", source: "gateway", text: `实时通话网关当前繁忙（HTTP ${status}，gateway_busy），连接数已满，请稍后再试。${retry}` };
  }
  if (key === "rate_limited") {
    return { ...base, category: "gateway_rate_limited", source: "gateway", text: `实时通话请求过于频繁（HTTP ${status}，rate_limited），请稍后再试。${retry}` };
  }
  if (key === "invalid_key") {
    return { ...base, category: "auth", source: "gateway", text: `实时通话登录状态已失效，或密钥无效（HTTP ${status}，invalid_key）。请重新登录或检查密钥；不会自动重试。` };
  }
  if (key === "insufficient_balance") {
    return { ...base, category: "balance", source: "gateway", text: `额度不足，无法开始实时通话（HTTP ${status}，insufficient_balance）。` };
  }
  if (key === "capability_not_in_plan") {
    return { ...base, category: "permission", source: "gateway", text: `当前账号或套餐没有实时通话权限（HTTP ${status}，capability_not_in_plan）。不会自动重试。` };
  }
  if (key === "no_available_candidate") {
    return { ...base, category: "unavailable", source: "gateway", text: `实时通话服务暂时不可用（HTTP ${status}，no_available_candidate）。请稍后再试。` };
  }

  // Everything below is an upstream/vendor refusal relayed through the gateway, or an unknown status.
  if (status === 429) {
    return {
      ...base, category: "upstream_rate_limited", source: "upstream",
      text: `上游实时语音服务限流或繁忙（HTTP 429${code ? `，${code}` : ""}${detail ? `：${detail}` : ""}）。请稍后再试。${retry}`,
    };
  }
  if (status === 401 || status === 403) {
    return {
      ...base, category: "auth", source: "upstream",
      text: `上游实时语音服务认证或权限校验失败（HTTP ${status}${code ? `，${code}` : ""}${detail ? `：${detail}` : ""}）。请检查密钥、项目开通与授权；不会自动重试。`,
    };
  }
  if (status === 402) {
    return { ...base, category: "balance", source: "upstream", text: `实时语音服务额度不足（HTTP 402${code ? `，${code}` : ""}）。` };
  }
  if (status >= 500) {
    return {
      ...base, category: "unavailable", source: code === "upstream_down" || code === "upstream_error" ? "gateway" : "upstream",
      text: `实时通话网关暂时不可用（HTTP ${status}${code ? `，${code}` : ""}）。请稍后再试；不会自动重试。`,
    };
  }
  if (status >= 400) {
    return {
      ...base, category: "rejected", source: "upstream",
      text: `实时通话握手被拒绝（HTTP ${status}${suffix ? `，${suffix}` : ""}）。不会自动重试。`,
    };
  }
  return { ...base, category: "rejected", source: "upstream", text: `实时通话握手失败（HTTP ${status}${suffix ? `，${suffix}` : ""}）。` };
}

/**
 * The gateway's own end reason, in words. The 30-minute stop and the app's idle hang-up are different events
 * and must not read the same.
 */
export function liveEndText(reason: string): string | null {
  if (!reason.trim()) return null;
  if (/\bmax[_ -]?seconds\b|session[_ -]?(?:limit|timeout)|\b30\s*min/i.test(reason)) {
    return `本次通话已达 ${LIVE_MAX_SESSION_MINUTES} 分钟上限，已自动挂断。`;
  }
  if (/\bidle\b/i.test(reason)) return "长时间没有对话，通话已自动结束。";
  return null;
}

/** Retry-After is seconds in the contract; a date is tolerated because HTTP allows it. */
export function parseRetryAfter(value: string | undefined, now = Date.now()): number | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, Math.round((at - now) / 1000)) : undefined;
}
