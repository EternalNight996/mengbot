import { describe, expect, it, vi } from "vitest";
import { pinnedRouteOr, withTurnModelOverride } from "./turn-model-override.ts";

describe("one-turn action model override", () => {
  it("leaves ordinary chat and the saved bot selection untouched when absent", () => {
    const original = { id: "bot", modelSelection: { instanceId: "claude", model: "claude-sonnet-user-pin", effort: "high" as const } };
    const next = withTurnModelOverride(original, undefined);
    expect(next).toBe(original);
    expect(next.modelSelection).toEqual({ instanceId: "claude", model: "claude-sonnet-user-pin", effort: "high" });
    const route = vi.fn(() => ({ tier: "fast" as const, model: "user-quick-model", effort: "low" as const }));
    expect(pinnedRouteOr(undefined, route)).toEqual({ tier: "fast", model: "user-quick-model", effort: "low" });
    expect(route).toHaveBeenCalledTimes(1);
  });

  it("projects Seed2.2 only onto this turn, does not mutate the bot/task pin, and never quick-routes it to another model", () => {
    const original = { id: "bot", modelSelection: { instanceId: "claude", model: "claude-user-pin", effort: "high" as const }, modelSelectionRef: { instanceId: "claude", model: "claude-user-pin" } };
    const override = { instanceId: "mengbotAccount", model: "doubao-seed-2-2-turbo-261215" };
    const next = withTurnModelOverride(original, override);
    expect(next).not.toBe(original);
    expect(next.modelSelection).toEqual({ instanceId: "mengbotAccount", model: "doubao-seed-2-2-turbo-261215" });
    expect(original.modelSelection).toEqual({ instanceId: "claude", model: "claude-user-pin", effort: "high" });
    // A later ordinary turn built from the original still uses the user's own pin and its original effort.
    expect(withTurnModelOverride(original, undefined).modelSelection).toEqual({ instanceId: "claude", model: "claude-user-pin", effort: "high" });
    const quick = vi.fn(() => ({ tier: "fast" as const, model: "some-cheaper-model", effort: "low" as const }));
    const route = pinnedRouteOr(override, quick);
    expect(route).toEqual({ tier: null, model: "doubao-seed-2-2-turbo-261215" });
    expect(quick).not.toHaveBeenCalled();
    // Only the override fields are accepted; client-supplied effort/variant never leak into the pinned route.
    expect(pinnedRouteOr({ instanceId: "mengbotAccount", model: "doubao-seed-2-2-turbo-261215", effort: "high", variant: "evil" }, quick)).toEqual({ tier: null, model: "doubao-seed-2-2-turbo-261215", effort: "high", variant: "evil" });
  });

  it("rejects an incomplete override instead of silently running the original model", () => {
    const original = { modelSelection: { instanceId: "claude", model: "user-pin" } };
    for (const bad of [{ instanceId: "", model: "x" }, { instanceId: "mengbotAccount", model: "" }]) {
      expect(() => withTurnModelOverride(original, bad)).toThrow("invalid turn model override");
    }
  });
});
