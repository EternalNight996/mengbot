// What our gateway says about this workspace's account, as the settings screen shows it. Read-only, and the key stays
// in the server process: the answer carries numbers and capability names, never a credential.
import { createGatewayAccount } from "../gateway-account.ts";
import type { AppConfig } from "../config.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createGatewayAccountRoutes(options: { config: () => AppConfig; fetchImpl?: typeof fetch }): RouteHandler {
  const account = createGatewayAccount({ config: options.config, fetchImpl: options.fetchImpl });
  return async ({ res, path, method, json }) => {
    if (method === "GET" && path === "/api/aggregate/usage") {
      res.setHeader("cache-control", "no-store");
      return json(res, 200, await account.usage());
    }
    return PASS;
  };
}
