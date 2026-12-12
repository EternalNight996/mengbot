import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { runAcceptance } from "./index.ts";

const cwd = mkdtempSync(join(tmpdir(), "mengbot-acceptance-"));

describe("runAcceptance", () => {
  it("passes a command that exits 0 and fails one that does not, naming its output", async () => {
    const ok = await runAcceptance({ kind: "command", spec: "node -e \"process.exit(0)\"" }, { cwd });
    expect(ok).toEqual({ ok: true, detail: "`node -e \"process.exit(0)\"` exited 0" });

    const failed = await runAcceptance({ kind: "command", spec: "node -e \"console.error('boom'); process.exit(3)\"" }, { cwd });
    expect(failed.ok).toBe(false);
    expect(failed.detail).toContain("exited 3");
    expect(failed.detail).toContain("boom");
  });

  it("runs a command in the work item's cwd, not wherever the server happens to run", async () => {
    writeFileSync(join(cwd, "marker.txt"), "here");
    const inside = await runAcceptance({ kind: "command", spec: "node -e \"process.exit(require('fs').existsSync('marker.txt') ? 0 : 1)\"" }, { cwd });
    expect(inside.ok).toBe(true);
  });

  it("times out a command instead of hanging the turn", async () => {
    const started = Date.now();
    const result = await runAcceptance({ kind: "command", spec: "node -e \"setTimeout(() => {}, 5000)\"", timeoutMs: 150 }, { cwd });
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("timed out");
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("checks a file exists and is not empty, resolving relative paths against the cwd", async () => {
    writeFileSync(join(cwd, "built.css"), "body{}");
    writeFileSync(join(cwd, "empty.txt"), "");
    expect(await runAcceptance({ kind: "file", spec: "built.css" }, { cwd })).toMatchObject({ ok: true });
    expect(await runAcceptance({ kind: "file", spec: "empty.txt" }, { cwd })).toMatchObject({ ok: false, detail: expect.stringContaining("empty") });
    expect(await runAcceptance({ kind: "file", spec: "missing.txt" }, { cwd })).toMatchObject({ ok: false, detail: expect.stringContaining("does not exist") });
  });

  it("checks a page for its status and for the text the item asked for", async () => {
    const fetchPage = async () => ({ status: 200, body: "<h1>Build ok</h1>" });
    expect(await runAcceptance({ kind: "http", spec: "https://example.test/" }, { cwd, fetchPage })).toMatchObject({ ok: true });
    expect(await runAcceptance({ kind: "http", spec: "https://example.test/ | Build ok" }, { cwd, fetchPage })).toMatchObject({ ok: true });
    const missing = await runAcceptance({ kind: "http", spec: "https://example.test/ | Deploy ok" }, { cwd, fetchPage });
    expect(missing.ok).toBe(false);
    expect(missing.detail).toContain("does not contain");
    expect(await runAcceptance({ kind: "http", spec: "not-a-url" }, { cwd, fetchPage })).toMatchObject({ ok: false });
  });

  it("sends a human check to the person rather than failing it", async () => {
    expect(await runAcceptance({ kind: "human", spec: "Does the page look right?" }, { cwd })).toEqual({
      ok: false, pending: true, detail: "Does the page look right?",
    });
  });
});
