import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WorkbenchDraftsStore, MAX_WORKBENCH_DRAFTS } from "./drafts.ts";
import { createWorkbenchRuntime } from "./runtime-core.ts";
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
const vector = JSON.parse(readFileSync(new URL("../../shared/workbench/fixtures/workbench-community-vectors.json", import.meta.url), "utf8"));
const dirs: string[] = [];
function tmp() { const dir = mkdtempSync(join(tmpdir(), "wb-drafts-")); dirs.push(dir); return dir; }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const clone = () => JSON.parse(JSON.stringify(vector.manifest));

describe("local community workbench drafts", () => {
  it("saves, lists, and exposes a valid draft as origin=local in catalog including bound resolution", () => {
    const dir = tmp(); const runtime = createWorkbenchRuntime({ dataDir: dir, appVersion: "0.1.36", env: {}, now: () => Date.parse("2026-12-28T00:00:00Z") });
    expect(runtime.drafts.save("my-cover-notes", clone())).toEqual({ ok: true, id: "my-cover-notes", revision: 1 });
    expect(runtime.drafts.list()).toMatchObject([{ valid: true, revision: 1, updatedAt: "2026-12-28T00:00:00.000Z" }]);
    const snapshot = runtime.catalog.snapshot();
    expect(snapshot).toMatchObject({ ok: true });
    const entries = snapshot.ok ? snapshot.workbenches : [];
    expect(entries.find((entry) => entry.manifest.id === "my-cover-notes")).toMatchObject({ origin: "local", active: true, manifest: { formatVersion: 2, source: { kind: "community" }, author: { name: "张三" } } });
    expect(runtime.catalog.resolve("my-cover-notes")).toMatchObject({ ok: true, workbench: { id: "my-cover-notes" } });
    expect(runtime.catalog.resolveBound("my-cover-notes", "1.0.0")).toMatchObject({ ok: true, workbench: { version: "1.0.0" } });
  });
  it("returns 422 with issues for invalid v2 manifests and never stores them", () => {
    const store = new WorkbenchDraftsStore({ dataDir: tmp(), facts: workbenchHostFacts("0.1.36"), reserved: () => false });
    const bad = clone(); delete bad.author;
    const saved = store.save("my-cover-notes", bad);
    expect(saved).toMatchObject({ ok: false, status: 422, code: "draft_invalid" });
    if (!saved.ok) expect(saved.issues).toContainEqual(expect.objectContaining({ path: "author", code: "required" }));
    expect(store.list()).toEqual([]);
    const mismatch = store.save("other-id", clone());
    expect(mismatch).toMatchObject({ ok: false, code: "draft_invalid" });
  });
  it("refuses ids reserved by built-in or installed market workbenches", () => {
    const store = new WorkbenchDraftsStore({ dataDir: tmp(), facts: workbenchHostFacts("0.1.36"), reserved: (id) => id === "my-cover-notes" });
    expect(store.save("my-cover-notes", clone())).toMatchObject({ ok: false, status: 409, code: "id_reserved" });
  });
  it("freezes a bound version: same version changes are rejected, a version bump is accepted, bound drafts cannot be deleted", () => {
    const dir = tmp(); const runtime = createWorkbenchRuntime({ dataDir: dir, appVersion: "0.1.36", env: {} });
    expect(runtime.drafts.save("my-cover-notes", clone()).ok).toBe(true);
    runtime.drafts.markBound("my-cover-notes", "1.0.0");
    const changed = clone(); changed.home.quickGroups[0].tasks[0].prompt = "changed prompt";
    expect(runtime.drafts.save("my-cover-notes", changed)).toMatchObject({ ok: false, status: 409, code: "version_in_use" });
    expect(runtime.drafts.remove("my-cover-notes")).toMatchObject({ ok: false, status: 409, code: "draft_in_use" });
    changed.version = "1.0.1";
    expect(runtime.drafts.save("my-cover-notes", changed)).toEqual({ ok: true, id: "my-cover-notes", revision: 2 });
    expect(runtime.catalog.resolveBound("my-cover-notes", "1.0.0").ok).toBe(false);
    expect(runtime.catalog.resolveBound("my-cover-notes", "1.0.1")).toMatchObject({ ok: true, workbench: { version: "1.0.1" } });
    const oldAgain = clone(); oldAgain.home.quickGroups[0].tasks[0].prompt = "different old bytes";
    expect(runtime.drafts.save("my-cover-notes", oldAgain)).toMatchObject({ ok: false, code: "version_in_use" });
  });
  it("allows deleting an unbound draft and deletes idempotently only while it exists", () => {
    const store = new WorkbenchDraftsStore({ dataDir: tmp(), facts: workbenchHostFacts("0.1.36"), reserved: () => false });
    expect(store.save("my-cover-notes", clone()).ok).toBe(true);
    expect(store.remove("my-cover-notes")).toEqual({ ok: true });
    expect(store.remove("my-cover-notes")).toMatchObject({ ok: false, status: 404, code: "draft_unknown" });
  });
  it("caps drafts at 50 and excludes corrupted stored manifests from the catalog", () => {
    const dir = tmp(); const runtime = createWorkbenchRuntime({ dataDir: dir, appVersion: "0.1.36", env: {} });
    for (let i = 0; i < MAX_WORKBENCH_DRAFTS; i++) { const m = clone(); m.id = `draft-${i}`; expect(runtime.drafts.save(m.id, m).ok).toBe(true); }
    const extra = clone(); extra.id = "draft-over";
    expect(runtime.drafts.save(extra.id, extra)).toMatchObject({ ok: false, status: 409, code: "draft_limit" });
    const file = join(dir, "workbench-drafts.json"); const doc = JSON.parse(readFileSync(file, "utf8")); doc.drafts[0].manifest.author = { name: "x", url: "http://bad.example" }; writeFileSync(file, JSON.stringify(doc));
    expect(runtime.drafts.list()[0]).toMatchObject({ valid: false });
    expect(runtime.catalog.list().some((entry) => entry.id === "draft-0")).toBe(false);
  });
});
