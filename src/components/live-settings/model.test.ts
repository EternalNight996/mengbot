import { describe, expect, it } from "vitest";

import { domesticLiveProvider } from "../../../shared/live-providers";
import type { LiveRole, LiveSettings } from "../../../shared/live-call-wire";
import {
  activeVoiceTrack, buildLiveRole, buildLiveSavePatch, CALL_ROLE_PRESETS, compactTrackRole, DEFAULT_CALL_GREETING, draftVoicesValid,
  editableTrackRole, initialLiveDraft, isCustomMossVoice, isVoiceAcceptable, lineFor, liveDraftSource, voiceLabelFor, voiceOptionsForTrack,
} from "./model";

const MOSS_1 = domesticLiveProvider("mengbot")!.voices[0]!.id;
const MOSS_2 = domesticLiveProvider("mengbot")!.voices[1]!.id;
const SEED_1 = domesticLiveProvider("volcengine")!.voices[0]!.id;
const SEED_2 = domesticLiveProvider("volcengine")!.voices[1]!.id;
const CUSTOM_UUID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const GENTLE = CALL_ROLE_PRESETS[0].prompt;

const live = (patch: Partial<LiveSettings> = {}): LiveSettings => ({
  configured: true, provider: "mengbot", voice: "", readTypedReplies: true, idleMinutes: 5, ...patch,
});
const active = (track: "seeduplex" | "moss", model = track === "seeduplex" ? "doubao-seed-duplex-1.2.6.1" : "moss-vl-realtime-1.0"): LiveSettings["activeVoice"] => ({
  track, providerName: track === "seeduplex" ? "MengBot 聚合 · Seeduplex" : "MengBot 聚合实时语音", model, voices: voiceOptionsForTrack(track, live()),
});

describe("active voice line", () => {
  it("uses the service's activeVoice first, then infers from the saved provider", () => {
    expect(activeVoiceTrack(live({ activeVoice: active("seeduplex") }))).toBe("seeduplex");
    expect(activeVoiceTrack(live({ activeVoice: active("moss") }))).toBe("moss");
    expect(activeVoiceTrack(live({ provider: "volcengine" }))).toBe("seeduplex");
    expect(activeVoiceTrack(live({ provider: "mengbot" }))).toBe("moss");
    expect(activeVoiceTrack(live({ provider: "moss" }))).toBe("moss");
    expect(activeVoiceTrack(live({ provider: "openai" }))).toBeUndefined();
  });

  it("describes the real line when it is active and the published defaults for the standby line", () => {
    const l = live({ activeVoice: active("seeduplex") });
    expect(lineFor("seeduplex", l)).toEqual({ providerName: "MengBot 聚合 · Seeduplex", model: "doubao-seed-duplex-1.2.6.1", active: true });
    expect(lineFor("moss", l)).toEqual({ providerName: "MengBot 聚合实时语音", model: "moss-vl-realtime-1.0", active: false });
  });
});

