// Recording preferences: schema defaults/validation, merge, the exact bitrate/CRF/preset mapping per quality and fps,
// and atomic persistence in userData JSON (quick-record-settings.json).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const settings = require("./quick-record-settings.cjs");

test("defaults preserve the previous recorder exactly: original resolution, 30fps, standard", () => {
  assert.deepEqual(settings.DEFAULT_RECORD_SETTINGS, { resolution: "original", fps: 30, quality: "standard" });
  const resolved = settings.resolveRecordSettings(settings.DEFAULT_RECORD_SETTINGS);
  assert.equal(resolved.maxHeight, null);
  assert.equal(resolved.fps, 30);
  assert.equal(resolved.baseVideoBitsPerSecond, 6_000_000);
  assert.equal(resolved.referenceVideoBitsPerSecond, 6_000_000);
  assert.equal(Object.hasOwn(resolved, "videoBitsPerSecond"), false, "resolve never pretends a final bitrate before the actual output size is known");
  assert.deepEqual(resolved.bitrateExamples.map((entry) => [entry.label, entry.videoBitsPerSecond]), [["1080p", 6_000_000], ["2K", 10_000_000], ["4K", 20_000_000], ["8K", 67_000_000]]);
  assert.equal(resolved.audioBitsPerSecond, 128_000);
  assert.deepEqual(resolved.transcode, { preset: "veryfast", crf: 23 });
  assert.equal(resolved.summary, "原始 · 30fps · 标准");
  assert.equal(settings.resolveRecordSettings(undefined).summary, "原始 · 30fps · 标准");
});

test("resolution caps offer Original/2K/4K/8K/1080p/720p in order with null/1440/2160/4320/1080/720 max heights", () => {
  assert.deepEqual(settings.RESOLUTION_OPTIONS.map((option) => [option.id, option.label, option.optionLabel, option.maxHeight, option.experimental]), [
    ["original", "原始", "原始（不缩放）", null, false],
    ["1440p", "2K", "2K（2560×1440）", 1440, false],
    ["2160p", "4K", "4K（3840×2160）", 2160, false],
    ["4320p", "8K", "8K（7680×4320）· 实验性", 4320, true],
    ["1080p", "1080p", "1080p（1920×1080）", 1080, false],
    ["720p", "720p", "720p（1280×720）", 720, false],
  ]);
  // 1440p keeps its old internal id (compatible with saved profiles) but is presented as 2K.
  for (const id of ["original", "1440p", "2160p", "4320p", "1080p", "720p"]) assert.equal(settings.resolveRecordSettings({ resolution: id }).resolution, id);
  assert.equal(settings.resolveRecordSettings({ resolution: "1440p" }).summary, "2K · 30fps · 标准");
  assert.equal(settings.resolveRecordSettings({ resolution: "2160p" }).summary, "4K · 30fps · 标准");
  assert.equal(settings.resolveRecordSettings({ resolution: "4320p" }).summary, "8K · 30fps · 标准");
  assert.equal(settings.resolveRecordSettings({ resolution: "4320p" }).experimental, true);
  assert.equal(settings.resolveRecordSettings({ resolution: "2160p" }).experimental, false);
  assert.equal(settings.resolveRecordSettings({ resolution: "2160p" }).resolutionOptionLabel, "4K（3840×2160）");
  assert.deepEqual(settings.FPS_OPTIONS, [30, 60]);
});

test("normalize rejects unknown values field-by-field and accepts numeric-string fps", () => {
  assert.deepEqual(settings.normalizeRecordSettings(null), { resolution: "original", fps: 30, quality: "standard" });
  assert.deepEqual(settings.normalizeRecordSettings({ resolution: "4k", fps: 45, quality: "ultra" }), { resolution: "original", fps: 30, quality: "standard" });
  assert.deepEqual(settings.normalizeRecordSettings({ resolution: "1080p", fps: "60", quality: "high" }), { resolution: "1080p", fps: 60, quality: "high" });
  // Legacy 1440p stays valid; new 4K/8K ids validate; marketing names are not storage values.
  for (const id of ["1440p", "2160p", "4320p"]) assert.deepEqual(settings.normalizeRecordSettings({ resolution: id, fps: 30, quality: "standard" }), { resolution: id, fps: 30, quality: "standard" });
  assert.equal(settings.normalizeRecordSettings({ resolution: "2K", fps: 60, quality: "high" }, { resolution: "1080p", fps: 30, quality: "standard" }).resolution, "1080p");
  assert.equal(settings.mergeRecordSettings({ resolution: "1080p", fps: 30, quality: "standard" }, { resolution: "4320p" }).resolution, "4320p");
  assert.equal(settings.mergeRecordSettings({ resolution: "4320p", fps: 60, quality: "high" }, { resolution: "10K" }).resolution, "4320p");
  assert.deepEqual(settings.normalizeRecordSettings({ resolution: ["720p"], fps: true, quality: { id: "small" } }), { resolution: "original", fps: 30, quality: "standard" });
  assert.deepEqual(settings.normalizeRecordSettings({ resolution: "720p" }, { resolution: "1440p", fps: 60, quality: "small" }), { resolution: "720p", fps: 60, quality: "small" });
});

