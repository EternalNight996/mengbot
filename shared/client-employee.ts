/**
 * One desktop client, one employee.
 *
 * A person does not "host" anything: they create an employee whose turns a desktop client runs. The employee owns
 * the connection, the working folder inside that client and the model note; the AI settings page keeps only what
 * belongs to the AI (sign-in, version, models).
 *
 * Everything here is pure: shared by the server (creation, migration) and the screens (type cards, status rows), so
 * both sides read one rule and no second truth is invented.
 */

import { BOT_NAME_POOL_ZH } from "./bot-name-pools.ts";

/** The clients an employee can run in. A kind is stored on the bot (`clientKind`), never on a settings switch. */
export const CLIENT_EMPLOYEE_KINDS = ["dshDesktop", "dshGui", "codexDesktop"] as const;
export type ClientEmployeeKind = (typeof CLIENT_EMPLOYEE_KINDS)[number];

/** Offered in the type list, creatable only where the app can really run: Codex is a placeholder this release. */
export const WIRED_CLIENT_KINDS: readonly ClientEmployeeKind[] = ["dshDesktop", "dshGui"];

/** The engine driver each client ships as, so an employee and its engine row name the same program. */
export const CLIENT_DRIVER_KINDS: Readonly<Record<ClientEmployeeKind, string>> = {
  dshDesktop: "dshDesktop",
  dshGui: "dshGui",
  codexDesktop: "codexDesktop",
};

/** The client’s own name for itself: the employee is named after it. */
export const CLIENT_DISPLAY_NAMES: Readonly<Record<ClientEmployeeKind, string>> = {
  dshDesktop: "DeepSeek Harness",
  dshGui: "deepseek 桌面端",
  codexDesktop: "Codex",
};

/** Where a new employee’s own folder sits, under the person’s Documents: one folder per employee. */
export const CLIENT_EMPLOYEE_FOLDER: Readonly<Record<ClientEmployeeKind, string>> = {
  dshDesktop: "DeepSeek Harness",
  dshGui: "DeepSeek Harness",
  codexDesktop: "Codex",
};

/** The installer page for a client, when its engine row cannot name one (no row yet, or not installed). */
export const CLIENT_INSTALL_PAGE: Readonly<Record<ClientEmployeeKind, string | null>> = {
  dshDesktop: "https://www.deepseek.com/harness",
  dshGui: "https://www.deepseek.com/harness",
  codexDesktop: null,
};

/** A connection nobody proved for this long is not a connection: the card says so instead of guessing. */
export const CLIENT_PROOF_STALE_MS = 30_000;

export function isClientEmployeeKind(value: unknown): value is ClientEmployeeKind {
  return typeof value === "string" && (CLIENT_EMPLOYEE_KINDS as readonly string[]).includes(value);
}

/** True for a client this release can really connect; the others are listed and refused. */
export function isWiredClientKind(kind: ClientEmployeeKind): boolean {
  return WIRED_CLIENT_KINDS.includes(kind);
}

/** What the bot stores. Anything that is not a client kind is no client at all (a MengBot employee). */
export function normalizeClientKind(value: unknown): ClientEmployeeKind | null {
  return isClientEmployeeKind(value) ? value : null;
}

/** The client an employee runs in, or null for a MengBot employee. */
export function clientEmployeeKindOf(bot: { clientKind?: unknown } | null | undefined): ClientEmployeeKind | null {
  return normalizeClientKind(bot?.clientKind);
}

/** A bot whose turns a desktop client runs: its look, its status row and its model note all follow from this. */
export function isClientEmployee(bot: { clientKind?: unknown } | null | undefined): boolean {
  return clientEmployeeKindOf(bot) !== null;
}

export function clientDisplayName(kind: ClientEmployeeKind): string {
  return CLIENT_DISPLAY_NAMES[kind];
}

/** The engine row a client’s employee is bound to (the desktop app’s own instance), or null when the kind has none. */
export function clientDriverKind(kind: ClientEmployeeKind): string {
  return CLIENT_DRIVER_KINDS[kind];
}

/** Case-insensitive, because two employees named “deepseek 小梦” and “DeepSeek 小梦” are one name to a person. */
const sameName = (left: string, right: string): boolean => left.trim().toLowerCase() === right.trim().toLowerCase();

/** The brand a client employee wears in front of its given name: “deepseek 小梦”, “codex 小星”. */
export const CLIENT_EMPLOYEE_BRAND: Readonly<Record<ClientEmployeeKind, string>> = {
  dshDesktop: "deepseek",
  dshGui: "deepseek",
  codexDesktop: "codex",
};

/** Given names handed to client employees, in order: “小梦” first, then the pool MengBot employees are named from. */
const CLIENT_EMPLOYEE_GIVEN_NAMES: readonly string[] = ["小梦", ...BOT_NAME_POOL_ZH];

/** The old default, handed out before employees were given personal names; only these are renamed once at boot. */
export function isLegacyClientEmployeeName(name: string): boolean {
  return /^(?:deepseek harness|codex)(?: \d+)?$/i.test(name.trim());
}

/**
 * The default name of a new employee: a brand and a given name, like a colleague — “deepseek 小梦”. Each employee of
 * a client takes the next free name from the pool (“deepseek 小星”), so two rows never read the same in the sidebar.
 */
