import { describe, expect, it } from "vitest";
import {
  buildLineTrajectory, buildTrajectory, clampWorkspacePoint, densifyPath, measurePathLength, pointAtDistance, resolveWorkspacePoint,
} from "./live-fast-trajectory.ts";

const close = (actual: number, expected: number, digits = 6) => expect(actual).toBeCloseTo(expected, digits);

describe("workspace clamping and coordinate resolution", () => {
  it("clamps pixel points into the inclusive workspace box", () => {
    const workspace = { width: 1920, height: 1080 };
    expect(clampWorkspacePoint({ x: -10, y: -0.5 }, workspace)).toEqual({ x: 0, y: 0 });
    expect(clampWorkspacePoint({ x: 5000, y: 5000 }, workspace)).toEqual({ x: 1919, y: 1079 });
    expect(clampWorkspacePoint({ x: 959.5, y: 539 }, workspace)).toEqual({ x: 959.5, y: 539 });
  });

  it("rejects non-finite points, invalid workspaces and unsupported coordinate spaces", () => {
    expect(() => clampWorkspacePoint({ x: Number.NaN, y: 1 }, { width: 10, height: 10 })).toThrow(RangeError);
    expect(() => clampWorkspacePoint({ x: 1, y: 1 }, { width: 0, height: 10 })).toThrow(RangeError);
    expect(() => resolveWorkspacePoint({ x: 0.5, y: 0.5 }, "percent" as never, { width: 10, height: 10 })).toThrow(RangeError);
  });

  it("maps normalized 0..1 to the full pixel span and clamps out-of-range pixel input", () => {
    const workspace = { width: 1921, height: 1081 };
    expect(resolveWorkspacePoint({ x: 0, y: 0 }, "normalized", workspace)).toEqual({ x: 0, y: 0 });
    expect(resolveWorkspacePoint({ x: 1, y: 1 }, "normalized", workspace)).toEqual({ x: 1920, y: 1080 });
    expect(resolveWorkspacePoint({ x: 0.5, y: 0.25 }, "normalized", workspace)).toEqual({ x: 960, y: 270 });
    expect(resolveWorkspacePoint({ x: -20, y: 99999 }, "pixel", workspace)).toEqual({ x: 0, y: 1080 });
  });
});

describe("path densification and measurement", () => {
  it("keeps one or two points exact and passes through every control point of a smooth curve", () => {
    expect(densifyPath([{ x: 3, y: 4 }])).toEqual([{ x: 3, y: 4 }]);
    expect(densifyPath([{ x: 0, y: 0 }, { x: 10, y: 5 }])).toEqual([{ x: 0, y: 0 }, { x: 10, y: 5 }]);
    const controls = [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 0 }];
    const dense = densifyPath(controls, 8);
    expect(dense).toHaveLength(17);
    expect(dense[0]).toEqual(controls[0]);
    expect(dense[8]!.x).toBeCloseTo(50, 9);
    expect(dense[8]!.y).toBeCloseTo(50, 9);
    expect(dense[16]).toEqual(controls[2]);
    // Curvature: the midpoint of the first spline segment is not the chord midpoint (25,25).
    const mid = dense[4]!;
    expect(Math.abs(mid.x - 25)).toBeGreaterThan(1);
    expect(Math.abs(mid.y - 25)).toBeGreaterThan(1);
  });

  it("measures polyline length and finds points along it", () => {
    const path = [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 14 }];
    expect(measurePathLength(path)).toBe(15);
    expect(pointAtDistance(path, 0)).toEqual({ x: 0, y: 0 });
    expect(pointAtDistance(path, 2.5)).toEqual({ x: 1.5, y: 2 });
    expect(pointAtDistance(path, 10)).toEqual({ x: 3, y: 9 });
    expect(pointAtDistance(path, 999)).toEqual({ x: 3, y: 14 });
  });
});

