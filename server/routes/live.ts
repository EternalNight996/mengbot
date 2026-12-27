// The provider key is never read or written here; without one a start answers 409 `needsKey`. A phone can never send device-revoked.
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import type { LiveProviderChoice, LiveRole, LiveSettings } from "../../shared/wire.ts";
import { LIVE_ACTION_BRAIN_MODEL_IDS, type LiveActionBrainModelId, type LiveCallFollowUp } from "../../shared/live-call-wire.ts";
import { liveRoleMapSchema } from "../live/live-config.ts";
import { DOMESTIC_LIVE_PROVIDERS } from "../../shared/live-providers.ts";
import type { DomesticSessionConfig } from "../live/live-domestic.ts";
import { azureLiveDeployment, azureOpenAiRoot, LiveSessionError, MAX_SDP_BYTES } from "../live/live-call.ts";
import { LiveCallBusyError, type LiveCallController } from "../live/live-call-controller.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface LiveRouteDeps {
  calls: Pick<LiveCallController, "start" | "end" | "current" | "deviceRevoked">;
  /** The China-hosted provider to test, when one is chosen: its saved address, model and key. */
  domesticConfig?: () => DomesticSessionConfig | null;
  /** Opens one session to see whether the address, model and key work, and closes it again. */
  probeDomestic?: (config: DomesticSessionConfig) => Promise<{ ok: true; latencyMs: number; provider: string } | { ok: false; reason: string }>;
  resolveTarget(botId: string, threadId: string | undefined): { botId: string; botName: string; threadId: string } | null;
  settings(): LiveSettings;
  saveSettings(patch: { provider?: LiveProviderChoice; azureEndpoint?: string; azureDeployment?: string; liveEndpoint?: string; liveModel?: string; voice?: string; readTypedReplies?: boolean; idleMinutes?: number; roles?: Record<string, LiveRole>; allowCallActions?: Record<string, boolean>; callFollowUp?: LiveCallFollowUp; cameraMode?: boolean; actionBrain?: "auto" | "off"; actionBrainModel?: LiveActionBrainModelId }): Promise<LiveSettings>;
}

const id = z.string().regex(/^[\w-]{1,120}$/);
const sessionBody = z.object({
  botId: id,
  threadId: id.optional(),
  // Not trimmed: the SDP offer goes to OpenAI byte for byte.
  sdp: z.string().min(1).refine((sdp) => Buffer.byteLength(sdp) <= MAX_SDP_BYTES),
  client: z.enum(["desktop", "web", "ios", "android"]),
}).strict();
const endBody = z.object({ callId: z.string().min(1).max(120) }).strict();
// Strict, so `key` is refused rather than ignored: the key is saved only through the credential store or PUT /api/config.
const PROVIDERS = ["openai", "azure", ...DOMESTIC_LIVE_PROVIDERS.map((provider) => provider.id)] as const;
// A China-hosted provider's address, checked the same way: the key is sent there, so it must be secure
// WebSocket (or a loopback one for a local test server).
const liveSocketAddress = (url: string): boolean => url === "" || /^wss:\/\/\S+$/i.test(url) || /^ws:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?(\/|$)/i.test(url);
const settingsBody = z.object({
  provider: z.enum(PROVIDERS).optional(),
  // "" clears the field. Anything else must be an https Azure OpenAI host, since the key is sent there.
  azureEndpoint: z.string().trim().max(300).refine((url) => url === "" || azureOpenAiRoot(url) !== null).optional(),
  azureDeployment: z.string().trim().max(64).refine((name) => name === "" || azureLiveDeployment(name) === name).optional(),
  liveEndpoint: z.string().trim().max(300).refine(liveSocketAddress).optional(),
  liveModel: z.string().trim().max(80).regex(/^[\w.:/-]*$/).optional(),
  // A China-hosted provider names its own voices, so this takes its ids as well as OpenAI's word voices.
  voice: z.string().trim().max(80).regex(/^[\w.-]*$/).optional(),
  readTypedReplies: z.boolean().optional(),
  idleMinutes: z.number().int().min(1).max(60).optional(),
  roles: liveRoleMapSchema.optional(),
  // Per-bot "allow the bot to act for me during a call" map, keyed by bot id. Whole map is replaced by PATCH; missing entry = on, explicit false = off. Server-enforced.
  allowCallActions: z.record(z.string().regex(/^[\w-]{1,120}$/), z.boolean()).optional(),
  // Messages sent during a live call while the bot is busy: "steer" interjects into the running turn (default), "queue" waits.
  callFollowUp: z.enum(["steer", "queue"]).optional(),
  // Camera mode defaults off; only an explicit boolean switch turns SeedRealtime on for aggregate calls.
  cameraMode: z.boolean().optional(),
  // Live action brain: absent/auto = selected Seed chat model; off = explicitly follow the bot's own model.
  actionBrain: z.enum(["auto", "off"]).optional(),
  actionBrainModel: z.enum(LIVE_ACTION_BRAIN_MODEL_IDS).optional(),
}).strict();

