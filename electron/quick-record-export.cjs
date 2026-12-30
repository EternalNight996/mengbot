// Post-recording export for MengBot: turn the reliable WebM/VP8-VP9(+Opus) intermediate produced by MediaRecorder into a
// broadly compatible H.264 (yuv420p) + AAC MP4 with faststart, using a local ffmpeg executable. If ffmpeg is missing,
// fails or times out the untouched WebM is kept instead; an explicit cancel removes the temporary files. No shell is used.
"use strict";

const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { recordFileName } = require("./quick-record-core.cjs");

const MAX_TRANSCODE_TIMEOUT_MS = 30 * 60 * 1000;

const X264_PRESETS = new Set(["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"]);
const DEFAULT_TRANSCODE = Object.freeze({ crf: 19, preset: "fast" });
// Hardware H.264 encoders that ffmpeg builds commonly ship. Each is only used after a real probe encode succeeds;
// otherwise (or if the encode itself fails) the exporter falls back to the software libx264 path that always worked.
const HARDWARE_ENCODERS = new Set(["h264_nvenc", "h264_qsv", "h264_amf", "h264_mf", "h264_videotoolbox"]);
const NVENC_PRESET = { ultrafast: "p1", superfast: "p2", veryfast: "p3", faster: "p4", fast: "p4", medium: "p5", slow: "p6", slower: "p7", veryslow: "p7" };

/** Hardware encoders worth probing on a platform, best quality per bit first. Media Foundation is the Windows fallback. */
function hardwareEncoderCandidates(platform = process.platform) {
  if (platform === "win32") return ["h264_nvenc", "h264_qsv", "h264_amf", "h264_mf"];
  if (platform === "darwin") return ["h264_videotoolbox"];
  if (platform === "linux") return ["h264_nvenc"];
  return [];
}

function normalizeEncoder(encoder) { return typeof encoder === "string" && HARDWARE_ENCODERS.has(encoder) ? encoder : "libx264"; }

/** Media Foundation's quality knob is 0-100 (higher is better); map an x264 CRF onto it. */
function mediaFoundationQuality(crf) { return Math.max(1, Math.min(100, Math.round(101 - crf * 2))); }

/** The codec-specific part of the output arguments; audio/muxing stay identical for every encoder. */
function encoderQualityArgs(encoder, transcode) {
  const { crf, preset } = normalizeTranscodeOptions(transcode);
  const quality = normalizeEncoder(encoder);
  if (quality === "h264_nvenc") return ["-c:v", "h264_nvenc", "-preset", NVENC_PRESET[preset] || "p3", "-tune", "hq", "-rc", "vbr", "-cq", String(crf), "-b:v", "0", "-pix_fmt", "yuv420p"];
  if (quality === "h264_qsv") return ["-c:v", "h264_qsv", "-preset", preset, "-global_quality", String(crf), "-pix_fmt", "nv12"];
  if (quality === "h264_amf") return ["-c:v", "h264_amf", "-quality", preset === "fast" || preset === "medium" ? "balanced" : "speed", "-rc", "cqp", "-qp_i", String(crf), "-qp_p", String(crf), "-qp_b", String(crf), "-pix_fmt", "yuv420p"];
  if (quality === "h264_mf") return ["-c:v", "h264_mf", "-hw_encoding", "true", "-rate_control", "quality", "-quality", String(mediaFoundationQuality(crf)), "-pix_fmt", "nv12"];
  if (quality === "h264_videotoolbox") return ["-c:v", "h264_videotoolbox", "-allow_sw", "0", "-q:v", String(Math.max(1, Math.min(100, Math.round(100 - crf * 1.5)))), "-pix_fmt", "yuv420p"];
  return ["-c:v", "libx264", "-preset", preset, "-crf", String(crf), "-pix_fmt", "yuv420p"];
}


