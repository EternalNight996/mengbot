// Persistent enabled/disabled state of installed workbenches, behind a tiny localStorage-style interface so it can be
// unit tested without a browser and so a failed write never breaks the UI.

/** Minimal storage surface (window.localStorage satisfies it). */
export interface WorkbenchStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Serialized shape. `enabled` only stores explicit choices; workbenches without an entry use the default. */
export interface WorkbenchPreferenceSnapshot {
  version: 1;
  enabled: Readonly<Record<string, boolean>>;
}

export interface WorkbenchStateStore {
  /** Whether an installed workbench is enabled; defaults to enabled until the user turns it off. */
  isEnabled(id: string): boolean;
  /** Persists a choice. Never throws: on write failure the in-memory state still changes. */
  setEnabled(id: string, enabled: boolean): void;
  /** Stable immutable snapshot for `useSyncExternalStore`. */
  getSnapshot(): WorkbenchPreferenceSnapshot;
  /** Registers a change listener; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** The storage key this store reads and writes. */
  readonly key: string;
}

interface MemoryStorage extends WorkbenchStorageLike {
  readonly data: Map<string, string>;
}

/** Creates a small in-memory localStorage-style storage (fallback when the browser storage is unavailable, and test seam). */
export function createMemoryStorage(seed: Record<string, string> = {}): WorkbenchStorageLike {
  const data = new Map<string, string>(Object.entries(seed));
  const storage: MemoryStorage = {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
  return storage;
}

function parseSnapshot(raw: string | null): WorkbenchPreferenceSnapshot {
  const empty: WorkbenchPreferenceSnapshot = Object.freeze({ version: 1, enabled: Object.freeze({}) });
  if (!raw) return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return empty;
  const record = parsed as Record<string, unknown>;
  if (record.version !== 1) return empty;
  if (typeof record.enabled !== "object" || record.enabled === null || Array.isArray(record.enabled)) return empty;
  const enabled: Record<string, boolean> = {};
  for (const [id, value] of Object.entries(record.enabled as Record<string, unknown>)) {
    if (typeof value === "boolean") enabled[id] = value;
  }
  return Object.freeze({ version: 1, enabled: Object.freeze(enabled) });
}

/**
 * Creates the enabled-state store for installed workbenches.
 *
 * @param storage localStorage-style backing store; may be undefined or throw (then an in-memory map is used)
 * @param key storage key; defaults to `mengbot-workbenches`
 * @returns store with `isEnabled`, `setEnabled`, `getSnapshot` and `subscribe`
 *
 * Corrupt or foreign-versioned data is ignored and falls back to defaults. Toggling persists immediately so a reload
 * restores it; unknown ids already stored are kept when other ids are toggled.
 */
export function createWorkbenchStateStore(storage?: WorkbenchStorageLike | null, key = "mengbot-workbenches"): WorkbenchStateStore {
  let fallback: WorkbenchStorageLike | undefined;
  let backend: WorkbenchStorageLike | undefined = storage ?? undefined;
  let memory: WorkbenchPreferenceSnapshot | undefined;
  const listeners = new Set<() => void>();

  const readRaw = (): string | null => {
    if (!backend) return null;
    try {
      return backend.getItem(key);
    } catch {
      // Storage can be blocked (privacy mode, sandboxed frame). Keep a private map so toggles still work this session.
      fallback = createMemoryStorage();
      backend = fallback;
      return null;
    }
  };

  let snapshot: WorkbenchPreferenceSnapshot = memory ?? parseSnapshot(readRaw());

  const persist = (next: WorkbenchPreferenceSnapshot): void => {
    const raw = JSON.stringify(next);
    try {
      if (!backend) {
        fallback = createMemoryStorage();
        backend = fallback;
      }
      backend.setItem(key, raw);
      memory = undefined;
    } catch {
      // Quota or blocked storage: keep the new state in memory for this session instead of losing the toggle.
      memory = next;
    }
  };

  const getSnapshot = (): WorkbenchPreferenceSnapshot => memory ?? snapshot;

  return {
    key,
    isEnabled(id) {
      const explicit = getSnapshot().enabled[id];
      return explicit ?? true;
    },
    setEnabled(id, enabled) {
      const current = getSnapshot();
      if (current.enabled[id] === enabled) return;
      snapshot = Object.freeze({ version: 1, enabled: Object.freeze({ ...current.enabled, [id]: enabled }) });
      persist(snapshot);
      for (const listener of [...listeners]) listener();
    },
    getSnapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
