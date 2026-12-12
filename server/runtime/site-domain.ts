/**
 * The one place the server reads the MengBot site domain from.
 *
 * Every address the server hands out — the OIDC issuer, the market, the pay
 * pages, the cloud inbox — derives from `MB_SITE_DOMAIN`. Deploying to another
 * domain is then one environment variable instead of a find-and-replace across
 * sixty files.
 *
 * `mengbot.com.cn` is the default because `mengbot.com.cn` has no A record while
 * its ICP filing is in progress. Set `MB_SITE_DOMAIN=mengbot.com.cn` to switch
 * back the day that changes.
 */

/** The domain the server points every site address at. */
export const DEFAULT_SITE_DOMAIN = "mengbot.com.cn";

/** A bare host such as `mengbot.com.cn`; the proxy can put subdomains in front of it. */
export function siteDomain(env: NodeJS.ProcessEnv = process.env): string {
  const raw = String(env.MB_SITE_DOMAIN ?? "").trim().toLowerCase();
  if (!raw) return DEFAULT_SITE_DOMAIN;
  const text = raw.replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9.-]+$/.test(text) || !text.includes(".")) return DEFAULT_SITE_DOMAIN;
  if (text.startsWith(".") || text.endsWith(".") || text.includes("..")) return DEFAULT_SITE_DOMAIN;
  const parts = text.split(".");
  const known = ["cloud", "docs", "market", "accounts", "admin", "pay", "prompt", "device", "mem", "teams", "analytics", "api"];
  return parts.length > 2 && known.includes(parts[0]) ? parts.slice(1).join(".") : text;
}

/** `siteUrl("cloud")` → `https://cloud.<domain>`. An explicit env override still wins. */
export function siteUrl(subdomain: string, path = "", env: NodeJS.ProcessEnv = process.env): string {
  const explicit = String(env[`MB_${(subdomain || "root").toUpperCase().replace(/-/g, "_")}_ORIGIN`] ?? "").trim();
  const base = explicit
    ? explicit.replace(/\/+$/, "")
    : `https://${subdomain ? `${subdomain}.` : ""}${siteDomain(env)}`;
  return `${base}${path ? (path.startsWith("/") ? path : `/${path}`) : ""}`;
}

/** A path on the site domain itself, e.g. `siteRoot("/download")`. */
export function siteRoot(path = "", env: NodeJS.ProcessEnv = process.env): string {
  return siteUrl("", path, env);
}

/** The cookie domain that lets subdomains share a session. */
export function siteCookieDomain(env: NodeJS.ProcessEnv = process.env): string {
  return "." + siteDomain(env);
}
