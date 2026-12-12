// The Apps catalog's one read: the Apps panel (PluginsPanel) and the app market panel both list the same catalog, so
// both ask through here instead of each keeping its own copy of the request.
import { api } from "@/state/store";
import type { ToolkitCard } from "@/components/ServiceIcon";

/** What the catalog endpoint answers. Fields the caller does not use stay unknown on purpose. */
export interface AppCatalogAnswer {
  cards: ToolkitCard[];
  source?: "api" | "curated";
  region?: "cn" | "global";
  configured?: boolean;
  mode?: "managed" | "self-hosted" | "unavailable";
  setup?: unknown;
  pagination?: unknown;
}

let inFlight: Promise<AppCatalogAnswer> | null = null;

/** The catalog, read once per moment: concurrent callers share the same request; a failed read is not remembered. */
export function loadAppCatalog(): Promise<AppCatalogAnswer> {
  if (inFlight) return inFlight;
  const read = api("/api/connectors/catalog")
    .then((raw: unknown) => {
      const value = (raw ?? {}) as AppCatalogAnswer;
      return { ...value, cards: Array.isArray(value.cards) ? value.cards : [] };
    })
    .finally(() => {
      if (inFlight === read) inFlight = null;
    });
  inFlight = read;
  return read;
}

/** Test seam: forget the request in flight. */
export function resetAppCatalogForTests(): void {
  inFlight = null;
}
