import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";

import { DATA_DIR_LEASE_NAME } from "../shared/runtime/data-dir-lease.mjs";
import { installCloudFiles } from "./cloud-sync-main.mjs";
import { openSyncState } from "./cloud-sync-state.mjs";
import {
  createDesktopFactoryReset,
  PENDING_RESET_FILE,
  readPendingReset,
} from "./factory-reset.mjs";

function fixture(t, name = ".mengbot") {
  const base = mkdtempSync(join(tmpdir(), "mengbot-reset-cloud-state-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const userData = join(base, "user-data");
  const dataDir = join(base, name);
  mkdirSync(userData, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  return { base, userData, dataDir, marker: join(userData, PENDING_RESET_FILE) };
}

function seedData(dir) {
  writeFileSync(join(dir, "messages.db"), "old conversations");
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
  mkdirSync(join(userData, "cloud-sync"), { recursive: true });
  mkdirSync(join(userData, "cloud-sync-staging"), { recursive: true });
  writeFileSync(join(userData, "notes.txt"), "not app state");
}

function realRemove(target) {
  rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
}

test("runtime reset releases the real Files SQLite handle before deleting cloud-sync (production and staging)", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  // The real Files installer main uses: it opens userData/cloud-sync/state.db with node:sqlite immediately.
  const installed = installCloudFiles({
    app: { getPath: (name) => name === "userData" ? f.userData : join(f.base, name) },
    ipcMain: { handle: () => {} }, dialog: {}, shell: { trashItem: async () => {} }, powerMonitor: { on: () => {} },
    fetch: async () => { throw new Error("offline"); }, localWorkspaceOnly: (_channel, handler) => handler, send: () => {},
    cloudOrigin: () => null, cloudAccount: () => ({ openDashboard: async () => {} }), localDataDir: join(f.dataDir), stateDir: "cloud-sync",
  });
  let stateClosed = false;
  assert.equal(existsSync(join(f.userData, "cloud-sync", "state.db")), true, "Files opened its real SQLite state");
  writeFileSync(join(f.userData, "cloud-sync-staging", "state.db"), "old staging database");
  t.after(() => { if (!stateClosed) { try { installed.close(); } catch {} } });
  const events = [];
  const removed = [];
  const reset = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    onResetIntent: () => { events.push("intent"); },
    stopServer: async () => { events.push("stop"); return true; },
    releaseUserState: () => { events.push("release"); installed.close(); installed.close(); stateClosed = true; },
    clearSession: async () => { events.push("clear-window"); },
    relaunch: () => { events.push("relaunch"); },
    remove: (target) => {
      const name = basename(target);
      if (name === "cloud-sync" || name === "cloud-sync-staging") {
        assert.equal(stateClosed, true, "the Files database must be closed before its folder is removed");
        removed.push(name);
      }
      realRemove(target);
    },
    log: () => {},
  });
  const result = await reset.run();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.pending, false);
  assert.deepEqual(events, ["intent", "stop", "release", "clear-window", "relaunch"]);
  assert.deepEqual(removed.sort(), ["cloud-sync", "cloud-sync-staging"]);
  assert.equal(existsSync(join(f.userData, "cloud-sync")), false);
  assert.equal(existsSync(join(f.userData, "cloud-sync-staging")), false);
  assert.equal(existsSync(join(f.userData, "credentials.bin")), false);
  assert.equal(readFileSync(join(f.userData, "notes.txt"), "utf8"), "not app state");
  assert.deepEqual(readdirSync(f.dataDir), [DATA_DIR_LEASE_NAME]);
  assert.equal(existsSync(f.marker), false);
  assert.equal(readPendingReset(f.userData), null);
});

