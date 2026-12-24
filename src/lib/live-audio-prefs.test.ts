import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_LIVE_AUDIO_PREFERENCES,
  LIVE_AUDIO_PREFERENCES_KEY,
  loadLiveAudioPreferences,
  normalizeLiveAudioPreferences,
  parseLiveAudioPreferences,
  saveLiveAudioPreferences,
  type LiveAudioPreferences,
} from "./live-audio-prefs";

const defaults = { noiseSuppression: "standard", micGainPercent: 100, playbackVolumePercent: 100 } as const;

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
  };
}

describe("live audio preference values", () => {
  it("uses a stable local key and documents defaults of standard gate, 1.0x microphone gain and 100% playback", () => {
    expect(LIVE_AUDIO_PREFERENCES_KEY).toBe("mengbot.liveAudio.v1");
    expect(DEFAULT_LIVE_AUDIO_PREFERENCES).toEqual(defaults);
    expect(Object.isFrozen(DEFAULT_LIVE_AUDIO_PREFERENCES)).toBe(true);
  });

  it("parses a complete stored set and fills only missing or damaged fields from the defaults", () => {
    expect(parseLiveAudioPreferences(JSON.stringify({ noiseSuppression: "strong", micGainPercent: 150, playbackVolumePercent: 80 }))).toEqual({
      noiseSuppression: "strong", micGainPercent: 150, playbackVolumePercent: 80,
    });
    expect(parseLiveAudioPreferences(JSON.stringify({ micGainPercent: 180 }))).toEqual({ ...defaults, micGainPercent: 180 });
    expect(parseLiveAudioPreferences(JSON.stringify({ noiseSuppression: "weak" }))).toEqual({ ...defaults, noiseSuppression: "weak" });
    expect(parseLiveAudioPreferences(JSON.stringify({ noiseSuppression: 7, micGainPercent: "150", playbackVolumePercent: null }))).toEqual(defaults);
    expect(parseLiveAudioPreferences(JSON.stringify({ noiseSuppression: "loud", micGainPercent: Number.NaN, playbackVolumePercent: Infinity }))).toEqual(defaults);
  });

  it("clamps and rounds out-of-range stored numbers instead of trusting them", () => {
    expect(parseLiveAudioPreferences(JSON.stringify({ noiseSuppression: "standard", micGainPercent: 999, playbackVolumePercent: 999 }))).toEqual({
      noiseSuppression: "standard", micGainPercent: 200, playbackVolumePercent: 150,
    });
    expect(parseLiveAudioPreferences(JSON.stringify({ noiseSuppression: "off", micGainPercent: 1, playbackVolumePercent: -50 }))).toEqual({
      noiseSuppression: "off", micGainPercent: 50, playbackVolumePercent: 0,
    });
    expect(parseLiveAudioPreferences(JSON.stringify({ noiseSuppression: "weak", micGainPercent: 123.6, playbackVolumePercent: 87.4 }))).toEqual({
      noiseSuppression: "weak", micGainPercent: 124, playbackVolumePercent: 87,
    });
  });

  it("returns defaults for absent, empty, truncated or non-object stored values", () => {
    for (const raw of [null, undefined, "", "   ", "{", "not json", "[]", "null", "42", '"strong"', "true"]) {
      expect(parseLiveAudioPreferences(raw), String(raw)).toEqual(defaults);
    }
  });

  it("normalizes a patch over a base, keeping base fields for invalid entries", () => {
    const base: LiveAudioPreferences = { noiseSuppression: "strong", micGainPercent: 180, playbackVolumePercent: 75 };
    expect(normalizeLiveAudioPreferences({ playbackVolumePercent: 120 }, base)).toEqual({ noiseSuppression: "strong", micGainPercent: 180, playbackVolumePercent: 120 });
    expect(normalizeLiveAudioPreferences({ noiseSuppression: "weak", micGainPercent: 9999 }, base)).toEqual({ noiseSuppression: "weak", micGainPercent: 200, playbackVolumePercent: 75 });
    expect(normalizeLiveAudioPreferences({ noiseSuppression: "bad", micGainPercent: "200", playbackVolumePercent: Number.NaN }, base)).toEqual(base);
    expect(normalizeLiveAudioPreferences(null, base)).toEqual(base);
    expect(normalizeLiveAudioPreferences([1, 2], base)).toEqual(base);
  });

  it("loads and saves through an explicit storage object without throwing on refusal", () => {
    const raw = JSON.stringify({ noiseSuppression: "strong", micGainPercent: 175, playbackVolumePercent: 140 });
    const storage = memoryStorage({ [LIVE_AUDIO_PREFERENCES_KEY]: raw });
    expect(loadLiveAudioPreferences(storage)).toEqual({ noiseSuppression: "strong", micGainPercent: 175, playbackVolumePercent: 140 });
    expect(saveLiveAudioPreferences({ noiseSuppression: "weak", micGainPercent: 999, playbackVolumePercent: 60 }, storage)).toBe(true);
    expect(JSON.parse(storage.data.get(LIVE_AUDIO_PREFERENCES_KEY)!)).toEqual({ noiseSuppression: "weak", micGainPercent: 200, playbackVolumePercent: 60 });
    expect(loadLiveAudioPreferences({ getItem: () => null, setItem: () => {} })).toEqual(defaults);
    expect(loadLiveAudioPreferences({ getItem: () => { throw new Error("blocked"); }, setItem: () => {} })).toEqual(defaults);
    expect(loadLiveAudioPreferences(null)).toEqual(defaults);
    expect(saveLiveAudioPreferences(DEFAULT_LIVE_AUDIO_PREFERENCES, null)).toBe(false);
    expect(saveLiveAudioPreferences(DEFAULT_LIVE_AUDIO_PREFERENCES, { getItem: () => null, setItem: () => { throw new Error("quota"); } })).toBe(false);
  });
});

