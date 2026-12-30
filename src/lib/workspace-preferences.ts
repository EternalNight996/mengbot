import { useSyncExternalStore } from "react";

// Which workbenches and built-in tools the person has added to their workspace.
//
// Renderer-only navigation preference: a versioned list of stable member keys, kept in
// localStorage like the pinned web panels (survives blocked storage for this session and
// follows other windows' edits through the storage event). It never carries manifest copy,
// host switches or execution state: those stay authoritative in the host catalog/prefs.

export const WORKSPACE_MEMBERS_KEY = "mengbot.workspace-members.v1";
export const WORKSPACE_MEMBERS_VERSION = 1 as const;
/** Longest list kept; far above any plausible number of joined workbenches. */
export const MAX_WORKSPACE_MEMBERS = 64;
const MAX_KEY_LENGTH = 80;

/** Member keys are either a built-in tool ("tool:<id>"), a pinned web page ("web:<panelId>") or the bare manifest id of a real workbench. */
const BUILTIN_KEY = /^tool:[a-z][a-z0-9-]{0,39}$/;
const WEB_KEY = /^web:[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// The host's WorkbenchPackage ids: lowercase slug segments joined by single hyphens.
const WORKBENCH_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const RESERVED_WORKBENCH_IDS = new Set(["mengbot"]);

/** Canonical member key for arbitrary input, or null when it cannot name a member. */
export function normalizeWorkspaceMemberKey(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_KEY_LENGTH) return null;
  if (BUILTIN_KEY.test(value) || WEB_KEY.test(value)) return value;
  if (WORKBENCH_ID.test(value) && !RESERVED_WORKBENCH_IDS.has(value)) return value;
  return null;
}

/** Parses a stored value into unique, valid member keys in their original order. Never throws. */
export function parseWorkspaceMembers(raw: string | null | undefined): string[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const record = value as Record<string, unknown>;
  if (record.version !== WORKSPACE_MEMBERS_VERSION || !Array.isArray(record.added)) return [];
  return sanitizeWorkspaceMembers(record.added);
}

export function sanitizeWorkspaceMembers(keys: readonly unknown[]): string[] {
  const members: string[] = [];
  const seen = new Set<string>();
  for (const candidate of keys) {
    if (members.length >= MAX_WORKSPACE_MEMBERS) break;
    const key = normalizeWorkspaceMemberKey(candidate);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    members.push(key);
  }
  return members;
}

const EMPTY: readonly string[] = [];
let sessionMembers: readonly string[] | undefined;
let cachedRaw: string | null | undefined;
let cachedMembers: readonly string[] = EMPTY;
const listeners = new Set<() => void>();

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function readMembers(): readonly string[] {
  if (sessionMembers !== undefined) return sessionMembers;
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(WORKSPACE_MEMBERS_KEY) ?? null;
  } catch {
    return EMPTY;
  }
  // useSyncExternalStore needs a stable snapshot for an unchanged value.
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedMembers = parseWorkspaceMembers(raw);
  }
  return cachedMembers;
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function onStorage(event: StorageEvent): void {
  if (event.key !== WORKSPACE_MEMBERS_KEY && event.key !== null) return;
  if (event.storageArea && event.storageArea !== storage()) return;
  sessionMembers = undefined;
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

function persist(members: string[]): void {
  const raw = JSON.stringify({ version: WORKSPACE_MEMBERS_VERSION, added: members });
  sessionMembers = members;
  cachedRaw = raw;
  cachedMembers = members;
  try {
    storage()?.setItem(WORKSPACE_MEMBERS_KEY, raw);
  } catch {
    // Storage blocked or full: the list still holds for this session in memory.
  }
  notify();
}

/** Stable snapshot for useSyncExternalStore and imperative reads. */
export function workspaceMembersSnapshot(): readonly string[] {
  return readMembers();
}

export function subscribeWorkspaceMembers(listener: () => void): () => void {
  return subscribe(listener);
}

export function isWorkspaceMember(key: string): boolean {
  return readMembers().includes(key);
}

/** Adds a member at the end of the list. Idempotent; returns true only when the list changed. */
export function addWorkspaceMember(key: string): boolean {
  const normalized = normalizeWorkspaceMemberKey(key);
  if (!normalized) return false;
  const current = readMembers();
  if (current.includes(normalized) || current.length >= MAX_WORKSPACE_MEMBERS) return false;
  persist([...current, normalized]);
  return true;
}

/** Removes a member from the workspace list only. Idempotent; returns true only when the list changed. */
export function removeWorkspaceMember(key: string): boolean {
  const current = readMembers();
  if (!current.includes(key)) return false;
  persist(current.filter((member) => member !== key));
  return true;
}

/** Empties the workspace membership list. Host workbenches, switches and pinned pages are untouched. */
export function clearWorkspaceMembers(): boolean {
  if (readMembers().length === 0) return false;
  persist([]);
  return true;
}

/** Replaces the list with sanitized keys (used by tests and the storage sync path). */
export function setWorkspaceMembers(keys: readonly string[]): void {
  persist(sanitizeWorkspaceMembers(keys));
}

export function useWorkspaceMembers(): readonly string[] {
  return useSyncExternalStore(subscribe, workspaceMembersSnapshot, () => EMPTY);
}

/** Test seam: forget in-memory overrides so the next read comes from storage again. */
export function resetWorkspaceMembersForTests(): void {
  sessionMembers = undefined;
  cachedRaw = undefined;
  cachedMembers = EMPTY;
  notify();
}
