// Live calls' settings in config.json: schema, type and environment overrides, kept out of server/config.ts.
import { z } from "zod";
import { LIVE_ACTION_BRAIN_MODEL_IDS, type LiveActionBrainModelId, type LiveRole } from "../../shared/live-call-wire.ts";
import { domesticLiveProvider, DOMESTIC_LIVE_PROVIDERS, isDomesticLiveProvider, type DomesticLiveProviderId } from "../../shared/live-providers.ts";
import { LIVE_CALL_HISTORY_CHARS_MAX, LIVE_CALL_HISTORY_TURNS_MAX } from "../../shared/live-memory.ts";

export const LIVE_KEY_NEEDS_ENDPOINT = "Save the Azure endpoint first: a Live key works only with the endpoint it was saved for.";
/** A China-hosted provider's key is tied to its address too, so the address is asked for before the key. */
export const LIVE_DOMESTIC_NEEDS_ENDPOINT = "Save the provider's WebSocket address first: a Live key works only with the address it was saved for.";
export function liveDomesticNeedsKey(name: string): string {
  return `Live calls on ${name} use that provider's own key. Add it in Settings → API keys → Voice and calls.`;
}
const PROVIDER_IDS = ["openai", "azure", ...DOMESTIC_LIVE_PROVIDERS.map((provider) => provider.id)] as const;
const NOWHERE = "nowhere";

/** Live calls: `key` is a key for Live calls only; with `provider` "openai" (the default) a call without one uses `openai.key`, with "azure" it is the Azure resource's key and is required. `keyFor` says where `key` may go (`liveKeyTarget`): the server sets it when the key is saved and never takes it from a request; absent, the key is from before Azure was offered, so OpenAI's. `azureEndpoint` is the resource URL and `azureDeployment` the gpt-live-1 deployment name. `voice` is a GPT-Live voice. */
/** One bot's call character for one voice track (or the legacy top-level shape). Bounded and trimmed; unknown fields are rejected. */
export const liveTrackRoleSchema = z.object({
  name: z.string().trim().max(80).optional(),
  type: z.string().trim().max(40).regex(/^[\w-]*$/).optional(),
  prompt: z.string().max(8_000).optional(),
  // Seeduplex official voices (zh_female_..._bigtts) and MOSS UUIDs both fit [\w.-].
  voice: z.string().trim().max(80).regex(/^[\w.-]*$/).optional(),
  greeting: z.string().max(2_000).optional(),
  greetingEnabled: z.boolean().optional(),
}).strict();

/** Per-call memory: how many turns / characters of this chat's active branch, long-term background, and whether the call is written back. */
export const liveCallMemorySchema = z.object({
  historyTurns: z.number().int().min(0).max(LIVE_CALL_HISTORY_TURNS_MAX).optional(),
  historyChars: z.number().int().min(0).max(LIVE_CALL_HISTORY_CHARS_MAX).optional(),
  includeLongTerm: z.boolean().optional(),
  rememberCall: z.boolean().optional(),
}).strict();

/** One bot's call character. Bounded and trimmed; unknown fields are rejected. Legacy top-level fields stay as the fallback
 * for `tracks`; `memory` is this bot's call-memory configuration. */
export const liveRoleSchema = liveTrackRoleSchema.extend({
  tracks: z.object({ moss: liveTrackRoleSchema.optional(), seeduplex: liveTrackRoleSchema.optional() }).strict().optional(),
  memory: liveCallMemorySchema.optional(),
}).strict();

export const liveRoleMapSchema = z.record(z.string().regex(/^[\w-]{1,120}$/), liveRoleSchema);

