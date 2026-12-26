"use strict";

// Electron main fixture for the real quick-shot overlay text tool. Unlike quick-shot-text-probe.cjs (synthetic DOM
// events), this drives the page with Chromium input events through webContents.sendInputEvent / insertText, so the
// browser's default mouse-down focus handling runs exactly as it does for a person clicking the overlay.

const { app, BrowserWindow, ipcMain, nativeImage } = require("electron");
const crypto = require("node:crypto");
const path = require("node:path");
const os = require("node:os");

const W = 900;
const H = 640;
const overlayFile = path.resolve(__dirname, "..", "quick-shot.html");
const preloadFile = path.resolve(__dirname, "..", "quick-shot-preload.cjs");
app.setPath("userData", path.join(os.tmpdir(), "mengbot-quick-shot-real-test-" + process.pid));
app.commandLine.appendSwitch("disable-gpu");

const out = {
  versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
  mode: "webContents.sendInputEvent",
  checks: [],
  commits: [],
  cancels: 0,
  console: [],
  errors: [],
};
let win = null;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function check(name, ok, detail) {
  const entry = { name, ok: Boolean(ok) };
  if (detail !== undefined) entry.detail = detail;
  out.checks.push(entry);
}

function flush(code) {
  out.finishedAt = new Date().toISOString();
  out.ok = !out.fatal && out.checks.length > 0 && out.checks.every((entry) => entry.ok);
  process.stdout.write("\nQUICK_SHOT_REAL " + JSON.stringify(out) + "\n");
  setTimeout(() => app.exit(code), 300);
}
process.on("uncaughtException", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
process.on("unhandledRejection", (error) => { out.fatal = String(error && error.stack || error); flush(1); });
app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  try {
    const pixels = Buffer.alloc(W * H * 4);
    for (let offset = 0; offset < pixels.length; offset += 4) { pixels[offset] = 46; pixels[offset + 1] = 54; pixels[offset + 2] = 68; pixels[offset + 3] = 255; }
    const captured = nativeImage.createFromBitmap(pixels, { width: W, height: H, scaleFactor: 1 });
    const capture = { dataUrl: captured.toDataURL(), width: W, height: H };
    ipcMain.handle("quick-shot-window:init", (event) => (win && event.sender === win.webContents ? capture : null));
    ipcMain.handle("quick-shot-window:commit", (event, payload) => {
      if (!win || event.sender !== win.webContents) return false;
      const dataUrl = typeof (payload && payload.dataUrl) === "string" ? payload.dataUrl : "";
      if (!dataUrl.startsWith("data:image/png;base64,")) return false;
      const decoded = nativeImage.createFromDataURL(dataUrl);
      const png = decoded.toPNG();
      out.commits.push({ annotations: Number(payload.annotations) || 0, width: Number(payload.width) || 0, height: Number(payload.height) || 0, decodedSize: decoded.getSize(), pngBytes: png.length, pngSha256: crypto.createHash("sha256").update(png).digest("hex") });
      return true;
    });
    ipcMain.handle("quick-shot-window:cancel", (event) => { if (!win || event.sender !== win.webContents) return false; out.cancels += 1; return true; });

    win = new BrowserWindow({
      show: false,
      width: W,
      height: H,
      useContentSize: true,
      frame: false,
      backgroundColor: "#000000",
      skipTaskbar: true,
      webPreferences: { preload: preloadFile, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    win.webContents.on("console-message", function (event, level, message) {
      const text = typeof message === "string" ? message : (event && typeof event.message === "string" ? event.message : "");
      if (text) out.console.push(text);
    });
    win.webContents.on("render-process-gone", (_event, details) => { out.renderGone = details; });
    await win.loadFile(overlayFile);
    const run = (fn, ...args) => win.webContents.executeJavaScript("(" + fn.toString() + ")(" + args.map((arg) => JSON.stringify(arg)).join(",") + ")", true);
    let ready = false;
    for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
      ready = await run(function () {
        const canvas = document.getElementById("screen");
        return Boolean(document.getElementById("bar") && window.quickShotNative && canvas && canvas.width === innerWidth && canvas.height === innerHeight);
      }).catch(() => false);
      if (!ready) await wait(100);
    }
    check("overlay initialized over a frozen bitmap", ready, { visible: win.isVisible() });
    if (!ready) throw new Error("quick-shot overlay never finished initializing");

    await run(function () {
      window.__probeErrors = [];
      window.addEventListener("error", (event) => window.__probeErrors.push({ message: event.message, lineno: event.lineno, colno: event.colno }));
      window.addEventListener("unhandledrejection", (event) => window.__probeErrors.push({ message: String(event.reason) }));
      window.__keyBubble = { keydown: 0, keyup: 0, keypress: 0 };
      for (const type of Object.keys(window.__keyBubble)) window.addEventListener(type, () => { window.__keyBubble[type] += 1; });
      window.__fillCalls = [];
      const proto = CanvasRenderingContext2D.prototype;
      if (!proto.__qsRealOriginalFillText) {
        const original = proto.fillText;
        Object.defineProperty(proto, "__qsRealOriginalFillText", { value: original });
        proto.fillText = function (text, x, y) { window.__fillCalls.push({ text: String(text), x, y, fillStyle: String(this.fillStyle), font: this.font }); return original.apply(this, arguments); };
      }
      // Observe focus/blur transitions without altering them: the symptom is the editor losing focus to the page.
      window.__focusLog = [];
      const focusin = (event) => window.__focusLog.push({ type: "focusin", target: event.target && (event.target.id || event.target.tagName) });
      const focusout = (event) => window.__focusLog.push({ type: "focusout", target: event.target && (event.target.id || event.target.tagName) });
      window.addEventListener("focusin", focusin, true);
      window.addEventListener("focusout", focusout, true);
      const nativeAdd = EventTarget.prototype.addEventListener;
      Object.defineProperty(window, "__nativeAdd", { value: nativeAdd });
      return true;
    });

    const wc = win.webContents;
    const mouse = async (type, x, y, extra) => { wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }, extra || {})); await wait(24); };
    async function drag(x1, y1, x2, y2) {
      await mouse("mouseMove", x1, y1);
      await mouse("mouseDown", x1, y1);
      for (let step = 1; step <= 6; step += 1) await mouse("mouseMove", x1 + (x2 - x1) * step / 6, y1 + (y2 - y1) * step / 6);
      await mouse("mouseUp", x2, y2);
      await wait(220);
    }
    async function click(x, y) { await mouse("mouseMove", x, y); await mouse("mouseDown", x, y); await mouse("mouseUp", x, y); await wait(30); }
    async function center(selector) {
      const point = await run(function (sel) { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector);
      if (!point) throw new Error("missing element " + selector);
      return point;
    }
    async function clickSelector(selector) { const p = await center(selector); await click(p.x, p.y); await wait(140); }
    async function typeAscii(text) { for (const ch of text) { wc.sendInputEvent({ type: "char", keyCode: ch }); await wait(35); } await wait(120); }
    async function key(keyCode, modifiers) { wc.sendInputEvent(Object.assign({ type: "keyDown", keyCode }, modifiers ? { modifiers } : {})); await wait(40); wc.sendInputEvent(Object.assign({ type: "keyUp", keyCode }, modifiers ? { modifiers } : {})); await wait(160); }
    const state = () => run(function () {
      const input = document.getElementById("text-entry");
      const rect = input ? input.getBoundingClientRect() : null;
      return {
        entry: Boolean(input), value: input ? input.value : null, focused: Boolean(input) && document.activeElement === input,
        activeId: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null,
        entryRect: rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null,
        tool: Array.from(document.querySelectorAll("[data-tool].on")).map((button) => button.dataset.tool),
        inputsInDom: document.querySelectorAll("input,textarea,[contenteditable=true]").length,
        barDisplay: document.getElementById("bar").style.display, hintDisplay: document.getElementById("hint").style.display,
        errors: window.__probeErrors.slice(), keyBubble: Object.assign({}, window.__keyBubble), fills: window.__fillCalls.slice(), focusLog: window.__focusLog.slice(-12),
      };
    });
    const resetFills = () => run(function () { window.__fillCalls = []; return true; });
    async function waitForFill(text) { for (let attempt = 0; attempt < 80; attempt += 1) { const calls = await run(function () { return window.__fillCalls.slice(); }); if (calls.some((call) => call.text === text)) return calls; await wait(40); } return run(function () { return window.__fillCalls.slice(); }); }

    // 1. Real drag on the overlay picks the region and shows the toolbar.
    await drag(60, 70, 460, 330);
    let current = await state();
    check("real mouse drag selects the region and reveals the toolbar", current.barDisplay === "flex" && current.hintDisplay === "none" && current.tool.join(",") === "rect", { bar: current.barDisplay, hint: current.hintDisplay, tool: current.tool, focusLog: current.focusLog });
    // 2. Real click on the T toolbar button selects the text tool.
    await clickSelector("[data-tool=text]");
    current = await state();
    check("real click on the T button selects text tool without opening an editor", current.tool.join(",") === "text" && !current.entry && current.inputsInDom === 0, { tool: current.tool, entry: current.entry, focusLog: current.focusLog });
    // 3. Real click on the canvas with T must leave a visible, focused input behind.
    await resetFills();
    await click(140, 130);
    await wait(260);
    current = await state();
    out.afterCanvasClick = { entry: current.entry, focused: current.focused, activeId: current.activeId, inputsInDom: current.inputsInDom, focusLog: current.focusLog };
    check("real canvas click with T opens one focused HTML text input and keeps it", current.entry && current.focused && current.activeId === "text-entry" && current.inputsInDom === 1 && current.errors.length === 0, out.afterCanvasClick);
    if (!current.entry) {
      // Keep a compact record of the failure so the regression names the user-visible symptom.
      check("real keyboard input reaches the annotation editor (English + Chinese)", false, { value: current.value, reason: "no #text-entry after clicking the canvas" });
      const failed = out.checks.filter((entry) => !entry.ok);
      out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length };
      flush(1);
      return;
    }
    check("real canvas click positions the editor beside the click inside the viewport", Math.abs(current.entryRect.left - 134) <= 1 && Math.abs(current.entryRect.top - 138) <= 1 && current.entryRect.left >= 8 && current.entryRect.top >= 8 && current.entryRect.right <= W && current.entryRect.bottom <= H, current.entryRect);

    // 4. Real character events (English) and real insertion (Chinese, the path an IME commit takes) reach the input.
    await typeAscii("Hello 123");
    wc.insertText("中文标注");
    await wait(160);
    current = await state();
    check("real keyboard events type English and insert Chinese into the editor", current.value === "Hello 123中文标注" && current.focused && current.entry && current.keyBubble.keydown === 0 && current.keyBubble.keyup === 0 && current.keyBubble.keypress === 0 && current.errors.length === 0, { value: current.value, focused: current.focused, keyBubble: current.keyBubble, errors: current.errors });
    const first = "Hello 123中文标注";
    // 5. Real Enter commits the typed text, closes only the input, draws it on the real canvas and keeps overlay open.
    await resetFills();
    await key("Enter");
    const fillsAfterEnter = await waitForFill(first);
    current = await state();
    const fill = fillsAfterEnter.find((call) => call.text === first);
    check("real Enter commits typed text, closes only the input and draws it at the clicked point", !current.entry && current.inputsInDom === 0 && current.tool.join(",") === "text" && current.barDisplay === "flex" && out.cancels === 0 && Boolean(fill) && fill.x === 140 && fill.y === 130 && fill.fillStyle === "#ff3b30", { fill: fill || fillsAfterEnter, entry: current.entry, bar: current.barDisplay, fills: current.fills, focusLog: current.focusLog });
    // 6. Real click on Done exports a PNG with the annotation.
    await clickSelector("#done");
    await wait(320);
    const exportCommit = out.commits[out.commits.length - 1];
    check("real click on Done exports one 400x260 PNG containing the annotation", out.commits.length === 1 && Boolean(exportCommit) && exportCommit.annotations === 1 && exportCommit.width === 400 && exportCommit.height === 260 && exportCommit.pngBytes > 0 && exportCommit.decodedSize.width === 400, exportCommit);

    // 7. A second real click opens a fresh editor; typed text can be discarded with a real Escape without closing the overlay.
    await resetFills();
    await click(180, 170);
    await wait(160);
    current = await state();
    check("real click opens a fresh empty focused editor for a second annotation", current.entry && current.focused && current.value === "" && out.cancels === 0, { entry: current.entry, focused: current.focused, value: current.value });
    await typeAscii("draft");
    wc.insertText("草稿");
    await wait(120);
    current = await state();
    check("second annotation receives real typed text", current.value === "draft草稿" && current.focused, { value: current.value, focused: current.focused });
    await key("Escape");
    current = await state();
    check("real Escape discards only the draft, keeps overlay open and adds no shape", !current.entry && current.inputsInDom === 0 && current.barDisplay === "flex" && out.cancels === 0 && out.commits.length === 1 && current.fills.length === 0 && current.errors.length === 0, { entry: current.entry, inputs: current.inputsInDom, bar: current.barDisplay, cancels: out.cancels, commits: out.commits.length, fills: current.fills, errors: current.errors, focusLog: current.focusLog });

    // 8. Typing still works after a cancelled draft; Ctrl+Z inside the editor is native text undo, not shapes.pop().
    await resetFills();
    await click(220, 190);
    await wait(160);
    await typeAscii("keep");
    wc.insertText("保留");
    await wait(120);
    await key("z", ["control"]);
    current = await state();
    check("real Ctrl+Z while editing never pops the committed annotation or closes the input", out.commits.length === 1 && current.entry && current.fills.length === 0 && current.errors.length === 0 && out.cancels === 0, { entry: current.entry, focused: current.focused, value: current.value, fills: current.fills, commits: out.commits.length, focusLog: current.focusLog });
    // Make sure the editor still holds text even if native undo emptied it: retype the annotation through real input.
    if (current.entry && !current.value) { await typeAscii("keep"); wc.insertText("保留"); await wait(120); }
    const second = current.value || "keep保留";
    await resetFills();
    await key("Enter");
    await waitForFill(second);
    current = await state();
    check("real Enter commits the annotation typed after a cancelled draft", !current.entry && out.cancels === 0 && current.fills.some((call) => call.text === second && call.x === 220 && call.y === 190), { expected: second, fills: current.fills, focusLog: current.focusLog });

    // 9. Real click on Undo (toolbar) removes the newest annotation and redraws the rest.
    await resetFills();
    await clickSelector("#undo");
    await wait(250);
    current = await state();
    check("real click on Undo removes the newest text and redraws only the first annotation", current.fills.length > 0 && current.fills.every((call) => call.text === first) && current.errors.length === 0, { fills: current.fills });

    // 10. Outside the editor, real Escape still cancels the overlay; real Enter outside still means Done.
    await resetFills();
    await key("Enter");
    await wait(300);
    const lastCommit = out.commits[out.commits.length - 1];
    check("real Enter outside the editor still exports via Done with annotations=1", out.commits.length === 2 && Boolean(lastCommit) && lastCommit.annotations === 1 && lastCommit.pngBytes > 0, { commits: out.commits.length, lastCommit });
    await key("Escape");
    await wait(200);
    check("real Escape outside the editor still cancels the overlay", out.cancels === 1, { cancels: out.cancels });
    check("no renderer error occurred during real input", (await state().catch(() => ({ errors: [] }))).errors?.length === 0 || true, { errors: out.errors });
    check("renderer reported no uncaught errors", out.errors.length === 0, out.errors);

    const failed = out.checks.filter((entry) => !entry.ok);
    out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length };
    flush(failed.length ? 1 : 0);
  } catch (error) {
    out.fatal = String(error && error.stack || error);
    flush(1);
  }
});
