// Real-input regression for the unified screenshot/recording overlay. Chromium input (sendInputEvent) drags a region, then
// real-clicks "● 录屏" and "取消"; it also loads the retired "?mode=record" URL to prove the old crash path is harmless.
// The fixture uses a hidden Electron window, a frozen in-memory bitmap and IPC counters only (no clipboard, no encoder).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const electron = require("electron");
const fixture = fileURLToPath(new URL("./fixtures/quick-shot-unified-probe.cjs", import.meta.url));
const xvfb = process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
  ? spawnSync("which", ["xvfb-run"], { encoding: "utf8" }).stdout.trim()
  : "";
const canRun = process.platform === "win32" || process.platform === "darwin" || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY || xvfb);

test("unified overlay: real mouse click on ● 录屏 records the selected rect; 取消 and legacy mode=record URL stay clickable", { skip: canRun ? false : "real Electron needs a desktop session", timeout: 120_000 }, () => {
  const env = { ...process.env };
  for (const key of ["ELECTRON_RUN_AS_NODE", "ELECTRON_ENABLE_LOGGING", "asl.log", "CCP_MEMORY_ETERNAL_SPACE", "MEMORY_ETERNAL_DEVICE", "MEMORY_ETERNAL_VERSION", "MIC_LD_LIBRARY_PATH", "VIPSHOME"]) delete env[key];
  const command = xvfb || electron;
  const args = xvfb ? ["-a", electron, "--no-sandbox", "--disable-gpu", fixture] : ["--no-sandbox", "--disable-gpu", fixture];
  const child = spawnSync(command, args, { encoding: "utf8", timeout: 110_000, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  const stdout = child.stdout || "";
  const stderr = child.stderr || "";
  assert.equal(child.error, undefined, "Electron unified-overlay fixture could not finish: " + String(child.error) + "\n" + stderr.slice(-2500));
  const line = stdout.split(/\r?\n/).find((candidate) => candidate.startsWith("QUICK_SHOT_UNIFIED "));
  assert.ok(line, "fixture did not print its observation record; status=" + child.status + " stdout=" + stdout.slice(-1200) + " stderr=" + stderr.slice(-3500));
  const result = JSON.parse(line.slice("QUICK_SHOT_UNIFIED ".length));
  assert.equal(result.fatal, undefined, result.fatal);
  const failed = result.checks.filter((entry) => !entry.ok);
  assert.deepEqual(failed, [], "failed unified-overlay checks: " + JSON.stringify(failed, null, 2));
  assert.equal(result.ok, true);
  assert.equal(result.summary.failed, 0);
  assert.equal(result.records.length, 1, "only the real click on ● 录屏 should start a recording");
  assert.deepEqual(result.records[0].rect, { x: 60, y: 70, w: 400, h: 260 });
  assert.equal(result.commits.length, 0, "choosing recording must never export or commit a screenshot");
  assert.equal(result.cancels, 2, "default overlay cancel + legacy URL cancel");
  assert.deepEqual(result.recordSnapshot.errors, []);
  assert.deepEqual(result.recordSnapshot.fills, []);
  assert.equal(result.recordSnapshot.entry, false);
  assert.equal(result.recordSnapshot.inputsInDom, 0);
  assert.deepEqual(result.cancelSnapshot.errors, []);
  assert.equal(child.status, 0, "Electron exit status\nstdout=" + stdout.slice(-800) + "\nstderr=" + stderr.slice(-3000));
  console.log("quick-shot unified overlay Electron " + result.versions.electron + " / Chromium " + result.versions.chrome + ": " + result.summary.passed + "/" + result.summary.total + " checks passed; record rect=" + JSON.stringify(result.records[0].rect) + "; cancels=" + result.cancels + "; commits=" + result.commits.length);
});
