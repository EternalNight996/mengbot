// Export-stage coverage: ffmpeg candidate resolution, MP4 argument hardening, WebM fallback when ffmpeg is missing/fails,
// cleanup on cancel, and a real H.264/yuv420p + AAC/faststart conversion of ffmpeg-generated WebM samples (with and
// without audio), verified by ffprobe. Real-conversion cases skip when this machine has no ffmpeg/ffprobe.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const exp = require("./quick-record-export.cjs");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mengbot-export-test-"));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  return dir;
}

test("MP4 arguments target H.264 yuv420p + AAC 160k + faststart with optional audio mapping and no shell string", () => {
  const args = exp.buildMp4Args("/tmp/in source.webm", "/tmp/out.part.mp4");
  assert.ok(Array.isArray(args));
  assert.equal(args[args.indexOf("-i") + 1], "/tmp/in source.webm");
  assert.equal(args.at(-1), "/tmp/out.part.mp4");
  assert.deepEqual(args.slice(args.indexOf("-map"), args.indexOf("-map") + 4), ["-map", "0:v:0", "-map", "0:a:0?"]);
  assert.deepEqual(args.slice(args.indexOf("-c:v"), args.indexOf("-c:v") + 8), ["-c:v", "libx264", "-preset", "fast", "-crf", "19", "-pix_fmt", "yuv420p"]);
  assert.deepEqual(args.slice(args.indexOf("-c:a"), args.indexOf("-c:a") + 8), ["-c:a", "aac", "-b:a", "160k", "-ac", "2", "-ar", "48000"]);
  assert.equal(args[args.indexOf("-movflags") + 1], "+faststart");
  assert.deepEqual(args.slice(args.indexOf("-f"), args.indexOf("-f") + 2), ["-f", "mp4"]);
  assert.throws(() => exp.buildMp4Args("", "out.mp4"), TypeError);
});

test("quality profiles reach ffmpeg as selected preset/CRF; invalid overrides fall back to standard fast/19", () => {
  const high = exp.buildMp4Args("in.webm", "out.mp4", { preset: "fast", crf: 20 });
  assert.equal(high[high.indexOf("-preset") + 1], "fast");
  assert.equal(high[high.indexOf("-crf") + 1], "20");
  const small = exp.buildMp4Args("in.webm", "out.mp4", { preset: "veryfast", crf: 26 });
  assert.equal(small[small.indexOf("-preset") + 1], "veryfast");
  assert.equal(small[small.indexOf("-crf") + 1], "26");
  for (const bad of [undefined, null, {}, { preset: "evil;rm", crf: 99 }, { preset: "fast", crf: -1 }, { preset: 5, crf: "NaN" }]) {
    const args = exp.buildMp4Args("in.webm", "out.mp4", bad);
    assert.equal(args[args.indexOf("-preset") + 1], "fast", "never passes an arbitrary preset string");
    assert.equal(args[args.indexOf("-crf") + 1], "19", "never passes an out-of-range CRF");
  }
  // Each option falls back independently: a good preset survives a bad CRF and vice versa.
  assert.deepEqual(exp.normalizeTranscodeOptions({ preset: "fast", crf: -1 }), { preset: "fast", crf: 19 });
  assert.deepEqual(exp.normalizeTranscodeOptions({ preset: "evil;rm", crf: 20 }), { preset: "fast", crf: 20 });
  assert.deepEqual(exp.normalizeTranscodeOptions({ preset: "fast", crf: "20" }), { preset: "fast", crf: 20 });
});

test("the exporter forwards the selected quality profile to ffmpeg", async (t) => {
  const dir = tempDir(t);
  let seen = null;
  const run = async (_binary, args) => { seen = args; fs.writeFileSync(args.at(-1), "fake-mp4-output"); return { ok: true, code: 0, timedOut: false, aborted: false, notFound: false, stderr: "" }; };
  const result = await exp.finalizeRecording({ bytes: Buffer.from("raw-webm-for-high-profile"), directory: dir, baseName: "clip-high", durationMs: 1000, audio: { system: true, mic: true }, ffmpegPath: "C:\\fake\\ffmpeg.exe", run, transcode: { preset: "fast", crf: 20 } });
  assert.equal(result.ok, true);
  assert.equal(result.format, "mp4");
  assert.ok(seen);
  assert.equal(seen[seen.indexOf("-preset") + 1], "fast");
  assert.equal(seen[seen.indexOf("-crf") + 1], "20");
  assert.equal(seen[seen.indexOf("-b:a") + 1], "160k");
});

