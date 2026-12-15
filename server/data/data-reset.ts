// Factory reset: the one destructive action in the app. It empties this computer's data folder and leaves the folder
// itself. A standalone server answers with what really happened: entries that stayed (an open SQLite handle on Windows,
// for one) fail the reset instead of being logged and reported as success.
import { existsSync } from "node:fs";
import { emptyDataFolder, resettableDataDir, type EmptyDataFolderResult } from "../../shared/runtime/factory-reset.mjs";

export { resettableDataDir };

export interface DataResetDeps {
  dataDir: string;
  log?: (line: string) => void;
  /** Test seam; defaults to the shared folder emptier used by the desktop main process too. */
  empty?: (dataDir: string) => EmptyDataFolderResult;
}

export type DataResetResult =
  | { ok: true; removed: number }
  | { ok: false; reason: "not-a-data-folder" | "missing" | "incomplete"; stayed?: string[] };

export interface DataReset {
  /** Never throws: a folder that cannot be emptied answers `ok: false` instead. */
  reset(): Promise<DataResetResult>;
}

export function createDataReset({ dataDir, log = () => {}, empty = (dir) => emptyDataFolder(dir) }: DataResetDeps): DataReset {
  return {
    async reset() {
      const dir = dataDir;
      if (!resettableDataDir(dir)) return { ok: false, reason: "not-a-data-folder" };
      if (!existsSync(dir)) return { ok: false, reason: "missing" };
      let emptied: EmptyDataFolderResult;
      try {
        emptied = empty(dir);
      } catch (error) {
        log(`data reset: data folder stayed: ${error instanceof Error ? error.message : String(error)}`);
        return { ok: false, reason: "incomplete", stayed: [] };
      }
      for (const { name, error } of emptied.stayed) log(`data reset: ${name} stayed: ${error}`);
      if (emptied.stayed.length > 0) {
        return { ok: false, reason: "incomplete", stayed: emptied.stayed.map(({ name }) => name) };
      }
      return { ok: true, removed: emptied.removed };
    },
  };
}
