/**
 * An acceptance definition is how a work item says "done" in a way a machine can check: a command that exits 0, a
 * page that answers with the expected text, a file that exists, or a person confirming on a card.
 *
 * Nothing here runs a turn. `runAcceptance` is one async call the runtime makes when a turn claims it finished, and
 * its answer decides whether the work item is `completed` or gets one more attempt with the gap named.
 */
export type AcceptanceKind = "command" | "http" | "file" | "human";

export interface AcceptanceDefinition {
  kind: AcceptanceKind;
  /**
   * - command: the shell command line, run in the work item's cwd;
   * - http: `https://host/path`, optionally `https://host/path | text the page must contain`;
   * - file: a path, absolute or relative to the work item's cwd;
   * - human: the question to put on the confirmation card.
   */
  spec: string;
  /** How long a check may take before it counts as failed. Defaults to 20s (command/http) or 0 (file/human). */
  timeoutMs?: number;
}

export interface AcceptanceResult {
  /** True only when the check passed. */
  ok: boolean;
  /** One short line for the person and for the next attempt: what was checked and what came back. */
  detail: string;
  /** The check needs a person (human, or a command the harness may not run unattended): not a failure, not a pass. */
  pending?: boolean;
}

export interface AcceptanceContext {
  /** Where relative paths and commands run: the work item's own directory, else the process's. */
  cwd: string;
  /** The command runner, injectable so tests never spawn a real shell for the happy path. */
  run?: (command: string, cwd: string, timeoutMs: number) => Promise<{ code: number | null; output: string; timedOut?: boolean }>;
  /** The page fetcher, injectable for the same reason. */
  fetchPage?: (url: string, timeoutMs: number) => Promise<{ status: number; body: string }>;
}
