// Pure trajectory maths for the live-call fast lane: workspace clamping, coordinate space resolution, smooth path
// densification (Catmull-Rom through the given points) and a constant-speed time schedule at 60-120 Hz. Nothing here
// touches a timer, a socket or an operating-system cursor, so every rule is unit-testable in isolation.

export interface PixelPoint {
  x: number;
  y: number;
}

export interface WorkspaceSize {
  width: number;
  height: number;
}

/** One sampled pointer position: x/y in primary-desktop pixels, t in milliseconds from the start of this movement. */
export interface TimedPoint extends PixelPoint {
  t: number;
}

export type TrajectorySpace = "pixel" | "normalized";

export interface TrajectoryOptions {
  /** Sampling rate; validated by the DSL to 60-120 Hz. */
  frequencyHz: number;
  /** Explicit wall-clock duration of the movement. When omitted it is derived from speed and length. */
  durationMs?: number;
  /** Constant speed along the path when durationMs is omitted. */
  speedPxPerSec?: number;
  /** Upper bound on the distance between consecutive samples when durationMs is omitted (and a floor on sample count when it is given). */
  maxStepPx?: number;
  /** Extra safety clamp: every returned sample stays inside this workspace. */
  workspace?: WorkspaceSize;
  /** Fine polyline pieces per curve segment before arc-length resampling. */
  samplesPerSegment?: number;
}

export interface Trajectory {
  /** At least one sample, t strictly increasing from 0 up to durationMs. */
  samples: TimedPoint[];
  durationMs: number;
  lengthPx: number;
}

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const round2 = (value: number): number => Math.round(value * 100) / 100;
const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/** Clamps a pixel point to the inclusive workspace box [0,width-1] x [0,height-1]. Invalid workspace/point values are rejected. */
export function clampWorkspacePoint(point: PixelPoint, workspace: WorkspaceSize): PixelPoint {
  if (!Number.isFinite(workspace.width) || !Number.isFinite(workspace.height) || workspace.width < 1 || workspace.height < 1) {
    throw new RangeError("workspace must have positive finite width and height");
  }
  if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y)) throw new RangeError("point must be finite");
  const maxX = Math.max(0, workspace.width - 1);
  const maxY = Math.max(0, workspace.height - 1);
  return {
    x: Math.min(maxX, Math.max(0, point.x)),
    y: Math.min(maxY, Math.max(0, point.y)),
  };
}

/** Resolves a DSL coordinate in pixels or 0..1 of the workspace, then clamps it into the workspace. Throws on NaN/Infinity or an unsupported space. */
export function resolveWorkspacePoint(point: PixelPoint, space: TrajectorySpace, workspace: WorkspaceSize): PixelPoint {
  if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y)) throw new RangeError("point must be finite");
  if (space === "normalized") {
    const maxX = Math.max(0, workspace.width - 1);
    const maxY = Math.max(0, workspace.height - 1);
    return {
      x: Math.min(maxX, Math.max(0, Math.round(point.x * maxX))),
      y: Math.min(maxY, Math.max(0, Math.round(point.y * maxY))),
    };
  }
  if (space === "pixel") return clampWorkspacePoint(point, workspace);
  throw new RangeError("unsupported coordinate space");
}

/** A Catmull-Rom point on one segment: p1 -> p2 with neighbours p0 and p3, t in [0,1]. */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/**
 * Densifies control points into a fine polyline. One or two points stay a straight segment; three or more pass
 * through every control point along a uniform Catmull-Rom spline (endpoints are repeated for the end tangents).
 * The first and last control points are included exactly, in order.
 */
export function densifyPath(points: readonly PixelPoint[], samplesPerSegment = 16): PixelPoint[] {
  if (!points.length) return [];
  if (points.length === 1) return [{ x: points[0]!.x, y: points[0]!.y }];
  if (points.length === 2) return [{ x: points[0]!.x, y: points[0]!.y }, { x: points[1]!.x, y: points[1]!.y }];
  const pieces = Math.max(2, Math.floor(samplesPerSegment));
  const out: PixelPoint[] = [{ x: points[0]!.x, y: points[0]!.y }];
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[Math.max(0, index - 1)]!;
    const p1 = points[index]!;
    const p2 = points[index + 1]!;
    const p3 = points[Math.min(points.length - 1, index + 2)]!;
    for (let piece = 1; piece <= pieces; piece += 1) {
      const t = piece / pieces;
      out.push({ x: catmullRom(p0.x, p1.x, p2.x, p3.x, t), y: catmullRom(p0.y, p1.y, p2.y, p3.y, t) });
    }
  }
  // The last generated point is the spline evaluated at t=1 of the last segment, which equals the last control point.
  out[out.length - 1] = { x: points[points.length - 1]!.x, y: points[points.length - 1]!.y };
  return out;
}

/** Total Euclidean length of a polyline in pixels. */
export function measurePathLength(points: readonly PixelPoint[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(points[index]!.x - points[index - 1]!.x, points[index]!.y - points[index - 1]!.y);
  }
  return total;
}

