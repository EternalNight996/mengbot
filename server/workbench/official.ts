// The host's authoritative installed workbench registry (official packages only in phase 1).
import { createOfficialWorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
import { serverVersion } from "../environment.ts";
import { OFFICIAL_SHORT_VIDEO_COPY } from "./official-copy.ts";

/**
 * Canonical host copy for the shipped workbench. The host does not know the browser's active locale, so the
 * binding, the task title and the prompt use the English source strings rather than raw i18n keys. The UI may
 * localize a purely visual label, but policy text must never depend on client-provided translations.
 *
 * The copy lives in official-copy.ts as plain data: the packaged server bundles only `server.*` locale keys,
 * so reading src/locales/en.json here would lose the strings in a packaged build and breaks the locale guard.
 */
const OFFICIAL_COPY: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(OFFICIAL_SHORT_VIDEO_COPY).map(([key, value]) => [`workbench.official.shortVideo.${key}`, value]),
);

/** Resolves an official copy key to its canonical host text; anything unknown stays an explicit key. */
export function officialWorkbenchCopy(key: string): string {
  return OFFICIAL_COPY[key] ?? key;
}

/** Shared by the launch route and every turn, so both resolve the same installed manifest. */
export const workbenchRegistry = createOfficialWorkbenchRegistry(workbenchHostFacts(serverVersion()), officialWorkbenchCopy);
