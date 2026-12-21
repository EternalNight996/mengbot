// Regression for the Alt+A / composer quick screenshot: the text tool runs inside a sandboxed Electron renderer.
// The fixture drives the real overlay in a hidden Electron window; no desktop input, clipboard or installed files are used.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const electron = require("electron");
const fixture = fileURLToPath(new URL("./fixtures/quick-shot-text-probe.cjs", import.meta.url));
const overlay = fileURLToPath(new URL("./quick-shot.html", import.meta.url));
const xvfb = process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY
  ? spawnSync("which", ["xvfb-run"], { encoding: "utf8" }).stdout.trim()
  : "";
const canRun = process.platform === "win32" || process.platform === "darwin" || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY || xvfb);

test("quick-shot overlay never calls the unsupported window.prompt for its T tool", () => {
  const html = readFileSync(overlay, "utf8");
  assert.doesNotMatch(html, /window\.prompt\s*\(/, "Electron renderer prompt() throws; use the in-page input");
  assert.match(html, /input\.id='text-entry'/, "the overlay owns a real HTML text input");
});

test("T text accepts Chinese and English, commits only on intent, redraws and exports", { skip: canRun ? false : "real Electron needs a desktop session", timeout: 90_000 }, () => {
  // Run Electron as a GUI app even when the test runner was itself started from an Electron-as-Node tool shell.
  const env = { ...process.env };
  for (const key of ["ELECTRON_RUN_AS_NODE", "ELECTRON_ENABLE_LOGGING", "asl.log", "CCP_MEMORY_ETERNAL_SPACE", "MEMORY_ETERNAL_DEVICE", "MEMORY_ETERNAL_VERSION", "MIC_LD_LIBRARY_PATH", "VIPSHOME"]) delete env[key];
  const command = xvfb || electron;
  const args = xvfb ? ["-a", electron, "--no-sandbox", "--disable-gpu", fixture] : ["--no-sandbox", "--disable-gpu", fixture];
  const child = spawnSync(command, args, { encoding: "utf8", timeout: 80_000, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  const stdout = child.stdout || "";
  const stderr = child.stderr || "";
  assert.equal(child.error, undefined, "Electron fixture could not finish: " + String(child.error) + "\n" + stderr.slice(-2500));
  const line = stdout.split(/\r?\n/).find((candidate) => candidate.startsWith("QUICK_SHOT_TEST "));
  assert.ok(line, "fixture did not print its observation record; status=" + child.status + " stdout=" + stdout.slice(-1200) + " stderr=" + stderr.slice(-3500));
  const result = JSON.parse(line.slice("QUICK_SHOT_TEST ".length));
  const failed = result.checks.filter((entry) => !entry.ok);
  assert.equal(result.fatal, undefined, result.fatal);
  assert.deepEqual(failed, [], "failed quick-shot checks: " + JSON.stringify(failed, null, 2));
  assert.equal(result.ok, true);
  assert.equal(result.cancels, 1, "only the final Escape outside the editor should cancel the overlay");
  assert.ok(result.summary.total >= 25, "expected the full text editing matrix");
  assert.equal(result.summary.failed, 0);
  assert.equal(child.status, 0, "Electron exit status\nstdout=" + stdout.slice(-800) + "\nstderr=" + stderr.slice(-3000));
  console.log("quick-shot Electron " + result.versions.electron + " / Chromium " + result.versions.chrome + ": " + result.summary.passed + "/" + result.summary.total + " checks passed; commits=" + result.commits.length + "; final annotations=" + result.commits[result.commits.length - 1].annotations);
});
