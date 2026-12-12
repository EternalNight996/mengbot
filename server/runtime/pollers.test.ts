import { afterEach, describe, expect, it } from "vitest";

import { DIRECT_CLAIM_TTL_MS, directTurnDispatchClaims, hasDirectDispatch, liveDirectClaim, reclaimStaleDirectClaims, type DirectTurnDispatchClaim } from "./pollers.ts";

const claim = (over: Partial<DirectTurnDispatchClaim> = {}): DirectTurnDispatchClaim =>
  ({ id: "c1", botId: "bot-1", threadId: "t1", phase: "setup", startedAt: 1_000, ...over });

afterEach(() => directTurnDispatchClaims.clear());

describe("dispatch claims", () => {
  it("keeps a claim while its task really runs, however long the turn is", () => {
    const old = claim({ startedAt: 0 });
    expect(liveDirectClaim(old, true, DIRECT_CLAIM_TTL_MS * 10)).toBe(old);
  });

  it("stops counting an orphaned claim at the TTL, which is what left a thread looking busy forever", () => {
    const fresh = claim({ startedAt: 1_000 });
    expect(liveDirectClaim(fresh, false, 1_000 + DIRECT_CLAIM_TTL_MS - 1)).toBe(fresh);
    expect(liveDirectClaim(fresh, false, 1_000 + DIRECT_CLAIM_TTL_MS + 1)).toBeUndefined();
  });

  it("reclaims only orphaned, over-age claims and reports what it dropped", () => {
    directTurnDispatchClaims.set("t-old", claim({ id: "old", threadId: "t-old", startedAt: 0 }));
    directTurnDispatchClaims.set("t-live", claim({ id: "live", threadId: "t-live", startedAt: 0 }));
    directTurnDispatchClaims.set("t-new", claim({ id: "new", threadId: "t-new", startedAt: 100_000 }));
    const stale = reclaimStaleDirectClaims((entry) => entry.threadId === "t-live", 100_000);
    expect(stale.map((entry) => entry.id)).toEqual(["old"]);
    expect(directTurnDispatchClaims.has("t-old")).toBe(false);
    expect(directTurnDispatchClaims.has("t-live")).toBe(true);
    expect(directTurnDispatchClaims.has("t-new")).toBe(true);
    expect(hasDirectDispatch("bot-1")).toBe(true);
  });
});
