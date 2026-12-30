"use strict";

// Real-input + real-store regression for the overlay's recording settings chip/panel and its settings IPC.
// Uses the production quick-shot.html + quick-shot-preload.cjs and quick-record-settings.cjs store in a temp userData
// directory. Chromium sendInputEvent drives every click/Escape; a second fresh overlay proves values survive reload.

const { app, BrowserWindow, ipcMain, nativeImage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { createRecordSettingsStore, resolveRecordSettings } = require("../quick-record-settings.cjs");

const W = 900, H = 640;
const overlayFile = path.resolve(__dirname, "..", "quick-shot.html");
const preloadFile = path.resolve(__dirname, "..", "quick-shot-preload.cjs");
const tempRoot = path.join(__dirname, ".settings-tmp-" + process.pid);
fs.mkdirSync(tempRoot, { recursive: true });
app.setPath("userData", path.join(tempRoot, "userData"));
app.commandLine.appendSwitch("disable-gpu");
const storeFile = path.join(tempRoot, "userData", "quick-record-settings.json");
let store = createRecordSettingsStore(storeFile);

const out = { versions: { electron: process.versions.electron, chrome: process.versions.chrome }, checks: [], commits: 0, cancels: 0, records: [], storeLogs: [] };
let current = null;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function check(name, ok, detail) { const entry = { name, ok: Boolean(ok) }; if (detail !== undefined) entry.detail = detail; out.checks.push(entry); }
function flush(code) {
  out.finishedAt = new Date().toISOString();
  out.ok = !out.fatal && out.checks.length > 0 && out.checks.every((entry) => entry.ok);
  process.stdout.write("\nQUICK_SHOT_SETTINGS " + JSON.stringify(out) + "\n");
  setTimeout(() => { try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {} app.exit(code); }, 300);
}
process.on("uncaughtException", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
process.on("unhandledRejection", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
app.on("window-all-closed", () => {});

const probe = () => current && !current.win.isDestroyed() ? current.win.webContents.executeJavaScript("window.__qsSettingsState ? window.__qsSettingsState() : null", true).catch(() => null) : null;

app.whenReady().then(async () => {
  try {
    const pixels = Buffer.alloc(W * H * 4);
    for (let i = 0; i < pixels.length; i += 4) { pixels[i] = 40; pixels[i + 1] = 48; pixels[i + 2] = 60; pixels[i + 3] = 255; }
    const captured = nativeImage.createFromBitmap(pixels, { width: W, height: H, scaleFactor: 1 });
    const capture = { dataUrl: captured.toDataURL(), width: W, height: H };
    ipcMain.handle("quick-shot-window:init", (event) => current && event.sender === current.win.webContents ? capture : null);
    ipcMain.handle("quick-shot-window:commit", () => { out.commits += 1; return true; });
    ipcMain.handle("quick-shot-window:cancel", async (event) => { if (current && event.sender === current.win.webContents) out.cancels += 1; return true; });
    ipcMain.handle("quick-record-settings:get", (event) => current && event.sender === current.win.webContents ? resolveRecordSettings(store.get()) : null);
    ipcMain.handle("quick-record-settings:set", (event, patch) => { if (!current || event.sender !== current.win.webContents) return null; if (patch && typeof patch === "object") store.update(patch); return resolveRecordSettings(store.get()); });
    ipcMain.handle("quick-shot-window:record", async (event, rect, settings) => {
      if (!current || event.sender !== current.win.webContents) return false;
      if (settings && typeof settings === "object") store.update(settings);
      out.records.push({ rect: { x: rect && rect.x, y: rect && rect.y, w: rect && rect.w, h: rect && rect.h }, settings: settings || null });
      out.recordStore = store.get();
      out.recordStoreFile = fs.existsSync(storeFile) ? JSON.parse(fs.readFileSync(storeFile, "utf8")) : null;
      out.recordSnapshot = await probe();
      setTimeout(() => { try { if (current && !current.win.isDestroyed()) current.win.close(); } catch {} }, 0);
      return true;
    });

    async function openOverlay() {
      const win = new BrowserWindow({ show: false, width: W, height: H, useContentSize: true, frame: false, backgroundColor: "#000000", skipTaskbar: true, webPreferences: { preload: preloadFile, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
      current = { win };
      await win.loadFile(overlayFile);
      const run = (fn, ...args) => win.webContents.executeJavaScript("(" + fn.toString() + ")(" + args.map((arg) => JSON.stringify(arg)).join(",") + ")", true);
      let ready = false;
      for (let attempt = 0; attempt < 120 && !ready; attempt += 1) {
        ready = await run(function () { const canvas = document.getElementById("screen"); const settings = document.getElementById("record-settings"); return Boolean(canvas && canvas.width === innerWidth && canvas.height === innerHeight && settings && !settings.hidden); }).catch(() => false);
        if (!ready) await wait(75);
      }
      if (!ready) throw new Error("overlay settings chip never became ready");
      await run(function () {
        window.__settingsErrors = [];
        window.addEventListener("error", (event) => window.__settingsErrors.push(String(event.message)));
        window.addEventListener("unhandledrejection", (event) => window.__settingsErrors.push(String(event.reason)));
        window.__settingsPaints = [];
        const proto = CanvasRenderingContext2D.prototype;
        if (!proto.__qsSettingsOriginalFillText) { const original = proto.fillText; Object.defineProperty(proto, "__qsSettingsOriginalFillText", { value: original }); proto.fillText = function (text, x, y) { window.__settingsPaints.push({ text: String(text), x, y }); return original.apply(this, arguments); }; }
        window.__qsSettingsState = function () {
          const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
          const button = document.getElementById("record-settings"), panel = document.getElementById("record-settings-panel"), record = document.getElementById("record");
          const options = {};
          for (const option of panel.querySelectorAll("[data-setting] button")) { const key = option.parentElement.dataset.setting; (options[key] || (options[key] = {}))[option.dataset.value] = { on: option.classList.contains("on"), pressed: option.getAttribute("aria-pressed"), checked: option.getAttribute("aria-checked") }; }
          const labelOf = (el) => { if (!el) return null; const id = el.getAttribute("aria-labelledby"); const label = id ? document.getElementById(id) : null; return label ? label.textContent.trim() : null; };
          const group = panel.querySelector('.rs-group[role="group"]');
          const fps = panel.querySelector('[data-setting="fps"]');
          const summarize = (el) => ({ setting: el ? el.dataset.setting || null : null, label: labelOf(el), values: el ? [...el.querySelectorAll("button[data-value]")].map((option) => option.dataset.value) : [], labels: el ? [...el.querySelectorAll("button[data-value]")].map((option) => option.textContent.trim()) : [], roles: el ? [...el.querySelectorAll("button[data-value]")].map((option) => option.getAttribute("role")) : [] });
          const panelRect = panel.getBoundingClientRect();
          const grouping = {
            parentRole: group ? group.getAttribute("role") : null,
            parentLabel: labelOf(group),
            subgroups: group ? [...group.querySelectorAll('[role="radiogroup"]')].map(summarize) : [],
            fps: summarize(fps),
            parentContainsFps: Boolean(group && fps && group.contains(fps)),
            fpsIsNextAfterGroup: Boolean(group && fps && group.nextElementSibling === fps.closest(".rs-row")),
            panelOverflow: panel.scrollWidth > panel.clientWidth + 1 || panel.scrollHeight > panel.clientHeight + 1,
            optionsInsidePanel: [...panel.querySelectorAll("button[data-value]")].every((option) => { const r = option.getBoundingClientRect(); return r.left >= panelRect.left - 0.5 && r.right <= panelRect.right + 0.5 && r.top >= panelRect.top - 0.5 && r.bottom <= panelRect.bottom + 0.5; }),
          };
          return { label: document.getElementById("record-settings-label").textContent, buttonHidden: button.hidden, buttonRect: rect(button), expanded: button.getAttribute("aria-expanded"), panelHidden: panel.hidden, panelRect: rect(panel), options, grouping, recordText: record.textContent, recordVisible: record.getClientRects().length > 0, barDisplay: document.getElementById("bar").style.display, barRect: rect(document.getElementById("bar")), errors: window.__settingsErrors.slice(), paints: window.__settingsPaints.slice(), title: button.title };
        };
        return true;
      });
      await wait(80);
      return { win, run };
    }
    const wc = () => current.win.webContents;
    const mouse = async (type, x, y) => { wc().sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }); await wait(28); };
    async function clickSelector(selector) {
      const p = await wc().executeJavaScript("(function(sel){const el=document.querySelector(sel);if(!el)return null;const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,hidden:!!el.hidden,disabled:!!el.disabled};})(" + JSON.stringify(selector) + ")", true);
      if (!p || p.hidden || p.disabled) throw new Error("not clickable: " + selector + " " + JSON.stringify(p));
      await mouse("mouseMove", p.x, p.y); await mouse("mouseDown", p.x, p.y); await mouse("mouseUp", p.x, p.y); await wait(140);
    }
    async function drag(x1, y1, x2, y2) { await mouse("mouseMove", x1, y1); await mouse("mouseDown", x1, y1); for (let step = 1; step <= 6; step += 1) await mouse("mouseMove", x1 + (x2 - x1) * step / 6, y1 + (y2 - y1) * step / 6); await mouse("mouseUp", x2, y2); await wait(240); }
    async function pressEscape() { wc().sendInputEvent({ type: "keyDown", keyCode: "Escape" }); await wait(40); wc().sendInputEvent({ type: "keyUp", keyCode: "Escape" }); await wait(160); }
    async function closed(win) { for (let i = 0; i < 80; i += 1) { if (win.isDestroyed()) return true; await wait(25); } return win.isDestroyed(); }
    const state = () => probe();

    // 1. Fresh install: persisted defaults appear as the chip summary, toolbar hidden until a region is dragged.
    let first = await openOverlay();
    let s = await state();
    check("settings chip loads persisted defaults (Original · 30fps · Standard) without errors", s.label === "原始 · 30fps · 标准" && s.buttonHidden === false && s.expanded === "false" && s.panelHidden === true && s.recordText === "● 录屏" && s.errors.length === 0 && !fs.existsSync(storeFile), { label: s.label, buttonHidden: s.buttonHidden, errors: s.errors, fileExists: fs.existsSync(storeFile) });
    await drag(60, 70, 460, 330);
    s = await state();
    check("real drag reveals the toolbar including the recording settings chip inside the viewport", s.barDisplay === "flex" && s.recordVisible && s.buttonRect && s.buttonRect.width > 80 && s.barRect.left >= 0 && s.barRect.right <= W && s.barRect.bottom <= H && s.errors.length === 0, { barRect: s.barRect, buttonRect: s.buttonRect, errors: s.errors });
    await clickSelector("#record-settings");
    s = await state();
    check("real click opens the inline settings panel above the toolbar with all options and defaults selected", s.expanded === "true" && s.panelHidden === false && s.panelRect.left >= 0 && s.panelRect.top >= 0 && s.panelRect.right <= W && s.panelRect.bottom <= H && s.options.resolution.original.on && s.options.resolution["1080p"].on === false && s.options.fps["30"].on && s.options.quality.standard.on && s.errors.length === 0, { panelRect: s.panelRect, options: s.options, errors: s.errors });
    const grouping = s.grouping;
    check("inline panel groups Resolution cap and Encoding quality under Quality, keeps frame rate outside, lists resolution caps in ascending order and fits the panel", grouping && grouping.parentRole === "group" && grouping.parentLabel === "画质" && grouping.subgroups.length === 2 && grouping.subgroups[0].setting === "resolution" && grouping.subgroups[0].label === "分辨率上限" && grouping.subgroups[0].values.join(",") === "original,720p,1080p,1440p,2160p,4320p" && grouping.subgroups[0].labels.join(",") === "原始,720p,1080P,2K,4K,8K*" && grouping.subgroups[0].roles.every((role) => role === "radio") && grouping.subgroups[1].setting === "quality" && grouping.subgroups[1].label === "编码质量" && grouping.subgroups[1].values.join(",") === "standard,high,small" && grouping.subgroups[1].labels.join(",") === "标准,高清,小文件" && grouping.subgroups[1].roles.every((role) => role === "radio") && grouping.fps.setting === "fps" && grouping.fps.label === "帧率" && grouping.fps.values.join(",") === "30,60" && grouping.parentContainsFps === false && grouping.fpsIsNextAfterGroup === true && grouping.panelOverflow === false && grouping.optionsInsidePanel === true, grouping);

    // 2. Real mouse changes each field; each save goes through IPC to the JSON store and updates chip/optimistic then resolved state.
    await clickSelector('[data-setting="resolution"] button[data-value="1080p"]');
    s = await state();
    const afterResolution = { ...s };
    await clickSelector('[data-setting="fps"] button[data-value="60"]');
    s = await state();
    const afterFps = { ...s };
    await clickSelector('[data-setting="quality"] button[data-value="high"]');
    await wait(180);
    s = await state();
    const disk = fs.existsSync(storeFile) ? JSON.parse(fs.readFileSync(storeFile, "utf8")) : null;
    out.steps = { afterResolution: afterResolution.label, afterFps: afterFps.label, afterQuality: s.label, disk };
    check("real clicks persist resolution 1080p, frame rate 60fps and High quality through IPC", afterResolution.label === "1080p · 30fps · 标准" && afterFps.label === "1080p · 60fps · 标准" && s.label === "1080p · 60fps · 高清" && afterResolution.options.resolution["1080p"].on && afterResolution.options.resolution["1080p"].pressed === "true" && afterResolution.options.resolution["1080p"].checked === "true" && afterFps.options.fps["60"].on && s.options.quality.high.on && s.options.quality.high.pressed === "true" && s.options.quality.high.checked === "true" && s.options.quality.standard.on === false, { afterResolution: afterResolution.label, afterFps: afterFps.label, afterQuality: s.label });
    check("the userData JSON file holds exactly the validated settings and no temp file", disk && disk.resolution === "1080p" && disk.fps === 60 && disk.quality === "high" && Object.keys(disk).length === 3 && fs.readdirSync(path.dirname(storeFile)).filter((name) => name.includes("quick-record-settings")).join(",") === "quick-record-settings.json", { disk, userDataFiles: fs.readdirSync(path.dirname(storeFile)) });
    const invalid = await wc().executeJavaScript("window.quickShotNative.setRecordSettings({resolution:'9000p',fps:24,quality:'ultra'})", true);
    check("invalid values sent over IPC are rejected and cannot corrupt the saved profile", invalid && invalid.resolution === "1080p" && invalid.fps === 60 && invalid.quality === "high" && JSON.parse(fs.readFileSync(storeFile, "utf8")).resolution === "1080p", { invalid });
    check("changing recording settings paints no canvas text and raises no script error", s.paints.length === 0 && s.errors.length === 0, { paints: s.paints, errors: s.errors });

    // 3. Escape closes only the panel (not the overlay/cancel); reopening then clicking ● 录屏 sends the current settings.
    await pressEscape();
    s = await state();
    check("real Escape while the panel is open closes only the panel, not the screenshot overlay", s.panelHidden === true && s.expanded === "false" && out.cancels === 0 && current.win.isDestroyed() === false && s.errors.length === 0, { panelHidden: s.panelHidden, expanded: s.expanded, cancels: out.cancels, errors: s.errors });
    await clickSelector("#record");
    const firstClosed = await closed(first.win);
    s = out.recordSnapshot;
    check("real click on ● 录屏 sends rect plus the current settings snapshot, mirrors it to disk and closes the overlay", firstClosed && out.records.length === 1 && out.records[0].settings && out.records[0].settings.resolution === "1080p" && out.records[0].settings.fps === 60 && out.records[0].settings.quality === "high" && out.records[0].rect.w === 400 && out.records[0].rect.h === 260 && out.recordStoreFile && out.recordStoreFile.fps === 60 && out.recordStoreFile.quality === "high", { closed: firstClosed, records: out.records, store: out.recordStoreFile });
    check("record click neither committed a screenshot nor wrote any painted annotation", out.commits === 0 && out.cancels === 0 && s && s.paints.length === 0 && s.errors.length === 0, { commits: out.commits, cancels: out.cancels, snapshot: s });

    // 4. Simulated restart: new store instance from JSON + fresh overlay renderer show the persisted profile.
    store = createRecordSettingsStore(storeFile, { log: (line) => out.storeLogs.push(line) });
    const second = await openOverlay();
    await drag(80, 90, 480, 350);
    s = await state();
    check("a fresh app session reloads the persisted profile into the overlay chip and panel", s.label === "1080p · 60fps · 高清" && s.options.resolution["1080p"].on && s.options.fps["60"].on && s.options.quality.high.on && s.errors.length === 0, { label: s.label, options: s.options, storeLogs: out.storeLogs });
    await clickSelector("#record-settings");
    s = await state();
    check("reopened session panel reflects persisted choices", s.panelHidden === false && s.options.resolution["1080p"].pressed === "true" && s.options.fps["60"].pressed === "true" && s.options.quality.high.pressed === "true", { options: s.options });
    await clickSelector('[data-setting="resolution"] button[data-value="4320p"]');
    await wait(180);
    s = await state();
    const eightK = { label: s.label, on: s.options.resolution["4320p"].on && s.options.resolution["4320p"].pressed === "true", disk: JSON.parse(fs.readFileSync(storeFile, "utf8")), errors: s.errors.slice() };
    await clickSelector('[data-setting="resolution"] button[data-value="2160p"]');
    await wait(180);
    s = await state();
    const fourK = { label: s.label, on: s.options.resolution["2160p"].on && s.options.resolution["2160p"].pressed === "true", disk: JSON.parse(fs.readFileSync(storeFile, "utf8")), errors: s.errors.slice() };
    out.highResolution = { eightK, fourK };
    check("real clicks on 8K (experimental) and 4K update the chip optimistically and persist internal ids 4320p/2160p", eightK.label === "8K · 60fps · 高清" && eightK.on && eightK.disk.resolution === "4320p" && eightK.errors.length === 0 && fourK.label === "4K · 60fps · 高清" && fourK.on && fourK.disk.resolution === "2160p" && fourK.errors.length === 0, out.highResolution);
    if (!second.win.isDestroyed()) second.win.close();
    await wait(120);
    const failed = out.checks.filter((entry) => !entry.ok);
    out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length };
    flush(failed.length ? 1 : 0);
  } catch (error) {
    out.fatal = String(error && error.stack || error);
    flush(1);
  }
});
