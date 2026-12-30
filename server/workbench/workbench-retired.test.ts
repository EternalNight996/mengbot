import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createWorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
import { isRetiredWorkbenchId } from "../../shared/workbench/retired.ts";
import { WorkbenchCatalog } from "./catalog.ts";
import { createWorkbenchRuntime } from "./runtime-core.ts";
import { createWorkbenchMarketService } from "./service.ts";
import type { WorkbenchStore } from "./store.ts";
import type { WorkbenchDraftsStore } from "./drafts.ts";
import type { WorkbenchMarketChannel } from "./market.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const facts = workbenchHostFacts("0.1.98");

describe("retired official short-video workbench", () => {
  it("is marked retired so every consumer can keep it out of galleries and installs", () => {
    expect(isRetiredWorkbenchId("official-short-video")).toBe(true);
    expect(isRetiredWorkbenchId("my-cover-notes")).toBe(false);
  });

  it("production-shaped runtime (empty built-in registry) lists no workbench and refuses old bound versions", () => {
    const dir = mkdtempSync(join(tmpdir(), "wb-retired-")); dirs.push(dir);
    const runtime = createWorkbenchRuntime({ dataDir: dir, appVersion: "0.1.98", env: {}, builtins: createWorkbenchRegistry(facts) });
    const snapshot = runtime.catalog.snapshot();
    expect(snapshot).toEqual({ ok: true, workbenches: [] });
    expect(runtime.catalog.resolve("official-short-video").ok).toBe(false);
    expect(runtime.catalog.resolveBound("official-short-video", "1.0.0").ok).toBe(false);
  });

  it("hides old installed records and local drafts that still carry the retired id", () => {
    const store = { snapshot: () => ({ ok: true, snapshot: { byId: new Map([
      ["official-short-video", { active: "1.0.0", versions: new Map([["1.0.0", { status: "valid", package: { id: "official-short-video" } }]]) }],
    ]) } }) } as unknown as WorkbenchStore;
    const drafts = { active: () => [{ id: "official-short-video", manifest: { id: "official-short-video", version: "1.0.0" } }] } as unknown as WorkbenchDraftsStore;
    const catalog = new WorkbenchCatalog({ builtins: createWorkbenchRegistry(facts), store, drafts });
    expect(catalog.snapshot()).toEqual({ ok: true, workbenches: [] });
    expect(catalog.resolve("official-short-video").ok).toBe(false);
  });

  it("keeps the retired workbench out of market browse results and refuses to install it", async () => {
    const item = { id: "official-short-video", title: "Short video studio", summary: "old", versions: [{ version: "1.0.0", rawSha256: "a".repeat(64), bytes: 10, path: "/files/workbenches/official-short-video/1.0.0/" + "a".repeat(64) + ".json" }] };
    const channel = { index: async () => ({ format: "mengbot.workbench.market", formatVersion: 1, items: [item] }), release: async () => { throw new Error("must not be called for a retired workbench"); } } as unknown as WorkbenchMarketChannel;
    const store = { snapshot: () => ({ ok: true, snapshot: { byId: new Map() } }) } as unknown as WorkbenchStore;
    const market = createWorkbenchMarketService({ channel, store, builtins: createWorkbenchRegistry(facts) });
    expect(await market.browse()).toEqual({ ok: true, market: { available: true, workbenches: [] } });
    expect(await market.install("official-short-video", "1.0.0")).toMatchObject({ ok: false, status: 410, code: "workbench_retired" });
  });
});
