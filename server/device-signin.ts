// Client-synchronized sign-in through the unified MengBot account service.
//
// 2026-12-17 cutover: this used to talk to the old Cloud Admin (accounts.mengbot.com.cn) device protocol.
// It now uses the unified apiserver's gateway device grant: POST /api/mb/device/start, the person
// approves the code while signed in to the unified account, and POST /api/mb/device/token yields an
// mb_acct_ account token. The token is used only on this server to confirm the account's id/email and
// is revoked immediately; it never reaches the browser. Only an ordinary local session cookie lands here.
import { randomBytes } from "node:crypto";

import { accountIdentity, allowedScopes, signInEnabled, type SignInAllowList, type SignInFailure } from "./account-signin.ts";
import type { Scope } from "./sessions.ts";

export interface DeviceSignIn {
  enabled(): boolean;
  start(): Promise<{ ok: true; id: string; userCode: string; verificationUri: string; interval: number; expiresAt: number } | SignInFailure>;
  poll(id: string): Promise<{ ok: true; email: string; userId: string; scopes: Scope[]; name?: string; avatarUrl?: string } | { ok: false; pending: true } | SignInFailure>;
}

interface Pending {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresAt: number;
  interval: number;
}

/** The unified account API origin; MB_ACCOUNT_API_BASE (or MB_API_BASE) may point at a staging service. */
const DEFAULT_ACCOUNT_API_BASE = "https://apikey.mengbot.com.cn";
const MAX_PENDING = 200;
const TIMEOUT_MS = 15_000;

function accountApiBase(env: NodeJS.ProcessEnv): string {
  const configured = String(env.MB_ACCOUNT_API_BASE ?? "").trim() || String(env.MB_API_BASE ?? "").trim();
  const raw = (configured || DEFAULT_ACCOUNT_API_BASE).replace(/\/+$/, "");
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) return raw;
    return "";
  } catch {
    return "";
  }
}

/** The browser is sent only to the same HTTPS authority that issued the grant (loopback http for local tests). */
function trustedVerificationUri(value: unknown, base: string): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    const origin = new URL(base);
    if (url.origin !== origin.origin || url.username || url.password || url.hash) return null;
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) return null;
    return url.href;
  } catch {
    return null;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** The account token is a credential: keep it in memory for this one confirmation, then revoke that device grant. */
async function retireAccountToken(token: string, base: string, fetchImpl: typeof fetch): Promise<void> {
  try {
    await fetchImpl(`${base}/api/mb/device/revoke`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // Best effort: the token is discarded either way and was never sent to the browser or written to disk.
  }
}

export function createDeviceSignIn(options: {
  allow: SignInAllowList | (() => SignInAllowList);
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): DeviceSignIn {
  const env = options.env ?? process.env;
  const allow = () => (typeof options.allow === "function" ? options.allow() : options.allow);
  const base = accountApiBase(env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const pending = new Map<string, Pending>();
  const prune = () => {
    const now = Date.now();
    for (const [id, entry] of pending) if (entry.expiresAt <= now) pending.delete(id);
    while (pending.size > MAX_PENDING) {
      const oldest = pending.keys().next().value;
      if (oldest === undefined) break;
      pending.delete(oldest);
    }
  };
  return {
    enabled: () => Boolean(base) && signInEnabled(allow()),
    async start() {
      if (!base) return { ok: false, status: 503, error: "client sign-in is not configured on this server" };
      const response = await fetchImpl(`${base}/api/mb/device/start`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ name: "MengBot Web" }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).catch(() => null);
      const raw = response ? await response.json().catch(() => null) : null;
      const body = record(raw);
      const deviceCode = typeof body?.device_code === "string" ? body.device_code : "";
      const userCode = typeof body?.user_code === "string" ? body.user_code : "";
      const verification = trustedVerificationUri(body?.verification_uri_complete ?? body?.verification_uri, base);
      if (!response || !response.ok || !deviceCode || !userCode || !verification) {
        return { ok: false, status: 502, error: "the account service could not start this sign-in; try again in a moment" };
      }
      prune();
      const id = randomBytes(18).toString("base64url");
      const expiresIn = typeof body?.expires_in === "number" && Number.isSafeInteger(body.expires_in) && body.expires_in > 0 ? body.expires_in : 600;
      const interval = typeof body?.interval === "number" && Number.isSafeInteger(body.interval) && body.interval >= 5 ? body.interval : 5;
      pending.set(id, {
        deviceCode,
        userCode,
        verificationUri: verification,
        expiresAt: Date.now() + expiresIn * 1000,
        interval,
      });
      return { ok: true, id, userCode, verificationUri: verification, interval, expiresAt: Date.now() + expiresIn * 1000 };
    },
    async poll(id) {
      prune();
      const entry = pending.get(id);
      if (!entry) return { ok: false, status: 401, error: "this sign-in expired; start again" };
      if (entry.expiresAt <= Date.now()) {
        pending.delete(id);
        return { ok: false, status: 401, error: "this sign-in expired; start again" };
      }
      const response = await fetchImpl(`${base}/api/mb/device/token`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ device_code: entry.deviceCode }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).catch(() => null);
      const raw = response ? await response.json().catch(() => null) : null;
      const body = record(raw);
      const code = typeof body?.error === "string" ? body.error : typeof body?.code === "string" ? body.code : "";
      if (!response) {
        pending.delete(id);
        return { ok: false, status: 502, error: "the account service could not be reached; try again in a moment" };
      }
      if (response.status === 202 || body?.pending === true || body?.status === "pending" || code === "authorization_pending" || code === "slow_down") {
        if (code === "slow_down") entry.interval = Math.min(60, entry.interval + 5);
        return { ok: false, pending: true };
      }
      const token = typeof body?.token === "string" && body.token.startsWith("mb_acct_") ? body.token : "";
      if (response.ok && body && token) {
        const account = record(body.user) ?? record(body.account) ?? {};
        let userId = typeof account.id === "string" ? account.id : typeof account.id === "number" ? String(account.id) : "";
        let email = typeof account.email === "string" ? account.email : "";
        const name = typeof account.name === "string" ? account.name : undefined;
        const avatarUrl = typeof account.avatarUrl === "string" ? account.avatarUrl : undefined;
        if (!email || !userId) {
          // The token response carries id/email/role; /api/mb/me is the same account's own view when either is absent.
          const meResponse = await fetchImpl(`${base}/api/mb/me`, {
            headers: { authorization: `Bearer ${token}`, accept: "application/json" },
            signal: AbortSignal.timeout(TIMEOUT_MS),
          }).catch(() => null);
          const me = meResponse?.ok ? record(await meResponse.json().catch(() => null)) : null;
          if (me) {
            userId ||= typeof me.id === "string" ? me.id : typeof me.id === "number" ? String(me.id) : "";
            email ||= typeof me.email === "string" ? me.email : "";
          }
        }
        await retireAccountToken(token, base, fetchImpl);
        pending.delete(id);
        if (!userId || !email) return { ok: false, status: 502, error: "the account service answered without an account" };
        const scopes = allowedScopes(email, allow());
        if (!scopes) return { ok: false, status: 403, error: "this account is not on this server's sign-in list; ask the server's owner to add it" };
        return { ok: true, email, userId, scopes, ...accountIdentity({ name, avatarUrl }) };
      }
      pending.delete(id);
      if (code === "access_denied" || code === "denied" || code === "device_revoked" || response.status === 403) {
        return { ok: false, status: 403, error: "the sign-in was refused on the other device" };
      }
      return { ok: false, status: 401, error: "this sign-in expired; start again" };
    },
  };
}
