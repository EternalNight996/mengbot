/**
 * Make the DeepSeek Harness desktop app show a workspace for a new employee.
 *
 * The desktop app keeps its workspace list in $DSH_HOME/storages/workspace.json (a small versioned unit store). The
 * employee's own folder is created first; then a workspace named after the employee is registered there, pointing at
 * that folder, so the client lists it beside the person's other workspaces instead of hiding the employee's work.
 * Existing entries for the same folder are reused, so calling this twice never duplicates a workspace.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export interface DshWorkspaceRegistration {
  /** The folder the employee works in (created when missing). */
  path: string;
  title: string;
  /** The id inside the client's workspace store, when it could be read or written. */
  workspaceId: string | null;
  /** True when the client's workspace list now carries this folder. */
  registered: boolean;
  /** True when this call added a new workspace row; false when it already existed. */
  created: boolean;
  /** Why the client list could not be updated, when it could not. The folder still exists. */
  reason?: string;
}

export function dshHomeDir(env: Record<string, string | undefined> = process.env): string {
  const configured = env.DSH_HOME?.trim();
  return configured || join(homedir(), ".dsh");
}

const normalizeFolder = (value: string): string => value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** Create the employee's folder and register it as a workspace in the DSH desktop client. */
export function ensureDshDesktopWorkspace(input: { name: string; path: string; env?: Record<string, string | undefined> }): DshWorkspaceRegistration {
  const title = input.name.trim() || "employee";
  mkdirSync(input.path, { recursive: true });
  const file = join(dshHomeDir(input.env), "storages", "workspace.json");
  let data: Record<string, any>;
  try {
    if (existsSync(file)) {
      data = JSON.parse(readFileSync(file, "utf8")) as Record<string, any>;
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("workspace.json is not an object");
    } else {
      data = { unit: { name: "workspace", version: 2 }, global: { initialized: true, defaultWorkspaceId: null, workspaceIds: [], archivedSessionIds: [], pinnedSessionIds: [] }, tables: { workspaces: {} } };
    }
    data.unit ??= { name: "workspace", version: 2 };
    data.global ??= {};
    data.tables ??= {};
    data.tables.workspaces ??= {};
    const global = data.global as Record<string, any>;
    const workspaces = data.tables.workspaces as Record<string, any>;
    if (!Array.isArray(global.workspaceIds)) global.workspaceIds = Object.keys(workspaces);
    for (const [id, row] of Object.entries(workspaces)) {
      if (row && typeof row === "object" && typeof row.path === "string" && normalizeFolder(row.path) === normalizeFolder(input.path)) {
        return { path: input.path, title: typeof row.title === "string" && row.title ? row.title : title, workspaceId: id, registered: true, created: false };
      }
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    workspaces[id] = { path: input.path, title, sessionIds: [], createdAt: now, updatedAt: now };
    global.workspaceIds.push(id);
    if (!global.defaultWorkspaceId) global.defaultWorkspaceId = id;
    mkdirSync(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(temp, JSON.stringify(data, null, 2), "utf8");
    renameSync(temp, file);
    return { path: input.path, title, workspaceId: id, registered: true, created: true };
  } catch (error) {
    return { path: input.path, title, workspaceId: null, registered: false, created: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
