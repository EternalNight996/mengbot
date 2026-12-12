import { describe, expect, it } from "vitest";

import { MUTED_BOTS_KEY, PINNED_BOTS_KEY, readMutedBots, readPinnedBots, saveMutedBots, savePinnedBots } from "./monitor-preferences";

function store(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(MUTED_BOTS_KEY, initial);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe("pinning an agent to the top of the board", () => {
  it("reads nothing from an empty record and keeps ids only", () => {
    expect(readPinnedBots(store())).toEqual([]);
    const memory = store();
    savePinnedBots(["ada", "ada"], memory);
    expect(readPinnedBots(memory)).toEqual(["ada"]);
    expect(memory.getItem(PINNED_BOTS_KEY)).toBe(JSON.stringify(["ada"]));
  });
});

describe("muting an agent on the board", () => {
  it("reads nothing from an empty or corrupt record", () => {
    expect(readMutedBots(store())).toEqual([]);
    expect(readMutedBots(store("{not json"))).toEqual([]);
    expect(readMutedBots(store('{"a":1}'))).toEqual([]);
  });

  it("keeps one entry per agent and drops anything that is not an id", () => {
    saveMutedBots(["ada", "ada", ""] as string[], store());
    const memory = store();
    saveMutedBots(["ada", "lin"], memory);
    expect(readMutedBots(memory)).toEqual(["ada", "lin"]);
    expect(readMutedBots(store('["ada", 5, "", "lin"]'))).toEqual(["ada", "lin"]);
  });

  it("survives blocked storage", () => {
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(readMutedBots(broken)).toEqual([]);
    expect(() => saveMutedBots(["ada"], broken)).not.toThrow();
  });
});
