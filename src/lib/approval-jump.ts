// "Take me to the decision": the monitoring board asks the open conversation to scroll its pending approval into
// view. Window chrome, not workspace data — a request with a counter, so asking twice scrolls twice.
import { useSyncExternalStore } from "react";

export interface ApprovalJump {
  threadId: string;
  nonce: number;
}

let current: ApprovalJump | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Ask the conversation on `threadId` to bring its pending approval into view. */
export function requestApprovalJump(threadId: string): void {
  if (!threadId) return;
  current = { threadId, nonce: (current?.nonce ?? 0) + 1 };
  notify();
}

/** What the chat should answer; exported so tests can read it without React. */
export function currentApprovalJump(): ApprovalJump | null {
  return current;
}

export function useApprovalJump(): ApprovalJump | null {
  return useSyncExternalStore(subscribe, currentApprovalJump, () => null);
}

/** Test seam: start with nothing asked. */
export function resetApprovalJumpForTests(): void {
  current = null;
}
