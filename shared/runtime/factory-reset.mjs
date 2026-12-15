// Factory-reset primitives shared by the local server (npm/node) and the Electron main process. Plain ESM so both
// decide "is this MengBot's data folder?", how long a transiently locked file is waited for, and "what could not be
// removed?" the same way.
import { chmodSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";

/** Bounded wait for handles that outlive the server child by a moment on Windows (provider discovery, an open
 * directory as a cwd, antivirus). Its one home: both rm paths read this instead of keeping their own magic numbers. */
export const FACTORY_RESET_REMOVE_POLICY = Object.freeze({
  maxAttempts: 60,
  retryDelayMs: 150,
  maxWaitMs: 8_000,
});

/** Errors an unlocked-soon path is allowed to answer with while a handle is still closing. Anything else fails at once. */
export const RETRYABLE_REMOVE_ERROR_CODES = Object.freeze(["EPERM", "EACCES", "EBUSY", "ENOTEMPTY", "EMFILE", "ENFILE", "ETXTBSY", "EAGAIN"]);

export function isRetryableRemoveError(error) {
  return Boolean(error && typeof error === "object" && RETRYABLE_REMOVE_ERROR_CODES.includes(error.code));
}

const sleepCell = new Int32Array(new SharedArrayBuffer(4));
function sleepSync(ms) {
  if (ms > 0) Atomics.wait(sleepCell, 0, 0, ms);
}

/**
 * Gives every real file and directory under `target` its owner write bit back, without following symbolic links or
 * junctions/reparse points. Electron 43's bundled Node 24 rmSync(recursive, force) refuses read-only files (git objects
 * in providers/opencode/discovery/.git/objects are 0444), so clearing the attribute is what lets the delete succeed.
 * Entries that vanished meanwhile are ignored; any real chmod/listing failure propagates to the bounded retry loop.
 */
export function makeTreeWritable(target) {
  let stats;
  try { stats = lstatSync(target); } catch (error) { if (error?.code === "ENOENT") return; throw error; }
  if (stats.isSymbolicLink()) return;
  const mode = stats.mode & 0o7777;
  if (stats.isDirectory()) {
    // Owner write alone is not enough to list a read-only directory on POSIX; the owner needs rwx to descend.
    if ((mode & 0o700) !== 0o700) chmodSync(target, mode | 0o700);
    for (const name of readdirSync(target)) makeTreeWritable(join(target, name));
    return;
  }
  if ((mode & 0o200) === 0) chmodSync(target, mode | 0o200);
}

/** One removal attempt: plain rmSync first; if a retryable failure leaves a tree behind, clear its read-only bits and
 * try rmSync once more. A still-failing second call throws into removeWithRetry's bounded wait (never swallowed). */
function removeTree(target) {
  try {
    rmSync(target, { recursive: true, force: true });
    return;
  } catch (error) {
    if (!isRetryableRemoveError(error)) throw error;
    makeTreeWritable(target);
    rmSync(target, { recursive: true, force: true });
  }
}

/** A folder the wipe may empty: never a filesystem root, and named like this app's own data folder (MB_DATA_DIR may
 * point anywhere, so the name is what the guard has). */
export function resettableDataDir(dataDir) {
  const full = resolve(dataDir);
  if (!full || full === sep) return false;
  const name = basename(full).toLowerCase();
  return name === ".mengbot" || name.includes("mengbot");
}

/**
 * Removes one path, retrying only retryable lock errors until it succeeds, FACTORY_RESET_REMOVE_POLICY.maxAttempts or
 * maxWaitMs runs out. The wait is bounded: a permanent lock still throws the last error for the caller to report.
 * Every wait, clock and low-level attempt is injectable so tests run without sleeping.
 * @returns {{ attempts: number }}
 */
export function removeWithRetry(target, options = {}) {
  const policy = { ...FACTORY_RESET_REMOVE_POLICY, ...(options.policy ?? {}) };
  const attemptRemove = options.attemptRemove ?? removeTree;
  const sleep = options.sleep ?? sleepSync;
  const now = options.now ?? (() => Date.now());
  const startedAt = now();
  let attempts = 0;
  for (;;) {
    attempts += 1;
    try {
      attemptRemove(target);
      return { attempts };
    } catch (error) {
      if (!isRetryableRemoveError(error) || attempts >= policy.maxAttempts) throw error;
      const remaining = policy.maxWaitMs - (now() - startedAt);
      if (remaining <= 0) throw error;
      sleep(Math.min(policy.retryDelayMs, remaining));
    }
  }
}

/** Removes every entry in `dataDir` except the names in `preserve` (the desktop main process keeps its own live
 * lease record there). Uses removeWithRetry for each entry; never throws for an entry that stays: the caller gets the
 * names and reasons instead, so it can report an incomplete wipe and keep the reset pending. `remove` is injectable. */
export function emptyDataFolder(dataDir, options = {}) {
  const dir = resolve(dataDir);
  const preserve = new Set(options.preserve ?? []);
  const remove = options.remove ?? ((target) => removeWithRetry(target));
  let removed = 0;
  const stayed = [];
  // Read the names first: the folder changes as it empties.
  for (const name of readdirSync(dir)) {
    if (preserve.has(name)) continue;
    try {
      remove(join(dir, name));
      removed += 1;
    } catch (error) {
      stayed.push({ name, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { removed, stayed };
}