/** Validates the quality-profile transcode options; unknown presets/CRFs fall back to the standard profile values. */
function normalizeTranscodeOptions(options) {
  const source = options && typeof options === "object" ? options : {};
  const numericCrf = Number(source.crf);
  const roundedCrf = Math.round(numericCrf);
  const crf = Number.isFinite(numericCrf) && roundedCrf >= 0 && roundedCrf <= 51 ? roundedCrf : DEFAULT_TRANSCODE.crf;
  const preset = typeof source.preset === "string" && X264_PRESETS.has(source.preset) ? source.preset : DEFAULT_TRANSCODE.preset;
  return { crf, preset };
}

/** ffmpeg arguments: H.264 yuv420p for compatibility, AAC 160k when the input carries audio, MP4 faststart for streaming. */
function buildMp4Args(inputPath, outputPath, transcode, options = {}) {
  if (typeof inputPath !== "string" || !inputPath || typeof outputPath !== "string" || !outputPath) throw new TypeError("inputPath and outputPath are required");
  const { crf, preset } = normalizeTranscodeOptions(transcode);
  return [
    "-hide_banner", "-y", "-nostdin", "-loglevel", "error", "-i", inputPath,
    "-map", "0:v:0", "-map", "0:a:0?",
    ...encoderQualityArgs(options.encoder, { crf, preset }),
    "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-ar", "48000",
    "-movflags", "+faststart", "-max_muxing_queue_size", "1024", "-f", "mp4", outputPath,
  ];
}

/** Variant for a live WebM byte stream on stdin (encoded while recording, so stopping only waits for the tail). */
function buildLiveMp4Args(outputPath, transcode, options = {}) {
  const args = buildMp4Args("pipe:0", outputPath, transcode, options);
  args.splice(args.indexOf("-i"), 0, "-f", "matroska");
  return args;
}

/** Tiny real encode used to decide whether an encoder exists and accepts these exact options on this machine. */
function encoderProbeArgs(encoder, transcode) {
  return [
    "-hide_banner", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30", "-frames:v", "6",
    ...encoderQualityArgs(encoder, transcode), "-an", "-f", "null", "-",
  ];
}

/** First hardware encoder whose probe encode exits cleanly; libx264 (software, always the baseline) when none does. */
async function resolveEncoderPlan(options = {}) {
  const executable = options.executable;
  const platform = options.platform || process.platform;
  const transcode = normalizeTranscodeOptions(options.transcode);
  const run = options.run || runProcess;
  const cache = options.cache;
  const log = typeof options.log === "function" ? options.log : () => {};
  const signal = options.signal;
  if (!executable) return { encoder: "libx264", hardware: false };
  for (const encoder of hardwareEncoderCandidates(platform)) {
    const key = (platform === "win32" ? executable.toLowerCase() : executable) + "|hardware|" + encoder + "|" + transcode.preset + "|" + transcode.crf;
    if (cache && cache.get(key) === true) return { encoder, hardware: true };
    if (cache && cache.get(key) === false) continue;
    if (signal && signal.aborted) return { encoder: "libx264", hardware: false };
    let probed = null;
    try { probed = await run(executable, encoderProbeArgs(encoder, transcode), { timeoutMs: options.probeTimeoutMs || 8000, signal }); } catch { probed = null; }
    if (signal && signal.aborted) return { encoder: "libx264", hardware: false };
    const ok = Boolean(probed && probed.ok && !probed.timedOut && !probed.aborted);
    if (cache) cache.set(key, ok);
    if (ok) return { encoder, hardware: true };
    log("quick record hardware encoder unavailable, trying the next one: " + encoder + ((probed && probed.stderr) ? " | " + String(probed.stderr).trim().split(/\r?\n/).slice(-1)[0].slice(0, 200) : ""));
  }
  return { encoder: "libx264", hardware: false };
}

/** Transcode time grows with the clip; keep a generous floor and cap so a hung ffmpeg still falls back to WebM. */
function transcodeTimeoutMs(durationMs) {
  const duration = Number.isFinite(Number(durationMs)) ? Math.max(0, Number(durationMs)) : 0;
  return Math.min(MAX_TRANSCODE_TIMEOUT_MS, Math.max(120_000, Math.round(duration * 6) + 60_000));
}

