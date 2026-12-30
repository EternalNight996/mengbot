// Browser client for the host-authoritative official workbench market.
//
// The host fetches and verifies the signed index, owns the local install state and performs every
// mutation. This module only reads its answers, maps refusal codes to readable copy, and derives
// which normal actions the shown state actually permits. It never invents a version, URL or path:
// a mutation body is only `{id, version}` of a release the host already listed.
import { ApiError, api } from "@/state/api";
import { compareSemver, parseSemver } from "../../shared/workbench/contract.ts";
import { t } from "./i18n";

export interface WorkbenchMarketVersion {
  version: string;
  rawSha256: string;
  bytes: number;
  /** A local install record exists for this version (it may still be unusable). */
  installed: boolean;
  /** This version is the host's effective active version. */
  active: boolean;
  /** This is the bundled built-in version. */
  builtin: boolean;
  /** The record is verified and host-compatible right now, or this is the bundled version. */
  usable: boolean;
}

export interface WorkbenchMarketItem {
  id: string;
  /** Non-signed display text from the market index: always rendered as plain text. */
  title: string;
  summary: string;
  versions: WorkbenchMarketVersion[];
  /** At least one market-published version has a local record (which may be unusable). */
  installed: boolean;
  active: boolean;
  activeVersion: string | null;
  activeSource: "builtin" | "market" | null;
  builtinVersion: string | null;
  latestVersion: string;
  updateAvailable: boolean;
  /** Verified manifest source; unknown never renders the Community badge. */
  sourceKind?: "official" | "community" | "unknown";
  author?: { name: string; url?: string };
}

export interface WorkbenchMarketAnswer {
  available: boolean;
  workbenches: WorkbenchMarketItem[];
}

export type WorkbenchReleaseAction = "install" | "rollback" | "activate";

export interface WorkbenchReleaseResult {
  ok: true;
  id: string;
  version: string;
  idempotent: boolean;
}

export function workbenchMarketErrorCode(error: unknown): string | null {
  if (error instanceof ApiError && error.body && typeof error.body.code === "string") return error.body.code;
  return null;
}

/** True when the market itself is not configured / not reachable right now (not a bad index or local store). */
export function isWorkbenchMarketUnavailable(error: unknown): boolean {
  return workbenchMarketErrorCode(error) === "market_unavailable";
}

const MARKET_ERROR_KEYS = {
  market_unavailable: "workbench.market.error.unavailable",
  market_invalid: "workbench.market.error.marketInvalid",
  store_invalid: "workbench.market.error.storeInvalid",
  store_unavailable: "workbench.market.error.storeUnavailable",
  admin_required: "workbench.market.error.adminRequired",
  bad_request: "workbench.market.error.badRequest",
  release_not_found: "workbench.market.error.releaseNotFound",
  release_invalid: "workbench.market.error.releaseInvalid",
  installed_version_invalid: "workbench.market.error.installedVersionInvalid",
  version_not_installed: "workbench.market.error.versionNotInstalled",
  version_conflict: "workbench.market.error.versionConflict",
  downgrade_not_allowed: "workbench.market.error.downgradeNotAllowed",
  rollback_not_allowed: "workbench.market.error.rollbackNotAllowed",
} as const;

type MarketErrorCode = keyof typeof MARKET_ERROR_KEYS;

function hasMarketErrorKey(code: string): code is MarketErrorCode {
  return Object.hasOwn(MARKET_ERROR_KEYS, code);
}

/** Localized explanation for a failed market read or release action. Never a raw server string. */
export function workbenchMarketErrorMessage(error: unknown): string {
  const code = workbenchMarketErrorCode(error);
  if (code && hasMarketErrorKey(code)) return t(MARKET_ERROR_KEYS[code]);
  if (error instanceof ApiError && error.status === 403) return t("workbench.market.error.adminRequired");
  return t("workbench.market.error.failed");
}

// ---------------------------------------------------------------------------------------------------------------
// Strict parsing of the host's market view. Index title/summary are untrusted display text and stay strings.

function invalid(field: string): never {
  throw new Error(`The host returned an invalid workbench market answer (${field}).`);
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, allowEmpty = true): string {
  if (typeof value !== "string" || (!allowEmpty && value.length === 0)) invalid(field);
  return value;
}

