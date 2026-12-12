import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(ROOT, "scripts", "convergence-report.mjs");

const metric = (over: Record<string, unknown> = {}) =>
  `[metrics] ${JSON.stringify({ at: 1, threadId: "t", ok: true, attempts: 1, toolCalls: 4, commands: 1, errors: 0, ...over })}\n`;

describe("convergence-report.mjs", () => {
  it("counts both handoff shapes and summarizes the metric lines of a log", () => {
    const data = mkdtempSync(join(tmpdir(), "convergence-report-"));
    mkdirSync(join(data, "handoffs"));
    writeFileSync(join(data, "handoffs", "old.md"),
      `# Handoff - turn ended without a final answer\n\n- Stop reason: Stopped after 200 tool calls without a final answer\n${"x".repeat(5_000)}`);
    writeFileSync(join(data, "handoffs", "new.md"),
      "# Work item\n\nAdd a settings row\n\n## Left\n\n- Acceptance check failed: no test yet\n");
    const log = join(data, "server.log");
    writeFileSync(log, `${metric({ attempts: 1 })}noise${metric({ attempts: 3, delivered: true, usage: { input: 100, output: 5 }, acceptance: "pass" })}`);

    const report = JSON.parse(execFileSync(process.execPath, [SCRIPT, "--data", data, "--log", log, "--json"], { encoding: "utf8" }));

    expect(report.handoffs).toMatchObject({
      files: 2,
      shapes: { workItem: 1, transcript: 1, other: 0 },
      oversizedOver4KB: 1,
    });
    expect(report.handoffs.topReasons.map(([reason]: [string]) => reason)).toEqual(expect.arrayContaining([
      "Stopped after 200 tool calls without a final answer",
      "Acceptance check failed: no test yet",
    ]));
    expect(report.metrics).toMatchObject({
      turns: 2, failed: 0, delivered: 1, acceptancePass: 1,
      tokensIn: 100, tokensOut: 5, attemptsMax: 3,
    });
  });

  it("says there is nothing to read instead of failing on an empty data dir", () => {
    const data = mkdtempSync(join(tmpdir(), "convergence-report-empty-"));
    const report = JSON.parse(execFileSync(process.execPath, [SCRIPT, "--data", data, "--json"], { encoding: "utf8" }));
    expect(report).toMatchObject({ handoffs: null, metrics: null });
  });
});
