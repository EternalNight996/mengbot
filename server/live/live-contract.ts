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
