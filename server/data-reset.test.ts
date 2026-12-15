import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createDataReset, resettableDataDir } from "./data/data-reset.ts";

const made: string[] = [];

function dataDir(name = ".mengbot"): string {
  const base = mkdtempSync(join(tmpdir(), "mengbot-reset-"));
  made.push(base);
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

afterEach(() => {
  while (made.length) rmSync(made.pop()!, { recursive: true, force: true });
});

describe("factory reset", () => {
  it("empties the data folder and keeps the folder itself", async () => {
    const dir = dataDir();
    writeFileSync(join(dir, "config.json"), "{}");
    mkdirSync(join(dir, "bots"));
    writeFileSync(join(dir, "bots", "one.json"), "{}");
    const result = await createDataReset({ dataDir: dir }).reset();
    expect(result).toEqual({ ok: true, removed: 2 });
    expect(existsSync(dir)).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("refuses a folder that is not this app's, and removes nothing", async () => {
    const dir = dataDir("notes");
    writeFileSync(join(dir, "keep.txt"), "keep");
    expect(await createDataReset({ dataDir: dir }).reset()).toEqual({ ok: false, reason: "not-a-data-folder" });
    expect(readdirSync(dir)).toEqual(["keep.txt"]);
  });

  it("answers missing for a data folder that is not there", async () => {
    const base = mkdtempSync(join(tmpdir(), "mengbot-reset-"));
    made.push(base);
    expect(await createDataReset({ dataDir: join(base, ".mengbot") }).reset()).toEqual({ ok: false, reason: "missing" });
  });

  it("names the folders it may empty", () => {
    expect(resettableDataDir(join(tmpdir(), ".mengbot"))).toBe(true);
    expect(resettableDataDir(join(tmpdir(), "mengbot-data"))).toBe(true);
    expect(resettableDataDir(join(tmpdir(), "shared"))).toBe(false);
    expect(resettableDataDir("/")).toBe(false);
  });

  it("reports files that stay behind as an incomplete reset, never as success", async () => {
    const dir = dataDir();
    writeFileSync(join(dir, "messages.db"), "locked");
    const lines: string[] = [];
    const result = await createDataReset({
      dataDir: dir,
      log: (line) => lines.push(line),
      empty: () => ({ removed: 1, stayed: [{ name: "messages.db", error: "EPERM: permission denied" }] }),
    }).reset();
    expect(result).toEqual({ ok: false, reason: "incomplete", stayed: ["messages.db"] });
    expect(lines).toEqual(["data reset: messages.db stayed: EPERM: permission denied"]);
    expect(existsSync(join(dir, "messages.db"))).toBe(true);
  });

  it("turns a folder listing failure into an incomplete answer instead of rejecting", async () => {
    const dir = dataDir();
    const lines: string[] = [];
    const result = await createDataReset({
      dataDir: dir,
      log: (line) => lines.push(line),
      empty: () => { throw new Error("EBUSY: resource busy"); },
    }).reset();
    expect(result).toEqual({ ok: false, reason: "incomplete", stayed: [] });
    expect(lines).toEqual(["data reset: data folder stayed: EBUSY: resource busy"]);
  });
});
