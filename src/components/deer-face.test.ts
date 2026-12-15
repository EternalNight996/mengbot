import { describe, expect, it } from "vitest";

import { DEER_FACES, deerCatchlightGlow, deerExpressionForState, deerFaceFrame, type DeerClosedEye, type DeerOpenEye } from "./deer-face";

const PICKABLE = ["idle", "happy", "curious", "drowsy", "working", "thinking", "listening", "sleeping", "suspicious", "proud"] as const;
const face = (state: string) => DEER_FACES[deerExpressionForState(state)]!;
const openEye = (eye: { kind: string }): DeerOpenEye => { expect(eye.kind).toBe("open"); return eye as DeerOpenEye; };
const closedEye = (eye: { kind: string }): DeerClosedEye => { expect(eye.kind).toBe("closed"); return eye as DeerClosedEye; };

describe("the deer's own face table", () => {
  it("gives each of the ten pickable states its own designed face and every engine state a valid slot", () => {
    const slots = PICKABLE.map(deerExpressionForState);
    expect(slots).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(slots).size).toBe(PICKABLE.length);
    expect(DEER_FACES).toHaveLength(25);
    for (const state of ["waking", "searching", "excited", "surprised", "angry", "confused", "bored", "shy", "sad", "laughing", "scared", "playful", "celebrate", "orbit", "radar", "progress", "spawning", "humming", "loading", "dictating", "writing", "sending", "receiving", "uploading", "notifying", "alerting", "dragging", "bouncing", "powering-down"]) {
      const slot = deerExpressionForState(state);
      expect(slot, state).toBeGreaterThanOrEqual(0);
      expect(slot, state).toBeLessThan(DEER_FACES.length);
      expect(DEER_FACES[slot], state).toBeDefined();
    }
  });

  it("keeps the pickable eyes open, rounded and symmetric where they should be — no cross-eyed inward behemoths", () => {
    for (const state of ["idle", "listening", "proud"] as const) {
      const { left, right } = face(state);
      const l = openEye(left);
      const r = openEye(right);
      expect(l.kind).toBe("open");
      expect(r.kind).toBe("open");
      // Mirrored around the face centre, level with each other, plump rather than slabs or thin bars.
      expect(l.cx + r.cx).toBeCloseTo(240, 3);
      expect(l.cy).toBeCloseTo(r.cy, 3);
      expect(l.rx).toBeCloseTo(r.rx, 3);
      expect(l.ry).toBeCloseTo(r.ry, 3);
      expect(l.ry).toBeGreaterThanOrEqual(l.rx);
      expect(l.rx).toBeGreaterThanOrEqual(13);
      expect(l.ry).toBeGreaterThanOrEqual(18);
    }
    // Working narrows and leans in only gently, remaining even and readable as concentrated rather than strained.
    const work = face("working");
    const wl = openEye(work.left);
    const wr = openEye(work.right);
    expect(wl.cx + wr.cx).toBeCloseTo(240, 3);
    expect(wl.cy).toBeCloseTo(wr.cy, 3);
    expect(wl.rx).toBeCloseTo(wr.rx, 3);
    expect(wl.ry).toBeCloseTo(wr.ry, 3);
    expect(Math.abs(wl.tilt ?? 0)).toBeLessThanOrEqual(3);
    expect(Math.sign(wl.tilt ?? 0)).toBe(-Math.sign(wr.tilt ?? 0));
    expect(wl.rx).toBeLessThan(openEye(face("listening").left).rx + 1);
  });

  it("uses soft curved lids for happy and sleeping rather than blunt bars, arched opposite ways", () => {
    const happy = face("happy");
    const hl = closedEye(happy.left);
    const hr = closedEye(happy.right);
    expect(hl.kind).toBe("closed");
    expect(hr.kind).toBe("closed");
    expect(hl.curve).toBeLessThan(0);
    expect(hr.curve).toBeLessThan(0);
    expect(hl.weight ?? 0).toBeLessThanOrEqual(9);
    expect(hl.cx + hr.cx).toBeCloseTo(240, 3);
    expect(hl.rx).toBeCloseTo(hr.rx, 3);

    const sleeping = face("sleeping");
    const sl = closedEye(sleeping.left);
    const sr = closedEye(sleeping.right);
    expect(sl.curve).toBeGreaterThan(0);
    expect(sr.curve).toBeGreaterThan(0);
    expect(sl.weight ?? 0).toBeLessThanOrEqual(9);
    expect(sl.cx + sr.cx).toBeCloseTo(240, 3);
  });

  it("keeps curious wide-eyed and only barely uneven, with a small soft mouth instead of a crooked grimace", () => {
    const curious = face("curious");
    const l = openEye(curious.left);
    const r = openEye(curious.right);
    expect(l.rx).toBeGreaterThan(16);
    expect(r.ry).toBeGreaterThan(19);
    expect(Math.abs(l.cx + r.cx - 240)).toBeLessThanOrEqual(1.2);
    expect(Math.abs(l.rx - r.rx)).toBeLessThanOrEqual(1.2);
    expect(Math.abs(l.ry - r.ry)).toBeLessThanOrEqual(1);
    expect(curious.mouth.halfWidth).toBeLessThanOrEqual(11);
    expect(curious.mouth.bow).toBeGreaterThan(0);
  });

  it("makes drowsy half-lidded with a gentle glimmer and happy/sleeping fully closed with no catchlight at all", () => {
    const drowsy = face("drowsy");
    const l = openEye(drowsy.left);
    const r = openEye(drowsy.right);
    expect(l.ry).toBeLessThan(l.rx * 0.7);
    expect(r.ry).toBeLessThan(r.rx * 0.7);
    expect(l.sparkle ?? 1).toBeLessThan(0.7);
    expect(r.sparkle ?? 1).toBeLessThan(0.7);
    // Suspicious stays a cute asymmetric squint, with both eyes still open.
    const suspicious = face("suspicious");
    expect(openEye(suspicious.right).ry).toBeLessThan(openEye(suspicious.left).ry);
    expect(openEye(suspicious.right).sparkle ?? 1).toBeLessThan(1);
  });

  it("blends open eyes into curved lids smoothly through the spring morph", () => {
    const idle = deerFaceFrame(0, 0, 1);
    const sleep = deerFaceFrame(7, 7, 1);
    expect(idle.open).toEqual([1, 1]);
    expect(sleep.open).toEqual([0, 0]);
    expect(idle.rings[0]).toHaveLength(48);
    expect(sleep.rings[0]).toHaveLength(48);
    const half = deerFaceFrame(0, 7, 0.5);
    expect(half.open[0]).toBeCloseTo(0.5, 6);
    expect(half.open[1]).toBeCloseTo(0.5, 6);
    for (const eye of [0, 1]) {
      for (const point of [0, 17, 47]) {
        expect(half.rings[eye]![point]![0]).toBeCloseTo((idle.rings[eye]![point]![0] + sleep.rings[eye]![point]![0]) / 2, 5);
        expect(half.rings[eye]![point]![1]).toBeCloseTo((idle.rings[eye]![point]![1] + sleep.rings[eye]![point]![1]) / 2, 5);
      }
    }
    expect(deerFaceFrame(0, 7, 4)).toEqual(sleep);
    expect(deerFaceFrame(0, 7, -3)).toEqual(idle);
    // Every designed slot produces finite, non-degenerate polygons.
    for (let slot = 0; slot < DEER_FACES.length; slot++) {
      const frame = deerFaceFrame(slot, slot, 1);
      for (const ring of frame.rings) {
        expect(ring).toHaveLength(48);
        expect(ring.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
        const xs = ring.map(([x]) => x);
        const ys = ring.map(([, y]) => y);
        expect(Math.max(...xs) - Math.min(...xs), String(slot)).toBeGreaterThan(20);
        expect(Math.max(...ys) - Math.min(...ys), String(slot)).toBeGreaterThan(12);
      }
    }
  });
});

