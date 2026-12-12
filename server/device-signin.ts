// Client-synchronized sign-in: the browser asks the Cloud Admin for a device code, a person who is already signed in
// (the desktop app's browser session, or the app itself) approves it at the verification page, and this server trades
// the device code for the Cloud token server-side. The token never reaches the browser; only a local session does.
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

const DEFAULT_ADMIN = "https://cloud.mengbot.com.cn";
const MAX_PENDING = 200;

function adminBase(env: NodeJS.ProcessEnv): string {
  const raw = String(env.MB_CLOUD_ADMIN_URL ?? DEFAULT_ADMIN).trim().replace(/\/+$/, "");
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.hostname === "127.0.0.1" || url.hostname === "localhost" ? raw : "";
  } catch {
    return "";
  }
}

export function createDeviceSignIn(options: {
  allow: SignInAllowList | (() => SignInAllowList);
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): DeviceSignIn {
  const env = options.env ?? process.env;
  const allow = () => (typeof options.allow === "function" ? options.allow() : options.allow);
  const base = adminBase(env);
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
      const response = await fetchImpl(`${base}/api/cloud/desktop/authorize`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ deviceName: "MengBot Web", platform: "win32", appVersion: "0.1.290" }),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      const raw: unknown = response ? await response.json().catch(() => null) : null;
      const body = raw && typeof raw === "object"
        ? raw as { deviceCode?: string; userCode?: string; verificationUriComplete?: string; expiresIn?: number; interval?: number }
        : null;
      if (!response || !response.ok || typeof body?.deviceCode !== "string" || typeof body?.userCode !== "string" || typeof body?.verificationUriComplete !== "string") {
        return { ok: false, status: 502, error: "the account service could not start this sign-in; try again in a moment" };
      }
      prune();
      const id = randomBytes(18).toString("base64url");
      const expiresIn = typeof body.expiresIn === "number" && Number.isSafeInteger(body.expiresIn) && body.expiresIn > 0 ? body.expiresIn : 600;
      const interval = typeof body.interval === "number" && Number.isSafeInteger(body.interval) && body.interval >= 5 ? body.interval : 5;
      pending.set(id, {
        deviceCode: body.deviceCode,
        userCode: body.userCode,
        verificationUri: body.verificationUriComplete,
        expiresAt: Date.now() + expiresIn * 1000,
        interval,
      });
      return { ok: true, id, userCode: body.userCode, verificationUri: body.verificationUriComplete, interval, expiresAt: Date.now() + expiresIn * 1000 };
    },
    async poll(id) {
      prune();
      const entry = pending.get(id);
      if (!entry) return { ok: false, status: 401, error: "this sign-in expired; start again" };
      if (entry.expiresAt <= Date.now()) {
        pending.delete(id);
        return { ok: false, status: 401, error: "this sign-in expired; start again" };
      }
      const response = await fetchImpl(`${base}/api/cloud/desktop/token`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ deviceCode: entry.deviceCode }),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      const raw: unknown = response ? await response.json().catch(() => null) : null;
      const body = raw && typeof raw === "object" ? raw as { account?: { email?: string; id?: string; name?: unknown; avatarUrl?: unknown }; error?: string } : null;
      if (response?.ok && body) {
        const account = body.account;
        if (typeof account?.email !== "string" || typeof account?.id !== "string") {
          pending.delete(id);
          return { ok: false, status: 502, error: "the account service answered without an account" };
        }
        const scopes = allowedScopes(account.email, allow());
        if (!scopes) {
          pending.delete(id);
          return { ok: false, status: 403, error: "this account is not on this server's sign-in list; ask the server's owner to add it" };
        }
        pending.delete(id);
        return { ok: true, email: account.email, userId: account.id, scopes, ...accountIdentity(account) };
      }
      const code = typeof body?.error === "string" ? body.error : "";
      if (code === "authorization_pending" || response?.status === 428) return { ok: false, pending: true };
      if (code === "slow_down") {
        entry.interval = Math.min(60, entry.interval + 5);
        return { ok: false, pending: true };
      }
      pending.delete(id);
      if (code === "access_denied") return { ok: false, status: 403, error: "the sign-in was refused on the other device" };
      return { ok: false, status: 401, error: "this sign-in expired; start again" };
    },
  };
}