const DEVICE_ID = /^[\w-]{1,128}$/;

/** The companion sends its own id for the phone that authenticated, never one the phone chose. */
function companionDevice(req: IncomingMessage): string | undefined {
  if (req.headers["x-mengbot-companion"] !== "1") return undefined;
  const device = req.headers["x-mengbot-companion-device"];
  return typeof device === "string" && DEVICE_ID.test(device) ? device : undefined;
}

async function bodyOf(req: IncomingMessage, readBody: RouteContext["readBody"]): Promise<unknown> {
  try {
    return await readBody(req);
  } catch {
    return undefined;
  }
}

export function createLiveRoutes(deps: LiveRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (!path.startsWith("/api/live/")) return PASS;

    if (method === "POST" && path === "/api/live/session") {
      const parsed = sessionBody.safeParse(await bodyOf(req, readBody));
      if (!parsed.success) return json(res, 400, { error: "The call request was not valid." });
      const target = deps.resolveTarget(parsed.data.botId, parsed.data.threadId);
      if (!target) return json(res, 404, { error: "That bot or chat does not exist." });
      try {
        const device = companionDevice(req);
        const { call, sdp } = await deps.calls.start({ auth, ...(device ? { device } : {}), ...target, client: parsed.data.client, sdp: parsed.data.sdp });
        return json(res, 201, { call, transport: { type: "webrtc", sdp } });
      } catch (error) {
        if (error instanceof LiveCallBusyError) return json(res, 409, { error: error.message, activeCall: error.call });
        if (error instanceof LiveSessionError) {
          return json(res, error.status, error.status === 409 ? { error: error.message, needsKey: true } : { error: error.message });
        }
        throw error;
      }
    }

    if (method === "POST" && path === "/api/live/call/end") {
      const parsed = endBody.safeParse(await bodyOf(req, readBody));
      if (!parsed.success) return json(res, 400, { error: "The request was not valid." });
      const call = await deps.calls.end(parsed.data.callId);
      return call ? json(res, 200, { call }) : json(res, 404, { error: "That call is not running." });
    }

    if (method === "GET" && path === "/api/live/call") return json(res, 200, { call: deps.calls.current() });

    // A real connection to the chosen provider: the settings button says whether the key, address
    // and model actually work, instead of the person finding out when a call fails.
    if (method === "POST" && path === "/api/live/domestic/test") {
      const config = deps.domesticConfig?.();
      if (!config) return json(res, 409, { error: "Choose a China-hosted provider in Settings → API keys → Voice and calls first." });
      if (!deps.probeDomestic) return json(res, 501, { error: "This build cannot test provider connections." });
      const result = await deps.probeDomestic(config);
      return json(res, 200, result);
    }

    if (method === "POST" && path === "/api/live/device-revoked") {
      if (req.headers["x-mengbot-companion"] !== "1") return json(res, 403, { error: "Only the phone companion can report an unpaired phone." });
      const device = companionDevice(req);
      if (!device) return json(res, 400, { error: "The unpaired phone was not named." });
      return json(res, 200, { call: deps.calls.deviceRevoked(device) });
    }

    if (method === "PATCH" && path === "/api/live/settings") {
      const parsed = settingsBody.safeParse(await bodyOf(req, readBody));
      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path[0];
        if (field === "azureEndpoint") return json(res, 400, { error: "The Azure endpoint must be the https address of an Azure OpenAI resource, like https://my-resource.openai.azure.com." });
        if (field === "azureDeployment") return json(res, 400, { error: "The Azure deployment name may use letters, digits, '-', '_' and '.', up to 64 characters." });
        if (field === "liveEndpoint") return json(res, 400, { error: "The provider's address must start with wss:// (or ws://127.0.0.1 for a local test server)." });
        if (field === "liveModel") return json(res, 400, { error: "The model id may use letters, digits, '.', '_', ':', '/' and '-', up to 80 characters." });
        if (field === "voice") return json(res, 400, { error: "The voice id may use letters, digits, '.', '_' and '-'." });
        return json(res, 400, { error: "Those Live settings are not valid." });
      }
      if (!Object.keys(parsed.data).length) return json(res, 400, { error: "nothing to save" });
      return json(res, 200, { live: await deps.saveSettings(parsed.data) });
    }

    return PASS;
  };
}
