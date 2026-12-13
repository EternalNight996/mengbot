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
 * Not yet: server/live opens sessions only against OpenAI's or Azure's realtime endpoint with a
 * key saved for it, so a pinned instance model has nothing to dial. The card checks this flag so it
 * never names a model the call could not reach; flip it when the server learns to dial an instance.
 */
export const OWN_CALL_MODELS_SUPPORTED = false;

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
