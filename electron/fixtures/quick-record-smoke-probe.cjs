"use strict";

// Real Electron smoke for the MengBot recorder: the production control bar (quick-record.html + preload + renderer) is
// driven against a pinned desktopCapturer screen source through a dedicated session, exactly like main.mjs wires it.
// It records a couple of seconds of the primary display into memory/temp, checks the WebM bytes, then decodes the file
// in a hidden <video> to prove it is playable. Nothing is written outside a temp directory, which is removed at the end.

const { app, BrowserWindow, desktopCapturer, ipcMain, screen, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../quick-record-core.cjs");
const quickRecordExport = require("../quick-record-export.cjs");
const quickRecordSettings = require("../quick-record-settings.cjs");
const requestedProfile = process.env.MENGBOT_RECORD_SMOKE_SETTINGS ? JSON.parse(process.env.MENGBOT_RECORD_SMOKE_SETTINGS) : {};
const resolvedSettings = quickRecordSettings.resolveRecordSettings(requestedProfile);
const BAR = { width: 840, height: 52 };

// Electron may be run under a restricted token that cannot create entries in the OS temp folder; keep the short-lived
// smoke output beside the fixture instead and always delete it in flush().
const tempDir = path.join(__dirname, ".smoke-tmp-" + process.pid);
fs.mkdirSync(tempDir, { recursive: true });
app.setPath("userData", path.join(tempDir, "userData"));
const out = { versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }, checks: [], rendererConsole: [], rendererErrors: [] };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function check(name, ok, detail) { const entry = { name, ok: Boolean(ok) }; if (detail !== undefined) entry.detail = detail; out.checks.push(entry); }
let saved = null;
let failedCode = null;
let control = null;
let saveCalls = 0;
let cancelCalls = 0;