test("transcode timeout scales with duration and stays bounded", () => {
  assert.equal(exp.transcodeTimeoutMs(0), 120_000);
  assert.equal(exp.transcodeTimeoutMs(1_000), 120_000);
  assert.equal(exp.transcodeTimeoutMs(60_000), 420_000);
  assert.equal(exp.transcodeTimeoutMs(30 * 60_000), exp.MAX_TRANSCODE_TIMEOUT_MS);
  assert.equal(exp.transcodeTimeoutMs("bad"), 120_000);
});

test("ffmpeg candidates prefer explicit env, bundled resources and PATH before platform fallbacks", () => {
  const win = exp.ffmpegCandidatePaths({ platform: "win32", env: { MB_FFMPEG_PATH: "D:\\tools\\ffmpeg.exe", PATH: "C:\\first;C:\\second", LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local", ProgramFiles: "C:\\Program Files" }, resourcesPath: "C:\\app\\resources", appPath: "C:\\app", dirname: "C:\\app\\electron", includeSystemFallbacks: false });
  assert.deepEqual(win.slice(0, 4), ["D:\\tools\\ffmpeg.exe", "C:\\app\\resources\\ffmpeg\\bin\\ffmpeg.exe", "C:\\app\\resources\\ffmpeg\\ffmpeg.exe", "C:\\app\\resources\\bin\\ffmpeg.exe"]);
  assert.ok(win.includes("C:\\first\\ffmpeg.exe") && win.includes("C:\\second\\ffmpeg.exe"));
  assert.ok(win.includes("C:\\app\\electron\\vendor\\ffmpeg\\bin\\ffmpeg.exe"), "the app-local vendor copy is offered");
  assert.ok(win.indexOf("C:\\app\\resources\\ffmpeg\\bin\\ffmpeg.exe") < win.indexOf("C:\\first\\ffmpeg.exe") && win.indexOf("C:\\app\\electron\\vendor\\ffmpeg\\bin\\ffmpeg.exe") < win.indexOf("C:\\first\\ffmpeg.exe"), "bundled copies are preferred over PATH");
  const linux = exp.ffmpegCandidatePaths({ platform: "linux", env: { Path: "/usr/local/bin:/opt/bin" }, resourcesPath: "/opt/app/resources", includeSystemFallbacks: false });
  assert.deepEqual(linux.slice(0, 3), [path.join("/opt/app/resources/ffmpeg/bin", "ffmpeg"), path.join("/opt/app/resources/ffmpeg", "ffmpeg"), path.join("/opt/app/resources/bin", "ffmpeg")]);
  assert.ok(linux.includes(path.join("/usr/local/bin", "ffmpeg")) && linux.includes(path.join("/opt/bin", "ffmpeg")));
  assert.equal(new Set(win).size, win.length, "candidates are de-duplicated");
  const withFallback = exp.ffmpegCandidatePaths({ platform: "win32", env: { LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local", PATH: "" }, includeSystemFallbacks: true });
  assert.ok(withFallback.includes("C:\\Users\\u\\AppData\\Local\\Microsoft\\WinGet\\Links\\ffmpeg.exe"));
});

test("uniqueRecordingBaseName keeps MengBot naming and suffixes only real .mp4/.webm collisions", () => {
  const date = new Date(2026, 11, 27, 4, 5, 6);
  const taken = new Set([path.join("/v", "MengBot-录屏-20261227-040506.webm"), path.join("/v", "MengBot-录屏-20261227-040506-2.mp4")]);
  assert.equal(exp.uniqueRecordingBaseName("/v", date, (file) => taken.has(file)), "MengBot-录屏-20261227-040506-3");
  assert.equal(exp.uniqueRecordingBaseName("/v", date, () => false), "MengBot-录屏-20261227-040506");
  assert.equal(exp.fitsBaseName("MengBot-录屏-20261227-040506"), true);
  assert.equal(exp.fitsBaseName("../escape"), false);
  assert.equal(exp.fitsBaseName("."), false);
});

test("missing ffmpeg falls back to the untouched WebM file and cleans staging names", async (t) => {
  const dir = tempDir(t);
  const bytes = Buffer.from("not really webm but must be preserved byte-for-byte");
  const result = await exp.finalizeRecording({ bytes, directory: dir, baseName: "MengBot-录屏-fallback", durationMs: 1234, audio: { system: false, mic: false }, resolveFfmpeg: async () => null });
  assert.equal(result.ok, true);
  assert.equal(result.format, "webm");
  assert.equal(result.fallbackReason, "ffmpeg-not-found");
  assert.equal(result.mimeType, "video/webm");
  assert.equal(result.name, "MengBot-录屏-fallback.webm");
  assert.equal(result.path, path.join(dir, "MengBot-录屏-fallback.webm"));
  assert.deepEqual(fs.readFileSync(result.path), bytes);
  assert.deepEqual(fs.readdirSync(dir), ["MengBot-录屏-fallback.webm"]);
});

test("ffmpeg failure or timeout keeps WebM, removes a partial MP4 and reports the honest reason", async (t) => {
  for (const [mode, expected] of [["fail", "ffmpeg-failed"], ["timeout", "ffmpeg-timeout"], ["no-output", "ffmpeg-no-output"]]) {
    const dir = tempDir(t);
    const bytes = Buffer.from("raw-webm-" + mode);
    const calls = [];
    const run = async (binary, args, options) => {
      calls.push({ binary, args, timeoutMs: options.timeoutMs });
      if (mode === "fail") { fs.writeFileSync(args.at(-1), "partial-mp4"); return { ok: false, code: 1, timedOut: false, aborted: false, notFound: false, stderr: "boom" }; }
      if (mode === "timeout") { fs.writeFileSync(args.at(-1), "partial-mp4"); return { ok: false, code: null, timedOut: true, aborted: false, notFound: false, stderr: "" }; }
      return { ok: true, code: 0, timedOut: false, aborted: false, notFound: false, stderr: "" };
    };
    const result = await exp.finalizeRecording({ bytes, directory: dir, baseName: "clip-" + mode, durationMs: 5000, audio: { system: true, mic: false }, ffmpegPath: "C:\\fake\\ffmpeg.exe", run, timeoutMs: 4321 });
    assert.equal(result.ok, true);
    assert.equal(result.format, "webm");
    assert.equal(result.fallbackReason, expected);
    assert.deepEqual(result.audio, { system: true, mic: false });
    assert.deepEqual(fs.readFileSync(result.path), bytes);
    assert.deepEqual(fs.readdirSync(dir), ["clip-" + mode + ".webm"], "partial MP4 and staging files must be gone");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].binary, "C:\\fake\\ffmpeg.exe");
    assert.equal(calls[0].timeoutMs, 4321);
    assert.equal(calls[0].args.at(-1).endsWith(".part.mp4"), true);
  }
});

test("cancelling during conversion aborts and removes every staging file", async (t) => {
  const dir = tempDir(t);
  const controller = new AbortController();
  let sawTemp = false;
  const run = (_binary, args, options) => new Promise((resolve) => {
    fs.writeFileSync(args.at(-1), "partial-output");
    sawTemp = fs.readdirSync(dir).length > 0;
    options.signal.addEventListener("abort", () => resolve({ ok: false, code: null, timedOut: false, aborted: true, notFound: false, stderr: "" }), { once: true });
    setTimeout(() => controller.abort(), 25);
  });
  const result = await exp.finalizeRecording({ bytes: Buffer.from("raw-webm-cancel"), directory: dir, baseName: "clip-cancel", durationMs: 1000, audio: { system: false, mic: true }, ffmpegPath: "C:\\fake\\ffmpeg.exe", run, signal: controller.signal });
  assert.equal(sawTemp, true);
  assert.deepEqual(result, { ok: false, aborted: true });
  assert.deepEqual(fs.readdirSync(dir), [], "source WebM and partial MP4 are deleted on cancel");
});

const ffmpeg = await exp.resolveFfmpegPath({ env: process.env, platform: process.platform, resourcesPath: process.resourcesPath, dirname: path.join(process.cwd(), "electron"), includeSystemFallbacks: true });
const ffprobe = (() => {
  if (!ffmpeg) return null;
  const ext = process.platform === "win32" ? ".exe" : "";
  const beside = path.join(path.dirname(ffmpeg), "ffprobe" + ext);
  if (fs.existsSync(beside)) return beside;
  const probe = spawnSync(process.platform === "win32" ? "where" : "which", ["ffprobe"], { encoding: "utf8" });
  const line = (probe.stdout || "").split(/\r?\n/).map((entry) => entry.trim()).find(Boolean);
  return probe.status === 0 && line ? line : null;
})();

async function makeSample(dir, name, withAudio, sizing = {}) {
  const { width = 320, height = 180, rate = 15, duration = 1.2, bitrate = "250k" } = sizing;
  const file = path.join(dir, name);
  const args = ["-hide_banner", "-y", "-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc=size=${width}x${height}:rate=${rate}:duration=${duration}`];
  if (withAudio) args.push("-f", "lavfi", "-i", `sine=frequency=440:sample_rate=48000:duration=${duration}`);
  args.push("-c:v", "libvpx-vp9", "-b:v", bitrate, "-pix_fmt", "yuv420p");
  if (withAudio) args.push("-c:a", "libopus", "-b:a", "64k", "-shortest");
  args.push(file);
  const made = await exp.runProcess(ffmpeg, args, { timeoutMs: 60_000 });
  assert.equal(made.ok, true, "ffmpeg could not synthesize the WebM sample: " + made.stderr);
  return fs.readFileSync(file);
}

function probe(file) {
  const result = spawnSync(ffprobe, ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file], { encoding: "utf8", timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("real ffmpeg: WebM with Opus audio becomes faststart MP4 (H.264 yuv420p + AAC 160k), verified by ffprobe", { skip: !(ffmpeg && ffprobe) ? "ffmpeg/ffprobe not available on this machine" : false, timeout: 120_000 }, async (t) => {
  const dir = tempDir(t);
  const samples = path.join(dir, "samples");
  fs.mkdirSync(samples);
  const outDir = path.join(dir, "out");
  fs.mkdirSync(outDir);
  const bytes = await makeSample(samples, "sample-audio.webm", true);
  assert.ok(bytes.includes(Buffer.from("A_OPUS", "ascii")), "sample should carry Opus audio");
  const result = await exp.finalizeRecording({ bytes, directory: outDir, baseName: "MengBot-录屏-20261227-040506", durationMs: 1200, audio: { system: true, mic: true }, ffmpegPath: ffmpeg });
  assert.equal(result.ok, true);
  assert.equal(result.format, "mp4");
  assert.equal(result.fallbackReason, null);
  assert.equal(result.mimeType, "video/mp4");
  assert.equal(result.name, "MengBot-录屏-20261227-040506.mp4");
  assert.equal(path.extname(result.path), ".mp4");
  assert.deepEqual(fs.readdirSync(outDir), ["MengBot-录屏-20261227-040506.mp4"], "WebM intermediate and ffmpeg staging output are cleaned");
  assert.equal(fs.statSync(result.path).size, result.bytes);
  const file = fs.readFileSync(result.path);
  assert.equal(file.subarray(4, 8).toString("ascii"), "ftyp");
  const moov = file.indexOf(Buffer.from("moov", "ascii")), mdat = file.indexOf(Buffer.from("mdat", "ascii"));
  assert.ok(moov > 0 && mdat > moov, "faststart requires moov before mdat: moov=" + moov + " mdat=" + mdat);
  const info = probe(result.path);
  const video = info.streams.find((stream) => stream.codec_type === "video");
  const audio = info.streams.find((stream) => stream.codec_type === "audio");
  assert.equal(video.codec_name, "h264");
  assert.equal(video.pix_fmt, "yuv420p");
  assert.equal(video.width, 320);
  assert.equal(video.height, 180);
  assert.equal(audio.codec_name, "aac");
  assert.ok(Number(audio.bit_rate) >= 80_000 && Number(audio.bit_rate) <= 220_000, "AAC bitrate around 160k, got " + audio.bit_rate);
  assert.match(info.format.format_name, /mp4/);
  assert.ok(Number(info.format.duration) > 0.8);
});

test("real ffmpeg: a video-only WebM still converts to an MP4 with H.264 video and no audio stream", { skip: !(ffmpeg && ffprobe) ? "ffmpeg/ffprobe not available on this machine" : false, timeout: 120_000 }, async (t) => {
  const dir = tempDir(t);
  const samples = path.join(dir, "samples");
  fs.mkdirSync(samples);
  const outDir = path.join(dir, "out");
  fs.mkdirSync(outDir);
  const bytes = await makeSample(samples, "sample-video-only.webm", false);
  assert.equal(bytes.includes(Buffer.from("A_OPUS", "ascii")), false);
  const result = await exp.finalizeRecording({ bytes, directory: outDir, baseName: "MengBot-录屏-video-only", durationMs: 1200, audio: { system: false, mic: false }, ffmpegPath: ffmpeg });
  assert.equal(result.ok, true);
  assert.equal(result.format, "mp4");
  assert.equal(result.mimeType, "video/mp4");
  assert.deepEqual(fs.readdirSync(outDir), ["MengBot-录屏-video-only.mp4"]);
  const file = fs.readFileSync(result.path);
  assert.ok(file.indexOf(Buffer.from("moov", "ascii")) < file.indexOf(Buffer.from("mdat", "ascii")));
  const info = probe(result.path);
  const video = info.streams.filter((stream) => stream.codec_type === "video");
  const audio = info.streams.filter((stream) => stream.codec_type === "audio");
  assert.equal(video.length, 1);
  assert.equal(video[0].codec_name, "h264");
  assert.equal(video[0].pix_fmt, "yuv420p");
  assert.equal(audio.length, 0);
});

test("real ffmpeg: a 4K WebM+Opus sample exports an actual 3840x2160 faststart MP4 with H.264 yuv420p + AAC", { skip: !(ffmpeg && ffprobe) ? "ffmpeg/ffprobe not available on this machine" : false, timeout: 180_000 }, async (t) => {
  const dir = tempDir(t);
  const samples = path.join(dir, "samples");
  fs.mkdirSync(samples);
  const outDir = path.join(dir, "out");
  fs.mkdirSync(outDir);
  const bytes = await makeSample(samples, "sample-4k.webm", true, { width: 3840, height: 2160, rate: 10, duration: 0.5, bitrate: "4M" });
  assert.ok(bytes.includes(Buffer.from("A_OPUS", "ascii")), "4K sample should carry Opus audio");
  const startedAt = Date.now();
  const result = await exp.finalizeRecording({ bytes, directory: outDir, baseName: "MengBot-录屏-4k", durationMs: 500, audio: { system: true, mic: false }, transcode: { preset: "veryfast", crf: 23 }, ffmpegPath: ffmpeg });
  const elapsedMs = Date.now() - startedAt;
  assert.equal(result.ok, true);
  assert.equal(result.format, "mp4", "4K libx264 transcode should succeed; fallback=" + result.fallbackReason);
  assert.equal(result.mimeType, "video/mp4");
  assert.match(result.name, /\.mp4$/);
  assert.deepEqual(fs.readdirSync(outDir), ["MengBot-录屏-4k.mp4"], "staging files are cleaned for 4K too");
  const file = fs.readFileSync(result.path);
  assert.equal(file.subarray(4, 8).toString("ascii"), "ftyp");
  assert.ok(file.indexOf(Buffer.from("moov", "ascii")) > 0 && file.indexOf(Buffer.from("moov", "ascii")) < file.indexOf(Buffer.from("mdat", "ascii")), "4K MP4 is faststart");
  const info = probe(result.path);
  const video = info.streams.find((stream) => stream.codec_type === "video");
  const audio = info.streams.find((stream) => stream.codec_type === "audio");
  assert.equal(video.codec_name, "h264");
  assert.equal(video.pix_fmt, "yuv420p");
  assert.equal(video.width, 3840);
  assert.equal(video.height, 2160);
  assert.equal(audio.codec_name, "aac");
  assert.ok(Number(info.format.duration) > 0.2);
  assert.ok(elapsedMs < 150_000, "4K conversion finished in " + elapsedMs + "ms");
  console.log("4K real ffmpeg export: " + result.bytes + " bytes in " + elapsedMs + "ms, h264/yuv420p 3840x2160 + aac");
});

test("runProcess enforces timeout and abort without a shell and reports missing binaries", async () => {
  const missing = await exp.runProcess("C:\\definitely-missing-mengbot-binary.exe", ["-version"], { timeoutMs: 2000 });
  assert.equal(missing.ok, false);
  assert.equal(missing.notFound, true);
  if (process.platform === "win32") {
    const timed = await exp.runProcess(process.execPath, ["-e", "setTimeout(()=>{}, 10000)"], { timeoutMs: 120 });
    assert.equal(timed.ok, false);
    assert.equal(timed.timedOut, true);
    const controller = new AbortController();
    const pending = exp.runProcess(process.execPath, ["-e", "setTimeout(()=>{}, 10000)"], { timeoutMs: 10_000, signal: controller.signal });
    setTimeout(() => controller.abort(), 60);
    const aborted = await pending;
    assert.equal(aborted.aborted, true);
    assert.equal(aborted.ok, false);
  }
});

test("hardware encoders replace only the codec arguments and keep AAC/faststart/muxing identical", () => {
  const base = exp.buildMp4Args("in.webm", "out.mp4", { preset: "fast", crf: 19 });
  const mf = exp.buildMp4Args("in.webm", "out.mp4", { preset: "fast", crf: 19 }, { encoder: "h264_mf" });
  assert.deepEqual(mf.slice(mf.indexOf("-c:v"), mf.indexOf("-c:v") + 10), ["-c:v", "h264_mf", "-hw_encoding", "true", "-rate_control", "quality", "-quality", "63", "-pix_fmt", "nv12"]);
  assert.deepEqual(mf.slice(mf.indexOf("-c:a")), base.slice(base.indexOf("-c:a")), "audio, faststart and muxing args are untouched");
  const nv = exp.buildMp4Args("in.webm", "out.mp4", { preset: "fast", crf: 19 }, { encoder: "h264_nvenc" });
  assert.deepEqual(nv.slice(nv.indexOf("-c:v"), nv.indexOf("-c:v") + 14), ["-c:v", "h264_nvenc", "-preset", "p4", "-tune", "hq", "-rc", "vbr", "-cq", "19", "-b:v", "0", "-pix_fmt", "yuv420p"]);
  const unknown = exp.buildMp4Args("in.webm", "out.mp4", { preset: "veryfast", crf: 23 }, { encoder: "totally-made-up" });
  assert.deepEqual(unknown.slice(unknown.indexOf("-c:v"), unknown.indexOf("-c:v") + 8), ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"], "unknown encoders fall back to libx264");
  const live = exp.buildLiveMp4Args("out.part.mp4", { preset: "fast", crf: 19 }, { encoder: "h264_mf" });
  assert.deepEqual(live.slice(live.indexOf("-f"), live.indexOf("-f") + 4), ["-f", "matroska", "-i", "pipe:0"]);
  assert.equal(live.at(-1), "out.part.mp4");
  assert.deepEqual(exp.hardwareEncoderCandidates("win32"), ["h264_nvenc", "h264_qsv", "h264_amf", "h264_mf"]);
  assert.deepEqual(exp.hardwareEncoderCandidates("darwin"), ["h264_videotoolbox"]);
  assert.deepEqual(exp.hardwareEncoderCandidates("freebsd"), []);
});

test("resolveEncoderPlan picks the first hardware encoder whose probe succeeds, caches it, and falls back to libx264", async () => {
  const tried = [];
  const run = async (_binary, args) => {
    tried.push(args[args.indexOf("-c:v") + 1]);
    const ok = args[args.indexOf("-c:v") + 1] === "h264_mf";
    return { ok, code: ok ? 0 : 1, timedOut: false, aborted: false, notFound: false, stderr: ok ? "" : "nope" };
  };
  const cache = new Map();
  const plan = await exp.resolveEncoderPlan({ executable: "C:/ffmpeg.exe", platform: "win32", transcode: { crf: 19, preset: "fast" }, run, cache });
  assert.deepEqual(plan, { encoder: "h264_mf", hardware: true });
  assert.deepEqual(tried, ["h264_nvenc", "h264_qsv", "h264_amf", "h264_mf"], "probes run in order with the real encode arguments");
  const again = await exp.resolveEncoderPlan({ executable: "C:/FFMPEG.exe", platform: "win32", transcode: { crf: 19, preset: "fast" }, run: async () => { throw new Error("should not probe again"); }, cache });
  assert.deepEqual(again, { encoder: "h264_mf", hardware: true }, "a cached probe answers without spawning ffmpeg");
  const none = await exp.resolveEncoderPlan({ executable: "C:/ffmpeg.exe", platform: "win32", transcode: { crf: 19, preset: "fast" }, run: async () => ({ ok: false, code: 1, timedOut: false, aborted: false, notFound: false, stderr: "no" }), cache: new Map() });
  assert.deepEqual(none, { encoder: "libx264", hardware: false });
  const mac = await exp.resolveEncoderPlan({ executable: "/opt/homebrew/bin/ffmpeg", platform: "darwin", transcode: { crf: 19, preset: "fast" }, run: async () => ({ ok: true, code: 0, timedOut: false, aborted: false, notFound: false, stderr: "" }), cache: new Map() });
  assert.deepEqual(mac, { encoder: "h264_videotoolbox", hardware: true });
  const missing = await exp.resolveEncoderPlan({ executable: null, platform: "win32", run });
  assert.deepEqual(missing, { encoder: "libx264", hardware: false });
});

test("a hardware encoder that fails mid-run is retried with libx264 before anything falls back to WebM", async (t) => {
  const outDir = path.join(tempDir(t), "out");
  fs.mkdirSync(outDir);
  const seen = [];
  const run = async (_binary, args) => {
    seen.push(args[args.indexOf("-c:v") + 1]);
    if (seen.length === 1) return { ok: false, code: 1, timedOut: false, aborted: false, notFound: false, stderr: "device lost" };
    fs.writeFileSync(args.at(-1), "fake-mp4");
    return { ok: true, code: 0, timedOut: false, aborted: false, notFound: false, stderr: "" };
  };
  const result = await exp.finalizeRecording({ bytes: Buffer.alloc(128, 7), directory: outDir, baseName: "retry", durationMs: 1000, transcode: { crf: 19, preset: "fast" }, encoder: "h264_mf", ffmpegPath: "C:/ffmpeg.exe", run });
  assert.equal(result.ok, true);
  assert.equal(result.format, "mp4");
  assert.equal(result.encoder, "libx264");
  assert.deepEqual(seen, ["h264_mf", "libx264"]);
});

test("live export without ffmpeg still keeps the streamed WebM intact and removes staging names", async (t) => {
  const outDir = path.join(tempDir(t), "out");
  const live = exp.createLiveExport({ directory: outDir, transcode: { preset: "fast", crf: 19 }, resolveFfmpeg: async () => null, log: () => {} });
  const parts = [Buffer.from("webm-part-1".repeat(20)), Buffer.from("webm-part-2".repeat(20)), Buffer.from("webm-part-3".repeat(20))];
  for (const part of parts) live.push(part);
  assert.equal(live.size(), parts.reduce((total, part) => total + part.length, 0));
  const result = await live.finish({ baseName: "stream-rec", durationMs: 1500, audio: { system: false, mic: false } });
  assert.equal(result.ok, true);
  assert.equal(result.format, "webm");
  assert.equal(result.fallbackReason, "ffmpeg-not-found");
  assert.equal(result.name, "stream-rec.webm");
  assert.deepEqual(fs.readFileSync(result.path), Buffer.concat(parts), "chunks arrive in order and nothing is lost");
  assert.deepEqual(fs.readdirSync(outDir), ["stream-rec.webm"], "the partial MP4 and staging names are gone");
});

test("real ffmpeg: chunks streamed while recording become a faststart MP4 (live hardware encode, else converted after stop)", { skip: !(ffmpeg && ffprobe) ? "ffmpeg/ffprobe not available on this machine" : false, timeout: 120_000 }, async (t) => {
  const dir = tempDir(t);
  const samples = path.join(dir, "samples");
  fs.mkdirSync(samples);
  const outDir = path.join(dir, "out");
  const bytes = await makeSample(samples, "live-sample.webm", true, { width: 640, height: 360, rate: 30, duration: 2.0, bitrate: "800k" });
  assert.ok(bytes.includes(Buffer.from("A_OPUS", "ascii")));
  const live = exp.createLiveExport({ directory: outDir, transcode: { preset: "fast", crf: 19 }, resolveFfmpeg: async () => ffmpeg, log: () => {} });
  const step = Math.ceil(bytes.length / 8);
  for (let offset = 0; offset < bytes.length; offset += step) {
    live.push(bytes.subarray(offset, offset + step));
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  const result = await live.finish({ baseName: "live-rec", durationMs: 2000, audio: { system: true, mic: false } });
  assert.equal(result.ok, true, "live export should succeed");
  assert.equal(result.format, "mp4");
  assert.ok(["h264_nvenc", "h264_qsv", "h264_amf", "h264_mf", "h264_videotoolbox", "libx264"].includes(result.encoder), "reports which encoder produced the file: " + result.encoder);
  assert.equal(path.basename(result.path), "live-rec.mp4");
  assert.deepEqual(fs.readdirSync(outDir), ["live-rec.mp4"], "no source WebM or partial MP4 is left behind");
  const info = probe(result.path);
  const video = info.streams.find((stream) => stream.codec_type === "video");
  const audio = info.streams.find((stream) => stream.codec_type === "audio");
  assert.equal(video.codec_name, "h264");
  assert.equal(video.pix_fmt, "yuv420p");
  assert.equal(video.width, 640);
  assert.equal(video.height, 360);
  assert.equal(audio.codec_name, "aac");
  assert.ok(Number(info.format.duration) > 1.5, "duration preserved: " + info.format.duration);
  const head = fs.readFileSync(result.path).subarray(0, 4096).toString("latin1");
  assert.ok(head.indexOf("moov") !== -1 && head.indexOf("moov") < head.indexOf("mdat"), "faststart: moov precedes mdat");
  console.log("live export: " + result.bytes + " bytes, encoder " + result.encoder + (result.overlapped ? " (encoded while recording)" : " (converted after stop)"));
});

test("real ffmpeg: a live hardware encode that dies falls back to the post-stop software conversion", { skip: !ffmpeg ? "ffmpeg not available on this machine" : false, timeout: 120_000 }, async (t) => {
  const { EventEmitter } = await import("node:events");
  const { Writable } = await import("node:stream");
  const dir = tempDir(t);
  const samples = path.join(dir, "samples");
  fs.mkdirSync(samples);
  const outDir = path.join(dir, "out");
  const bytes = await makeSample(samples, "fallback-sample.webm", false, { width: 320, height: 180, rate: 15, duration: 1.2 });
  const logs = [];
  // The probe claims h264_mf works; the encode child then exits 1. Real ffmpeg must still produce the software MP4.
  const run = (binary, args, options) => args.includes("lavfi")
    ? Promise.resolve({ ok: args[args.indexOf("-c:v") + 1] === "h264_mf", code: 0, timedOut: false, aborted: false, notFound: false, stderr: "" })
    : exp.runProcess(binary, args, options);
  const spawn = () => {
    const child = new EventEmitter();
    child.stdin = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
    child.stderr = new EventEmitter();
    child.kill = () => {};
    setTimeout(() => child.emit("close", 1, null), 20);
    return child;
  };
  const live = exp.createLiveExport({ directory: outDir, transcode: { preset: "fast", crf: 19 }, resolveFfmpeg: async () => ffmpeg, run, spawn, log: (line) => logs.push(line) });
  live.push(bytes);
  const result = await live.finish({ baseName: "live-failed", durationMs: 1200, audio: { system: false, mic: false } });
  assert.equal(result.ok, true);
  assert.equal(result.format, "mp4");
  assert.equal(result.encoder, "libx264", "the software retry produced the file");
  assert.ok(logs.some((line) => line.includes("fell back to converting after stop")), "the failed live encode is reported: " + JSON.stringify(logs));
  assert.deepEqual(fs.readdirSync(outDir), ["live-failed.mp4"]);
  const info = probe(result.path);
  assert.equal(info.streams.find((stream) => stream.codec_type === "video").codec_name, "h264");
});
