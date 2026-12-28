// Resolving one bot's call character for the voice line a call actually runs on.
//
// A bot may carry per-track values (`tracks.moss`, `tracks.seeduplex`) next to the legacy top-level fields. The call
// start, the settings descriptor and the tests all go through `resolveLiveRole`: track values win field by field, the
// legacy fields are the fallback, and a voice id that does not belong to the active track is dropped (never forwarded).
import { domesticLiveProvider, type DomesticLiveProviderId } from "./live-providers.ts";
import type { LiveRole, LiveTrackRole, LiveVoiceOption, LiveVoiceTrack } from "./live-call-wire.ts";

/** The name every voice-assistant role introduces itself by when its own name is left empty. */
export const DEFAULT_CALL_ROLE_NAME = "小梦";

/** The name a voice-assistant role is shown and introduced by: its own saved name, else 小梦. */
export function liveRoleDisplayName(role: { name?: string } | null | undefined): string {
  return (role?.name ?? "").replace(/\s+/g, " ").trim() || DEFAULT_CALL_ROLE_NAME;
}

/** The voice track a provider speaks, by wire protocol rather than by provider id: Seeduplex (volcengine direct, a
 * MengBot gateway relay that forwards Seeduplex, or the SeedRealtime AV line built on the same official voices) or
 * MOSS (mengbot aggregate, or native MOSS-Live). Undefined for OpenAI / Azure and for domestic openai-ws vendors. */
export function liveVoiceTrackFor(provider: DomesticLiveProviderId | undefined, gatewayProtocol?: "moss" | "seeduplex" | "seed-realtime"): LiveVoiceTrack | undefined {
  if (gatewayProtocol === "seeduplex" || gatewayProtocol === "seed-realtime" || provider === "volcengine") return "seeduplex";
  if (provider === "mengbot" || provider === "moss") return "moss";
  return undefined;
}

/** Voices a track accepts on the wire. Seeduplex: the official volcengine list. MOSS: the voices offered by the mengbot relay. */
export function liveTrackVoices(track: LiveVoiceTrack): readonly LiveVoiceOption[] {
  const provider = domesticLiveProvider(track === "seeduplex" ? "volcengine" : "mengbot")!;
  return provider.voices.map((voice) => ({ id: voice.id, label: voice.label }));
}

/** Standard 8-4-4-4-12 hex UUID, as MOSS voice ids are written; the same pattern the settings UI validates custom MOSS voices with. */
export const LIVE_VOICE_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether a voice id may be sent on this track (trimmed; hex UUIDs compare case-insensitively).
 *  - MOSS: the offered voices, the native MOSS-Live model voice, or any custom MOSS voice UUID in 8-4-4-4-12 form
 *    (the settings UI lets a person type one; the wire accepts it as-is).
 *  - Seeduplex: only the official volcengine voices — never a MOSS UUID, never any other custom id.
 */
export function liveVoiceCompatible(track: LiveVoiceTrack, voice: string | undefined): boolean {
  const asked = (voice ?? "").trim();
  if (!asked) return false;
  if (track === "seeduplex") return liveTrackVoices("seeduplex").some((option) => option.id === asked);
  if (liveTrackVoices("moss").some((option) => option.id === asked) || domesticLiveProvider("moss")!.voices.some((option) => option.id === asked)) return true;
  return LIVE_VOICE_UUID_PATTERN.test(asked);
}

/**
 * Whether a bot may use its existing tools to act for the person during a Live call.
 * Default on: a bot missing from the saved map (a new bot, or an older config with no map) may act. Only an explicit
 * `false` for that bot switches it off; an unknown bot id never acts. The server enforces this when it decides whether
 * to offer tools to the voice model.
 */
export function liveCallActionsAllowed(allowCallActions: Record<string, boolean> | null | undefined, botId: string | null | undefined): boolean {
  if (!botId) return false;
  return allowCallActions?.[botId] !== false;
}

/** One bot's call character after track resolution. Same field names as {@link LiveTrackRole}. */
export type ResolvedLiveRole = LiveTrackRole;

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);

/**
 * Resolves the call character for `track`:
 *  - every field prefers `role.tracks[track]` when it is set (non-empty text / defined boolean), else the legacy top-level field;
 *  - voice: the track value, else the legacy value, and only when compatible with the track (MOSS: offered voices, moss-live-1.0 or
 *    any custom 8-4-4-4-12 UUID; Seeduplex: only the official volcengine voices); an incompatible id is dropped (undefined),
 *    so another track's voice is never sent to this one. A compatible value is returned trimmed, otherwise as saved;
 *  - with no track (OpenAI / openai-ws) the legacy fields are returned as they are.
 * Pure: never mutates `role`. Returns {} when nothing is set.
 */
export function resolveLiveRole(role: LiveRole | null | undefined, track: LiveVoiceTrack | undefined): ResolvedLiveRole {
  if (!role) return {};
  const legacy: LiveTrackRole = {
    ...(text(role.name) !== undefined ? { name: role.name } : {}),
    ...(text(role.type) !== undefined ? { type: role.type } : {}),
    ...(text(role.prompt) !== undefined ? { prompt: role.prompt } : {}),
    ...(text(role.voice) !== undefined ? { voice: role.voice } : {}),
    ...(text(role.greeting) !== undefined ? { greeting: role.greeting } : {}),
    ...(role.greetingEnabled !== undefined ? { greetingEnabled: role.greetingEnabled } : {}),
  };
  if (!track) return legacy;
  const own = role.tracks?.[track];
  const pick = <K extends keyof LiveTrackRole>(key: K): LiveTrackRole[K] => {
    const fromTrack = own?.[key];
    if (key === "greetingEnabled") return (fromTrack !== undefined ? fromTrack : legacy[key]) as LiveTrackRole[K];
    return (text(fromTrack) !== undefined ? fromTrack : legacy[key]) as LiveTrackRole[K];
  };
  const voiceAsked = text(own?.voice) ?? text(role.voice);
  const voice = voiceAsked !== undefined && liveVoiceCompatible(track, voiceAsked) ? voiceAsked.trim() : undefined;
  return {
    ...(pick("name") !== undefined ? { name: pick("name") } : {}),
    ...(pick("type") !== undefined ? { type: pick("type") } : {}),
    ...(pick("prompt") !== undefined ? { prompt: pick("prompt") } : {}),
    ...(voice !== undefined ? { voice } : {}),
    ...(pick("greeting") !== undefined ? { greeting: pick("greeting") } : {}),
    ...(pick("greetingEnabled") !== undefined ? { greetingEnabled: pick("greetingEnabled") } : {}),
  };
}