function ffmpegExecutableName(platform = process.platform) {
  return platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
}

function pathEntries(value, platform = process.platform) {
  return String(value || "").split(platform === "win32" ? ";" : ":").map((entry) => entry.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean);
}

/** Every place worth trying, in order. Pure string assembly; resolveFfmpegPath() verifies each candidate by running it. */
function ffmpegCandidatePaths(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || {};
  const exe = ffmpegExecutableName(platform);
  const candidates = [];
  const seen = new Set();
  const addFile = (value) => {
    if (typeof value !== "string" || !value.trim()) return;
    const cleaned = value.trim().replace(/^"(.*)"$/, "$1");
    const key = platform === "win32" ? cleaned.toLowerCase() : cleaned;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(cleaned);
  };
  const addDir = (dir) => { if (typeof dir === "string" && dir.trim()) addFile(path.join(dir.trim(), exe)); };

  // 1. Explicit override (the same MB_FFMPEG_PATH the video workbench documents), then anything shipped with the app.
  addFile(env.MB_FFMPEG_PATH);
  if (options.resourcesPath) {
    addDir(path.join(options.resourcesPath, "ffmpeg", "bin"));
    addDir(path.join(options.resourcesPath, "ffmpeg"));
    addDir(path.join(options.resourcesPath, "bin"));
  }
  if (options.appPath) {
    addDir(path.join(options.appPath, "resources", "ffmpeg", "bin"));
    addDir(path.join(options.appPath, "resources", "ffmpeg"));
    addDir(path.join(options.appPath, "electron", "vendor", "ffmpeg", "bin"));
    addDir(path.join(options.appPath, "electron", "vendor", "ffmpeg"));
  }
  if (options.dirname) {
    addDir(path.join(options.dirname, "vendor", "ffmpeg", "bin"));
    addDir(path.join(options.dirname, "vendor", "ffmpeg"));
    addDir(path.join(options.dirname, "resources", "ffmpeg", "bin"));
  }
  // 2. PATH (this is also how the video workbench's plain "ffmpeg" resolves; WinGet Links, Homebrew, apt, Scoop shims...).
  const pathValue = env.PATH ?? env.Path ?? env.path ?? "";
  for (const dir of pathEntries(pathValue, platform)) addDir(dir);
  if (options.includeSystemFallbacks === false) return candidates;

  // 3. Well-known installs when PATH was trimmed (Explorer-launched packaged apps can miss user-level links).
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || (env.USERPROFILE ? path.join(env.USERPROFILE, "AppData", "Local") : "");
    const roaming = env.APPDATA || (env.USERPROFILE ? path.join(env.USERPROFILE, "AppData", "Roaming") : "");
    if (local) {
      addFile(path.join(local, "Microsoft", "WinGet", "Links", exe));
      const packages = path.join(local, "Microsoft", "WinGet", "Packages");
      try {
        for (const entry of fs.readdirSync(packages, { withFileTypes: true })) {
          if (!entry.isDirectory() || !/ffmpeg/i.test(entry.name)) continue;
          const packageDir = path.join(packages, entry.name);
          for (const child of fs.readdirSync(packageDir, { withFileTypes: true })) {
            if (child.isDirectory()) addFile(path.join(packageDir, child.name, "bin", exe));
          }
          addFile(path.join(packageDir, "bin", exe));
        }
      } catch { /* no WinGet packages for this user */ }
      addDir(path.join(local, "Microsoft", "WindowsApps"));
    }
    if (roaming) addDir(path.join(roaming, "scoop", "shims"));
    if (env.ProgramFiles) addDir(path.join(env.ProgramFiles, "ffmpeg", "bin"));
    if (env.ProgramData) addDir(path.join(env.ProgramData, "chocolatey", "bin"));
    if (env.USERPROFILE) addDir(path.join(env.USERPROFILE, "scoop", "shims"));
    addDir("C:\\ffmpeg\\bin");
  } else if (platform === "darwin") {
    for (const dir of ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/usr/bin"]) addDir(dir);
  } else {
    for (const dir of ["/usr/bin", "/usr/local/bin", "/snap/bin", "/bin"]) addDir(dir);
  }
  return candidates;
}