test("on Windows an open Files state database really blocks folder deletion until it is released", { skip: process.platform !== "win32" }, (t) => {
  const f = fixture(t);
  mkdirSync(join(f.userData, "cloud-sync"), { recursive: true });
  const dir = join(f.userData, "cloud-sync");
  const state = openSyncState(join(dir, "state.db"));
  let closed = false;
  t.after(() => { if (!closed) { try { state.close(); } catch {} } rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  assert.throws(() => realRemove(dir), (error) => error?.code === "EPERM" || error?.code === "EBUSY" || error?.code === "EACCES");
  state.close();
  closed = true;
  assert.doesNotThrow(() => realRemove(dir));
  assert.equal(existsSync(dir), false);
});

test("an interrupted reset is finished by the next start before Files opens its SQLite state again", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  const stateFile = join(f.userData, "cloud-sync", "state.db");
  const oldState = openSyncState(stateFile);
  let oldClosed = false;
  oldState.setMeta("folder", "old-base");
  t.after(() => { if (!oldClosed) { try { oldState.close(); } catch {} } });
  const first = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: () => new Promise(() => {}), // the process dies before the server child exits
    releaseUserState: () => { oldState.close(); oldClosed = true; },
    relaunch: () => assert.fail("an interrupted process cannot relaunch"),
    log: () => {},
  });
  void first.run();
  assert.equal(existsSync(f.marker), true);
  // The old process is gone, so the OS released its handle. The new process has not opened cloud-sync yet.
  oldState.close();
  oldClosed = true;
  let filesOpened = false;
  const restarted = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => { assert.fail("startup recovery runs before any server child exists"); },
    // At startup main's cloudSync is still null: releasing its state is a no-op and nothing is open yet.
    releaseUserState: () => { assert.equal(filesOpened, false); },
    clearSession: async () => {},
    log: () => {},
  });
  const outcome = await restarted.resume();
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(outcome.pending, false, "the consumed marker leaves nothing pending");
  assert.equal(existsSync(join(f.userData, "cloud-sync")), false);
  assert.equal(existsSync(f.marker), false);
  assert.equal(existsSync(join(f.dataDir, "messages.db")), false);
  // Only now may startup open Files; it creates a fresh database without the old base record.
  filesOpened = true;
  const fresh = openSyncState(stateFile);
  try {
    fresh.setMeta("folder", "new-base");
    assert.equal(fresh.meta("folder"), "new-base");
    assert.equal(fresh.base("folder").size, 0);
  } finally {
    fresh.close();
  }
});

test("a failed release of the Files state is reported, keeps the marker and files, never relaunches, and can be retried", async (t) => {
  const f = fixture(t);
  seedData(f.dataDir);
  seedUser(f.userData);
  const state = openSyncState(join(f.userData, "cloud-sync", "state.db"));
  let closed = false;
  t.after(() => { if (!closed) { try { state.close(); } catch {} } });
  let failRelease = true;
  let relaunched = 0;
  let cleared = 0;
  const reset = createDesktopFactoryReset({
    userData: f.userData,
    dataDir: () => f.dataDir,
    stopServer: async () => true,
    releaseUserState: () => {
      if (failRelease) throw new Error("database is locked");
      state.close();
      closed = true;
    },
    clearSession: async () => { cleared += 1; },
    relaunch: () => { relaunched += 1; },
    log: () => {},
  });
  const failed = await reset.run();
  assert.equal(failed.ok, false);
  assert.equal(failed.pending, true);
  assert.match(failed.error, /could not release its saved Files sync state: database is locked/);
  assert.match(failed.error, /Quit and reopen MengBot to finish the reset/);
  assert.equal(relaunched, 0);
  assert.equal(cleared, 0);
  assert.equal(existsSync(f.marker), true);
  assert.equal(existsSync(join(f.dataDir, "messages.db")), true);
  assert.equal(existsSync(join(f.dataDir, "providers")), true);
  assert.equal(existsSync(join(f.userData, "credentials.bin")), true);
  assert.equal(existsSync(join(f.userData, "cloud-sync", "state.db")), true);
  assert.equal(readPendingReset(f.userData).dataDir, resolve(f.dataDir));

  // Same-session retry after the lock clears: release succeeds, then everything is erased and the marker consumed.
  failRelease = false;
  const retried = await reset.run();
  assert.equal(retried.ok, true, JSON.stringify(retried));
  assert.equal(retried.pending, false);
  assert.equal(relaunched, 1);
  assert.equal(cleared, 1);
  assert.equal(existsSync(f.marker), false);
  assert.equal(existsSync(join(f.userData, "cloud-sync")), false);
  assert.equal(existsSync(join(f.dataDir, "messages.db")), false);
});

test("a damaged or unknown-version pending reset record fails closed without deleting or overwriting anything", async (t) => {
  const cases = [
    ["not json at all", "{not json"],
    ["unknown version", "placeholder"],
    ["invalid data folder", "placeholder"],
  ];
  for (const [label, raw] of cases) {
    const f = fixture(t);
    seedData(f.dataDir);
    seedUser(f.userData);
    writeFileSync(join(f.userData, "cloud-sync", "state.db"), "old database");
    let contents = raw;
    if (label === "unknown version") contents = JSON.stringify({ version: 2, dataDir: resolve(f.dataDir), requestedAt: 1 });
    if (label === "invalid data folder") contents = JSON.stringify({ version: 1, dataDir: resolve(tmpdir(), "shared"), requestedAt: 1 });
    writeFileSync(f.marker, contents);
    let stopped = 0;
    let relaunched = 0;
    let cleared = 0;
    const reset = createDesktopFactoryReset({
      userData: f.userData,
      dataDir: () => f.dataDir,
      stopServer: async () => { stopped += 1; return true; },
      releaseUserState: () => { cleared += 1; },
      relaunch: () => { relaunched += 1; },
      log: () => {},
    });
    assert.throws(() => readPendingReset(f.userData), /damaged|unknown version/, label);
    const startup = await reset.resume();
    assert.equal(startup.ok, false, label);
    assert.equal(startup.pending, true, label);
    assert.match(startup.error, /damaged|unknown version/, label);
    const manual = await reset.run();
    assert.equal(manual.ok, false, label);
    assert.equal(manual.pending, true, label);
    assert.match(manual.error, /could not read its pending factory reset record/, label);
    assert.equal(stopped, 0, label);
    assert.equal(cleared, 0, label);
    assert.equal(relaunched, 0, label);
    assert.equal(readFileSync(f.marker, "utf8"), contents, label);
    assert.equal(existsSync(join(f.dataDir, "messages.db")), true, label);
    assert.equal(existsSync(join(f.userData, "credentials.bin")), true, label);
    assert.equal(existsSync(join(f.userData, "cloud-sync", "state.db")), true, label);
  }
});