describe("live audio preferences store", () => {
  beforeEach(() => { vi.resetModules(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it("starts from stored values, applies slider patches live, persists them and notifies subscribers", async () => {
    const storage = memoryStorage({ [LIVE_AUDIO_PREFERENCES_KEY]: JSON.stringify({ noiseSuppression: "strong", micGainPercent: 150, playbackVolumePercent: 80 }) });
    vi.stubGlobal("localStorage", storage);
    const prefs = await import("./live-audio-prefs");
    expect(prefs.liveAudioPreferences()).toEqual({ noiseSuppression: "strong", micGainPercent: 150, playbackVolumePercent: 80 });

    const watcher = vi.fn();
    const unsubscribe = prefs.subscribeLiveAudioPreferences(watcher);
    const initial = prefs.liveAudioPreferences();
    expect(prefs.setLiveAudioPreferences({ playbackVolumePercent: 130 })).toEqual({ noiseSuppression: "strong", micGainPercent: 150, playbackVolumePercent: 130 });
    expect(prefs.liveAudioPreferences()).toEqual({ noiseSuppression: "strong", micGainPercent: 150, playbackVolumePercent: 130 });
    expect(prefs.liveAudioPreferences()).not.toBe(initial);
    expect(watcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.data.get(LIVE_AUDIO_PREFERENCES_KEY)!)).toEqual({ noiseSuppression: "strong", micGainPercent: 150, playbackVolumePercent: 130 });

    // A clamped patch is persisted clamped and still counts as a change.
    expect(prefs.setLiveAudioPreferences({ micGainPercent: 9999 })).toEqual({ noiseSuppression: "strong", micGainPercent: 200, playbackVolumePercent: 130 });
    expect(watcher).toHaveBeenCalledTimes(2);
    // Invalid or identical patches change nothing, persist nothing and notify nobody.
    storage.setItem.mockClear();
    expect(prefs.setLiveAudioPreferences({ micGainPercent: 200 })).toEqual(prefs.liveAudioPreferences());
    expect(prefs.setLiveAudioPreferences({ noiseSuppression: "bogus" as never, micGainPercent: Number.NaN, playbackVolumePercent: "50" as never })).toEqual(prefs.liveAudioPreferences());
    expect(prefs.liveAudioPreferences()).toEqual({ noiseSuppression: "strong", micGainPercent: 200, playbackVolumePercent: 130 });
    expect(watcher).toHaveBeenCalledTimes(2);
    expect(storage.setItem).not.toHaveBeenCalled();

    prefs.resetLiveAudioPreferences();
    expect(prefs.liveAudioPreferences()).toEqual(defaults);
    expect(watcher).toHaveBeenCalledTimes(3);
    expect(JSON.parse(storage.data.get(LIVE_AUDIO_PREFERENCES_KEY)!)).toEqual(defaults);
    unsubscribe();
    prefs.setLiveAudioPreferences({ noiseSuppression: "weak" });
    expect(watcher).toHaveBeenCalledTimes(3);
  });

  it("keeps working in memory when storage refuses reads and writes", async () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    const prefs = await import("./live-audio-prefs");
    expect(prefs.liveAudioPreferences()).toEqual(defaults);
    expect(() => prefs.setLiveAudioPreferences({ noiseSuppression: "weak", playbackVolumePercent: 150 })).not.toThrow();
    expect(prefs.liveAudioPreferences()).toEqual({ noiseSuppression: "weak", micGainPercent: 100, playbackVolumePercent: 150 });
    expect(() => prefs.resetLiveAudioPreferences()).not.toThrow();
    expect(prefs.liveAudioPreferences()).toEqual(defaults);
  });

  it("falls back to defaults when the localStorage getter itself throws or storage does not exist", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("security error"); } });
    try {
      const prefs = await import("./live-audio-prefs");
      expect(prefs.liveAudioPreferences()).toEqual(defaults);
      expect(() => prefs.setLiveAudioPreferences({ micGainPercent: 120 })).not.toThrow();
      expect(prefs.liveAudioPreferences().micGainPercent).toBe(120);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
    vi.stubGlobal("localStorage", undefined);
    vi.resetModules();
    const prefs = await import("./live-audio-prefs");
    expect(prefs.liveAudioPreferences()).toEqual(defaults);
    expect(() => prefs.setLiveAudioPreferences({ playbackVolumePercent: 0 })).not.toThrow();
    expect(prefs.liveAudioPreferences().playbackVolumePercent).toBe(0);
  });
});
