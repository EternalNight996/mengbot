import { expect, it } from "vitest";

import { buildSystemPrompt, gearPart } from "../system-prompt.ts";
import { GearTable } from "./gear-table.ts";

/** A table that never touches the network: it answers from the mirror in shared/gear.ts. */
const offline = new GearTable({ baseUrl: "http://127.0.0.1:1", timeoutMs: 1, fetchImpl: (async () => { throw new Error("offline"); }) as unknown as typeof fetch });

it("sits right after the persona and the soul and stays in the stable half, so a turn keeps its cached prefix", () => {
  const built = buildSystemPrompt("persona", "soul", [gearPart("recon", offline), { id: "memory", label: "Memory", text: "mid-turn" }]);
  // buildSystemPrompt always opens with persona and soul: the gear is the first part after them.
  expect(built.sections.slice(0, 3).map((section) => section.id)).toEqual(["persona", "soul", "gear"]);
  expect(built.stable).toContain("本次装配：侦察刀");
  expect(built.volatile).not.toContain("本次装配");
});

it("is dropped entirely when no gear is mounted, so prompts of bots without one do not change", () => {
  const plain = buildSystemPrompt("persona", "soul", []);
  const withEmpty = buildSystemPrompt("persona", "soul", [gearPart("", offline), gearPart(undefined, offline)]);
  expect(withEmpty.text).toBe(plain.text);
  expect(withEmpty.sections.some((section) => section.id === "gear")).toBe(false);
});

it("reads the stage table through the table it was given", () => {
  const stub = { section: () => "### 桩（recon）— 1 阶段\n- 桩阶段：`purge_search q=\"Z\"`", primeIfStale: () => {} } as unknown as GearTable;
  expect(gearPart("recon", stub).text).toContain("### 桩（recon）— 1 阶段");
});
