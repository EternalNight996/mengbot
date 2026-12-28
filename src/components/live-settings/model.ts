// Model for the Call settings dialog, the one surface that edits these saved `live` settings.
//
// It keeps the pure parts (seeding a draft, validating voices, building one PATCH body) out of the components so they
// can be unit-tested. The read-aloud voice engine and its options come from VoiceSettings and never enter this draft.
import { domesticLiveProvider } from "../../../shared/live-providers";
import {
  LIVE_CALL_HISTORY_CHARS_DEFAULT, LIVE_CALL_HISTORY_TURNS_DEFAULT, resolveLiveCallMemory, type ResolvedLiveCallMemory,
} from "../../../shared/live-memory";
import { DEFAULT_CALL_ROLE_NAME, liveCallActionsAllowed, liveTrackVoices, liveVoiceCompatible, liveVoiceTrackFor, resolveLiveRole } from "../../../shared/live-role";
import { liveCallFollowUp } from "../../../shared/live-call-wire";
import type { LiveCallFollowUp, LiveRole, LiveSettings, LiveTrackRole, LiveVoiceOption, LiveVoiceTrack } from "../../../shared/live-call-wire";

/** The opening line shown in a fresh call role until the person writes their own. */
export const DEFAULT_CALL_GREETING = "您好，我是{name}，请问有什么可以帮到您？";

/** Ready-made characters. Picking one fills the prompt; editing it turns the chip into 自定义. */
export const CALL_ROLE_PRESETS = [
  { id: "gentle", label: "call.role.type.gentle", prompt: "你是一位耐心、温柔的私人助理，说话简洁自然，像朋友一样称呼对方「您」。回答先给结论，再补一句关键原因；不确定就直说不确定。" },
  { id: "advisor", label: "call.role.type.advisor", prompt: "你是一位专业、严谨的顾问，说话条理清晰、直接给可执行的建议，先结论后依据，不夸大、不承诺做不到的事。" },
  { id: "energetic", label: "call.role.type.energetic", prompt: "你是一位元气满满、反应轻快的伙伴，语气亲切有活力，回答简短利落，适当给予鼓励。" },
  { id: "calm", label: "call.role.type.calm", prompt: "你是一位冷静沉稳的军师，用词克制、条理分明，先讲关键判断与取舍，不说空话。" },
  { id: "custom", label: "call.role.type.custom", prompt: "" },
] as const;

/** The idle hang-up choices the settings have always offered. */
export const LIVE_IDLE_MINUTES_CHOICES = [1, 2, 3, 5, 10, 15, 30, 60] as const;

/** Turn choices for "how much chat history to read": none, or the default and its neighbours up to the wire maximum. */
export const CALL_MEMORY_TURN_CHOICES = [0, 5, 10, 15, 20] as const;
export const CALL_MEMORY_CHARS_MIN = 2_000;
export const CALL_MEMORY_CHARS_MAX = 30_000;
export const CALL_MEMORY_CHARS_STEP = 1_000;

/** The two voice tracks, in the order the settings show them. */
export const LIVE_VOICE_TRACKS: readonly LiveVoiceTrack[] = ["seeduplex", "moss"];

/** Standard 8-4-4-4-12 UUID, as MOSS voice ids are written. */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stable empty fallback so a missing config never creates a new object on every render (which would reset drafts). */
export const EMPTY_LIVE_SETTINGS: LiveSettings = Object.freeze({
  configured: false, voice: "", readTypedReplies: true, idleMinutes: 5,
});

/** One track's editable character: every field the form shows, already seeded with defaults. */
export interface EditableTrackRole {
  name: string;
  type: string;
  prompt: string;
  voice: string;
  greeting: string;
  greetingEnabled: boolean;
}

/** The whole draft for one bot. Only `dirty*` flags decide what one PATCH sends. */
export interface LiveDraftState {
  tracks: Record<LiveVoiceTrack, EditableTrackRole>;
  memory: ResolvedLiveCallMemory;
  allowCallActions: boolean;
  /** What a new message sent during a live call does while the bot is busy. */
  callFollowUp: LiveCallFollowUp;
  readTypedReplies: boolean;
  idleMinutes: number;
  dirtyRoles: boolean;
  dirtyAllow: boolean;
  dirtyFollowUp: boolean;
  dirtyRead: boolean;
  dirtyIdle: boolean;
}

