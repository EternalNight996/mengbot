// The monitoring board's own preferences: which agents the person muted, and the window the event list shows.
// Renderer-only, like every other board preference.
import { useSyncExternalStore } from "react";

export const MUTED_BOTS_KEY = "mengbot.monitor.muted.v1";
export const MONITOR_WINDOW_KEY = "mengbot.monitor.window.v1";
export const PINNED_BOTS_KEY = "mengbot.monitor.pinned.v1";

type Store = Pick<Storage, "getItem" | "setItem">;

function storage(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function readMutedBots(store: Store | undefined = storage()): string[] {
  let raw: string | null = null;
  try {
    raw = store?.getItem(MUTED_BOTS_KEY) ?? null;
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

export function saveMutedBots(ids: readonly string[], store: Store | undefined = storage()): void {
  try {
    store?.setItem(MUTED_BOTS_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Storage blocked: the mute holds for this session only.
  }
}

let muted: string[] | undefined;
const listeners = new Set<() => void>();
const EMPTY: readonly string[] = [];
// useSyncExternalStore needs one stable snapshot per stored value, or every render looks like a change.
let cachedRaw: string | null | undefined;
let cached: readonly string[] = [];

function currentMuted(): readonly string[] {
  if (muted !== undefined) return muted;
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(MUTED_BOTS_KEY) ?? null;
  } catch {
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = raw ? readMutedBots() : EMPTY;
  }
  return cached;
}

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setBotMuted(botId: string, isMuted: boolean): void {
  const next = new Set(currentMuted());
  if (isMuted) next.add(botId);
  else next.delete(botId);
  muted = [...next];
  saveMutedBots(muted);
  notify();
}

/** The agents the person muted; the board leaves them out of its counts and its list. */
export function useMutedBots(): ReadonlySet<string> {
  return new Set(useSyncExternalStore(subscribe, currentMuted, () => EMPTY));
}

export function readPinnedBots(store: Store | undefined = storage()): string[] {
  let raw: string | null = null;
  try {
    raw = store?.getItem(PINNED_BOTS_KEY) ?? null;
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

export function savePinnedBots(ids: readonly string[], store: Store | undefined = storage()): void {
  try {
    store?.setItem(PINNED_BOTS_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Storage blocked: the pin holds for this session only.
  }
}

let pinned: string[] | undefined;
const pinnedListeners = new Set<() => void>();
let pinnedRaw: string | null | undefined;
let pinnedCache: readonly string[] = EMPTY;

function currentPinned(): readonly string[] {
  if (pinned !== undefined) return pinned;
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(PINNED_BOTS_KEY) ?? null;
  } catch {
    return EMPTY;
  }
  if (raw !== pinnedRaw) {
    pinnedRaw = raw;
    pinnedCache = raw ? readPinnedBots() : EMPTY;
  }
  return pinnedCache;
}

export function setBotPinned(botId: string, isPinned: boolean): void {
  const next = new Set(currentPinned());
  if (isPinned) next.add(botId);
  else next.delete(botId);
  pinned = [...next];
  savePinnedBots(pinned);
  for (const listener of pinnedListeners) listener();
}

/** The agents the person pinned to the top of the board. */
export function usePinnedBots(): ReadonlySet<string> {
  return new Set(useSyncExternalStore((listener) => {
    pinnedListeners.add(listener);
    return () => { pinnedListeners.delete(listener); };
  }, currentPinned, () => EMPTY));
}

/** Test seam: forget this session's mute and pin choices so one test cannot hide a row from the next. */
export function resetMonitorPreferencesForTests(): void {
  muted = undefined;
  pinned = undefined;
  for (const listener of listeners) listener();
  for (const listener of pinnedListeners) listener();
}
