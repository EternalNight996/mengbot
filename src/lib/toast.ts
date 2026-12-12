// A short-lived message at the window's corner: the app's one way of saying "done" without a dialog or a status line
// that stays on screen. The host renders them; anything may call showToast.
export type ToastTone = "ok" | "info";

export interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  ms: number;
}

const listeners = new Set<() => void>();
const EMPTY: readonly ToastItem[] = Object.freeze([]);
let items: readonly ToastItem[] = EMPTY;
let nextId = 1;

function publish(next: readonly ToastItem[]): void {
  items = next;
  for (const listener of listeners) listener();
}

/** Shows one message in the middle of the window for two seconds by default, one at a time. */
export function showToast(text: string, options: { tone?: ToastTone; ms?: number } = {}): number {
  const id = nextId++;
  const ms = options.ms ?? 2_000;
  publish([{ id, text, tone: options.tone ?? "ok", ms }, ...items].slice(0, 3));
  if (typeof window !== "undefined") {
    window.setTimeout(() => dismissToast(id), ms);
  }
  return id;
}

export function dismissToast(id: number): void {
  if (!items.some((item) => item.id === id)) return;
  publish(items.filter((item) => item.id !== id));
}

export function toastItems(): readonly ToastItem[] {
  return items;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam: start with nothing on screen. */
export function resetToastsForTests(): void {
  publish(EMPTY);
}
