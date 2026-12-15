import type { LocaleKey } from "@/locales";

/** What the main area says while there is no chat to show. `hydrated`: the bots have loaded at least once; `updating`:
 * the window just reloaded My Cloud's page for its newer version (the desktop app says so as the page loads);
 * `developer`: a developer's build, the only one that names the command which starts a server. "No bots yet" only once
 * the bots have loaded and there are none. */
export function loadingLine({ connected, hydrated, updating = window.ogb?.home?.updating === true, developer, desktop = typeof window !== "undefined" && Boolean(window.ogb?.workspaces) }: {
  connected: boolean; hydrated: boolean; updating?: boolean; developer: boolean;
  /** The desktop app's local server: nothing is being paired, it is just starting up. */
  desktop?: boolean;
}): { text: LocaleKey; busy: boolean; command: boolean } {
  if (connected && hydrated) return { text: "app.loading.noBots", busy: false, command: false };
  // "Connecting to your bots" is a paired-device sentence; on this computer the window is waiting for its own
  // local server's first snapshot, and saying it is connecting to bots makes it sound like it needs a device.
  const waiting: LocaleKey = desktop ? "app.loading.starting" : "app.loading.connecting";
  return { text: updating && !hydrated ? "app.loading.updating" : waiting, busy: true, command: developer && !connected };
}
