// Real Electron profile smoke: the production control bar is recorded with persisted-style settings and the real result is
// inspected with ffprobe. Proves a 720p cap + High profile actually downscales 1728x972 -> 1280x720 with 12 Mbps recorder /
// CRF17 medium export, and Original + 60fps + Small actually uses 60fps constraints/captureStream + 3.75 Mbps / CRF26.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const electron = require("electron");
const fixture = fileURLToPath(new URL("./fixtures/quick-record-smoke-probe.cjs", import.meta.url));
const fixturesDir = dirname(fixture);
const exportModule = require("./quick-record-export.cjs");
const ffmpeg = await exportModule.resolveFfmpegPath({ env: process.env, platform: process.platform, resourcesPath: process.resourcesPath, dirname: dirname(fixture) + "/..", includeSystemFallbacks: true });

// Only clean this child's own temp dir; other smoke files may be running concurrently.
function sweepSmokeTemp(pid) { if (pid) { try { rmSync(join(fixturesDir, ".smoke-tmp-" + pid), { recursive: true, force: true }); } catch {} } }

function runProfile(t, settings, fraction) {
  if (!ffmpeg) { t.skip("ffmpeg is not available for a real MP4 profile verification"); return null; }
  const env = { ...process.env, MENGBOT_RECORD_SMOKE_SETTINGS: JSON.stringify(settings), MENGBOT_RECORD_SMOKE_FRACTION: String(fraction) };
  for (const key of ["ELECTRON_RUN_AS_NODE", "ELECTRON_ENABLE_LOGGING", "asl.log", "CCP_MEMORY_ETERNAL_SPACE", "MEMORY_ETERNAL_DEVICE", "MEMORY_ETERNAL_VERSION", "MIC_LD_LIBRARY_PATH", "VIPSHOME"]) delete env[key];
  const child = spawnSync(electron, ["--no-sandbox", "--disable-gpu", fixture], { encoding: "utf8", timeout: 100_000, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  sweepSmokeTemp(child.pid);
  const stdout = child.stdout || "", stderr = child.stderr || "";
  assert.equal(child.error, undefined, "profile fixture did not finish: " + String(child.error) + "\n" + stderr.slice(-2500));
  const line = stdout.split(/\r?\n/).find((candidate) => candidate.startsWith("QUICK_RECORD_SMOKE "));
  assert.ok(line, "profile fixture printed no record; status=" + child.status + " stdout=" + stdout.slice(-1000) + " stderr=" + stderr.slice(-3000));
  const result = JSON.parse(line.slice("QUICK_RECORD_SMOKE ".length));
  assert.equal(result.fatal, undefined, result.fatal);
  assert.equal(result.ok, true, "failed checks: " + JSON.stringify(result.checks.filter((entry) => !entry.ok), null, 2));
  assert.equal(result.summary.failed, 0);
  assert.equal(child.status, 0, stderr.slice(-2500));
  return result;
}

test("High + 720p cap: real recording is downscaled at capture time to 1280x720, runs 12 Mbps, exports CRF17 medium H.264", { skip: process.platform === "win32" || process.platform === "darwin" ? false : "desktop smoke runs on Windows/macOS", timeout: 120_000 }, (t) => {
  const result = runProfile(t, { resolution: "720p", fps: 30, quality: "high" }, 0.9);
  if (!result) return;
  assert.deepEqual(result.profile.resolved.quality, "high");
  assert.equal(result.settingsObserved.barSummary, "720p · 30fps · 高清");
  assert.equal(result.settingsObserved.barSummaryHidden, false);
  const applied = result.recorderApplied;
  assert.equal(applied.requested.maxHeight, 720);
  assert.equal(applied.requested.baseVideoBitsPerSecond, 12_000_000);
  assert.equal(applied.requested.referenceVideoBitsPerSecond, 12_000_000);
  assert.equal(applied.requested.fps, 30);
  assert.deepEqual(applied.requested.transcode, { preset: "medium", crf: 17 });
  // Source crop on a 1920x1080 primary at 90% coverage: 1728x972 > 720p => downscaled with aspect ratio to 1280x720.
  assert.deepEqual([applied.observed.sourceWidth, applied.observed.sourceHeight], [1728, 972]);
  assert.deepEqual([applied.observed.targetWidth, applied.observed.targetHeight], [1280, 720]);
  assert.equal(applied.observed.recorderFps, 30);
  assert.equal(applied.observed.requestedFps, 30);
  assert.equal(applied.observed.captureFps, 30);
  // Actual 1280x720 is below 1080p, so High keeps its 12 Mbps base; renderer and main-style recompute agree.
  assert.equal(applied.observed.rendererVideoBitsPerSecond, 12_000_000);
  assert.equal(applied.observed.mainRecomputedVideoBitsPerSecond, 12_000_000);
  assert.equal(applied.observed.pixelBitrateFactor, 1);
  assert.equal(applied.expectedActualBitsPerSecond, 12_000_000);
  assert.equal(result.finalFile.format, "mp4");
  assert.equal(result.finalProbe.videoCodec, "h264");
  assert.equal(result.finalProbe.pixFmt, "yuv420p");
  assert.equal(result.finalProbe.width, 1280);
  assert.equal(result.finalProbe.height, 720);
  assert.equal(result.finalProbe.audioCodec, "aac");
  assert.equal(result.finalFile.audio.system, true);
  assert.equal(result.finalFile.audio.mic, true);
});

test("4K cap on an ordinary 1080p-class screen: actual 1728x972 output stays on the 6 Mbps Standard budget (not nominal 20 Mbps) and exports H.264", { skip: process.platform === "win32" || process.platform === "darwin" ? false : "desktop smoke runs on Windows/macOS", timeout: 120_000 }, (t) => {
  const result = runProfile(t, { resolution: "2160p", fps: 30, quality: "standard" }, 0.9);
  if (!result) return;
  assert.equal(result.settingsObserved.barSummary, "4K · 30fps · 标准");
  assert.deepEqual(result.settingsObserved.examples.map((entry) => [entry.label, entry.videoBitsPerSecond]), [["1080p", 6_000_000], ["4K", 20_000_000]], "summary examples describe nominal sizes only");
  const applied = result.recorderApplied;
  assert.equal(applied.requested.maxHeight, 2160);
  assert.equal(applied.requested.fps, 30);
  assert.equal(applied.requested.baseVideoBitsPerSecond, 6_000_000);
  assert.equal(applied.requested.referenceVideoBitsPerSecond, 6_000_000);
  assert.deepEqual(applied.requested.transcode, { preset: "fast", crf: 19 });
  // The physical 1920x1080 screen only provides a 1728x972 crop: selecting 4K must not invent pixels.
  assert.deepEqual([applied.observed.sourceWidth, applied.observed.sourceHeight], [1728, 972]);
  assert.deepEqual([applied.observed.targetWidth, applied.observed.targetHeight], [1728, 972]);
  assert.deepEqual(applied.expectedTarget, { width: 1728, height: 972, scaled: false });
  assert.equal(applied.observed.recorderFps, 30);
  assert.equal(applied.observed.requestedFps, 30);
  assert.equal(applied.observed.captureFps, 30);
  // THE core rule: actual output pixels <= 1080p -> factor 1. Renderer and main-style recompute both stay at 6 Mbps.
  assert.equal(applied.observed.rendererVideoBitsPerSecond, 6_000_000, "renderer MediaRecorder bitrate follows actual 1728x972 output, not the 4K cap name");
  assert.equal(applied.observed.mainRecomputedVideoBitsPerSecond, 6_000_000, "main-style metadata recompute agrees");
  assert.equal(applied.expectedActualBitsPerSecond, 6_000_000);
  assert.notEqual(applied.observed.rendererVideoBitsPerSecond, 20_000_000);
  assert.equal(applied.observed.pixelBitrateFactor, 1);
  assert.ok(applied.observed.baseBitsPerPixel > 0.05 && applied.observed.baseBitsPerPixel < 0.2, "records real bits-per-pixel metadata: " + applied.observed.baseBitsPerPixel);
  assert.equal(result.finalFile.format, "mp4");
  assert.equal(result.finalProbe.videoCodec, "h264");
  assert.equal(result.finalProbe.pixFmt, "yuv420p");
  assert.equal(result.finalProbe.width, 1728);
  assert.equal(result.finalProbe.height, 972);
  assert.equal(result.finalProbe.audioCodec, "aac");
});

test("Original + 60fps + Small: real recording keeps source size, applies 60fps and 3.75 Mbps, exports CRF26 veryfast H.264", { skip: process.platform === "win32" || process.platform === "darwin" ? false : "desktop smoke runs on Windows/macOS", timeout: 120_000 }, (t) => {
  const result = runProfile(t, { resolution: "original", fps: 60, quality: "small" }, 0.5);
  if (!result) return;
  assert.equal(result.settingsObserved.barSummary, "原始 · 60fps · 小文件");
  const applied = result.recorderApplied;
  assert.equal(applied.requested.maxHeight, null);
  assert.equal(applied.requested.fps, 60);
  assert.equal(applied.requested.baseVideoBitsPerSecond, 3_000_000);
  assert.equal(applied.requested.referenceVideoBitsPerSecond, 3_750_000);
  assert.deepEqual(applied.requested.transcode, { preset: "veryfast", crf: 26 });
  assert.deepEqual([applied.observed.sourceWidth, applied.observed.sourceHeight], [960, 540]);
  assert.deepEqual([applied.observed.targetWidth, applied.observed.targetHeight], [960, 540], "never upscaled");
  assert.equal(applied.observed.recorderFps, 60);
  assert.equal(applied.observed.requestedFps, 60);
  assert.equal(applied.observed.captureFps, 60);
  // Original on a 1080p-class screen actually outputs 960x540, so even 60fps Small stays at the historical 3.75 Mbps.
  assert.equal(applied.observed.rendererVideoBitsPerSecond, 3_750_000);
  assert.equal(applied.observed.mainRecomputedVideoBitsPerSecond, 3_750_000);
  assert.equal(applied.observed.pixelBitrateFactor, 1);
  assert.equal(applied.expectedActualBitsPerSecond, 3_750_000);
  assert.equal(result.finalFile.format, "mp4");
  assert.equal(result.finalProbe.videoCodec, "h264");
  assert.equal(result.finalProbe.pixFmt, "yuv420p");
  assert.equal(result.finalProbe.width, 960);
  assert.equal(result.finalProbe.height, 540);
  assert.equal(result.finalProbe.audioCodec, "aac");
});
