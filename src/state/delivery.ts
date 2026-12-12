// The last delivery report a thread received (P0's `turn.delivery`): what a work item finished, what is left, how to
// verify it and what comes next. Held per thread outside the app reducer, like turn-status, so a live frame re-renders
// only the chat that shows that thread. A new turn clears the old card, because it no longer describes the thread.
import { useSyncExternalStore } from "react";

import type { DeliveryReport, RuntimeEvent } from "../../shared/runtime-events";

export interface ThreadDelivery {
  turnId?: string;
  report: DeliveryReport;
  at: number;
}

const MAX_THREADS = 500;
const deliveries = new Map<string, ThreadDelivery>();
const listeners = new Map<string, Set<() => void>>();

function put(threadId: string, next: ThreadDelivery | undefined): void {
  const current = deliveries.get(threadId);
  if (!current && !next) return;
  if (current && next && current.turnId === next.turnId && current.at === next.at) return;
  deliveries.delete(threadId);
  if (next) {
    deliveries.set(threadId, next);
    if (deliveries.size > MAX_THREADS) deliveries.delete(deliveries.keys().next().value!);
  }
  for (const listener of Array.from(listeners.get(threadId) ?? [])) listener();
}

/** One live runtime frame: a delivery becomes the thread's card; the next turn clears it. */
export function noteDeliveryEvent(event: RuntimeEvent): void {
  if (event.type === "turn.delivery") {
    put(event.threadId, { ...(event.turnId ? { turnId: event.turnId } : {}), report: event.report, at: Date.now() });
  } else if (event.type === "turn.started") {
    put(event.threadId, undefined);
  }
}

export function dismissDelivery(threadId: string): void {
  put(threadId, undefined);
}

export function threadDelivery(threadId: string | null | undefined): ThreadDelivery | undefined {
  return threadId ? deliveries.get(threadId) : undefined;
}

function subscribe(threadId: string, listener: () => void): () => void {
  let set = listeners.get(threadId);
  if (!set) { set = new Set(); listeners.set(threadId, set); }
  set.add(listener);
  return () => {
    set!.delete(listener);
    if (!set!.size) listeners.delete(threadId);
  };
}

export function useThreadDelivery(threadId: string | null | undefined): ThreadDelivery | undefined {
  return useSyncExternalStore(
    (listener) => (threadId ? subscribe(threadId, listener) : () => {}),
    () => threadDelivery(threadId),
    () => undefined,
  );
}
