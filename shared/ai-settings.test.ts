import { describe, expect, it } from "vitest";
import {
  AI_CAPABILITY_IDS, AI_LEGACY_VOICE_ID, AI_SPEECH_CAPABILITY_IDS, aiSettingsView, canonicalAiSettings,
  legacyVoiceSlotForModel, normalizeAiSettings,
} from "./ai-settings.ts";

const fixed = (modelId: string, updatedAt?: number) => ({ mode: "fixed" as const, modelId, ...(updatedAt !== undefined ? { updatedAt } : {}) });
const auto = { mode: "auto" as const };

describe("independent tts and asr slots with legacy voice compatibility", () => {
  it("exports the exact new capability order and explicit legacy/stored ids", () => {
    expect(AI_CAPABILITY_IDS).toEqual(["chat", "image", "video", "call", "tts", "asr", "judge"]);
    expect(AI_SPEECH_CAPABILITY_IDS).toEqual(["tts", "asr"]);
    expect(AI_LEGACY_VOICE_ID).toBe("voice");
    expect(legacyVoiceSlotForModel("mb:minimax-speech-2.8-hd")).toBe("tts");
    expect(legacyVoiceSlotForModel("mb:wand-asr-v1")).toBe("asr");
    expect(legacyVoiceSlotForModel("own:moss-transcribe-1.0")).toBe("asr");
    expect(legacyVoiceSlotForModel("own:deepseek-tts")).toBe("tts");
    expect(legacyVoiceSlotForModel("mb:future-unknown-model")).toBe("tts");
  });

  it("maps a legacy fixed mb TTS voice only into tts and leaves asr automatic", () => {
    const normalized = normalizeAiSettings({ takeover: false, caps: { voice: fixed("mb:minimax-speech-2.8-hd", 123) } });
    expect(normalized?.caps).toEqual({ tts: fixed("mb:minimax-speech-2.8-hd", 123), asr: auto });
    expect(normalized?.caps).not.toHaveProperty("voice");
    const view = aiSettingsView(normalized);
    expect(view.caps).toEqual({ tts: fixed("mb:minimax-speech-2.8-hd", 123), asr: auto });
    expect(view.caps).not.toHaveProperty("voice");
  });

  it("maps a legacy fixed ASR-shaped mb voice only into asr and leaves tts automatic", () => {
    const normalized = normalizeAiSettings({ caps: { voice: fixed("mb:wand-asr-v1") } });
    expect(normalized?.caps).toEqual({ tts: auto, asr: fixed("mb:wand-asr-v1") });
    expect(normalized?.caps).not.toHaveProperty("voice");
    // Unknown legacy names keep the historical TTS meaning verbatim rather than being dropped or sent to ASR.
    expect(normalizeAiSettings({ caps: { voice: fixed("mb:future-voice-model") } })?.caps).toEqual({ tts: fixed("mb:future-voice-model"), asr: auto });
  });

  it("maps legacy voice auto to both auto, and keeps explicit new slots authoritative over legacy fallback", () => {
    expect(normalizeAiSettings({ caps: { voice: auto } })?.caps).toEqual({ tts: auto, asr: auto });
    expect(normalizeAiSettings({ caps: { voice: fixed("mb:minimax-speech-2.8-hd", 7) } })?.caps).toEqual({ tts: fixed("mb:minimax-speech-2.8-hd", 7), asr: auto });
    const both = normalizeAiSettings({ caps: { tts: fixed("own:elevenlabs", 1), asr: fixed("own:moss-transcribe-1.0", 2), voice: fixed("mb:minimax-speech-2.8-hd", 3) } });
    expect(both?.caps).toEqual({ tts: fixed("own:elevenlabs", 1), asr: fixed("own:moss-transcribe-1.0", 2) });
    // Explicit tts auto wins over a legacy TTS pin; the legacy pin still fills unset ASR only when it classifies ASR.
    expect(normalizeAiSettings({ caps: { tts: auto, voice: fixed("mb:minimax-speech-2.8-hd") } })?.caps).toEqual({ tts: auto, asr: auto });
    expect(normalizeAiSettings({ caps: { tts: fixed("own:elevenlabs"), voice: fixed("mb:wand-asr-v1") } })?.caps).toEqual({ tts: fixed("own:elevenlabs"), asr: fixed("mb:wand-asr-v1") });
    expect(normalizeAiSettings({ caps: { tts: fixed("own:elevenlabs") } })?.caps).toEqual({ tts: fixed("own:elevenlabs") });
  });

  it("supports independent new tts/asr pins and an injected real-catalogue/own-adapter classifier", () => {
    const pinned = normalizeAiSettings({ caps: { tts: fixed("mb:minimax-speech-2.8-hd"), asr: fixed("own:whisper-x") } });
    expect(pinned?.caps).toEqual({ tts: fixed("mb:minimax-speech-2.8-hd"), asr: fixed("own:whisper-x") });
    const custom = normalizeAiSettings({ caps: { voice: fixed("own:my-special-model") } }, { classifyLegacyVoice: (id) => id === "own:my-special-model" ? "asr" : undefined });
    expect(custom?.caps).toEqual({ tts: auto, asr: fixed("own:my-special-model") });
    // Ambiguous "both" retains historical TTS default and does not pollute ASR.
    expect(normalizeAiSettings({ caps: { voice: fixed("own:dual") } }, { classifyLegacyVoice: () => "both" })?.caps).toEqual({ tts: fixed("own:dual"), asr: auto });
  });

  it("normalizes assigned.voice by category, gives explicit new assignments precedence, and expands disabled voice to both speech slots", () => {
    expect(normalizeAiSettings({ assigned: { voice: "mb:minimax-speech-2.8-hd", chat: "mb:chat-one" } })?.assigned).toEqual({ chat: "mb:chat-one", tts: "mb:minimax-speech-2.8-hd" });
    expect(normalizeAiSettings({ assigned: { voice: "mb:wand-asr-v1" } })?.assigned).toEqual({ asr: "mb:wand-asr-v1" });
    expect(normalizeAiSettings({ assigned: { tts: "mb:new-tts", asr: "mb:new-asr", voice: "mb:minimax-speech-2.8-hd" } })?.assigned).toEqual({ tts: "mb:new-tts", asr: "mb:new-asr" });
    expect(normalizeAiSettings({ assigned: { voice: "own:my-asr-model" } }, { classifyLegacyVoice: () => "asr" })?.assigned).toEqual({ asr: "own:my-asr-model" });

    expect(normalizeAiSettings({ disabled: ["voice"] })?.disabled).toEqual(["tts", "asr"]);
    expect(normalizeAiSettings({ disabled: ["chat", "voice", "tts", "asr", "judge"] })?.disabled).toEqual(["chat", "tts", "asr", "judge"]);
    expect(normalizeAiSettings({ disabled: ["tts"] })?.disabled).toEqual(["tts"]);
    expect(normalizeAiSettings({ disabled: ["unknown" as never] })).toBeUndefined();
  });

  it("migrates legacy capsBeforeForce into new keys, keeps them during force, and restores them when force falls back off", () => {
    const stored = {
      takeover: true, forceTakeover: true, revision: 5, migrationVersion: 1,
      caps: { tts: auto, asr: auto, chat: fixed("own:local-chat") },
      capsBeforeForce: { voice: fixed("mb:minimax-speech-2.8-hd", 9) },
      assigned: { voice: "mb:minimax-speech-2.8-hd", tts: "mb:minimax-speech-2.8-hd" },
    };
    const view = aiSettingsView(stored as never);
    expect(view.forceTakeover).toBe(true);
    expect(view.caps).toEqual({ chat: fixed("own:local-chat"), tts: auto, asr: auto });
    expect(view.capsBeforeForce).toEqual({ tts: fixed("mb:minimax-speech-2.8-hd", 9), asr: auto });
    expect(view.assigned).toEqual({ tts: "mb:minimax-speech-2.8-hd" });
    expect(view.capsBeforeForce).not.toHaveProperty("voice");
    expect(canonicalAiSettings(stored as never)?.capsBeforeForce).toEqual({ tts: fixed("mb:minimax-speech-2.8-hd", 9), asr: auto });

    // A contradictory stored force-on/off-takeover restores the migrated snapshot instead of the forced caps.
    const repaired = aiSettingsView({ ...stored, takeover: false } as never);
    expect(repaired).toMatchObject({ takeover: false, forceTakeover: false, caps: { tts: fixed("mb:minimax-speech-2.8-hd", 9), asr: auto }, capsBeforeForce: {}, assigned: {} });
    // The UI turning force off sends the snapshot as caps; canonical keeps the independent pins and drops artifacts.
    const off = aiSettingsView({ ...stored, forceTakeover: false, caps: view.capsBeforeForce } as never);
    expect(off).toMatchObject({ forceTakeover: false, caps: { tts: fixed("mb:minimax-speech-2.8-hd", 9), asr: auto }, capsBeforeForce: {}, assigned: {} });
    expect(off.caps).not.toHaveProperty("voice");
  });

  it("is idempotent across canonical save and reload, including a legacy ASR snapshot and disabled voice", () => {
    const raw = {
      takeover: true, forceTakeover: true, revision: 2, migrationVersion: 1,
      caps: { voice: fixed("mb:wand-asr-v1", 44), image: auto },
      capsBeforeForce: { voice: fixed("mb:minimax-speech-2.8-hd", 33), image: fixed("own:gpt-image-2", 22) },
      assigned: { voice: "mb:wand-asr-v1", image: "mb:image-fast" },
      disabled: ["voice" as const, "image" as const],
      advanced: { reasoning: "high" as const, fallbackOrder: ["mengbot", "own", "error"] },
    };
    const saved = canonicalAiSettings(raw as never);
    expect(saved).toBeDefined();
    expect(saved?.caps).toEqual({ image: auto, tts: auto, asr: fixed("mb:wand-asr-v1", 44) });
    expect(saved?.capsBeforeForce).toEqual({ image: fixed("own:gpt-image-2", 22), tts: fixed("mb:minimax-speech-2.8-hd", 33), asr: auto });
    expect(saved?.assigned).toEqual({ image: "mb:image-fast", asr: "mb:wand-asr-v1" });
    expect(saved?.disabled).toEqual(["tts", "asr", "image"]);
    const reloaded = canonicalAiSettings(JSON.parse(JSON.stringify(saved)));
    expect(reloaded).toEqual(saved);
    expect(canonicalAiSettings(reloaded)).toEqual(saved);
    expect(saved).not.toHaveProperty("voice");
    expect(JSON.stringify(saved)).not.toContain("voice");
  });

  it("still validates stored input strictly and drops half-written fixed choices", () => {
    expect(normalizeAiSettings({ caps: { voice: { mode: "fixed" } } })?.caps).toEqual({});
    expect(normalizeAiSettings({ caps: { tts: { mode: "fixed", modelId: "  " } } })?.caps).toEqual({});
    expect(normalizeAiSettings({ caps: { tts: { mode: "fixed", modelId: "mb:x", extra: 1 } } })).toBeUndefined();
    expect(normalizeAiSettings({ caps: { madeUp: auto } })).toBeUndefined();
    expect(normalizeAiSettings({ assigned: { voice: "  mb:tts  " } })?.assigned).toEqual({ tts: "mb:tts" });
  });
});
