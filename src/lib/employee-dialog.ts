// The employee dialog has one opener, so the sidebar’s “＋ 新建员工”, an AI card’s “新建桌面端员工” and any future entry
// all land on the same three type cards. Small on purpose: state, listeners, nothing else.
import { useSyncExternalStore } from "react";
import type { ClientEmployeeKind } from "../../shared/client-employee";

export interface EmployeeDialogState {
  open: boolean;
  /** The kind a card already knows; the dialog opens with it selected. */
  kind?: ClientEmployeeKind | null;
  onCreated?: (bot: never) => void;
}

let current: EmployeeDialogState = { open: false };
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const snapshot = (): EmployeeDialogState => current;

export function openEmployeeDialog(options: Omit<EmployeeDialogState, "open"> = {}): void {
  current = { open: true, ...options };
  emit();
}

export function closeEmployeeDialog(): void {
  if (!current.open) return;
  current = { open: false };
  emit();
}

export function useEmployeeDialog(): EmployeeDialogState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Test seam: the dialog’s state without rendering the host. */
export function employeeDialogSnapshot(): EmployeeDialogState {
  return current;
}
