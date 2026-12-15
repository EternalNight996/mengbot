import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { DATA_DIR_LEASE_NAME } from "../shared/runtime/data-dir-lease.mjs";
import {
  createDesktopFactoryReset,
  FACTORY_RESET_CONFIRMATION,
  installDesktopFactoryReset,
  PENDING_RESET_FILE,
  pendingResetPath,
  readPendingReset,
} from "./factory-reset.mjs";

function fixture(t, name = ".mengbot") {
  const base = mkdtempSync(join(tmpdir(), "mengbot-desktop-reset-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const userData = join(base, "user-data");
  const dataDir = join(base, name);
  mkdirSync(userData, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  return { base, userData, dataDir, marker: join(userData, PENDING_RESET_FILE) };
}

function seedData(dir) {
  writeFileSync(join(dir, "messages.db"), "old conversations");
  writeFileSync(join(dir, "messages.db-wal"), "wal");
  writeFileSync(join(dir, "messages.db-shm"), "shm");
  writeFileSync(join(dir, "runtime.db"), "runtime");
  writeFileSync(join(dir, "bots.json"), "[]");
  writeFileSync(join(dir, "config.json"), "{}");
  mkdirSync(join(dir, "providers"));
  writeFileSync(join(dir, "providers", "keys.json"), "{\"openai\":\"sk-old\"}");
  writeFileSync(join(dir, DATA_DIR_LEASE_NAME), "{\"pid\":1}");
}

function seedUser(userData) {
  writeFileSync(join(userData, "credentials.bin"), "old keys");
  writeFileSync(join(userData, "cua-connection.json"), "{}");
  mkdirSync(join(userData, "cloud-sync"));
  writeFileSync(join(userData, "cloud-sync", "state.json"), "{}");
  writeFileSync(join(userData, "notes.txt"), "not app state");
}

function removeWith(lockedNames) {
  return (target) => {
    if (lockedNames.has(basename(target))) {
      const error = new Error("EPERM: operation not permitted, unlink '" + target + "'");
      error.code = "EPERM";
      throw error;
    }
    rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  };
}

test("the server child exits first, then its data folder, saved window state and marker are gone", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  const events = [];
  let duringStop = null;
  const reset = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => {
      events.push("stop");
      duringStop = { marker: existsSync(f.marker), data: existsSync(join(f.dataDir, "messages.db")) };
      return true;
    },
    clearSession: async () => { events.push("clear-window"); },
    relaunch: () => { events.push("relaunch"); },
    log: () => {},
  });
  const result = await reset.run();
  assert.deepEqual(result, { ok: true, pending: false, removed: 10 });
  // Intent was durable and the data was still intact while the server was being stopped.
  assert.deepEqual(duringStop, { marker: true, data: true });
  assert.deepEqual(events, ["stop", "clear-window", "relaunch"]);
  // Everything old is gone: databases, providers, bots, config, saved keys and identity.
  assert.deepEqual(readdirSync(f.dataDir), [DATA_DIR_LEASE_NAME]);
  for (const name of ["credentials.bin", "cua-connection.json", "cloud-sync"]) assert.equal(existsSync(join(f.userData, name)), false, name);
  // An unrelated file in userData and the main process's own live lease record are not user data to erase.
  assert.equal(readFileSync(join(f.userData, "notes.txt"), "utf8"), "not app state");
  assert.equal(existsSync(f.marker), false);
  assert.equal(readPendingReset(f.userData), null);
});

test("a file held open on Windows fails the first wipe visibly, keeps the marker, and the next start finishes it", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  const locked = new Set(["messages.db"]);
  const logs = [];
  let relaunched = 0;
  let cleared = 0;
  const first = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => true,
    remove: removeWith(locked),
    clearSession: async () => { cleared += 1; },
    relaunch: () => { relaunched += 1; },
    log: (line) => logs.push(line),
  });
  const failed = await first.run();
  assert.equal(failed.ok, false);
  assert.equal(failed.pending, true);
  assert.match(failed.error, /messages\.db: EPERM/);
  // Not reported as done: no relaunch, window state untouched, marker kept for recovery.
  assert.equal(relaunched, 0);
  assert.equal(cleared, 0);
  assert.equal(existsSync(join(f.userData, "credentials.bin")), true);
  assert.equal(existsSync(f.marker), true);
  const pending = readPendingReset(f.userData);
  assert.equal(pending.dataDir, resolve(f.dataDir));
  assert.ok(logs.some((line) => line.includes("messages.db stayed: EPERM")));
  // Other entries were already removed before the locked one failed: retry must cope with a partial folder.
  assert.equal(existsSync(join(f.dataDir, "messages.db")), true);
  assert.equal(existsSync(join(f.dataDir, "runtime.db")), false);
  assert.equal(existsSync(join(f.dataDir, "providers")), false);

  // The handle is released and the app starts again: no server is forked yet, so resume finishes everything.
  locked.clear();
  let stopCalls = 0;
  const nextStart = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => { stopCalls += 1; return true; },
    clearSession: async () => { cleared += 1; },
    log: () => {},
  });
  const finished = await nextStart.resume();
  assert.equal(finished.ok, true);
  assert.equal(finished.pending, false);
  assert.equal(finished.removed, 5); // messages.db + live lease record left from the first try + three saved state entries
  assert.equal(stopCalls, 0);
  assert.equal(cleared, 1);
  assert.deepEqual(readdirSync(f.dataDir), []);
  assert.equal(existsSync(join(f.userData, "credentials.bin")), false);
  assert.equal(existsSync(join(f.userData, "cua-connection.json")), false);
  assert.equal(existsSync(f.marker), false);
  assert.equal(relaunched, 0);
  // A second start finds nothing left to do and leaves the fresh installation alone.
  assert.deepEqual(await nextStart.resume(), { ok: true, pending: false, removed: 0 });
});

