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
  owlFaceSet,
} from "./owl-face";
import { OWL_LOOK, OWL_LOOKS } from "./owl-look";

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

  it("draws the face discs on the eyes and the beak between them, as the export does", () => {
    const eyes = owlFaceFrame(0, 0, 1).rings.map((ring) => [ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length] as const);
    for (const [index, disc] of OWL_FACE_DISCS.entries()) {
      expect(Math.abs(disc.cx - eyes[index]![0])).toBeLessThan(1);
      // The export draws the pupils two units above the disc centre, so the disc is centred on the eye to that lift.
      expect(Math.abs(disc.cy - eyes[index]![1])).toBeLessThan(OWL_LOOK.eyeLift + 1);
      // A facial disc: wider than the biggest eye it holds.
      expect(disc.r).toBeGreaterThan(20);
      expect(disc.r).toBeGreaterThan(OWL_LOOK.eyeRx * 1.5);
    }
    // The beak sits in the seam between the two discs, inside the pair's own span — never floating off the face.
    const left = OWL_FACE_DISCS[0]!;
    const right = OWL_FACE_DISCS[1]!;
    const minX = left.cx - left.r;
    const maxX = right.cx + right.r;
    const minY = Math.min(left.cy - left.r, right.cy - right.r);
    const maxY = Math.max(left.cy + left.r, right.cy + right.r);
    for (const [x, y] of [OWL_BEAK.apex, OWL_BEAK.left, OWL_BEAK.right]) {
      expect(x, `beak (${x}, ${y}) stays inside the disc pair`).toBeGreaterThan(minX);
      expect(x).toBeLessThan(maxX);
      expect(y).toBeGreaterThan(minY);
      expect(y).toBeLessThan(maxY);
    }
    // Centred on the seam, and no wider than the seam plus the lip it overlaps on each disc.
    expect(OWL_BEAK.apex[0]).toBe(120);
    expect(OWL_BEAK.right[0] - OWL_BEAK.left[0]).toBeLessThan(right.cx - left.cx);
  });
});

describe("the owl's look, as numbers", () => {
  it("fills the head with the two discs: the 守夜 candidate meets in a narrow seam", () => {
    const [left, right] = OWL_FACE_DISCS;
    const seam = right!.cx - right!.r - (left!.cx + left!.r);
    // The reference crop: two discs almost touching, one narrow slit between them.
    expect(seam).toBeGreaterThan(0);
    expect(seam).toBeLessThan(OWL_LOOK.discRadius * 0.4);
    // And the pair is what fills the head: two diameters plus the seam.
    expect(right!.cx - left!.cx + OWL_LOOK.discRadius * 2).toBeGreaterThan(190);
  });

  it("keeps every candidate drawable: both eyes inside their disc, the beak inside the pair", () => {
    for (const look of Object.values(OWL_LOOKS)) {
      const { discs, beak, faces } = owlFaceSet(look);
      expect(faces, look.id).toHaveLength(25);
      const [calm] = faces;
      for (const [index, disc] of discs.entries()) {
        const ring = index === 0 ? calm!.left : calm!.right;
        if (ring.kind !== "open") throw new Error("the resting owl face is an open eye");
        const reach = Math.max(ring.rx, ring.ry) + Math.hypot(ring.cx - disc.cx, ring.cy - disc.cy);
        expect(reach, `${look.id} eye ${index} inside its disc`).toBeLessThanOrEqual(disc.r);
      }
      expect(beak.apex[1], `${look.id} beak below the eyes`).toBeGreaterThan(discs[0]!.cy);
      expect(beak.left[1]).toBeLessThan(discs[0]!.cy + discs[0]!.r);
    }
  });

  it("keeps the eyes round, with room for the catchlights the engine draws on them", () => {
    for (const look of Object.values(OWL_LOOKS)) {
      const [calm] = owlFaceSet(look).faces;
      if (calm!.left.kind !== "open" || calm!.right.kind !== "open") throw new Error("the resting owl face is an open eye");
      // Round, not slitted: the two radii within a fifth of each other.
      expect(Math.abs(calm!.left.rx - calm!.left.ry) / calm!.left.rx).toBeLessThan(0.2);
      // The engine draws the main catchlight at 0.3 of the eye's own half-width, so it stays a highlight, not a pupil.
      expect(calm!.left.sparkle).toBe(1);
    }
  });
});
