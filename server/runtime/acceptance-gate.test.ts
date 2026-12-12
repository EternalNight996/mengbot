import { describe, expect, it } from "vitest";

import { acceptanceGap } from "./acceptance-gate.ts";
import type { HandoffView } from "../coordinator.ts";
import type { AcceptanceDefinition } from "../acceptance/types.ts";

// The gate between "the model says it finished" and "the work item is done": only a work item that declared an
// acceptance is checked, and only a real failure turns the turn into another attempt.

const node = (acceptance?: AcceptanceDefinition) => ({ acceptance } as unknown as HandoffView);
const finished = () => ({ ok: true, text: "All done." });

describe("acceptanceGap", () => {
  it("leaves a work item with no acceptance alone, on the same object", async () => {
    const result = finished();
    expect(await acceptanceGap(node(), result)).toBe(result);
  });

  it("passes a finished turn through when the check passes, recording the verdict", async () => {
    const checked = await acceptanceGap(node({ kind: "file", spec: "package.json" }), finished());
    // package.json exists at the repo root, which is the cwd the gate uses when no work dir is set.
    expect(checked.ok).toBe(true);
    expect(checked.acceptanceResult).toMatchObject({ ok: true, detail: expect.stringContaining("package.json") });
    expect(checked.cap).toBeUndefined();
  });

  it("turns a failed check into the next attempt's note, naming the gap", async () => {
    const checked = await acceptanceGap(node({ kind: "file", spec: "definitely-not-here.txt" }), finished());
    expect(checked.ok).toBe(false);
    expect(checked.cap?.note).toContain("The acceptance check failed");
    expect(checked.cap?.note).toContain("does not exist");
    expect(checked.text).toBe("All done.");
    expect(checked.acceptanceResult).toMatchObject({ ok: false, detail: expect.stringContaining("does not exist") });
  });

  it("never blocks a turn that is waiting on the person, already continuing, or already failed", async () => {
    const waiting = { ok: true, text: "", cards: { question: "Which key?", ids: ["c1"] } };
    const continuing = { ok: true, text: "", cap: { note: "carry on" } };
    const failed = { ok: false, text: "boom" };
    const acceptance: AcceptanceDefinition = { kind: "file", spec: "definitely-not-here.txt" };
    expect(await acceptanceGap(node(acceptance), waiting)).toBe(waiting);
    expect(await acceptanceGap(node(acceptance), continuing)).toBe(continuing);
    expect(await acceptanceGap(node(acceptance), failed)).toBe(failed);
  });

  it("treats a human check as a pass-through, recorded as needing a person", async () => {
    const checked = await acceptanceGap(node({ kind: "human", spec: "Does the page look right?" }), finished());
    expect(checked.ok).toBe(true);
    expect(checked.cap).toBeUndefined();
    expect(checked.acceptanceResult).toMatchObject({ ok: true, detail: "needs a person: Does the page look right?" });
  });
});
