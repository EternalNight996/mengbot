// Which site domain the main process talks to.
//
// This module must never import Electron: the server bundle reaches it through
// electron/companion-account-service.mjs, and importing "electron" there pulls
// the whole package into dist-server (which then trips Node's
// ERR_AMBIGUOUS_MODULE_SYNTAX). The userData directory is handed in instead.
//
// The renderer owns the choice (Settings → Experimental features) and mirrors it
// here through the "site-domain:set" channel, so the updater, the Cloud account
// client and the companion control plane all follow one value instead of each
// hard-coding an address. The file lives in userData so a choice survives a
// restart and is readable before any window exists.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The presets the renderer offers, in display order. */
export const SITE_PRESETS = [
  // The live site first: mengbot.com.cn has no A record while its ICP filing is
  // in progress, so defaulting to it would hand every person a dead address.
  { id: "backup", domain: "mengbot.com.cn" },
  { id: "official", domain: "mengbot.com.cn" },
];

/** The site the client ships pointing at. */
export const DEFAULT_SITE_DOMAIN = SITE_PRESETS[0].domain;

/** The update feed host is the one place that cannot follow a dead official domain. */
export const UPDATE_FEED_DOMAIN = "mengbot.com.cn";

/** The directory the mirror lives in; empty until the main entry hands one over. */
let userDataDir = "";

/** Called once by the main entry, before anything reads the mirror. */
export function configureUserDataDir(dir) {
  userDataDir = typeof dir === "string" ? dir : "";
}

function settingsFile() {
  return userDataDir ? join(userDataDir, "site-domain.json") : "";
}

/** A bare host such as `mengbot.com.cn`; null for anything unusable. */
export function normalizeSiteDomain(value) {
  if (typeof value !== "string") return null;
  let text = value.trim().toLowerCase();
  if (!text || text.length > 253) return null;
  text = text.replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9.-]+$/.test(text) || !text.includes(".")) return null;
  if (text.startsWith(".") || text.endsWith(".") || text.includes("..")) return null;
  const parts = text.split(".");
  const known = ["cloud", "docs", "market", "accounts", "admin", "pay", "prompt", "device", "mem", "teams", "analytics", "api"];
  if (parts.length > 2 && known.includes(parts[0])) text = parts.slice(1).join(".");
  return text;
}

/** The domain in use: the mirrored choice, or the shipped default. */
export function readSiteDomain() {
  const file = settingsFile();
  if (!file) return DEFAULT_SITE_DOMAIN;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    return normalizeSiteDomain(raw?.domain) ?? DEFAULT_SITE_DOMAIN;
  } catch {
    return DEFAULT_SITE_DOMAIN;
  }
}

/** Mirror the renderer's choice. An unusable value clears the file (back to the default). */
export function writeSiteDomain(value) {
  const next = normalizeSiteDomain(value);
  const file = settingsFile();
  if (!file) return next ?? DEFAULT_SITE_DOMAIN;
  try {
    if (next === null || next === DEFAULT_SITE_DOMAIN) {
      if (existsSync(file)) writeFileSync(file, JSON.stringify({ domain: DEFAULT_SITE_DOMAIN }), "utf8");
      return readSiteDomain();
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ domain: next }), "utf8");
  } catch {
    // A disk that cannot take the mirror must not break the app: the default applies.
  }
  return readSiteDomain();
}

/** `siteUrl("cloud")` → `https://cloud.<domain in use>`. */
export function siteUrl(subdomain, path = "") {
  const host = subdomain ? `${subdomain}.${readSiteDomain()}` : readSiteDomain();
  return `https://${host}${path ? (path.startsWith("/") ? path : `/${path}`) : ""}`;
}

/** A path on the site domain itself, e.g. `siteRoot("/download")`. */
export function siteRoot(path = "") {
  return siteUrl("", path);
}

/** The update feed: always the reachable domain, overridable for a mirror. */
export function updateFeedUrl() {
  const configured = process.env.MB_UPDATE_URL;
  if (configured) return configured;
  return `https://market.${UPDATE_FEED_DOMAIN}/files/releases/latest/`;
}

/** Register the mirror channel. Called once from the main entry. */
export function registerSiteDomainIpc(ipcMain) {
  ipcMain.handle("site-domain:get", () => readSiteDomain());
  ipcMain.handle("site-domain:set", (_event, value) => writeSiteDomain(value));
}
