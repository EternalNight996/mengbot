// Starting the DeepSeek Harness desktop app’s execution channel, and saying honestly how it went.
//
// The button on the merged card must never pretend: it either proves the app’s own CLI answers (the same bundle the
// engine runs a turn with, reached over the spawn path dsh-desktop-sessions already uses) or it names the one thing that
// went wrong — the app is not installed, the executable would not start, or it did not answer in time. Nothing here starts
// a window: the CLI is the execution channel, and `desktopAppExecutable` only points at the app for the “open it” action.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { posix, win32 } from "node:path";

import { listDesktopSessions, type DesktopSessionList } from "./dsh-desktop-sessions.ts";

/** The app’s own answer, or the failure it gave. `code` is the whole contract the card renders. */
export type DesktopHostCode = "connected" | "notInstalled" | "launchFailed" | "timeout";

export interface DesktopHostAnswer {
  ok: boolean;
  code: DesktopHostCode;
  /** The executable that was asked, when there was one. */
  cli: string | null;
  /** What it said when it failed; the card shows the localised sentence and this as its detail. */
  reason?: string;
  /** Sessions the app has here, from the joined list this call already read. */
  sessions?: number;
  lastActiveAt?: number | null;
  /** When this answer was produced (epoch ms), so the card can time its own 30-second window. */
  at: number;
}

export const DESKTOP_HOST_TIMEOUT_MS = 20_000;

/** The one wording the CLI’s timeout uses (`dsh-desktop-sessions.ts`), so a slow app is not reported as a broken one. */
export function isTimeoutReason(reason: string): boolean {
  return /did not answer[^]*within \d+ seconds|timed out|ETIMEDOUT/iu.test(reason);
}

/** One measurable fact: the CLI answered and named the sessions it has here. */
export async function startDesktopHost(input: {
  cli: string | null;
  env: Record<string, string | undefined>;
  home: string;
  timeoutMs?: number;
  /** Test seam: the joined session list, instead of spawning the app’s CLI. */
  list?: (options: { cli: string; env: Record<string, string | undefined>; home: string; timeoutMs?: number }) => Promise<DesktopSessionList>;
}): Promise<DesktopHostAnswer> {
  const cli = input.cli?.trim() ? input.cli.trim() : null;
  const at = Date.now();
  if (!cli) return { ok: false, code: "notInstalled", cli: null, at };
  const timeoutMs = input.timeoutMs ?? DESKTOP_HOST_TIMEOUT_MS;
  let listed: DesktopSessionList;
  try {
    listed = await (input.list ?? listDesktopSessions)({ cli, env: input.env, home: input.home, timeoutMs });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, code: isTimeoutReason(reason) ? "timeout" : "launchFailed", cli, reason, at };
  }
  if (listed.acpError) {
    // The disk journals may still list sessions, but the CLI that would run a turn did not answer: that is the failure.
    return {
      ok: false,
      code: isTimeoutReason(listed.acpError) ? "timeout" : "launchFailed",
      cli, reason: listed.acpError, sessions: listed.sessions.length, at,
    };
  }
  const lastActiveAt = listed.sessions.reduce<number | null>((newest, row) =>
    row.lastActiveAt !== null && (newest === null || row.lastActiveAt > newest) ? row.lastActiveAt : newest, null);
  return { ok: true, code: "connected", cli, sessions: listed.sessions.length, lastActiveAt, at };
}

/** The install root the CLI sits in (`<app>/resources/runtime/cli/bin/dsh.cmd` → `<app>`), or null for a CLI somewhere
 *  else — a `dsh` from npm is not the app, and no path is invented for it. */
export function desktopInstallRoot(cli: string | null | undefined, platform: NodeJS.Platform = process.platform): string | null {
  // The paths are the target platform’s, not the machine asking: a Windows host still describes a mac bundle correctly.
  const path = platform === "win32" ? win32 : posix;
  const raw = cli?.trim();
  if (!raw) return null;
  const shaped = path.normalize(raw).replace(/\\/gu, "/");
  if (!/\/resources\/runtime\/cli\/bin\/[^/]+$/iu.test(shaped)) return null;
  return path.resolve(path.dirname(raw), "..", "..", "..", "..");
}

/** Where the app itself is, most likely first: the same install folder the CLI was found in. */
export function desktopAppCandidates(cli: string | null | undefined, platform: NodeJS.Platform = process.platform): string[] {
  const root = desktopInstallRoot(cli, platform);
  if (!root) return [];
  const path = platform === "win32" ? win32 : posix;
  // The CLI lives at `<app>.app/Contents/Resources/runtime/cli/bin`, so the root is `Contents`: its parent is the bundle.
  if (platform === "darwin") return [path.resolve(root, "..")];
  if (platform === "win32") return [path.resolve(root, "DeepSeek Harness.exe"), path.resolve(root, "deepseek-harness.exe")];
  return [path.resolve(root, "deepseek-harness"), path.resolve(root, "DeepSeek Harness")];
}

export type DesktopOpenAnswer = { ok: true; app: string } | { ok: false; code: "notInstalled" | "launchFailed"; reason?: string };

/** Bringing the app’s window up. The only place that starts a window, and only when the person asked for it. */
export function openDesktopApp(input: {
  cli: string | null;
  platform?: NodeJS.Platform;
  exists?: (path: string) => boolean;
  launch?: (app: string, platform: NodeJS.Platform) => void;
}): DesktopOpenAnswer {
  const platform = input.platform ?? process.platform;
  const exists = input.exists ?? existsSync;
  const app = desktopAppCandidates(input.cli, platform).find((path) => exists(path));
  if (!app) return { ok: false, code: "notInstalled" };
  const launch = input.launch ?? ((target: string, targetPlatform: NodeJS.Platform) => {
    // Detached and unref’d: this app is not the parent of the person’s window and must not wait on it.
    const child = targetPlatform === "darwin"
      ? spawn("open", [target], { detached: true, stdio: "ignore" })
      : spawn(target, [], { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
  });
  try {
    launch(app, platform);
    return { ok: true, app };
  } catch (error) {
    return { ok: false, code: "launchFailed", reason: error instanceof Error ? error.message : String(error) };
  }
}
