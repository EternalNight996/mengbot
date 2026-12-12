export interface EnvironmentDescriptor {
  environmentId: string;
  label: string;
  platform: string;
  version: string;
  capabilities: { remoteSessions: true; selfUpdate: "desktop-managed" | "operator"; emailSignIn?: boolean; passwordSignIn?: boolean; deviceSignIn?: boolean; sharedComputers?: true; cloudHome?: true; cloudTeam?: true };
}

/** A Team Cloud's session: the team and this person's role in it (owner, admin or member). */
export interface TeamSession { id: string; name: string; role: string }

export type SessionState =
  | { kind: "loopback"; trust?: "service" }
  | { kind: "session"; id: string; label: string; email?: string; name?: string; avatarUrl?: string; plan?: { label: string; endsAt?: string; daysLeft?: number; caps?: { bots?: number | null; apps?: number | null; tasks?: number | null; devices?: number | null } }; scopes: string[]; expiresAt: number; cloudGuest?: true; openedThreads?: string[]; reactor?: string; team?: TeamSession }
  | { kind: "unauthenticated"; error: string }
  | { kind: "unreachable"; error: string };

import { cloudAvatarUrl } from "./cloud-avatar";

type SessionProfile = { name?: string; email?: string; avatarUrl?: string };

/** The sidebar's "you". The configured profile is the owner's: an admin (the owner on a My Cloud) keeps it, and a Team
 * Cloud already sends each person their own. Anyone else sees their own email, never the owner's name or picture. */
export function profileForSession(profile: SessionProfile | undefined, sessionState: SessionState | null): SessionProfile | undefined {
  if (!sessionState) return undefined;
  if (sessionState.kind !== "session") return sessionState.kind === "loopback" ? profile : undefined;
  if (sessionState.team || sessionState.scopes.includes("admin")) {
    // The owner's profile may carry no name or picture yet; the signed-in account still names this person.
    if (profile?.email?.trim() || profile?.name?.trim()) return profile;
    const email = sessionState.email?.trim();
    const name = sessionState.name?.trim();
    const picture = sessionState.avatarUrl?.trim();
    if (!email && !name) return profile;
    // The PC's Cloud account draws the same generated picture for an address, so both ends show one identity.
    const avatarUrl = profile?.avatarUrl?.trim() || picture || (email ? cloudAvatarUrl(email) : undefined);
    return { ...profile, ...(email ? { email } : {}), ...(name ? { name } : {}), ...(avatarUrl ? { avatarUrl } : {}) };
  }
  const email = sessionState.email;
  if (!email?.trim()) return undefined;
  return profile?.email?.trim().toLowerCase() === email.trim().toLowerCase() ? profile : { email };
}

export async function readSessionState(fetchImpl: typeof fetch = fetch): Promise<SessionState> {
  let res: Response;
  try {
    res = await fetchImpl("/api/auth/session", { credentials: "same-origin" });
  } catch (error) {
    return { kind: "unreachable", error: error instanceof Error ? error.message : String(error) };
  }
  const body: unknown = await res.json().catch(() => ({}));
  const record = Object(body) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) {
    return { kind: "unauthenticated", error: typeof record.error === "string" ? record.error : `${res.status}` };
  }
  if (!res.ok) return { kind: "unreachable", error: `${res.status} ${res.statusText}` };
  if (record.kind === "session" && typeof record.id === "string") {
    return {
      kind: "session",
      id: record.id,
      label: typeof record.label === "string" ? record.label : "",
      ...(typeof record.email === "string" ? { email: record.email } : {}),
      ...(typeof record.name === "string" ? { name: record.name } : {}),
      ...(typeof record.avatarUrl === "string" ? { avatarUrl: record.avatarUrl } : {}),
      ...(planOf(record.plan) ? { plan: planOf(record.plan)! } : {}),
      scopes: Array.isArray(record.scopes) ? record.scopes.filter((s): s is string => typeof s === "string") : [],
      expiresAt: typeof record.expiresAt === "number" ? record.expiresAt : 0,
      ...(typeof record.reactor === "string" ? { reactor: record.reactor } : {}),
      ...(teamSessionOf(record.team) ? { team: teamSessionOf(record.team)!, openedThreads: Array.isArray(record.openedThreads) ? record.openedThreads.filter((id): id is string => typeof id === "string") : [] } : {}),
      ...(record.cloudGuest === true ? {
        cloudGuest: true as const,
        openedThreads: Array.isArray(record.openedThreads) ? record.openedThreads.filter((id): id is string => typeof id === "string") : [],
      } : {}),
    };
  }
  return record.trust === "service" ? { kind: "loopback", trust: "service" } : { kind: "loopback" };
}

