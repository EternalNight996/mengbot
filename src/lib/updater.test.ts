import { describe, expect, it } from "vitest";

import { CHECK_TIMEOUT_MS, updateCheckPhase, type LastCheck, type UpdaterState } from "./updater";

const state = (patch: Partial<UpdaterState>): UpdaterState => ({ status: "idle", ...patch }) as UpdaterState;

describe("updateCheckPhase", () => {
  it("passes the app's own statuses straight through", () => {
    for (const status of ["checking", "downloading", "preparing", "downloaded", "installing", "handed-off", "error"] as const) {
      expect(updateCheckPhase(state({ status }), "none")).toBe(status);
    }
  });

  it("claims nothing about releases before a check has finished", () => {
    // The old row said "you're on the latest version" from the first paint, which nobody had checked.
    expect(updateCheckPhase(null, "none")).toBe("idle");
    expect(updateCheckPhase(state({ status: "idle" }), "none")).toBe("idle");
  });

  it("reports up to date only once a check ended with nothing newer", () => {
    expect(updateCheckPhase(state({ status: "idle" }), "up-to-date")).toBe("up-to-date");
    expect(updateCheckPhase(null, "up-to-date")).toBe("up-to-date");
    // A newer release that has started downloading is the answer, not "up to date".
    expect(updateCheckPhase(state({ status: "downloading", version: "0.2.0" }), "up-to-date")).toBe("downloading");
  });

  it("reads a click the app has not answered yet as checking", () => {
    expect(updateCheckPhase(state({ status: "idle" }), "up-to-date", true)).toBe("checking");
    // Retrying a failure shows the retry at work instead of the old failure.
    expect(updateCheckPhase(state({ status: "error", message: "Network unreachable" }), "error", true)).toBe("checking");
  });

  it("keeps the result of the last finished check until the next one", () => {
    const last: LastCheck = "error";
    expect(updateCheckPhase(state({ status: "idle" }), last)).toBe("error");
    expect(updateCheckPhase(state({ status: "idle" }), "unknown" as LastCheck)).toBe("idle");
  });

  it("gives a click long enough for a slow feed, and not forever", () => {
    expect(CHECK_TIMEOUT_MS).toBeGreaterThanOrEqual(30_000);
    expect(CHECK_TIMEOUT_MS).toBeLessThanOrEqual(90_000);
  });
});
