/**
 * Who really answers a Live call, and on which model.
 *
 * The call prompt may name a model only when the app would actually dial it. MengBot's own realtime relay
 * is not open in this build: shared/live-providers.ts marks the provider unavailable, and the server
 * refuses to open a session on it (server/live/live-domestic.ts, domesticAddressProblem). One flag drives
 * both sides, so the screen starts naming the model the day that confirmation arrives — never before.
 */
import { aiModelName } from "../../shared/ai-settings";
import { domesticLiveProvider } from "../../shared/live-providers";
import type { LiveSettings } from "../../shared/wire";

/**
 * Whether this build can run a call on a model the person pinned to their own instance.
 *
 * The server dials a pinned instance now (server/live/live-settings.ts: pinnedCallTarget reads the
 * instance's own address and key), so the card may name that model. If that support is ever removed,
 * set this back to false rather than let the card promise a call nothing can place.
 */
export const OWN_CALL_MODELS_SUPPORTED = true;

/** Whether this build can open a Live session on MengBot's own realtime relay. */
export function mengbotLiveTransportOpen(): boolean {
  return domesticLiveProvider("mengbot")?.unavailable === undefined;
}

export interface LiveCallOwnerInput {
  /** config.ai.takeover: MengBot runs the capabilities it can. */
  takeover: boolean;
  /** config.live, as the server resolved it. */
  live?: Pick<LiveSettings, "provider" | "liveModel"> | null;
  /** config.ai.assigned.call: the aggregate model takeover assigned to calls. */
  assignedCall?: string;
  /** A test states the transport directly; production reads the shared table. */
  transportOpen?: boolean;
}

/**
 * The aggregate model that answers a Live call, or null when MengBot cannot run it at all.
 *
 * The server resolves the call before it reports settings, so `provider: "mengbot"` is the one
 * statement that the gateway owns this call, and `liveModel` is the model it resolved
 * (server/live/live-settings.ts). The assignment covers a config written before that resolution.
 */
export function mengbotLiveModel(input: LiveCallOwnerInput): string | null {
  if (!input.takeover) return null;
  if (!(input.transportOpen ?? mengbotLiveTransportOpen())) return null;
  if (input.live?.provider !== "mengbot") return null;
  const resolved = input.live.liveModel?.trim();
  if (resolved) return resolved;
  const assigned = input.assignedCall?.trim() ?? "";
  return assigned.startsWith("mb:") ? aiModelName(assigned) : null;
}