/** Position at a distance along the polyline (clamped to its ends). Returns the nearest vertex when the polyline has no length. */
export function pointAtDistance(points: readonly PixelPoint[], distance: number): PixelPoint {
  const first = points[0] ?? { x: 0, y: 0 };
  if (points.length === 1 || !(distance > 0)) return { x: first.x, y: first.y };
  let travelled = 0;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const segment = Math.hypot(b.x - a.x, b.y - a.y);
    if (segment === 0) continue;
    if (travelled + segment >= distance) {
      const ratio = (distance - travelled) / segment;
      return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
    }
    travelled += segment;
  }
  const last = points[points.length - 1]!;
  return { x: last.x, y: last.y };
}

/**
 * Builds the timed pointer schedule for a path through already pixel-space points.
 *
 * - durationMs given: exactly N intervals over durationMs, where N = max(1, round(duration/frequency)) and, when
 *   maxStepPx is given, also at least ceil(length/maxStepPx).
 * - durationMs omitted: speedPxPerSec drives the pace, capped by maxStepPx, so spacing = min(speed/frequency, maxStepPx)
 *   and N = ceil(length / spacing); each sample is 1000/frequency ms after the previous one.
 * - A zero-length path returns a single sample at t=0 with durationMs 0 (or the explicit durationMs).
 * - Returned positions are rounded to 0.01 px and clamped to options.workspace when supplied.
 */
export function buildTrajectory(points: readonly PixelPoint[], options: TrajectoryOptions): Trajectory {
  if (!points.length) throw new RangeError("a trajectory needs at least one point");
  for (const point of points) {
    if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y)) throw new RangeError("trajectory points must be finite");
  }
  const frequencyHz = options.frequencyHz;
  if (!isFiniteNumber(frequencyHz) || frequencyHz <= 0) throw new RangeError("frequencyHz must be positive");
  if (options.durationMs !== undefined && (!isFiniteNumber(options.durationMs) || options.durationMs < 0)) throw new RangeError("durationMs must be >= 0");
  if (options.speedPxPerSec !== undefined && (!isFiniteNumber(options.speedPxPerSec) || options.speedPxPerSec <= 0)) throw new RangeError("speedPxPerSec must be > 0");
  if (options.maxStepPx !== undefined && (!isFiniteNumber(options.maxStepPx) || options.maxStepPx <= 0)) throw new RangeError("maxStepPx must be > 0");

  const requestedWorkspace = options.workspace;
  const finish = (x: number, y: number): PixelPoint => {
    const rounded = { x: round2(x), y: round2(y) };
    return requestedWorkspace ? clampWorkspacePoint(rounded, requestedWorkspace) : rounded;
  };
  const dense = densifyPath(points, options.samplesPerSegment ?? 16);
  let path = dense;
  if (requestedWorkspace) path = dense.map((point) => clampWorkspacePoint(point, requestedWorkspace));
  // The clamp may create zero-length pieces; lengths below are measured on the final path.
  const cumulative: number[] = [0];
  for (let index = 1; index < path.length; index += 1) {
    cumulative.push(cumulative[index - 1]! + Math.hypot(path[index]!.x - path[index - 1]!.x, path[index]!.y - path[index - 1]!.y));
  }
  const lengthPx = cumulative[cumulative.length - 1] ?? 0;
  const start = finish(path[0]!.x, path[0]!.y);
  if (lengthPx === 0) {
    const explicit = options.durationMs ?? 0;
    return { samples: [{ ...start, t: 0 }], durationMs: explicit, lengthPx: 0 };
  }
  const at = (distance: number): PixelPoint => {
    if (distance <= 0) return start;
    if (distance >= lengthPx) return finish(path[path.length - 1]!.x, path[path.length - 1]!.y);
    let low = 0;
    let high = cumulative.length - 1;
    while (low + 1 < high) {
      const mid = (low + high) >> 1;
      if (cumulative[mid]! <= distance) low = mid; else high = mid;
    }
    const a = path[low]!;
    const b = path[high]!;
    const segment = cumulative[high]! - cumulative[low]!;
    const ratio = segment === 0 ? 0 : (distance - cumulative[low]!) / segment;
    return finish(a.x + (b.x - a.x) * ratio, a.y + (b.y - a.y) * ratio);
  };

  let intervals: number;
  let durationMs: number;
  if (options.durationMs !== undefined) {
    durationMs = options.durationMs;
    intervals = Math.max(1, Math.round((durationMs / 1000) * frequencyHz));
    if (options.maxStepPx !== undefined) intervals = Math.max(intervals, Math.ceil(lengthPx / options.maxStepPx));
  } else {
    if (options.speedPxPerSec === undefined) throw new RangeError("speedPxPerSec or durationMs is required");
    const spacing = Math.min(options.speedPxPerSec / frequencyHz, options.maxStepPx ?? Number.POSITIVE_INFINITY);
    intervals = Math.max(1, Math.ceil(lengthPx / spacing));
    durationMs = (intervals / frequencyHz) * 1000;
  }
  const samples: TimedPoint[] = [];
  for (let index = 0; index <= intervals; index += 1) {
    const fraction = index / intervals;
    const position = index === intervals ? finish(path[path.length - 1]!.x, path[path.length - 1]!.y) : at(lengthPx * fraction);
    samples.push({ x: position.x, y: position.y, t: round3(durationMs * fraction) });
  }
  return { samples, durationMs: round3(durationMs), lengthPx: round3(lengthPx) };
}

/** Builds a straight two-point trajectory between two pixel positions. */
export function buildLineTrajectory(from: PixelPoint, to: PixelPoint, options: TrajectoryOptions): Trajectory {
  return buildTrajectory([from, to], options);
}