test("main opens Files' SQLite state only in whenReady, after pending reset recovery has succeeded", () => {
  const source = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  const file = ts.createSourceFile("main.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const ancestors = (node) => { const chain = []; for (let at = node.parent; at; at = at.parent) chain.push(at); return chain; };
  let whenReady = null;
  const installCalls = [];
  const desktopInstallCalls = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && node.expression.text === "installCloudFiles") installCalls.push(node);
      if (ts.isIdentifier(node.expression) && node.expression.text === "installDesktopCloudFiles") desktopInstallCalls.push(node);
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "then" && node.expression.expression.getText(file) === "app.whenReady()") {
        const callback = node.arguments[0];
        assert.ok(callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)), "whenReady still has a function callback");
        whenReady = callback;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(whenReady, "main still boots in app.whenReady().then(...)");
  assert.equal(installCalls.length, 1, "installCloudFiles has exactly one call site");
  const installOwner = ancestors(installCalls[0]).find((node) => ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node));
  assert.ok(installOwner && ts.isFunctionDeclaration(installOwner) && installOwner.name?.text === "installDesktopCloudFiles",
    "installCloudFiles is only called inside installDesktopCloudFiles, never while main.mjs is loading");
  assert.equal(installOwner.parent, file, "installDesktopCloudFiles is a top-level function declaration");
  assert.equal(desktopInstallCalls.length, 1, "installDesktopCloudFiles is invoked once");
  assert.ok(ancestors(desktopInstallCalls[0]).includes(whenReady), "the Files service is created from the whenReady callback");
  const callbackStatements = whenReady.body.statements;
  const installStatement = callbackStatements.find((statement) => ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression)
    && ts.isIdentifier(statement.expression.expression) && statement.expression.expression.text === "installDesktopCloudFiles");
  assert.ok(installStatement, "creating Files is a direct whenReady step");

  let resumeCall = null;
  const cloudStateUses = [];
  const inside = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "resumePendingOnStartup") resumeCall = node;
    if (ts.isIdentifier(node) && (node.text === "cloudSync" || node.text === "ensureCloudAccount") && node.getStart(file) > whenReady.getStart(file) && node.getEnd() <= whenReady.getEnd()) {
      // Ignore the declaration/parameter positions of nested helpers; only real reads/calls in the callback count.
      const parent = node.parent;
      if (!(ts.isVariableDeclaration(parent) && parent.name === node) && !(ts.isFunctionDeclaration(parent))) cloudStateUses.push(node);
    }
    ts.forEachChild(node, inside);
  };
  inside(whenReady);
  assert.ok(resumeCall, "whenReady awaits desktopFactoryReset.resumePendingOnStartup()");
  assert.ok(ts.isAwaitExpression(resumeCall.parent), "resumePendingOnStartup is awaited");
  const ifStatement = ancestors(resumeCall).find((node) => ts.isIfStatement(node));
  assert.ok(ifStatement && ifStatement.thenStatement && ts.isReturnStatement(ifStatement.thenStatement), "a failed startup recovery returns before any service starts");
  assert.ok(typeof installStatement.pos === "number" && installStatement.getStart(file) > resumeCall.getEnd(), "Files opens after resumePendingOnStartup's awaited call");
  assert.ok(cloudStateUses.length > 0, "the callback later starts or uses Files");
  const firstUse = Math.min(...cloudStateUses.map((node) => node.getStart(file)));
  assert.ok(installStatement.getStart(file) < firstUse, "no Files/Cloud account state is touched before installDesktopCloudFiles()");
  // The startup call must also come before the Cloud account restore that can synchronously report accountChanged.
  const accountRestore = [...source.matchAll(/cloudAccountStarted\s*=\s*ensureCloudAccount\(\)/g)].map((m) => m.index ?? 0).filter((at) => at > whenReady.getStart(file) && at < whenReady.getEnd());
  assert.ok(accountRestore.length > 0);
  assert.ok(installStatement.getStart(file) < Math.min(...accountRestore), "Files is installed before the Cloud account starts restoring");
});
