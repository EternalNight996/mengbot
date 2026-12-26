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

test("resolution caps expose original/1440p/1080p/720p with null/1440/1080/720 max heights", () => {
  assert.deepEqual(settings.RESOLUTION_OPTIONS.map((option) => [option.id, option.label, option.maxHeight]), [["original", "原始", null], ["1440p", "1440p", 1440], ["1080p", "1080p", 1080], ["720p", "720p", 720]]);
  for (const id of ["original", "1440p", "1080p", "720p"]) assert.equal(settings.resolveRecordSettings({ resolution: id }).resolution, id);
  assert.deepEqual(settings.FPS_OPTIONS, [30, 60]);
});

test("normalize rejects unknown values field-by-field and accepts numeric-string fps", () => {
  assert.deepEqual(settings.normalizeRecordSettings(null), { resolution: "original", fps: 30, quality: "standard" });
  assert.deepEqual(settings.normalizeRecordSettings({ resolution: "4k", fps: 45, quality: "ultra" }), { resolution: "original", fps: 30, quality: "standard" });
  assert.deepEqual(settings.normalizeRecordSettings({ resolution: "1080p", fps: "60", quality: "high" }), { resolution: "1080p", fps: 60, quality: "high" });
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
  assert.ok(settings.MAX_VIDEO_BITS_PER_SECOND <= 20_000_000);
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
