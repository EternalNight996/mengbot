// The one app market panel's open state and chosen section, shared by the sidebar's fixed entry and the command
// palette. Window chrome, not workspace data, so it lives here instead of the workspace reducer.
import { useSyncExternalStore } from "react";

/** The shelves the panel keeps together: templates, skills, plugins (apps + MCP servers), and official workbenches. */
export type MarketHubTab = "skills" | "plugins" | "templates" | "workbenches";

/** Old tab ids and deep links: apps and mcp are both plugins now, landing on their own segment of the plugins page. */
export type MarketHubLegacyTab = "apps" | "mcp";
export type MarketHubTabInput = MarketHubTab | MarketHubLegacyTab;

/** The filter inside the plugins page: all plugins, apps only, or MCP servers only. */
export type MarketHubPluginSegment = "all" | "apps" | "mcp";

export interface MarketHubState {
  open: boolean;
  tab: MarketHubTab;
  segment: MarketHubPluginSegment;
}

const CLOSED: MarketHubState = { open: false, tab: "templates", segment: "all" };
let state: MarketHubState = CLOSED;
const listeners = new Set<() => void>();

function set(next: MarketHubState): void {
  if (state.open === next.open && state.tab === next.tab && state.segment === next.segment) return;
  state = next;
  for (const listener of listeners) listener();
}

function resolve(tab: MarketHubTabInput): { tab: MarketHubTab; segment: MarketHubPluginSegment } {
  if (tab === "apps") return { tab: "plugins", segment: "apps" };
  if (tab === "mcp") return { tab: "plugins", segment: "mcp" };
  if (tab === "plugins") return { tab: "plugins", segment: "all" };
  return { tab, segment: "all" };
}

/** Opens the panel, on the given section (templates by default); legacy "apps"/"mcp" land on the plugins page. */
export function openMarketHub(tab: MarketHubTabInput = "templates"): void {
  set({ open: true, ...resolve(tab) });
}

/** Moves between the panel's sections from elsewhere, opening it if it is not on screen. */
export function selectMarketHubTab(tab: MarketHubTabInput): void {
  set({ open: true, ...resolve(tab) });
}

/** Switches the plugins page filter without leaving it. */
export function selectMarketHubSegment(segment: MarketHubPluginSegment): void {
  set({ open: true, tab: "plugins", segment });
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
