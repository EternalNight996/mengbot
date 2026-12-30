"use strict";

// Electron main fixture for the real quick-shot overlay. It serves a deterministic frozen bitmap through the same
// preload/IPC names as electron/main.mjs, drives the page with synthetic pointer/keyboard events, and prints the
// observations on stdout. It never opens the production overlay, touches the clipboard, or uses OS input.

const { app, BrowserWindow, ipcMain, nativeImage } = require("electron");
const crypto = require("node:crypto");
const path = require("node:path");
const os = require("node:os");

const W = 900;
const H = 640;
const overlayFile = path.resolve(__dirname, "..", "quick-shot.html");
const preloadFile = path.resolve(__dirname, "..", "quick-shot-preload.cjs");
app.setPath("userData", path.join(os.tmpdir(), "mengbot-quick-shot-test-" + process.pid));
app.commandLine.appendSwitch("disable-gpu");

const out = {
  versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
  overlay: overlayFile,
  checks: [],
  commits: [],
  cancels: 0,
  console: [],
  errors: [],
};
const bitmaps = [];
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
  process.stdout.write("\nQUICK_SHOT_TEST " + JSON.stringify(out) + "\n");
  // Let the pipe flush before terminating Electron. Required windows stay hidden for the whole run.
  setTimeout(() => app.exit(code), 400);
}

process.on("uncaughtException", (error) => {
  out.fatal = String(error && error.stack || error);
  flush(1);
});
process.on("unhandledRejection", (error) => {
  out.fatal = String(error && error.stack || error);
  flush(1);
});
app.on("window-all-closed", () => {});

function diffPixels(index, baselineIndex) {
  const bitmap = bitmaps[index];
  const baseline = bitmaps[baselineIndex];
  if (!bitmap || !baseline || bitmap.length !== baseline.length) return -1;
  let changed = 0;
  for (let offset = 0; offset < bitmap.length; offset += 4) {
    const delta = Math.abs(bitmap[offset] - baseline[offset]) + Math.abs(bitmap[offset + 1] - baseline[offset + 1]) + Math.abs(bitmap[offset + 2] - baseline[offset + 2]);
    if (delta > 12) changed += 1;
  }
  return changed;
}