describe("voice options and validation", () => {
  it("offers only official Seeduplex voices on the Seeduplex track, never MOSS voices", () => {
    const ids = voiceOptionsForTrack("seeduplex", live()).map((option) => option.id);
    expect(ids).toEqual([SEED_1, SEED_2, domesticLiveProvider("volcengine")!.voices[2]!.id]);
    expect(ids).not.toContain(MOSS_1);
    expect(ids).not.toContain("moss-live-1.0");
    expect(isCustomMossVoice(SEED_1)).toBe(false);
  });

  it("offers the MOSS relay voices plus the native MOSS-Live voice, and nothing from Seeduplex", () => {
    const ids = voiceOptionsForTrack("moss", live()).map((option) => option.id);
    expect(ids).toEqual([MOSS_1, MOSS_2, "moss-live-1.0"]);
    expect(ids).not.toContain(SEED_1);
    expect(voiceLabelFor("moss", MOSS_2)).toContain("沐沐");
    expect(voiceLabelFor("moss", "moss-live-1.0")).toBe("MOSS-Live 1.0");
    expect(voiceLabelFor("moss", CUSTOM_UUID)).toBeUndefined();
  });

  it("keeps the voice list from the activeVoice descriptor when the service reports the same track", () => {
    const described = [{ id: "future-relay-voice", label: "Future relay voice" }];
    const l = live({ activeVoice: { track: "moss", providerName: "Relay", model: "m", voices: described } });
    expect(voiceOptionsForTrack("moss", l)[0]).toEqual(described[0]);
    expect(voiceOptionsForTrack("seeduplex", l).map((option) => option.id)).not.toContain("future-relay-voice");
  });

  it("validates Seeduplex voices strictly and lets MOSS keep built-ins, moss-live-1.0 and a well-formed custom UUID", () => {
    expect(isVoiceAcceptable("seeduplex", SEED_1)).toBe(true);
    expect(isVoiceAcceptable("seeduplex", MOSS_1)).toBe(false);
    expect(isVoiceAcceptable("seeduplex", CUSTOM_UUID)).toBe(false);
    expect(isVoiceAcceptable("moss", MOSS_1)).toBe(true);
    expect(isVoiceAcceptable("moss", "moss-live-1.0")).toBe(true);
    expect(isVoiceAcceptable("moss", CUSTOM_UUID)).toBe(true);
    expect(isVoiceAcceptable("moss", CUSTOM_UUID.toUpperCase())).toBe(true);
    expect(isVoiceAcceptable("moss", "not-a-voice")).toBe(false);
    expect(isVoiceAcceptable("moss", "moss-live-1.0 ")).toBe(true);
    expect(isVoiceAcceptable("moss", "")).toBe(false);
    expect(isVoiceAcceptable("moss", undefined)).toBe(false);
    expect(isCustomMossVoice(CUSTOM_UUID)).toBe(true);
    expect(isCustomMossVoice(MOSS_1)).toBe(false);
    expect(isCustomMossVoice("")).toBe(false);
  });
});

describe("seeding one track's editable character", () => {
  it("fills fresh defaults: 小梦 as the name, gentle preset, each track's own default voice, default greeting enabled", () => {
    expect(editableTrackRole(undefined, "seeduplex", live())).toEqual({
      name: "小梦", type: "gentle", prompt: GENTLE, voice: SEED_1, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true,
    });
    expect(editableTrackRole(undefined, "moss", live())).toEqual({
      name: "小梦", type: "gentle", prompt: GENTLE, voice: MOSS_1, greeting: DEFAULT_CALL_GREETING, greetingEnabled: true,
    });
  });

  it("legacy fields are inherited by both tracks, but a legacy voice only by the track it belongs to", () => {
    const legacy: LiveRole = { name: "旧名", type: "advisor", prompt: "旧口吻", voice: MOSS_2, greeting: "嗨 {name}", greetingEnabled: false };
    expect(editableTrackRole(legacy, "moss", live())).toEqual({
      name: "旧名", type: "advisor", prompt: "旧口吻", voice: MOSS_2, greeting: "嗨 {name}", greetingEnabled: false,
    });
    // The MOSS UUID is dropped on Seeduplex: the form shows Seeduplex's default instead, never another track's voice.
    expect(editableTrackRole(legacy, "seeduplex", live())).toEqual({
      name: "旧名", type: "advisor", prompt: "旧口吻", voice: SEED_1, greeting: "嗨 {name}", greetingEnabled: false,
    });
  });

  it("per-track values win over legacy and both tracks stay independent", () => {
    const stored: LiveRole = {
      name: "旧名", type: "gentle", prompt: "旧口吻", voice: MOSS_2, greeting: "旧开场 {name}", greetingEnabled: true,
      tracks: {
        seeduplex: { name: "豆包小光", type: "advisor", prompt: "豆包口吻", voice: SEED_2, greetingEnabled: false },
        moss: { name: "MOSS 小梦", voice: MOSS_1, greeting: "MOSS 开场 {name}" },
      },
    };
    expect(editableTrackRole(stored, "seeduplex", live())).toEqual({
      name: "豆包小光", type: "advisor", prompt: "豆包口吻", voice: SEED_2, greeting: "旧开场 {name}", greetingEnabled: false,
    });
    expect(editableTrackRole(stored, "moss", live())).toEqual({
      name: "MOSS 小梦", type: "gentle", prompt: "旧口吻", voice: MOSS_1, greeting: "MOSS 开场 {name}", greetingEnabled: true,
    });
  });

  it("keeps a saved custom MOSS UUID in the MOSS form instead of silently replacing it", () => {
    const stored: LiveRole = { tracks: { moss: { voice: CUSTOM_UUID } } };
    expect(editableTrackRole(stored, "moss", live()).voice).toBe(CUSTOM_UUID);
    expect(editableTrackRole({ ...stored, voice: CUSTOM_UUID }, "seeduplex", live()).voice).toBe(SEED_1);
  });

  it("an invalid stored track voice falls back to the default rather than being carried", () => {
    const stored: LiveRole = { tracks: { seeduplex: { voice: MOSS_1 } } };
    expect(editableTrackRole(stored, "seeduplex", live()).voice).toBe(SEED_1);
    expect(editableTrackRole({ tracks: { moss: { voice: "not-a-voice" } } }, "moss", live()).voice).toBe(MOSS_1);
  });
});

