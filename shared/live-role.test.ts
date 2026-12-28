import { describe, expect, it } from "vitest";
import { domesticLiveProvider } from "./live-providers.ts";
import { DEFAULT_CALL_ROLE_NAME, LIVE_VOICE_UUID_PATTERN, liveCallActionsAllowed, liveRoleDisplayName, liveTrackVoices, liveVoiceCompatible, liveVoiceTrackFor, resolveLiveRole } from "./live-role.ts";
import type { LiveRole } from "./live-call-wire.ts";

const MOSS_VOICE = "6c3152b1-1d4f-4e49-ade3-09f447712fec";
const MOSS_VOICE_2 = "6cc93520-3207-4f7a-bca9-2d560b9c306b";
const SEED_VOICE = "zh_female_xiaohe_jupiter_bigtts";
const SEED_VOICE_2 = "zh_male_xiaotian_jupiter_bigtts";

describe("voice track follows the wire protocol, not the provider id", () => {
  it("maps every domestic provider and gateway protocol to its track", () => {
    expect(liveVoiceTrackFor("volcengine")).toBe("seeduplex");
    expect(liveVoiceTrackFor("mengbot", "seeduplex")).toBe("seeduplex"); // gateway relay forwarding Seeduplex
    expect(liveVoiceTrackFor("mengbot", "moss")).toBe("moss");
    expect(liveVoiceTrackFor("mengbot")).toBe("moss");
    expect(liveVoiceTrackFor("moss")).toBe("moss");
    // openai-ws vendors and OpenAI/Azure have no track of their own.
    for (const id of ["dashscope", "zhipu", "minimax", "xfyun", undefined] as const) expect(liveVoiceTrackFor(id)).toBeUndefined();
    expect(liveVoiceTrackFor("volcengine", "seeduplex")).toBe("seeduplex");
  });
  it("offers the official volcengine voices on Seeduplex and the mengbot MOSS voices on MOSS", () => {
    const seed = domesticLiveProvider("volcengine")!;
    expect(liveTrackVoices("seeduplex").map((voice) => voice.id)).toEqual(seed.voices.map((voice) => voice.id));
    expect(liveTrackVoices("seeduplex")).toHaveLength(3);
    expect(liveTrackVoices("seeduplex").map((voice) => voice.id)).toContain(SEED_VOICE);
    const moss = domesticLiveProvider("mengbot")!;
    expect(liveTrackVoices("moss").map((voice) => voice.id)).toEqual(moss.voices.map((voice) => voice.id));
    expect(liveTrackVoices("moss").map((voice) => voice.id)).toEqual([MOSS_VOICE, MOSS_VOICE_2]);
    // A Seeduplex voice is never valid for MOSS and a MOSS UUID never valid for Seeduplex.
    expect(liveVoiceCompatible("moss", SEED_VOICE)).toBe(false);
    expect(liveVoiceCompatible("seeduplex", MOSS_VOICE)).toBe(false);
    expect(liveVoiceCompatible("seeduplex", ` ${SEED_VOICE} `)).toBe(true);
    expect(liveVoiceCompatible("moss", MOSS_VOICE_2)).toBe(true);
    expect(liveVoiceCompatible("moss", "moss-live-1.0")).toBe(true); // native MOSS-Live model voice
    expect(liveVoiceCompatible("seeduplex", "")).toBe(false);
  });
});

