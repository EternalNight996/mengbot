/**
 * Who really answers a Live call, and on which model.
 *
 * The call prompt may name a model only when the app would actually dial it. MengBot's own realtime relay
 * announces `openai-ws` in its catalogue now, so the provider is open; a call also does not depend on chat
 * takeover — the realtime channel is its own capability and answers whenever the catalogue publishes it.
 */
import { aiModelName } from "../../shared/ai-settings";
import { domesticLiveProvider, isManagedLiveProvider } from "../../shared/live-providers";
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
  if (!(input.transportOpen ?? mengbotLiveTransportOpen())) return null;
  // The gateway also owns the two Doubao JSON routes; their resolved provider ids are still MengBot models.
  if (!isManagedLiveProvider(input.live?.provider)) return null;
  const resolved = input.live.liveModel?.trim();
  if (resolved) return resolved;
  const assigned = input.assignedCall?.trim() ?? "";
  return assigned.startsWith("mb:") ? aiModelName(assigned) : null;
}
