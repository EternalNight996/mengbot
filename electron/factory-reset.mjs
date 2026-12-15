// Desktop factory reset, owned by the Electron main process. The local server keeps its SQLite files open while it
// runs, so on Windows a wipe attempted inside the server (server/data/data-reset.ts) leaves every open file behind.
// Here the confirmed intent is written to a durable pending-reset marker in userData first, the server child is
// stopped and awaited, and only then are the data folder and this window's saved state removed. The marker is
// consumed only after everything succeeded: a failure is reported to the page, stays pending, and a later start
// finishes the cleanup before the server is forked again. Only this flow clears renderer state; an ordinary relaunch
// never does.
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DATA_DIR_LEASE_NAME } from "../shared/runtime/data-dir-lease.mjs";
import { emptyDataFolder, removeWithRetry, resettableDataDir } from "../shared/runtime/factory-reset.mjs";
import { CLOUD_SYNC_STATE_DIRS } from "../shared/runtime/cloud-files-dirs.mjs";

/** The word the page must send; the same one POST /api/data/reset requires. */
export const FACTORY_RESET_CONFIRMATION = "initialize-all-data";
/** Durable intent, kept beside credentials.bin in userData, never inside the folder being erased. */
export const PENDING_RESET_FILE = "factory-reset-pending.json";
/** What this window saved for the old installation; session storage (localStorage, IndexedDB, cookies) goes too.
 * The Files folders are the exact ones cloudTarget() opens (production and its staging counterpart). */
export const RENDERER_STATE_FILES = ["credentials.bin", "cua-connection.json", "last-run-version.json", "window-state.json", CLOUD_SYNC_STATE_DIRS.production, CLOUD_SYNC_STATE_DIRS.staging];
const RENDERER_STATE_ERROR = "MengBot could not clear its saved sign-in and window state.";
const RESTART_TO_RECOVER = "Quit and reopen MengBot to finish the reset.";

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

export function pendingResetPath(userData) {
  return join(resolve(userData), PENDING_RESET_FILE);
}

/** The pending reset record, or null when there is none. A record that exists but is damaged or from an unknown
 * version throws: callers fail closed and report it instead of starting on possibly half-erased data. */
export function readPendingReset(userData) {
  const file = pendingResetPath(userData);
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  const damaged = (why) => new Error("The pending factory reset record at " + file + " is " + why + ".");
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw damaged("damaged (not valid JSON)"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw damaged("damaged");
  if (parsed.version !== 1) throw damaged("from an unknown version");
  if (typeof parsed.dataDir !== "string" || parsed.dataDir.length === 0 || parsed.dataDir !== resolve(parsed.dataDir) || !resettableDataDir(parsed.dataDir)) throw damaged("damaged (invalid data folder)");
  return { version: 1, dataDir: parsed.dataDir, requestedAt: Number.isFinite(parsed.requestedAt) ? parsed.requestedAt : 0 };
}

/** Written whole and renamed into place, so an exit mid-write leaves either the old record or the complete new one. */
function writePendingReset(userData, marker) {
  const file = pendingResetPath(userData);
  const temporary = file + "." + process.pid + ".tmp";
  try {
    writeFileSync(temporary, JSON.stringify(marker) + "\n", { flag: "w", mode: 0o600, flush: true });
    renameSync(temporary, file);
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* never created */ }
    throw error;
  }
}