describe("MOSS accepts custom UUID voices; Seeduplex never does", () => {
  const CUSTOM_LOWER = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
  const CUSTOM_UPPER = "A1B2C3D4-E5F6-4A7B-8C9D-0E1F2A3B4C5D";
  it("accepts any well-formed 8-4-4-4-12 hex UUID on the MOSS track (any case, trimmed), next to the built-ins", () => {
    for (const voice of [CUSTOM_LOWER, CUSTOM_UPPER, `  ${CUSTOM_LOWER}  \n`, "00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff"]) {
      expect(liveVoiceCompatible("moss", voice), JSON.stringify(voice)).toBe(true);
    }
    expect(liveVoiceCompatible("moss", MOSS_VOICE)).toBe(true); // built-ins still work
    expect(liveVoiceCompatible("moss", MOSS_VOICE_2.toUpperCase())).toBe(true); // a built-in typed in upper case is still a UUID
    expect(liveVoiceCompatible("moss", " moss-live-1.0 ")).toBe(true);
    expect(LIVE_VOICE_UUID_PATTERN.test(CUSTOM_UPPER)).toBe(true);
  });
  it("rejects strings that are not a built-in, moss-live-1.0 or a valid UUID", () => {
    for (const voice of [
      "", "   ", undefined,
      "my-custom-voice", "custom", "moss-live-1.1", "moss-live-1.0.0",
      "a1b2c3d4e5f64a7b8c9d0e1f2a3b4c5d", // no dashes
      "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5", // last group too short (11)
      "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5dd", // last group too long (13)
      "a1b2c3d4e-e5f6-4a7b-8c9d-0e1f2a3b4c5d", // first group too long
      "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5g", // non-hex
      "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d-", // trailing dash
      "{a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d}", // braces are not UUID characters
      `${CUSTOM_LOWER} ${CUSTOM_LOWER}`, // two ids are not one
      `${SEED_VOICE}`, // a Seeduplex official voice is never a MOSS voice
    ]) {
      expect(liveVoiceCompatible("moss", voice), JSON.stringify(voice)).toBe(false);
    }
  });
  it("Seeduplex keeps only the three official volcengine voices and rejects every UUID, including a custom upper-case one", () => {
    for (const voice of domesticLiveProvider("volcengine")!.voices.map((option) => option.id)) expect(liveVoiceCompatible("seeduplex", voice)).toBe(true);
    for (const voice of [CUSTOM_LOWER, CUSTOM_UPPER, MOSS_VOICE, MOSS_VOICE_2, "moss-live-1.0", "00000000-0000-0000-0000-000000000000", "my-custom-voice", `${SEED_VOICE}-extra`]) {
      expect(liveVoiceCompatible("seeduplex", voice), JSON.stringify(voice)).toBe(false);
    }
  });
  it("resolveLiveRole keeps a legal custom MOSS UUID (trimmed) and still drops it on Seeduplex", () => {
    const role: LiveRole = { tracks: { moss: { name: "MOSS 小光", voice: `  ${CUSTOM_UPPER}  ` }, seeduplex: { voice: CUSTOM_LOWER } } };
    expect(resolveLiveRole(role, "moss")).toMatchObject({ name: "MOSS 小光", voice: CUSTOM_UPPER });
    // The MOSS custom UUID is a track value for MOSS; it must not leak into the Seeduplex character, whose own value is invalid too.
    expect(resolveLiveRole(role, "seeduplex").voice).toBeUndefined();
    // Legacy top-level custom UUID: valid on MOSS, dropped on Seeduplex.
    expect(resolveLiveRole({ voice: ` ${CUSTOM_LOWER} ` }, "moss").voice).toBe(CUSTOM_LOWER);
    expect(resolveLiveRole({ voice: CUSTOM_LOWER }, "seeduplex").voice).toBeUndefined();
    // An invalid custom string is dropped on both tracks.
    expect(resolveLiveRole({ voice: "my-custom-voice" }, "moss").voice).toBeUndefined();
    expect(resolveLiveRole({ voice: "my-custom-voice" }, "seeduplex").voice).toBeUndefined();
    // A valid Seeduplex official voice stays untouched, and a MOSS track cannot borrow it.
    expect(resolveLiveRole({ tracks: { seeduplex: { voice: SEED_VOICE_2 } } }, "seeduplex").voice).toBe(SEED_VOICE_2);
    expect(resolveLiveRole({ tracks: { moss: { voice: SEED_VOICE_2 } } }, "moss").voice).toBeUndefined();
  });
});