/** Spawn a binary with an argument array (never a shell). Resolves with a result record instead of throwing. */
function runProcess(binary, args, options = {}) {
  return new Promise((resolve) => {
    const timeoutMs = Math.max(1, Number(options.timeoutMs) || 120_000);
    const signal = options.signal;
    if (signal && signal.aborted) { resolve({ ok: false, code: null, signal: null, timedOut: false, aborted: true, notFound: false, stderr: "" }); return; }
    let child;
    try { child = spawn(binary, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true, shell: false }); }
    catch (error) { resolve({ ok: false, code: null, signal: null, timedOut: false, aborted: false, notFound: error && error.code === "ENOENT", stderr: String(error && error.message || error) }); return; }
    let stderr = "";
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let escalation = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      if (escalation) clearTimeout(escalation);
      resolve(Object.assign({ ok: false, code: null, signal: null, timedOut, aborted, notFound: false, stderr: stderr.slice(-16000) }, result));
    };
    const kill = () => {
      try { child.kill("SIGKILL"); } catch { /* already gone */ }
      // Never leave an orphan holding the temp file: reaping is best-effort after a short grace period.
      escalation = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } }, 1500);
      escalation.unref?.();
    };
    const onAbort = () => { aborted = true; kill(); };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
    timer.unref?.();
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString("utf8")).slice(-16000); });
    child.on("error", (error) => { finish({ ok: false, notFound: error && error.code === "ENOENT", stderr: stderr + String(error && error.message || error) }); });
    child.on("close", (code, closeSignal) => { finish({ ok: code === 0 && !timedOut && !aborted, code: typeof code === "number" ? code : null, signal: closeSignal || null }); });
  });
}

/** First existing candidate that actually answers `-version` with exit code 0. */
async function resolveFfmpegPath(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const exists = options.exists || fs.existsSync;
  const cache = options.cache;
  const candidates = options.candidates || ffmpegCandidatePaths({
    platform, env, resourcesPath: options.resourcesPath, appPath: options.appPath, dirname: options.dirname,
    includeSystemFallbacks: options.includeSystemFallbacks,
  });
  const run = options.run || runProcess;
  for (const candidate of candidates) {
    let binary = candidate;
    try {
      if (!exists(binary)) continue;
      if (fs.statSync(binary).isDirectory()) binary = path.join(binary, ffmpegExecutableName(platform));
    } catch { continue; }
    const key = platform === "win32" ? binary.toLowerCase() : binary;
    if (cache && cache.get(key) === true) return binary;
    const verified = await run(binary, ["-hide_banner", "-version"], { timeoutMs: options.verifyTimeoutMs || 8000 });
    if (verified && verified.ok && !verified.timedOut && !verified.aborted) { if (cache) cache.set(key, true); return binary; }
  }
  return null;
}

function fitsBaseName(baseName) {
  if (typeof baseName !== "string" || baseName.length < 1 || baseName.length > 180 || baseName.startsWith(".") || baseName.endsWith(".")) return false;
  for (const character of baseName) {
    if (character.charCodeAt(0) <= 31 || '\\/:*?"<>|'.includes(character)) return false;
  }
  return true;
}

/** MengBot-录屏-YYYYMMDD-HHMMSS, suffixed -2, -3... only when either final extension is already taken. */
function uniqueRecordingBaseName(directory, date, exists = fs.existsSync) {
  const stem = recordFileName(date, "mp4").replace(/\.mp4$/, "");
  let candidate = stem;
  for (let attempt = 2; exists(path.join(directory, candidate + ".mp4")) || exists(path.join(directory, candidate + ".webm")); attempt += 1) candidate = stem + "-" + attempt;
  return candidate;
}

