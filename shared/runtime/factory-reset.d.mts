export declare function resettableDataDir(dataDir: string): boolean;

export interface EmptyDataFolderOptions {
  /** Entry names left in place (the desktop main process keeps its own live data-directory lease record). */
  preserve?: readonly string[];
  /** Test seam; defaults to recursive rmSync with retries. Should throw when a target cannot be removed. */
  remove?: (target: string) => void;
}

export interface EmptyDataFolderResult {
  removed: number;
  stayed: { name: string; error: string }[];
}

export declare function emptyDataFolder(dataDir: string, options?: EmptyDataFolderOptions): EmptyDataFolderResult;
