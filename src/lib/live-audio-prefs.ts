// Local, per-installation audio preferences for live calls. Nothing here is sent to or stored on the server:
// microphone gain, playback volume and the near-field noise gate are properties of this device and this person.

import { useSyncExternalStore } from "react";
import {
  DEFAULT_NOISE_SUPPRESSION_LEVEL,
  clampMicGainPercent,
  clampPlaybackVolumePercent,
  normalizeNoiseSuppressionLevel,
  type NoiseSuppressionLevel,
} from "./live-audio-dsp";

/** Stable localStorage key. Changing the shape later needs a new version suffix, not a silent reinterpretation. */
export const LIVE_AUDIO_PREFERENCES_KEY = "mengbot.liveAudio.v1";

export interface LiveAudioPreferences {
  /** Near-field voice gate strength: "off" | "weak" | "standard" | "strong". Default "standard". */
  readonly noiseSuppression: NoiseSuppressionLevel;
  /** Microphone gain before uplink encoding, as a whole percentage in 50–200. Default 100 (1.0x). */
  readonly micGainPercent: number;
  /** Playback volume, as a whole percentage in 0–150. Default 100 (1.0x). */
  readonly playbackVolumePercent: number;
}

export const DEFAULT_LIVE_AUDIO_PREFERENCES: Readonly<LiveAudioPreferences> = Object.freeze({
  noiseSuppression: DEFAULT_NOISE_SUPPRESSION_LEVEL,
  micGainPercent: 100,
  playbackVolumePercent: 100,
});

type PreferencesStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): PreferencesStorage | undefined {
  try {
    // With storage blocked (private window, hardened webview) even reading the property can throw.
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Coerce stored or patched values into a complete, safe preference set. Fields that are missing, have the
 * wrong type or are not finite keep the matching value from `base` (defaults when omitted). Valid numbers are
 * clamped and rounded by the same functions the sliders' consumers use, so no caller can persist 900% gain.
 */
export function normalizeLiveAudioPreferences(value: unknown, base: LiveAudioPreferences = DEFAULT_LIVE_AUDIO_PREFERENCES): LiveAudioPreferences {
  const record = value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const noiseSuppression = typeof record.noiseSuppression === "string"
    ? normalizeNoiseSuppressionLevel(record.noiseSuppression, base.noiseSuppression)
    : base.noiseSuppression;
  const micGainPercent = typeof record.micGainPercent === "number" && Number.isFinite(record.micGainPercent)
    ? clampMicGainPercent(record.micGainPercent)
    : base.micGainPercent;
  const playbackVolumePercent = typeof record.playbackVolumePercent === "number" && Number.isFinite(record.playbackVolumePercent)
    ? clampPlaybackVolumePercent(record.playbackVolumePercent)
    : base.playbackVolumePercent;
  return { noiseSuppression, micGainPercent, playbackVolumePercent };
}

/** Read a stored JSON string. Anything unreadable, truncated or of the wrong shape falls back field by field to the defaults. */
export function parseLiveAudioPreferences(raw: string | null | undefined): LiveAudioPreferences {
  if (typeof raw !== "string" || !raw.trim()) return { ...DEFAULT_LIVE_AUDIO_PREFERENCES };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { ...DEFAULT_LIVE_AUDIO_PREFERENCES }; }
  return normalizeLiveAudioPreferences(parsed, DEFAULT_LIVE_AUDIO_PREFERENCES);
}

/** Load from storage; a missing key, blocked storage or damaged value never prevents a call from starting. */
export function loadLiveAudioPreferences(storage: PreferencesStorage | null | undefined = defaultStorage()): LiveAudioPreferences {
  if (!storage) return { ...DEFAULT_LIVE_AUDIO_PREFERENCES };
  try { return parseLiveAudioPreferences(storage.getItem(LIVE_AUDIO_PREFERENCES_KEY)); } catch { return { ...DEFAULT_LIVE_AUDIO_PREFERENCES }; }
}

/** Persist the normalized set. Returns false when storage is unavailable or refuses the write; in-memory state still applies. */
export function saveLiveAudioPreferences(preferences: LiveAudioPreferences, storage: PreferencesStorage | null | undefined = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(LIVE_AUDIO_PREFERENCES_KEY, JSON.stringify(normalizeLiveAudioPreferences(preferences, DEFAULT_LIVE_AUDIO_PREFERENCES)));
    return true;
  } catch {
    return false;
  }
}

function samePreferences(left: LiveAudioPreferences, right: LiveAudioPreferences): boolean {
  return left.noiseSuppression === right.noiseSuppression
    && left.micGainPercent === right.micGainPercent
    && left.playbackVolumePercent === right.playbackVolumePercent;
}

// Read once at module load, like the call-mode preference. Every later change goes through the setters below.
let current: LiveAudioPreferences = loadLiveAudioPreferences();
const watchers = new Set<() => void>();
function notify(): void {
  for (const watcher of Array.from(watchers)) watcher();
}

/** Current preferences. The returned object is immutable and only replaced when a value actually changes. */
export function liveAudioPreferences(): LiveAudioPreferences { return current; }

/**
 * Merge a partial change (for example `{ playbackVolumePercent: 130 }` from a slider), clamp it, remember it
 * locally and notify active calls so they apply it immediately. Invalid fields keep their current value.
 */
export function setLiveAudioPreferences(patch: Partial<LiveAudioPreferences>): LiveAudioPreferences {
  const next = normalizeLiveAudioPreferences(patch, current);
  if (samePreferences(current, next)) return current;
  current = next;
  saveLiveAudioPreferences(current);
  notify();
  return current;
}

/** Restore the defaults (noise gate standard, microphone gain 1.0x, playback volume 100%) and persist them. */
export function resetLiveAudioPreferences(): LiveAudioPreferences {
  const next = { ...DEFAULT_LIVE_AUDIO_PREFERENCES };
  const changed = !samePreferences(current, next);
  current = next;
  saveLiveAudioPreferences(current);
  if (changed) notify();
  return current;
}

/** Listen for preference changes made anywhere in this window (sliders, reset, other tabs are not synced). */
export function subscribeLiveAudioPreferences(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => { watchers.delete(watcher); };
}

/** React binding for call settings UI: re-renders when a slider or reset changes the stored values. */
export function useLiveAudioPreferences(): LiveAudioPreferences {
  return useSyncExternalStore(subscribeLiveAudioPreferences, liveAudioPreferences, liveAudioPreferences);
}
