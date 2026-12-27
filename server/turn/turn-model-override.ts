// One-turn routing override for trusted server callers (the Live action brain). It changes only this turn's local
// bot projection: the persisted bot/task selection and every ordinary chat turn are untouched, and a pinned override is
// never quick-routed to a different model.
import type { ModelSelection } from "../../shared/wire.ts";

export function withTurnModelOverride<T extends { modelSelection: ModelSelection }>(bot: T, override?: ModelSelection | null): T {
  if (!override) return bot;
  if (!override.instanceId || !override.model) throw Object.assign(new Error("invalid turn model override"), { status: 409, code: "model_unavailable" });
  return { ...bot, modelSelection: { instanceId: override.instanceId, model: override.model } };
}

export function pinnedRouteOr<R extends { model: string; effort?: unknown; variant?: unknown }>(override: ModelSelection | undefined, route: () => R): R | { tier: null; model: string; effort?: ModelSelection["effort"]; variant?: string; quickModel?: string } {
  if (!override) return route();
  return {
    tier: null, model: override.model,
    ...(override.effort ? { effort: override.effort } : {}),
    ...(override.variant ? { variant: override.variant } : {}),
  };
}
