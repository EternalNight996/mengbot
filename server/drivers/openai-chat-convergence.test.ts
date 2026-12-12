import { describe, expect, it } from "vitest";

import { budgetGate, parseDelivery } from "./openai-chat.ts";

// P0 of MENGBOT-FIX-PLAN: the turn obeys a tool budget instead of a round count, and a spent budget delivers
// what exists rather than failing with a handoff.

describe("the tool-budget gates", () => {
  it("says nothing before 80%, closes at 80%, delivers at 95%", () => {
    expect(budgetGate(0)).toBe(null);
    expect(budgetGate(159)).toBe(null);      // 79.5% of 200
    expect(budgetGate(160)).toBe("close");   // exactly 80%
    expect(budgetGate(189)).toBe("close");
    expect(budgetGate(190)).toBe("deliver"); // exactly 95%
    expect(budgetGate(200)).toBe("deliver");
  });

  it("scales with whatever budget the work item carries", () => {
    expect(budgetGate(79, 100)).toBe(null);
    expect(budgetGate(80, 100)).toBe("close");
    expect(budgetGate(95, 100)).toBe("deliver");
  });
});

describe("parseDelivery", () => {
  it("reads the four numbered sections the deliver note asks for", () => {
    const report = parseDelivery([
      "1) Done: settings row added in src/components/SettingsModal.tsx",
      "2) Not done: no test yet",
      "3) Verify: pnpm typecheck",
      "4) Next: add the test; run lint; commit",
    ].join("\n"));
    expect(report).toEqual({
      done: ["Done: settings row added in src/components/SettingsModal.tsx"],
      left: ["Not done: no test yet"],
      verify: ["Verify: pnpm typecheck"],
      next: ["Next: add the test; run lint; commit"],
    });
  });

  it("keeps bullets under the section that precedes them", () => {
    const report = parseDelivery([
      "1.",
      "- server/prices.ts: units added",
      "- src/lib/image-presets.ts: ids refreshed",
      "Verify: pnpm test",
      "Next: ship it",
    ].join("\n"));
    expect(report.done).toEqual(["server/prices.ts: units added", "src/lib/image-presets.ts: ids refreshed"]);
    expect(report.verify).toEqual(["pnpm test"]);
    expect(report.next).toEqual(["ship it"]);
  });

  it("falls back to the plain answer when the model ignores the shape", () => {
    const report = parseDelivery("I finished the export and left the tests alone.");
    expect(report).toEqual({ done: ["I finished the export and left the tests alone."], left: [], verify: [], next: [] });
  });

  it("bounds every entry and the list lengths", () => {
    const report = parseDelivery(`1) ${"x".repeat(5_000)}\n${Array.from({ length: 12 }, (_, index) => `- item ${index}`).join("\n")}`);
    expect(report.done[0]!.length).toBe(2_000);
    expect(report.done).toHaveLength(10);
  });
});
