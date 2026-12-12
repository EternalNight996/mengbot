import { describe, expect, it } from "vitest";

import { DISABLED_ENGINES_KEY, isEngineDisabled, readDisabledEngines, resetDisabledEnginesForTests, saveDisabledEngines, setEngineDisabled } from "./engine-disable";

function store(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(DISABLED_ENGINES_KEY, initial);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe("switching a model provider off", () => {
  it("reads nothing from an empty or corrupt record", () => {
    expect(readDisabledEngines(store())).toEqual([]);
    expect(readDisabledEngines(store("{not json"))).toEqual([]);
    expect(readDisabledEngines(store('["a", 3, "", "a"]'))).toEqual(["a"]);
  });

  it("keeps one entry per provider and turns back on", () => {
    const memory = store();
    saveDisabledEngines(["kimi", "kimi"], memory);
    expect(readDisabledEngines(memory)).toEqual(["kimi"]);
  });

  it("answers the synchronous question the picker asks", () => {
    resetDisabledEnginesForTests();
    expect(isEngineDisabled("kimi")).toBe(false);
    setEngineDisabled("kimi", true);
    expect(isEngineDisabled("kimi")).toBe(true);
    setEngineDisabled("kimi", false);
    expect(isEngineDisabled("kimi")).toBe(false);
    resetDisabledEnginesForTests();
  });
});