export interface AccountPlanView {
  label: string;
  endsAt?: string;
  daysLeft?: number;
  caps?: { bots?: number | null; apps?: number | null; tasks?: number | null; devices?: number | null };
}

function planOf(value: unknown): AccountPlanView | null {
  const plan = Object(value) as { label?: unknown; endsAt?: unknown; daysLeft?: unknown; caps?: Record<string, unknown> };
  if (typeof plan.label !== "string" || !plan.label.trim()) return null;
  const cap = (input: unknown) => (typeof input === "number" ? input : input === null ? null : undefined);
  const caps = plan.caps && typeof plan.caps === "object"
    ? { bots: cap(plan.caps.bots), apps: cap(plan.caps.apps), tasks: cap(plan.caps.tasks), devices: cap(plan.caps.devices) }
    : undefined;
  const hasCaps = caps && Object.values(caps).some((value) => value !== undefined);
  return {
    label: plan.label.trim(),
    ...(typeof plan.endsAt === "string" && plan.endsAt ? { endsAt: plan.endsAt } : {}),
    ...(typeof plan.daysLeft === "number" && plan.daysLeft > 0 ? { daysLeft: plan.daysLeft } : {}),
    ...(hasCaps ? { caps } : {}),
  };
}

function teamSessionOf(value: unknown): TeamSession | null {
  const team = Object(value) as { id?: unknown; name?: unknown; role?: unknown };
  return typeof team.id === "string" && typeof team.name === "string" && typeof team.role === "string" ? { id: team.id, name: team.name, role: team.role } : null;
}

export const SERVICE_TRUST_REASON = "This server does not treat this computer as its owner. Sign in or pair this browser to continue.";

export function isConnected(state: SessionState | null): boolean {
  return state?.kind === "session" || (state?.kind === "loopback" && state.trust !== "service");
}

export function isOwnerOrAdmin(state: SessionState | null): boolean {
  if (!state) return false;
  return state.kind === "loopback" ? state.trust !== "service" : state.kind === "session" && state.scopes.includes("admin");
}

export function takePairingCodeFromLocation(): string | null {
  const m = /[#&]code=([^&]+)/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    return decodeURIComponent(m[1]);
  } catch {
    // A truncated or malformed escape (a hand-edited or truncated link): treat it as no code rather than white-screen
    // the only way into pairing.
    return null;
  }
}

/** A single-use sign-in credential: taken off the address bar and out of history before anything renders, never shown. */
export function takeBrowserSignInFromLocation(): string | null {
  if (!/[#&]signin=/.test(location.hash)) return null;
  const m = /[#&]signin=(mb_pair_[A-Za-z0-9_-]{43})(?:&|$)/.exec(location.hash);
  history.replaceState(null, "", location.pathname + location.search);
  return m ? m[1] : null;
}

export const BROWSER_SIGN_IN_FAILED = "This sign-in link has expired or was already used. On My Cloud, choose “Use in your browser” again.";

/** Never trusted on its own; the one-time code still goes to the address itself. */
export function takeInvitedEmailFromLocation(): string | null {
  const params = new URLSearchParams(location.search);
  const email = params.get("email")?.trim().toLowerCase() ?? "";
  if (!email) return null;
  params.delete("email");
  const search = params.toString();
  history.replaceState(null, "", location.pathname + (search ? `?${search}` : "") + location.hash);
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}

export function defaultDeviceLabel(userAgent: string = navigator.userAgent): string {
  const browser = /Edg\//.test(userAgent) ? "Edge" : /OPR\//.test(userAgent) ? "Opera" : /Chrome\//.test(userAgent) ? "Chrome" : /Firefox\//.test(userAgent) ? "Firefox" : /Safari\//.test(userAgent) ? "Safari" : "Browser";
  const os = /iPhone/.test(userAgent) ? "iPhone" : /iPad/.test(userAgent) ? "iPad" : /Android/.test(userAgent) ? "Android" : /Mac OS X/.test(userAgent) ? "Mac" : /Windows/.test(userAgent) ? "Windows" : /Linux/.test(userAgent) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** A retry with the same id returns the same session, and nobody who merely shares this address can guess it. */
export function newAttemptId(): string {
  return typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

export async function pairWithCode(
  input: { code: string; label: string; attemptId?: string; browser?: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let res: Response;
  try {
    res = await fetchImpl("/api/auth/pair", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: input.code, label: input.label, cookie: true, attemptId: input.attemptId ?? newAttemptId(), ...(input.browser ? { browser: true } : {}) }),
    });
  } catch (error) {
    return { ok: false, error: `could not reach the server (${error instanceof Error ? error.message : String(error)})` };
  }
  const body: unknown = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true };
  const error = Reflect.get(Object(body), "error");
  return { ok: false, error: typeof error === "string" ? error : `${res.status} ${res.statusText}` };
}

export async function previewBrowserSignIn(credential: string, fetchImpl: typeof fetch = fetch): Promise<{ owner: string } | null> {
  try {
    const res = await fetchImpl("/api/auth/pair", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: credential, browser: true, preview: true }),
    });
    const owner: unknown = Reflect.get(Object(await res.json().catch(() => ({}))), "owner");
    return res.ok && typeof owner === "string" && owner ? { owner } : null;
  } catch {
    return null;
  }
}

