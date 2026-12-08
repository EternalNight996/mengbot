import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  INSTALLER_SERVER_PORT,
  STORE_MIGRATED_FILES,
  STORE_SERVER_PORT,
  isStoreBuild,
  migrateLegacyUserData,
  resolveUserDataDir,
  storeUserDataDir,
} from "./store-data-dir.mjs";

/** Two folders: the installer profile a person already used, and this build's own profile folder. */
function scratch(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mb-store-data-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const legacyDir = path.join(root, "appData", "MengBot");
  const storeDir = storeUserDataDir(home);
  return { root, home, legacyDir, storeDir };
}

function installerProfile(legacyDir, files = ["credentials.bin", "window-state.json"]) {
  fs.mkdirSync(legacyDir, { recursive: true });
  for (const name of files) fs.writeFileSync(path.join(legacyDir, name), `installer ${name}`);
}

test("an installer build keeps the historical %APPDATA%\\MengBot folder and migrates nothing", (t) => {
  const { home, legacyDir } = scratch(t);
  installerProfile(legacyDir);
  const resolved = resolveUserDataDir({ homeDir: home, appDataDir: path.dirname(path.dirname(legacyDir)), legacyDir, store: false });
  assert.equal(resolved.dir, legacyDir);
  assert.equal(resolved.migrate, null, "nothing to carry over: the installer folder is the profile already");
});

test("without an explicit legacy folder the installer keeps its old <appData>\\MengBot path", (t) => {
  const { home } = scratch(t);
  const appDataDir = path.join(home, "appData");
  const resolved = resolveUserDataDir({ homeDir: home, appDataDir, store: false });
  assert.equal(resolved.dir, path.join(appDataDir, "MengBot"));
});

test("a Store build keeps userData in ~/.mengbot/app", (t) => {
  const { home, legacyDir } = scratch(t);
  const resolved = resolveUserDataDir({ homeDir: home, legacyDir, store: true });
  assert.equal(resolved.dir, path.join(home, ".mengbot", "app"));
  assert.equal(resolved.dir, storeUserDataDir(home));
});

test("a Store build with an empty folder carries the installer's profile files across", (t) => {
  const { home, legacyDir, storeDir } = scratch(t);
  installerProfile(legacyDir, STORE_MIGRATED_FILES.slice(0, 2));
  const resolved = resolveUserDataDir({ homeDir: home, legacyDir, store: true });
  assert.deepEqual(resolved.migrate, { fromDir: legacyDir, toDir: storeDir, files: STORE_MIGRATED_FILES });

  const carried = migrateLegacyUserData(resolved.migrate);
  assert.deepEqual(carried.migrated, ["credentials.bin", "window-state.json"]);
  assert.deepEqual(carried.skipped, ["open-at-login.json", "cloud-trial-notices.json"], "files the installer never wrote are skipped, not invented");
  assert.equal(readFileSync(path.join(storeDir, "credentials.bin"), "utf8"), "installer credentials.bin");
  assert.equal(carried.marker, true);
  for (const dir of [storeDir, legacyDir]) {
    const marker = readFileSync(path.join(dir, ".migrated"), "utf8");
    assert.match(marker, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z/, "the marker records when the copy happened");
    assert.match(marker, new RegExp(`source: ${legacyDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  }
});

test("a second migration copies nothing, leaves the person's own file alone and keeps the first marker", (t) => {
  const { home, legacyDir, storeDir } = scratch(t);
  installerProfile(legacyDir);
  const migration = resolveUserDataDir({ homeDir: home, legacyDir, store: true }).migrate;
  const first = migrateLegacyUserData(migration);
  assert.deepEqual(first.migrated, ["credentials.bin", "window-state.json"]);
  const firstMarker = readFileSync(path.join(storeDir, ".migrated"), "utf8");

  fs.writeFileSync(path.join(storeDir, "credentials.bin"), "the token saved in this build");
  const second = migrateLegacyUserData(migration);
  assert.deepEqual(second.migrated, []);
  assert.deepEqual(second.skipped, [...STORE_MIGRATED_FILES], "the two already there and the two the installer never wrote");
  assert.equal(second.marker, false, "the first migration's record is not rewritten");
  assert.equal(readFileSync(path.join(storeDir, ".migrated"), "utf8"), firstMarker);
  assert.equal(readFileSync(path.join(storeDir, "credentials.bin"), "utf8"), "the token saved in this build");
});

test("a Store build that already has state of its own migrates nothing", (t) => {
  const { home, legacyDir, storeDir } = scratch(t);
  installerProfile(legacyDir);
  fs.mkdirSync(storeDir, { recursive: true });
  fs.writeFileSync(path.join(storeDir, "credentials.bin"), "this build's own token");
  const resolved = resolveUserDataDir({ homeDir: home, legacyDir, store: true });
  assert.equal(resolved.dir, storeDir);
  assert.equal(resolved.migrate, null, "a used folder wins over the installer's older copy");
});

test("a missing installer folder is a fresh install, not a failure", (t) => {
  const { home, legacyDir, storeDir } = scratch(t);
  const resolved = resolveUserDataDir({ homeDir: home, legacyDir, store: true });
  assert.equal(resolved.migrate, null);
  const carried = migrateLegacyUserData({ fromDir: legacyDir, toDir: storeDir });
  assert.deepEqual(carried, { migrated: [], skipped: [], marker: false });
  assert.equal(fs.existsSync(legacyDir), false, "a fresh install is not given an empty installer profile");
  assert.equal(fs.existsSync(storeDir), false, "and no empty Store profile either");
});

test("one file that will not copy is skipped while the rest still arrive", (t) => {
  const { legacyDir, storeDir } = scratch(t);
  fs.mkdirSync(path.join(legacyDir, "credentials.bin"), { recursive: true });
  fs.writeFileSync(path.join(legacyDir, "window-state.json"), '{"width":1440}');
  const logged = [];
  const carried = migrateLegacyUserData({ fromDir: legacyDir, toDir: storeDir, log: (line) => logged.push(line) });
  assert.deepEqual(carried.migrated, ["window-state.json"]);
  assert.deepEqual(carried.skipped, ["credentials.bin", "open-at-login.json", "cloud-trial-notices.json"]);
  assert.equal(readFileSync(path.join(storeDir, "window-state.json"), "utf8"), '{"width":1440}');
  assert.equal(logged.length, 1);
  assert.match(logged[0], /credentials\.bin stayed behind/);
});

test("only a Windows Store package counts as a Store build", () => {
  assert.equal(isStoreBuild({ windowsStore: true }), true);
  assert.equal(isStoreBuild({ windowsStore: false }), false);
  assert.equal(isStoreBuild({}), false);
  assert.equal(isStoreBuild(undefined), false);
  assert.equal(isStoreBuild(), process.windowsStore === true);
});

test("main.mjs decides userData and the server port through this module", () => {
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  assert.match(main, /resolveUserDataDir\(\{[\s\S]{0,200}?store: isStoreBuild\(\),/);
  assert.match(main, /migrateLegacyUserData\(userDataMigration\)/);
  assert.match(main, /let SERVER_PORT = isStoreBuild\(\) \? STORE_SERVER_PORT : INSTALLER_SERVER_PORT;/);
  assert.notEqual(STORE_SERVER_PORT, INSTALLER_SERVER_PORT, "the two builds must not claim the same port");
});