test("mergeRecordSettings applies valid partial patches and never lets an invalid field clobber a valid one", () => {
  const current = { resolution: "1080p", fps: 60, quality: "high" };
  assert.deepEqual(settings.mergeRecordSettings(current, { quality: "small" }), { resolution: "1080p", fps: 60, quality: "small" });
  assert.deepEqual(settings.mergeRecordSettings(current, { resolution: "720p", fps: 30 }), { resolution: "720p", fps: 30, quality: "high" });
  assert.deepEqual(settings.mergeRecordSettings(current, { resolution: "999p", fps: 24, quality: "bogus", extra: "ignored" }), current);
  assert.deepEqual(settings.mergeRecordSettings(null, { fps: 60 }), { resolution: "original", fps: 60, quality: "standard" });
});

test("quality profiles map to real recording bitrates and H.264 CRF/preset choices", () => {
  const standard = settings.resolveRecordSettings({ quality: "standard", fps: 30 });
  assert.equal(standard.baseVideoBitsPerSecond, 6_000_000);
  assert.equal(standard.referenceVideoBitsPerSecond, 6_000_000);
  assert.deepEqual(standard.transcode, { preset: "veryfast", crf: 23 });
  const high = settings.resolveRecordSettings({ quality: "high", fps: 30 });
  assert.equal(high.baseVideoBitsPerSecond, 12_000_000);
  assert.equal(high.referenceVideoBitsPerSecond, 12_000_000);
  assert.deepEqual(high.transcode, { preset: "fast", crf: 20 });
  assert.equal(settings.QUALITY_PROFILES.high.preset, "fast");
  assert.equal(settings.QUALITY_PROFILES.high.crf, 20);
  const small = settings.resolveRecordSettings({ quality: "small", fps: 30 });
  assert.equal(small.baseVideoBitsPerSecond, 3_000_000);
  assert.equal(small.referenceVideoBitsPerSecond, 3_000_000);
  assert.deepEqual(small.transcode, { preset: "veryfast", crf: 26 });
  assert.equal(settings.QUALITY_PROFILES.small.crf, 26);
  assert.equal(settings.QUALITY_PROFILES.small.preset, "veryfast");
  assert.equal(standard.audioBitsPerSecond, 128_000);
  assert.equal(settings.MAX_VIDEO_BITS_PER_SECOND, 150_000_000);
});

test("60fps raises the recording bitrate 1.25x over the 30fps profile and the summary reports the chosen settings", () => {
  assert.deepEqual(settings.FPS_BITRATE_FACTOR, { 30: 1, 60: 1.25 });
  for (const [quality, base, boosted] of [["standard", 6_000_000, 7_500_000], ["high", 12_000_000, 15_000_000], ["small", 3_000_000, 3_750_000]]) {
    const at30 = settings.resolveRecordSettings({ resolution: "1080p", fps: 30, quality });
    const at60 = settings.resolveRecordSettings({ resolution: "1080p", fps: 60, quality });
    assert.equal(at30.referenceVideoBitsPerSecond, base);
    assert.equal(at60.referenceVideoBitsPerSecond, boosted);
    assert.equal(at60.referenceVideoBitsPerSecond, Math.round(at30.referenceVideoBitsPerSecond * 1.25));
    assert.equal(at30.baseVideoBitsPerSecond, base);
    assert.equal(at60.baseVideoBitsPerSecond, base);
    // The reference rate is exactly what the shared function returns for an actual 1920x1080 output.
    assert.equal(at60.referenceVideoBitsPerSecond, settings.computeVideoBitsPerSecond({ quality, fps: 60, width: 1920, height: 1080 }));
    assert.ok(at60.referenceVideoBitsPerSecond <= settings.MAX_VIDEO_BITS_PER_SECOND);
  }
  const resolved = settings.resolveRecordSettings({ resolution: "1080p", fps: 60, quality: "high" });
  assert.equal(resolved.summary, "1080p · 60fps · 高清");
  assert.equal(resolved.maxHeight, 1080);
  assert.equal(resolved.resolutionLabel, "1080p");
  assert.equal(resolved.qualityLabel, "高清");
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "720p", fps: 30, quality: "small" }).transcode, { preset: "veryfast", crf: 26 });
});

