/** Two spellings of one path, as the client can tell them apart without the filesystem. */

const WINDOWS = /^[a-z]:[\\/]|^\\\\/iu;

/** `a\b\c`, `A/B/C/` and `a\\b\\c\\` name one place; so does a Windows path in either case. */
export function normalizePathText(path: string, windows = WINDOWS.test(path.trim())): string {
  const clean = path.trim().replace(/\\/gu, "/").replace(/\/+$/u, "");
  return windows ? clean.toLowerCase() : clean;
}

/** Whether two paths on the wire are the same executable or folder. */
export function samePathText(left: string | null | undefined, right: string | null | undefined): boolean {
  if (!left || !right) return false;
  if (!left.trim() || !right.trim()) return false;
  const windows = WINDOWS.test(left.trim()) || WINDOWS.test(right.trim());
  return normalizePathText(left, windows) === normalizePathText(right, windows);
}