/**
 * Persist raw recorder bytes and try to finish as MP4.
 * Returns { ok:true, path, name, bytes, mimeType, format:"mp4"|"webm", durationMs, audio, fallbackReason, encoder?, overlapped? } or
 * { ok:false, aborted:true } when the caller cancelled. `sourcePath` lets the live exporter hand over a raw WebM it
 * already wrote while recording; otherwise the raw bytes are written here first.
 */
async function finalizeRecording(options) {
  const { bytes, directory, baseName, durationMs = 0, audio = { system: false, mic: false } } = options || {};
  if (!fitsBaseName(baseName)) throw new Error("invalid recording base name");
  if (typeof directory !== "string" || !directory) throw new Error("recording directory is required");
  const ownsSource = typeof options.sourcePath !== "string" || !options.sourcePath;
  const raw = ownsSource ? (Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])) : Buffer.alloc(0);
  if (ownsSource && !raw.length) throw new Error("recording bytes are empty");
  const signal = options.signal;
  const run = options.run || runProcess;
  const log = typeof options.log === "function" ? options.log : () => {};
  const token = crypto.randomBytes(6).toString("hex");
  const sourcePath = ownsSource ? path.join(directory, ".mengbot-rec-" + process.pid + "-" + token + ".source.webm") : options.sourcePath;
  const tempMp4 = path.join(directory, ".mengbot-rec-" + process.pid + "-" + token + ".part.mp4");
  const cleanup = async (target) => { try { await fs.promises.rm(target, { force: true }); } catch { /* best effort */ } };
  let rawWritten = false;
  try {
    if (ownsSource) { await fs.promises.writeFile(sourcePath, raw, { flag: "wx" }); rawWritten = true; }
    if (signal && signal.aborted) { if (ownsSource) await cleanup(sourcePath); return { ok: false, aborted: true }; }
    let fallbackReason = "";
    let executable = options.ffmpegPath || null;
    if (!executable) {
      try { executable = await (options.resolveFfmpeg || resolveFfmpegPath)({ signal, platform: options.platform || process.platform, env: process.env, resourcesPath: process.resourcesPath, appPath: options.appPath, dirname: __dirname, cache: options.ffmpegCache }); }
      catch { executable = null; }
    }
    if (signal && signal.aborted) { if (ownsSource) await cleanup(sourcePath); await cleanup(tempMp4); return { ok: false, aborted: true }; }
    if (!executable) fallbackReason = "ffmpeg-not-found";
    else {
      const timeoutMs = options.timeoutMs || transcodeTimeoutMs(durationMs);
      let encoder = normalizeEncoder(options.encoder);
      let result = await run(executable, buildMp4Args(sourcePath, tempMp4, options.transcode, { encoder }), { timeoutMs, signal });
      if (encoder !== "libx264" && result && !result.ok && !result.timedOut && !result.aborted && !(signal && signal.aborted)) {
        // A hardware encoder can fail mid-run on a driver quirk; the software path is the safety net that always existed.
        log("quick record hardware encoder " + encoder + " failed; retrying with libx264" + ((result.stderr) ? " | " + String(result.stderr).trim().split(/\r?\n/).slice(-1)[0].slice(0, 200) : ""));
        encoder = "libx264";
        result = await run(executable, buildMp4Args(sourcePath, tempMp4, options.transcode, { encoder }), { timeoutMs, signal });
      }
      if (result && result.aborted || signal && signal.aborted) { if (ownsSource) await cleanup(sourcePath); await cleanup(tempMp4); return { ok: false, aborted: true }; }
      if (result && result.ok && !result.timedOut) {
        const stat = await fs.promises.stat(tempMp4).catch(() => null);
        if (stat && stat.isFile() && stat.size > 0) {
          const finalPath = path.join(directory, baseName + ".mp4");
          await fs.promises.rename(tempMp4, finalPath);
          try { await fs.promises.unlink(sourcePath); } catch (error) { log("quick record could not remove WebM intermediate: " + (error && error.message || error)); }
          return { ok: true, path: finalPath, name: baseName + ".mp4", bytes: stat.size, mimeType: "video/mp4", format: "mp4", durationMs, audio, fallbackReason: null, encoder };
        }
        fallbackReason = "ffmpeg-no-output";
      } else if (result && result.timedOut) fallbackReason = "ffmpeg-timeout";
      else if (result && result.notFound) fallbackReason = "ffmpeg-not-found";
      else fallbackReason = "ffmpeg-failed";
      log("quick record MP4 conversion fell back to WebM: " + fallbackReason + ((result && result.stderr) ? " | " + String(result.stderr).trim().split(/\r?\n/).slice(-1)[0].slice(0, 240) : ""));
    }
    await cleanup(tempMp4);
    const finalWebm = path.join(directory, baseName + ".webm");
    const webmStat = await fs.promises.stat(sourcePath).catch(() => null);
    await fs.promises.rename(sourcePath, finalWebm);
    return { ok: true, path: finalWebm, name: baseName + ".webm", bytes: webmStat?.size ?? raw.length, mimeType: "video/webm", format: "webm", durationMs, audio, fallbackReason };
  } catch (error) {
    if (rawWritten && ownsSource) await cleanup(sourcePath);
    await cleanup(tempMp4);
    throw error;
  }
}


