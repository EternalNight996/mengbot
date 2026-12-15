import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { test } from "node:test";

import { openSyncState } from "./cloud-sync-state.mjs";
import { DATA_DIR_LEASE_NAME } from "../shared/runtime/data-dir-lease.mjs";
import {
  FACTORY_RESET_REMOVE_POLICY,
  RETRYABLE_REMOVE_ERROR_CODES,
  isRetryableRemoveError,
  removeWithRetry,
} from "../shared/runtime/factory-reset.mjs";
import {
  createDesktopFactoryReset,
  PENDING_RESET_FILE,
  readPendingReset,
} from "./factory-reset.mjs";

function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), "mengbot-reset-retry-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const userData = join(base, "user-data");
  const dataDir = join(base, ".mengbot");
  mkdirSync(userData, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  return { base, userData, dataDir, marker: join(userData, PENDING_RESET_FILE) };
}

function seed(t) {
  const f = fixture(t);
  writeFileSync(join(f.dataDir, "messages.db"), "old conversations");
  writeFileSync(join(f.dataDir, "runtime.db"), "runtime");
  writeFileSync(join(f.dataDir, "bots.json"), "[]");
  writeFileSync(join(f.dataDir, "config.json"), "{}");
  mkdirSync(join(f.dataDir, "providers"));
  writeFileSync(join(f.dataDir, "providers", "opencode.discovery.json"), "{}");
  writeFileSync(join(f.dataDir, DATA_DIR_LEASE_NAME), "{\"pid\":1}");
  writeFileSync(join(f.userData, "credentials.bin"), "old keys");
  mkdirSync(join(f.userData, "cloud-sync"));
  writeFileSync(join(f.userData, "notes.txt"), "not app state");
  return f;
}

function rawRemove(target) {
  rmSync(target, { recursive: true, force: true });
}

function lockError(code, target) {
  const error = new Error(code + ": operation not permitted, rm '" + target + "'");
  error.code = code;
  return error;
}

/** The real shared retry loop with a fake clock and zero real sleeping; only the provider directory starts locked. */
function providersRemove({ attemptsAllowed, isLocked, onAttempt = () => {} }) {
  let clock = 0;
  return (target) => {
    return removeWithRetry(target, {
      policy: { maxAttempts: attemptsAllowed, retryDelayMs: 150, maxWaitMs: 60_000 },
      sleep: (ms) => { clock += ms; },
      now: () => clock,
      attemptRemove: (value) => {
        if (basename(value) === "providers") onAttempt();
        if (basename(value) === "providers" && isLocked()) throw lockError("EPERM", value);
        rawRemove(value);
      },
    });
  };
}

test("the shared removal policy is one bounded grace period long enough for a handle closing just after the server exits", () => {
  assert.equal(FACTORY_RESET_REMOVE_POLICY.maxAttempts, 60);
  assert.equal(FACTORY_RESET_REMOVE_POLICY.retryDelayMs, 150);
  assert.equal(FACTORY_RESET_REMOVE_POLICY.maxWaitMs, 8_000);
  assert.ok(FACTORY_RESET_REMOVE_POLICY.maxWaitMs >= 5_000, "several seconds of grace, not the old ~0.6s");
  assert.ok(FACTORY_RESET_REMOVE_POLICY.maxAttempts * FACTORY_RESET_REMOVE_POLICY.retryDelayMs >= FACTORY_RESET_REMOVE_POLICY.maxWaitMs);
  for (const code of ["EPERM", "EACCES", "EBUSY"]) {
    assert.ok(RETRYABLE_REMOVE_ERROR_CODES.includes(code));
    assert.equal(isRetryableRemoveError(Object.assign(new Error(code), { code })), true, code);
  }
  assert.equal(isRetryableRemoveError(Object.assign(new Error("ENOENT"), { code: "ENOENT" })), false);
  assert.equal(isRetryableRemoveError(null), false);
});

