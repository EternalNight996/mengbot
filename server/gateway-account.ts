// What our own gateway says about this workspace's account: the plan it covers, the dreamcoin balance, and which
// capabilities are actually available. The key never leaves this module — the screen only ever sees counts and names.
//
// Only a gateway we recognize is asked: pointing `openaiCompat` at some other OpenAI-compatible server must never send
// that server's key to us, and must never send our key to a host we did not intend. The allowlist is the whole guard.
import type { AppConfig } from "./config.ts";

/** Extra hosts, comma-separated: a staging gateway, or a self-hosted one. */
export const GATEWAY_HOSTS_ENV = "MB_GATEWAY_HOSTS";

/** The one host we ship with. Everything else has to be named in MB_GATEWAY_HOSTS. */
const DEFAULT_HOSTS: readonly string[] = ["apikey.mengbot.com.cn"];

const TIMEOUT_MS = 4_000;
const ACCOUNT_GATEWAY = "https://apikey.mengbot.com.cn/api/v1";
const CAPABILITIES = ["chat", "decision", "image", "video", "tts", "asr", "realtime"] as const;

export function gatewayHostAllowlist(env: NodeJS.ProcessEnv = process.env): string[] {
  const extra = String(env[GATEWAY_HOSTS_ENV] ?? "")
    .split(/[,\s]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([...DEFAULT_HOSTS, ...extra])];
}

/** HTTPS only, and only for a host the allowlist names. A loopback address is not special-cased: something else on
 * this machine could be listening there, so a development gateway has to be declared in MB_GATEWAY_HOSTS. */
export function isOurGateway(url: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  const value = url?.trim();
  if (!value) return false;
  let parsed: URL;
  try { parsed = new URL(value); } catch { return false; }
  const host = parsed.hostname.toLowerCase();
  const allowlist = gatewayHostAllowlist(env);
  if (!allowlist.includes(host)) return false;
  if (parsed.protocol === "https:") return true;
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  return loopback && parsed.protocol === "http:";
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ""; }
}

/** Why the panel cannot show numbers: each value is a sentence the screen already has words for. */
export type AggregateFailure = "not_configured" | "not_our_gateway" | "unreachable" | "unauthorized" | "gateway_error";

export interface AggregateUsageView {
  /** A gateway URL and a key are both saved. */
  configured: boolean;
  /** Whose credential these numbers came from: the person's MengBot account, or a manually saved gateway key. */
  source: "account" | "manual" | null;
  /** The gateway's hostname, never the key or the path. */
  gateway: string | null;
  model: string | null;
  plan: string | null;
  activeUntil: string | null;
  /** Capability → whether this account can use it right now. */
  caps: Record<string, boolean>;
  /** Capabilities the gateway itself says it cannot serve yet. */
  unavailable: string[];
  dreamcoin: number | null;
  cny: number | null;
  period: { usedCny: number; limitCny: number | null; resetAt: string | null } | null;
  /**
   * 本月的请求数，按能力拆。**没有金额**：网关的结算按钥匙汇总，没有能力维度，`cost_cny` 恒为 null，
   * 把它当 0 显示就是在编数字。要看钱就看 `period` 与 `dreamcoin`（或 `total_cost_cny`）。
   */
  usageByCapability: Array<{ capability: string; requests: number }> | null;
  failure: AggregateFailure | null;
}

const EMPTY: Omit<AggregateUsageView, "configured" | "source" | "gateway" | "model" | "failure"> = {
  plan: null, activeUntil: null, caps: {}, unavailable: [], dreamcoin: null, cny: null, period: null, usageByCapability: null,
};