test("a server that did not stop keeps every file and the retry succeeds once it exits", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  let stopAttempts = 0;
  let relaunched = 0;
  let cleared = 0;
  const reset = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => { stopAttempts += 1; return stopAttempts > 1; },
    clearSession: async () => { cleared += 1; },
    relaunch: () => { relaunched += 1; },
    log: () => {},
  });
  const first = await reset.run();
  assert.equal(first.ok, false);
  assert.equal(first.pending, true);
  assert.match(first.error, /did not stop/);
  assert.equal(stopAttempts, 1);
  assert.equal(relaunched, 0);
  assert.equal(cleared, 0);
  assert.equal(existsSync(f.marker), true);
  assert.equal(readdirSync(f.dataDir).length, 8);

  const second = await reset.run();
  assert.equal(second.ok, true);
  assert.equal(second.pending, false);
  assert.equal(stopAttempts, 2);
  assert.equal(relaunched, 1);
  assert.equal(cleared, 1);
  assert.deepEqual(readdirSync(f.dataDir), [DATA_DIR_LEASE_NAME]);
  assert.equal(existsSync(f.marker), false);
});

test("an exit while the server is still stopping leaves the marker, and startup recovery removes a stale lease too", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  const interrupted = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: () => new Promise(() => {}), // the process dies before the child ever exits
    clearSession: async () => { assert.fail("must not clear the window while stopping"); },
    relaunch: () => { assert.fail("must not relaunch"); },
    log: () => {},
  });
  void interrupted.run();
  assert.equal(existsSync(f.marker), true);
  assert.equal(existsSync(join(f.dataDir, "messages.db")), true);
  assert.equal(pendingResetPath(f.userData), f.marker);

  const restarted = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => { assert.fail("startup recovery runs before a server exists"); },
    clearSession: async () => {},
    log: () => {},
  });
  const outcome = await restarted.resume();
  assert.equal(outcome.ok, true);
  assert.equal(outcome.pending, false);
  assert.deepEqual(readdirSync(f.dataDir), []);
  assert.equal(existsSync(join(f.userData, "credentials.bin")), false);
  assert.equal(existsSync(f.marker), false);
});

test("a window-storage failure is reported, keeps the marker, and is retried on the next start", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  let relaunched = 0;
  const reset = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => true,
    clearSession: async () => { throw new Error("session unavailable"); },
    relaunch: () => { relaunched += 1; },
    log: () => {},
  });
  const failed = await reset.run();
  assert.equal(failed.ok, false);
  assert.equal(failed.pending, true);
  assert.match(failed.error, /session unavailable/);
  assert.equal(relaunched, 0);
  assert.equal(existsSync(f.marker), true);
  assert.deepEqual(readdirSync(f.dataDir), [DATA_DIR_LEASE_NAME]);
  assert.equal(existsSync(join(f.userData, "credentials.bin")), false);

  const restarted = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => true,
    clearSession: async () => {},
    log: () => {},
  });
  const recovered = await restarted.resume();
  assert.equal(recovered.ok, true);
  assert.equal(recovered.pending, false);
  assert.equal(existsSync(f.marker), false);
  assert.deepEqual(readdirSync(f.dataDir), []);
});

test("a folder that is not MengBot's is never touched, and nothing is recorded or stopped for it", async (t) => {
  const f = fixture(t, "notes");
  writeFileSync(join(f.dataDir, "keep.txt"), "keep");
  let stopped = 0;
  const reset = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => { stopped += 1; return true; },
    log: () => {},
  });
  const result = await reset.run();
  assert.equal(result.ok, false);
  assert.equal(result.pending, false);
  assert.equal(stopped, 0);
  assert.equal(readdirSync(f.dataDir).join(","), "keep.txt");
  assert.equal(existsSync(f.marker), false);
  assert.equal(readPendingReset(f.userData), null);
});

