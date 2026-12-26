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
const DEFAULT_TRANSCODE = Object.freeze({ crf: 23, preset: "veryfast" });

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
function buildMp4Args(inputPath, outputPath, transcode) {
  if (typeof inputPath !== "string" || !inputPath || typeof outputPath !== "string" || !outputPath) throw new TypeError("inputPath and outputPath are required");
  const { crf, preset } = normalizeTranscodeOptions(transcode);
  return [
    "-hide_banner", "-y", "-nostdin", "-loglevel", "error", "-i", inputPath,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-c:v", "libx264", "-preset", preset, "-crf", String(crf), "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-ar", "48000",
    "-movflags", "+faststart", "-max_muxing_queue_size", "1024", "-f", "mp4", outputPath,
  ];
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
 * Returns { ok:true, path, name, bytes, mimeType, format:"mp4"|"webm", durationMs, audio, fallbackReason } or
 * { ok:false, aborted:true } when the caller cancelled. Unexpected filesystem failures throw after temp cleanup.
 */
async function finalizeRecording(options) {
  const { bytes, directory, baseName, durationMs = 0, audio = { system: false, mic: false } } = options || {};
  if (!fitsBaseName(baseName)) throw new Error("invalid recording base name");
  if (typeof directory !== "string" || !directory) throw new Error("recording directory is required");
  const raw = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  if (!raw.length) throw new Error("recording bytes are empty");
  const signal = options.signal;
  const run = options.run || runProcess;
  const log = typeof options.log === "function" ? options.log : () => {};
  const token = crypto.randomBytes(6).toString("hex");
  const sourcePath = path.join(directory, ".mengbot-rec-" + process.pid + "-" + token + ".source.webm");
  const tempMp4 = path.join(directory, ".mengbot-rec-" + process.pid + "-" + token + ".part.mp4");
  const cleanup = async (target) => { try { await fs.promises.rm(target, { force: true }); } catch { /* best effort */ } };
  let rawWritten = false;
  try {
    await fs.promises.writeFile(sourcePath, raw, { flag: "wx" });
    rawWritten = true;
    if (signal && signal.aborted) { await cleanup(sourcePath); return { ok: false, aborted: true }; }
    let fallbackReason = "";
    let executable = options.ffmpegPath || null;
    if (!executable) {
      try { executable = await (options.resolveFfmpeg || resolveFfmpegPath)({ signal, platform: process.platform, env: process.env, resourcesPath: process.resourcesPath, appPath: options.appPath, dirname: __dirname, cache: options.ffmpegCache }); }
      catch { executable = null; }
    }
    if (signal && signal.aborted) { await cleanup(sourcePath); await cleanup(tempMp4); return { ok: false, aborted: true }; }
    if (!executable) fallbackReason = "ffmpeg-not-found";
    else {
      const result = await run(executable, buildMp4Args(sourcePath, tempMp4, options.transcode), { timeoutMs: options.timeoutMs || transcodeTimeoutMs(durationMs), signal });
      if (result && result.aborted || signal && signal.aborted) { await cleanup(sourcePath); await cleanup(tempMp4); return { ok: false, aborted: true }; }
      if (result && result.ok && !result.timedOut) {
        const stat = await fs.promises.stat(tempMp4).catch(() => null);
        if (stat && stat.isFile() && stat.size > 0) {
          const finalPath = path.join(directory, baseName + ".mp4");
          await fs.promises.rename(tempMp4, finalPath);
          try { await fs.promises.unlink(sourcePath); } catch (error) { log("quick record could not remove WebM intermediate: " + (error && error.message || error)); }
          return { ok: true, path: finalPath, name: baseName + ".mp4", bytes: stat.size, mimeType: "video/mp4", format: "mp4", durationMs, audio, fallbackReason: null };
        }
        fallbackReason = "ffmpeg-no-output";
      } else if (result && result.timedOut) fallbackReason = "ffmpeg-timeout";
      else if (result && result.notFound) fallbackReason = "ffmpeg-not-found";
      else fallbackReason = "ffmpeg-failed";
      log("quick record MP4 conversion fell back to WebM: " + fallbackReason + ((result && result.stderr) ? " | " + String(result.stderr).trim().split(/\r?\n/).slice(-1)[0].slice(0, 240) : ""));
    }
    await cleanup(tempMp4);
    const finalWebm = path.join(directory, baseName + ".webm");
    await fs.promises.rename(sourcePath, finalWebm);
    return { ok: true, path: finalWebm, name: baseName + ".webm", bytes: raw.length, mimeType: "video/webm", format: "webm", durationMs, audio, fallbackReason };
  } catch (error) {
    if (rawWritten) await cleanup(sourcePath);
    await cleanup(tempMp4);
    throw error;
  }
}

module.exports = {
  MAX_TRANSCODE_TIMEOUT_MS, DEFAULT_TRANSCODE, normalizeTranscodeOptions, buildMp4Args, transcodeTimeoutMs, ffmpegExecutableName, pathEntries, ffmpegCandidatePaths,
  runProcess, resolveFfmpegPath, uniqueRecordingBaseName, fitsBaseName, finalizeRecording,
};
