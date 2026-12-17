/**
 * The removed “由客户端托管” switch, migrated once at startup.
 *
 * A place that had the switch on runs its turns in the DeepSeek Harness app. That is what an employee assigned to
 * that client is now, so the migration creates one (named after the client, with its own folder inside it), and then
 * takes the switch out of the settings. The flag is left out of the stored copy rather than kept as `false`, so a
 * settings window opened before this boot cannot write it back.
 *
 * Rollback: the created employee carries `migratedFrom`, so the change is traceable — deleting that employee and
 * restoring the flag is the way back. Nothing else in the AI settings is touched.
 */
import {
  planClientHostedMigration,
  type ClientEmployeeMigrationMark,
} from "../../shared/client-employee.ts";
import { defaultClientWorkspaceRoot } from "./client-employee.ts";

export interface ClientHostedEmployeeDraft {
  name: string;
  clientKind: "dshDesktop";
  clientWorkspace: string;
  migratedFrom: ClientEmployeeMigrationMark;
}

export interface ClientHostedMigrationDeps {
  /** The stored AI settings, read once at startup. */
  ai: { clientHosted?: unknown } | null | undefined;
  /** The bots in this place: what the new employee is named after and what keeps a second one from appearing. */
  bots: readonly { id: string; name?: string; clientKind?: unknown }[];
  /** Creates the employee and returns its id, or throws — a failed create leaves the flag in place. */
  create(employee: ClientHostedEmployeeDraft): string;
  /** Stores the settings without the flag. */
  clearFlag(): void;
  /** Epoch ms; injected so a test can assert the marker. */
  at: number;
  /** The client as this computer names it, when it is known. */
  clientName?: string | null;
  /** Test seam; the person’s Documents folder otherwise. */
  workspaceRoot?: string;
}

export interface ClientHostedMigrationReport {
  /** The switch was there and is now gone from the stored settings. */
  cleared: boolean;
  /** The employee the switch became, when one was created. */
  created?: { id: string; name: string };
}

export function migrateClientHostedEmployee(deps: ClientHostedMigrationDeps): ClientHostedMigrationReport {
  const plan = planClientHostedMigration({
    ai: deps.ai,
    bots: deps.bots,
    at: deps.at,
    clientName: deps.clientName,
    workspaceRoot: deps.workspaceRoot ?? defaultClientWorkspaceRoot("dshDesktop"),
  });
  if (!plan.clearsFlag) return { cleared: false };
  if (!plan.employee) {
    deps.clearFlag();
    return { cleared: true };
  }
  // Create first: a throw here leaves both the flag and the settings exactly as they were.
  const id = deps.create(plan.employee);
  deps.clearFlag();
  return { cleared: true, created: { id, name: plan.employee.name } };
}
