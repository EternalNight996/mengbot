import { existsSync } from "node:fs";
import { join } from "node:path";

import { runAcceptance } from "../acceptance/index.ts";
import { TASK_WORKSPACES_DIR, workspaceDir } from "../workspace.ts";
import type { HandoffView } from "../coordinator.ts";
import type { DirectTurnOutcome } from "./chat-misc.ts";

/** Where the work item actually runs: its task workspace, else the bot's own workspace, else the process directory.
 * A file acceptance has to look where the assignee worked, not where the server happened to start. */
function workCwd(node: HandoffView): string {
  if (node.botId && node.threadId) {
    const task = join(TASK_WORKSPACES_DIR, node.botId, node.threadId);
    if (existsSync(task)) return task;
  }
  if (node.botId) {
    const own = workspaceDir(node.botId);
    if (existsSync(own)) return own;
  }
  return process.env.MB_WORKDIR?.trim() || process.cwd();
}

/**
 * A work item that declared an acceptance is not "done" until the check passes. A failed check becomes the next
 * attempt's note (the runtime counts that attempt and, past three, fails the item for good); a check that needs a
 * person is never a failure, so it never blocks the delivery.
 *
 * Kept out of chat.ts so the gate can be tested without loading the whole runtime, and so chat.ts does not grow for it.
 */
export async function acceptanceGap(node: HandoffView, result: DirectTurnOutcome): Promise<DirectTurnOutcome> {
  const acceptance = node.acceptance;
  if (!acceptance || !result.ok || result.cap || result.stalled || result.cards) return result;
  const checked = await runAcceptance(acceptance, { cwd: workCwd(node) });
  if (checked.ok) return { ...result, acceptanceResult: { ok: true, detail: checked.detail, at: Date.now() } };
  if (checked.pending) {
    // A person has to look: not a pass, not a failure. Recorded so the state is visible, and never a reason to redo work.
    return { ...result, acceptanceResult: { ok: true, pending: true, detail: `needs a person: ${checked.detail}`, at: Date.now() } };
  }
  return {
    ...result, ok: false,
    acceptanceResult: { ok: false, detail: checked.detail, at: Date.now() },
    cap: { note: `The acceptance check failed: ${checked.detail}. Fix only this gap, then finish.` },
  };
}
