// Email sign-in through the MengBot control plane: the code exchange is server-side, so a browser only talks to this
// server, and a server with an empty allow-list does not expose the routes. The result is an ordinary local session.
import { resolveCompanionControlPlaneURL } from "../electron/companion-account-service.mjs";
import { ControlPlaneError, createControlPlaneClient, normalizeAccountEmail, type ControlPlaneClient } from "../shared/runtime/control-plane-client.mjs";
import type { Scope } from "./sessions.ts";

/** Who may sign in. `a@b.com` is that address; `@b.com` is everyone at b.com. */
export interface SignInAllowList {
  admins: string[];
  members: string[];
}

/** Commas, spaces or newlines between entries; case does not matter. */
export function parseAllowList(value: string | undefined | null): string[] {
  return (value ?? "")
    .split(/[,\s]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function allowedScopes(rawEmail: string, list: SignInAllowList): Scope[] | null {
  const email = rawEmail.trim().toLowerCase();
  if (!email.includes("@")) return null;
  const matches = (entry: string) => (entry.startsWith("@") ? email.endsWith(entry) && email.length > entry.length : entry === email);
  // An operator can deliberately open a throwaway instance with "*"; the account service still verifies the person.
  if (list.admins.includes("*")) return ["admin", "client"];
  if (list.admins.some(matches)) return ["admin", "client"];
  if (list.members.some(matches)) return ["client"];
  return null;
}

export function signInEnabled(list: SignInAllowList): boolean {
  return list.admins.length + list.members.length > 0;
}

export type SignInFailure = { ok: false; status: number; error: string };

/** Display-only: what the account service said the plan was when this person signed in. */
export interface AccountPlan {
  label: string;
  endsAt?: string;
  daysLeft?: number;
  caps?: { bots?: number | null; apps?: number | null; tasks?: number | null; devices?: number | null };
}

export interface EmailSignIn {
  enabled(): boolean;
  start(email: string): Promise<{ ok: true } | SignInFailure>;
  verify(email: string, code: string): Promise<{ ok: true; email: string; userId: string; scopes: Scope[]; name?: string; avatarUrl?: string; plan?: AccountPlan } | SignInFailure>;
  /** Present only when the account service proves a password (the site's own login). */
  password?(email: string, password: string): Promise<{ ok: true; email: string; userId: string; scopes: Scope[]; name?: string; avatarUrl?: string; plan?: AccountPlan } | SignInFailure>;
  /** Forgotten password: the same email code that signs in, plus a new password. Present with the account service. */
  reset?(email: string, code: string, password: string): Promise<{ ok: true } | SignInFailure>;
  /** A new account at the account service, proved by an emailed code; signs in at once when allowed. */
  register?(email: string, code: string, password: string, name?: string): Promise<{ ok: true; email: string; userId: string; scopes: Scope[]; name?: string; avatarUrl?: string; plan?: AccountPlan } | SignInFailure>;
}

const NOT_WELCOME: SignInFailure = { ok: false, status: 403, error: "this email is not on this server's sign-in list; ask the server's owner to add it" };

/** The site's own account API (pay.mengbot.com.cn) also issues email codes; this is the account a person already
 * has, rather than the control plane's deployment. Same code, same allow-list gate, same local session. */
async function postAccountJson(base: string, path: string, body: unknown, fetchImpl: typeof fetch): Promise<{ status: number; body: any }> {
  const response = await fetchImpl(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const parsed = await response.json().catch(() => null);
  return { status: response.status, body: parsed };
}

/** A display-only snapshot of the account's plan, fetched once at sign-in; the token is never kept. */
async function accountPlan(base: string, token: unknown, fetchImpl: typeof fetch): Promise<AccountPlan | undefined> {
  if (typeof token !== "string" || !token) return undefined;
  try {
    const response = await fetchImpl(base + "/api/auth/plan", {
      headers: { authorization: "Bearer " + token, accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return undefined;
    const body: unknown = await response.json().catch(() => null);
    const record = Object(body) as {
      subscription?: { name?: unknown; activeUntil?: unknown; daysLeft?: unknown };
      plan?: { label?: unknown };
      caps?: { bots?: unknown; apps?: unknown; tasks?: unknown; devices?: unknown };
    };
    const label = typeof record.subscription?.name === "string" ? record.subscription.name : typeof record.plan?.label === "string" ? record.plan.label : "";
    const endsAt = typeof record.subscription?.activeUntil === "string" ? record.subscription.activeUntil : "";
    const daysLeft = typeof record.subscription?.daysLeft === "number" ? record.subscription.daysLeft : undefined;
    const cap = (value: unknown) => (typeof value === "number" ? value : value === null ? null : undefined);
    const caps = { bots: cap(record.caps?.bots), apps: cap(record.caps?.apps), tasks: cap(record.caps?.tasks), devices: cap(record.caps?.devices) };
    const hasCaps = Object.values(caps).some((value) => value !== undefined);
    if (!label && !endsAt && !hasCaps) return undefined;
    return {
      label: (label || "Free").slice(0, 80),
      ...(endsAt ? { endsAt: endsAt.slice(0, 40) } : {}),
      ...(daysLeft ? { daysLeft } : {}),
      ...(hasCaps ? { caps } : {}),
    };
  } catch {
    return undefined;
  }
}

/** The account service's display name and picture, when it includes them. */
export function accountIdentity(account: { name?: unknown; avatarUrl?: unknown } | null | undefined): { name?: string; avatarUrl?: string } {
  const name = typeof account?.name === "string" && account.name.trim() ? account.name.trim().slice(0, 120) : undefined;
  const avatarUrl = typeof account?.avatarUrl === "string" && /^https?:\/\//i.test(account.avatarUrl) ? account.avatarUrl.slice(0, 2048) : undefined;
  return { ...(name ? { name } : {}), ...(avatarUrl ? { avatarUrl } : {}) };
}

function accountFailure(status: number, body: any): SignInFailure {
  const message = typeof body?.error === "string" ? body.error : "";
  if (status === 429) return { ok: false, status: 429, error: message || "too many attempts; wait a minute and request a new code" };
  if (status === 400 || status === 401 || status === 403) {
    return { ok: false, status: 401, error: message || "that code is wrong or has expired; request a new one" };
  }
  if (status === 404) return { ok: false, status: 404, error: "this account service does not offer email sign-in" };
  return { ok: false, status: 502, error: message || "the account service could not be reached; try again in a moment" };
}

export function createEmailSignIn(options: {
  allow: SignInAllowList | (() => SignInAllowList);
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  client?: ControlPlaneClient;
  /** e.g. https://pay.mengbot.com.cn: the site account API's /api/auth/email/* endpoints. */
  accountBase?: string;
}): EmailSignIn {
  const env = options.env ?? process.env;
  const allow = () => (typeof options.allow === "function" ? options.allow() : options.allow);
  const fetchImpl = options.fetchImpl ?? fetch;
  const accountBase = (() => {
    const raw = String(options.accountBase ?? "").trim().replace(/\/+$/, "");
    if (!raw) return "";
    try {
      const url = new URL(raw);
      return url.protocol === "https:" || url.hostname === "127.0.0.1" || url.hostname === "localhost" ? raw : "";
    } catch {
      return "";
    }
  })();
  if (accountBase) {
    return {
      enabled: () => signInEnabled(allow()),
      async start(rawEmail) {
        const email = normalizeAccountEmail(rawEmail);
        if (!email) return { ok: false, status: 400, error: "enter a valid email address" };
        if (!allowedScopes(email, allow())) return NOT_WELCOME;
        try {
          const { status, body } = await postAccountJson(accountBase, "/api/auth/email/start", { email }, fetchImpl);
          return status === 200 ? { ok: true } : accountFailure(status, body);
        } catch (error) {
          return unavailable(error);
        }
      },
      async verify(rawEmail, code) {
        const email = normalizeAccountEmail(rawEmail);
        if (!email || !allowedScopes(email, allow())) return NOT_WELCOME;
        try {
          const { status, body } = await postAccountJson(accountBase, "/api/auth/email/verify", { email, code }, fetchImpl);
          if (status !== 200) return accountFailure(status, body);
          const account = body?.user;
          if (typeof account?.email !== "string" || typeof account?.id !== "string") {
            return { ok: false, status: 502, error: "the account service answered without an account" };
          }
          const scopes = allowedScopes(account.email, allow());
          if (!scopes) return NOT_WELCOME;
          const plan = await accountPlan(accountBase, body?.token, fetchImpl);
          return { ok: true, email: account.email, userId: account.id, scopes, ...accountIdentity(account), ...(plan ? { plan } : {}) };
        } catch (error) {
          return unavailable(error);
        }
      },
      async register(rawEmail, code, password, name) {
        const email = normalizeAccountEmail(rawEmail);
        if (!email) return { ok: false, status: 400, error: "enter a valid email address" };
        if (password.length < 8) return { ok: false, status: 400, error: "the password needs at least 8 characters" };
        try {
          const { status, body } = await postAccountJson(accountBase, "/api/auth/register", {
            email,
            password,
            code,
            name: name?.trim() || email.split("@")[0],
          }, fetchImpl);
          if (status === 200) {
            const account = body?.user;
            if (typeof account?.email !== "string" || typeof account?.id !== "string") {
              return { ok: false, status: 502, error: "the account service answered without an account" };
            }
            const scopes = allowedScopes(account.email, allow());
            if (!scopes) return NOT_WELCOME;
            const plan = await accountPlan(accountBase, body?.token, fetchImpl);
            return { ok: true, email: account.email, userId: account.id, scopes, ...accountIdentity(account), ...(plan ? { plan } : {}) };
          }
          const message = typeof body?.error === "string" ? body.error : "";
          if (status === 409) return { ok: false, status: 409, error: message || "this email is already registered; sign in instead" };
          if (status === 429) return { ok: false, status: 429, error: message || "too many attempts; wait a minute" };
          if (status === 400 || status === 401 || status === 403) return { ok: false, status, error: message || "could not create the account" };
          return { ok: false, status: 502, error: message || "the account service could not be reached; try again in a moment" };
        } catch (error) {
          return unavailable(error);
        }
      },
      async reset(rawEmail, code, password) {
        const email = normalizeAccountEmail(rawEmail);
        if (!email) return { ok: false, status: 400, error: "enter a valid email address" };
        if (password.length < 8) return { ok: false, status: 400, error: "the new password needs at least 8 characters" };
        try {
          const { status, body } = await postAccountJson(accountBase, "/api/auth/password/reset", { email, code, password }, fetchImpl);
          if (status === 200) return { ok: true };
          const message = typeof body?.error === "string" ? body.error : "";
          if (status === 429) return { ok: false, status: 429, error: message || "too many attempts; wait a minute" };
          if (status === 400 || status === 404) return { ok: false, status, error: message || "the code is wrong or has expired; request a new one" };
          return { ok: false, status: 502, error: message || "the account service could not be reached; try again in a moment" };
        } catch (error) {
          return unavailable(error);
        }
      },
      async password(rawEmail, password) {
        const email = normalizeAccountEmail(rawEmail);
        if (!email || !password) return { ok: false, status: 400, error: "enter your email and password" };
        if (!allowedScopes(email, allow())) return NOT_WELCOME;
        try {
          const { status, body } = await postAccountJson(accountBase, "/api/auth/login", { email, password }, fetchImpl);
          if (status === 200) {
            const account = body?.user;
            if (typeof account?.email !== "string" || typeof account?.id !== "string") {
              return { ok: false, status: 502, error: "the account service answered without an account" };
            }
            const scopes = allowedScopes(account.email, allow());
            if (!scopes) return NOT_WELCOME;
            const plan = await accountPlan(accountBase, body?.token, fetchImpl);
            return { ok: true, email: account.email, userId: account.id, scopes, ...accountIdentity(account), ...(plan ? { plan } : {}) };
          }
          const message = typeof body?.error === "string" ? body.error : "";
          if (status === 429) return { ok: false, status: 429, error: message || "too many attempts; wait a minute" };
          if (status === 400 || status === 401 || status === 403) {
            return { ok: false, status: 401, error: message || "wrong email or password" };
          }
          return { ok: false, status: 502, error: message || "the account service could not be reached; try again in a moment" };
        } catch (error) {
          return unavailable(error);
        }
      },
    };
  }
  let client: ControlPlaneClient | null = options.client ?? null;
  const controlPlane = (): ControlPlaneClient => {
    if (client) return client;
    const url = resolveCompanionControlPlaneURL({ isPackaged: true, environment: env });
    if (!url) throw new Error("MB_CONTROL_PLANE_URL is set but is not an https address");
    client = createControlPlaneClient({ baseURL: url, fetchImpl: options.fetchImpl });
    return client;
  };
  return {
    enabled: () => signInEnabled(allow()),
    async start(rawEmail) {
      const email = normalizeAccountEmail(rawEmail);
      if (!email) return { ok: false, status: 400, error: "enter a valid email address" };
      if (!allowedScopes(email, allow())) return NOT_WELCOME;
      try {
        await controlPlane().requestOTP(email);
      } catch (error) {
        return unavailable(error);
      }
      return { ok: true };
    },
    async verify(rawEmail, code) {
      const email = normalizeAccountEmail(rawEmail);
      if (!email || !allowedScopes(email, allow())) return NOT_WELCOME;
      let verified: { accountToken: string; user: { id: string; email: string } };
      try {
        verified = await controlPlane().verifyOTP(email, code);
      } catch (error) {
        // The client refuses a malformed code before any request (status 0);
        // the control plane's own "invalid_otp" is a wrong or expired code.
        if (error instanceof ControlPlaneError && error.code === "invalid_otp" && !error.status) {
          return { ok: false, status: 400, error: "enter the 8-digit code from the email" };
        }
        if (error instanceof ControlPlaneError && error.status === 429) {
          return { ok: false, status: 429, error: "too many attempts; wait a minute and request a new code" };
        }
        if (error instanceof ControlPlaneError && (error.status === 400 || error.status === 401 || error.status === 403)) {
          return { ok: false, status: 401, error: "that code is wrong or has expired; request a new one" };
        }
        return unavailable(error);
      }
      void controlPlane()
        .signOut(verified.accountToken)
        .catch(() => undefined);
      const scopes = allowedScopes(verified.user.email, allow());
      if (!scopes) return NOT_WELCOME;
      return { ok: true, email: verified.user.email, userId: verified.user.id, scopes };
    },
  };
}

function unavailable(error: unknown): SignInFailure {
  const detail = error instanceof ControlPlaneError ? `${error.code}${error.status ? ` (${error.status})` : ""}` : error instanceof Error ? error.message : String(error);
  return { ok: false, status: 502, error: `the sign-in service could not be reached (${detail}); try again in a moment` };
}
