// Persistent recording preferences for MengBot: resolution cap (downscale only), frame rate and quality profile.
// Pure validation/mapping lives here so main, the frozen overlay's preload IPC and tests share one source of truth.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_RECORD_SETTINGS = Object.freeze({ resolution: "original", fps: 30, quality: "standard" });
const RESOLUTION_OPTIONS = Object.freeze([
  Object.freeze({ id: "original", label: "原始", maxHeight: null, hint: "不缩放，保持所选区域原始像素" }),
  Object.freeze({ id: "1440p", label: "1440p", maxHeight: 1440, hint: "高度上限 1440，只缩小不放大" }),
  Object.freeze({ id: "1080p", label: "1080p", maxHeight: 1080, hint: "高度上限 1080，只缩小不放大" }),
  Object.freeze({ id: "720p", label: "720p", maxHeight: 720, hint: "高度上限 720，只缩小不放大" }),
]);
const FPS_OPTIONS = Object.freeze([30, 60]);
const FPS_BITRATE_FACTOR = Object.freeze({ 30: 1, 60: 1.25 });
const MAX_VIDEO_BITS_PER_SECOND = 20_000_000;
const AUDIO_BITS_PER_SECOND = 128_000;
// Recording bitrate is for 30 fps; 60 fps raises it 1.25x for the extra frames, capped at 20 Mbps.
const QUALITY_PROFILES = Object.freeze({
  standard: Object.freeze({ id: "standard", label: "标准", videoBitsPerSecond: 6_000_000, crf: 23, preset: "veryfast", hint: "VP9/VP8 6 Mbps · MP4 H.264 CRF23 veryfast" }),
  high: Object.freeze({ id: "high", label: "高清", videoBitsPerSecond: 12_000_000, crf: 20, preset: "fast", hint: "VP9/VP8 12 Mbps · MP4 H.264 CRF20 fast" }),
  small: Object.freeze({ id: "small", label: "小文件", videoBitsPerSecond: 3_000_000, crf: 26, preset: "veryfast", hint: "VP9/VP8 3 Mbps · MP4 H.264 CRF26 veryfast" }),
});
const RESOLUTION_IDS = new Set(RESOLUTION_OPTIONS.map((option) => option.id));
const QUALITY_IDS = new Set(Object.keys(QUALITY_PROFILES));

function isRecord(value) { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }

/** Accepts only known values; anything missing/unknown falls back field-by-field to `base` (or the stable defaults). */
function normalizeRecordSettings(input, base = DEFAULT_RECORD_SETTINGS) {
  const fallback = isRecord(base) ? base : DEFAULT_RECORD_SETTINGS;
  const source = isRecord(input) ? input : {};
  const resolution = typeof source.resolution === "string" && RESOLUTION_IDS.has(source.resolution) ? source.resolution : (RESOLUTION_IDS.has(fallback.resolution) ? fallback.resolution : DEFAULT_RECORD_SETTINGS.resolution);
  const wantedFps = Number(source.fps);
  const fps = FPS_OPTIONS.includes(wantedFps) ? wantedFps : (FPS_OPTIONS.includes(Number(fallback.fps)) ? Number(fallback.fps) : DEFAULT_RECORD_SETTINGS.fps);
  const quality = typeof source.quality === "string" && QUALITY_IDS.has(source.quality) ? source.quality : (QUALITY_IDS.has(fallback.quality) ? fallback.quality : DEFAULT_RECORD_SETTINGS.quality);
  return { resolution, fps, quality };
}

/** Merge a partial patch into current settings without letting an invalid field clobber a valid one. */
function mergeRecordSettings(current, patch) {
  const base = normalizeRecordSettings(current);
  return normalizeRecordSettings(isRecord(patch) ? Object.assign({}, base, patch) : base, base);
}

/** Settings -> the concrete recorder/exporter numbers. Defaults reproduce the 0.1.61 behavior exactly. */
function resolveRecordSettings(settings) {
  const normalized = normalizeRecordSettings(settings);
  const resolution = RESOLUTION_OPTIONS.find((option) => option.id === normalized.resolution) || RESOLUTION_OPTIONS[0];
  const profile = QUALITY_PROFILES[normalized.quality] || QUALITY_PROFILES.standard;
  const videoBitsPerSecond = Math.min(MAX_VIDEO_BITS_PER_SECOND, Math.round(profile.videoBitsPerSecond * (FPS_BITRATE_FACTOR[normalized.fps] || 1)));
  return Object.assign({}, normalized, {
    resolutionLabel: resolution.label, maxHeight: resolution.maxHeight,
    qualityLabel: profile.label, videoBitsPerSecond, baseVideoBitsPerSecond: profile.videoBitsPerSecond, audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    transcode: { preset: profile.preset, crf: profile.crf },
    summary: resolution.label + " · " + normalized.fps + "fps · " + profile.label,
  });
}

/** Small atomic JSON store in userData (quick-record-settings.json). Missing/corrupt files fall back to defaults. */
function createRecordSettingsStore(file, options = {}) {
  const fsImpl = options.fs || fs;
  const log = typeof options.log === "function" ? options.log : () => {};
  let cached = null;
  function load() {
    let raw;
    try { raw = fsImpl.readFileSync(file, "utf8"); }
    catch (error) { if (!error || error.code !== "ENOENT") log("quick record settings read failed: " + (error && error.message || error)); return Object.assign({}, DEFAULT_RECORD_SETTINGS); }
    try { return normalizeRecordSettings(JSON.parse(raw)); }
    catch (error) { log("quick record settings file is corrupt; using defaults: " + (error && error.message || error)); return Object.assign({}, DEFAULT_RECORD_SETTINGS); }
  }
  function get() { if (!cached) cached = load(); return Object.assign({}, cached); }
  function update(patch) {
    const next = mergeRecordSettings(get(), patch);
    cached = next;
    try {
      fsImpl.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = file + ".tmp";
      fsImpl.writeFileSync(temporary, JSON.stringify(next, null, 2) + "\n", "utf8");
      fsImpl.renameSync(temporary, file);
    } catch (error) { log("quick record settings save failed: " + (error && error.message || error)); }
    return Object.assign({}, next);
  }
  return { file, get, update, reload() { cached = null; return get(); } };
}

module.exports = {
  DEFAULT_RECORD_SETTINGS, RESOLUTION_OPTIONS, FPS_OPTIONS, FPS_BITRATE_FACTOR, MAX_VIDEO_BITS_PER_SECOND, AUDIO_BITS_PER_SECOND, QUALITY_PROFILES,
  normalizeRecordSettings, mergeRecordSettings, resolveRecordSettings, createRecordSettingsStore,
};