function numberOrNull(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The gateway's answer, narrowed to what the screen draws. Unknown shapes degrade to nulls, never to fake zeros. */
export function usageFromEntitlements(payload: unknown): Pick<AggregateUsageView, "plan" | "activeUntil" | "caps" | "unavailable" | "dreamcoin" | "cny" | "period"> {
  const body = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const capsIn = body.caps && typeof body.caps === "object" ? body.caps as Record<string, unknown> : {};
  const caps: Record<string, boolean> = {};
  for (const capability of CAPABILITIES) caps[capability] = capsIn[capability] === true;
  const missing = Array.isArray(body.unavailable) ? body.unavailable.filter((entry): entry is string => typeof entry === "string") : [];
  const balance = body.balance && typeof body.balance === "object" ? body.balance as Record<string, unknown> : {};
  const periodIn = body.period && typeof body.period === "object" ? body.period as Record<string, unknown> : null;
  return {
    plan: textOrNull(body.plan),
    activeUntil: textOrNull(body.active_until),
    caps,
    unavailable: missing,
    dreamcoin: numberOrNull(balance.dreamcoin),
    cny: numberOrNull(balance.cny),
    period: periodIn
      ? {
        usedCny: numberOrNull(periodIn.used_cny) ?? 0,
        limitCny: numberOrNull(periodIn.limit_cny),
        resetAt: textOrNull(periodIn.reset_at),
      }
      : null,
  };
}

/** `/v1/usage` 的答案里只取"哪个能力用了多少次"；金额恒为 null，不参与展示。 */
export function usageCountsOf(payload: unknown): Array<{ capability: string; requests: number }> | null {
  const body = payload && typeof payload === "object" ? payload as Record<string, unknown> : null;
  if (!body || !Array.isArray(body.items)) return null;
  const rows = [];
  for (const item of body.items) {
    if (!item || typeof item !== "object") continue;
    const capability = textOrNull((item as Record<string, unknown>).capability);
    if (!capability) continue;
    const requests = numberOrNull((item as Record<string, unknown>).requests);
    if (requests === null || requests <= 0) continue;
    rows.push({ capability, requests });
  }
  return rows;
}

export interface GatewayAccountOptions {
  config: () => AppConfig;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

export function createGatewayAccount(options: GatewayAccountOptions) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  async function get(base: string, path: string, key: string): Promise<{ ok: boolean; status: number; payload: unknown }> {
    try {
      const response = await fetchImpl(base.replace(/\/+$/, "") + path, {
        method: "GET",
        headers: { accept: "application/json", authorization: "Bearer " + key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const payload = await response.json().catch(() => null);
      return { ok: response.ok, status: response.status, payload };
    } catch {
      return { ok: false, status: 0, payload: null };
    }
  }

  return {
    /** Never throws, never includes the key: a settings panel must open even when the gateway is down. */
    async usage(): Promise<AggregateUsageView> {
      const cfg = options.config();
      const account = cfg.mengbotAccount;
      const accountConnected = account?.connected === true;
      if (accountConnected) {
        const url = account?.baseUrl?.trim() || ACCOUNT_GATEWAY;
        const key = typeof account?.token === "string" ? account.token.trim() : "";
        const gateway = hostOf(url);
        const model = account?.defaultModel?.trim() || null;
        // An account that says connected without a token is not a reason to borrow the manual gateway key.
        if (!key) return { ...EMPTY, configured: false, source: "account", gateway, model, failure: "not_configured" };
        if (!isOurGateway(url, env)) return { ...EMPTY, configured: true, source: "account", gateway, model, failure: "not_our_gateway" };
        const entitlements = await get(url, "/entitlements", key);
        if (entitlements.status === 401 || entitlements.status === 403) {
          return { ...EMPTY, configured: true, source: "account", gateway, model, failure: "unauthorized" };
        }
        if (!entitlements.ok) {
          return { ...EMPTY, configured: true, source: "account", gateway, model, failure: entitlements.status === 0 ? "unreachable" : "gateway_error" };
        }
        const view = usageFromEntitlements(entitlements.payload);
        if (view.dreamcoin === null) {
          const balance = await get(url, "/balance", key);
          if (balance.ok && balance.payload && typeof balance.payload === "object") {
            const body = balance.payload as Record<string, unknown>;
            view.dreamcoin = numberOrNull(body.dreamcoin);
            view.cny = numberOrNull(body.equivalent_cny);
          }
        }
        const counts = await get(url, "/usage?by=capability&period=month", key);
        const usageByCapability = counts.ok ? usageCountsOf(counts.payload) : null;
        return { ...view, configured: true, source: "account", gateway, model, failure: null, usageByCapability };
      }
      const url = cfg.openaiCompat?.url?.trim() ?? "";
      const key = cfg.openaiCompat?.key?.trim() ?? "";
      const gateway = url ? hostOf(url) : null;
      const model = cfg.openaiCompat?.model?.trim() ?? null;
      if (!url || !key) return { ...EMPTY, configured: false, source: null, gateway, model, failure: "not_configured" };
      if (!isOurGateway(url, env)) return { ...EMPTY, configured: true, source: "manual", gateway, model, failure: "not_our_gateway" };

      const entitlements = await get(url, "/entitlements", key);
      if (entitlements.status === 401) return { ...EMPTY, configured: true, source: "manual", gateway, model, failure: "unauthorized" };
      if (!entitlements.ok) return { ...EMPTY, configured: true, source: "manual", gateway, model, failure: entitlements.status === 0 ? "unreachable" : "gateway_error" };

      const view = usageFromEntitlements(entitlements.payload);
      // A gateway that reports the plan but not the balance still gets a balance panel: ask the one endpoint for it.
      if (view.dreamcoin === null) {
        const balance = await get(url, "/balance", key);
        if (balance.ok && balance.payload && typeof balance.payload === "object") {
          const body = balance.payload as Record<string, unknown>;
          view.dreamcoin = numberOrNull(body.dreamcoin);
          view.cny = numberOrNull(body.equivalent_cny);
        }
      }
      // 按能力的请求数单独一问：拿不到就不显示那一行，不影响额度本身。
      const counts = await get(url, "/usage?by=capability&period=month", key);
      const usageByCapability = counts.ok ? usageCountsOf(counts.payload) : null;
      return { ...view, configured: true, source: "manual", gateway, model, failure: null, usageByCapability };
    },
  };
}
