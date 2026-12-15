import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createWindowStateFile } from "./window-state-file.mjs";

const made = [];
afterEach(() => { while (made.length) rmSync(made.pop(), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });

function fakeWindow(bounds) {
  const win = new EventEmitter();
  win.bounds = bounds;
  win.getNormalBounds = () => ({ ...win.bounds });
  win.isMaximized = () => false;
  win.isDestroyed = () => false;
  win.webContents = { send() {} };
  return win;
}

describe("window state file", () => {
  it("writes normally before a reset intent, then an idempotent suspend stops close/queued flushes from restoring old state", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mengbot-window-state-"));
    made.push(dir);
    const file = join(dir, "window-state.json");
    const state = createWindowStateFile({ file: () => file });
    const win = fakeWindow({ x: 10, y: 20, width: 900, height: 640 });
    state.install(win);
    win.emit("close");
    expect(JSON.parse(readFileSync(file, "utf8")).bounds).toEqual({ x: 10, y: 20, width: 900, height: 640 });

    // A resize already queued its delayed flush; the reset intent arrives before it fires.
    win.bounds = { x: 30, y: 40, width: 1000, height: 700 };
    win.emit("resize");
    state.suspend();
    expect(() => state.suspend()).not.toThrow();
    // Closing the old window, writing directly, or letting the queued timer fire must not write anything back.
    rmSync(file, { force: true });
    win.emit("move");
    win.emit("close");
    state.write(win);
    await new Promise((resolve) => setTimeout(resolve, 320));
    expect(existsSync(file)).toBe(false);
  });
});
