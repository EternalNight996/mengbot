// Where the DeepSeek Harness desktop app keeps the CLI it ships with, and how to tell its copy from the person's own.
//
// The app bundles a full `dsh` CLI under its resources; the person may also have the same tool from npm. Both are one
// engine kind of thing but two different executables, so the app's copy is found by path here and named on its own card.
// Nothing here starts the app: it is a look at the installation folders and one path comparison.
import { existsSync, realpathSync } from "node:fs";
import { normalize, posix, resolve, win32 } from "node:path";

import { normalizePathText } from "../../shared/same-path.ts";
import { CLIENT_INSTALL_PAGE } from "../../shared/client-employee.ts";

/** The vendor’s own page for the app: the only install route a GUI-distributed engine can offer. */
export const DSH_DESKTOP_DOWNLOAD_URL: string = CLIENT_INSTALL_PAGE.dshDesktop ?? "https://github.com/deepseek-ai/deepseek-harness";

/** Points the engine at an installation somewhere else; tests use it to stand a stub in for the app. */
export const DSH_DESKTOP_CLI_ENV = "MENGBOT_DSH_DESKTOP_CLI";

const APP_FOLDER = "DeepSeek Harness";
/** Inside the installed app, where its runtime keeps the CLI: `dsh.cmd` on Windows, `dsh` elsewhere. */
const CLI_IN_APP = ["resources", "runtime", "cli", "bin"];

export interface DshDesktopLookup {
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  /** Test seam: what counts as an existing file. */
  exists?: (path: string) => boolean;
}

/** Every place this platform installs the app into, most likely first. */
export function dshDesktopCliCandidates(options: DshDesktopLookup = {}): string[] {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const bin = platform === "win32" ? "dsh.cmd" : "dsh";
  // The paths are the target platform's, not the machine building them: a Windows host still describes macOS correctly.
  const join = platform === "win32" ? win32.join : posix.join;
  const out: string[] = [];
  const add = (path: string | null | undefined) => {
    if (path && !out.includes(path)) out.push(path);
  };
  const inside = (...root: string[]) => join(...root, ...CLI_IN_APP, bin);
  const override = env[DSH_DESKTOP_CLI_ENV]?.trim();
  if (override) add(override);
  if (platform === "win32") {
    // The per-user install is the default one; a machine-wide install lands under Program Files.
    const local = env.LOCALAPPDATA?.trim();
    const programs = (env.ProgramFiles ?? env.ProgramW6432)?.trim();
    if (local) {
      add(inside(local, "Programs", APP_FOLDER));
      add(inside(local, APP_FOLDER));
    }
    if (programs) add(inside(programs, APP_FOLDER));
  } else if (platform === "darwin") {
    // A mac app bundle spells its folder `Resources`, unlike the plain install folders on the other platforms.
    const bundle = (...root: string[]) => join(...root, `${APP_FOLDER}.app`, "Contents", "Resources", "runtime", "cli", "bin", bin);
    add(bundle("/Applications"));
    const home = env.HOME?.trim();
    if (home) add(bundle(home, "Applications"));
  } else {
    const home = env.HOME?.trim();
    if (home) add(inside(home, ".local", "share", APP_FOLDER));
    add(inside("/opt", APP_FOLDER));
    add(inside("/usr", "share", APP_FOLDER));
  }
  return out;
}

/** The app's own CLI on this computer, or null when the app is not where this platform installs it. */
export function resolveDshDesktopCli(options: DshDesktopLookup = {}): string | null {
  const exists = options.exists ?? existsSync;
  return dshDesktopCliCandidates(options).find((path) => exists(path)) ?? null;
}

/** Two spellings of one executable: separators, a trailing slash and (on Windows) case are not a difference, and a
 *  symlink counts as the file it points at. The point is that one executable never looks like two cards. */
export function sameExecutable(left: string | null | undefined, right: string | null | undefined): boolean {
  if (!left?.trim() || !right?.trim()) return false;
  if (left.trim() === right.trim()) return true;
  const shape = (path: string) => {
    let full = resolve(path.trim());
    try {
      full = realpathSync.native(full);
    } catch {
      // Not a file this process can resolve (or not on this machine): compare the text as written.
    }
    return normalize(full).replace(/[\\/]+$/u, "");
  };
  const leftShape = shape(left);
  const rightShape = shape(right);
  return normalizePathText(leftShape) === normalizePathText(rightShape);
}

/** The first engine on this list that already runs `cli`, if any: what the desktop card names instead of duplicating. */
export function firstEngineOn<T extends { cli?: string | null; cliCandidates?: readonly string[] }>(
  cli: string | null,
  others: readonly T[],
): { engine: T; path: string } | null {
  if (!cli) return null;
  for (const other of others) {
    const paths = [other.cli ?? null, ...(other.cliCandidates ?? [])];
    for (const path of paths) {
      if (path && sameExecutable(cli, path)) return { engine: other, path };
    }
  }
  return null;
}
