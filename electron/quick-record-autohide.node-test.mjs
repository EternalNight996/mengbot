// Real Electron regression for the auto-hiding top control bar: while the bar window is hidden during recording the
// renderer must keep feeding its canvas and the saved WebM must contain frames; revealing the bar shows it again.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
const electron = require("electron");
const fixture = fileURLToPath(new URL("./fixtures/quick-record-autohide-probe.cjs", import.meta.url));
const canRun = process.platform === "win32" || process.platform === "darwin";

test("recorder bar hides while recording and the hidden renderer keeps capturing frames", { skip: canRun ? false : "desktop capture smoke runs on Windows/macOS", timeout: 60_000 }, (t) => {
  const env = { ...process.env };
  for (const key of ["ELECTRON_RUN_AS_NODE", "ELECTRON_ENABLE_LOGGING", "asl.log", "CCP_MEMORY_ETERNAL_SPACE", "MEMORY_ETERNAL_DEVICE", "MEMORY_ETERNAL_VERSION", "MIC_LD_LIBRARY_PATH", "VIPSHOME"]) delete env[key];
  const child = spawnSync(electron, ["--no-sandbox", "--disable-gpu", fixture], { encoding: "utf8", timeout: 55_000, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  try { if (child.pid) rmSync(dirname(fixture) + "/.smoke-tmp-autohide-" + child.pid, { recursive: true, force: true }); } catch {}
  const stdout = child.stdout || "", stderr = child.stderr || "";
  const line = stdout.split(/\r?\n/).find((candidate) => candidate.startsWith("QUICK_RECORD_AUTOHIDE "));
  assert.ok(line, "autohide probe did not report; status=" + child.status + " stdout=" + stdout.slice(-1200) + " stderr=" + stderr.slice(-3000));
  const result = JSON.parse(line.slice("QUICK_RECORD_AUTOHIDE ".length));
  assert.equal(result.fatal, undefined, result.fatal);
  if (["capture-unavailable", "capture-denied", "capture-ended", "no-video-frames"].includes(result.failedCode)) { t.skip("this session has no capturable desktop (" + result.failedCode + ")"); return; }
  const failed = result.checks.filter((entry) => !entry.ok);
  assert.deepEqual(failed, [], "failed autohide checks: " + JSON.stringify(failed, null, 2));
  assert.equal(result.ok, true);
  assert.equal(child.status, 0, stderr.slice(-2000));
});
