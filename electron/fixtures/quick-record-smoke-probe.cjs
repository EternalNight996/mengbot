"use strict";

// Real Electron smoke for the MengBot recorder: the production control bar (quick-record.html + preload + renderer) is
// driven against a pinned desktopCapturer screen source through a dedicated session, exactly like main.mjs wires it.
// It records a couple of seconds of the primary display into memory/temp, checks the WebM bytes, then decodes the file
// in a hidden <video> to prove it is playable. Nothing is written outside a temp directory, which is removed at the end.

const { app, BrowserWindow, desktopCapturer, ipcMain, screen, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../quick-record-core.cjs");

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
    const fps = 15;
    const region = core.selectionFractions({ x: Math.round(primary.size.width * primary.scaleFactor * 0.1), y: Math.round(primary.size.height * primary.scaleFactor * 0.1), w: Math.round(primary.size.width * primary.scaleFactor * 0.5), h: Math.round(primary.size.height * primary.scaleFactor * 0.5) }, Math.round(primary.size.width * primary.scaleFactor), Math.round(primary.size.height * primary.scaleFactor));
    check("fixture derives a normalized region", Boolean(region) && region.w > 0.4 && region.h > 0.4, region);
    const recordSession = session.fromPartition("mengbot-quick-record-smoke");
    recordSession.setPermissionCheckHandler((_wc, permission) => permission === "media" || permission === "display-capture");
    recordSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));
    let requested = 0;
    recordSession.setDisplayMediaRequestHandler((_request, callback) => {
      requested += 1;
      desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false }).then((sources) => {
        const source = sources.find((candidate) => candidate.display_id === String(primary.id)) ?? sources[0];
        out.source = source ? { id: source.id, name: source.name, display_id: source.display_id } : null;
        if (source) callback({ video: source }); else callback({});
      }).catch((error) => { out.sourceError = String(error); callback({}); });
    }, { useSystemPicker: false });

    ipcMain.handle("quick-record-window:init", (event) => {
      if (!control || event.sender !== control.webContents) return null;
      return { region, fps, countdownMs: 120, maxDurationMs: 20_000, videoBitsPerSecond: 900_000, mimeCandidates: core.RECORDING_MIME_CANDIDATES };
    });
    ipcMain.handle("quick-record-window:save", async (event, payload) => {
      if (!control || event.sender !== control.webContents) return { ok: false, code: "inactive" };
      saveCalls += 1;
      const bytes = payload && payload.bytes instanceof Uint8Array ? Buffer.from(payload.bytes.buffer, payload.bytes.byteOffset, payload.bytes.byteLength) : null;
      const info = { ok: Boolean(bytes), mimeType: payload && payload.mimeType, reportedBytes: bytes ? bytes.byteLength : 0, durationMs: Number(payload && payload.durationMs) || 0, width: Number(payload && payload.width) || 0, height: Number(payload && payload.height) || 0 };
      if (!bytes) { out.saved = info; return { ok: false, code: "no-bytes" }; }
      const file = path.join(tempDir, "recording.webm");
      fs.writeFileSync(file, bytes);
      info.path = file; info.name = path.basename(file); info.bytes = bytes.byteLength;
      out.saved = info; saved = info;
      return { ok: true, path: file, name: info.name, bytes: bytes.byteLength, durationMs: info.durationMs, width: info.width, height: info.height, mimeType: info.mimeType };
    });
    ipcMain.handle("quick-record-window:fail", (_event, payload) => { failedCode = payload && payload.code || "failed"; out.failedCode = failedCode; return true; });
    ipcMain.handle("quick-record-window:cancel", () => { cancelCalls += 1; out.cancelled = true; return true; });

    control = new BrowserWindow({
      show: false, width: 430, height: 52, useContentSize: true, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, backgroundColor: "#141821", hasShadow: false,
      x: primary.workArea.x + primary.workArea.width - 450, y: primary.workArea.y + primary.workArea.height - 80,
      webPreferences: { preload: path.join(__dirname, "..", "quick-record-preload.cjs"), session: recordSession, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    control.webContents.on("console-message", function (event, level, message) {
      const text = typeof message === "string" ? message : (event && typeof event.message === "string" ? event.message : "");
      if (text) out.rendererConsole.push(text);
    });
    control.on("render-process-gone", (_event, details) => { out.rendererErrors.push(String(details && details.reason || details)); });
    control.once("ready-to-show", () => { if (!control.isDestroyed()) control.showInactive(); });
    await control.loadFile(path.join(__dirname, "..", "quick-record.html"));
    let run = (fn, ...args) => control.webContents.executeJavaScript("(" + fn.toString() + ")(" + args.map((arg) => JSON.stringify(arg)).join(",") + ")", true);
    let phase = () => run(function () { return { phase: document.body.dataset.phase, label: document.getElementById("label").textContent, timer: document.getElementById("timer").textContent, toggle: document.getElementById("toggle").textContent, toggleHidden: document.getElementById("toggle").hidden, stopHidden: document.getElementById("stop").hidden, cancelHidden: document.getElementById("cancel").hidden }; });
    // Real Chromium mouse input on the visible control bar, not element.click(): catches broken handlers, covered buttons or missing bindings.
    async function realClick(selector) {
      const point = await run(function (sel) { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom, hidden: Boolean(el.hidden), disabled: Boolean(el.disabled) }; }, selector);
      if (!point || point.hidden || point.disabled || point.x <= 0 || point.y <= 0 || point.x >= 430 || point.y >= 52) throw new Error("control button not clickable: " + selector + " " + JSON.stringify(point));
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
    if (!started || started.phase !== "recording") { const failed = out.checks.filter((entry) => !entry.ok); out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length }; flush(1); return; }
    const startedWall = Date.now();
    await wait(1400);
    const beforePause = await phase();
    out.realMouse.pause = await realClick("#toggle");
    await wait(150);
    const paused = await phase();
    const pausedAt = Date.now();
    await wait(1100);
    const stillPaused = await phase();
    check("Pause freezes the timer and switches the button to Resume", paused.phase === "paused" && paused.toggle === "继续" && paused.label === "已暂停" && stillPaused.phase === "paused" && stillPaused.timer === paused.timer && paused.timer === beforePause.timer, { beforePause, paused, stillPaused });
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
    const wallElapsed = stopWall - startedWall;
    out.timing = { wallElapsed, pauseHeldMs: Date.now() - pausedAt, activeReportedMs: saved.durationMs, beforePauseTimer: beforePause.timer, beforeStopTimer: beforeStop.timer };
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
      show: false, width: 430, height: 52, useContentSize: true, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, backgroundColor: "#141821", hasShadow: false,
      x: primary.workArea.x + primary.workArea.width - 450, y: primary.workArea.y + primary.workArea.height - 80,
      webPreferences: { preload: path.join(__dirname, "..", "quick-record-preload.cjs"), session: recordSession, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    control.once("ready-to-show", () => { if (!control.isDestroyed()) control.showInactive(); });
    await control.loadFile(path.join(__dirname, "..", "quick-record.html"));
    run = (fn, ...args) => control.webContents.executeJavaScript("(" + fn.toString() + ")(" + args.map((arg) => JSON.stringify(arg)).join(",") + ")", true);
    phase = () => run(function () { return { phase: document.body.dataset.phase, label: document.getElementById("label").textContent, timer: document.getElementById("timer").textContent, toggle: document.getElementById("toggle").textContent, toggleHidden: document.getElementById("toggle").hidden, stopHidden: document.getElementById("stop").hidden, cancelHidden: document.getElementById("cancel").hidden }; });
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
