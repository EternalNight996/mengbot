"use strict";

// Real Electron probe for the top-docked auto-hide recorder bar: the production control bar (quick-record.html +
// preload + renderer) runs in a window that is hidden the moment the recording phase starts. The probe proves the hidden
// renderer keeps drawing to its canvas (drawImage counter increases) and that the saved WebM contains real frames; then
// it reveals the window (as the main process does when the pointer enters the top strip), clicks Stop and waits for save.

const { app, BrowserWindow, desktopCapturer, ipcMain, screen, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../quick-record-core.cjs");
const quickRecordSettings = require("../quick-record-settings.cjs");
const resolvedSettings = quickRecordSettings.resolveRecordSettings({});
const BAR = { width: 840, height: 52 };
const tempDir = path.join(__dirname, ".smoke-tmp-autohide-" + process.pid);
fs.mkdirSync(tempDir, { recursive: true });
app.setPath("userData", path.join(tempDir, "userData"));
const out = { versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }, checks: [], phaseReports: [], rendererErrors: [] };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function check(name, ok, detail) { const entry = { name, ok: Boolean(ok) }; if (detail !== undefined) entry.detail = detail; out.checks.push(entry); }
let control = null, saved = null, failedCode = null, handledRecording = false, revealed = false;
function flush(code) {
  out.finishedAt = new Date().toISOString();
  out.ok = !out.fatal && out.checks.length > 0 && out.checks.every((entry) => entry.ok);
  process.stdout.write("\nQUICK_RECORD_AUTOHIDE " + JSON.stringify(out) + "\n");
  setTimeout(() => { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {} app.exit(code); }, 300);
}
process.on("uncaughtException", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
process.on("unhandledRejection", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  try {
    const primary = screen.getPrimaryDisplay();
    const physicalWidth = Math.round(primary.size.width * primary.scaleFactor), physicalHeight = Math.round(primary.size.height * primary.scaleFactor);
    const coverage = 0.5, inset = 0.25;
    const region = core.selectionFractions({ x: Math.round(physicalWidth * inset), y: Math.round(physicalHeight * inset), w: Math.round(physicalWidth * coverage), h: Math.round(physicalHeight * coverage) }, physicalWidth, physicalHeight);
    const recordSession = session.fromPartition("mengbot-quick-record-autohide-smoke");
    recordSession.setPermissionCheckHandler((_wc, permission) => permission === "media" || permission === "display-capture");
    recordSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));
    recordSession.setDisplayMediaRequestHandler((request, callback) => {
      desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false }).then((sources) => {
        const source = sources.find((candidate) => candidate.display_id === String(primary.id)) ?? sources[0];
        if (!source) { callback({}); return; }
        callback(request && request.audioRequested === true && process.platform === "win32" ? { video: source, audio: "loopback" } : { video: source });
      }).catch(() => callback({}));
    }, { useSystemPicker: false });

    ipcMain.handle("quick-record-window:init", (event) => {
      if (!control || event.sender !== control.webContents) return null;
      return { region, fps: resolvedSettings.fps, countdownMs: 120, maxDurationMs: 20_000, baseVideoBitsPerSecond: resolvedSettings.baseVideoBitsPerSecond, referenceVideoBitsPerSecond: resolvedSettings.referenceVideoBitsPerSecond, fpsBitrateFactor: resolvedSettings.fpsBitrateFactor, audioBitsPerSecond: resolvedSettings.audioBitsPerSecond, mimeCandidates: core.RECORDING_MIME_CANDIDATES, audio: { system: process.platform === "win32" }, settings: { resolution: resolvedSettings.resolution, resolutionLabel: resolvedSettings.resolutionLabel, maxHeight: resolvedSettings.maxHeight, experimental: resolvedSettings.experimental, fps: resolvedSettings.fps, quality: resolvedSettings.quality, qualityLabel: resolvedSettings.qualityLabel, baseVideoBitsPerSecond: resolvedSettings.baseVideoBitsPerSecond, referenceVideoBitsPerSecond: resolvedSettings.referenceVideoBitsPerSecond, bitrateExamples: resolvedSettings.bitrateExamples, transcode: resolvedSettings.transcode, summary: resolvedSettings.summary } };
    });
    ipcMain.handle("quick-record-window:save", (event, payload) => {
      if (!control || event.sender !== control.webContents) return { ok: false, code: "inactive" };
      const bytes = payload && payload.bytes instanceof Uint8Array ? Buffer.from(payload.bytes.buffer, payload.bytes.byteOffset, payload.bytes.byteLength) : null;
      if (!bytes) return { ok: false, code: "no-bytes" };
      saved = { bytes: bytes.byteLength, mimeType: payload.mimeType || "", durationMs: Number(payload.durationMs) || 0, width: Number(payload.width) || 0, height: Number(payload.height) || 0, audioTrack: Boolean(payload.audioTrack) };
      fs.writeFileSync(path.join(tempDir, "autohide.webm"), bytes);
      return { ok: true, path: path.join(tempDir, "autohide.webm"), name: "autohide.webm", bytes: bytes.byteLength, durationMs: saved.durationMs, width: saved.width, height: saved.height, mimeType: "video/webm", format: "webm" };
    });
    ipcMain.handle("quick-record-window:fail", (_event, payload) => { failedCode = payload && payload.code || "failed"; out.failedCode = failedCode; return true; });
    ipcMain.handle("quick-record-window:cancel", () => { out.cancelled = true; return true; });
    ipcMain.handle("quick-record-window:phase", (_event, payload) => {
      const phase = payload && typeof payload.phase === "string" ? payload.phase : "";
      if (phase) out.phaseReports.push(phase);
      if (phase === "recording" && !handledRecording) {
        handledRecording = true;
        control.hide();
        out.hiddenImmediately = !control.isVisible();
        (async () => {
          await wait(1300);
          out.hiddenProbe = await control.webContents.executeJavaScript("({ hidden: document.hidden, visibility: document.visibilityState, drawCalls: window.__drawCalls || 0, rafFrames: window.__rafHiddenFrames || 0 })").catch((error) => ({ error: String(error) }));
          out.hiddenStillInvisible = !control.isVisible();
          // Same call the main process makes when the pointer enters the top strip.
          control.showInactive();
          control.setAlwaysOnTop(true, "screen-saver");
          revealed = true;
          out.revealedVisible = control.isVisible();
          await wait(450);
          await control.webContents.executeJavaScript("document.getElementById('stop').click(); true").catch(() => {});
        })().catch((error) => { out.fatal = String(error && error.stack || error); flush(1); });
      }
      return true;
    });

    const position = core.dockedControlPosition(primary.workArea, BAR, "top", 16);
    out.barPosition = position;
    control = new BrowserWindow({
      x: position.x, y: position.y, show: false, width: BAR.width, height: BAR.height, useContentSize: true, frame: false, resizable: false, movable: false,
      alwaysOnTop: true, skipTaskbar: true, backgroundColor: "#141821", hasShadow: false, title: "MengBot 录屏",
      webPreferences: { preload: path.join(__dirname, "..", "quick-record-preload.cjs"), session: recordSession, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required" },
    });
    control.on("render-process-gone", (_event, details) => { out.rendererErrors.push(String(details && details.reason || details)); });
    control.once("ready-to-show", () => { if (!control.isDestroyed()) { control.showInactive(); control.setAlwaysOnTop(true, "screen-saver"); } });
    await control.loadFile(path.join(__dirname, "..", "quick-record.html"));
    // Count canvas drawImage calls (the production renderer draws the cropped screen through drawImage) and rAF ticks.
    await control.webContents.executeJavaScript("window.__drawCalls = 0; window.__rafHiddenFrames = 0; (function () { var orig = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function () { window.__drawCalls += 1; return orig.apply(this, arguments); }; (function tick() { window.__rafHiddenFrames += 1; requestAnimationFrame(tick); })(); })(); true").catch(() => {});

    const deadline = Date.now() + 20_000;
    while (!saved && !failedCode && !out.fatal && Date.now() < deadline) await wait(150);
    const started = out.phaseReports.includes("countdown");
    check("phase reports reach main: countdown then recording", started && out.phaseReports.includes("recording"), out.phaseReports);
    check("bar window is hidden the moment recording starts", out.hiddenImmediately === true && out.hiddenStillInvisible === true, { hiddenImmediately: out.hiddenImmediately, hiddenStillInvisible: out.hiddenStillInvisible });
    check("OS window is hidden while the recorder renderer stays unthrottled (backgroundThrottling:false keeps the page visible)", out.hiddenProbe && out.hiddenProbe.drawCalls >= 20 && out.hiddenProbe.rafFrames >= 20, out.hiddenProbe);
    check("hidden recorder keeps drawing the canvas (drawImage and rAF keep firing)", out.hiddenProbe && out.hiddenProbe.drawCalls >= 20, out.hiddenProbe);
    check("reveal shows the bar window again", revealed === true && out.revealedVisible === true, { revealed, revealedVisible: out.revealedVisible });
    check("recording saved real WebM frames produced while the bar was hidden", Boolean(saved) && saved.bytes > 20_000 && saved.width > 0 && saved.height > 0 && saved.mimeType === "video/webm", saved);
    if (saved) out.savedFileBytes = fs.statSync(path.join(tempDir, "autohide.webm")).size;
    check("no recorder failure", !failedCode, { failedCode });
    check("no renderer crash", out.rendererErrors.length === 0, out.rendererErrors);
    out.saved = saved;
    const failed = out.checks.filter((entry) => !entry.ok);
    out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length };
    flush(failed.length ? 1 : 0);
  } catch (error) {
    out.fatal = String(error && error.stack || error);
    flush(1);
  }
});
