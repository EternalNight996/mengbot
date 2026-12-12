// A provider can be switched off without being deleted: its key and settings stay, it just stops being offered to
// models and to the picker. Renderer-only, like the other appearance preferences.
import { useSyncExternalStore } from "react";

export const DISABLED_ENGINES_KEY = "mengbot.engine.disabled.v1";

type Store = Pick<Storage, "getItem" | "setItem">;

function storage(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function readDisabledEngines(store: Store | undefined = storage()): string[] {
  let raw: string | null = null;
  try {
    raw = store?.getItem(DISABLED_ENGINES_KEY) ?? null;
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && id !== ""))] : [];
  } catch {
    return [];
  }
}

export function saveDisabledEngines(ids: readonly string[], store: Store | undefined = storage()): void {
  try {
    store?.setItem(DISABLED_ENGINES_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Storage blocked: the switch holds for this session only.
  }
}

let disabled: string[] | undefined;
const listeners = new Set<() => void>();
const EMPTY: readonly string[] = [];
let cachedRaw: string | null | undefined;
let cached: readonly string[] = EMPTY;

function current(): readonly string[] {
  if (disabled !== undefined) return disabled;
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(DISABLED_ENGINES_KEY) ?? null;
  } catch {
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = raw ? readDisabledEngines() : EMPTY;
  }
  return cached;
}

function notify() {
  for (const listener of listeners) listener();
}

export function setEngineDisabled(instanceId: string, isDisabled: boolean): void {
  const next = new Set(current());
  if (isDisabled) next.add(instanceId);
  else next.delete(instanceId);
  disabled = [...next];
  saveDisabledEngines(disabled);
  notify();
}

/** Synchronous read for callers outside React (the picker's instance list). */
export function isEngineDisabled(instanceId: string): boolean {
  return current().includes(instanceId);
}

export function useDisabledEngines(): ReadonlySet<string> {
  return new Set(useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    current,
    () => EMPTY,
  ));
}

/** Test seam: forget this session's switches. */
export function resetDisabledEnginesForTests(): void {
  disabled = undefined;
  cachedRaw = undefined;
  cached = EMPTY;
  notify();
}