export function signInWithBrowserGrant(credential: string, attemptId: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  return pairWithCode({ code: credential, label: defaultDeviceLabel(), attemptId, browser: true }, fetchImpl);
}

export function cloudOwnerOf(session: unknown): string | null {
  const record = Object(session) as { cloudHome?: unknown; owner?: unknown };
  return record.cloudHome === true && typeof record.owner === "string" && record.owner ? record.owner : null;
}

async function postAuth(path: string, body: Record<string, unknown>, fetchImpl: typeof fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  let res: Response;
  try {
    res = await fetchImpl(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch (error) {
    return { ok: false, error: `could not reach the server (${error instanceof Error ? error.message : String(error)})` };
  }
  const parsed: unknown = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true };
  const error = Reflect.get(Object(parsed), "error");
  return { ok: false, error: typeof error === "string" ? error : `${res.status} ${res.statusText}` };
}

export function startEmailSignIn(email: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  return postAuth("/api/auth/email/start", { email }, fetchImpl);
}

export function verifyEmailSignIn(input: { email: string; code: string; label: string }, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  return postAuth("/api/auth/email/verify", { email: input.email, code: input.code, label: input.label }, fetchImpl);
}

export interface DeviceSignInStart {
  id: string;
  userCode: string;
  verificationUri: string;
  interval: number;
  expiresAt: number;
}

function deviceError(error: unknown): string {
  return "could not reach the server (" + (error instanceof Error ? error.message : String(error)) + ")";
}

/** Client-synchronized sign-in, step 1: the server asks the Cloud Admin for a code the person approves on a client
 * that is already signed in. Step 2 (pollDeviceSignIn) repeats until the approval lands. */
export async function startDeviceSignIn(fetchImpl: typeof fetch = fetch): Promise<{ ok: true; device: DeviceSignInStart } | { ok: false; error: string }> {
  try {
    const res = await fetchImpl("/api/auth/device/start", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const body: unknown = await res.json().catch(() => ({}));
    const record = Object(body) as Partial<DeviceSignInStart> & { error?: unknown };
    if (res.ok && typeof record.id === "string" && typeof record.userCode === "string" && typeof record.verificationUri === "string") {
      return {
        ok: true,
        device: {
          id: record.id,
          userCode: record.userCode,
          verificationUri: record.verificationUri,
          interval: typeof record.interval === "number" ? record.interval : 5,
          expiresAt: typeof record.expiresAt === "number" ? record.expiresAt : Date.now() + 600_000,
        },
      };
    }
    return { ok: false, error: typeof record.error === "string" ? record.error : String(res.status) + " " + res.statusText };
  } catch (error) {
    return { ok: false, error: deviceError(error) };
  }
}

export async function pollDeviceSignIn(id: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { pending: true } | { ok: false; error: string }> {
  try {
    const res = await fetchImpl("/api/auth/device/poll", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (res.status === 202) return { pending: true };
    if (res.ok) return { ok: true };
    const body: unknown = await res.json().catch(() => ({}));
    const error = Reflect.get(Object(body), "error");
    return { ok: false, error: typeof error === "string" ? error : String(res.status) + " " + res.statusText };
  } catch (error) {
    return { ok: false, error: deviceError(error) };
  }
}

/** A new account at the account service; the server signs this browser in once it exists and is allowed. */
export function registerAccount(input: { email: string; code: string; password: string; name?: string }, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  return postAuth("/api/auth/account/register", input, fetchImpl);
}

/** Forgotten password: an email code plus a new password, exchanged by the server with the account service. */
export function resetAccountPassword(input: { email: string; code: string; password: string }, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  return postAuth("/api/auth/account/reset", input, fetchImpl);
}

/** The account's own email + password, proved by the site's account service; the server then issues this browser a session. */
export function signInWithPassword(input: { email: string; password: string; label: string }, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  return postAuth("/api/auth/account/login", { email: input.email, password: input.password, label: input.label }, fetchImpl);
}

export function reasonWorthShowing(reason: string | undefined): string | null {
  if (!reason) return null;
  if (/through a proxy|loopback host required|cross-origin request|^40[13]$|not signed in|session has expired|pair this device again/i.test(reason)) return null;
  return reason;
}