test("removeWithRetry waits out repeated EPERM/EBUSY answers and succeeds on the attempt after the last one", () => {
  const sleeps = [];
  let clock = 0;
  let failures = 5;
  let calls = 0;
  const result = removeWithRetry("C:\\data\\providers", {
    policy: { maxAttempts: 10, retryDelayMs: 150, maxWaitMs: 5_000 },
    now: () => clock,
    sleep: (ms) => { sleeps.push(ms); clock += ms; },
    attemptRemove: (target) => {
      calls += 1;
      assert.equal(target, "C:\\data\\providers");
      if (failures > 0) {
        failures -= 1;
        throw lockError(calls % 2 ? "EPERM" : "EBUSY", target);
      }
    },
  });
  assert.deepEqual(result, { attempts: 6 });
  assert.equal(calls, 6);
  assert.deepEqual(sleeps, [150, 150, 150, 150, 150]);
});

test("removeWithRetry stops at maxAttempts and rethrows the last lock error (never swallows it)", () => {
  const sleeps = [];
  let clock = 0;
  let calls = 0;
  assert.throws(() => removeWithRetry("providers", {
    policy: { maxAttempts: 4, retryDelayMs: 100, maxWaitMs: 10_000 },
    now: () => clock,
    sleep: (ms) => { sleeps.push(ms); clock += ms; },
    attemptRemove: () => { calls += 1; throw lockError("EBUSY", "providers"); },
  }), /EBUSY: operation not permitted, rm 'providers'/);
  assert.equal(calls, 4);
  assert.equal(sleeps.length, 3);
});

test("removeWithRetry stops at maxWaitMs even when attempts remain, and non-retryable errors fail immediately", () => {
  const sleeps = [];
  let clock = 0;
  let calls = 0;
  assert.throws(() => removeWithRetry("providers", {
    policy: { maxAttempts: 100, retryDelayMs: 300, maxWaitMs: 500 },
    now: () => clock,
    sleep: (ms) => { sleeps.push(ms); clock += ms; },
    attemptRemove: () => { calls += 1; throw lockError("EPERM", "providers"); },
  }), /EPERM/);
  assert.equal(calls, 3, "one attempt before each sleep and one final attempt when the budget is spent");
  assert.deepEqual(sleeps, [300, 200]);

  let immediate = 0;
  assert.throws(() => removeWithRetry("providers", {
    policy: { maxAttempts: 10, retryDelayMs: 100, maxWaitMs: 5_000 },
    now: () => 0,
    sleep: () => assert.fail("a non-retryable error must not sleep"),
    attemptRemove: () => { immediate += 1; throw Object.assign(new Error("ENOENT: gone"), { code: "ENOENT" }); },
  }), /ENOENT: gone/);
  assert.equal(immediate, 1);
});

test("runtime reset waits out the transiently locked providers directory and succeeds on the first request", async (t) => {
  const f = seed(t);
  let providerAttempts = 0;
  const events = [];
  const reset = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    remove: providersRemove({ attemptsAllowed: 20, isLocked: () => providerAttempts < 13, onAttempt: () => { providerAttempts += 1; events.push("providers-attempt"); } }),
    stopServer: async () => true,
    clearSession: async () => {},
    relaunch: () => { events.push("relaunch"); },
    log: () => {},
  });
  const result = await reset.run();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.pending, false);
  assert.equal(result.removed, 7); // 5 data entries (providers counted once when it finally goes) + credentials.bin + cloud-sync
  assert.equal(providerAttempts, 13, "12 EPERM answers (well past the old 3 retries), then the directory was removed");
  assert.deepEqual(events.slice(0, 12), Array(12).fill("providers-attempt"));
  assert.deepEqual(events.slice(-2), ["providers-attempt", "relaunch"]);
  assert.equal(existsSync(join(f.dataDir, "providers")), false);
  assert.equal(existsSync(join(f.dataDir, "messages.db")), false);
  assert.equal(existsSync(join(f.dataDir, "runtime.db")), false);
  assert.equal(existsSync(join(f.dataDir, "bots.json")), false);
  assert.equal(existsSync(join(f.dataDir, "config.json")), false);
  assert.deepEqual(readdirSync(f.dataDir), [DATA_DIR_LEASE_NAME]);
  assert.equal(existsSync(join(f.userData, "credentials.bin")), false);
  assert.equal(existsSync(join(f.userData, "cloud-sync")), false);
  assert.equal(readFileSync(join(f.userData, "notes.txt"), "utf8"), "not app state");
  assert.equal(existsSync(f.marker), false);
  assert.equal(readPendingReset(f.userData), null);
});

