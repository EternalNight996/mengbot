// Factory-reset primitives shared by the local server (npm/node) and the Electron main process. Plain ESM so both
// decide "is this MengBot's data folder?" and "what could not be removed?" the same way.
import { readdirSync, rmSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";

/** A folder the wipe may empty: never a filesystem root, and named like this app's own data folder (MB_DATA_DIR may
 * point anywhere, so the name is what the guard has). */
export function resettableDataDir(dataDir) {
  const full = resolve(dataDir);
  if (!full || full === sep) return false;
  const name = basename(full).toLowerCase();
  return name === ".mengbot" || name.includes("mengbot");
}

/** Removes every entry in `dataDir` except the names in `preserve` (the desktop main process keeps its own live
 * lease record there). Never throws for an entry that stays: the caller gets the names and reasons instead, so it can
 * report an incomplete wipe and keep the reset pending. `remove` is injectable for tests. */
export function emptyDataFolder(dataDir, options = {}) {
  const dir = resolve(dataDir);
  const preserve = new Set(options.preserve ?? []);
  const remove = options.remove ?? ((target) => rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }));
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
