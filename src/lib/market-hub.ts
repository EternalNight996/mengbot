// The one app market panel's open state and chosen section, shared by the sidebar's fixed entry and the command
// palette. Window chrome, not workspace data, so it lives here instead of the workspace reducer.
import { useSyncExternalStore } from "react";

/** The shelves the panel keeps together: templates, skills, apps, MCP servers, and official declarative workbenches. */
export type MarketHubTab = "skills" | "apps" | "templates" | "mcp" | "workbenches";

export interface MarketHubState {
  open: boolean;
  tab: MarketHubTab;
}

const CLOSED: MarketHubState = { open: false, tab: "templates" };
let state: MarketHubState = CLOSED;
const listeners = new Set<() => void>();

function set(next: MarketHubState): void {
  if (state.open === next.open && state.tab === next.tab) return;
  state = next;
  for (const listener of listeners) listener();
}

/** Opens the panel, on the given section (templates by default, where the workflow packs lead); every entry point
 * lands where a person expects. */
export function openMarketHub(tab: MarketHubTab = "templates"): void {
  set({ open: true, tab });
}

/** Moves between the panel's sections from elsewhere, opening it if it is not on screen. */
export function selectMarketHubTab(tab: MarketHubTab): void {
  set({ open: true, tab });
}

export function closeMarketHub(): void {
  if (!state.open) return;
  set({ ...state, open: false });
}

/** Test seam: start closed, the way a fresh window does. */
export function resetMarketHubForTests(): void {
  state = CLOSED;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMarketHub(): MarketHubState {
  return useSyncExternalStore(subscribe, () => state, () => CLOSED);
}