/** Spawn an ffmpeg that reads WebM on stdin; resolves with a result record when it exits. */
function spawnPipeEncoder(binary, args, spawnImpl = spawn) {
  let child;
  try { child = spawnImpl(binary, args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true, shell: false }); }
  catch (error) { return { child: null, stdin: null, kill() {}, done: Promise.resolve({ ok: false, code: null, timedOut: false, aborted: false, notFound: error && error.code === "ENOENT", stderr: String(error && error.message || error) }) }; }
  let stderr = "";
  // EPIPE after ffmpeg exits early is expected; the exit status and stderr below decide the outcome.
  child.stdin?.on("error", () => {});
  const done = new Promise((resolve) => {
    let settled = false;
    const finish = (result) => { if (settled) return; settled = true; resolve(Object.assign({ ok: false, code: null, timedOut: false, aborted: false, notFound: false, stderr: stderr.slice(-8000) }, result)); };
    child.stderr?.on("data", (chunk) => { stderr = (stderr + chunk.toString("utf8")).slice(-16000); });
    child.on("error", (error) => finish({ notFound: error && error.code === "ENOENT", stderr: stderr + String(error && error.message || error) }));
    child.on("close", (code, signal) => finish({ ok: code === 0, code: typeof code === "number" ? code : null, signal: signal || null }));
  });
  const kill = () => { try { child.kill("SIGKILL"); } catch { /* already gone */ } };
  return { child, stdin: child.stdin, kill, done };
}

/**
 * Live export: the renderer streams every WebM chunk while recording. Each chunk is tee'd to a raw .source.webm
 * (the fallback the old path kept) and, when a hardware H.264 encoder probes OK, piped straight into ffmpeg so the MP4
 * is encoded DURING the recording. finish() then only waits for the tail. Without a hardware encoder nothing runs
 * until finish(), which performs the ordinary post-stop conversion from the already-written source file.
 * Returns { push(buffer), finish({ baseName, durationMs, audio }), abort(), size() }.
 */
