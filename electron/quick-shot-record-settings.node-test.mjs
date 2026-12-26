// Real Electron regression for the overlay's "⚙ recording settings" chip/panel and the persisted JSON store behind it.
// A hidden window is driven by sendInputEvent (real mouse clicks, real Escape); a fresh store + fresh renderer simulate restart.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const electron = require("electron");
const fixture = fileURLToPath(new URL("./fixtures/quick-shot-record-settings-probe.cjs", import.meta.url));
const fixturesDir = fileURLToPath(new URL("./fixtures", import.meta.url));
const xvfb = process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY ? spawnSync("which", ["xvfb-run"], { encoding: "utf8" }).stdout.trim() : "";
const canRun = process.platform === "win32" || process.platform === "darwin" || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY || xvfb);
// Only clean this child's own temp dir; recorder smoke files can run concurrently.
function sweep(pid) { if (pid) { try { rmSync(fixturesDir + "/.settings-tmp-" + pid, { recursive: true, force: true }); } catch {} } }

test("overlay settings chip: real clicks change resolution/fps/quality, persist to userData JSON, reload next session and accompany ● 录屏", { skip: canRun ? false : "real Electron needs a desktop session", timeout: 120_000 }, () => {
  const env = { ...process.env };
  for (const key of ["ELECTRON_RUN_AS_NODE", "ELECTRON_ENABLE_LOGGING", "asl.log", "CCP_MEMORY_ETERNAL_SPACE", "MEMORY_ETERNAL_DEVICE", "MEMORY_ETERNAL_VERSION", "MIC_LD_LIBRARY_PATH", "VIPSHOME"]) delete env[key];
  const command = xvfb || electron;
  const args = xvfb ? ["-a", electron, "--no-sandbox", "--disable-gpu", fixture] : ["--no-sandbox", "--disable-gpu", fixture];
  const child = spawnSync(command, args, { encoding: "utf8", timeout: 100_000, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  sweep(child.pid);
  const stdout = child.stdout || "", stderr = child.stderr || "";
  assert.equal(child.error, undefined, "Electron settings fixture could not finish: " + String(child.error) + "\n" + stderr.slice(-2500));
  const line = stdout.split(/\r?\n/).find((candidate) => candidate.startsWith("QUICK_SHOT_SETTINGS "));
  assert.ok(line, "fixture printed no record; status=" + child.status + " stdout=" + stdout.slice(-1200) + " stderr=" + stderr.slice(-3500));
  const result = JSON.parse(line.slice("QUICK_SHOT_SETTINGS ".length));
  assert.equal(result.fatal, undefined, result.fatal);
  const failed = result.checks.filter((entry) => !entry.ok);
  assert.deepEqual(failed, [], "failed overlay settings checks: " + JSON.stringify(failed, null, 2));
  assert.equal(result.ok, true);
  assert.equal(result.summary.failed, 0);
  assert.deepEqual(result.steps.disk, { resolution: "1080p", fps: 60, quality: "high" });
  assert.equal(result.records.length, 1);
  assert.deepEqual(result.records[0].settings, { resolution: "1080p", fps: 60, quality: "high" });
  assert.deepEqual(result.recordStoreFile, { resolution: "1080p", fps: 60, quality: "high" });
  assert.equal(result.commits, 0);
  assert.equal(result.cancels, 0);
  assert.equal(child.status, 0, "Electron exit status\nstdout=" + stdout.slice(-800) + "\nstderr=" + stderr.slice(-3000));
  console.log("quick-shot recording settings Electron " + result.versions.electron + ": " + result.summary.passed + "/" + result.summary.total + " checks passed; persisted " + JSON.stringify(result.steps.disk) + "; steps " + result.steps.afterResolution + " -> " + result.steps.afterFps + " -> " + result.steps.afterQuality);
});