function flag(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") invalid(field);
  return value;
}

function semver(value: unknown, field: string): string {
  const version = text(value, field, false);
  if (!parseSemver(version)) invalid(field);
  return version;
}

function optionalVersion(value: unknown, field: string): string | null {
  return value === null ? null : semver(value, field);
}

function parseVersion(value: unknown, field: string): WorkbenchMarketVersion {
  const raw = record(value, field);
  if (typeof raw.bytes !== "number" || !Number.isSafeInteger(raw.bytes) || raw.bytes <= 0) invalid(`${field}.bytes`);
  return {
    version: semver(raw.version, `${field}.version`),
    rawSha256: text(raw.rawSha256, `${field}.rawSha256`, false),
    bytes: raw.bytes,
    installed: flag(raw.installed, `${field}.installed`),
    active: flag(raw.active, `${field}.active`),
    builtin: flag(raw.builtin, `${field}.builtin`),
    usable: flag(raw.usable, `${field}.usable`),
  };
}

function parseItem(value: unknown, field: string): WorkbenchMarketItem {
  const raw = record(value, field);
  if (!Array.isArray(raw.versions)) invalid(`${field}.versions`);
  if (raw.activeSource !== null && raw.activeSource !== "builtin" && raw.activeSource !== "market") invalid(`${field}.activeSource`);
  return {
    id: text(raw.id, `${field}.id`, false),
    title: text(raw.title, `${field}.title`),
    summary: text(raw.summary, `${field}.summary`),
    versions: raw.versions.map((version, index) => parseVersion(version, `${field}.versions[${index}]`)),
    installed: flag(raw.installed, `${field}.installed`),
    active: flag(raw.active, `${field}.active`),
    activeVersion: optionalVersion(raw.activeVersion, `${field}.activeVersion`),
    activeSource: raw.activeSource,
    builtinVersion: optionalVersion(raw.builtinVersion, `${field}.builtinVersion`),
    latestVersion: semver(raw.latestVersion, `${field}.latestVersion`),
    updateAvailable: flag(raw.updateAvailable, `${field}.updateAvailable`),
    sourceKind: raw.sourceKind === undefined ? "official" : (raw.sourceKind === "official" || raw.sourceKind === "community" || raw.sourceKind === "unknown" ? raw.sourceKind : (() => { invalid(`${field}.sourceKind`); })()),
    ...(raw.author && typeof raw.author === "object" && !Array.isArray(raw.author) && typeof (raw.author as { name?: unknown }).name === "string" ? { author: { name: (raw.author as { name: string }).name, ...(typeof (raw.author as { url?: unknown }).url === "string" && (raw.author as { url: string }).url.startsWith("https://") ? { url: (raw.author as { url: string }).url } : {}) } } : {}),
  };
}

/** Strictly parses `{available, workbenches:[MarketItem…]}`; `available:false` answers yield no items. */
export function parseWorkbenchMarket(answer: unknown): WorkbenchMarketAnswer {
  const root = record(answer, "response");
  if (typeof root.available !== "boolean") invalid("available");
  if (!root.available) return { available: false, workbenches: [] };
  if (!Array.isArray(root.workbenches)) invalid("workbenches");
  const items = root.workbenches.map((item, index) => parseItem(item, `workbenches[${index}]`));
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) invalid("duplicate workbench id");
    seen.add(item.id);
  }
  return { available: true, workbenches: items };
}

// ---------------------------------------------------------------------------------------------------------------
// Host calls.

/** Reads what the market offers and how it relates to this host's local installs. */
export async function fetchWorkbenchMarket(): Promise<WorkbenchMarketAnswer> {
  return parseWorkbenchMarket(await api<unknown>("/api/workbenches/market"));
}

/**
 * Asks the host to install, roll back or activate one release. Only the host's explicit success
 * answer resolves; anything else rejects with the ApiError so callers show the refusal and do not
 * change any state optimistically.
 */
export async function mutateWorkbenchRelease(
  action: WorkbenchReleaseAction,
  target: { id: string; version: string },
): Promise<WorkbenchReleaseResult> {
  const answer = await api<unknown>(`/api/workbenches/${action}`, {
    method: "POST",
    body: JSON.stringify({ id: target.id, version: target.version }),
  });
  const raw = record(answer, "release answer");
  if (raw.ok !== true || raw.id !== target.id || raw.version !== target.version || typeof raw.idempotent !== "boolean") {
    invalid("release answer");
  }
  return { ok: true, id: raw.id, version: raw.version, idempotent: raw.idempotent };
}

