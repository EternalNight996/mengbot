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

/** Who answered the handshake. A vendor refusal is not the MengBot gateway's account-concurrency rule. */
export interface LiveRefusalContext {
  /** Product name of the upstream vendor, for example 火山引擎 豆包 Seeduplex. */
  provider?: string;
  /** Short, already-sanitised message from the HTTP refusal body (never a key or a raw payload). */
  detail?: string;
  /** Vendor request/log id for support; never a credential. */
  logId?: string;
}

/**
 * Keeps a short upstream explanation readable without echoing credentials or control characters.
 * Callers pass a message field, not an arbitrary response body; this is the second line of defence.
 */
export function sanitizeUpstreamDetail(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\b(?:authorization|proxy-authorization|x-api-key|api[-_]key|access[-_]token|token|secret|password)\s*[:=]\s*(?:(?:Bearer|Basic)\s+)?[^\s,;]+/gi, "[已隐藏]")
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+\/-]+=*/gi, "[已隐藏]")
    .replace(/\b(?:sk|ak|key|token|secret)[-_=:][A-Za-z0-9_-]{6,}\b/gi, "[已隐藏]")
    .trim()
    .slice(0, 300);
  return cleaned || undefined;
}

/**
 * What the person should read when a handshake is refused, or null when this status says nothing
 * we can put into words (the caller then keeps its generic message).
 *
 * HTTP 429 is deliberately not translated into "this account already has a call": a gateway or vendor
 * returns it for per-account concurrency, request-rate limits, exhausted quota and ungranted resources.
 * Without the response body those cannot be told apart. A vendor context keeps its own status wording
 * and the short upstream explanation (for example "resource not granted") so the next step is actionable.
 */
export function liveRefusalText(status: number, retryAfterSeconds?: number, context?: LiveRefusalContext): string | null {
  const vendor = context?.provider?.trim();
  const detail = sanitizeUpstreamDetail(context?.detail);
  const logId = typeof context?.logId === "string" ? context.logId.replace(/[^A-Za-z0-9._:-]/g, "").slice(0, 128) : "";
  const trace = logId ? `请求 ID：${logId}。` : "";
  const said = `${detail ? `服务返回：${detail}。` : ""}${trace}`;
  if (status === 429) {
    const wait = Number.isFinite(retryAfterSeconds) && (retryAfterSeconds ?? 0) > 0
      ? `请等 ${Math.ceil(retryAfterSeconds!)} 秒后再试。`
      : "";
    if (vendor) return `${vendor} 拒绝了本次通话（HTTP 429）。${said}可能是并发或频率限制、额度不足，或服务资源未开通；不一定是账号已有一路通话，请勿据此重复挂断其他设备。${wait}`;
    return `实时语音服务暂时拒绝了通话请求（HTTP 429）。${said}可能是并发或频率限制、额度不足，或服务资源暂不可用；不一定是账号已有一路通话。${wait}`;
  }
  if (status === 401 || status === 403) {
    if (vendor) return `${vendor} 拒绝了密钥或权限不足（HTTP ${status}）。请在火山引擎语音控制台检查语音 API Key 及该应用的 Seeduplex 权限。${said}`;
    return "登录状态已失效，或这个账号没有实时通话权限。";
  }
  if (status === 402) return vendor ? `${vendor} 提示额度不足（HTTP 402），无法开始实时通话。${said}` : "额度不足，无法开始实时通话。";
  if (status >= 500) return vendor ? `${vendor} 暂时不可用（HTTP ${status}），请稍后再试。${said}` : "实时通话网关暂时不可用，请稍后再试。";
  if (vendor && status >= 400) return `${vendor} 拒绝了握手（HTTP ${status}）。${said}`;
  return null;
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
