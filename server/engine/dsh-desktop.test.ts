import { describe, expect, it } from "vitest";

import {
  dshDesktopCliCandidates,
  firstEngineOn,
  resolveDshDesktopCli,
  sameExecutable,
  DSH_DESKTOP_CLI_ENV,
} from "./dsh-desktop.ts";

describe("finding the desktop app's own CLI", () => {
  it("looks where this platform installs the app, never at a PATH name", () => {
    const win = dshDesktopCliCandidates({ platform: "win32", env: { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local", ProgramFiles: "C:\\Program Files" } });
    expect(win).toEqual([
      "C:\\Users\\me\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd",
      "C:\\Users\\me\\AppData\\Local\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd",
      "C:\\Program Files\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd",
    ]);
    const mac = dshDesktopCliCandidates({ platform: "darwin", env: { HOME: "/Users/me" } });
    expect(mac[0]).toBe("/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh");
    expect(mac[1]).toBe("/Users/me/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh");
    const linux = dshDesktopCliCandidates({ platform: "linux", env: { HOME: "/home/me" } });
    expect(linux[0]).toBe("/home/me/.local/share/DeepSeek Harness/resources/runtime/cli/bin/dsh");
    // Every list is absolute: a bare "dsh" would be the other engine card.
    for (const path of [...win, ...mac, ...linux]) expect(path.startsWith("/") || /^[A-Za-z]:\\/.test(path)).toBe(true);
  });

  it("lets a person point at an installation somewhere else", () => {
    const candidates = dshDesktopCliCandidates({
      platform: "win32",
      env: { [DSH_DESKTOP_CLI_ENV]: "D:\\Apps\\dsh.cmd", LOCALAPPDATA: "C:\\Local" },
    });
    expect(candidates[0]).toBe("D:\\Apps\\dsh.cmd");
  });

  it("answers with the first candidate that exists, and with nothing when the app is not installed", () => {
    const env = { LOCALAPPDATA: "C:\\Local" };
    const candidates = dshDesktopCliCandidates({ platform: "win32", env });
    expect(resolveDshDesktopCli({ platform: "win32", env, exists: () => false })).toBeNull();
    expect(resolveDshDesktopCli({ platform: "win32", env, exists: (path) => path === candidates[1] })).toBe(candidates[1]);
  });
});

describe("telling one executable from two", () => {
  it("treats separators, a trailing slash and Windows case as the same file", () => {
    expect(sameExecutable("C:\\Apps\\DeepSeek Harness\\dsh.cmd", "c:/apps/deepseek harness/dsh.cmd")).toBe(true);
    expect(sameExecutable("/opt/dsh/", "/opt/dsh")).toBe(true);
    expect(sameExecutable("/opt/dsh", "/opt/dsh2")).toBe(false);
    expect(sameExecutable(null, "/opt/dsh")).toBe(false);
    expect(sameExecutable("", "  ")).toBe(false);
  });

  it("names the engine card that already runs the same executable", () => {
    const desktop = "/opt/deepseek/dsh";
    const other = { cli: undefined as string | undefined, cliCandidates: ["/usr/local/bin/dsh", desktop] };
    expect(firstEngineOn(desktop, [other])?.engine).toBe(other);
    expect(firstEngineOn("/opt/other/dsh", [other])).toBeNull();
    expect(firstEngineOn(null, [other])).toBeNull();
  });
});
