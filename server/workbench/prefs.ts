// Host-persisted workbench preferences. Only the enable switch lives here today; absent means enabled.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../atomic.ts";

export interface WorkbenchPrefs {
  /** workbench id -> explicit switch. Unknown ids are ignored by readers. */
  enabled: Record<string, boolean>;
}

const FILE = "workbench-prefs.json";

export class WorkbenchPrefsStore {
  private readonly path: string;
  private readonly dataDir: string;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.path = join(dataDir, FILE);
  }

  /** Missing or malformed file falls back to defaults (all official workbenches enabled). */
  read(): WorkbenchPrefs {
    const enabled: Record<string, boolean> = {};
    try {
      if (!existsSync(this.path)) return { enabled };
      const parsed: unknown = JSON.parse(readFileSync(this.path, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { enabled };
      const raw = (parsed as { enabled?: unknown }).enabled;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { enabled };
      for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
        // Never let a hand-edited file reach Object.prototype through these map keys.
        if (id === "__proto__" || id === "constructor" || id === "prototype") continue;
        if (typeof value === "boolean") enabled[id] = value;
      }
    } catch {
      // A corrupt preference file never disables work silently or crashes the host; defaults apply.
    }
    return { enabled };
  }

  isEnabled(id: string): boolean {
    return this.read().enabled[id] !== false;
  }

  /** Persists one switch atomically. Returns the new full preference map. */
  setEnabled(id: string, enabled: boolean): WorkbenchPrefs {
    const current = this.read();
    current.enabled[id] = enabled;
    mkdirSync(this.dataDir, { recursive: true });
    writeFileAtomic(this.path, `${JSON.stringify({ version: 1, enabled: current.enabled }, null, 2)}\n`);
    return current;
  }
}
