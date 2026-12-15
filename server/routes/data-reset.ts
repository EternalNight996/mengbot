// One destructive route: the factory reset. The client asks, then restarts the app; this server never restarts
// itself. A Cloud home or a hosted workspace refuses it: that data is not one computer's to erase.
import type { DataReset } from "../data/data-reset.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** What the client must send: a wrong or missing word never reaches the wipe. */
export const DATA_RESET_CONFIRMATION = "initialize-all-data";

export interface DataResetRouteDeps {
  reset: Pick<DataReset, "reset">;
  allowed(): boolean;
}

export function createDataResetRoutes(deps: DataResetRouteDeps): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/data/reset" || method !== "POST") return PASS;
    if (!deps.allowed()) return json(res, 403, { error: "This server is shared, so it cannot be factory reset from the app." });
    const body = await readBody(req, 4096);
    if (body?.confirmation !== DATA_RESET_CONFIRMATION) return json(res, 400, { error: "Factory reset needs its confirmation." });
    const result = await deps.reset.reset();
    res.setHeader("cache-control", "no-store");
    if (!result.ok && result.reason === "incomplete") {
      return json(res, 409, { error: "Some MengBot data is still in use and could not be removed. Quit MengBot completely, then try again.", stayed: result.stayed ?? [] });
    }
    if (!result.ok) return json(res, 409, { error: result.reason });
    return json(res, 200, { ok: true, removed: result.removed });
  };
}
