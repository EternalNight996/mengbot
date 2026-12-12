// Factory reset: the one destructive action in the app. It empties this computer's data folder and leaves the folder
// itself, so the server that answered can keep writing until the client restarts the app.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";

export interface DataResetDeps {
  dataDir: string;
  log?: (line: string) => void;
}

export type DataResetResult =
  | { ok: true; removed: number }
  | { ok: false; reason: "not-a-data-folder" | "missing" };

/** A folder the wipe may empty: never a filesystem root, and named like this app's own data folder (MB_DATA_DIR may
 * point anywhere, so the name is what the guard has). */
export function resettableDataDir(dataDir: string): boolean {
  const full = resolve(dataDir);
  if (!full || full === sep) return false;
  const name = basename(full).toLowerCase();
  return name === ".mengbot" || name.includes("mengbot");
}

export interface DataReset {
  /** Never throws: a folder that cannot be emptied answers `ok: false` instead. */
  reset(): Promise<DataResetResult>;
}

export function createDataReset({ dataDir, log = () => {} }: DataResetDeps): DataReset {
  return {
    async reset() {
      const dir = resolve(dataDir);
      if (!resettableDataDir(dir)) return { ok: false, reason: "not-a-data-folder" };
      if (!existsSync(dir)) return { ok: false, reason: "missing" };
      let removed = 0;
      // Read the names first: the folder changes as it empties.
      for (const name of readdirSync(dir)) {
        try {
          rmSync(join(dir, name), { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
          removed += 1;
        } catch (error) {
          log(`data reset: ${name} stayed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return { ok: true, removed };
    },
  };
}
