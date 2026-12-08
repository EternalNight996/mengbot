// The Store's rule (policy 10.2.5): an app sold there updates through the Store, never from inside itself. The real
// updater runs here against a stand-in Electron, and the assertions ask it through the channel its own page reads.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const handled = new Map();
globalThis.__mbStoreTestElectron = {
  app: {
    isPackaged: true,
    getPath: () => "/unused-updater-store-test",
    getVersion: () => "1.0.0",
    hide: () => {},
    relaunch: () => assert.fail("a Store build relaunches nothing"),
    quit: () => assert.fail("a Store build quits nothing"),
  },
  clipboard: { writeText: () => assert.fail("a Store build copies no install command") },
  ipcMain: { handle: (channel, handler) => handled.set(channel, handler) },
};

// Electron is not a dependency of these tests: the loader hands the module above to everything that imports "electron".
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: "mengbot-store-test:electron", shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url !== "mengbot-store-test:electron") return nextLoad(url, context);
    return {
      format: "module",
      shortCircuit: true,
      source: [
        "const stub = globalThis.__mbStoreTestElectron;",
        "export const app = stub.app;",
        "export const clipboard = stub.clipboard;",
        "export const ipcMain = stub.ipcMain;",
        "export default stub;",
      ].join("\n"),
    };
  },
});

/** A fresh updater module (the query busts the module cache) wired to the IPC channels its page uses. */
async function updaterWithIpc(tag) {
  handled.clear();
  const updater = await import(`./updater.mjs?${tag}`);
  updater.registerUpdaterIpc({ pageAllowed: () => true });
  return { updater, state: () => handled.get("update:get-state")({}) };
}

test("a Store build stays idle, says the Store manages it, and checks nothing", async (t) => {
  const had = Object.hasOwn(process, "windowsStore");
  process.windowsStore = true;
  t.after(() => { if (had) process.windowsStore = false; else delete process.windowsStore; });
  const { updater, state } = await updaterWithIpc("store");
  updater.startUpdater();
  assert.deepEqual(await state(), { status: "idle", store: true }, "idle, and flagged so the UI never calls it up to date");
  assert.equal(await handled.get("update:check")({}), undefined, "no coordinator exists to ask the feed");
  assert.equal(await handled.get("update:install")({}), undefined, "nothing was downloaded to install");
});

test("a build outside the Store keeps the update it has today", async (t) => {
  delete process.windowsStore;
  const resources = mkdtempSync(join(tmpdir(), "mb-store-proof-"));
  const had = Object.hasOwn(process, "resourcesPath");
  const before = process.resourcesPath;
  process.resourcesPath = resources;
  t.after(() => {
    if (had) process.resourcesPath = before; else delete process.resourcesPath;
    rmSync(resources, { recursive: true, force: true });
  });
  const { updater, state } = await updaterWithIpc("plain");
  updater.startUpdater();
  // No app-update.yml in a fork's resources: idle, as before, and without the Store flag the UI keys off.
  assert.deepEqual(await state(), { status: "idle" });
});
