// Which usage source the person is looking at: MengBot's authoritative apikey account charges, or this device's local
// records. The manual choice is the only thing stored (never usage data), under one localStorage key with strict values.
import type { ApikeyCalibrationStatus } from "../../../shared/apikey-usage.ts";

export type UsageSourceView = "apikey" | "local";
export const USAGE_SOURCE_VIEW_STORAGE_KEY = "mengbot.usage.sourceView";

type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): PreferenceStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Reads only an exact 'apikey' or 'local'; missing, illegal values, disabled storage or thrown errors mean "no manual choice". */
export function readUsageSourcePreference(storage: PreferenceStorage | null = browserStorage()): UsageSourceView | null {
  try {
    const value = storage?.getItem(USAGE_SOURCE_VIEW_STORAGE_KEY);
    return value === "apikey" || value === "local" ? value : null;
  } catch {
    return null;
  }
}

/** Persists the manual choice; a full or blocked localStorage never breaks switching in memory. */
export function writeUsageSourcePreference(view: UsageSourceView, storage: PreferenceStorage | null = browserStorage()): void {
  try {
    storage?.setItem(USAGE_SOURCE_VIEW_STORAGE_KEY, view);
  } catch {
    // Private mode, quota or a hostile storage implementation: the in-memory choice still applies.
  }
}

/**
 * Effective view:
 * - a manual 'local' is always honoured;
 * - a manual 'apikey' is honoured for an aggregate account (or while loading); if that saved account is currently disabled
 *   (signed out / self-configured) the page falls back to local records for this visit but keeps the saved preference, so a
 *   later reconnect restores it. An explicit click on the MengBot tab this visit still opens the panel's neutral notice;
 * - with no manual choice: local until a snapshot arrives, then apikey only for a connected, non-disabled snapshot.
 */
export function resolveUsageSourceView(status: ApikeyCalibrationStatus | null, preference: UsageSourceView | null, explicitThisVisit = false): UsageSourceView {
  const disabled = status === "disabled";
  if (preference === "local") return "local";
  if (preference === "apikey") return disabled && !explicitThisVisit ? "local" : "apikey";
  return status !== null && !disabled ? "apikey" : "local";
}
