// Starting the desktop app’s execution channel: the four answers, and the paths the “open it” action looks at.
import { describe, expect, it, vi } from "vitest";

import {
  desktopAppCandidates, desktopInstallRoot, isTimeoutReason, openDesktopApp, startDesktopHost,
} from "./dsh-desktop-host.ts";

const CLI = "C:\\Users\\me\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd";

describe("starting the app’s engine", () => {
  it("says not installed when there is no executable, instead of pretending it started", async () => {
    const list = vi.fn();
    const answer = await startDesktopHost({ cli: null, env: {}, home: "/home", list });
    expect(answer).toMatchObject({ ok: false, code: "notInstalled", cli: null });
    expect(list).not.toHaveBeenCalled();
  });

  it("is connected when the app’s own CLI answered, and reports what it listed", async () => {
    const answer = await startDesktopHost({
      cli: CLI, env: {}, home: "/home",
      list: async () => ({ sessions: [
        { sessionId: "a", cwd: "/w", lastActiveAt: 1_000, firstMessage: null, source: "both" },
        { sessionId: "b", cwd: "/w", lastActiveAt: 5_000, firstMessage: null, source: "disk" },
      ], acpError: null }),
    });
    expect(answer).toMatchObject({ ok: true, code: "connected", sessions: 2, lastActiveAt: 5_000 });
  });

  it("tells a silent app apart from one that would not start", async () => {
    const silent = await startDesktopHost({
      cli: CLI, env: {}, home: "/home",
      list: async () => ({ sessions: [], acpError: `'${CLI}' did not answer session/list within 20 seconds` }),
    });
    expect(silent).toMatchObject({ ok: false, code: "timeout" });
    expect(silent.reason).toContain("did not answer");

    const broken = await startDesktopHost({
      cli: CLI, env: {}, home: "/home",
      list: async () => ({ sessions: [], acpError: "spawn ENOENT" }),
    });
    expect(broken).toMatchObject({ ok: false, code: "launchFailed", reason: "spawn ENOENT" });
  });

  it("treats a thrown error as the launch failing, and still names why", async () => {
    const answer = await startDesktopHost({
      cli: CLI, env: {}, home: "/home",
      list: async () => { throw new Error("spawn EACCES"); },
    });
    expect(answer).toMatchObject({ ok: false, code: "launchFailed", reason: "spawn EACCES" });
  });

  it("only reads the CLI’s own timeout wording as a timeout", () => {
    expect(isTimeoutReason("`dsh` did not answer session/list within 20 seconds")).toBe(true);
    expect(isTimeoutReason("timed out after 3000ms")).toBe(true);
    expect(isTimeoutReason("spawn ENOENT")).toBe(false);
    expect(isTimeoutReason("DeepSeek Harness rejected initialize")).toBe(false);
  });
});

describe("where the app itself is", () => {
  it("reads the install root out of the CLI path it already found", () => {
    expect(desktopInstallRoot(CLI)).toBe("C:\\Users\\me\\AppData\\Local\\Programs\\DeepSeek Harness");
    // A `dsh` from npm is not the app: no path is invented for it.
    expect(desktopInstallRoot("/usr/local/bin/dsh")).toBeNull();
    expect(desktopInstallRoot(null)).toBeNull();
  });

  it("looks for the app beside that CLI, per platform", () => {
    expect(desktopAppCandidates(CLI, "win32")[0]).toMatch(/DeepSeek Harness\.exe$/u);
    const mac = "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh";
    expect(desktopAppCandidates(mac, "darwin")).toEqual(["/Applications/DeepSeek Harness.app"]);
  });

  it("says not installed rather than starting something else", () => {
    expect(openDesktopApp({ cli: "/usr/local/bin/dsh", exists: () => true })).toEqual({ ok: false, code: "notInstalled" });
    // The candidate exists: it is started, and the answer names it.
    const launch = vi.fn();
    expect(openDesktopApp({ cli: CLI, platform: "win32", exists: (path) => path.endsWith("DeepSeek Harness.exe"), launch }))
      .toMatchObject({ ok: true });
    expect(launch).toHaveBeenCalledTimes(1);
    // A launch that throws is reported, never swallowed.
    expect(openDesktopApp({ cli: CLI, platform: "win32", exists: () => true, launch: () => { throw new Error("EPERM"); } }))
      .toMatchObject({ ok: false, code: "launchFailed", reason: "EPERM" });
  });
});