// ---------------------------------------------------------------------------------------------------------------
// Which normal actions the shown state really permits.

export interface WorkbenchRollbackTarget {
  version: string;
  /** The bundled baseline (rollback clears the market active record). */
  builtin: boolean;
}

export interface WorkbenchMarketActionPlan {
  /** Install a market version that has no local record yet and is strictly newer than active. */
  install: { version: string } | null;
  /** Re-activate a verified, host-compatible installed version strictly newer than active (offline). */
  activate: { version: string } | null;
  /** Verified, host-compatible lower versions (or the bundled baseline) when a market release is active. */
  rollbacks: WorkbenchRollbackTarget[];
}

function versionOf(value: string | null | undefined): ReturnType<typeof parseSemver> | undefined {
  return value ? parseSemver(value) : undefined;
}

/**
 * Derives the normal buttons for one item from the host's flags and strict semver:
 *
 * - install: only a version with no local record at all (`!installed`) may be installed; a record
 *   that exists but is unusable is reported as broken and never targeted by a normal button.
 * - activate: only `installed && usable && !builtin` versions strictly above the effective active
 *   version (and above the bundled baseline). This is the offline way back after a rollback.
 * - rollback: only while a market release is active, to usable installed versions strictly between
 *   the active version and the bundled baseline, or to the bundled baseline itself when it is lower.
 *   A bundled baseline is known from `builtinVersion` even when the index does not list it.
 * - Dangling, unusable or downgrade targets are never offered.
 */
export function workbenchMarketActionPlan(item: WorkbenchMarketItem): WorkbenchMarketActionPlan {
  const active = versionOf(item.activeVersion);
  const builtin = versionOf(item.builtinVersion);
  const usableInstalled = item.versions.filter((version) => version.installed && version.usable && !version.builtin);

  // Offline activation: the highest verified installed version that is strictly above active and baseline.
  const activatable = usableInstalled
    .filter((version) => {
      const candidate = versionOf(version.version);
      if (!candidate) return false;
      if (builtin && compareSemver(candidate, builtin) <= 0) return false;
      if (item.activeVersion === null) return true;
      return active !== undefined && compareSemver(candidate, active) > 0;
    })
    .sort((left, right) => compareSemver(versionOf(right.version)!, versionOf(left.version)!));
  const activate = activatable.length > 0 ? { version: activatable[0]!.version } : null;

  // Install: only the latest version, only when it has no local record and is strictly newer than
  // active (or nothing is active). A newer installed-and-verified latest is handled by activate.
  let install: { version: string } | null = null;
  const latest = item.versions.find((version) => version.version === item.latestVersion);
  if (latest && !latest.installed) {
    const latestSemver = versionOf(latest.version);
    const newer = item.activeVersion === null
      ? true
      : item.updateAvailable && latestSemver !== undefined && active !== undefined && compareSemver(latestSemver, active) > 0;
    if (newer && latestSemver && (!builtin || compareSemver(latestSemver, builtin) > 0)) install = { version: latest.version };
  }

  // Rollback: down only, and only from a market release.
  const rollbacks: WorkbenchRollbackTarget[] = [];
  if (item.activeSource === "market" && active) {
    for (const version of item.versions) {
      const candidate = versionOf(version.version);
      if (!candidate || compareSemver(candidate, active) >= 0) continue;
      if (version.builtin) {
        if (version.usable) rollbacks.push({ version: version.version, builtin: true });
        continue;
      }
      if (!version.installed || !version.usable) continue;
      if (builtin && compareSemver(candidate, builtin) <= 0) continue;
      rollbacks.push({ version: version.version, builtin: false });
    }
    const baseline = versionOf(item.builtinVersion);
    if (baseline && compareSemver(baseline, active) < 0 && !rollbacks.some((target) => target.version === item.builtinVersion)) {
      rollbacks.push({ version: item.builtinVersion!, builtin: true });
    }
    rollbacks.sort((left, right) => compareSemver(versionOf(right.version)!, versionOf(left.version)!));
  }

  return { install, activate, rollbacks };
}