test("ordinary relaunch only restarts the app: it never clears renderer state or data", () => {
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(main, /wipeRendererStateAfterReset/);
  const start = main.indexOf("function relaunchAfterDesktopRemoteChange()");
  const end = main.indexOf("\nipcMain.handle(\"desktop-remote:state\"", start);
  assert.ok(start > 0 && end > start, "relaunchAfterDesktopRemoteChange is still a standalone function");
  const source = main.slice(start, end);
  assert.doesNotMatch(source, /\b(factoryReset|desktopFactoryReset|remove|rmSync|unlinkSync|clearStorageData|clearCache|clearAuthCache|readdirSync|readFileSync)\b/);
  const calls = [];
  let scheduled = null;
  const context = {
    desktopShutdownStarted: false,
    process: { argv: ["electron", "app", "--mengbot-organization"] },
    app: { relaunch: (options) => calls.push(["relaunch", options.args]), quit: () => calls.push(["quit"]) },
    setTimeout: (fn, ms) => { scheduled = { fn, ms }; return { unref() {} }; },
  };
  runInNewContext(source + "\nrelaunchAfterDesktopRemoteChange(); relaunchAfterDesktopRemoteChange();", context);
  assert.equal(calls.length, 0, "nothing happens until the relaunch timer fires");
  assert.ok(scheduled && scheduled.ms > 0);
  scheduled.fn();
  assert.deepEqual(calls, [["relaunch", ["app", "--mengbot-organization"]], ["quit"]]);
  assert.equal(context.desktopShutdownStarted, true);
});

test("the desktop bridge demands the confirmation word before recording, stopping or wiping anything", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  const handlers = new Map();
  let stopped = 0;
  let relaunched = 0;
  const hooks = [];
  const app = { getPath: (name) => name === "userData" ? f.userData : join(f.base, "appdata"), quit: () => {} };
  const session = { defaultSession: { clearStorageData: async () => {}, clearCache: async () => {}, clearAuthCache: async () => {} } };
  const host = installDesktopFactoryReset({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    localOnly: (_channel, handler) => handler,
    requireMainWindowSender: () => {},
    app, session, path: { dirname: () => join(f.base, "install") },
    dialog: { showErrorBox: () => assert.fail("no startup error expected") },
    log: () => {},
    relaunch: () => { relaunched += 1; },
    getDataDir: () => f.dataDir,
    supervisor: { shutdown: async () => { stopped += 1; hooks.push("stop"); return true; } },
    onResetIntent: () => { hooks.push("suspend"); },
    releaseUserState: () => { hooks.push("release"); },
  });
  const reset = handlers.get("desktop:factory-reset");
  assert.equal(typeof reset, "function");
  for (const wrong of ["", undefined, "reset", "INITIALIZE-ALL-DATA"]) {
    const refused = await reset({}, wrong);
    assert.equal(refused.ok, false);
    assert.match(refused.error, /confirmation/);
  }
  assert.equal(stopped, 0);
  assert.equal(relaunched, 0);
  assert.equal(existsSync(f.marker), false);
  assert.equal(existsSync(join(f.dataDir, "messages.db")), true);

  const accepted = await reset({}, FACTORY_RESET_CONFIRMATION);
  assert.equal(accepted.ok, true);
  assert.equal(stopped, 1);
  assert.equal(relaunched, 1);
  assert.deepEqual(hooks, ["suspend", "stop", "release"], "intent suspends window state before stopping, and user state is released after the server exits");
  assert.deepEqual(readdirSync(f.dataDir), [DATA_DIR_LEASE_NAME]);
  assert.equal(existsSync(f.marker), false);
  assert.equal((await host.resumePendingOnStartup()), true);
});

test("a startup recovery that cannot finish shows an error and quits instead of starting on half-erased data", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  writeFileSync(f.marker, JSON.stringify({ version: 1, dataDir: resolve(f.dataDir), requestedAt: Date.now() }));
  const errors = [];
  let quits = 0;
  const app = { getPath: (name) => name === "userData" ? f.userData : join(f.base, "appdata"), quit: () => { quits += 1; } };
  const session = { defaultSession: { clearStorageData: async () => { throw new Error("storage busy"); }, clearCache: async () => {}, clearAuthCache: async () => {} } };
  const host = installDesktopFactoryReset({
    ipcMain: { handle: () => {} },
    localOnly: (_channel, handler) => handler,
    requireMainWindowSender: () => {},
    app, session, path: { dirname: () => join(f.base, "install") },
    dialog: { showErrorBox: (title, message) => errors.push([title, message]) },
    log: () => {},
    relaunch: () => {},
    getDataDir: () => f.dataDir,
    supervisor: { shutdown: async () => true },
  });
  assert.equal(await host.resumePendingOnStartup(), false);
  assert.equal(quits, 1);
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /could not finish resetting/);
  assert.match(errors[0][1], /storage busy/);
  assert.equal(existsSync(f.marker), true);
});
