// The audio channel of a China-hosted Live call: the page's microphone goes up this socket and the
// provider's reply audio comes back down it. Credentials stay in the server; the vendor connection is
// opened here, straight to the provider, never through our own domain.
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { isSameOrigin } from "../request-auth.ts";
import type { DomesticSessionConfig } from "../live/live-domestic.ts";
import { PASS, type RouteHandler } from "./table.ts";
import type { Upgrades } from "./upgrades.ts";

export const DOMESTIC_LIVE_PATH = "/api/live/domestic";

export interface LiveDomesticRouteDeps {
  upgrades: Upgrades;
  /** The China-hosted provider this machine would open a call on, with its saved address, model and key,
   * told which bot is calling so the voice model speaks as that bot, and which chat the call belongs to
   * so the startup history snapshot is taken from that chat only. */
  config: (botId: string | null, threadId: string, manualVideo?: "camera" | "desktop") => DomesticSessionConfig | null;
  /** Answers the handshake and runs the call; the route gives the socket up here. */
  accept: (upgrade: { req: IncomingMessage; socket: Socket; head: Buffer }, config: DomesticSessionConfig, target: { botId: string; threadId: string }) => void;
}

export function createLiveDomesticRoutes(deps: LiveDomesticRouteDeps): RouteHandler {
  deps.upgrades.route((path) => path === DOMESTIC_LIVE_PATH);
  return async ({ req, res, path, method, json }) => {
    if (path !== DOMESTIC_LIVE_PATH) return PASS;
    if (method !== "GET") return json(res, 405, { error: "method not allowed" });
    const pending = deps.upgrades.pending(req);
    if (!pending) return json(res, 426, { error: "WebSocket upgrade required" });
    if (!isSameOrigin(req)) return json(res, 403, { error: "forbidden: cross-origin request" });
    // The page names its bot in the query string, as the OpenAI Live call's does.
    const query = new URL(req.url ?? "", "http://127.0.0.1").searchParams;
    const asked = query.get("botId")?.trim() ?? "";
    const thread = query.get("threadId")?.trim() ?? "";
    // Manual video (camera/desktop) is a per-call request only: it is never persisted and never carries a credential.
    const requestedVideo = query.get("video");
    const manualVideo = requestedVideo === "camera" || requestedVideo === "desktop" ? requestedVideo : undefined;
    const config = deps.config(asked ? asked : null, thread, manualVideo);
    if (!config) return json(res, 409, { error: manualVideo ? "视频通话线路当前不可用；请保持纯语音通话。" : "Choose a China-hosted provider in Settings → API keys → Voice and calls first." });
    if (!asked || !thread) return json(res, 400, { error: "botId and threadId are required" });
    pending.release();
    deps.accept({ req, socket: pending.socket, head: pending.head }, config, { botId: asked, threadId: thread });
  };
}
