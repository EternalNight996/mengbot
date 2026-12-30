// GET /api/self-models: read-only unified registry of the person's own configured models. No parameters, no secrets.
import type { AppConfig } from "../config.ts";
import { buildSelfModelRegistry, type SelfModelInstanceProjection } from "../self-models.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface SelfModelRouteDeps {
  config(): AppConfig;
  /** Authoritative live projection (index.describeInstances), including dynamic /models entries and typed metadata. */
  describeInstances(): Promise<readonly SelfModelInstanceProjection[]>;
  now?: () => number | string | Date;
}

export function createSelfModelRoutes(deps: SelfModelRouteDeps): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (method !== "GET" || path !== "/api/self-models") return PASS;
    const instances = await deps.describeInstances();
    const registry = buildSelfModelRegistry(deps.config(), { instances, now: deps.now?.() });
    res.setHeader("cache-control", "no-store");
    return json(res, 200, registry);
  };
}
