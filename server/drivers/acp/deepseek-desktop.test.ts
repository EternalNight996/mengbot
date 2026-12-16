import { afterEach, describe, expect, it } from "vitest";
import { isAbsolute } from "node:path";

import { BUILT_IN_DRIVERS } from "../builtIn.ts";
import { DeepSeekDesktopDriver, dshDesktopCliOf, DSH_DESKTOP_DRIVER_KIND } from "./deepseek-desktop.ts";
import { DSH_DESKTOP_CLI_ENV } from "../../engine/dsh-desktop.ts";

const saved = process.env[DSH_DESKTOP_CLI_ENV];
afterEach(() => {
  if (saved === undefined) delete process.env[DSH_DESKTOP_CLI_ENV];
  else process.env[DSH_DESKTOP_CLI_ENV] = saved;
});

describe("the desktop app as an engine entry", () => {
  it("is one more engine beside the CLI one, not a second copy of it", () => {
    expect(DeepSeekDesktopDriver.driverKind).toBe(DSH_DESKTOP_DRIVER_KIND);
    expect(DeepSeekDesktopDriver.metadata.displayName).toBe("DeepSeek Harness Desktop");
    expect(DeepSeekDesktopDriver.metadata.access).toBe("custom");
    const kinds = BUILT_IN_DRIVERS.map((driver) => driver.driverKind);
    expect(kinds).toContain(DSH_DESKTOP_DRIVER_KIND);
    // The person's own CLI keeps its own card: two kinds, one ACP implementation behind both.
    expect(kinds).toContain("deepseekAgent");
    expect(kinds.filter((kind) => kind === DSH_DESKTOP_DRIVER_KIND)).toHaveLength(1);
  });

  it("offers the vendor's download page, never an npm command that cannot update the app", () => {
    expect(DeepSeekDesktopDriver.install?.docsUrl).toBe("https://github.com/deepseek-ai/deepseek-harness");
    expect(DeepSeekDesktopDriver.install?.command).toBeUndefined();
    expect(DeepSeekDesktopDriver.install?.npmPackage).toBeUndefined();
  });

  it("runs the app's own CLI, and never a bare name that means whichever dsh is on PATH", () => {
    // On a machine with the app installed this is its path; on one without, empty (and the status says why). Never "dsh".
    const found = DeepSeekDesktopDriver.defaultConfig().cli;
    expect(found).not.toBe("dsh");
    expect(found === "" || isAbsolute(found)).toBe(true);
    process.env[DSH_DESKTOP_CLI_ENV] = process.execPath;
    expect(DeepSeekDesktopDriver.defaultConfig().cli).toBe(process.execPath);
    expect(DeepSeekDesktopDriver.decodeConfig({}).cli).toBe(process.execPath);
  });

  it("keeps a CLI path the person typed", () => {
    process.env[DSH_DESKTOP_CLI_ENV] = process.execPath;
    const chosen = "/opt/deepseek/dsh";
    expect(DeepSeekDesktopDriver.decodeConfig({ cli: chosen }).cli).toBe(chosen);
    expect(dshDesktopCliOf({ cli: chosen })).toBe(chosen);
    expect(dshDesktopCliOf({ cli: "" })).toBe(process.execPath);
  });

  it("shows the same models the CLI entry does, before anything is probed", () => {
    expect(DeepSeekDesktopDriver.models.default).toBe("deepseek-official/deepseek-v4-flash");
    expect(DeepSeekDesktopDriver.models.options.length).toBeGreaterThan(0);
  });
});