function createLiveExport(options = {}) {
  const directory = options.directory;
  if (typeof directory !== "string" || !directory) throw new Error("recording directory is required");
  const transcode = normalizeTranscodeOptions(options.transcode);
  const log = typeof options.log === "function" ? options.log : () => {};
  const run = options.run || runProcess;
  const spawnImpl = options.spawn || spawn;
  const platform = options.platform || process.platform;
  const cache = options.ffmpegCache;
  const token = crypto.randomBytes(6).toString("hex");
  const stem = ".mengbot-rec-live-" + process.pid + "-" + token;
  const sourcePath = path.join(directory, stem + ".source.webm");
  const tempMp4 = path.join(directory, stem + ".part.mp4");
  const cleanup = async (target) => { try { await fs.promises.rm(target, { force: true }); } catch { /* best effort */ } };
  let aborted = false;
  let finished = false;
  let sourceBytes = 0;
  let fileError = null;
  let fileStream = null;
  let fileChain = Promise.resolve();
  let pipeChain = Promise.resolve();
  let starting = null;
  const queued = [];
  let ffmpeg = null;
  let stdin = null;

  const waitWritable = (stream) => new Promise((resolve) => {
    const settle = () => { stream.removeListener("drain", settle); stream.removeListener("error", settle); stream.removeListener("close", settle); resolve(); };
    stream.once("drain", settle); stream.once("error", settle); stream.once("close", settle);
  });

  const writeFile = async (buf) => {
    if (!fileStream) {
      await fs.promises.mkdir(directory, { recursive: true });
      const stream = fs.createWriteStream(sourcePath, { flags: "wx" });
      stream.on("error", (error) => { if (!fileError) fileError = error; });
      await new Promise((resolve, reject) => { stream.once("open", resolve); stream.once("error", reject); });
      fileStream = stream;
    }
    if (!fileStream.write(buf)) await waitWritable(fileStream);
  };

  const feed = (buf) => {
    if (!stdin || stdin.destroyed) return;
    pipeChain = pipeChain.then(async () => {
      if (stdin.destroyed || stdin.writableEnded) return;
      if (!stdin.write(buf)) await waitWritable(stdin);
    }).catch(() => { /* the encoder's exit status decides the fallback */ });
  };

  const startEncoder = async () => {
    let executable = null;
    try { executable = await (options.resolveFfmpeg || resolveFfmpegPath)({ platform, env: process.env, resourcesPath: process.resourcesPath, appPath: options.appPath, dirname: options.dirname || __dirname, cache, signal: options.signal }); }
    catch { executable = null; }
    if (!executable || aborted) return;
    let plan = null;
    try { plan = await resolveEncoderPlan({ executable, platform, transcode, run, cache, log, signal: options.signal }); } catch { plan = null; }
    if (!plan || !plan.hardware || aborted) return;
    const spawned = spawnPipeEncoder(executable, buildLiveMp4Args(tempMp4, transcode, { encoder: plan.encoder }), spawnImpl);
    if (aborted) { spawned.kill(); return; }
    if (!spawned.stdin) { log("quick record live encoder could not be started; converting after stop"); return; }
    ffmpeg = Object.assign(spawned, { encoder: plan.encoder });
    stdin = spawned.stdin;
    for (const buf of queued.splice(0)) feed(buf);
  };

  const push = (chunk) => {
    if (aborted || finished) return;
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk || []);
    if (!buf.length) return;
    sourceBytes += buf.length;
    if (!starting) starting = startEncoder().catch((error) => { log("quick record live encoder failed to start: " + (error && error.message || error)); });
    fileChain = fileChain.then(() => writeFile(buf)).catch((error) => { if (!fileError) fileError = error; });
    if (ffmpeg) feed(buf); else queued.push(buf);
  };

  const finish = async (finishOptions = {}) => {
    if (finished) return { ok: false, aborted: true };
    finished = true;
    const baseName = finishOptions.baseName;
    if (!fitsBaseName(baseName)) throw new Error("invalid recording base name");
    const durationMs = Number.isFinite(Number(finishOptions.durationMs)) ? Math.max(0, Number(finishOptions.durationMs)) : 0;
    const audio = finishOptions.audio && typeof finishOptions.audio === "object" ? finishOptions.audio : { system: false, mic: false };
    try {
      await fileChain;
      if (fileStream) { const stream = fileStream; fileStream = null; await new Promise((resolve) => { try { stream.end(resolve); } catch { resolve(); } }); }
      if (aborted) { await cleanup(tempMp4); await cleanup(sourcePath); return { ok: false, aborted: true }; }
      if (fileError) throw fileError;
      if (!sourceBytes) throw new Error("recording bytes are empty");
      if (starting) await starting;
      if (aborted) { await cleanup(tempMp4); await cleanup(sourcePath); return { ok: false, aborted: true }; }
      if (ffmpeg) {
        await pipeChain;
        try { stdin.end(); } catch { /* already closed */ }
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; ffmpeg.kill(); }, options.timeoutMs || transcodeTimeoutMs(durationMs));
        timer.unref?.();
        const result = await ffmpeg.done;
        clearTimeout(timer);
        if (aborted) { await cleanup(tempMp4); await cleanup(sourcePath); return { ok: false, aborted: true }; }
        if (result.ok && !timedOut) {
          const stat = await fs.promises.stat(tempMp4).catch(() => null);
          if (stat && stat.isFile() && stat.size > 0) {
            const finalPath = path.join(directory, baseName + ".mp4");
            await fs.promises.rename(tempMp4, finalPath);
            await cleanup(sourcePath);
            return { ok: true, path: finalPath, name: baseName + ".mp4", bytes: stat.size, mimeType: "video/mp4", format: "mp4", durationMs, audio, fallbackReason: null, encoder: ffmpeg.encoder, overlapped: true };
          }
        }
        log("quick record live conversion fell back to converting after stop: " + (timedOut ? "ffmpeg-timeout" : "ffmpeg-exit-" + result.code) + ((result.stderr) ? " | " + String(result.stderr).trim().split(/\r?\n/).slice(-1)[0].slice(0, 200) : ""));
        ffmpeg.kill();
        await cleanup(tempMp4);
        ffmpeg = null; stdin = null;
      }
      // No hardware encoder (or the live run failed): convert the completed raw WebM now, exactly as before.
      return await finalizeRecording({ sourcePath, directory, baseName, durationMs, audio, transcode, log, run, encoder: "libx264", appPath: options.appPath, dirname: options.dirname, ffmpegCache: cache, resolveFfmpeg: options.resolveFfmpeg, platform, ...(options.ffmpegPath ? { ffmpegPath: options.ffmpegPath } : {}) });
    } catch (error) {
      try { ffmpeg?.kill(); } catch { /* gone */ }
      if (fileStream) { try { fileStream.end(); } catch { /* closing */ } fileStream = null; }
      await cleanup(tempMp4);
      await cleanup(sourcePath);
      throw error;
    }
  };

  const abort = () => {
    if (aborted) return;
    aborted = true;
    queued.length = 0;
    try { stdin?.destroy(); } catch { /* closing */ }
    try { ffmpeg?.kill(); } catch { /* gone */ }
    void (async () => {
      try { await fileChain; } catch { /* best effort */ }
      if (fileStream) { const stream = fileStream; fileStream = null; await new Promise((resolve) => { try { stream.end(resolve); } catch { resolve(); } }); }
      await cleanup(tempMp4);
      await cleanup(sourcePath);
    })();
  };

  return { push, finish, abort, size: () => sourceBytes };
}

module.exports = {
  MAX_TRANSCODE_TIMEOUT_MS, DEFAULT_TRANSCODE, normalizeTranscodeOptions, buildMp4Args, transcodeTimeoutMs, ffmpegExecutableName, pathEntries, ffmpegCandidatePaths,
  runProcess, resolveFfmpegPath, uniqueRecordingBaseName, fitsBaseName, finalizeRecording,
  HARDWARE_ENCODERS, hardwareEncoderCandidates, normalizeEncoder, mediaFoundationQuality, encoderQualityArgs, buildLiveMp4Args, encoderProbeArgs,
  resolveEncoderPlan, spawnPipeEncoder, createLiveExport,
};