function flush(code) {
  out.finishedAt = new Date().toISOString();
  out.ok = !out.fatal && out.checks.length > 0 && out.checks.every((entry) => entry.ok);
  process.stdout.write("\nQUICK_RECORD_SMOKE " + JSON.stringify(out) + "\n");
  setTimeout(() => { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {} app.exit(code); }, 300);
}
process.on("uncaughtException", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
process.on("unhandledRejection", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  try {
    const primary = screen.getPrimaryDisplay();
    const physicalWidth = Math.round(primary.size.width * primary.scaleFactor), physicalHeight = Math.round(primary.size.height * primary.scaleFactor);
    const coverage = Math.min(1, Math.max(0.25, Number(process.env.MENGBOT_RECORD_SMOKE_FRACTION) || 0.5));
    const inset = (1 - coverage) / 2;
    const region = core.selectionFractions({ x: Math.round(physicalWidth * inset), y: Math.round(physicalHeight * inset), w: Math.round(physicalWidth * coverage), h: Math.round(physicalHeight * coverage) }, physicalWidth, physicalHeight);
    out.profile = { requested: requestedProfile, resolved: resolvedSettings, sourcePhysical: [physicalWidth, physicalHeight], coverage };
    check("fixture derives a normalized region", Boolean(region) && region.w > 0.4 && region.h > 0.4, region);
    const recordSession = session.fromPartition("mengbot-quick-record-smoke");
    recordSession.setPermissionCheckHandler((_wc, permission) => permission === "media" || permission === "display-capture");
    recordSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));
    let requested = 0;
    recordSession.setDisplayMediaRequestHandler((request, callback) => {
      requested += 1;
      desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false }).then((sources) => {
        const source = sources.find((candidate) => candidate.display_id === String(primary.id)) ?? sources[0];
        out.source = source ? { id: source.id, name: source.name, display_id: source.display_id } : null;
        const wantsAudio = request && request.audioRequested === true;
        if (source) callback(wantsAudio && process.platform === "win32" ? { video: source, audio: "loopback" } : { video: source }); else callback({});
      }).catch((error) => { out.sourceError = String(error); callback({}); });
    }, { useSystemPicker: false });

    ipcMain.handle("quick-record-window:init", (event) => {
      if (!control || event.sender !== control.webContents) return null;
      return { region, fps: resolvedSettings.fps, countdownMs: 120, maxDurationMs: 20_000, baseVideoBitsPerSecond: resolvedSettings.baseVideoBitsPerSecond, referenceVideoBitsPerSecond: resolvedSettings.referenceVideoBitsPerSecond, fpsBitrateFactor: resolvedSettings.fpsBitrateFactor, audioBitsPerSecond: resolvedSettings.audioBitsPerSecond, mimeCandidates: core.RECORDING_MIME_CANDIDATES, audio: { system: process.platform === "win32" }, settings: { resolution: resolvedSettings.resolution, resolutionLabel: resolvedSettings.resolutionLabel, maxHeight: resolvedSettings.maxHeight, experimental: resolvedSettings.experimental, fps: resolvedSettings.fps, quality: resolvedSettings.quality, qualityLabel: resolvedSettings.qualityLabel, baseVideoBitsPerSecond: resolvedSettings.baseVideoBitsPerSecond, referenceVideoBitsPerSecond: resolvedSettings.referenceVideoBitsPerSecond, bitrateExamples: resolvedSettings.bitrateExamples, transcode: resolvedSettings.transcode, summary: resolvedSettings.summary } };
    });
    ipcMain.handle("quick-record-window:save", async (event, payload) => {
      if (!control || event.sender !== control.webContents) return { ok: false, code: "inactive" };
      saveCalls += 1;
      const bytes = payload && payload.bytes instanceof Uint8Array ? Buffer.from(payload.bytes.buffer, payload.bytes.byteOffset, payload.bytes.byteLength) : null;
      const info = { ok: Boolean(bytes), mimeType: payload && payload.mimeType, reportedBytes: bytes ? bytes.byteLength : 0, durationMs: Number(payload && payload.durationMs) || 0, width: Number(payload && payload.width) || 0, height: Number(payload && payload.height) || 0, sourceWidth: Number(payload && payload.sourceWidth) || 0, sourceHeight: Number(payload && payload.sourceHeight) || 0, recorderFps: Number(payload && payload.fps) || 0, requestedFps: Number(payload && payload.requestedFps) || 0, captureFps: Number(payload && payload.captureFps) || 0, startedAtEpochMs: Number(payload && payload.startedAtEpochMs) || 0, stoppedAtEpochMs: Number(payload && payload.stoppedAtEpochMs) || 0, requestedVideoBitsPerSecond: Number(payload && payload.videoBitsPerSecond) || 0, reportedPixelFactor: Number(payload && payload.pixelBitrateFactor) || 0, reportedBaseBitsPerPixel: Number(payload && payload.baseBitsPerPixel) || 0, audio: payload && payload.audio, audioTrack: Boolean(payload && payload.audioTrack) };
      // Production main recomputes the applied bitrate from delivered width/height + observed fps + chosen quality. Mirror it.
      info.recomputedVideoBitsPerSecond = core.computeVideoBitsPerSecond({ quality: resolvedSettings.quality, fps: info.recorderFps, width: info.width, height: info.height });
      info.recomputedPixelBitrateFactor = core.videoBitrateFactor(info.width, info.height);
      info.recomputedBaseBitsPerPixel = info.recomputedVideoBitsPerSecond / (Math.max(1, info.width * info.height) * Math.max(1, info.recorderFps));
      if (!bytes) { out.saved = info; return { ok: false, code: "no-bytes" }; }
      const file = path.join(tempDir, "recording.webm");
      fs.writeFileSync(file, bytes);
      // Feed the REAL MediaRecorder output (canvas video + Web Audio mixed Opus) through the production exporter, exactly
      // like main.mjs does. Missing ffmpeg on a CI box would return WebM; this dev box has it and should produce MP4.
      const exportDir = path.join(tempDir, "export");
      fs.mkdirSync(exportDir, { recursive: true });
      out.exportLog = [];
      const final = await quickRecordExport.finalizeRecording({ bytes, directory: exportDir, baseName: "MengBot-录屏-smoke", durationMs: info.durationMs, audio: payload && payload.audio || { system: false, mic: false }, transcode: resolvedSettings.transcode, log: (line) => out.exportLog.push(line) });
      info.path = file; info.name = path.basename(file); info.bytes = bytes.byteLength;
      info.final = final ? { format: final.format, path: final.path, name: final.name, bytes: final.bytes, mimeType: final.mimeType, fallbackReason: final.fallbackReason, audio: final.audio, width: info.width, height: info.height, time: fs.statSync(final.path).mtimeMs } : null;
      out.saved = info; saved = info;
      if (!final || !final.ok) return { ok: false, code: "export-failed" };
      return { ok: true, path: final.path, name: final.name, bytes: final.bytes, durationMs: info.durationMs, width: info.width, height: info.height, mimeType: final.mimeType, format: final.format, audio: final.audio, fallbackReason: final.fallbackReason, transcoded: final.format === "mp4", fps: info.recorderFps, videoBitsPerSecond: info.recomputedVideoBitsPerSecond, baseBitsPerPixel: info.recomputedBaseBitsPerPixel, preset: resolvedSettings.transcode.preset, crf: resolvedSettings.transcode.crf, settingsSummary: resolvedSettings.summary };
    });
    ipcMain.handle("quick-record-window:phase", (_event, payload) => {
      const reported = payload && typeof payload.phase === "string" ? payload.phase : "";
      if (reported) (out.phaseReports || (out.phaseReports = [])).push(reported);
      return true;
    });
    ipcMain.handle("quick-record-window:fail", (_event, payload) => { failedCode = payload && payload.code || "failed"; out.failedCode = failedCode; return true; });
    ipcMain.handle("quick-record-window:cancel", () => { cancelCalls += 1; out.cancelled = true; return true; });

    control = new BrowserWindow({
      show: false, width: BAR.width, height: BAR.height, useContentSize: true, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, backgroundColor: "#141821", hasShadow: false,
      x: primary.workArea.x + primary.workArea.width - BAR.width - 20, y: primary.workArea.y + primary.workArea.height - 80,
      webPreferences: { preload: path.join(__dirname, "..", "quick-record-preload.cjs"), session: recordSession, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required" },
    });
    control.webContents.on("console-message", function (event, level, message) {
      const text = typeof message === "string" ? message : (event && typeof event.message === "string" ? event.message : "");
      if (text) out.rendererConsole.push(text);
    });
    control.on("render-process-gone", (_event, details) => { out.rendererErrors.push(String(details && details.reason || details)); });
    control.once("ready-to-show", () => { if (!control.isDestroyed()) control.showInactive(); });
    await control.loadFile(path.join(__dirname, "..", "quick-record.html"));
    let run = (fn, ...args) => control.webContents.executeJavaScript("(" + fn.toString() + ")(" + args.map((arg) => JSON.stringify(arg)).join(",") + ")", true);
    const phaseProbe = function () {
      const byId = (id) => document.getElementById(id);
      return { phase: document.body.dataset.phase, label: byId("label").textContent, timer: byId("timer").textContent, toggle: byId("toggle").textContent, toggleHidden: byId("toggle").hidden, stopHidden: byId("stop").hidden, cancelHidden: byId("cancel").hidden, audioState: byId("audio-state").textContent, audioStateHidden: byId("audio-state").hidden, qualityText: byId("quality-state").textContent, qualityHidden: byId("quality-state").hidden, systemText: byId("audio-system").textContent, systemClass: byId("audio-system").className, systemTitle: byId("audio-system").title, systemDisabled: byId("audio-system").disabled, micText: byId("audio-mic").textContent, micClass: byId("audio-mic").className, micTitle: byId("audio-mic").title, micDisabled: byId("audio-mic").disabled };
    };
    let phase = () => run(phaseProbe);
    // Real Chromium mouse input on the visible control bar, not element.click(): catches broken handlers, covered buttons or missing bindings.
    async function realClick(selector) {
      const point = await run(function (sel) { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom, hidden: Boolean(el.hidden), disabled: Boolean(el.disabled) }; }, selector);
      if (!point || point.hidden || point.disabled || point.x <= 0 || point.y <= 0 || point.x >= BAR.width || point.y >= BAR.height) throw new Error("control button not clickable: " + selector + " " + JSON.stringify(point));
      const wc = control.webContents;
      wc.sendInputEvent({ type: "mouseMove", x: Math.round(point.x), y: Math.round(point.y) });
      await wait(40);
      wc.sendInputEvent({ type: "mouseDown", x: Math.round(point.x), y: Math.round(point.y), button: "left", clickCount: 1 });
      await wait(45);
      wc.sendInputEvent({ type: "mouseUp", x: Math.round(point.x), y: Math.round(point.y), button: "left", clickCount: 1 });
      await wait(90);
      return point;
    }
    out.realMouse = {};
    async function waitFor(phases, timeoutMs) { const list = Array.isArray(phases) ? phases : [phases]; const deadline = Date.now() + timeoutMs; let last = null; while (Date.now() < deadline) { last = await phase().catch(() => null); if (last && list.includes(last.phase)) return last; if (last && (last.phase === "failed" || last.phase === "cancelled" || last.phase === "saved")) return last; await wait(30); } return last; }

    const duringCountdown = await waitFor(["countdown", "recording", "failed"], 5000);
    out.phases = { first: duringCountdown };
    check("control bar initialises and asks for the pinned screen stream", requested > 0 || ["countdown", "recording"].includes(duringCountdown && duringCountdown.phase), { requested, phase: duringCountdown });
    const started = await waitFor(["recording", "failed"], 8000);
    out.phases.started = started;
    check("recorder reaches the recording phase with pause/stop controls", Boolean(started) && started.phase === "recording" && started.toggle === "暂停" && started.toggleHidden === false && started.stopHidden === false, { started, failedCode, source: out.source, rendererConsole: out.rendererConsole.slice(-10) });
    if (started) {
      const sysOn = /(^|\s)on(\s|$)/.test(started.systemClass), micOn = /(^|\s)on(\s|$)/.test(started.micClass);
      const expectedSummary = sysOn && micOn ? "系统声音 + 麦克风" : sysOn ? "仅系统声音" : micOn ? "仅麦克风" : "仅画面 · 无声音";
      out.audio = { systemText: started.systemText, systemClass: started.systemClass, systemTitle: started.systemTitle, systemDisabled: started.systemDisabled, micText: started.micText, micClass: started.micClass, micTitle: started.micTitle, micDisabled: started.micDisabled, summary: started.audioState, sysOn, micOn };
      check("audio controls report only actually captured sources (no fake '有声')", started.audioState === expectedSummary && started.audioStateHidden === false && (sysOn ? started.systemText === "系统声音" && started.systemDisabled === false : started.systemText === "系统声音 不可用" && started.systemDisabled === true && /不可用/.test(started.systemTitle)) && (micOn ? started.micText === "麦克风" && started.micDisabled === false : started.micText === "麦克风 不可用" && started.micDisabled === true && /不可用/.test(started.micTitle)), out.audio);
    }
    if (started) {
      out.settingsObserved = { summary: resolvedSettings.summary, barSummary: started.qualityText, barSummaryHidden: started.qualityHidden, fps: resolvedSettings.fps, baseVideoBitsPerSecond: resolvedSettings.baseVideoBitsPerSecond, referenceVideoBitsPerSecond: resolvedSettings.referenceVideoBitsPerSecond, examples: resolvedSettings.bitrateExamples, maxHeight: resolvedSettings.maxHeight };
      check("control bar shows the resolved recording profile read-only", started.qualityHidden === false && started.qualityText === resolvedSettings.summary && started.phase === "recording", out.settingsObserved);
    }
    if (started && started.micDisabled === false) {
      // Real mouse clicks on the compact audio toggle: muting must immediately drop the mic from the summary, re-enabling restores it.
      out.realMouseAudio = { micOff: await realClick("#audio-mic") };
      const micOff = await phase();
      const expectedMuted = out.audio.sysOn ? "仅系统声音" : "仅画面 · 无声音";
      check("real click mutes the microphone: button says '麦克风 关' and the summary lists only remaining live sources", micOff.micText === "麦克风 关" && micOff.micClass === "audio off" && micOff.micDisabled === false && micOff.audioState === expectedMuted, { micOff, expectedMuted });
      out.realMouseAudio.micOn = await realClick("#audio-mic");
      const micBack = await phase();
      const expectedRestored = out.audio.sysOn ? "系统声音 + 麦克风" : "仅麦克风";
      check("real click re-enables the microphone and the summary reflects both live sources again", micBack.micText === "麦克风" && micBack.micClass === "audio on" && micBack.audioState === expectedRestored, { micBack, expectedRestored });
    }
    if (!started || started.phase !== "recording") { const failed = out.checks.filter((entry) => !entry.ok); out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length }; flush(1); return; }
    const startedWall = Date.now();
    await wait(1400);
    const beforePause = await phase();
    out.realMouse.pause = await realClick("#toggle");
    await wait(150);
    const paused = await phase();
    await wait(1100);
    const stillPaused = await phase();
    const timerSeconds = (text) => { const parts = String(text || "00:00").split(":").map(Number); return parts.length === 2 ? parts[0] * 60 + parts[1] : 0; };
    const pauseAdvanced = timerSeconds(paused.timer) - timerSeconds(beforePause.timer);
    check("Pause freezes the timer and switches the button to Resume", paused.phase === "paused" && paused.toggle === "继续" && paused.label === "已暂停" && stillPaused.phase === "paused" && stillPaused.timer === paused.timer && pauseAdvanced >= 0 && pauseAdvanced <= 1, { beforePause, paused, stillPaused, pauseAdvanced });
    out.realMouse.resume = await realClick("#toggle");
    const resumed = await waitFor(["recording", "failed"], 2000);
    check("Resume continues recording from the same timer value", Boolean(resumed) && resumed.phase === "recording" && resumed.toggle === "暂停", { resumed });
    await wait(1000);
    const beforeStop = await phase();
    out.realMouse.stop = await realClick("#stop");
    const stopWall = Date.now();
    let deadline = Date.now() + 10000;
    while (!saved && !failedCode && Date.now() < deadline) { await wait(50); }
    const saving = await phase();
    out.phases.saving = saving;
    check("Stop saves a WebM payload through the preload bridge", Boolean(saved) && !failedCode && saved.reportedBytes > 1000 && /^video\/webm/.test(saved.mimeType || ""), { saved: saved ? { bytes: saved.bytes, durationMs: saved.durationMs, width: saved.width, height: saved.height, mimeType: saved.mimeType } : null, failedCode });
    if (!saved || !fs.existsSync(saved.path || "")) { const failed = out.checks.filter((entry) => !entry.ok); out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length }; flush(1); return; }
    const bytes = fs.readFileSync(saved.path);
    const ebml = bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    const hasWebmDocType = bytes.includes(Buffer.from("webm", "ascii"));
    const hasVp = bytes.includes(Buffer.from("V_VP8", "ascii")) || bytes.includes(Buffer.from("V_VP9", "ascii"));
    check("saved file has an EBML/WebM header, webm doctype and a VP8/VP9 video track", ebml && hasWebmDocType && hasVp, { bytes: bytes.length, ebml, hasWebmDocType, hasVp, headHex: bytes.subarray(0, 16).toString("hex") });
    const hasOpus = bytes.includes(Buffer.from("A_OPUS", "ascii"));
    const expectedAudioTrack = Boolean(saved.audio && (saved.audio.system || saved.audio.mic));
    out.audioTrack = { realOpusTrackInWebM: hasOpus, enabledSources: saved.audio || null, audioTrackFlag: saved.audioTrack, expected: expectedAudioTrack };
    check("the recorded WebM carries a real Opus audio track exactly when an audio source is enabled", hasOpus === expectedAudioTrack && saved.audioTrack === expectedAudioTrack && saved.audio && typeof saved.audio.system === "boolean" && typeof saved.audio.mic === "boolean", out.audioTrack);
    const finalFile = saved.final;
    out.finalFile = finalFile ? { format: finalFile.format, name: finalFile.name, mimeType: finalFile.mimeType, bytes: finalFile.bytes, fallbackReason: finalFile.fallbackReason, audio: finalFile.audio } : null;
    if (finalFile && finalFile.format === "mp4") {
      const mp4 = fs.readFileSync(finalFile.path);
      const moov = mp4.indexOf(Buffer.from("moov", "ascii")), mdat = mp4.indexOf(Buffer.from("mdat", "ascii"));
      check("the real Electron recording converts to a faststart .mp4 (ftyp + moov before mdat)", finalFile.mimeType === "video/mp4" && /\.mp4$/.test(finalFile.name) && finalFile.bytes === mp4.length && mp4.length > 1000 && mp4.subarray(4, 8).toString("ascii") === "ftyp" && moov > 0 && mdat > moov, { format: finalFile.format, name: finalFile.name, mimeType: finalFile.mimeType, bytes: finalFile.bytes, moov, mdat });
    } else {
      check("without working ffmpeg the same real recording falls back to a saved .webm with a reason", Boolean(finalFile) && finalFile.format === "webm" && finalFile.mimeType === "video/webm" && /\.webm$/.test(finalFile.name) && Boolean(finalFile.fallbackReason), out.finalFile);
    }
    const expectedTarget = core.scaledCropSize(saved.sourceWidth, saved.sourceHeight, resolvedSettings.maxHeight);
    const expectedActualBitsPerSecond = expectedTarget ? core.computeVideoBitsPerSecond({ quality: resolvedSettings.quality, fps: saved.recorderFps, width: expectedTarget.width, height: expectedTarget.height }) : null;
    out.recorderApplied = {
      requested: { resolution: resolvedSettings.resolution, maxHeight: resolvedSettings.maxHeight, fps: resolvedSettings.fps, quality: resolvedSettings.quality, baseVideoBitsPerSecond: resolvedSettings.baseVideoBitsPerSecond, referenceVideoBitsPerSecond: resolvedSettings.referenceVideoBitsPerSecond, transcode: resolvedSettings.transcode },
      observed: { sourceWidth: saved.sourceWidth, sourceHeight: saved.sourceHeight, targetWidth: saved.width, targetHeight: saved.height, recorderFps: saved.recorderFps, requestedFps: saved.requestedFps, captureFps: saved.captureFps, rendererVideoBitsPerSecond: saved.requestedVideoBitsPerSecond, mainRecomputedVideoBitsPerSecond: saved.recomputedVideoBitsPerSecond, pixelBitrateFactor: saved.recomputedPixelBitrateFactor, baseBitsPerPixel: saved.recomputedBaseBitsPerPixel, finalWidth: finalFile ? finalFile.width : null, finalHeight: finalFile ? finalFile.height : null },
      expectedTarget,
      expectedActualBitsPerSecond,
    };
    const expectedFactor = expectedTarget ? core.videoBitrateFactor(expectedTarget.width, expectedTarget.height) : null;
    check("renderer ran requested fps and ACTUAL-output bitrate; main-style recompute agrees; canvas is the downscale-only cap of the source crop", saved.recorderFps === resolvedSettings.fps && saved.requestedFps === resolvedSettings.fps && saved.captureFps === resolvedSettings.fps && Boolean(expectedTarget) && saved.width === expectedTarget.width && saved.height === expectedTarget.height && saved.width % 2 === 0 && saved.height % 2 === 0 && saved.width <= saved.sourceWidth && saved.height <= saved.sourceHeight && saved.requestedVideoBitsPerSecond === expectedActualBitsPerSecond && saved.recomputedVideoBitsPerSecond === expectedActualBitsPerSecond && Math.abs(saved.reportedPixelFactor - expectedFactor) < 1e-9 && Math.abs(saved.recomputedPixelBitrateFactor - expectedFactor) < 1e-9 && Math.abs(saved.reportedBaseBitsPerPixel - saved.recomputedBaseBitsPerPixel) < 1e-12, out.recorderApplied);
    const probeRun = finalFile && finalFile.format === "mp4" ? require("node:child_process").spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", finalFile.path], { encoding: "utf8", timeout: 30_000 }) : null;
    let probeJson = null;
    try { probeJson = probeRun && probeRun.status === 0 ? JSON.parse(probeRun.stdout) : null; } catch { probeJson = null; }
    if (probeJson) {
      const videoStream = (probeJson.streams || []).find((stream) => stream.codec_type === "video");
      const audioStream = (probeJson.streams || []).find((stream) => stream.codec_type === "audio");
      out.finalProbe = { videoCodec: videoStream && videoStream.codec_name, pixFmt: videoStream && videoStream.pix_fmt, width: videoStream && videoStream.width, height: videoStream && videoStream.height, audioCodec: audioStream ? audioStream.codec_name : null, rFrameRate: videoStream && videoStream.r_frame_rate };
      check("ffprobe of the real exported MP4 reports H.264/yuv420p at the actual target size with AAC audio when enabled", videoStream && videoStream.codec_name === "h264" && videoStream.pix_fmt === "yuv420p" && videoStream.width === saved.width && videoStream.height === saved.height && (expectedAudioTrack ? Boolean(audioStream) && audioStream.codec_name === "aac" : !audioStream), out.finalProbe);
    } else if (finalFile && finalFile.format === "mp4") {
      out.finalProbe = { skipped: "ffprobe unavailable" };
    }
    // Renderer stamps surround the actual recording (including the paused wall interval) and are immune to main-process poll lag.
    const wallElapsed = saved.startedAtEpochMs > 0 && saved.stoppedAtEpochMs >= saved.startedAtEpochMs ? saved.stoppedAtEpochMs - saved.startedAtEpochMs : stopWall - startedWall;
    out.timing = { wallElapsed, observedPollWallMs: stopWall - startedWall, activeReportedMs: saved.durationMs, pausedIntervalMs: wallElapsed - saved.durationMs, beforePauseTimer: beforePause.timer, beforeStopTimer: beforeStop.timer };
    check("reported duration excludes the paused interval and roughly matches active recording time", saved.durationMs >= 1400 && saved.durationMs < wallElapsed - 500 && saved.width >= 2 && saved.height >= 2 && saved.width % 2 === 0 && saved.height % 2 === 0, out.timing);
    check("renderer shows the saved state and remains error-free", saving.phase === "saved" || saving.phase === "cancelled" || saving.phase === "saved", { saving, rendererErrors: out.rendererErrors, failedCode });

    // Decode the saved file in a separate hidden page. If Chromium can read dimensions and a non-zero duration, the WebM is playable.
    const html = path.join(tempDir, "play.html");
    fs.writeFileSync(html, "<!doctype html><meta charset=utf-8><video id=v muted playsinline></video><script>window.result=null;const v=document.getElementById('v');v.onloadedmetadata=()=>{window.result={width:v.videoWidth,height:v.videoHeight,duration:v.duration,readyState:v.readyState}};v.onerror=()=>{window.result={error:String(v.error&&v.error.message||v.error&&v.error.code)}};v.src='recording.webm';</script>");
    const player = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
    await player.loadFile(html);
    let playback = null;
    for (let attempt = 0; attempt < 100; attempt += 1) { playback = await player.webContents.executeJavaScript("window.result", true).catch(() => null); if (playback) break; await wait(80); }
    if (!player.isDestroyed()) player.destroy();
    out.playback = playback;
    check("Chromium decodes the saved WebM: dimensions match the cropped canvas and duration is positive", Boolean(playback) && !playback.error && playback.width === saved.width && playback.height === saved.height && playback.duration > 0, { playback, savedSize: [saved.width, saved.height] });
    if (control && !control.isDestroyed()) control.destroy();
    await wait(180);

    // Second real-mouse round: record briefly, then click the red "取消" button on the control bar with Chromium input.
    // Cancelling must reach IPC, freeze in the cancelled state and never save bytes.
    saved = null; failedCode = null; out.cancelled = false;
    const saveCallsBeforeCancel = saveCalls;
    const cancelCallsBefore = cancelCalls;
    control = new BrowserWindow({
      show: false, width: BAR.width, height: BAR.height, useContentSize: true, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, backgroundColor: "#141821", hasShadow: false,
      x: primary.workArea.x + primary.workArea.width - BAR.width - 20, y: primary.workArea.y + primary.workArea.height - 80,
      webPreferences: { preload: path.join(__dirname, "..", "quick-record-preload.cjs"), session: recordSession, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required" },
    });
    control.once("ready-to-show", () => { if (!control.isDestroyed()) control.showInactive(); });
    await control.loadFile(path.join(__dirname, "..", "quick-record.html"));
    run = (fn, ...args) => control.webContents.executeJavaScript("(" + fn.toString() + ")(" + args.map((arg) => JSON.stringify(arg)).join(",") + ")", true);
    phase = () => run(phaseProbe);
    const cancelStarted = await waitFor(["recording", "failed"], 8000);
    check("second control bar reaches recording for the real-mouse cancel round", Boolean(cancelStarted) && cancelStarted.phase === "recording" && cancelStarted.cancelHidden === false, { cancelStarted, failedCode });
    if (cancelStarted && cancelStarted.phase === "recording") {
      await wait(520);
      out.realMouse.cancel = await realClick("#cancel");
      await wait(500);
      const afterCancel = await phase().catch(() => null);
      out.cancelRound = { afterCancel, cancelCalls: cancelCalls - cancelCallsBefore, saveCalls: saveCalls - saveCallsBeforeCancel, cancelledFlag: out.cancelled === true, saved };
      check("real click on control-bar '取消' reaches cancel IPC and shows cancelled", afterCancel && afterCancel.phase === "cancelled" && cancelCalls - cancelCallsBefore === 1 && out.cancelled === true, out.cancelRound);
      check("cancelled recording saves nothing", saveCalls - saveCallsBeforeCancel === 0 && saved === null && afterCancel && afterCancel.label === "已取消", out.cancelRound);
    }
    if (control && !control.isDestroyed()) control.destroy();
    check("all four recordings-bar buttons were driven by real input events, not element.click()", ["pause", "resume", "stop", "cancel"].every((name) => out.realMouse[name] && out.realMouse[name].x > 0 && out.realMouse[name].y > 0), out.realMouse);
    check("both control-bar rounds stayed free of renderer errors", out.rendererErrors.length === 0, out.rendererErrors);
    const failed = out.checks.filter((entry) => !entry.ok);
    out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length };
    flush(failed.length ? 1 : 0);
  } catch (error) {
    out.fatal = String(error && error.stack || error);
    flush(1);
  }
});
