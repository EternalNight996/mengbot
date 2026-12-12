import { statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

import type { AcceptanceResult } from "./types.ts";

const FILE_CHARS = 300;

/** A path that exists, is readable and is not empty. Relative paths resolve against the work item's cwd. */
export function checkFile(spec: string, cwd: string): AcceptanceResult {
  const wanted = spec.trim();
  if (!wanted) return { ok: false, detail: "no path was given to check" };
  const full = isAbsolute(wanted) ? wanted : resolve(cwd, wanted);
  const shown = full.length > FILE_CHARS ? `…${full.slice(-FILE_CHARS)}` : full;
  try {
    const info = statSync(full);
    if (info.isDirectory()) return { ok: true, detail: `${shown} exists (directory)` };
    if (info.size === 0) return { ok: false, detail: `${shown} exists but is empty` };
    return { ok: true, detail: `${shown} exists (${info.size} bytes)` };
  } catch {
    return { ok: false, detail: `${shown} does not exist` };
  }
}
