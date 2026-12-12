import { describe, expect, it } from "vitest";

import { DEFAULT_MASCOT_BODY, MASCOT_BODY_IDS } from "../shared/mascot-bodies.ts";
import { bodyForNewBot, freshLook, pickNewBotBody, STARTER_COLORS } from "./bot/bot-look.ts";

describe("a new bot's first look", () => {
  it("is always the mascot's own shape, never a metal colour", () => {
    expect(STARTER_COLORS).not.toContain("silver");
    expect(STARTER_COLORS).not.toContain("chrome");
    for (const roll of [0, 0.5, 0.999]) expect(freshLook([], () => roll).mascotBody).toBe(DEFAULT_MASCOT_BODY);
  });

  it("picks its colour at random, preferring one no bot here wears yet", () => {
    expect(freshLook([], () => 0).color).not.toBe(freshLook([], () => 0.999).color);
    const worn = [{ color: "red" as const }, { color: "blue" as const }];
    for (const roll of [0, 0.3, 0.6, 0.999]) expect(["red", "blue"]).not.toContain(freshLook(worn, () => roll).color);
  });
});

describe("a new employee's random body", () => {
  it("is stable for the same bot id", () => {
    const first = pickNewBotBody("bot-abc", []);
    expect(pickNewBotBody("bot-abc", [])).toBe(first);
    expect(MASCOT_BODY_IDS).toContain(first);
  });

  it("prefers a body the fewest employees already wear", () => {
    const bots = MASCOT_BODY_IDS.slice(0, -1).map((mascotBody) => ({ mascotBody }));
    expect(pickNewBotBody("bot-new", bots)).toBe(MASCOT_BODY_IDS.at(-1));
  });

  it("never returns a body outside the catalog", () => {
    for (let i = 0; i < 30; i += 1) expect(MASCOT_BODY_IDS).toContain(pickNewBotBody(`bot-${i}`, []));
  });

  it("keeps a template's body and leaves the default bot's peach alone", () => {
    expect(bodyForNewBot("bot-template", "star", [])).toBe("star");
    expect(bodyForNewBot("bot-default", undefined, [], "none")).toBeUndefined();
    expect(bodyForNewBot("bot-random", undefined, [])).toBe(pickNewBotBody("bot-random", []));
  });
});