export const liveConfigSchema = z.object({
  key: z.string().optional(),
  keyFor: z.string().max(300).optional(),
  // Volcengine Seeduplex uses its own Speech API key. It is never mirrored to MB_OPENAI_LIVE_KEY or borrowed from an OpenAI/MengBot live key.
  volcengineKey: z.string().optional(),
  provider: z.enum(PROVIDER_IDS).optional(),
  azureEndpoint: z.string().trim().max(300).optional(),
  azureDeployment: z.string().trim().max(64).optional(),
  liveEndpoint: z.string().trim().max(300).optional(),
  liveModel: z.string().trim().max(80).regex(/^[\w.:/-]*$/, "a Live model id may use letters, digits, '.', '_', ':', '/' and '-'").optional(),
  // OpenAI's voices are lowercase words; a China-hosted provider names its own voices, so the
  // field takes those ids too instead of answering "Those Live settings are not valid.".
  voice: z.string().trim().max(80).regex(/^[\w.-]*$/, "a Live voice is a voice id with letters, digits, '.', '_' and '-'").optional(),
  readTypedReplies: z.boolean().optional(),
  idleMinutes: z.number().int().min(1).max(60).optional(),
  // Per-bot call characters (name, speaking style, voice, opening line, per-track values, memory). Keyed by bot id.
  roles: liveRoleMapSchema.optional(),
  // Per-bot "allow the bot to act for me during a call" switch, keyed by bot id. On by default: a missing entry means allowed,
  // only explicit `false` turns that bot off. Server-enforced: when off, no tools are offered and any stray tool call is refused.
  allowCallActions: z.record(z.string().regex(/^[\w-]{1,120}$/), z.boolean()).optional(),
  // Messages sent during a live call while the bot is busy: interject into the running turn (default) or queue.
  callFollowUp: z.enum(["steer", "queue"]).optional(),
  // Camera mode: off unless explicitly enabled. On, the MengBot aggregate uses SeedRealtime and declares video in its first frame.
  cameraMode: z.boolean().optional(),
  // Live action brain: absent/auto uses the selected Seed chat model for action turns; off explicitly keeps the bot's own model.
  actionBrain: z.enum(["auto", "off"]).optional(),
  // Desktop-control model chosen for realtime voice assistant action turns (Seed2.2 / 2.1 Pro / Evolving / 2.1 Lite).
  actionBrainModel: z.enum(LIVE_ACTION_BRAIN_MODEL_IDS).optional(),
});

export interface LiveConfig {
  key?: string;
  keyFor?: string;
  volcengineKey?: string;
  provider?: "openai" | "azure" | DomesticLiveProviderId;
  azureEndpoint?: string;
  azureDeployment?: string;
  liveEndpoint?: string;
  liveModel?: string;
  voice?: string;
  readTypedReplies?: boolean;
  idleMinutes?: number;
  roles?: Record<string, LiveRole>;
  /** Per-bot (`{ [botId]: true | false }`) permission for the bot to act for the person during a call. Missing entry = on; only `false` is off. */
  allowCallActions?: Record<string, boolean>;
  /** Live-call follow-up style while the bot is busy; absent/legacy means "steer". */
  callFollowUp?: "steer" | "queue";
  /** Camera mode; absent/false is pure voice. Only an explicit true selects SeedRealtime with camera support. */
  cameraMode?: boolean;
  /** Live action brain routing: absent/auto = the selected Seed action model; off = follow the bot's own selected model. */
  actionBrain?: "auto" | "off";
  /** Selected desktop-control model for realtime voice assistant action turns; absent defaults to Seed2.2. */
  actionBrainModel?: LiveActionBrainModelId;
}

/** Where a key saved now may go: "openai", "azure:<host>", or "domestic:<host>"; null while a host is chosen with no endpoint to tie the key to. */
export function liveKeyTarget(live: LiveConfig | undefined): string | null {
  if (isDomesticLiveProvider(live?.provider)) {
    const provider = domesticLiveProvider(live?.provider);
    // Seeduplex always dials its published address, so a saved or inherited custom address is not where its key goes.
    const address = provider?.protocol === "seeduplex" ? provider.endpoint : live?.liveEndpoint?.trim() || provider?.endpoint || "";
    return hostOf(address, "domestic");
  }
  if (live?.provider !== "azure") return "openai";
  return hostOf(live.azureEndpoint?.trim() ?? "", "azure");
}

function hostOf(address: string, scheme: string): string | null {
  try {
    const host = new URL(address).host.toLowerCase();
    return host ? `${scheme}:${host}` : null;
  } catch {
    return null;
  }
}

/** The saved key, only while calls go where it was saved for. */
export function usableLiveKey(live: LiveConfig | undefined): string | undefined {
  if (live?.provider === "volcengine") {
    // Dedicated slot only: neither a generic saved key nor the operator's MB_OPENAI_LIVE_KEY belongs to Volcengine.
    const target = liveKeyTarget(live);
    const own = live.volcengineKey?.trim();
    return own && target && (live.keyFor ?? target) === target ? own : undefined;
  }
  const key = live?.key?.trim();
  const target = liveKeyTarget(live);
  return key && target && (live?.keyFor ?? "openai") === target ? key : undefined;
}

/** What to save for a change to `live`: a new key is tied to where calls now go, and any other change of where they go
 * forgets the old one. On the desktop the OS store keeps a copy the server cannot delete, which comes back as
 * MB_OPENAI_LIVE_KEY at the next launch: "nowhere" keeps that copy unusable until a key is saved again. */
