// Machine credentials for the pay service's own operations scripts. They are NOT admin sessions: no role, no
// console scope, and only the one route they exist for. Kept in a pure module so the rules can be unit-tested.
//
// Why not check the source address: the container sees the Docker gateway (or the host's nginx) rather than the
// script's 127.0.0.1, so "loopback" cannot be proved from the socket. What can be proved: a request that came
// through Caddy/nginx carries their forwarding headers, while the on-host script calls the published port
// directly. So the token is the credential and "no proxy headers" is the only network claim we make.
import { timingSafeEqual } from "node:crypto";

export interface AlertRequestFacts {
  method: string;
  path: string;
  /** The x-alert-token header, already reduced to a single string. */
  token?: string;
  /** True when any of x-forwarded-for/x-forwarded-proto/x-forwarded-host/x-real-ip/forwarded is present. */
  proxied: boolean;
}

/** Constant-time comparison that treats "not configured" as "never matches". */
export function secretMatches(given: string | undefined, expected: string): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** True only for the reconciliation / restore scripts: POST, the alert route, the dedicated token, no proxy. */
export function alertRequestAllowed(facts: AlertRequestFacts, expected: string): boolean {
  if (!expected) return false;
  if (facts.method.toUpperCase() !== "POST") return false;
  if (facts.path !== "/api/admin/alert") return false;
  if (facts.proxied) return false;
  return secretMatches(facts.token, expected);
}
