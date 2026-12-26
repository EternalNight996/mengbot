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
  assert.equal(resolved.videoBitsPerSecond, 6_000_000);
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
  assert.equal(standard.videoBitsPerSecond, 6_000_000);
  assert.deepEqual(standard.transcode, { preset: "veryfast", crf: 23 });
  const high = settings.resolveRecordSettings({ quality: "high", fps: 30 });
  assert.equal(high.videoBitsPerSecond, 12_000_000);
  assert.deepEqual(high.transcode, { preset: "fast", crf: 20 });
  assert.equal(settings.QUALITY_PROFILES.high.preset, "fast");
  assert.equal(settings.QUALITY_PROFILES.high.crf, 20);
  const small = settings.resolveRecordSettings({ quality: "small", fps: 30 });
  assert.equal(small.videoBitsPerSecond, 3_000_000);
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
    assert.equal(at30.videoBitsPerSecond, base);
    assert.equal(at60.videoBitsPerSecond, boosted);
    assert.equal(at60.videoBitsPerSecond, Math.round(at30.videoBitsPerSecond * 1.25));
    assert.equal(at30.baseVideoBitsPerSecond, base);
    assert.equal(at60.baseVideoBitsPerSecond, base);
    assert.ok(at60.videoBitsPerSecond <= settings.MAX_VIDEO_BITS_PER_SECOND);
  }
  const resolved = settings.resolveRecordSettings({ resolution: "1080p", fps: 60, quality: "high" });
  assert.equal(resolved.summary, "1080p · 60fps · 高清");
  assert.equal(resolved.maxHeight, 1080);
  assert.equal(resolved.resolutionLabel, "1080p");
  assert.equal(resolved.qualityLabel, "高清");
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "720p", fps: 30, quality: "small" }).transcode, { preset: "veryfast", crf: 26 });
});

test("high-resolution bitrates scale from output pixels: 1080p and below stay identical, 2K/4K/8K grow sub-linearly and cap at 150 Mbps", () => {
  // Regression guard: every <=1080p mode keeps the historical exact numbers at both frame rates.
  for (const resolution of ["original", "720p", "1080p"]) {
    for (const [fps, bits] of [[30, [6_000_000, 12_000_000, 3_000_000]], [60, [7_500_000, 15_000_000, 3_750_000]]]) {
      ["standard", "high", "small"].forEach((quality, index) => assert.equal(settings.resolveRecordSettings({ resolution, fps, quality }).videoBitsPerSecond, bits[index], resolution + " " + fps + " " + quality));
    }
    assert.equal(settings.resolutionBitrateFactor(resolution), 1);
  }
  // 30fps high-resolution budgets (standard / high / small), whole-Mbps quantization.
  const expected30 = {
    "1440p": [10_000_000, 20_000_000, 5_000_000],
    "2160p": [20_000_000, 40_000_000, 10_000_000],
    "4320p": [67_000_000, 134_000_000, 33_000_000],
  };
  const expected60 = {
    "1440p": [12_000_000, 25_000_000, 6_000_000],
    "2160p": [25_000_000, 50_000_000, 13_000_000],
    "4320p": [84_000_000, 150_000_000, 42_000_000],
  };
  for (const [resolution, bits] of Object.entries(expected30)) {
    ["standard", "high", "small"].forEach((quality, index) => {
      const resolved = settings.resolveRecordSettings({ resolution, fps: 30, quality });
      assert.equal(resolved.videoBitsPerSecond, bits[index], resolution + " 30 " + quality);
      assert.equal(resolved.baseVideoBitsPerSecond, [6_000_000, 12_000_000, 3_000_000][index]);
      assert.equal(resolved.audioBitsPerSecond, 128_000);
      assert.ok(resolved.videoBitsPerSecond <= settings.MAX_VIDEO_BITS_PER_SECOND);
    });
  }
  for (const [resolution, bits] of Object.entries(expected60)) {
    ["standard", "high", "small"].forEach((quality, index) => {
      const resolved = settings.resolveRecordSettings({ resolution, fps: 60, quality });
      assert.equal(resolved.videoBitsPerSecond, bits[index], resolution + " 60 " + quality);
      assert.ok(resolved.videoBitsPerSecond <= settings.MAX_VIDEO_BITS_PER_SECOND);
      const at30 = settings.resolveRecordSettings({ resolution, fps: 30, quality }).videoBitsPerSecond;
      assert.ok(resolved.videoBitsPerSecond > at30, "60fps raises each high-resolution budget");
    });
  }
  // Sub-linear pixel scaling: 4K = 4x pixels, 8K = 16x pixels, but bitrate factors are ~3.34x and ~11.16x.
  assert.ok(Math.abs(settings.resolutionBitrateFactor("1440p") - Math.pow((2560 * 1440) / settings.REFERENCE_PIXELS, settings.HIGH_RESOLUTION_PIXEL_EXPONENT)) < 1e-12);
  assert.ok(Math.abs(settings.resolutionBitrateFactor("2160p") - 3.3404) < 0.001);
  assert.ok(Math.abs(settings.resolutionBitrateFactor("4320p") - 11.1579) < 0.001);
  assert.ok(settings.resolutionBitrateFactor("1080p") < settings.resolutionBitrateFactor("1440p") && settings.resolutionBitrateFactor("1440p") < settings.resolutionBitrateFactor("2160p") && settings.resolutionBitrateFactor("2160p") < settings.resolutionBitrateFactor("4320p"));
  // 8K High at 60fps would be ~167 Mbps, so it is capped; 30fps remains below the cap.
  const raw8kHigh60 = 12_000_000 * 1.25 * settings.resolutionBitrateFactor("4320p");
  assert.ok(raw8kHigh60 > 150_000_000);
  assert.equal(settings.resolveRecordSettings({ resolution: "4320p", fps: 60, quality: "high" }).videoBitsPerSecond, settings.MAX_VIDEO_BITS_PER_SECOND);
  assert.ok(settings.resolveRecordSettings({ resolution: "4320p", fps: 30, quality: "high" }).videoBitsPerSecond < settings.MAX_VIDEO_BITS_PER_SECOND);
  // Transcode presets/CRFs do not change with resolution, only the recording bitrate does.
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "2160p", fps: 30, quality: "high" }).transcode, { preset: "fast", crf: 20 });
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "4320p", fps: 60, quality: "small" }).transcode, { preset: "veryfast", crf: 26 });
  assert.deepEqual(settings.resolveRecordSettings({ resolution: "2160p", fps: 30, quality: "standard" }).transcode, { preset: "veryfast", crf: 23 });
  assert.equal(settings.resolveRecordSettings({ resolution: "4320p", fps: 60, quality: "small" }).summary, "8K · 60fps · 小文件");
  assert.equal(settings.resolveRecordSettings({ resolution: "2160p", fps: 30, quality: "high" }).summary, "4K · 30fps · 高清");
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