describe("building the saved role and the single PATCH body", () => {
  const tracks = {
    seeduplex: { name: " 豆包小光 ", type: "advisor", prompt: " 豆包口吻 ", voice: SEED_2, greeting: " 你好 {name} ", greetingEnabled: false },
    moss: { name: "MOSS 小梦", type: "calm", prompt: "MOSS 口吻", voice: MOSS_1, greeting: "MOSS 你好 {name}", greetingEnabled: true },
  };
  const memory = { historyTurns: 10, historyChars: 8000, includeLongTerm: true, rememberCall: false };

  it("compacts one track the way the schema bounds it", () => {
    expect(compactTrackRole(tracks.seeduplex)).toEqual({
      name: "豆包小光", type: "advisor", prompt: "豆包口吻", voice: SEED_2, greeting: "你好 {name}", greetingEnabled: false,
    });
    expect(compactTrackRole({ ...tracks.moss, voice: "  " })).not.toHaveProperty("voice");
  });

  it("keeps both tracks, mirrors the active one at the top level and carries memory", () => {
    const forSeed = buildLiveRole(tracks, memory, "seeduplex");
    expect(forSeed).toEqual({
      name: "豆包小光", type: "advisor", prompt: "豆包口吻", voice: SEED_2, greeting: "你好 {name}", greetingEnabled: false,
      tracks: { seeduplex: compactTrackRole(tracks.seeduplex), moss: compactTrackRole(tracks.moss) },
      memory,
    });
    const forMoss = buildLiveRole(tracks, memory, "moss");
    expect(forMoss).toMatchObject({ name: "MOSS 小梦", type: "calm", prompt: "MOSS 口吻", voice: MOSS_1, greeting: "MOSS 你好 {name}", greetingEnabled: true });
    expect(forMoss.tracks).toEqual(forSeed.tracks);
    // Building never mutates the draft.
    expect(tracks.seeduplex.name).toBe(" 豆包小光 ");
  });

  it("keeps a custom MOSS UUID in the MOSS track and mirrors it only when MOSS is the active line", () => {
    const custom = { ...tracks, moss: { ...tracks.moss, voice: CUSTOM_UUID } };
    expect(buildLiveRole(custom, memory, "moss").voice).toBe(CUSTOM_UUID);
    expect(buildLiveRole(custom, memory, "seeduplex").voice).toBe(SEED_2);
    expect(buildLiveRole(custom, memory, "seeduplex").tracks!.moss!.voice).toBe(CUSTOM_UUID);
  });

  it("seeds the draft from saved data with the shared memory defaults and on-by-default action permission", () => {
    const draft = initialLiveDraft(live(), "atlas");
    expect(draft.memory).toEqual({ historyTurns: 15, historyChars: 12000, includeLongTerm: true, rememberCall: true });
    expect(draft.allowCallActions).toBe(true);
    // Only an explicit false for this bot stays off; another bot's false or a missing bot id does not leak in.
    expect(initialLiveDraft(live({ allowCallActions: { atlas: false, other: true } }), "atlas").allowCallActions).toBe(false);
    expect(initialLiveDraft(live({ allowCallActions: { other: false } }), "atlas").allowCallActions).toBe(true);
    expect(initialLiveDraft(live(), undefined).allowCallActions).toBe(false);
    expect(draft.readTypedReplies).toBe(true);
    expect(draft.idleMinutes).toBe(5);
    // Messages sent during a live call interject by default; older configs without the field seed the same way.
    expect(draft.callFollowUp).toBe("steer");
    expect(initialLiveDraft(live({ callFollowUp: undefined }), "atlas").callFollowUp).toBe("steer");
    expect(initialLiveDraft(live({ callFollowUp: "queue" }), "atlas").callFollowUp).toBe("queue");
    expect(initialLiveDraft(live({ callFollowUp: "steer" }), "atlas").callFollowUp).toBe("steer");
    expect(draft.dirtyRoles || draft.dirtyAllow || draft.dirtyFollowUp || draft.dirtyRead || draft.dirtyIdle).toBe(false);
    const saved = initialLiveDraft(live({
      allowCallActions: { atlas: true, other: false }, readTypedReplies: false, idleMinutes: 15,
      roles: { atlas: { name: "小梦", memory: { historyTurns: 5, historyChars: 6000, includeLongTerm: false, rememberCall: false } } },
    }), "atlas");
    expect(saved.memory).toEqual({ historyTurns: 5, historyChars: 6000, includeLongTerm: false, rememberCall: false });
    expect(saved.allowCallActions).toBe(true);
    expect(saved.readTypedReplies).toBe(false);
    expect(saved.idleMinutes).toBe(15);
    expect(saved.tracks.seeduplex.name).toBe("小梦");
  });

  it("returns null when nothing changed, and builds one body per changed field", () => {
    const base = live({ roles: { other: { name: "另一个" } }, allowCallActions: { other: true } });
    expect(buildLiveSavePatch(base, "atlas", initialLiveDraft(base, "atlas"))).toBeNull();

    const memoryDraft = { ...initialLiveDraft(base, "atlas"), memory: { historyTurns: 5, historyChars: 8000, includeLongTerm: false, rememberCall: false }, dirtyRoles: true };
    expect(buildLiveSavePatch(base, "atlas", memoryDraft)).toEqual({
      roles: { other: { name: "另一个" }, atlas: buildLiveRole(initialLiveDraft(base, "atlas").tracks, memoryDraft.memory, "moss") },
    });

    // The draft starts on by default; turning this bot off writes an explicit false and keeps the whole map.
    const allowDraft = { ...initialLiveDraft(base, "atlas"), allowCallActions: false, dirtyAllow: true };
    expect(buildLiveSavePatch(base, "atlas", allowDraft)).toEqual({ allowCallActions: { other: true, atlas: false } });
    const offBase = live({ allowCallActions: { other: true, atlas: false } });
    expect(initialLiveDraft(offBase, "atlas").allowCallActions).toBe(false);
    const turnedOn = { ...initialLiveDraft(offBase, "atlas"), allowCallActions: true, dirtyAllow: true };
    expect(buildLiveSavePatch(offBase, "atlas", turnedOn)).toEqual({ allowCallActions: { other: true, atlas: true } });

    const readDraft = { ...initialLiveDraft(base, "atlas"), readTypedReplies: false, dirtyRead: true };
    expect(buildLiveSavePatch(base, "atlas", readDraft)).toEqual({ readTypedReplies: false });

    const idleDraft = { ...initialLiveDraft(base, "atlas"), idleMinutes: 30, dirtyIdle: true };
    expect(buildLiveSavePatch(base, "atlas", idleDraft)).toEqual({ idleMinutes: 30 });

    // Follow-up style travels alone, and an explicit queue choice writes the value; switching back writes steer.
    const followDraft = { ...initialLiveDraft(base, "atlas"), callFollowUp: "queue" as const, dirtyFollowUp: true };
    expect(buildLiveSavePatch(base, "atlas", followDraft)).toEqual({ callFollowUp: "queue" });
    const queuedBase = live({ callFollowUp: "queue" });
    expect(initialLiveDraft(queuedBase, "atlas").callFollowUp).toBe("queue");
    const backToSteer = { ...initialLiveDraft(queuedBase, "atlas"), callFollowUp: "steer" as const, dirtyFollowUp: true };
    expect(buildLiveSavePatch(queuedBase, "atlas", backToSteer)).toEqual({ callFollowUp: "steer" });
    expect(buildLiveSavePatch(queuedBase, "atlas", initialLiveDraft(queuedBase, "atlas"))).toBeNull();
  });

  it("merges role, permission and global edits into one body and mirrors the active track at the top level", () => {
    const base = live({ activeVoice: active("seeduplex"), roles: { other: { name: "另一个" } }, allowCallActions: { other: true } });
    const draft = initialLiveDraft(base, "atlas");
    const edited = {
      ...draft,
      tracks: {
        ...draft.tracks,
        seeduplex: { ...draft.tracks.seeduplex, name: "小光", voice: SEED_2 },
        moss: { ...draft.tracks.moss, name: "MOSS 套", voice: MOSS_2 },
      },
      memory: { ...draft.memory, historyTurns: 20, historyChars: 30000 },
      allowCallActions: true,
      readTypedReplies: false,
      idleMinutes: 10,
      dirtyRoles: true, dirtyAllow: true, dirtyRead: true, dirtyIdle: true,
    };
    const patch = buildLiveSavePatch(base, "atlas", edited)!;
    expect(Object.keys(patch).sort()).toEqual(["allowCallActions", "idleMinutes", "readTypedReplies", "roles"]);
    expect(patch.allowCallActions).toEqual({ other: true, atlas: true });
    expect(patch.readTypedReplies).toBe(false);
    expect(patch.idleMinutes).toBe(10);
    expect(patch.roles!.other).toEqual({ name: "另一个" });
    const role = patch.roles!.atlas!;
    expect(role).toMatchObject({ name: "小光", voice: SEED_2 });
    expect(role.tracks!.moss).toMatchObject({ name: "MOSS 套", voice: MOSS_2 });
    expect(role.memory).toEqual({ historyTurns: 20, historyChars: 30000, includeLongTerm: true, rememberCall: true });
    // The original saved role is never mutated.
    expect(base.roles).toEqual({ other: { name: "另一个" } });
  });

  it("validates both draft voices together", () => {
    const draft = initialLiveDraft(live(), "atlas");
    expect(draftVoicesValid(draft)).toBe(true);
    expect(draftVoicesValid({ ...draft, tracks: { ...draft.tracks, moss: { ...draft.tracks.moss, voice: "" } } })).toBe(false);
    expect(draftVoicesValid({ ...draft, tracks: { ...draft.tracks, moss: { ...draft.tracks.moss, voice: CUSTOM_UUID } } })).toBe(true);
    expect(draftVoicesValid({ ...draft, tracks: { ...draft.tracks, seeduplex: { ...draft.tracks.seeduplex, voice: MOSS_1 } } })).toBe(false);
  });

  it("changes its source signature only when saved Live fields change", () => {
    const base = live({ activeVoice: active("seeduplex"), roles: { atlas: { name: "小梦" } } });
    expect(liveDraftSource({ ...base })).toBe(liveDraftSource(base));
    expect(liveDraftSource({ ...base, readTypedReplies: false })).not.toBe(liveDraftSource(base));
    expect(liveDraftSource({ ...base, roles: { atlas: { name: "新名" } } })).not.toBe(liveDraftSource(base));
    expect(liveDraftSource({ ...base, callFollowUp: "queue" })).not.toBe(liveDraftSource(base));
    expect(liveDraftSource({ ...base, callFollowUp: undefined })).toBe(liveDraftSource(base));
  });
});
