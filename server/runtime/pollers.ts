// server/runtime/pollers.ts
// 自包含小包（闭包无 let、无外部 import）。

export type DirectTurnDispatchClaim = {
  id: string;
  botId: string;
  threadId: string;
  phase: "setup" | "dispatching";
  /** Epoch ms the claim was taken. A claim with no running task behind it is a leak once this is old. */
  startedAt: number;
};

export const directTurnDispatchClaims = new Map<string, DirectTurnDispatchClaim>();

/** A dispatch claim older than this, with no running task behind it, is a leak rather than a turn. */
export const DIRECT_CLAIM_TTL_MS = 60_000;

/** The claim only counts while something is really running: a live task keeps it, however long the turn is; an
 * orphaned claim (a dispatch that never settled) stops counting at the TTL, which is what used to leave a thread
 * looking busy forever. */
export function liveDirectClaim(claim: DirectTurnDispatchClaim | undefined, busy: boolean, now = Date.now()): DirectTurnDispatchClaim | undefined {
  if (!claim) return undefined;
  return busy || now - claim.startedAt <= DIRECT_CLAIM_TTL_MS ? claim : undefined;
}

/** Drop orphaned claims and return them, so the caller can log what leaked. */
export function reclaimStaleDirectClaims(isBusy: (claim: DirectTurnDispatchClaim) => boolean, now = Date.now(), ttlMs = DIRECT_CLAIM_TTL_MS): DirectTurnDispatchClaim[] {
  const stale = [...directTurnDispatchClaims.values()].filter((claim) => now - claim.startedAt > ttlMs && !isBusy(claim));
  for (const claim of stale) directTurnDispatchClaims.delete(claim.threadId);
  return stale;
}

export function hasDirectDispatch(botId: string): boolean {
  return [...directTurnDispatchClaims.values()].some((claim) => claim.botId === botId);
}

export function directTurnClaimExists(botId: string, claimId: string, threadId: string): boolean {
  const claim = directTurnDispatchClaims.get(threadId);
  return claim?.id === claimId && claim.botId === botId;
}

export const activeVpsThreads = new Map<string, Set<string>>();

export function vpsThreadStarted(botId: string, threadId: string): void {
  const threads = activeVpsThreads.get(botId) ?? new Set<string>();
  threads.add(threadId);
  activeVpsThreads.set(botId, threads);
}

export function vpsThreadEnded(botId: string, threadId: string): void {
  const threads = activeVpsThreads.get(botId);
  if (!threads) return;
  threads.delete(threadId);
  if (!threads.size) activeVpsThreads.delete(botId);
}

export const boatInventoryRequestsBusyIds = new Set<string>();

export type RemoteComputerProvider = "box" | "vps";

export function providerTransitionMessage(provider: RemoteComputerProvider): string {
  return provider === "box"
    ? "Boat account settings are being updated — wait for them to finish"
    : "VPS connection settings are being updated — wait for them to finish";
}

export function claimBoatInventoryRequest(boxId: string): () => void {
  if (boatInventoryRequestsBusyIds.has(boxId)) {
    throw Object.assign(new Error("this cloud computer is being changed — wait for it to finish"), { status: 409 });
  }
  boatInventoryRequestsBusyIds.add(boxId);
  return () => boatInventoryRequestsBusyIds.delete(boxId);
}

export type Frame = { png: string; mime: string };

export const screenPollers = new Map<
  string,
  {
    botId: string;
    timer: ReturnType<typeof setInterval> | null;
    capture: (fresh?: boolean) => Promise<void>;
    surface: "browser" | "computer";
    last: Frame | null;
    touched: boolean;
  }
>();

export function pokeScreenPoller(threadId: string, touches: boolean, surface?: "browser" | "computer") {
  const entry = screenPollers.get(threadId);
  if (!entry) return;
  // Every completed computer tool refreshes; only one that acted on or looked at the screen marks the turn touched (under Claude every computer tool is mcp__computer__*).
  if (touches) entry.touched = true;
  // Only a touching tool moves the picture: a status read must not redirect it from the page still shown.
  if (touches && surface) entry.surface = surface;
  void entry.capture();
}

export function stopScreenPoller(botId: string, threadId?: string) {
  for (const [id, entry] of screenPollers) {
    if (entry.botId !== botId || (threadId && id !== threadId)) continue;
    if (entry.timer) clearInterval(entry.timer);
    screenPollers.delete(id);
  }
}
