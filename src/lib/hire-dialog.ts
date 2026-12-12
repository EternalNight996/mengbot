// 侧栏「新建机器人」等入口原本会立刻建一个空角色，绕过商城检索。现在它们只负责打开同一个
// 新建角色对话框：检索、近似提取和硬门槛都在对话框里完成。
import { useSyncExternalStore } from "react";
import type { Bot } from "@/state/store";

export interface HireDialogState {
  open: boolean;
  section?: string;
  seed?: string;
  onCreated?: (bot: Bot) => void;
}

let current: HireDialogState = { open: false };
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const snapshot = (): HireDialogState => current;

export function openHireDialog(options: Omit<HireDialogState, "open"> = {}): void {
  current = { open: true, ...options };
  emit();
}

export function closeHireDialog(): void {
  if (!current.open) return;
  current = { open: false };
  emit();
}

export function useHireDialog(): HireDialogState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Test seam: the dialog's current state without rendering the host. */
export function hireDialogSnapshot(): HireDialogState {
  return current;
}
