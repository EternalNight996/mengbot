import { WORKSPACE_BACKUP_CLIENT_KEYS, type WorkspaceBackupClientState } from "../../shared/workspace-backup-client";

export const WORKSPACE_RESTORE_MARKER = "mengbot-pending-workspace-restore";
const DRAFT_PREFIX = "mengbot-draft:";

type BackupReadStorage = Pick<Storage, "getItem"> & Partial<Pick<Storage, "length" | "key">>;
type BackupWriteStorage = Pick<Storage, "getItem" | "setItem" | "removeItem"> & Partial<Pick<Storage, "length" | "key">>;

function draftKeys(storage: Partial<Pick<Storage, "length" | "key">>): string[] {
  const keys: string[] = [];
  if (typeof storage.length !== "number" || typeof storage.key !== "function") return keys;
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(DRAFT_PREFIX)) keys.push(key);
  }
  return keys;
}

/** The backup format keeps one `mengbot-drafts` table, so assemble it from the keyed drafts. */
function collectDrafts(storage: BackupReadStorage): string | null {
  const legacyRaw = storage.getItem("mengbot-drafts");
  const keyed = draftKeys(storage);
  // With no keyed drafts the legacy value is opaque: pass it through exactly,
  // even if it is not a JSON object (older builds and fixtures rely on that).
  if (keyed.length === 0) return legacyRaw;
  const merged: Record<string, string> = {};
  if (legacyRaw) {
    try {
      const parsed: unknown = JSON.parse(legacyRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [id, value] of Object.entries(parsed)) {
          if (typeof value === "string") merged[id] = value;
        }
      }
    } catch {
    }
  }
  for (const key of keyed) {
    const value = storage.getItem(key);
    if (value !== null) merged[key.slice(DRAFT_PREFIX.length)] = value;
  }
  return Object.keys(merged).length ? JSON.stringify(merged) : null;
}

export function collectWorkspaceClientState(storage: BackupReadStorage = localStorage): WorkspaceBackupClientState {
  const result: WorkspaceBackupClientState = {};
  for (const key of WORKSPACE_BACKUP_CLIENT_KEYS) {
    const value = key === "mengbot-drafts" ? collectDrafts(storage) : storage.getItem(key);
    if (value !== null) result[key] = value;
  }
  return result;
}

/** Replace only allowlisted keys; authentication and unrelated app state survive. */
export function applyWorkspaceClientState(value: unknown, storage: BackupWriteStorage = localStorage): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid backup browser state");
  const values = value as Record<string, unknown>;
  const allowed = new Set<string>(WORKSPACE_BACKUP_CLIENT_KEYS);
  if (Object.entries(values).some(([key, entry]) => !allowed.has(key) || typeof entry !== "string")) throw new Error("Invalid backup browser state");
  const original = collectWorkspaceClientState(storage);
  const originalDrafts = draftKeys(storage).map((key) => [key, storage.getItem(key)] as const);
  try {
    for (const [key] of originalDrafts) storage.removeItem(key);
    for (const key of WORKSPACE_BACKUP_CLIENT_KEYS) storage.removeItem(key);
    for (const key of WORKSPACE_BACKUP_CLIENT_KEYS) {
      if (Object.hasOwn(values, key)) storage.setItem(key, values[key] as string);
    }
  } catch (error) {
    for (const key of WORKSPACE_BACKUP_CLIENT_KEYS) storage.removeItem(key);
    for (const key of WORKSPACE_BACKUP_CLIENT_KEYS) {
      if (original[key] !== undefined) storage.setItem(key, original[key]);
    }
    for (const [key, value] of originalDrafts) {
      if (value !== null) storage.setItem(key, value);
    }
    throw error;
  }
}