export function liveSavePatch(current: LiveConfig | undefined, patch: LiveConfig): LiveConfig {
  const { keyFor: _fromRequest, ...asked } = patch;
  const target = liveKeyTarget({ ...current, ...asked });
  const native = asked.provider === "volcengine" || (asked.provider === undefined && current?.provider === "volcengine");
  if (asked.volcengineKey !== undefined) {
    // Desktop credentials live in their own OS-store slot and arrive as a dedicated-field tombstone or value.
    // Never let that slot create native mode implicitly, and never retain it for another provider.
    if (!native) {
      delete asked.volcengineKey;
    } else {
      const dedicated = asked.volcengineKey.trim();
      if (dedicated) return { ...asked, key: "", keyFor: target ?? NOWHERE, volcengineKey: dedicated };
      return { ...asked, key: "", keyFor: NOWHERE, volcengineKey: "" };
    }
  }
  if (asked.key?.trim()) {
    if (!target) throw Object.assign(new Error(isDomesticLiveProvider(asked.provider ?? current?.provider) ? LIVE_DOMESTIC_NEEDS_ENDPOINT : LIVE_KEY_NEEDS_ENDPOINT), { status: 400 });
    return native ? { ...asked, key: "", keyFor: target, volcengineKey: asked.key.trim() } : { ...asked, keyFor: target, ...(current?.volcengineKey !== undefined ? { volcengineKey: "" } : {}) };
  }
  const forgetDedicated = native
    ? (asked.key !== undefined && current?.volcengineKey !== undefined ? { volcengineKey: "" } : {})
    : (current?.volcengineKey !== undefined ? { volcengineKey: "" } : {});
  return asked.key !== undefined || target !== liveKeyTarget(current) ? { ...asked, key: "", keyFor: NOWHERE, ...forgetDedicated } : asked;
}

export function liveConfigWithEnv(live: LiveConfig | undefined, env: NodeJS.ProcessEnv = process.env): LiveConfig {
  const next = { ...live };
  // The dedicated Volcengine slot follows only its own variable; the OpenAI/MengBot mirror is never copied into it.
  if (env.MB_VOLCENGINE_LIVE_KEY !== undefined) next.volcengineKey = env.MB_VOLCENGINE_LIVE_KEY;
  const envKey = env.MB_OPENAI_LIVE_KEY;
  if (envKey !== undefined) {
    // A different key from the environment is not the one `keyFor` was saved for.
    if (next.key?.trim() && next.key.trim() !== envKey.trim()) delete next.keyFor;
    next.key = envKey;
  }
  const provider = env.MB_LIVE_PROVIDER?.trim().toLowerCase();
  if (provider && (PROVIDER_IDS as readonly string[]).includes(provider)) next.provider = provider as LiveConfig["provider"];
  if (env.MB_AZURE_OPENAI_LIVE_ENDPOINT !== undefined) next.azureEndpoint = env.MB_AZURE_OPENAI_LIVE_ENDPOINT.trim();
  if (env.MB_AZURE_OPENAI_LIVE_DEPLOYMENT !== undefined) next.azureDeployment = env.MB_AZURE_OPENAI_LIVE_DEPLOYMENT.trim();
  if (env.MB_LIVE_ENDPOINT !== undefined) next.liveEndpoint = env.MB_LIVE_ENDPOINT.trim();
  if (env.MB_LIVE_MODEL !== undefined) next.liveModel = env.MB_LIVE_MODEL.trim();
  // Set together in the environment, the key and the Azure endpoint are the operator's own pairing. A `keyFor` from the
  // file stands: saves mirror settings into the environment, so they must not be able to pair a forgotten key.
  if (envKey?.trim() && provider === "azure" && env.MB_AZURE_OPENAI_LIVE_ENDPOINT?.trim() && next.keyFor === undefined) next.keyFor = liveKeyTarget(next) ?? NOWHERE;
  return next;
}

/** The non-secret Live settings a settings patch mirrors into the environment. */
export function liveSettingEnv(live: LiveConfig | undefined): Array<[value: string | undefined, name: string]> {
  return [
    [live?.provider, "MB_LIVE_PROVIDER"],
    [live?.azureEndpoint, "MB_AZURE_OPENAI_LIVE_ENDPOINT"],
    [live?.azureDeployment, "MB_AZURE_OPENAI_LIVE_DEPLOYMENT"],
    [live?.liveEndpoint, "MB_LIVE_ENDPOINT"],
    [live?.liveModel, "MB_LIVE_MODEL"],
  ];
}
