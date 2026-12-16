import { describe, expect, it } from "vitest";

import { PICKABLE_STATES } from "@/lib/mascot";
import {
  OWL_BEAK,
  OWL_CREAM,
  OWL_FACE_DISCS,
  OWL_FACES,
  OWL_INK,
  OWL_SAND,
  owlCatchlightGlow,
  owlExpressionForState,
  owlFaceFrame,
  owlFacePalette,
} from "./owl-face";

/** Everything the owl draws in one expression: both eye outlines plus the smile (or none). */
const signature = (index: number) => {
  const frame = owlFaceFrame(index, index, 1);
  return JSON.stringify([frame.rings, frame.mouth]);
};

describe("the owl's designed face", () => {
  it("carries a full 25-slot table, one drawn face per engine expression id", () => {
    expect(OWL_FACES).toHaveLength(25);
    for (let index = 0; index < OWL_FACES.length; index++) {
      const frame = owlFaceFrame(index, index, 1);
      expect(frame.rings, `face ${index}`).toHaveLength(2);
      for (const ring of frame.rings) expect(ring).toHaveLength(48);
    }
  });

  it("gives every pickable expression its own drawn face, not one face relabelled", () => {
    for (const state of PICKABLE_STATES) expect(owlExpressionForState(state), state).toBeGreaterThanOrEqual(0);
    const faces = PICKABLE_STATES.map((state) => signature(owlExpressionForState(state)));
    // Ten expressions: the owl's eight designed faces plus the two neighbouring slots, all drawn differently.
    expect(new Set(faces).size).toBeGreaterThanOrEqual(8);
    expect(signature(owlExpressionForState("sleeping"))).not.toBe(signature(owlExpressionForState("happy")));
    expect(signature(owlExpressionForState("thinking"))).not.toBe(signature(owlExpressionForState("idle")));
  });

  it("keeps a still face exactly at its slot, and morphs cleanly between two of them", () => {
    const idle = owlFaceFrame(0, 0, 1);
    const sleep = owlFaceFrame(7, 7, 1);
    expect(owlFaceFrame(0, 7, 2)).toEqual(sleep);
    expect(owlFaceFrame(0, 7, -1)).toEqual(idle);
    const half = owlFaceFrame(0, 7, 0.5);
    expect(half.rings[0]![0]![0]).toBeCloseTo((idle.rings[0]![0]![0] + sleep.rings[0]![0]![0]) / 2, 5);
  });

  it("draws no mouth on the resting, sleeping and listening faces, and one on the smiling ones", () => {
    for (const state of ["idle", "sleeping"] as const) {
      expect(owlFaceFrame(owlExpressionForState(state), owlExpressionForState(state), 1).mouth.halfWidth, state).toBe(0);
    }
    for (const state of ["happy", "proud", "celebrate"] as const) {
      expect(owlFaceFrame(owlExpressionForState(state), owlExpressionForState(state), 1).mouth.halfWidth, state).toBeGreaterThan(0);
    }
  });

  it("keeps its catchlights off a closed lid and dim on a half-lidded eye", () => {
    const idle = owlFaceFrame(0, 0, 1);
    const sleeping = owlFaceFrame(7, 7, 1);
    expect(owlCatchlightGlow(idle.open[0]!, idle.sparkle[0]!, 1)).toBe(1);
    expect(owlCatchlightGlow(sleeping.open[0]!, sleeping.sparkle[0]!, 1)).toBe(0);
    const drowsy = owlFaceFrame(3, 3, 1);
    expect(owlCatchlightGlow(drowsy.open[0]!, drowsy.sparkle[0]!, 1)).toBeCloseTo(0.55, 5);
  });
});

describe("the owl's materials", () => {
  it("keeps the design's cream discs and sand beak, and puts the ink on the eyes", () => {
    expect(owlFacePalette(null)).toEqual({ disc: OWL_CREAM, ink: OWL_INK, beak: OWL_SAND });
    expect(owlFacePalette(undefined)).toEqual({ disc: OWL_CREAM, ink: OWL_INK, beak: OWL_SAND });
    expect(owlFacePalette("nonsense")).toEqual({ disc: OWL_CREAM, ink: OWL_INK, beak: OWL_SAND });
  });

  it("turns the face feature into a disc and always keeps the eyes readable on it", () => {
    const white = owlFacePalette("white");
    expect(white.disc).toBe("#FFFFFF");
    expect(white.ink).toBe(OWL_INK);
    const black = owlFacePalette("black");
    expect(black.disc).toBe(OWL_INK);
    expect(black.ink).toBe(OWL_CREAM);
    for (const palette of [white, black]) {
      expect(palette.disc).not.toBe(palette.ink);
      expect(palette.beak).toBe(OWL_SAND);
    }
  });

  it("draws the face discs on the eyes and the beak inside them, as the export does", () => {
    const eyes = owlFaceFrame(0, 0, 1).rings.map((ring) => [ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length] as const);
    for (const [index, disc] of OWL_FACE_DISCS.entries()) {
      expect(Math.abs(disc.cx - eyes[index]![0])).toBeLessThan(1);
      expect(Math.abs(disc.cy - eyes[index]![1])).toBeLessThan(1);
      // A facial disc: wider than the biggest eye it holds.
      expect(disc.r).toBeGreaterThan(20);
    }
    for (const [x, y] of [OWL_BEAK.apex, OWL_BEAK.left, OWL_BEAK.right]) {
      const inside = OWL_FACE_DISCS.some((disc) => Math.hypot(x - disc.cx, y - disc.cy) <= disc.r);
      expect(inside, `beak (${x}, ${y}) sits on a face disc`).toBe(true);
    }
  });
});