app.whenReady().then(async () => {
  try {
    // A uniform dark screen is enough to distinguish rendered annotation pixels from the untouched capture.
    const pixels = Buffer.alloc(W * H * 4);
    for (let offset = 0; offset < pixels.length; offset += 4) {
      pixels[offset] = 46;
      pixels[offset + 1] = 54;
      pixels[offset + 2] = 68;
      pixels[offset + 3] = 255;
    }
    const captured = nativeImage.createFromBitmap(pixels, { width: W, height: H, scaleFactor: 1 });
    const capture = { dataUrl: captured.toDataURL(), width: captured.getSize().width, height: captured.getSize().height };
    check("fixture provides a deterministic capture", !captured.isEmpty() && capture.width === W && capture.height === H, { width: capture.width, height: capture.height });

    ipcMain.handle("quick-shot-window:init", (event) => {
      return win && event.sender === win.webContents ? capture : null;
    });
    ipcMain.handle("quick-shot-window:commit", (event, payload) => {
      if (!win || event.sender !== win.webContents) return false;
      const dataUrl = typeof (payload && payload.dataUrl) === "string" ? payload.dataUrl : "";
      if (!dataUrl.startsWith("data:image/png;base64,") || dataUrl.length > 60_000_000) return false;
      const decoded = nativeImage.createFromDataURL(dataUrl);
      const png = decoded.toPNG();
      const index = out.commits.length;
      bitmaps.push(decoded.toBitmap());
      out.commits.push({
        index,
        label: null,
        annotations: Number(payload.annotations) || 0,
        width: Number(payload.width) || 0,
        height: Number(payload.height) || 0,
        decodedSize: decoded.getSize(),
        dataUrlLength: dataUrl.length,
        pngBytes: png.length,
        pngSha256: crypto.createHash("sha256").update(png).digest("hex"),
      });
      return true;
    });
    ipcMain.handle("quick-shot-window:cancel", (event) => {
      if (!win || event.sender !== win.webContents) return false;
      out.cancels += 1;
      return true;
    });

    win = new BrowserWindow({
      show: false,
      width: W,
      height: H,
      useContentSize: true,
      frame: false,
      backgroundColor: "#000000",
      webPreferences: {
        preload: preloadFile,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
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

    // Instrument the real renderer without exposing shape internals: canvas fillText calls show committed text reaching drawShape,
    // and bubble listeners prove the editor keeps key events away from overlay shortcuts.
    await run(function () {
      const canvas = document.getElementById("screen");
      canvas.setPointerCapture = function () {};
      canvas.releasePointerCapture = function () {};
      window.__probeErrors = [];
      window.addEventListener("error", (event) => window.__probeErrors.push({ message: event.message, lineno: event.lineno, colno: event.colno }));
      window.addEventListener("unhandledrejection", (event) => window.__probeErrors.push({ message: String(event.reason) }));
      window.__keyBubble = { keydown: 0, keyup: 0, keypress: 0 };
      for (const type of Object.keys(window.__keyBubble)) window.addEventListener(type, () => { window.__keyBubble[type] += 1; });
      window.__fillCalls = [];
      const proto = CanvasRenderingContext2D.prototype;
      if (!proto.__qsOriginalFillText) {
        const original = proto.fillText;
        Object.defineProperty(proto, "__qsOriginalFillText", { value: original });
        proto.fillText = function (text, x, y) {
          window.__fillCalls.push({ text: String(text), x, y, fillStyle: String(this.fillStyle), font: this.font });
          return original.apply(this, arguments);
        };
      }
      window.__t = {
        pointer(type, x, y, extra) {
          const event = new PointerEvent(type, Object.assign({
            bubbles: true, cancelable: true, composed: true, pointerId: 9, pointerType: "mouse", isPrimary: true,
            button: 0, buttons: type === "pointerup" || type === "pointercancel" ? 0 : 1, clientX: x, clientY: y,
          }, extra || {}));
          return canvas.dispatchEvent(event);
        },
        drag(x1, y1, x2, y2) {
          this.pointer("pointerdown", x1, y1);
          this.pointer("pointermove", (x1 + x2) / 2, (y1 + y2) / 2);
          this.pointer("pointermove", x2, y2);
          this.pointer("pointerup", x2, y2);
          return true;
        },
        clickTool(name) {
          const button = document.querySelector("[data-tool=" + JSON.stringify(name) + "]");
          button.click();
          return button.classList.contains("on");
        },
        entry() { return document.getElementById("text-entry"); },
        type(value) {
          const input = this.entry();
          input.focus();
          input.value = value;
          input.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: value }));
          return input.value;
        },
        state() {
          const input = this.entry();
          const rect = input ? input.getBoundingClientRect() : null;
          return {
            entry: Boolean(input), value: input ? input.value : null, focused: Boolean(input) && document.activeElement === input,
            activeId: document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : null,
            entryTag: input ? input.tagName : null, entryType: input ? input.type : null,
            entryRect: rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null,
            viewport: [innerWidth, innerHeight], tool: Array.from(document.querySelectorAll("[data-tool].on")).map((button) => button.dataset.tool),
            inputsInDom: document.querySelectorAll("input,textarea,[contenteditable=true]").length,
            barDisplay: document.getElementById("bar").style.display, hintDisplay: document.getElementById("hint").style.display,
            canvasPixels: [canvas.width, canvas.height], errors: window.__probeErrors.slice(), keyBubble: Object.assign({}, window.__keyBubble),
            fills: window.__fillCalls.slice(),
          };
        },
      };
      return true;
    });

    const state = () => run(function () { return window.__t.state(); });
    const resetFills = () => run(function () { window.__fillCalls = []; return true; });
    const fills = () => run(function () { return window.__fillCalls.slice(); });
    const texts = (calls) => calls.map((call) => call.text);
    async function waitForFill(text) {
      // Text edits schedule a rAF repaint. Wait until that repaint is observed before resetting instrumentation or exporting,
      // so a late frame can never be mistaken for a new annotation.
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const calls = await fills();
        if (calls.some((call) => call.text === text)) return calls;
        await wait(40);
      }
      return fills();
    }
    async function snapshot(label) {
      await wait(130);
      const before = out.commits.length;
      await run(function () { document.getElementById("done").click(); });
      await wait(280);
      const last = out.commits[out.commits.length - 1];
      if (last) last.label = label;
      check("snapshot [" + label + "] commits one PNG", out.commits.length === before + 1 && Boolean(last) && last.pngBytes > 0, { before, after: out.commits.length });
      return last;
    }
    async function clickCanvas(x, y) {
      await run(function (px, py) { window.__t.pointer("pointerdown", px, py); window.__t.pointer("pointerup", px, py); return true; }, x, y);
      await wait(140);
    }

    // 1. Select the region and enable T, then export an untouched baseline.
    await run(function () { return window.__t.drag(60, 70, 460, 330); });
    await wait(220);
    let current = await state();
    check("drag selects the region and reveals the toolbar", current.barDisplay === "flex" && current.hintDisplay === "none" && current.tool.join(",") === "rect" && current.canvasPixels[0] === W && current.canvasPixels[1] === H, { bar: current.barDisplay, hint: current.hintDisplay, tool: current.tool, canvas: current.canvasPixels });
    check("T button selects the text tool", await run(function () { return window.__t.clickTool("text"); }));
    current = await state();
    check("selecting T alone does not create an editor or a commit", current.tool.join(",") === "text" && !current.entry && current.inputsInDom === 0 && out.commits.length === 0, { tool: current.tool, entry: current.entry, commits: out.commits.length });
    await resetFills();
    const baseline = await snapshot("baseline");
    check("baseline export is the untouched 400x260 crop with zero annotations", baseline && baseline.annotations === 0 && baseline.width === 400 && baseline.height === 260 && baseline.decodedSize.width === 400 && baseline.decodedSize.height === 260 && (await fills()).length === 0, baseline);

    // 2. A mouse click with T opens a focused in-page input, not window.prompt.
    await clickCanvas(140, 130);
    current = await state();
    check("T click opens one focused HTML text input", current.entry && current.entryTag === "INPUT" && current.entryType === "text" && current.focused && current.activeId === "text-entry" && current.inputsInDom === 1 && current.tool.join(",") === "text" && current.errors.length === 0, { entry: current.entry, tag: current.entryTag, type: current.entryType, focused: current.focused, activeId: current.activeId, inputs: current.inputsInDom, errors: current.errors });
    check("text input sits beside the click and stays in the viewport", current.viewport[0] === W && current.viewport[1] === H && current.entryRect && Math.abs(current.entryRect.left - 134) <= 1 && Math.abs(current.entryRect.top - 138) <= 1 && current.entryRect.left >= 8 && current.entryRect.top >= 8 && current.entryRect.right <= W && current.entryRect.bottom <= H, current.entryRect);
    check("opening the editor does not add a shape or close the overlay", out.commits.length === 1 && out.cancels === 0 && current.barDisplay === "flex", { commits: out.commits.length, cancels: out.cancels, bar: current.barDisplay });

    // 3. IME composition: Enter while composing must neither commit the annotation nor reach global shortcuts.
    const ime = await run(function () {
      const input = window.__t.entry();
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, composed: true, data: "zhong" }));
      input.value = "zhong";
      const event = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 229, which: 229, isComposing: true, bubbles: true, cancelable: true, composed: true });
      const notPrevented = input.dispatchEvent(event);
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true, composed: true }));
      return { notPrevented, isComposing: event.isComposing };
    });
    await wait(160);
    current = await state();
    check("IME Enter during composition is ignored by annotation shortcuts", ime.notPrevented && current.entry && current.focused && current.value === "zhong" && current.tool.join(",") === "text" && current.barDisplay === "flex" && out.commits.length === 1 && out.cancels === 0 && current.errors.length === 0 && current.keyBubble.keydown === 0 && current.keyBubble.keyup === 0, { ime, entry: current.entry, value: current.value, tool: current.tool, commits: out.commits.length, cancels: out.cancels, errors: current.errors, keyBubble: current.keyBubble });

    // 4. Finish composition with mixed CJK/Latin text and commit with Enter. The real canvas must draw it and Done must export it.
    const first = "中文标注：第一行 Text 123";
    await run(function (value) {
      const input = window.__t.entry();
      input.value = value;
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, composed: true, data: value }));
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "Process", bubbles: true, composed: true }));
      return input.value;
    }, first);
    await resetFills();
    const enter = await run(function () {
      const input = window.__t.entry();
      const event = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true, composed: true });
      const notPrevented = input.dispatchEvent(event);
      return { prevented: event.defaultPrevented, notPrevented };
    });
    await waitForFill(first);
    current = await state();
    check("Enter commits mixed Chinese/Latin text and closes only the input", enter.prevented && !enter.notPrevented && !current.entry && current.inputsInDom === 0 && current.tool.join(",") === "text" && current.barDisplay === "flex" && current.errors.length === 0 && out.cancels === 0 && out.commits.length === 1, { enter, entry: current.entry, inputs: current.inputsInDom, tool: current.tool, bar: current.barDisplay, errors: current.errors, commits: out.commits.length, cancels: out.cancels });
    check("editor swallows keydown/keyup so they never bubble to overlay shortcuts", current.keyBubble.keydown === 0 && current.keyBubble.keyup === 0, current.keyBubble);
    const committedFill = current.fills.find((call) => call.text === first);
    check("committed text renders through canvas fillText with the chosen style and position", Boolean(committedFill) && committedFill.x === 140 && committedFill.y === 130 && committedFill.fillStyle === "#ff3b30" && /(bold|700)/.test(committedFill.font) && /Microsoft YaHei/.test(committedFill.font), committedFill || current.fills);
    await resetFills();
    const firstSnap = await snapshot("first-enter-export");
    const firstDoneFills = await fills();
    const firstChanged = diffPixels(firstSnap.index, baseline.index);
    check("Done exports annotations=1, includes the text pixels and stays distinct from baseline", firstSnap.annotations === 1 && firstSnap.width === 400 && firstSnap.height === 260 && texts(firstDoneFills).join("|") === first && firstChanged > 100 && firstSnap.pngSha256 !== baseline.pngSha256, { annotations: firstSnap.annotations, fills: firstDoneFills, changedPixels: firstChanged, baselinePngBytes: baseline.pngBytes, exportPngBytes: firstSnap.pngBytes });

    // 5. Escape cancels only the current draft. It must not close the overlay, and canceled text must never render.
    await resetFills();
    await clickCanvas(180, 170);
    current = await state();
    check("T can start a second annotation after a commit", current.entry && current.focused && current.value === "" && out.commits.length === 2, { entry: current.entry, focused: current.focused, commits: out.commits.length });
    const canceledDraft = "不要添加：Escape 只取消这段编辑";
    await run(function (value) {
      window.__t.type(value);
      const input = window.__t.entry();
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true, composed: true }));
      return true;
    }, canceledDraft);
    const escape = await run(function () {
      const input = window.__t.entry();
      const event = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true, composed: true });
      input.dispatchEvent(event);
      return { prevented: event.defaultPrevented };
    });
    await wait(180);
    current = await state();
    check("Escape discards the draft input without closing the overlay or adding a shape", escape.prevented && !current.entry && current.inputsInDom === 0 && current.barDisplay === "flex" && current.tool.join(",") === "text" && out.cancels === 0 && out.commits.length === 2 && current.fills.length === 0 && current.errors.length === 0 && current.keyBubble.keyup === 0, { escape, entry: current.entry, bar: current.barDisplay, tool: current.tool, cancels: out.cancels, commits: out.commits.length, fills: current.fills, errors: current.errors, keyBubble: current.keyBubble });
    await resetFills();
    const afterEscape = await snapshot("after-escape-export");
    check("export after Escape still contains exactly the first annotation", afterEscape.annotations === 1 && texts(await fills()).join("|") === first, { annotations: afterEscape.annotations, fills: await fills() });

    // 6. Ctrl+Z inside the editor is native text undo, never shapes.pop().
    await resetFills();
    await clickCanvas(200, 180);
    await run(function (value) {
      window.__t.type(value);
      const input = window.__t.entry();
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true, bubbles: true, cancelable: true, composed: true }));
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "z", code: "KeyZ", ctrlKey: true, bubbles: true, composed: true }));
      return true;
    }, "编辑中 Ctrl+Z 不应撤销已提交标注");
    await wait(180);
    current = await state();
    check("Ctrl+Z while editing keeps the editor and all committed shapes", current.entry && current.focused && out.cancels === 0 && out.commits.length === 3 && current.fills.length === 0 && current.errors.length === 0 && current.keyBubble.keydown === 0 && current.keyBubble.keyup === 0, { entry: current.entry, focused: current.focused, cancels: out.cancels, commits: out.commits.length, fills: current.fills, errors: current.errors, keyBubble: current.keyBubble });
    await run(function () { const input = window.__t.entry(); input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true, composed: true })); return true; });
    await wait(160);
    await resetFills();
    const afterEditorUndo = await snapshot("after-editor-ctrl-z-export");
    check("discarding that draft leaves annotations=1 and only the first text", afterEditorUndo.annotations === 1 && texts(await fills()).join("|") === first, { annotations: afterEditorUndo.annotations, fills: await fills() });

    // 7. Whitespace-only and empty input never become annotations; no prompt/empty shape is emitted.
    await resetFills();
    await clickCanvas(220, 190);
    await run(function (value) {
      window.__t.type(value);
      const input = window.__t.entry();
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true, composed: true }));
      return true;
    }, "   \t   ");
    await wait(180);
    current = await state();
    check("whitespace-only text is trimmed away without adding a shape", !current.entry && current.inputsInDom === 0 && current.barDisplay === "flex" && out.cancels === 0 && out.commits.length === 4 && current.fills.length === 0 && current.errors.length === 0, { entry: current.entry, bar: current.barDisplay, cancels: out.cancels, commits: out.commits.length, fills: current.fills, errors: current.errors });
    await resetFills();
    const afterBlank = await snapshot("after-whitespace-export");
    check("export after empty input still contains only the first annotation", afterBlank.annotations === 1 && texts(await fills()).join("|") === first, { annotations: afterBlank.annotations, fills: await fills() });

    // 8. Second annotation: toolbar/right-click focus loss keeps the draft alive; blur commits mixed text.
    const second = "第二处：失焦提交 Blur OK";
    await resetFills();
    await clickCanvas(260, 210);
    await run(function (value) { window.__t.type(value); return true; }, second);
    const context = await run(function () {
      const input = window.__t.entry();
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true });
      input.dispatchEvent(event);
      return { prevented: event.defaultPrevented };
    });
    await wait(160);
    current = await state();
    check("right-click inside the text input does not cancel the screenshot", context.prevented && current.entry && current.focused && current.value === second && out.cancels === 0 && current.barDisplay === "flex" && current.errors.length === 0, { context, entry: current.entry, focused: current.focused, value: current.value, cancels: out.cancels, bar: current.barDisplay, errors: current.errors });
    await resetFills();
    const blurMove = await run(function () {
      const input = window.__t.entry();
      // A hidden Electron window updates activeElement but does not deliver native blur/focusout; dispatch the same blur
      // event a visible toolbar click produces. The handler still has to decide and commit on its own.
      input.dispatchEvent(new FocusEvent("blur"));
      return { wasFocused: document.activeElement === input || input.value.length > 0, entryAfterBlur: Boolean(window.__t.entry()) };
    });
    await waitForFill(second);
    current = await state();
    const blurFill = current.fills.find((call) => call.text === second);
    check("blur commits the non-empty draft and redraws it as text", !current.entry && current.inputsInDom === 0 && current.tool.join(",") === "text" && out.cancels === 0 && current.errors.length === 0 && Boolean(blurFill) && blurFill.x === 260 && blurFill.y === 210, { blurMove, entry: current.entry, inputs: current.inputsInDom, tool: current.tool, cancels: out.cancels, errors: current.errors, fills: current.fills });
    await resetFills();
    const afterBlur = await snapshot("after-blur-export");
    const afterBlurFills = await fills();
    check("Done includes both the Enter text and the blur-committed text", afterBlur.annotations === 2 && texts(afterBlurFills).join("|") === first + "|" + second, { annotations: afterBlur.annotations, fills: afterBlurFills });

    // 9. Consecutive annotations: Ctrl+Enter confirms; a click back on the canvas commits and consumes that click.
    const third = "第三处：Ctrl+Enter 也确认";
    const fourth = "第四处：点回画布提交";
    await resetFills();
    await clickCanvas(320, 240);
    await run(function (value) {
      window.__t.type(value);
      const input = window.__t.entry();
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", ctrlKey: true, bubbles: true, cancelable: true, composed: true }));
      return true;
    }, third);
    await waitForFill(third);
    current = await state();
    check("Ctrl+Enter commits another annotation without finishing the screenshot", !current.entry && current.barDisplay === "flex" && current.tool.join(",") === "text" && out.cancels === 0 && current.errors.length === 0 && texts(current.fills).join("|") === [first, second, third].join("|"), { entry: current.entry, bar: current.barDisplay, tool: current.tool, cancels: out.cancels, errors: current.errors, fills: current.fills });
    await resetFills();
    await clickCanvas(360, 250);
    await run(function (value) { window.__t.type(value); return true; }, fourth);
    await run(function () { window.__t.pointer("pointerdown", 420, 300); return true; });
    await waitForFill(fourth);
    current = await state();
    check("clicking back on the canvas commits the active draft, consumes the click and keeps T selected", !current.entry && current.inputsInDom === 0 && current.barDisplay === "flex" && current.tool.join(",") === "text" && out.cancels === 0 && current.errors.length === 0 && texts(current.fills).join("|") === [first, second, third, fourth].join("|"), { entry: current.entry, inputs: current.inputsInDom, bar: current.barDisplay, tool: current.tool, cancels: out.cancels, errors: current.errors, fills: current.fills });

    // 10. Undo button removes the newest text and redraws the rest; exported annotations follow the shapes array.
    await resetFills();
    await run(function () { document.getElementById("undo").click(); return true; });
    await wait(260);
    let afterUndoFills = await fills();
    check("Undo removes only the fourth (canvas-committed) text and redraws the other three", texts(afterUndoFills).join("|") === [first, second, third].join("|"), { fills: afterUndoFills });
    await resetFills();
    const afterUndo = await snapshot("after-undo-button-export");
    const afterUndoDone = await fills();
    check("export after Undo has annotations=3 and no fourth text", afterUndo.annotations === 3 && texts(afterUndoDone).join("|") === [first, second, third].join("|") && diffPixels(afterUndo.index, baseline.index) > 100, { annotations: afterUndo.annotations, fills: afterUndoDone, changedPixels: diffPixels(afterUndo.index, baseline.index) });

    // 11. With no editor focused the existing global Ctrl+Z shortcut still undoes committed annotations.
    await resetFills();
    const globalUndo = await run(function () {
      const event = new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true, bubbles: true, cancelable: true, composed: true });
      document.body.dispatchEvent(event);
      return { prevented: event.defaultPrevented };
    });
    await wait(260);
    afterUndoFills = await fills();
    check("Ctrl+Z outside the editor still pops the last committed annotation and redraws", globalUndo.prevented && texts(afterUndoFills).join("|") === [first, second].join("|"), { globalUndo, fills: afterUndoFills });
    await resetFills();
    const finalSnap = await snapshot("final-export");
    const finalDoneFills = await fills();
    const finalChanged = diffPixels(finalSnap.index, baseline.index);
    check("final Done exports annotations=2 with both Chinese/Latin texts drawn and exported", finalSnap.annotations === 2 && finalSnap.width === 400 && finalSnap.height === 260 && texts(finalDoneFills).join("|") === [first, second].join("|") && finalChanged > 100 && finalSnap.pngSha256 !== baseline.pngSha256 && finalSnap.pngSha256 !== firstSnap.pngSha256 && finalChanged !== firstChanged, { annotations: finalSnap.annotations, fills: finalDoneFills, changedPixels: finalChanged, firstChanged, baselineBytes: baseline.pngBytes, firstBytes: firstSnap.pngBytes, finalBytes: finalSnap.pngBytes, finalSha: finalSnap.pngSha256 });
    current = await state();
    const inputErrors = current.errors;
    check("no renderer error, cancellation or key leak occurred during text editing", inputErrors.length === 0 && out.cancels === 0 && current.errors.length === 0, { errors: inputErrors, cancels: out.cancels });

    // 12. Once no editor is focused, Escape keeps its original meaning: cancel the whole overlay.
    const globalEscape = await run(function () {
      const event = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true, composed: true });
      document.body.dispatchEvent(event);
      return { prevented: event.defaultPrevented };
    });
    await wait(180);
    check("Escape outside the editor still cancels the overlay", globalEscape.prevented && out.cancels === 1, { globalEscape, cancels: out.cancels });
    check("probe window stayed hidden for the whole run", win.isVisible() === false);

    out.commits = out.commits.map((commit) => Object.assign({}, commit));
    const failed = out.checks.filter((entry) => !entry.ok);
    out.summary = { total: out.checks.length, passed: out.checks.length - failed.length, failed: failed.length };
    flush(failed.length ? 1 : 0);
  } catch (error) {
    out.fatal = String(error && error.stack || error);
    flush(1);
  }
});