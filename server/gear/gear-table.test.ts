import { expect, it } from "vitest";

import { GearTable, gearSectionFromApi, localGearSection } from "./gear-table.ts";

const REMOTE = '### 侦察刀（recon）— 4 阶段\n远端版本\n- 被动收集：`purge_search q="远端关键词"`';
const REPLY = {
  ok: true,
  id: "recon",
  name: "侦察刀",
  desc: "被动收集、资产测绘、指纹识别；只读，不碰目标。",
  stages: [{ id: "passive", name: "被动收集" }],
  markdown: REMOTE,
};

/** A fetch stand-in that records the URLs it was asked for. */
const answering = (body: unknown) => {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
};

it("uses the live stage table once it has it, and the mirror before that", async () => {
  const { calls, fetchImpl } = answering(REPLY);
  const table = new GearTable({ baseUrl: "http://purge.test/", fetchImpl, ttlMs: 1_000, now: () => 0 });
  expect(table.section("recon")).toBe(localGearSection("recon"));
  expect(table.origin("recon")).toBe("local");
  expect(await table.refresh(["recon"])).toEqual(["recon"]);
  expect(calls).toEqual(["http://purge.test/api/gear/recon"]);
  expect(table.section("recon")).toBe(REMOTE);
  expect(table.origin("recon")).toBe("remote");
});

it("falls back to the mirror again once the fetched copy is stale", async () => {
  let clock = 0;
  const { fetchImpl } = answering(REPLY);
  const table = new GearTable({ fetchImpl, ttlMs: 1_000, now: () => clock });
  await table.refresh(["recon"]);
  clock = 5_000;
  expect(table.origin("recon")).toBe("local");
  expect(table.section("recon")).toBe(localGearSection("recon"));
});

it("ignores a reply that is not that gear's stage table", () => {
  expect(gearSectionFromApi(REPLY, "recon")).toBe(REMOTE);
  expect([
    null,
    { ok: false, id: "recon", markdown: "### x" },
    { ok: true, id: "radio", markdown: "### x" },
    { ok: true, id: "recon", markdown: "not a stage table" },
    { ok: true, id: "recon", markdown: "### " + "x".repeat(9_000) },
    { ok: true, id: "recon" },
  ].map((body) => gearSectionFromApi(body, "recon"))).toEqual([null, null, null, null, null, null]);
});

it("keeps working when the other app is not running", async () => {
  const table = new GearTable({
    fetchImpl: (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch,
    timeoutMs: 50,
  });
  expect(await table.refresh(["recon"])).toEqual([]);
  expect(table.section("recon")).toBe(localGearSection("recon"));
  table.primeIfStale(["recon"]);
  expect(table.origin("recon")).toBe("local");
});