test("a providers lock that outlives the bounded wait still fails honestly, keeps the marker and data, and recovers next start", async (t) => {
  const f = seed(t);
  let locked = true;
  let providerAttempts = 0;
  let relaunched = 0;
  let cleared = 0;
  const logs = [];
  const remove = providersRemove({ attemptsAllowed: 6, isLocked: () => locked, onAttempt: () => { providerAttempts += 1; } });
  const reset = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    remove,
    stopServer: async () => true,
    clearSession: async () => { cleared += 1; },
    relaunch: () => { relaunched += 1; },
    log: (line) => logs.push(line),
  });
  const failed = await reset.run();
  assert.equal(failed.ok, false);
  assert.equal(failed.pending, true);
  assert.match(failed.error, /providers: EPERM/);
  assert.match(failed.error, /Quit and reopen MengBot to finish the reset/);
  assert.equal(providerAttempts, 6, "bounded by maxAttempts");
  assert.equal(relaunched, 0);
  assert.equal(cleared, 0, "window state is not cleared while the data folder is incomplete");
  assert.equal(existsSync(join(f.dataDir, "providers", "opencode.discovery.json")), true);
  assert.equal(existsSync(join(f.dataDir, "messages.db")), false, "entries removed before the stuck one stay removed");
  assert.equal(existsSync(join(f.dataDir, DATA_DIR_LEASE_NAME)), true, "runtime keeps the main process lease");
  assert.equal(existsSync(join(f.userData, "credentials.bin")), true);
  assert.equal(existsSync(join(f.userData, "cloud-sync")), true);
  assert.equal(existsSync(f.marker), true);
  assert.equal(readPendingReset(f.userData).dataDir, resolve(f.dataDir));
  assert.ok(logs.some((line) => line.includes("providers stayed: EPERM")));

  // The lock clears; the next launch finishes the pending reset before any Files database or server starts.
  locked = false;
  providerAttempts = 0;
  const restarted = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    remove,
    stopServer: async () => { assert.fail("startup recovery runs before a server exists"); },
    clearSession: async () => { cleared += 1; },
    relaunch: () => { relaunched += 1; },
    log: () => {},
  });
  const recovered = await restarted.resume();
  assert.equal(recovered.ok, true, JSON.stringify(recovered));
  assert.equal(recovered.pending, false);
  assert.equal(providerAttempts, 1);
  assert.equal(cleared, 1);
  assert.equal(relaunched, 0);
  assert.equal(existsSync(join(f.dataDir, "providers")), false);
  assert.deepEqual(readdirSync(f.dataDir), []);
  assert.equal(existsSync(join(f.userData, "credentials.bin")), false);
  assert.equal(existsSync(join(f.userData, "cloud-sync")), false);
  assert.equal(existsSync(f.marker), false);
});

test("on Windows the real rmSync path retries a real DatabaseSync lock with the shared bounded loop and still fails at the bound", { skip: process.platform !== "win32" }, (t) => {
  const f = fixture(t);
  mkdirSync(join(f.userData, "cloud-sync"), { recursive: true });
  const dir = join(f.userData, "cloud-sync");
  const state = openSyncState(join(dir, "state.db"));
  let closed = false;
  t.after(() => { if (!closed) { try { state.close(); } catch {} } rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const started = Date.now();
  assert.throws(() => removeWithRetry(dir, { policy: { maxAttempts: 3, retryDelayMs: 25, maxWaitMs: 1_000 } }), (error) => error?.code === "EPERM" || error?.code === "EBUSY" || error?.code === "EACCES");
  assert.ok(Date.now() - started >= 40, "the bounded loop really waited between attempts");
  state.close();
  closed = true;
  assert.deepEqual(removeWithRetry(dir), { attempts: 1 });
  assert.equal(existsSync(dir), false);
});
