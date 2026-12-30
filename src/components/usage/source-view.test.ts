import { describe, expect, it, vi } from "vitest";
import {
  readUsageSourcePreference, resolveUsageSourceView, USAGE_SOURCE_VIEW_STORAGE_KEY as KEY, writeUsageSourcePreference,
} from "./source-view";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

describe("usage source preference", () => {
  it("uses one localStorage key and round-trips only the two allowed values", () => {
    expect(KEY).toBe("mengbot.usage.sourceView");
    const storage = memoryStorage();
    writeUsageSourcePreference("apikey", storage);
    expect(storage.data.get(KEY)).toBe("apikey");
    expect(readUsageSourcePreference(storage)).toBe("apikey");
    writeUsageSourcePreference("local", storage);
    expect(readUsageSourcePreference(storage)).toBe("local");
    expect([...storage.data.keys()]).toEqual([KEY]);
  });

  it("treats missing, illegal or corrupted storage as no manual choice and never throws", () => {
    for (const bad of ["", "authoritative", "APikey", "LOCAL", "null", "true", "{}"]) expect(readUsageSourcePreference(memoryStorage({ [KEY]: bad }))).toBeNull();
    const broken = { getItem: vi.fn(() => { throw new Error("denied"); }), setItem: vi.fn(() => { throw new Error("quota"); }) };
    expect(readUsageSourcePreference(broken)).toBeNull();
    expect(() => writeUsageSourcePreference("apikey", broken)).not.toThrow();
    expect(readUsageSourcePreference(null)).toBeNull();
    expect(() => writeUsageSourcePreference("local", null)).not.toThrow();
  });

  it("defaults to local without a snapshot or for a disabled account, and to apikey for every connected non-disabled snapshot", () => {
    expect(resolveUsageSourceView(null, null)).toBe("local");
    for (const status of ["disabled"] as const) expect(resolveUsageSourceView(status, null)).toBe("local");
    for (const status of ["ok", "auth_failed", "error", "connecting", "idle"] as const) expect(resolveUsageSourceView(status, null)).toBe("apikey");
  });

  it("always respects a manual local choice", () => {
    for (const status of [null, "ok", "auth_failed", "error", "connecting", "idle", "disabled"] as const) expect(resolveUsageSourceView(status, "local")).toBe("local");
  });

  it("honours a saved apikey choice for aggregate accounts but falls back to local for a disabled account without erasing it", () => {
    for (const status of [null, "ok", "auth_failed", "error", "connecting", "idle"] as const) expect(resolveUsageSourceView(status, "apikey")).toBe("apikey");
    expect(resolveUsageSourceView("disabled", "apikey")).toBe("local");
    // The saved preference is untouched: reconnecting restores it without another click.
    expect(resolveUsageSourceView("ok", "apikey")).toBe("apikey");
    // An explicit click on the MengBot tab this visit may still inspect the panel's neutral self-configured notice.
    expect(resolveUsageSourceView("disabled", "apikey", true)).toBe("apikey");
    expect(resolveUsageSourceView("disabled", "local", true)).toBe("local");
  });
});
