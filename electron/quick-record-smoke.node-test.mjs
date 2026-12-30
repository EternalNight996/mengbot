// Real MediaRecorder smoke for the built-in recorder (Electron 43 / Chromium). The fixture shows the production control bar
// for a few seconds, records the primary display into a temp file, checks WebM/VP8-VP9 bytes and decodes it in <video>.
// On a machine without an interactive desktop capture source the fixture reports capture-unavailable and the test is skipped.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const electron = require("electron");
const fixture = fileURLToPath(new URL("./fixtures/quick-record-smoke-probe.cjs", import.meta.url));
const canRun = process.platform === "win32" || process.platform === "darwin";
// Electron's userData handles can outlive app.exit() by a few milliseconds on Windows. Remove only this child's own temp
// dir (never another concurrently running smoke file's), best-effort so a leftover handle cannot fail the test.
function sweepSmokeTemp(pid) {
  if (!pid) return;
  try { rmSync(dirname(fixture) + "/.smoke-tmp-" + pid, { recursive: true, force: true }); } catch {}
}

test("real Electron recorder crops the pinned screen, pauses/resumes and saves a playable WebM", { skip: canRun ? false : "desktop capture smoke runs on Windows/macOS; verify manually on Linux", timeout: 120_000 }, (t) => {
  const env = { ...process.env };
  for (const key of ["ELECTRON_RUN_AS_NODE", "ELECTRON_ENABLE_LOGGING", "asl.log", "CCP_MEMORY_ETERNAL_SPACE", "MEMORY_ETERNAL_DEVICE", "MEMORY_ETERNAL_VERSION", "MIC_LD_LIBRARY_PATH", "VIPSHOME"]) delete env[key];
  const child = spawnSync(electron, ["--no-sandbox", "--disable-gpu", fixture], { encoding: "utf8", timeout: 100_000, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  sweepSmokeTemp(child.pid);
  const stdout = child.stdout || "";
  const stderr = child.stderr || "";
  assert.equal(child.error, undefined, "Electron recorder fixture could not finish: " + String(child.error) + "\n" + stderr.slice(-2500));
  const line = stdout.split(/\r?\n/).find((candidate) => candidate.startsWith("QUICK_RECORD_SMOKE "));
  assert.ok(line, "fixture did not print its observation record; status=" + child.status + " stdout=" + stdout.slice(-1200) + " stderr=" + stderr.slice(-3500));
  const result = JSON.parse(line.slice("QUICK_RECORD_SMOKE ".length));
  assert.equal(result.fatal, undefined, result.fatal);
  if (["capture-unavailable", "capture-denied", "capture-ended", "no-video-frames"].includes(result.failedCode)) {
    t.skip("this session has no capturable interactive desktop (" + result.failedCode + ")");
    return;
  }
  const failed = result.checks.filter((entry) => !entry.ok);
  assert.deepEqual(failed, [], "failed recorder smoke checks: " + JSON.stringify(failed, null, 2));
  assert.equal(result.ok, true);
  assert.equal(result.summary.failed, 0);
  assert.ok(result.saved.bytes > 1000, "WebM payload should contain encoded frames");
  assert.ok(result.saved.width % 2 === 0 && result.saved.height % 2 === 0, "encoder dimensions should be even");
  assert.equal(result.playback.width, result.saved.width);
  assert.equal(result.playback.height, result.saved.height);
  assert.equal(result.playback.readyState, 4);
  assert.equal(typeof result.audio.sysOn, "boolean");
  assert.equal(typeof result.audio.micOn, "boolean");
  assert.equal(result.audioTrack.realOpusTrackInWebM, result.audioTrack.expected, "Opus track presence must match the audio sources that reported on");
  assert.equal(result.audioTrack.audioTrackFlag, result.audioTrack.expected);
  if (result.audio.sysOn) assert.match(result.audio.summary, /系统声音/);
  if (result.audio.micOn) assert.match(result.audio.summary, /麦克风/);
  if (!result.audio.sysOn && !result.audio.micOn) assert.equal(result.audio.summary, "仅画面 · 无声音");
  assert.ok(result.finalFile && ["mp4", "webm"].includes(result.finalFile.format), "the real recording goes through the production exporter");
  if (result.finalFile.format === "mp4") {
    assert.match(result.finalFile.name, /\.mp4$/);
    assert.equal(result.finalFile.mimeType, "video/mp4");
    assert.equal(result.finalFile.fallbackReason, null);
    assert.ok(result.finalFile.bytes > 1000);
  } else {
    assert.match(result.finalFile.name, /\.webm$/);
    assert.equal(result.finalFile.mimeType, "video/webm");
    assert.ok(result.finalFile.fallbackReason, "WebM fallback must state why MP4 conversion was unavailable");
  }
  assert.equal(result.settingsObserved.barSummary, "原始 · 30fps · 标准", "defaults unchanged: original resolution / 30fps / standard");
  assert.equal(result.recorderApplied.observed.recorderFps, 30);
  assert.equal(result.recorderApplied.observed.requestedFps, 30);
  assert.equal(result.recorderApplied.observed.captureFps, 30);
  assert.equal(result.recorderApplied.observed.rendererVideoBitsPerSecond, 6_000_000);
  assert.equal(result.recorderApplied.observed.mainRecomputedVideoBitsPerSecond, 6_000_000);
  assert.equal(result.recorderApplied.observed.pixelBitrateFactor, 1);
  assert.equal(result.recorderApplied.expectedActualBitsPerSecond, 6_000_000);
  assert.deepEqual(result.recorderApplied.expectedTarget, { width: 960, height: 540, scaled: false });
  if (result.finalFile.format === "mp4" && result.finalProbe) {
    assert.equal(result.finalProbe.videoCodec, "h264");
    assert.equal(result.finalProbe.pixFmt, "yuv420p");
    assert.equal(result.finalProbe.width, result.saved.width);
    assert.equal(result.finalProbe.height, result.saved.height);
    assert.equal(result.finalProbe.audioCodec, "aac");
  }
  assert.deepEqual(Object.keys(result.realMouse).sort(), ["cancel", "pause", "resume", "stop"], "every control-bar button is driven by real Chromium mouse input");
  assert.equal(result.cancelRound.afterCancel.phase, "cancelled");
  assert.equal(result.cancelRound.cancelCalls, 1);
  assert.equal(result.cancelRound.saveCalls, 0, "cancel must not save a recording");
  assert.deepEqual(result.rendererErrors, []);
  assert.equal(child.status, 0, "Electron exit status\nstdout=" + stdout.slice(-800) + "\nstderr=" + stderr.slice(-3000));
  console.log(`quick-record real Electron ${result.versions.electron} / Chromium ${result.versions.chrome}: ${result.summary.passed}/${result.summary.total} checks passed; ${result.saved.width}x${result.saved.height} ${result.saved.mimeType} ${result.saved.bytes} bytes, ${Math.round(result.saved.durationMs)}ms active of ${result.timing.wallElapsed}ms wall; audio=${result.audio.summary} opusTrack=${result.audioTrack.realOpusTrackInWebM}; final=${result.finalFile.format} ${result.finalFile.bytes} bytes`);
});
