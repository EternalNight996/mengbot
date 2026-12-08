// A Store (MSIX/AppX) build runs under a different package identity from the website installer, so it shares neither the
// installer's virtualized %APPDATA% profile nor its fixed local server port. Every decision here is a pure function over
// the paths it is given: no Electron API, so it is unit-testable without an app process.
import fs from "node:fs";
import path from "node:path";

/** Written into both folders of a migration, so a later launch can tell the copy already happened. */
const MARKER_NAME = ".migrated";

/** The installer profile files a Store build takes over; bots, sessions, SQLite and workspaces live in ~/.mengbot. */
export const STORE_MIGRATED_FILES = Object.freeze([
  "credentials.bin",
  "window-state.json",
  "open-at-login.json",
  "cloud-trial-notices.json",
]);

export const INSTALLER_SERVER_PORT = 8799;
export const STORE_SERVER_PORT = 8798;

/** Electron sets process.windowsStore only for a Windows Store package, the one case with a virtualized profile. */
export function isStoreBuild(source = process) {
  return source?.windowsStore === true;
}

/** Chromium's userData sits in the package's LocalCache there, so this build keeps its own files in the home folder. */
export function storeUserDataDir(homeDir) {
  return path.join(homeDir, ".mengbot", "app");
}

/** An existing folder with entries of its own has already been used, so its files win over the installer's older copy. */
function hasEntries(dir) {
  try {
    return fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function writeMarker(dir, fromDir, now) {
  const file = path.join(dir, MARKER_NAME);
  if (fs.existsSync(file)) return false;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, `${now()}\nsource: ${fromDir}\n`);
  return true;
}

/**
 * Copies the named profile files from the installer folder into this build's folder, once.
 *
 * Idempotent: a file already present at the target is left alone, so a second launch neither recopies nor overwrites.
 * A missing source folder is a fresh install, not an error. One unreadable file lands in skipped and the rest still copy,
 * because a profile file is never worth failing a launch over.
 *
 * @param {{ fromDir?: string, toDir?: string, files?: readonly string[], log?: (line: string) => void,
 *   now?: () => string }} [options]
 * @returns {{ migrated: string[], skipped: string[], marker: boolean }}
 */
export function migrateLegacyUserData({ fromDir, toDir, files = STORE_MIGRATED_FILES, log, now = () => new Date().toISOString() } = {}) {
  const nothing = { migrated: [], skipped: [], marker: false };
  if (!fromDir || !toDir || !isDirectory(fromDir)) return nothing;
  const migrated = [];
  const skipped = [];
  for (const name of files) {
    const source = path.join(fromDir, name);
    const target = path.join(toDir, name);
    try {
      if (!fs.existsSync(source)) {
        skipped.push(name);
        continue;
      }
      if (fs.existsSync(target)) {
        skipped.push(name);
        continue;
      }
      fs.mkdirSync(toDir, { recursive: true });
      // COPYFILE_EXCL makes the "already there" check above advisory only: a racing writer still cannot clobber the target.
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
      migrated.push(name);
    } catch (error) {
      skipped.push(name);
      log?.(`store userData: ${name} stayed behind (${error?.message ?? error})`);
    }
  }
  let marker = false;
  for (const dir of [toDir, fromDir]) {
    try {
      marker = writeMarker(dir, fromDir, now) || marker;
    } catch (error) {
      log?.(`store userData: no ${MARKER_NAME} marker in ${dir} (${error?.message ?? error})`);
    }
  }
  return { migrated, skipped, marker };
}

/**
 * The userData folder this build uses, plus the one-time migration it implies.
 *
 * A Store build starts with an empty folder under the home directory and pulls the installer's profile files across; every
 * other build keeps the historical %APPDATA%\\MengBot folder and migrates nothing.
 *
 * @param {{ homeDir: string, appDataDir?: string, legacyDir?: string, store?: boolean,
 *   exists?: (dir: string) => boolean, hasState?: (dir: string) => boolean }} options
 * @returns {{ dir: string, migrate: null | { fromDir: string, toDir: string, files: readonly string[] } }}
 */
export function resolveUserDataDir({ homeDir, appDataDir, legacyDir, store = false, exists = fs.existsSync, hasState = hasEntries }) {
  const installerDir = legacyDir ?? (appDataDir ? path.join(appDataDir, "MengBot") : null);
  if (!store) return { dir: installerDir, migrate: null };
  const dir = storeUserDataDir(homeDir);
  const storeHasOwnState = exists(dir) && hasState(dir);
  const migrate = installerDir && !storeHasOwnState && exists(installerDir)
    ? { fromDir: installerDir, toDir: dir, files: STORE_MIGRATED_FILES }
    : null;
  return { dir, migrate };
}