describe("constant-speed time schedules", () => {
  it("samples a straight line at frequency spacing derived from speed", () => {
    const trajectory = buildLineTrajectory({ x: 0, y: 0 }, { x: 100, y: 0 }, { frequencyHz: 100, speedPxPerSec: 1000 });
    expect(trajectory.lengthPx).toBe(100);
    expect(trajectory.durationMs).toBe(100);
    expect(trajectory.samples).toHaveLength(11);
    trajectory.samples.forEach((sample, index) => {
      close(sample.x, index * 10);
      expect(sample.y).toBe(0);
      close(sample.t, index * 10, 3);
    });
    expect(trajectory.samples[0]!.t).toBe(0);
    expect(trajectory.samples.at(-1)!.x).toBe(100);
  });

  it("limits the step distance with maxStepPx, trading speed for more samples", () => {
    const trajectory = buildLineTrajectory({ x: 0, y: 0 }, { x: 100, y: 0 }, { frequencyHz: 100, speedPxPerSec: 1000, maxStepPx: 4 });
    expect(trajectory.samples).toHaveLength(26); // 25 intervals of 4 px
    expect(trajectory.durationMs).toBe(250); // 25 / 100 Hz
    for (let index = 1; index < trajectory.samples.length; index += 1) {
      expect(Math.abs(trajectory.samples[index]!.x - trajectory.samples[index - 1]!.x)).toBeLessThanOrEqual(4);
      close(trajectory.samples[index]!.t - trajectory.samples[index - 1]!.t, 10, 3);
    }
  });

  it("honours an explicit duration and still reaches the endpoint, with a monotonic schedule", () => {
    const trajectory = buildLineTrajectory({ x: 0, y: 0 }, { x: 100, y: 0 }, { frequencyHz: 90, durationMs: 200 });
    expect(trajectory.samples).toHaveLength(19); // round(0.2 * 90) = 18 intervals
    expect(trajectory.durationMs).toBe(200);
    expect(trajectory.samples[0]).toMatchObject({ x: 0, y: 0, t: 0 });
    expect(trajectory.samples.at(-1)).toMatchObject({ x: 100, y: 0, t: 200 });
    for (let index = 1; index < trajectory.samples.length; index += 1) {
      expect(trajectory.samples[index]!.t).toBeGreaterThan(trajectory.samples[index - 1]!.t);
      expect(trajectory.samples[index]!.x).toBeGreaterThan(trajectory.samples[index - 1]!.x);
    }
  });

  it("samples curves through the control points at 60-120 Hz and stays inside the workspace", () => {
    for (const frequencyHz of [60, 90, 120]) {
      const controls = [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 0 }];
      const trajectory = buildTrajectory(controls, { frequencyHz, durationMs: 240, workspace: { width: 101, height: 51 } });
      expect(trajectory.samples[0]).toMatchObject({ x: 0, y: 0, t: 0 });
      expect(trajectory.samples.at(-1)).toMatchObject({ x: 100, y: 0, t: 240 });
      // Symmetric curve: the sample nearest the middle time sits on the middle control point (to within one step).
      const nearest = trajectory.samples.reduce((best, sample) => (Math.abs(sample.t - 120) < Math.abs(best.t - 120) ? sample : best));
      expect(Math.hypot(nearest.x - 50, nearest.y - 50)).toBeLessThanOrEqual(2.5);
      for (const sample of trajectory.samples) {
        expect(sample.x).toBeGreaterThanOrEqual(0);
        expect(sample.x).toBeLessThanOrEqual(100);
        expect(sample.y).toBeGreaterThanOrEqual(0);
        expect(sample.y).toBeLessThanOrEqual(50);
        expect(Number.isFinite(sample.t)).toBe(true);
      }
      for (let index = 1; index < trajectory.samples.length; index += 1) {
        expect(trajectory.samples[index]!.t).toBeGreaterThan(trajectory.samples[index - 1]!.t);
      }
    }
  });

  it("clamps every sample to the workspace even when control points lie outside it", () => {
    const trajectory = buildTrajectory([{ x: -50, y: -50 }, { x: 500, y: 500 }], { frequencyHz: 60, durationMs: 100, workspace: { width: 200, height: 100 } });
    expect(trajectory.samples[0]).toMatchObject({ x: 0, y: 0 });
    expect(trajectory.samples.at(-1)).toMatchObject({ x: 199, y: 99 });
    for (const sample of trajectory.samples) {
      expect(sample.x).toBeGreaterThanOrEqual(0);
      expect(sample.x).toBeLessThanOrEqual(199);
      expect(sample.y).toBeGreaterThanOrEqual(0);
      expect(sample.y).toBeLessThanOrEqual(99);
    }
  });

  it("returns a single zero-duration sample for a zero-length path (a dot)", () => {
    const trajectory = buildTrajectory([{ x: 4.444, y: 8.888 }], { frequencyHz: 90, speedPxPerSec: 700 });
    expect(trajectory.samples).toEqual([{ x: 4.44, y: 8.89, t: 0 }]);
    expect(trajectory.durationMs).toBe(0);
    expect(trajectory.lengthPx).toBe(0);
    expect(buildTrajectory([{ x: 5, y: 5 }, { x: 5, y: 5 }], { frequencyHz: 90, speedPxPerSec: 700 }).samples).toHaveLength(1);
  });

  it("rejects empty, non-finite or under-specified trajectories", () => {
    expect(() => buildTrajectory([], { frequencyHz: 90, speedPxPerSec: 700 })).toThrow(RangeError);
    expect(() => buildTrajectory([{ x: Number.POSITIVE_INFINITY, y: 0 }], { frequencyHz: 90, speedPxPerSec: 700 })).toThrow(RangeError);
    expect(() => buildTrajectory([{ x: 0, y: 0 }, { x: 1, y: 0 }], { frequencyHz: 0, speedPxPerSec: 700 })).toThrow(RangeError);
    expect(() => buildTrajectory([{ x: 0, y: 0 }, { x: 1, y: 0 }], { frequencyHz: 90 })).toThrow(RangeError);
    expect(() => buildTrajectory([{ x: 0, y: 0 }, { x: 1, y: 0 }], { frequencyHz: 90, durationMs: 100, maxStepPx: 0 })).toThrow(RangeError);
  });
});
