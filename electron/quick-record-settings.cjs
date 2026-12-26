// Persistent recording preferences for MengBot: resolution cap (downscale only), frame rate and quality profile.
// Pure validation/mapping lives here so main, the frozen overlay's preload IPC and tests share one source of truth.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_RECORD_SETTINGS = Object.freeze({ resolution: "original", fps: 30, quality: "standard" });
// label is the short summary chip (2K/4K/8K); optionLabel is the full menu wording. Internal ids 1440p/2160p/4320p.
const RESOLUTION_OPTIONS = Object.freeze([
  Object.freeze({ id: "original", label: "原始", optionLabel: "原始（不缩放）", maxHeight: null, nominalWidth: null, nominalHeight: null, experimental: false, hint: "不缩放，保持所选区域原始像素" }),
  Object.freeze({ id: "1440p", label: "2K", optionLabel: "2K（2560×1440）", maxHeight: 1440, nominalWidth: 2560, nominalHeight: 1440, experimental: false, hint: "高度上限 1440，只缩小不放大" }),
  Object.freeze({ id: "2160p", label: "4K", optionLabel: "4K（3840×2160）", maxHeight: 2160, nominalWidth: 3840, nominalHeight: 2160, experimental: false, hint: "高度上限 2160，只缩小不放大" }),
  Object.freeze({ id: "4320p", label: "8K", optionLabel: "8K（7680×4320）· 实验性", maxHeight: 4320, nominalWidth: 7680, nominalHeight: 4320, experimental: true, hint: "实验性：需真实 8K 显示源，普通屏不会放大；极吃硬件、转码很慢，不保证所有播放器/机器可播" }),
  Object.freeze({ id: "1080p", label: "1080p", optionLabel: "1080p（1920×1080）", maxHeight: 1080, nominalWidth: 1920, nominalHeight: 1080, experimental: false, hint: "高度上限 1080，只缩小不放大" }),
  Object.freeze({ id: "720p", label: "720p", optionLabel: "720p（1280×720）", maxHeight: 720, nominalWidth: 1280, nominalHeight: 720, experimental: false, hint: "高度上限 720，只缩小不放大" }),
]);
const FPS_OPTIONS = Object.freeze([30, 60]);
const FPS_BITRATE_FACTOR = Object.freeze({ 30: 1, 60: 1.25 });
const REFERENCE_PIXELS = 1920 * 1080;
// High-resolution recording budgets grow sub-linearly with nominal output pixels: factor = max(1, pixels/1080p)^0.87.
// 1080p and below keep the historical exact 6/12/3 Mbps (×1.25 at 60fps). At 30fps this yields roughly:
// 2K 10/20/5, 4K 20/40/10, 8K 67/134/33 Mbps (standard/high/small), rounded to whole Mbps for high-res modes.
const HIGH_RESOLUTION_PIXEL_EXPONENT = 0.87;
// 60fps multiplies by 1.25; 8K High at 60fps would exceed this, so every profile is capped at 150 Mbps.
const MAX_VIDEO_BITS_PER_SECOND = 150_000_000;
const AUDIO_BITS_PER_SECOND = 128_000;
const QUALITY_PROFILES = Object.freeze({
  standard: Object.freeze({ id: "standard", label: "标准", videoBitsPerSecond: 6_000_000, crf: 23, preset: "veryfast", hint: "基础6 Mbps（1080p及以下；高分辨率按输出像素提升）· MP4 H.264 CRF23 veryfast" }),
  high: Object.freeze({ id: "high", label: "高清", videoBitsPerSecond: 12_000_000, crf: 20, preset: "fast", hint: "基础12 Mbps（1080p及以下；4K约40、8K约134 Mbps@30fps）· MP4 H.264 CRF20 fast" }),
  small: Object.freeze({ id: "small", label: "小文件", videoBitsPerSecond: 3_000_000, crf: 26, preset: "veryfast", hint: "基础3 Mbps（1080p及以下；4K约10、8K约33 Mbps@30fps）· MP4 H.264 CRF26 veryfast" }),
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

/** Pixel-based sub-linear bitrate multiplier; 1080p and below (and "original") are exactly 1 to preserve old behavior. */
function resolutionBitrateFactor(resolution) {
  const option = typeof resolution === "string" ? RESOLUTION_OPTIONS.find((candidate) => candidate.id === resolution) : resolution;
  if (!option || !option.nominalWidth || !option.nominalHeight) return 1;
  const ratio = Math.max(1, (option.nominalWidth * option.nominalHeight) / REFERENCE_PIXELS);
  return Math.pow(ratio, HIGH_RESOLUTION_PIXEL_EXPONENT);
}

/** Settings -> the concrete recorder/exporter numbers. Defaults reproduce the historical recorder exactly. */
function resolveRecordSettings(settings) {
  const normalized = normalizeRecordSettings(settings);
  const resolution = RESOLUTION_OPTIONS.find((option) => option.id === normalized.resolution) || RESOLUTION_OPTIONS[0];
  const profile = QUALITY_PROFILES[normalized.quality] || QUALITY_PROFILES.standard;
  const fpsFactor = FPS_BITRATE_FACTOR[normalized.fps] || 1;
  const pixelFactor = resolutionBitrateFactor(resolution);
  const rawBitsPerSecond = profile.videoBitsPerSecond * fpsFactor * pixelFactor;
  // 1080p and below keep the exact fractional 60fps values (7.5/15/3.75 Mbps); high-res budgets round to whole Mbps.
  const videoBitsPerSecond = Math.min(MAX_VIDEO_BITS_PER_SECOND, pixelFactor > 1 ? Math.round(rawBitsPerSecond / 1_000_000) * 1_000_000 : Math.round(rawBitsPerSecond));
  return Object.assign({}, normalized, {
    resolutionLabel: resolution.label, resolutionOptionLabel: resolution.optionLabel, maxHeight: resolution.maxHeight, experimental: resolution.experimental === true,
    qualityLabel: profile.label, videoBitsPerSecond, baseVideoBitsPerSecond: profile.videoBitsPerSecond, bitrateFactor: pixelFactor, audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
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
  DEFAULT_RECORD_SETTINGS, RESOLUTION_OPTIONS, FPS_OPTIONS, FPS_BITRATE_FACTOR, REFERENCE_PIXELS, HIGH_RESOLUTION_PIXEL_EXPONENT, MAX_VIDEO_BITS_PER_SECOND, AUDIO_BITS_PER_SECOND, QUALITY_PROFILES,
  normalizeRecordSettings, mergeRecordSettings, resolutionBitrateFactor, resolveRecordSettings, createRecordSettingsStore,
};
