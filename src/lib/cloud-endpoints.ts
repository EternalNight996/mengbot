/**
 * The one place the app reads MengBot Cloud's address from.
 *
 * `CLOUD_BASE` is the Cloud we host, and every Cloud link starts there. A
 * person may point the app at another address from Settings → API keys (the
 * MengBot Cloud row), or repoint every site at once from Settings → Experimental
 * features (official domain / stand-by domain / custom). Both live in this
 * window's storage, so one value feeds every screen instead of each one
 * hard-coding an address. The payment site is a separate site and is
 * deliberately not here.
 */

import { siteUrl } from "./site-domain";

/** Our hosted Cloud: the default every Cloud address starts from. */
export const CLOUD_BASE = siteUrl("cloud");

/** The Cloud website's account page: signing in is the website's job, so the app hands the browser this address. */
export const CLOUD_ACCOUNT_URL = `${CLOUD_BASE}/account`;

/** Where the person's own address is kept: this window only, like other local UI preferences. */
const STORAGE_KEY = "mengbot.cloudBase";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * What a Cloud address must look like: http(s), without credentials, a query or a fragment.
 * Returns the address without trailing slashes, or null when it is not usable.
 */
export function normalizeCloudBase(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** The Cloud address in use: the default, or the one the person saved. */
export function readCloudBase(): string {
  // An explicit Cloud override (Settings → API keys) wins; otherwise the Cloud
  // address follows the site domain chosen in Experimental features.
  return normalizeCloudBase(storage()?.getItem(STORAGE_KEY)) ?? siteUrl("cloud");
}

/** Point the app at another Cloud, or with null back at the default. An address that is not usable is ignored. */
export function writeCloudBase(value: string | null): void {
  const store = storage();
  if (!store) return;
  const next = value === null ? null : normalizeCloudBase(value);
  if (next === null || next === CLOUD_BASE) store.removeItem(STORAGE_KEY);
  else store.setItem(STORAGE_KEY, next);
}

/** A path on the Cloud address in use, e.g. `cloudUrl("/pro/buy")`. */
export function cloudUrl(path = ""): string {
  const base = readCloudBase();
  if (!path) return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/** The account page on the Cloud address in use. */
export function cloudAccountUrl(): string {
  return cloudUrl("/account");
}
