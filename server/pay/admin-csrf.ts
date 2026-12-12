// CSRF defence for the management console. The session cookie is SameSite=Lax, which does NOT separate sibling
// subdomains (market/prompt/admin are the same site), so a state-changing admin request must prove it came from
// the console's own origin. Non-browser clients (curl, the ops scripts, server-to-server) send neither Origin nor
// Sec-Fetch-Site and are allowed; browsers always send one of them for an unsafe request.
export interface CsrfFacts {
  host?: string;
  forwardedProto?: string;
  origin?: string;
  secFetchSite?: string;
  referer?: string;
}

/** The origin the browser used to reach us (Caddy sets X-Forwarded-Proto). */
export function requestOriginOf(facts: CsrfFacts): string | null {
  const host = String(facts.host ?? "").trim().toLowerCase();
  if (!host) return null;
  const proto = String(facts.forwardedProto ?? "").split(",")[0]?.trim().toLowerCase() === "https" ? "https" : "http";
  return proto + "://" + host;
}

export function adminCsrfAllowed(facts: CsrfFacts): boolean {
  const own = requestOriginOf(facts);
  if (!own) return false;
  const origin = String(facts.origin ?? "").trim().toLowerCase();
  if (origin) return origin === own;
  const site = String(facts.secFetchSite ?? "").trim().toLowerCase();
  if (site && site !== "same-origin" && site !== "none") return false;
  const referer = String(facts.referer ?? "").trim();
  if (referer) {
    try { return new URL(referer).origin.toLowerCase() === own; } catch { return false; }
  }
  // No browser metadata at all: a non-browser caller. The signed HttpOnly cookie is the credential and it is not
  // attached by a cross-site page.
  return true;
}
