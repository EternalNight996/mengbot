/** Suggested workspace name: the chosen folder's own last segment (empty for drive roots). */
export function workspaceNameFromFolder(path: string): string {
  const cleaned = path.trim().replace(/[\\/]+$/u, "");
  const base = cleaned.split(/[\\/]/u).pop()?.trim() ?? "";
  return base && !/^[A-Za-z]:$/u.test(base) ? base.slice(0, 80) : "";
}
