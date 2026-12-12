import { describe, expect, it } from "vitest";

import {
  BOT_BODY_IDS,
  COSTUME_FOR_COLOR,
  DREAMY_COSTUME_FOR_COLOR,
  botBodyId,
  botBodySchema,
  isDreamyBody,
  isHalloweenBody,
} from "./bot-body.ts";
import { DREAMY_BODY_IDS } from "./dreamy-bodies.ts";
import { HALLOWEEN_BODY_IDS } from "./halloween-bodies.ts";
import { DEFAULT_MASCOT_BODY, MASCOT_BODY_IDS } from "./mascot-bodies.ts";
import { MENG_COLOR_NAMES } from "./wire.ts";

describe("bot bodies", () => {
  it("accepts every gradient body, every Halloween body and every Dreamy body", () => {
    expect(BOT_BODY_IDS).toEqual([...MASCOT_BODY_IDS, ...HALLOWEEN_BODY_IDS, ...DREAMY_BODY_IDS]);
    for (const id of BOT_BODY_IDS) expect(botBodySchema.safeParse(id).success).toBe(true);
  });

  it("falls back to the default body for anything it does not know", () => {
    expect(botBodyId("pumpkin")).toBe("pumpkin");
    expect(botBodyId("star")).toBe("star");
    expect(botBodyId("cloud")).toBe("cloud");
    expect(botBodyId("hexagram")).toBe(DEFAULT_MASCOT_BODY);
    expect(botBodyId(undefined)).toBe(DEFAULT_MASCOT_BODY);
  });

  it("tells the Halloween and Dreamy bodies apart", () => {
    expect(isHalloweenBody("ghost")).toBe(true);
    expect(isHalloweenBody("cloud")).toBe(false);
    expect(isHalloweenBody(null)).toBe(false);
    expect(isDreamyBody("cloud")).toBe(true);
    expect(isDreamyBody("ghost")).toBe(false);
    expect(isDreamyBody(null)).toBe(false);
  });

  it("gives every bot colour but silver and chrome its own Halloween costume", () => {
    const dressed = MENG_COLOR_NAMES.filter((color) => color !== "silver" && color !== "chrome");
    expect(Object.keys(COSTUME_FOR_COLOR).sort()).toEqual([...dressed].sort());
    expect(new Set(Object.values(COSTUME_FOR_COLOR)).size).toBe(dressed.length);
    for (const body of Object.values(COSTUME_FOR_COLOR)) expect(isHalloweenBody(body)).toBe(true);
  });

  it("gives every bot colour but silver and chrome a Dreamy costume", () => {
    const dressed = MENG_COLOR_NAMES.filter((color) => color !== "silver" && color !== "chrome");
    expect(Object.keys(DREAMY_COSTUME_FOR_COLOR).sort()).toEqual([...dressed].sort());
    for (const body of Object.values(DREAMY_COSTUME_FOR_COLOR)) expect(isDreamyBody(body)).toBe(true);
  });
});
