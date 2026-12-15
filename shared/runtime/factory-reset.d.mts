export interface FactoryResetRemovePolicy {
  maxAttempts: number;
  retryDelayMs: number;
  maxWaitMs: number;
}

/** Bounded wait for transient locks (Windows EPERM/EACCES/EBUSY...) during factory-reset deletion. */
export declare const FACTORY_RESET_REMOVE_POLICY: Readonly<FactoryResetRemovePolicy>;
export declare const RETRYABLE_REMOVE_ERROR_CODES: readonly string[];

export declare function isRetryableRemoveError(error: unknown): boolean;
/** Restores the owner write bit on real files/directories under target; never follows symlinks or reparse points. */
export declare function makeTreeWritable(target: string): void;
export declare function removeWithRetry(
  target: string,
  options?: {
    policy?: Partial<FactoryResetRemovePolicy>;
    attemptRemove?: (target: string) => void;
    sleep?: (ms: number) => void;
    now?: () => number;
  },
): { attempts: number };

export declare function resettableDataDir(dataDir: string): boolean;

export interface EmptyDataFolderOptions {
  /** Entry names left in place (the desktop main process keeps its own live data-directory lease record). */
  preserve?: readonly string[];
  /** Test seam; defaults to removeWithRetry (bounded retry on transient lock errors). Should throw when a target cannot be removed. */
  remove?: (target: string) => void;
}

export interface EmptyDataFolderResult {
  removed: number;
  stayed: { name: string; error: string }[];
}

export declare function emptyDataFolder(dataDir: string, options?: EmptyDataFolderOptions): EmptyDataFolderResult;
