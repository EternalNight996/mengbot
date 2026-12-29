// Workbench ids retired from the product: never listed as active or installable, even when old local records exist.
export const RETIRED_WORKBENCH_IDS: readonly string[] = ["official-short-video"];

export function isRetiredWorkbenchId(id: string): boolean {
  return RETIRED_WORKBENCH_IDS.includes(id);
}
