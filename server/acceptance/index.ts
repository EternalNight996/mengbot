import { checkCommand } from "./command.ts";
import { checkFile } from "./file.ts";
import { checkHttp } from "./http.ts";
import type { AcceptanceContext, AcceptanceDefinition, AcceptanceResult } from "./types.ts";

export const ACCEPTANCE_TIMEOUT_MS = 20_000;

/**
 * Check one work item's acceptance. Never throws: a check that cannot run is a failed check with its reason, so the
 * caller can hand the gap to the next attempt instead of losing the turn to an exception.
 */
export async function runAcceptance(definition: AcceptanceDefinition, context: AcceptanceContext): Promise<AcceptanceResult> {
  const timeoutMs = definition.timeoutMs ?? ACCEPTANCE_TIMEOUT_MS;
  switch (definition.kind) {
    case "command":
      return checkCommand(definition.spec, context.cwd, timeoutMs, context.run);
    case "http":
      return checkHttp(definition.spec, timeoutMs, context.fetchPage);
    case "file":
      return checkFile(definition.spec, context.cwd);
    case "human":
      return { ok: false, pending: true, detail: definition.spec.trim() || "needs a person to confirm" };
    default:
      return { ok: false, detail: `unknown acceptance kind: ${String((definition as { kind?: unknown }).kind)}` };
  }
}

export type { AcceptanceContext, AcceptanceDefinition, AcceptanceKind, AcceptanceResult } from "./types.ts";