test("final bitrate follows ACTUAL output pixels, not the chosen cap name; settings only exposes base rates and truthful examples", () => {
  // No resolved settings object may carry a definitive final videoBitsPerSecond: only the renderer (after scaling) and
  // main (from the delivered canvas size) compute it with the shared pure function.
  for (const resolution of ["original", "720p", "1080p", "1440p", "2160p", "4320p"]) {
    for (const fps of [30, 60]) for (const quality of ["standard", "high", "small"]) {
      const resolved = settings.resolveRecordSettings({ resolution, fps, quality });
      assert.equal(Object.hasOwn(resolved, "videoBitsPerSecond"), false, resolution + " " + fps + " " + quality);
      assert.equal(resolved.baseVideoBitsPerSecond, settings.QUALITY_PROFILES[quality].videoBitsPerSecond);
      assert.equal(resolved.referenceVideoBitsPerSecond, settings.computeVideoBitsPerSecond({ quality, fps, width: 1920, height: 1080 }));
    }
  }
  // Core effect: a 1080p-class screen capped at "4K" actually delivers 1728x972 -> Standard stays 6 Mbps, never 20.
  assert.equal(settings.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 1728, height: 972 }), 6_000_000);
  assert.equal(settings.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 1728, height: 972 }), settings.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 1920, height: 1080 }));
  // Original on a real 4K display (actual 3840x2160) gets the pixel-scaled budget: High 40 Mbps, Standard 20, Small 10.
  assert.equal(settings.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 3840, height: 2160 }), 20_000_000);
  assert.equal(settings.computeVideoBitsPerSecond({ quality: "high", fps: 30, width: 3840, height: 2160 }), 40_000_000);
  assert.equal(settings.computeVideoBitsPerSecond({ quality: "small", fps: 30, width: 3840, height: 2160 }), 10_000_000);
  // A 2K-class screen capped at "4K" delivers 2560x1440 -> 2K budgets, independent of the selected cap name.
  assert.equal(settings.computeVideoBitsPerSecond({ quality: "high", fps: 30, width: 2560, height: 1440 }), 20_000_000);
  assert.equal(settings.computeVideoBitsPerSecond({ quality: "standard", fps: 30, width: 2560, height: 1440 }), 10_000_000);
  // Full actual-size matrix at 30/60fps (Standard / High / Small) via the shared function re-exported by settings.
  const expected30 = { "1728x972": [6_000_000, 12_000_000, 3_000_000], "1920x1080": [6_000_000, 12_000_000, 3_000_000], "2560x1440": [10_000_000, 20_000_000, 5_000_000], "3840x2160": [20_000_000, 40_000_000, 10_000_000], "7680x4320": [67_000_000, 134_000_000, 33_000_000] };
  const expected60 = { "1728x972": [7_500_000, 15_000_000, 3_750_000], "1920x1080": [7_500_000, 15_000_000, 3_750_000], "2560x1440": [12_000_000, 25_000_000, 6_000_000], "3840x2160": [25_000_000, 50_000_000, 13_000_000], "7680x4320": [84_000_000, 150_000_000, 42_000_000] };
  for (const [size, bits] of Object.entries(expected30)) {
    const [width, height] = size.split("x").map(Number);
    ["standard", "high", "small"].forEach((quality, index) => assert.equal(settings.computeVideoBitsPerSecond({ quality, fps: 30, width, height }), bits[index], size + " 30 " + quality));
  }
  for (const [size, bits] of Object.entries(expected60)) {
    const [width, height] = size.split("x").map(Number);
    ["standard", "high", "small"].forEach((quality, index) => assert.equal(settings.computeVideoBitsPerSecond({ quality, fps: 60, width, height }), bits[index], size + " 60 " + quality));
  }
  // Settings examples for the summary are derived from nominal sizes; they explain, never override, the final actual-size rate.
  const atOriginal = settings.resolveRecordSettings({ resolution: "original", fps: 30, quality: "standard" });
  assert.deepEqual(atOriginal.bitrateExamples.map((entry) => [entry.label, entry.width, entry.height, entry.videoBitsPerSecond]), [["1080p", 1920, 1080, 6_000_000], ["2K", 2560, 1440, 10_000_000], ["4K", 3840, 2160, 20_000_000], ["8K", 7680, 4320, 67_000_000]]);
  const at4kHigh = settings.resolveRecordSettings({ resolution: "2160p", fps: 30, quality: "high" });
  assert.deepEqual(at4kHigh.bitrateExamples.map((entry) => [entry.label, entry.videoBitsPerSecond]), [["1080p", 12_000_000], ["4K", 40_000_000]]);
  assert.equal(at4kHigh.summary, "4K · 30fps · 高清");
  const at8kSmall60 = settings.resolveRecordSettings({ resolution: "4320p", fps: 60, quality: "small" });
  assert.deepEqual(at8kSmall60.bitrateExamples.map((entry) => [entry.label, entry.videoBitsPerSecond]), [["1080p", 3_750_000], ["8K", 42_000_000]]);
  assert.equal(at8kSmall60.summary, "8K · 60fps · 小文件");
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "720p", fps: 60, quality: "small" }).bitrateExamples.map((entry) => [entry.label, entry.videoBitsPerSecond]), [["1080p", 3_750_000]], "720p cap can never exceed 1080p pixels, so only the base example applies");
  // Sub-linear factor helpers still describe nominal pixel scaling; the final function uses actual WxH.
  assert.ok(Math.abs(settings.resolutionBitrateFactor("1440p") - Math.pow((2560 * 1440) / settings.REFERENCE_PIXELS, settings.HIGH_RESOLUTION_PIXEL_EXPONENT)) < 1e-12);
  assert.ok(Math.abs(settings.resolutionBitrateFactor("2160p") - 3.3404) < 0.001);
  assert.ok(Math.abs(settings.resolutionBitrateFactor("4320p") - 11.1579) < 0.001);
  const raw8kHigh60 = 12_000_000 * 1.25 * settings.videoBitrateFactor(7680, 4320);
  assert.ok(raw8kHigh60 > 150_000_000);
  assert.equal(settings.computeVideoBitsPerSecond({ quality: "high", fps: 60, width: 7680, height: 4320 }), settings.MAX_VIDEO_BITS_PER_SECOND);
  // Transcode presets/CRFs do not change with resolution or bitrate.
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "2160p", fps: 30, quality: "high" }).transcode, { preset: "fast", crf: 20 });
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "4320p", fps: 60, quality: "small" }).transcode, { preset: "veryfast", crf: 26 });
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "2160p", fps: 30, quality: "standard" }).transcode, { preset: "veryfast", crf: 23 });
});

