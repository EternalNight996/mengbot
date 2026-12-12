import { describe, expect, it } from "vitest";

import { DREAMY_BODIES, DREAMY_BODY_IDS, DREAMY_COLORS, DREAMY_COSTUME_FOR_PALETTE } from "./dreamy-bodies.ts";
import { isDreamyBody } from "./bot-body.ts";

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");

describe("Dreamy bodies", () => {
  it("lists ten unique bodies, each complete", () => {
    expect(DREAMY_BODY_IDS).toHaveLength(10);
    expect(new Set(DREAMY_BODY_IDS).size).toBe(DREAMY_BODY_IDS.length);
    for (const id of DREAMY_BODY_IDS) {
      const body = DREAMY_BODIES[id];
      expect(body.id, id).toBe(id);
      expect(body.name.length, id).toBeGreaterThan(0);
      expect(body.clip.length, id).toBeGreaterThan(20);
      expect(body.parts.length, id).toBeGreaterThanOrEqual(0);
      expect(body.eyes.cx, id).toBe(120);
      expect(body.eyes.dx, id).toBe(33);
      expect(body.eyes.w, id).toBe(27);
      expect(body.eyes.h, id).toBe(54);
      for (const part of body.parts) {
        expect(part.d.length, id).toBeGreaterThan(2);
        if (part.op !== undefined) expect(part.op, id).toBeGreaterThan(0);
        if (part.op !== undefined) expect(part.op, id).toBeLessThanOrEqual(1);
      }
    }
  });

  it("keeps every body under 8 KB and all ten under 45 KB", () => {
    for (const id of DREAMY_BODY_IDS) expect(bytes(DREAMY_BODIES[id]), id).toBeLessThan(8 * 1024);
    const total = DREAMY_BODY_IDS.reduce((sum, id) => sum + bytes(DREAMY_BODIES[id]), 0);
    expect(total).toBeLessThan(45 * 1024);
  });

  it("keeps the physical bodies' pinned colour and whole-body opacity", () => {
    for (const id of ["fog", "water", "lightning", "blackhole"] as const) {
      expect(DREAMY_BODIES[id].tint, id).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(DREAMY_BODIES.fog.opacity).toBe(0.72);
    expect(DREAMY_BODIES.water.opacity).toBe(0.86);
  });

  it("draws the black hole in black and white, with a light face clear of the disc", () => {
    const blackhole = DREAMY_BODIES.blackhole;
    expect(blackhole.tint).toBe("#000000");
    expect(blackhole.eyes.face).toBe("light");
    expect(blackhole.eyes.mouthY).toBe(176);
    expect(blackhole.parts.some((part) => part.fill === "#000000")).toBe(true);
    expect(blackhole.parts.filter((part) => part.fill === "#FFFFFF").length).toBeGreaterThanOrEqual(2);
    expect(blackhole.parts.some((part) => part.behind)).toBe(true);
  });

  it("gives every palette colour a body from the catalog", () => {
    expect(Object.keys(DREAMY_COLORS)).toHaveLength(12);
    expect(Object.keys(DREAMY_COSTUME_FOR_PALETTE).sort()).toEqual(Object.keys(DREAMY_COLORS).sort());
    expect(new Set(Object.values(DREAMY_COSTUME_FOR_PALETTE)).size).toBe(10);
    for (const body of Object.values(DREAMY_COSTUME_FOR_PALETTE)) expect(isDreamyBody(body)).toBe(true);
  });

  it("tells the Dreamy bodies apart from everything else", () => {
    expect(isDreamyBody("cloud")).toBe(true);
    expect(isDreamyBody("pumpkin")).toBe(false);
    expect(isDreamyBody("cursor")).toBe(false);
    expect(isDreamyBody(null)).toBe(false);
  });
});
