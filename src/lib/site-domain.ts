/**
 * Which MengBot site domain the app talks to.
 *
 * The official site is `mengbot.com.cn`; `mengbot.com.cn` is the stand-by that
 * keeps working while the official domain is unavailable (for example during
 * ICP filing). Settings → Experimental features lets a person switch between
 * the presets or type their own root domain, and every site address below is
 * derived from the value in use — one switch repoints Cloud, Docs and the rest.
 */

/** The presets offered in Settings → Experimental features, in display order. */
export const SITE_PRESETS = [
  // The live site first. mengbot.vip used to be the stand-by while .com.cn had no
  // A record; that zone no longer resolves at all, so the registered, reserved
  // root mengbot.com is the stand-by (it has no A record today: the failover code
  // treats "answers nothing" as a normal state and never invents a domain).
  { id: "official", domain: "mengbot.com.cn" },
  { id: "backup", domain: "mengbot.com" },
] as const;

export type SitePresetId = (typeof SITE_PRESETS)[number]["id"];

/** The site the client ships pointing at: the one that answers today. */
export const DEFAULT_SITE_DOMAIN = SITE_PRESETS[0].domain;

/** Where the person's chosen domain is kept: this window only, like other local UI preferences. */
const STORAGE_KEY = "mengbot.siteDomain";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * What a root domain must look like: a bare host such as `mengbot.com.cn`.
 * Accepts a pasted URL and keeps only its host, drops a leading subdomain when
 * the person pastes one (`cloud.mengbot.com.cn` → `mengbot.com.cn`), and returns
 * null for anything unusable.
 */
export function normalizeSiteDomain(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let text = value.trim().toLowerCase();
  if (!text || text.length > 253) return null;
  text = text.replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9.-]+$/.test(text) || !text.includes(".")) return null;
  if (text.startsWith(".") || text.endsWith(".") || text.includes("..")) return null;
  // A pasted service host (cloud./docs./…) means the root domain behind it.
  const parts = text.split(".");
  const known = ["cloud", "docs", "market", "accounts", "admin", "pay", "prompt", "device", "mem", "teams", "analytics", "api"];
  if (parts.length > 2 && known.includes(parts[0])) text = parts.slice(1).join(".");
  return text;
}

/**
 * Tell the main process the choice, so the updater, the Cloud account client
 * and the companion control plane follow it too. Absent in a browser tab.
 */
function mirrorToMain(domain: string): void {
  try {
    void window.ogb?.siteDomain?.set(domain);
  } catch {
    // No bridge (a plain browser tab, or a test): the renderer keeps its own copy.
  }
}

/** The domain in use: the default, or the one the person picked. */
export function readSiteDomain(): string {
  return normalizeSiteDomain(storage()?.getItem(STORAGE_KEY)) ?? DEFAULT_SITE_DOMAIN;
}

/** Point the app at another domain, or with null back at the default. */
export function writeSiteDomain(value: string | null): void {
  const store = storage();
  if (!store) return;
  const next = value === null ? null : normalizeSiteDomain(value);
  if (next === null || next === DEFAULT_SITE_DOMAIN) store.removeItem(STORAGE_KEY);
  else store.setItem(STORAGE_KEY, next);
  mirrorToMain(next ?? DEFAULT_SITE_DOMAIN);
}

/** The preset id matching the domain in use, or null when it is a custom one. */
export function readSitePreset(): SitePresetId | null {
  const domain = readSiteDomain();
  return SITE_PRESETS.find((preset) => preset.domain === domain)?.id ?? null;
}

/** `siteUrl("cloud")` → `https://cloud.<domain in use>`. */
export function siteUrl(subdomain: string, path = ""): string {
  const host = subdomain ? `${subdomain}.${readSiteDomain()}` : readSiteDomain();
  return `https://${host}${path ? (path.startsWith("/") ? path : `/${path}`) : ""}`;
}

/** A path on the site domain itself, e.g. `siteRoot("/legal")`. */
export function siteRoot(path = ""): string {
  return siteUrl("", path);
}

/** How long a probe may take before the domain counts as unreachable. */
const PROBE_TIMEOUT_MS = 4000;

/** Where the app remembers that the official domain failed, so it can prefer the stand-by next launch. */
const FAILOVER_KEY = "mengbot.siteDomainFailover";

/**
 * Is a domain answering? Asks the Cloud health endpoint of that domain. The
 * probe is `no-cors`: a cross-origin read is refused, but a completed request
 * still proves the host is up, which is all the switch needs.
 */
export async function probeSiteDomain(domain: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  if (typeof fetch !== "function") return true;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    await fetch(`https://cloud.${domain}/api/health`, {
      mode: "no-cors",
      cache: "no-store",
      signal: controller?.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/** The stand-by domains, in the order a switch tries them: presets first, the official one last. */
function fallbackOrder(current: string): string[] {
  return SITE_PRESETS.map((preset) => preset.domain).filter((domain) => domain !== current);
}

/**
 * The domain the app should use right now.
 *
 * A person's explicit choice wins and is never overridden. Otherwise the
 * official domain is probed, and when it does not answer the first stand-by
 * that does is used and remembered, so later launches skip the dead one. When
 * nothing answers the official domain stays — the app keeps its shipped
 * behaviour instead of pointing at a domain that was never reachable.
 */
export async function resolveReachableDomain(): Promise<{ domain: string; switched: boolean }> {
  const chosen = storage()?.getItem(STORAGE_KEY);
  const current = normalizeSiteDomain(chosen) ?? DEFAULT_SITE_DOMAIN;
  // An explicit choice is respected: the person asked for this domain.
  if (chosen && normalizeSiteDomain(chosen) === current) return { domain: current, switched: false };
  if (await probeSiteDomain(current)) {
    storage()?.removeItem(FAILOVER_KEY);
    return { domain: current, switched: false };
  }
  for (const candidate of fallbackOrder(current)) {
    if (await probeSiteDomain(candidate)) {
      storage()?.setItem(FAILOVER_KEY, candidate);
      writeSiteDomain(candidate);
      return { domain: candidate, switched: true };
    }
  }
  return { domain: current, switched: false };
}

/** The domain the last automatic switch landed on, or null when none happened. */
export function readFailoverDomain(): string | null {
  return normalizeSiteDomain(storage()?.getItem(FAILOVER_KEY));
}

/** Forget an automatic switch, so the next launch tries the official domain again. */
export function clearFailover(): void {
  const store = storage();
  if (!store) return;
  store.removeItem(FAILOVER_KEY);
  store.removeItem(STORAGE_KEY);
  mirrorToMain(DEFAULT_SITE_DOMAIN);
}

/**
 * Point an address at the domain in use, keeping its subdomain and path.
 *
 * The market's catalog stores absolute install links written when it was built.
 * Those links must follow the domain the person chose — otherwise switching the
 * domain leaves every "one-click install" pointing at the old host. Anything
 * that is not a mengbot.<tld> address is returned untouched.
 */
export function withSiteHost(value: string): string {
  if (!value) return value;
  const match = /^https?:\/\/([a-z0-9-]+)\.mengbot\.(?:com\.cn|com)(\/.*)?$/i.exec(value);
  if (!match) return value;
  const path = match[2] ?? "";
  // Files are deployment artifacts, not site entrances: they exist only on the host that actually serves them.
  // Rewriting `.../files/...` to whatever domain the person picked turns every install link into a 404 the moment
  // they switch to a domain that has no A record yet (mengbot.com.cn while its filing is in progress).
  if (path.startsWith("/files/")) return value;
  return siteUrl(match[1], match[2] ?? "");
}