test("store persists new high-resolution ids across reloads", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mengbot-record-settings-hires-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "quick-record-settings.json");
  const store = settings.createRecordSettingsStore(file);
  assert.deepEqual(store.update({ resolution: "2160p", fps: 60, quality: "high" }), { resolution: "2160p", fps: 60, quality: "high" });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { resolution: "2160p", fps: 60, quality: "high" });
  assert.deepEqual(settings.createRecordSettingsStore(file).get(), { resolution: "2160p", fps: 60, quality: "high" });
  store.update({ resolution: "4320p" });
  assert.equal(settings.resolveRecordSettings(settings.createRecordSettingsStore(file).reload()).summary, "8K · 60fps · 高清");
  // A pre-2K-naming profile that stored 1440p still loads and is displayed as 2K.
  fs.writeFileSync(file, JSON.stringify({ resolution: "1440p", fps: 30, quality: "standard" }));
  assert.equal(settings.resolveRecordSettings(settings.createRecordSettingsStore(file).reload()).summary, "2K · 30fps · 标准");
});

test("store persists normalized settings atomically to userData JSON and reloads them in a new instance", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mengbot-record-settings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "userData", "quick-record-settings.json");
  const logs = [];
  const store = settings.createRecordSettingsStore(file, { log: (line) => logs.push(line) });
  assert.deepEqual(store.get(), settings.DEFAULT_RECORD_SETTINGS, "missing file starts from defaults without writing");
  assert.equal(fs.existsSync(file), false);
  const saved = store.update({ resolution: "720p", quality: "high" });
  assert.deepEqual(saved, { resolution: "720p", fps: 30, quality: "high" });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), saved);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["quick-record-settings.json"], "atomic temp file is renamed away");
  store.update({ fps: 60 });
  store.update({ resolution: "bogus", quality: "bogus", fps: 24 });
  assert.deepEqual(store.get(), { resolution: "720p", fps: 60, quality: "high" });
  assert.deepEqual(logs, []);
  // A fresh store (next app launch) reads the persistent file.
  const reopened = settings.createRecordSettingsStore(file);
  assert.deepEqual(reopened.get(), { resolution: "720p", fps: 60, quality: "high" });
  assert.equal(settings.resolveRecordSettings(reopened.get()).summary, "720p · 60fps · 高清");
  // Tampered/hand-edited invalid values are clamped back to defaults on read.
  fs.writeFileSync(file, JSON.stringify({ resolution: "9999p", fps: 144, quality: "insane" }));
  assert.deepEqual(reopened.reload(), settings.DEFAULT_RECORD_SETTINGS);
  // Corrupt JSON falls back to defaults and reports through the logger rather than crashing the app.
  fs.writeFileSync(file, "{not-json");
  const broken = settings.createRecordSettingsStore(file, { log: (line) => logs.push(line) });
  assert.deepEqual(broken.get(), settings.DEFAULT_RECORD_SETTINGS);
  assert.match(logs.at(-1), /corrupt/);
});
