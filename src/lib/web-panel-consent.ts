// A pinned page frames someone else's site, and that site runs its own scripts with the window's own storage and
// network. The first visit to an origin therefore asks once, and the answer is kept per origin: the same site is not
// asked twice, a different one is. Renderer-only, like the panel list itself.
export const WEB_PANEL_CONSENT_KEY = "mengbot-web-panel-consent";

type Store = Pick<Storage, "getItem" | "setItem">;

/** The origin a URL frames under, or null when the URL is not one a panel may hold. */
export function panelOrigin(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.origin : null;
  } catch {
    return null;
  }
}

function storage(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Every origin the person has allowed, read defensively: a corrupt value reads as nothing allowed. */
export function readAllowedOrigins(store: Store | undefined = storage()): string[] {
  let raw: string | null = null;
  try {
    raw = store?.getItem(WEB_PANEL_CONSENT_KEY) ?? null;
  } catch {
    return [];
  }
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === "string" && entry !== ""))];
}

/** Whether this site may be framed in a panel already. */
export function hasPanelConsent(url: string, store: Store | undefined = storage()): boolean {
  const origin = panelOrigin(url);
  return origin !== null && readAllowedOrigins(store).includes(origin);
}

/** Records the answer; a second allow for the same origin changes nothing. */
export function grantPanelConsent(url: string, store: Store | undefined = storage()): void {
  const origin = panelOrigin(url);
  if (origin === null) return;
  const next = readAllowedOrigins(store);
  if (next.includes(origin)) return;
  next.push(origin);
  try {
    store?.setItem(WEB_PANEL_CONSENT_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the answer holds for this mount only.
  }
}

/** Forgets one origin, so the next visit asks again (used when a panel is removed or re-pointed). */
export function revokePanelConsent(url: string, store: Store | undefined = storage()): void {
  const origin = panelOrigin(url);
  if (origin === null) return;
  const next = readAllowedOrigins(store).filter((entry) => entry !== origin);
  try {
    store?.setItem(WEB_PANEL_CONSENT_KEY, JSON.stringify(next));
  } catch {
    // Nothing to do when storage is blocked.
  }
}
