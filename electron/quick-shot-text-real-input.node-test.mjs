// Real-input regression for the Alt+A quick screenshot T tool. The fixture drives Chromium through
// webContents.sendInputEvent / insertText (real mouse-down focus defaults, real char/key events), not synthetic DOM events.
// The window stays hidden; no desktop input, clipboard or installed files are used.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const electron = require("electron");
const fixture = fileURLToPath(new URL("./fixtures/quick-shot-text-real-probe.cjs", import.meta.url));
const xvfb = process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
  ? spawnSync("which", ["xvfb-run"], { encoding: "utf8" }).stdout.trim()
  : "";
const canRun = process.platform === "win32" || process.platform === "darwin" || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY || xvfb);

test("T text survives real mouse-down focus defaults and accepts real typed English/Chinese", { skip: canRun ? false : "real Electron needs a desktop session", timeout: 120_000 }, () => {
  const env = { ...process.env };
  for (const key of ["ELECTRON_RUN_AS_NODE", "ELECTRON_ENABLE_LOGGING", "asl.log", "CCP_MEMORY_ETERNAL_SPACE", "MEMORY_ETERNAL_DEVICE", "MEMORY_ETERNAL_VERSION", "MIC_LD_LIBRARY_PATH", "VIPSHOME"]) delete env[key];
  const command = xvfb || electron;
  const args = xvfb ? ["-a", electron, "--no-sandbox", "--disable-gpu", fixture] : ["--no-sandbox", "--disable-gpu", fixture];
  const child = spawnSync(command, args, { encoding: "utf8", timeout: 110_000, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  const stdout = child.stdout || "";
  const stderr = child.stderr || "";
  assert.equal(child.error, undefined, "Electron real-input fixture could not finish: " + String(child.error) + "\n" + stderr.slice(-2500));
  const line = stdout.split(/\r?\n/).find((candidate) => candidate.startsWith("QUICK_SHOT_REAL "));
  assert.ok(line, "fixture did not print its observation record; status=" + child.status + " stdout=" + stdout.slice(-1200) + " stderr=" + stderr.slice(-3500));
  const result = JSON.parse(line.slice("QUICK_SHOT_REAL ".length));
  const failed = result.checks.filter((entry) => !entry.ok);
  assert.equal(result.fatal, undefined, result.fatal);
  assert.deepEqual(failed, [], "failed real-input quick-shot checks: " + JSON.stringify(failed, null, 2));
  assert.equal(result.ok, true);
  assert.equal(result.cancels, 1, "only the final Escape outside the editor should cancel the overlay");
  assert.equal(result.commits.length, 2);
  assert.equal(result.summary.failed, 0);
  assert.equal(child.status, 0, "Electron exit status\nstdout=" + stdout.slice(-800) + "\nstderr=" + stderr.slice(-3000));
  console.log("quick-shot real input Electron " + result.versions.electron + " / Chromium " + result.versions.chrome + ": " + result.summary.passed + "/" + result.summary.total + " checks passed");
});