describe("resolveLiveRole: per-track values win, legacy fields are the fallback", () => {
  const legacy: LiveRole = { name: "旧名字", type: "gentle", prompt: "旧口吻", voice: MOSS_VOICE, greeting: "旧开场 {name}", greetingEnabled: true };

  it("returns the legacy fields unchanged when the bot has no tracks (old saved data keeps working)", () => {
    expect(resolveLiveRole(legacy, "moss")).toEqual(legacy);
    expect(resolveLiveRole(legacy, "seeduplex")).toEqual({ name: "旧名字", type: "gentle", prompt: "旧口吻", greeting: "旧开场 {name}", greetingEnabled: true });
    expect(resolveLiveRole(undefined, "seeduplex")).toEqual({});
    expect(resolveLiveRole(null, undefined)).toEqual({});
    expect(resolveLiveRole(legacy, undefined)).toEqual(legacy);
  });

  it("prefers tracks[track] field by field and falls back to legacy for fields the track leaves out", () => {
    const role: LiveRole = {
      ...legacy,
      tracks: {
        seeduplex: { name: "豆包小光", voice: SEED_VOICE, prompt: "豆包口吻", greetingEnabled: false },
        moss: { voice: MOSS_VOICE_2, greeting: "MOSS 开场 {name}" },
      },
    };
    expect(resolveLiveRole(role, "seeduplex")).toEqual({ name: "豆包小光", type: "gentle", prompt: "豆包口吻", voice: SEED_VOICE, greeting: "旧开场 {name}", greetingEnabled: false });
    expect(resolveLiveRole(role, "moss")).toEqual({ name: "旧名字", type: "gentle", prompt: "旧口吻", voice: MOSS_VOICE_2, greeting: "MOSS 开场 {name}", greetingEnabled: true });
    // Empty strings on a track do not erase the legacy fallback.
    expect(resolveLiveRole({ ...legacy, tracks: { seeduplex: { name: "  ", prompt: "", voice: "" } } }, "seeduplex")).toMatchObject({ name: "旧名字", prompt: "旧口吻" });
    // The other track's values are never consulted.
    expect(resolveLiveRole({ tracks: { moss: { name: "MOSS 名", voice: MOSS_VOICE_2 } } }, "seeduplex").name).toBeUndefined();
  });

  it("drops a legacy voice that does not belong to the active track instead of sending it there", () => {
    // Legacy MOSS UUID saved before tracks existed: Seeduplex ignores it and uses its default voice.
    expect(resolveLiveRole(legacy, "seeduplex").voice).toBeUndefined();
    // Legacy Seeduplex voice is fine on Seeduplex, dropped on MOSS.
    expect(resolveLiveRole({ voice: SEED_VOICE_2 }, "seeduplex").voice).toBe(SEED_VOICE_2);
    expect(resolveLiveRole({ voice: SEED_VOICE_2 }, "moss").voice).toBeUndefined();
    // A track voice is validated the same way; when invalid, a compatible legacy voice still applies.
    expect(resolveLiveRole({ voice: MOSS_VOICE, tracks: { seeduplex: { voice: SEED_VOICE } } }, "seeduplex").voice).toBe(SEED_VOICE);
    expect(resolveLiveRole({ voice: MOSS_VOICE, tracks: { seeduplex: { voice: MOSS_VOICE_2 } } }, "seeduplex").voice).toBeUndefined();
    expect(resolveLiveRole({ voice: SEED_VOICE, tracks: { moss: { voice: SEED_VOICE } } }, "moss").voice).toBeUndefined();
    expect(resolveLiveRole({ voice: "not-a-voice" }, "moss").voice).toBeUndefined();
    expect(resolveLiveRole({ voice: ` ${SEED_VOICE} ` }, "seeduplex").voice).toBe(SEED_VOICE);
  });

  it("never mutates the saved role", () => {
    const role: LiveRole = { ...legacy, tracks: { seeduplex: { voice: SEED_VOICE }, moss: { voice: MOSS_VOICE_2 } } };
    const snapshot = JSON.stringify(role);
    resolveLiveRole(role, "seeduplex");
    resolveLiveRole(role, "moss");
    expect(JSON.stringify(role)).toBe(snapshot);
  });
});

describe("liveRoleDisplayName: every voice role defaults to 小梦", () => {
  it("uses the role's own name when one was written, otherwise 小梦 — never the bot's name", () => {
    expect(DEFAULT_CALL_ROLE_NAME).toBe("小梦");
    expect(liveRoleDisplayName(undefined)).toBe("小梦");
    expect(liveRoleDisplayName(null)).toBe("小梦");
    expect(liveRoleDisplayName({})).toBe("小梦");
    expect(liveRoleDisplayName({ name: "   " })).toBe("小梦");
    expect(liveRoleDisplayName({ name: "  小秘书  " })).toBe("小秘书");
  });
});

describe("liveCallActionsAllowed: acting during a call is on unless that bot is explicitly turned off", () => {
  it("treats a missing map or a missing bot entry as allowed (new bots and older configs)", () => {
    expect(liveCallActionsAllowed(undefined, "atlas")).toBe(true);
    expect(liveCallActionsAllowed(null, "atlas")).toBe(true);
    expect(liveCallActionsAllowed({}, "atlas")).toBe(true);
    expect(liveCallActionsAllowed({ other: false }, "atlas")).toBe(true);
    expect(liveCallActionsAllowed({ atlas: true }, "atlas")).toBe(true);
  });
  it("keeps an existing explicit false off for that bot only, and never allows an unknown bot", () => {
    const saved = { atlas: false, other: true };
    expect(liveCallActionsAllowed(saved, "atlas")).toBe(false);
    expect(liveCallActionsAllowed(saved, "other")).toBe(true);
    expect(liveCallActionsAllowed(saved, "newcomer")).toBe(true);
    expect(liveCallActionsAllowed({}, "")).toBe(false);
    expect(liveCallActionsAllowed(undefined, undefined)).toBe(false);
  });
});
