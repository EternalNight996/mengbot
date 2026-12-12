// A signed management-console session: the password never travels again after login. The signed body carries the
// admin id and a session version, so a role change, disable or password reset revokes every live session by
// bumping the version in admin_users. Rotating PAY_ADMIN_SECRET ends every session at once.
import { createHmac, timingSafeEqual } from "node:crypto";

/** A session-signing key must be a real secret, not a default or a derived placeholder. */
export const MIN_ADMIN_SECRET_LENGTH = 32;

/** Why PAY_ADMIN_SECRET cannot be used, or null when it can. Failing closed is the whole point of this check. */
export function adminSecretProblem(value: string | undefined | null): string | null {
  const secret = String(value ?? "").trim();
  if (!secret) return "PAY_ADMIN_SECRET is not set; generate one with: openssl rand -base64 48";
  if (secret.length < MIN_ADMIN_SECRET_LENGTH) {
    return "PAY_ADMIN_SECRET is shorter than " + MIN_ADMIN_SECRET_LENGTH + " characters; generate one with: openssl rand -base64 48";
  }
  return null;
}

export interface AdminSession {
  expiresAt: number;
  role: string;
  email: string;
  /** The admin_users row; empty for the env-password emergency super admin. */
  sub: string;
  version: number;
}

function mac(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signSession(expiresAt: number, secret: string, role = "super_admin", email = "", sub = "", version = 0): string {
  const body = Buffer.from(JSON.stringify({ exp: expiresAt, role, email, sub, version })).toString("base64url");
  return body + "." + mac(body, secret);
}

export function verifySession(value: string | undefined, secret: string, now = Date.now()): AdminSession | null {
  if (!value) return null;
  const [body, signature] = value.split(".");
  if (!body || !signature) return null;
  const expected = mac(body, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let parsed: { exp?: unknown; role?: unknown; email?: unknown; sub?: unknown; version?: unknown };
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as typeof parsed;
  } catch {
    return null;
  }
  const expiresAt = Number(parsed.exp);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  return {
    expiresAt,
    role: typeof parsed.role === "string" && parsed.role ? parsed.role : "super_admin",
    email: typeof parsed.email === "string" ? parsed.email : "",
    sub: typeof parsed.sub === "string" ? parsed.sub : "",
    version: Number.isFinite(Number(parsed.version)) ? Number(parsed.version) : 0,
  };
}

export function cookieValue(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}
