"use strict";

// Real-input regression for the unified quick-shot overlay (screenshot + recording in one toolbar).
// Drives the production quick-shot.html through webContents.sendInputEvent mouse/char events, so Chromium's default
// focus/click behaviour is exercised: drag a region -> real-click "● 录屏" or "取消"; record an in-progress text draft to
// prove recording never commits/paints it. Also loads the retired "?mode=record" URL to prove it stays harmless.
// Windows stay hidden; no desktop input, clipboard, encoder or installed files are touched.

const { app, BrowserWindow, ipcMain, nativeImage } = require("electron");
const path = require("node:path");
const os = require("node:os");

const W = 900;
const H = 640;
const overlayFile = path.resolve(__dirname, "..", "quick-shot.html");
const preloadFile = path.resolve(__dirname, "..", "quick-shot-preload.cjs");
app.setPath("userData", path.join(os.tmpdir(), "mengbot-quick-shot-unified-" + process.pid));
app.commandLine.appendSwitch("disable-gpu");

const out = { versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }, checks: [], commits: [], records: [], cancels: 0, console: [] };
let current = null;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function check(name, ok, detail) { const entry = { name, ok: Boolean(ok) }; if (detail !== undefined) entry.detail = detail; out.checks.push(entry); }
function flush(code) {
  out.finishedAt = new Date().toISOString();
  out.ok = !out.fatal && out.checks.length > 0 && out.checks.every((entry) => entry.ok);
  process.stdout.write("\nQUICK_SHOT_UNIFIED " + JSON.stringify(out) + "\n");
  setTimeout(() => app.exit(code), 300);
}
process.on("uncaughtException", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
process.on("unhandledRejection", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
app.on("window-all-closed", () => {});

async function probeState() {
  const win = current && current.win;
  if (!win || win.isDestroyed()) return null;
  return win.webContents.executeJavaScript("(function(){return window.__qsState ? window.__qsState() : null})()", true).catch(() => null);
}

app.whenReady().then(async () => {
  try {
    const pixels = Buffer.alloc(W * H * 4);
    for (let offset = 0; offset < pixels.length; offset += 4) { pixels[offset] = 46; pixels[offset + 1] = 54; pixels[offset + 2] = 68; pixels[offset + 3] = 255; }
    const captured = nativeImage.createFromBitmap(pixels, { width: W, height: H, scaleFactor: 1 });
    const capture = { dataUrl: captured.toDataURL(), width: W, height: H };
    ipcMain.handle("quick-shot-window:init", (event) => (current && event.sender === current.win.webContents ? capture : null));
    ipcMain.handle("quick-shot-window:commit", (event, payload) => { if (!current || event.sender !== current.win.webContents) return false; out.commits.push({ annotations: Number(payload && payload.annotations) || 0, width: Number(payload && payload.width) || 0, height: Number(payload && payload.height) || 0 }); return true; });
    ipcMain.handle("quick-shot-window:record", async (event, rect) => {
      if (!current || event.sender !== current.win.webContents) return false;
      out.records.push({ rect: { x: rect && rect.x, y: rect && rect.y, w: rect && rect.w, h: rect && rect.h } });
      out.recordSnapshot = await probeState();
      setTimeout(() => { try { if (current && !current.win.isDestroyed()) current.win.close(); } catch {} }, 0);
      return true;
    });
    ipcMain.handle("quick-shot-window:cancel", async (event) => {
      if (!current || event.sender !== current.win.webContents) return false;
      out.cancels += 1;
      out.cancelSnapshot = await probeState();
      setTimeout(() => { try { if (current && !current.win.isDestroyed()) current.win.close(); } catch {} }, 0);
      return true;
    });

    async function openOverlay(query) {
      const win = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, frame: false, backgroundColor: "#000000", skipTaskbar: true, webPreferences: { preload: preloadFile, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
      current = { win };
      win.webContents.on("console-message", function (event, level, message) { const text = typeof message === "string" ? message : (event && typeof event.message === "string" ? event.message : ""); if (text) out.console.push(text); });
      win.webContents.on("render-process-gone", (_event, details) => { out.renderGone = details; });
      await win.loadFile(overlayFile, query || undefined);
      const run = (fn, ...args) => win.webContents.executeJavaScript("(" + fn.toString() + ")(" + args.map((arg) => JSON.stringify(arg)).join(",") + ")", true);
      let ready = false;
      for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
        ready = await run(function () { const canvas = document.getElementById("screen"); return Boolean(document.getElementById("bar") && window.quickShotNative && canvas && canvas.width === innerWidth && canvas.height === innerHeight && document.getElementById("record")); }).catch(() => false);
        if (!ready) await wait(100);
      }
      if (!ready) throw new Error("unified overlay never finished initializing" + (query ? " for " + JSON.stringify(query) : ""));
      await run(function () {
        window.__probeErrors = [];
        window.addEventListener("error", (event) => window.__probeErrors.push({ message: event.message, lineno: event.lineno, colno: event.colno }));
        window.addEventListener("unhandledrejection", (event) => window.__probeErrors.push({ message: String(event.reason) }));
        window.__fillCalls = [];
        const proto = CanvasRenderingContext2D.prototype;
        if (!proto.__qsUnifiedOriginalFillText) { const original = proto.fillText; Object.defineProperty(proto, "__qsUnifiedOriginalFillText", { value: original }); proto.fillText = function (text, x, y) { window.__fillCalls.push({ text: String(text), x, y }); return original.apply(this, arguments); }; }
        window.__qsState = function () {
          const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
          const input = document.getElementById("text-entry");
          const record = document.getElementById("record"), done = document.getElementById("done"), bar = document.getElementById("bar");
          return {
            title: document.title, hint: document.getElementById("hint").textContent, barDisplay: bar.style.display, barComputedDisplay: getComputedStyle(bar).display, barRect: rect(bar),
            tools: Array.from(document.querySelectorAll("[data-tool]")).map((button) => button.dataset.tool), colors: document.querySelectorAll(".color").length,
            thin: Boolean(document.getElementById("thin")), thick: Boolean(document.getElementById("thick")), undo: Boolean(document.getElementById("undo")), cancel: Boolean(document.getElementById("cancel")),
            record: Boolean(record), recordText: record ? record.textContent : null, recordTitle: record ? record.title : null, recordAria: record ? record.getAttribute("aria-label") : null, recordColor: record ? getComputedStyle(record).color : null, recordFontWeight: record ? getComputedStyle(record).fontWeight : null, recordVisible: Boolean(record && record.getClientRects().length > 0 && getComputedStyle(record).display !== "none"), recordDisabled: Boolean(record && record.disabled),
            done: Boolean(done), doneText: done ? done.textContent : null, doneTitle: done ? done.title : null,
            entry: Boolean(input), value: input ? input.value : null, focused: Boolean(input) && document.activeElement === input, inputsInDom: document.querySelectorAll("input,textarea,[contenteditable=true]").length,
            fills: window.__fillCalls.slice(), errors: window.__probeErrors.slice(), activeId: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null,
          };
        };
        return true;
      });
      await wait(80);
      return { win, run };
    }
    const wc = () => current.win.webContents;
    const mouse = async (type, x, y, extra) => { wc().sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }, extra || {})); await wait(26); };
    async function drag(x1, y1, x2, y2) { await mouse("mouseMove", x1, y1); await mouse("mouseDown", x1, y1); for (let step = 1; step <= 6; step += 1) await mouse("mouseMove", x1 + (x2 - x1) * step / 6, y1 + (y2 - y1) * step / 6); await mouse("mouseUp", x2, y2); await wait(260); }
    async function center(selector) { return wc().executeJavaScript("(function(sel){const el=document.querySelector(sel);if(!el)return null;const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})(" + JSON.stringify(selector) + ")", true); }
    async function clickSelector(selector) { const p = await center(selector); if (!p) throw new Error("missing clickable " + selector); await mouse("mouseMove", p.x, p.y); await mouse("mouseDown", p.x, p.y); await mouse("mouseUp", p.x, p.y); await wait(160); }
    async function clickAt(x, y) { await mouse("mouseMove", x, y); await mouse("mouseDown", x, y); await mouse("mouseUp", x, y); await wait(40); }
    async function typeAscii(text) { for (const ch of text) { wc().sendInputEvent({ type: "char", keyCode: ch }); await wait(35); } await wait(120); }
    async function closed(win, ms) { for (let i = 0; i < ms / 25; i += 1) { if (win.isDestroyed()) return true; await wait(25); } return win.isDestroyed(); }
    const state = () => wc().executeJavaScript("window.__qsState()", true);
    const near = (a, b, tolerance = 1.5) => Math.abs(a - b) <= tolerance;

    // ---------- A. Default overlay: annotate, start typing a draft, then real-click "● 录屏". ----------
    const first = await openOverlay();
    let s = await state();
    check("default overlay is the full annotation editor with one extra record button", s.tools.join(",") === "rect,arrow,pen,text" && s.colors === 4 && s.thin && s.thick && s.undo && s.cancel && s.record && s.done, { tools: s.tools, colors: s.colors, thin: s.thin, thick: s.thick, undo: s.undo, cancel: s.cancel, record: s.record, done: s.done });
    check("toolbar shows explicit '● 录屏' (red) and '完成截图' labels, not the retired dedicated record mode", s.recordText === "● 录屏" && s.recordAria === "录屏" && /录制所选区域/.test(s.recordTitle || "") && /系统声音/.test(s.recordTitle || "") && /麦克风/.test(s.recordTitle || "") && s.recordColor === "rgb(255, 107, 97)" && Number(s.recordFontWeight) >= 600 && s.doneText === "完成截图" && s.title === "快捷截图" && /完成截图/.test(s.hint) && /录屏/.test(s.hint) && s.errors.length === 0, { recordText: s.recordText, recordTitle: s.recordTitle, recordColor: s.recordColor, recordFontWeight: s.recordFontWeight, doneText: s.doneText, title: s.title, hint: s.hint, errors: s.errors });
    check("before a region is dragged the toolbar and record button are hidden", s.barComputedDisplay === "none" && s.recordVisible === false, { barDisplay: s.barDisplay, barComputedDisplay: s.barComputedDisplay, recordVisible: s.recordVisible });
    await first.run(function () { document.getElementById("record").click(); return true; });
    await wait(160);
    check("record cannot fire before a region exists", out.records.length === 0 && out.cancels === 0 && out.commits.length === 0);
    await drag(60, 70, 460, 330);
    s = await state();
    check("real drag reveals the toolbar with a visible red record button that fits beside all annotation tools", s.barDisplay === "flex" && s.recordVisible && s.recordDisabled === false && s.barRect.left >= 0 && s.barRect.top >= 0 && s.barRect.right <= W && s.barRect.bottom <= H && s.barRect.width > 500 && s.errors.length === 0, { barRect: s.barRect, viewport: [W, H], errors: s.errors });
    await clickSelector("[data-tool=text]");
    await clickAt(145, 135);
    await wait(220);
    s = await state();
    check("T still opens a focused editor on the unified toolbar", s.entry && s.focused && s.activeId === "text-entry" && s.tools.join(",") === "rect,arrow,pen,text", { entry: s.entry, focused: s.focused, activeId: s.activeId });
    await typeAscii("draft");
    wc().insertText("草稿");
    await wait(160);
    s = await state();
    check("real typing reaches the draft before recording is chosen", s.value === "draft草稿" && s.focused && s.fills.length === 0, { value: s.value, focused: s.focused, fills: s.fills });
    await first.run(function () { window.__fillCalls = []; return true; });
    await clickSelector("#record");
    const recordedClosed = await closed(first.win, 2500);
    s = out.recordSnapshot;
    const rect = out.records[0] && out.records[0].rect;
    check("real click on '● 录屏' invokes the record IPC once and the overlay closes", out.records.length === 1 && recordedClosed, { records: out.records, closed: recordedClosed });
    check("record IPC carries the exact dragged region in capture pixels", Boolean(rect) && near(rect.x, 60) && near(rect.y, 70) && near(rect.w, 400) && near(rect.h, 260) && Object.keys(rect).sort().join(",") === "h,w,x,y", rect);
    check("choosing record never commits the screenshot, never cancels it and never paints/commits the text draft", out.commits.length === 0 && out.cancels === 0 && Boolean(s) && s.fills.length === 0 && s.entry === false && s.inputsInDom === 0 && s.recordDisabled === true && s.errors.length === 0, { commits: out.commits.length, cancels: out.cancels, snapshot: s });

    // ---------- B. Default overlay: just drag and real-click "取消". ----------
    const second = await openOverlay();
    await drag(80, 90, 480, 350);
    s = await state();
    check("second default overlay selects a region normally", s.barDisplay === "flex" && s.recordVisible && s.errors.length === 0, { barDisplay: s.barDisplay, recordVisible: s.recordVisible });
    await clickSelector("#cancel");
    const cancelledClosed = await closed(second.win, 2500);
    s = out.cancelSnapshot;
    check("real click on '取消' invokes cancel once, closes the overlay and leaves screenshots/recordings untouched", out.cancels === 1 && cancelledClosed && out.commits.length === 0 && out.records.length === 1 && Boolean(s) && s.errors.length === 0, { cancels: out.cancels, closed: cancelledClosed, commits: out.commits.length, records: out.records.length, snapshot: s });

    // ---------- C. Retired "?mode=record" URL must remain harmless: full unified editor, real cancel works. ----------
    const legacy = await openOverlay({ mode: "record" });
    s = await state();
    const legacySane = s.tools.join(",") === "rect,arrow,pen,text" && s.colors === 4 && s.thin && s.thick && s.undo && s.cancel && s.record && s.done && s.recordText === "● 录屏" && s.doneText === "完成截图" && s.title === "快捷截图" && s.errors.length === 0;
    check("legacy ?mode=record URL loads the same complete unified overlay with no missing controls or script errors", legacySane, { tools: s.tools, thin: s.thin, thick: s.thick, undo: s.undo, cancel: s.cancel, record: s.record, done: s.done, recordText: s.recordText, doneText: s.doneText, title: s.title, errors: s.errors });
    await drag(100, 100, 500, 360);
    s = await state();
    check("legacy URL overlay still drags a region and shows the record button", s.barDisplay === "flex" && s.recordVisible && s.recordDisabled === false && s.errors.length === 0, { barDisplay: s.barDisplay, recordVisible: s.recordVisible, errors: s.errors });
    await clickSelector("#cancel");
    const legacyClosed = await closed(legacy.win, 2500);
    s = out.cancelSnapshot;
    check("legacy URL overlay real-click cancel still reaches IPC and closes without errors", out.cancels === 2 && legacyClosed && out.commits.length === 0 && out.records.length === 1 && Boolean(s) && s.errors.length === 0, { cancels: out.cancels, closed: legacyClosed, commits: out.commits.length, records: out.records.length, errors: s && s.errors });

    const failed = out.checks.filter((entry) => !entry.ok);
    out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length };
    flush(failed.length ? 1 : 0);
  } catch (error) {
    out.fatal = String(error && error.stack || error);
    flush(1);
  }
});
