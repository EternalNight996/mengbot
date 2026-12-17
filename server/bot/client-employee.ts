/**
 * The server’s half of "one desktop client = one employee": what a request may say about the employee it creates,
 * and which folder that employee works in.
 *
 * The rules themselves live in `shared/client-employee.ts`; this file only turns a request body into those fields and
 * refuses what cannot work (a client this release cannot run, a folder that is not an absolute path, a folder field
 * with no client beside it).
 */
import { homedir } from "node:os";
import { isAbsolute, join, parse, resolve } from "node:path";

import {
  CLIENT_EMPLOYEE_FOLDER,
  clientEmployeeName,
  clientEmployeeWorkspace,
  isLegacyClientEmployeeName,
  isWiredClientKind,
  normalizeClientKind,
  type ClientEmployeeKind,
} from "../../shared/client-employee.ts";

/** A folder a client can really use, or the reason it cannot. Missing folders are fine: the client creates them. */
export type ClientWorkspaceCheck = { ok: true; clientWorkspace: string } | { ok: false; error: string };

/** Windows refuses these names outright, on any drive. */
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function validateClientWorkspacePath(input: unknown): ClientWorkspaceCheck {
  if (typeof input !== "string") return { ok: false, error: "clientWorkspace must be a folder path" };
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, error: "clientWorkspace must be a folder path" };
  if (trimmed.length > 900) return { ok: false, error: "clientWorkspace is too long" };
  if (trimmed.includes("\u0000")) return { ok: false, error: "clientWorkspace cannot contain a null character" };
  const expanded = trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\") ? homedir() + trimmed.slice(1) : trimmed;
  if (!isAbsolute(expanded)) return { ok: false, error: "clientWorkspace must be an absolute folder path" };
  const segments = expanded.split(/[\\/]+/).filter(Boolean);
  if (segments.some((segment) => segment === "..")) return { ok: false, error: "clientWorkspace cannot step out of its folder" };
  const resolved = resolve(expanded);
  if (resolved === parse(resolved).root) return { ok: false, error: "clientWorkspace cannot be a drive or a root" };
  const last = segments[segments.length - 1]!;
  if (WINDOWS_RESERVED.test(last.replace(/\.[^.]*$/, ""))) return { ok: false, error: `“${last}” is a name Windows reserves` };
  return { ok: true, clientWorkspace: resolved };
}

/** Where the client keeps the folders of the employees running in it. */
export function defaultClientWorkspaceRoot(kind: ClientEmployeeKind): string {
  return join(homedir(), "Documents", CLIENT_EMPLOYEE_FOLDER[kind]);
}

export function defaultClientWorkspace(kind: ClientEmployeeKind, name: string): string {
  return clientEmployeeWorkspace({ root: defaultClientWorkspaceRoot(kind), name, separator: process.platform === "win32" ? "\\" : "/" });
}

export type ClientEmployeeSetupCheck =
  | { ok: true; clientKind: ClientEmployeeKind | null; clientWorkspace: string | null }
  | { ok: false; error: string };

/**
 * The two employee fields of a creation request.
 *
 * A request that names no client is a MengBot employee, exactly as before. A request that names a client must also
 * end up with a folder: the one it sent, or the default for that client and employee name. Codex employees are
 * listed in the product but not connected yet, so creating one is refused here rather than pretending later.
 */
export function parseClientEmployeeSetup(input: {
  clientKind?: unknown;
  clientWorkspace?: unknown;
  /** The employee’s name, for the default folder. */
  name: string;
}): ClientEmployeeSetupCheck {
  if (input.clientKind === undefined || input.clientKind === null) {
    if (input.clientWorkspace !== undefined && input.clientWorkspace !== null && input.clientWorkspace !== "") {
      return { ok: false, error: "clientWorkspace needs a clientKind: a folder inside a client belongs to that client" };
    }
    return { ok: true, clientKind: null, clientWorkspace: null };
  }
  const kind = normalizeClientKind(input.clientKind);
  if (!kind) return { ok: false, error: "clientKind must be dshDesktop, dshGui or codexDesktop" };
  if (!isWiredClientKind(kind)) {
    return { ok: false, error: `${kind === "codexDesktop" ? "Codex" : "This client"} employees are not connected yet, so one cannot be created` };
  }
  if (input.clientWorkspace === undefined || input.clientWorkspace === null || input.clientWorkspace === "") {
    return { ok: true, clientKind: kind, clientWorkspace: defaultClientWorkspace(kind, input.name) };
  }
  const folder = validateClientWorkspacePath(input.clientWorkspace);
  if (!folder.ok) return { ok: false, error: folder.error };
  return { ok: true, clientKind: kind, clientWorkspace: folder.clientWorkspace };
}

/** The name a company-wide default may suggest for a client’s employee: a brand and a given name (“deepseek 小梦”). */
export function newClientEmployeeName(input: { kind: ClientEmployeeKind; clientName?: string | null; taken: readonly string[] }): string {
  return clientEmployeeName({ kind: input.kind, clientName: input.clientName, taken: input.taken });
}

/**
 * A one-time tidy at boot: client employees still carrying the old default name (“DeepSeek Harness”, “DeepSeek Harness
 * 2”) are given the new kind of name (“deepseek 小梦”, “deepseek 小星”). Employees a person named themselves are never
 * touched, and a renamed employee keeps its folder, threads and history — only the label changes.
 */
export function renameLegacyClientEmployees(
  bots: readonly { id: string; name: string; clientKind?: unknown }[],
  rename: (id: string, name: string) => void,
): { id: string; from: string; to: string }[] {
  const taken = bots.map((bot) => bot.name);
  const renamed: { id: string; from: string; to: string }[] = [];
  for (const bot of bots) {
    const kind = normalizeClientKind(bot.clientKind);
    // Read the label once: renaming can write straight into the live bot record, and the index below needs the old one.
    const from = bot.name;
    if (!kind || !isLegacyClientEmployeeName(from)) continue;
    const next = clientEmployeeName({ kind, taken });
    if (next === from) continue;
    rename(bot.id, next);
    const index = taken.indexOf(from);
    if (index >= 0) taken[index] = next;
    else taken.push(next);
    renamed.push({ id: bot.id, from, to: next });
  }
  return renamed;
}