export function clientEmployeeName(input: {
  kind: ClientEmployeeKind;
  /** Kept for callers describing the client; the personal name comes from the kind’s brand and the shared pool. */
  clientName?: string | null;
  /** Names already used in this place, in any order. */
  taken?: readonly string[];
}): string {
  const brand = CLIENT_EMPLOYEE_BRAND[input.kind];
  const taken = (input.taken ?? []).map((name) => name.trim()).filter(Boolean);
  for (const given of CLIENT_EMPLOYEE_GIVEN_NAMES) {
    const candidate = `${brand} ${given}`;
    if (!taken.some((name) => sameName(name, candidate))) return candidate;
  }
  for (let serial = 2; serial < 1_000; serial += 1) {
    for (const given of CLIENT_EMPLOYEE_GIVEN_NAMES) {
      const candidate = `${brand} ${given} ${serial}`;
      if (!taken.some((name) => sameName(name, candidate))) return candidate;
    }
  }
  return `${brand} ${CLIENT_EMPLOYEE_GIVEN_NAMES[0]}`;
}

/** A folder name a client accepts everywhere: no separators, no characters Windows refuses, no trailing dots. */
export function safeEmployeeFolderName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex -- a control character can never appear in a folder name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
  return cleaned || "employee";
}

/**
 * Each employee gets its own folder inside the client: `${root}/${name}`. A second employee never lands in the
 * first one’s folder, which is what “a new employee is a new inside-the-client folder” means.
 */
export function clientEmployeeWorkspace(input: { root: string; name: string; separator?: string }): string {
  const separator = input.separator ?? "/";
  const root = input.root.replace(/[\\/]+$/, "");
  return `${root}${separator}${safeEmployeeFolderName(input.name)}`;
}

export type ClientLinkState = "connected" | "disconnected";

/**
 * What an employee’s status row says, from evidence alone: an employee whose client is not there, or whose proof is
 * older than the window, is disconnected. Nothing is stored — the row is derived every time it is drawn.
 */
export function clientLinkState(input: {
  /** An employee linked to its client at all (a MengBot employee never is). */
  linked: boolean;
  /** The client is installed on this computer. */
  installed: boolean;
  /** Epoch ms of the last proof either side gave; null when no proof exists. */
  lastProofAt: number | null;
  now: number;
}): ClientLinkState {
  if (!input.linked || !input.installed) return "disconnected";
  const fresh = input.lastProofAt !== null && input.now - input.lastProofAt <= CLIENT_PROOF_STALE_MS;
  return fresh ? "connected" : "disconnected";
}

/** The marker a migrated employee keeps, so the change can be traced back to the switch it replaced. */
export interface ClientEmployeeMigrationMark {
  /** The switch that used to live in Settings → AI. */
  clientHosted: true;
  /** Epoch ms of the migration. */
  at: number;
}

export interface ClientHostedMigrationPlan {
  /** The settings flag was there: the stored copy must be rewritten even when no employee is added. */
  clearsFlag: boolean;
  /** The employee to create, when this place has none for that client yet. */
  employee?: {
    name: string;
    clientKind: "dshDesktop";
    clientWorkspace: string;
    migratedFrom: ClientEmployeeMigrationMark;
  };
}

/**
 * The removed switch, turned into an employee.
 *
 * A place that had “由客户端托管” on ran every turn in the DeepSeek Harness app; that is exactly what a DeepSeek
 * Harness employee is now, so the migration creates one and clears the flag. A place that already has such an
 * employee only loses the flag. Nothing else in the AI settings is touched, and the marker on the employee is what
 * makes the change reversible.
 */
export function planClientHostedMigration(input: {
  /** The stored AI settings; only `clientHosted` is read. */
  ai: { clientHosted?: unknown } | null | undefined;
  /** The bots this place has, to name the new one and to avoid a second employee for one client. */
  bots: readonly { name?: string; clientKind?: unknown }[];
  /** Epoch ms, so the marker is reproducible in tests. */
  at: number;
  /** The client as this computer names it, when it is known. */
  clientName?: string | null;
  /** Where employee folders live, e.g. the person’s Documents folder. */
  workspaceRoot: string;
  separator?: string;
}): ClientHostedMigrationPlan {
  if (input.ai?.clientHosted !== true) return { clearsFlag: false };
  const already = input.bots.some((bot) => clientEmployeeKindOf(bot) === "dshDesktop");
  if (already) return { clearsFlag: true };
  const name = clientEmployeeName({
    kind: "dshDesktop",
    clientName: input.clientName,
    taken: input.bots.map((bot) => bot.name ?? ""),
  });
  return {
    clearsFlag: true,
    employee: {
      name,
      clientKind: "dshDesktop",
      clientWorkspace: clientEmployeeWorkspace({ root: input.workspaceRoot, name, separator: input.separator }),
      migratedFrom: { clientHosted: true, at: input.at },
    },
  };
}

/** Which employee a desktop AI card shows as bound: the first one running in that client. */
export function boundEmployee<T extends { clientKind?: unknown }>(bots: readonly T[], kind: ClientEmployeeKind): T | null {
  return bots.find((bot) => clientEmployeeKindOf(bot) === kind) ?? null;
}

/** Every employee running in that client: one per workspace, in the order the sidebar lists them. */
export function boundEmployees<T extends { clientKind?: unknown }>(bots: readonly T[], kind: ClientEmployeeKind): T[] {
  return bots.filter((bot) => clientEmployeeKindOf(bot) === kind);
}
