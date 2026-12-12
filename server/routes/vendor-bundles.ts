// The aggregated vendors, as the settings screen draws them: one list of what each vendor offers and which of those
// this version can fill from one key. Read-only: the screen applies a patch through the same /api/config it always uses.
//
// The list is the gateway's when it answers (model-catalog/bundles-remote.ts) and the static table otherwise, so the
// capabilities our gateway really has can grow without a client release.
import { bundlePlan, vendorSummaries } from "../vendor-bundles.ts";
import { defaultBundleSource, type BundleSource } from "../model-catalog/bundles-remote.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createVendorBundleRoutes(options: { source?: BundleSource } = {}): RouteHandler {
  const source = options.source ?? defaultBundleSource();
  return async ({ res, path, method, json, readBody, req }) => {
    if (method === "GET" && path === "/api/vendor-bundles") {
      res.setHeader("cache-control", "no-store");
      return json(res, 200, { vendors: vendorSummaries(await source.bundles()) });
    }
    if (method === "POST" && path === "/api/vendor-bundles/plan") {
      const body = await readBody(req, 4096);
      const vendor = typeof body?.vendor === "string" ? body.vendor : "";
      const asked = Array.isArray(body?.capabilities) ? body.capabilities.filter((entry: unknown): entry is string => typeof entry === "string") : undefined;
      // Per-capability overrides: { image: "ark" } keeps pictures on another vendor while the rest comes from the main one.
      const overrides = body?.overrides && typeof body.overrides === "object" && !Array.isArray(body.overrides)
        ? Object.fromEntries(Object.entries(body.overrides as Record<string, unknown>)
          .filter(([, value]) => typeof value === "string" && value.trim() !== "")
          .map(([key, value]) => [key, String(value)]))
        : undefined;
      // Price tiers: { image: "quality" } picks the more expensive model for that capability only.
      const tiers = body?.tiers && typeof body.tiers === "object" && !Array.isArray(body.tiers)
        ? Object.fromEntries(Object.entries(body.tiers as Record<string, unknown>)
          .filter(([, value]) => typeof value === "string" && value.trim() !== "")
          .map(([key, value]) => [key, String(value)]))
        : undefined;
      const planned = bundlePlan(vendor, { capabilities: asked as never, overrides, tiers }, await source.bundles());
      if (!planned.ok) return json(res, 400, { error: planned.error });
      return json(res, 200, { patch: planned.patch, slots: planned.slots });
    }
    return PASS;
  };
}