describe("deer catchlights follow awake, open eyes only", () => {
  it("is full strength on wide-open eyes and fades as the lids narrow toward a blink", () => {
    expect(deerCatchlightGlow(1, 1, 1)).toBe(1);
    expect(deerCatchlightGlow(1, 1, 0.9)).toBe(1);
    expect(deerCatchlightGlow(1, 1, 0.74)).toBeCloseTo(1, 5);
    expect(deerCatchlightGlow(1, 1, 0.58)).toBeCloseTo(0.5, 5);
    expect(deerCatchlightGlow(1, 1, 0.5)).toBeCloseTo(0.25, 5);
    expect(deerCatchlightGlow(1, 1, 0.42)).toBe(0);
    expect(deerCatchlightGlow(1, 1, 0.2)).toBe(0);
    expect(deerCatchlightGlow(1, 1, 0.04)).toBe(0);
  });

  it("is absent on closed lids and only a dim glimmer on drowsy eyes", () => {
    expect(deerCatchlightGlow(0, 1, 1)).toBe(0);
    expect(deerCatchlightGlow(0, 0, 1)).toBe(0);
    expect(deerCatchlightGlow(1, 0.55, 1)).toBeCloseTo(0.55, 5);
    expect(deerCatchlightGlow(1, 0.55, 0.5)).toBeCloseTo(0.55 * 0.25, 5);
  });
});