function consumePendingReset(userData) {
  try {
    unlinkSync(pendingResetPath(userData));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

/**
 * @param {object} deps
 * @param {string} deps.userData Electron userData folder (marker + renderer state files live here).
 * @param {string|null} [deps.appData] Electron appData folder; with platform win32 used to find an older per-user install.
 * @param {string} [deps.executableDir] Folder of the running executable; never removed as a "legacy install".
 * @param {NodeJS.Platform} [deps.platform] Defaults to process.platform.
 * @param {() => string} deps.dataDir The local server's data folder right now.
 * @param {() => Promise<boolean>} deps.stopServer Stops the local server child and resolves true only once it exited.
 * @param {() => void} [deps.onResetIntent] Runs once the intent is durable, before the server stops (e.g. stop saving old window state).
 * @param {() => void | Promise<void>} [deps.releaseUserState] Releases handles this process holds under userData
 *   (at least the Files SQLite state) before any saved state is erased. A rejection fails the wipe without relaunching.
 * @param {() => Promise<void>} [deps.clearSession] Clears cookies/localStorage/IndexedDB/cache of the default session.
 * @param {() => void} [deps.relaunch] Restarts the app after a successful wipe.
 * @param {(line: string) => void} [deps.log]
 * @param {(target: string) => void} [deps.remove] Test seam for a file system removal that can fail; defaults to the
 *   shared runtime's bounded-retry removal (one policy for main, startup recovery and the standalone server).
 */
export function createDesktopFactoryReset({ userData, appData = null, executableDir = "", platform = process.platform, dataDir, stopServer, onResetIntent = () => {}, releaseUserState = () => {}, clearSession = async () => {}, relaunch = () => {}, log = () => {}, remove = removeWithRetry }) {
  const home = resolve(userData);
  let inflight = null;

  /** Empties the folder and the window state for a recorded intent. The marker is removed last. */
  async function cleanup(marker, { preserveLease }) {
    const target = marker.dataDir;
    if (!resettableDataDir(target)) {
      return { ok: false, removed: 0, error: "Refusing to erase a folder that is not MengBot's data folder." };
    }
    try {
      await releaseUserState();
    } catch (error) {
      log("factory reset: could not release saved user state: " + errorText(error));
      return { ok: false, removed: 0, error: "MengBot could not release its saved Files sync state: " + errorText(error) + ". " + RESTART_TO_RECOVER };
    }
    let removed = 0;
    if (existsSync(target)) {
      // While this process lives it owns the data-directory lease record: that lock is not old user data and the
      // relaunched app's handover depends on it. At startup no server is running yet, so a stale record goes too.
      const emptied = emptyDataFolder(target, { preserve: preserveLease ? [DATA_DIR_LEASE_NAME] : [], remove });
      removed += emptied.removed;
      for (const stay of emptied.stayed) log("factory reset: " + stay.name + " stayed: " + stay.error);
      if (emptied.stayed.length > 0) {
        return { ok: false, removed, error: "Some MengBot data could not be removed: " + emptied.stayed.map(({ name, error }) => name + ": " + error).join("; ") + ". " + RESTART_TO_RECOVER };
      }
    }
    const stateFailures = [];
    for (const name of RENDERER_STATE_FILES) {
      const saved = join(home, name);
      if (!existsSync(saved)) continue;
      try {
        remove(saved);
        removed += 1;
      } catch (error) {
        log("factory reset: " + name + " stayed: " + errorText(error));
        stateFailures.push(name + ": " + errorText(error));
      }
    }
    // An older per-user Windows install keeps its resources under Programs\mengbot. It is not the copy now running
    // (that one lives elsewhere), so its leftovers go too; a locked file stays and is simply skipped.
    if (platform === "win32" && appData) {
      const legacyInstall = join(dirname(resolve(appData)), "Programs", "mengbot");
      if (resolve(legacyInstall) !== resolve(executableDir)) {
        try { if (existsSync(legacyInstall)) remove(legacyInstall); } catch (error) { log("factory reset: legacy install stayed: " + errorText(error)); }
      }
    }
    try {
      await clearSession();
    } catch (error) {
      stateFailures.push("window storage: " + errorText(error));
    }
    if (stateFailures.length > 0) {
      return { ok: false, removed, error: RENDERER_STATE_ERROR + " " + stateFailures.join("; ") + ". " + RESTART_TO_RECOVER };
    }
    try {
      consumePendingReset(home);
    } catch (error) {
      return { ok: false, removed, error: "MengBot removed its data but could not clear the pending reset record: " + errorText(error) + ". " + RESTART_TO_RECOVER };
    }
    return { ok: true, removed };
  }

  async function executeRun() {
    let target;
    try {
      target = resolve(dataDir());
    } catch (error) {
      return { ok: false, pending: false, error: "MengBot could not find its data folder: " + errorText(error) };
    }
    if (!resettableDataDir(target)) return { ok: false, pending: false, error: "Refusing to erase a folder that is not MengBot's data folder." };
    let existing;
    try {
      existing = readPendingReset(home);
    } catch (error) {
      return { ok: false, pending: true, error: "MengBot could not read its pending factory reset record: " + errorText(error) };
    }
    if (existing && existing.dataDir !== target) {
      return { ok: false, pending: true, error: "A previous factory reset is still pending for another data folder. Restart MengBot to finish it first." };
    }
    const marker = { version: 1, dataDir: target, requestedAt: Date.now() };
    try {
      writePendingReset(home, marker);
    } catch (error) {
      log("factory reset: could not record the pending reset: " + errorText(error));
      return { ok: false, pending: false, error: "MengBot could not record the factory reset: " + errorText(error) };
    }
    try {
      onResetIntent();
    } catch (error) {
      log("factory reset: could not suspend saved window state: " + errorText(error));
    }
    let stopped = false;
    try {
      stopped = await stopServer();
    } catch (error) {
      log("factory reset: stopping the server failed: " + errorText(error));
    }
    if (!stopped) {
      return { ok: false, pending: true, error: "MengBot's background service did not stop, so nothing was removed. Close MengBot and open it again to finish the reset." };
    }
    let result;
    try {
      result = await cleanup(marker, { preserveLease: true });
    } catch (error) {
      log("factory reset: cleanup failed: " + errorText(error));
      result = { ok: false, removed: 0, error: "Some MengBot data could not be removed: " + errorText(error) + ". " + RESTART_TO_RECOVER };
    }
    if (!result.ok) return { ok: false, pending: true, removed: result.removed, error: result.error };
    log("factory reset: removed " + result.removed + " entries from " + target + "; restarting");
    try {
      relaunch();
    } catch (error) {
      log("factory reset: relaunch failed: " + errorText(error));
    }
    return { ok: true, pending: false, removed: result.removed };
  }

  return {
    /** Desktop reset request: marker -> stop server -> wipe -> consume marker -> relaunch. Runs at most once at a time. */
    run() {
      if (!inflight) inflight = executeRun().finally(() => { inflight = null; });
      return inflight;
    },
    /** Startup recovery: finishes a reset interrupted after its marker was written. No server has been forked yet. */
    async resume() {
      let marker;
      try {
        marker = readPendingReset(home);
      } catch (error) {
        return { ok: false, pending: true, error: "MengBot could not read its pending reset: " + errorText(error) };
      }
      if (!marker) return { ok: true, pending: false, removed: 0 };
      log("factory reset: finishing the pending reset of " + marker.dataDir);
      let result;
      try {
        result = await cleanup(marker, { preserveLease: false });
      } catch (error) {
        log("factory reset: startup cleanup failed: " + errorText(error));
        result = { ok: false, removed: 0, error: "Some MengBot data could not be removed: " + errorText(error) };
      }
      if (!result.ok) return { ok: false, pending: true, removed: result.removed, error: result.error };
      log("factory reset: finished the pending reset; removed " + result.removed + " entries");
      return { ok: true, pending: false, removed: result.removed };
    },
  };
}

/**
 * Thin Electron wiring for main.mjs: owns the IPC channel, the server stop, the default session clear and the
 * startup hook. ipcMain, localOnly, requireMainWindowSender, app, session, path, dialog, the supervised server and
 * the ordinary relaunch are handed in by main; the destructive logic stays in createDesktopFactoryReset.
 */
export function installDesktopFactoryReset({ ipcMain, localOnly, requireMainWindowSender, app, session, path, dialog, log = () => {}, relaunch, getDataDir, supervisor, onResetIntent = () => {}, releaseUserState = () => {} }) {
  const reset = createDesktopFactoryReset({
    userData: app.getPath("userData"),
    appData: app.getPath("appData"),
    executableDir: path.dirname(process.execPath),
    platform: process.platform,
    dataDir: getDataDir,
    // The supervisor owns its child (including a replacement still in its boot probe) and waits for that same child
    // again after a stop attempt that timed out; main never guesses from its last ready process.
    stopServer: () => supervisor.shutdown(),
    onResetIntent,
    releaseUserState,
    clearSession: async () => {
      const current = session.defaultSession;
      await current.clearStorageData();
      await current.clearCache();
      await current.clearAuthCache();
    },
    relaunch,
    log,
  });
  ipcMain.handle("desktop:factory-reset", localOnly("desktop:factory-reset", async (event, confirmation) => {
    requireMainWindowSender(event);
    if (confirmation !== FACTORY_RESET_CONFIRMATION) return { ok: false, pending: false, error: "Factory reset needs its confirmation." };
    return reset.run();
  }));
  return {
    run: () => reset.run(),
    resume: () => reset.resume(),
    /** Before the lease and the server: finish an interrupted reset, or refuse to start on half-erased data. */
    async resumePendingOnStartup() {
      const outcome = await reset.resume();
      if (outcome.ok) return true;
      log("factory reset: startup recovery failed: " + outcome.error);
      if (outcome.pending) {
        dialog.showErrorBox("MengBot could not finish resetting this computer", outcome.error + "\n\nClose any other program using MengBot's folders, then open MengBot again to finish the reset.");
        app.quit();
        return false;
      }
      return true;
    },
  };
}
