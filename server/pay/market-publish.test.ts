import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { overridesSnapshot, rebuildMarket, writeOverridesSnapshot, type MarketStore } from "./market.ts";

const temporaryDirectories: string[] = [];
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "market-publish-"));
  temporaryDirectories.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of temporaryDirectories) fs.rmSync(dir, { recursive: true, force: true });
});

const store: MarketStore = { items: { "teams:seo-growth": { hidden: true }, "skills:a": { featured: true } } };

describe("overridesSnapshot", () => {
  it("carries the publish state the storefront build applies", () => {
    const parsed = JSON.parse(overridesSnapshot(store, "publish-state")) as { format: string; version: number; reason: string; items: unknown };
    expect(parsed.format).toBe("mengbot.market.overrides");
    expect(parsed.version).toBe(1);
    expect(parsed.reason).toBe("publish-state");
    expect(parsed.items).toEqual(store.items);
  });

  it("writes atomically and leaves no temporary file behind", () => {
    const dir = tempDir();
    const file = path.join(dir, "nested", "overrides.json");
    const written = writeOverridesSnapshot(file, store, "manual");
    expect(written.ok).toBe(true);
    expect(fs.existsSync(file + ".tmp")).toBe(false);
    expect(JSON.parse(fs.readFileSync(file, "utf8")).items).toEqual(store.items);
  });

  it("reports a write it could not do instead of throwing", () => {
    const written = writeOverridesSnapshot("", store);
    expect(written).toMatchObject({ ok: false });
    expect(written.error).toBeTruthy();
  });
});

describe("rebuildMarket", () => {
  it("runs the site build with the snapshot in its environment", async () => {
    const dir = tempDir();
    const script = path.join(dir, "print-env.mjs");
    fs.writeFileSync(script, "process.stdout.write(String(process.env.MARKET_OVERRIDES_FILE || 'none'))");
    const result = await rebuildMarket(`node "${script}"`, 20_000, { MARKET_OVERRIDES_FILE: path.join(dir, "overrides.json") });
    expect(result.ok).toBe(true);
    expect(result.output).toContain(path.join(dir, "overrides.json"));
  });

  it("says so when no build command is configured", async () => {
    const result = await rebuildMarket("");
    expect(result.ok).toBe(false);
    expect(result.output).toContain("MARKET_REBUILD_CMD");
  });
});