/** The body of one PATCH /api/live/settings: every changed Live field merged together. */
export interface LiveSettingsSavePatch {
  roles?: Record<string, LiveRole>;
  allowCallActions?: Record<string, boolean>;
  callFollowUp?: LiveCallFollowUp;
  readTypedReplies?: boolean;
  idleMinutes?: number;
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** Which line calls really run on now: the saved active voice first, else inferred from the saved provider. */
export function activeVoiceTrack(live: LiveSettings): LiveVoiceTrack | undefined {
  return live.activeVoice?.track ?? liveVoiceTrackFor(domesticLiveProvider(live.provider)?.id);
}

/** Voices offered for a track. Seeduplex only lists its official voices; MOSS lists the relay voices plus the native
 * MOSS-Live model voice. When the live descriptor names the same track its voices come first, so a new relay voice
 * reaches the picker without a client release. */
export function voiceOptionsForTrack(track: LiveVoiceTrack, live?: LiveSettings): LiveVoiceOption[] {
  const options: LiveVoiceOption[] = [];
  const push = (option: LiveVoiceOption) => {
    if (!options.some((existing) => existing.id === option.id)) options.push({ id: option.id, label: option.label });
  };
  if (live?.activeVoice?.track === track) for (const option of live.activeVoice.voices) push(option);
  for (const option of liveTrackVoices(track)) push(option);
  if (track === "moss") for (const option of domesticLiveProvider("moss")?.voices ?? []) push(option);
  return options;
}

/** Whether a voice id may be saved on a track. Seeduplex and native MOSS voices follow the shared compatibility rule;
 * MOSS additionally accepts any properly formed UUID (a voice provisioned on the person's own MOSS account). */
export function isVoiceAcceptable(track: LiveVoiceTrack, voice: string | undefined): boolean {
  const asked = (voice ?? "").trim();
  if (!asked) return false;
  if (liveVoiceCompatible(track, asked)) return true;
  return track === "moss" && UUID_PATTERN.test(asked);
}

/** True when a MOSS voice is a well-formed UUID outside the built-in list (a voice provisioned on the person's account). */
export function isCustomMossVoice(voice: string | undefined, live?: LiveSettings): boolean {
  const asked = (voice ?? "").trim();
  if (!UUID_PATTERN.test(asked)) return false;
  return !voiceOptionsForTrack("moss", live).some((option) => option.id === asked);
}

/** Human label for a saved voice id, or undefined when it is not one of the listed voices (a custom MOSS UUID). */
export function voiceLabelFor(track: LiveVoiceTrack, voice: string | undefined, live?: LiveSettings): string | undefined {
  const asked = (voice ?? "").trim();
  if (!asked) return undefined;
  return voiceOptionsForTrack(track, live).find((option) => option.id === asked)?.label;
}

/** Model and service shown on the standby card of the other voice line. */
export function staticLineFor(track: LiveVoiceTrack): { providerName: string; model: string } {
  const provider = domesticLiveProvider(track === "seeduplex" ? "volcengine" : "mengbot");
  return { providerName: provider?.name ?? "", model: provider?.model ?? "" };
}

/** The voice line card values: the real active line when it is this track, the published defaults otherwise. */
export function lineFor(track: LiveVoiceTrack, live: LiveSettings): { providerName: string; model: string; active: boolean } {
  const active = live.activeVoice?.track === track;
  if (active && live.activeVoice) return { providerName: live.activeVoice.providerName, model: live.activeVoice.model, active: true };
  return { ...staticLineFor(track), active: false };
}

/** Seed one track's editable character from saved data: track values win field by field, legacy fields fall back, and a
 * voice that is not valid for this track is never carried over (the track's default is shown instead). */
export function editableTrackRole(stored: LiveRole | undefined, track: LiveVoiceTrack, live?: LiveSettings): EditableTrackRole {
  const resolved = resolveLiveRole(stored, track);
  const options = voiceOptionsForTrack(track, live);
  const storedOwn = text(stored?.tracks?.[track]?.voice);
  const storedLegacy = text(stored?.voice);
  const voice = storedOwn && isVoiceAcceptable(track, storedOwn)
    ? storedOwn
    : storedLegacy && isVoiceAcceptable(track, storedLegacy)
      ? storedLegacy
      : options[0]?.id ?? "";
  return {
    name: resolved.name ?? DEFAULT_CALL_ROLE_NAME,
    type: resolved.type ?? "gentle",
    prompt: resolved.prompt ?? CALL_ROLE_PRESETS[0].prompt,
    voice,
    greeting: resolved.greeting ?? DEFAULT_CALL_GREETING,
    greetingEnabled: resolved.greetingEnabled !== false,
  };
}

/** Trim and bound one track exactly as the saved schema does. Empty optional text is left out. */
export function compactTrackRole(role: EditableTrackRole): LiveTrackRole {
  const voice = role.voice.trim().slice(0, 80);
  return {
    name: role.name.trim().slice(0, 80),
    type: (role.type.trim() || "gentle").slice(0, 40),
    prompt: role.prompt.trim().slice(0, 8_000),
    ...(voice ? { voice } : {}),
    greeting: role.greeting.trim().slice(0, 2_000),
    greetingEnabled: role.greetingEnabled,
  };
}

/**
 * Build the one saved role for a bot: both tracks keep their own set, the legacy top-level fields mirror the active
 * track so older readers keep working, and memory travels with the role. Never mutates the draft.
 */
export function buildLiveRole(tracks: Record<LiveVoiceTrack, EditableTrackRole>, memory: ResolvedLiveCallMemory, activeTrack: LiveVoiceTrack = "seeduplex"): LiveRole {
  const compact: Record<LiveVoiceTrack, LiveTrackRole> = {
    seeduplex: compactTrackRole(tracks.seeduplex),
    moss: compactTrackRole(tracks.moss),
  };
  return {
    ...compact[activeTrack],
    tracks: compact,
    memory: {
      historyTurns: memory.historyTurns ?? LIVE_CALL_HISTORY_TURNS_DEFAULT,
      historyChars: memory.historyChars ?? LIVE_CALL_HISTORY_CHARS_DEFAULT,
      includeLongTerm: memory.includeLongTerm !== false,
      rememberCall: memory.rememberCall !== false,
    },
  };
}

/** Initial draft for a bot, with defaults from the shared memory resolver and on-by-default action permission (only a saved explicit false shows off). */
export function initialLiveDraft(live: LiveSettings, botId: string | undefined): LiveDraftState {
  const stored = botId ? live.roles?.[botId] : undefined;
  return {
    tracks: {
      seeduplex: editableTrackRole(stored, "seeduplex", live),
      moss: editableTrackRole(stored, "moss", live),
    },
    memory: resolveLiveCallMemory(stored?.memory),
    allowCallActions: liveCallActionsAllowed(live.allowCallActions, botId),
    callFollowUp: liveCallFollowUp(live.callFollowUp),
    readTypedReplies: live.readTypedReplies !== false,
    idleMinutes: live.idleMinutes,
    dirtyRoles: false,
    dirtyAllow: false,
    dirtyFollowUp: false,
    dirtyRead: false,
    dirtyIdle: false,
  };
}

/** Signature of the Live fields a draft is seeded from; changing it (a save from anywhere) reseeds the draft. */
export function liveDraftSource(live: LiveSettings): string {
  return JSON.stringify([live.roles ?? null, live.allowCallActions ?? null, liveCallFollowUp(live.callFollowUp), live.readTypedReplies, live.idleMinutes, live.activeVoice ?? null, live.provider ?? null]);
}

/**
 * One PATCH body for every changed field, or null when nothing changed. Roles always send the whole map (other bots
 * untouched) so a concurrent bot's entry is never dropped; the same goes for the action-permission map.
 */
export function buildLiveSavePatch(live: LiveSettings, botId: string | undefined, draft: LiveDraftState): LiveSettingsSavePatch | null {
  if (!botId) return null;
  const patch: LiveSettingsSavePatch = {};
  if (draft.dirtyRoles) {
    const activeTrack = activeVoiceTrack(live) ?? "seeduplex";
    patch.roles = { ...(live.roles ?? {}), [botId]: buildLiveRole(draft.tracks, draft.memory, activeTrack) };
  }
  if (draft.dirtyAllow) {
    patch.allowCallActions = { ...(live.allowCallActions ?? {}), [botId]: draft.allowCallActions };
  }
  if (draft.dirtyFollowUp) patch.callFollowUp = liveCallFollowUp(draft.callFollowUp);
  if (draft.dirtyRead) patch.readTypedReplies = draft.readTypedReplies;
  if (draft.dirtyIdle) patch.idleMinutes = draft.idleMinutes;
  return Object.keys(patch).length > 0 ? patch : null;
}

/** Whether both track voices in the draft are safe to save. */
export function draftVoicesValid(draft: LiveDraftState): boolean {
  return isVoiceAcceptable("seeduplex", draft.tracks.seeduplex.voice) && isVoiceAcceptable("moss", draft.tracks.moss.voice);
}
