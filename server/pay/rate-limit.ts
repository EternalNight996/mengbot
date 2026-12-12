// 轻量限速：进程内滑动窗口，按 (桶, 键) 计数。够挡住撞库、刷单、验证码轰炸。
// 单实例部署（pay 只有一个容器）下足够；将来多副本要换成 Redis，接口不变。

interface BucketState { hits: number[]; }
const buckets = new Map<string, BucketState>();
let lastSweep = Date.now();

function sweep(now: number, windowMs: number): void {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, state] of buckets) {
    state.hits = state.hits.filter((t) => now - t < windowMs);
    if (!state.hits.length) buckets.delete(key);
  }
}

export interface RateResult { ok: boolean; retryAfter: number; remaining: number; }

/** 记一次命中并判断是否超限。windowMs 内最多 limit 次。 */
export function hitRateLimit(bucket: string, key: string, limit: number, windowMs: number): RateResult {
  if (limit <= 0) return { ok: true, retryAfter: 0, remaining: limit };
  const now = Date.now();
  sweep(now, windowMs);
  const id = bucket + "|" + key;
  const state = buckets.get(id) ?? { hits: [] };
  state.hits = state.hits.filter((t) => now - t < windowMs);
  if (state.hits.length >= limit) {
    buckets.set(id, state);
    const retryAfter = Math.max(1, Math.ceil((windowMs - (now - state.hits[0]!)) / 1000));
    return { ok: false, retryAfter, remaining: 0 };
  }
  state.hits.push(now);
  buckets.set(id, state);
  return { ok: true, retryAfter: 0, remaining: limit - state.hits.length };
}

/** 只读查询：不清账、不计数，用于给前端提示。 */
export function peekRateLimit(bucket: string, key: string, limit: number, windowMs: number): number {
  const state = buckets.get(bucket + "|" + key);
  if (!state) return limit;
  const now = Date.now();
  return Math.max(0, limit - state.hits.filter((t) => now - t < windowMs).length);
}

/**
 * 客户端 IP：取 X-Forwarded-For 的**最后一跳**。Caddy 会把真实客户端地址追加到链尾；取第一跳等于
 * 让调用方自己决定限速桶和审计日志里的 IP。没有 XFF 时退回 X-Real-IP / socket 地址。
 */
export function forwardedClientIp(headers: Record<string, string | string[] | undefined>, fallback = ""): string {
  const chain = String(headers["x-forwarded-for"] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const raw = chain.length ? chain[chain.length - 1]! : (String(headers["x-real-ip"] ?? "").trim() || fallback);
  // 限速键与审计字段都吃这个值：去掉控制字符并限长。
  return raw.replace(/^::ffff:/, "").replace(/[^\w.:%[\]-]/g, "").slice(0, 64) || "unknown";
}

/** 兼容旧调用点。 */
export function ipOf(headers: Record<string, string | string[] | undefined>, fallback = ""): string {
  return forwardedClientIp(headers, fallback);
}

/** 测试用：清空所有计数。 */
export function resetRateLimits(): void { buckets.clear(); }
