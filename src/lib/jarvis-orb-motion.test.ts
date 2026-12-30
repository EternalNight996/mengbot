import { describe, expect, it } from "vitest";
import {
  ORB_MOTION_EASE_RATE, ORB_MOTION_REDUCED_EASE_RATE, approachOrbValue, orbMotionEnergy, orbMotionPoseStep, orbMotionTarget, type OrbMotionPose,
} from "./jarvis-orb-motion";

describe("orb motion easing", () => {
  it("derives the loudness that drives each motion", () => {
    expect(orbMotionEnergy("speaking", 0, 0.8)).toBe(0.8); // ripple follows playback
    expect(orbMotionEnergy("listening", 0.7, 0.9)).toBe(0.7); // listening follows the mic
    expect(orbMotionEnergy("idle", 0.9, 0.4)).toBeCloseTo(0.45, 6); // everything else uses the damped mix
    expect(orbMotionEnergy("idle", Number.NaN, 9)).toBeCloseTo(0.5, 6);
  });

  it("gives each activity its own pose while staying finite for unknown states", () => {
    const idle = orbMotionTarget({ activity: "idle", mic: 0, play: 0 }, 0);
    const thinking = orbMotionTarget({ activity: "thinking", mic: 0, play: 0 }, 0);
    const speaking = orbMotionTarget({ activity: "speaking", mic: 0, play: 0.8 }, 0);
    const acting = orbMotionTarget({ activity: "acting", mic: 0, play: 0 }, 0);
    const error = orbMotionTarget({ activity: "error", mic: 0, play: 0 }, 0);
    expect(idle.radialScale).toBeCloseTo(1, 5);
    expect(thinking.radialScale).toBeCloseTo(0.6, 5);
    expect(thinking.spinSpeed).toBeCloseTo(3.4, 5);
    expect(speaking.radialScale).toBeGreaterThan(1.07); // pulls outward with the bot voice
    expect(acting.spinSpeed).toBeCloseTo(1.35, 5);
    expect(error.radialScale).toBe(1);
    for (const pose of [idle, thinking, speaking, acting, error, orbMotionTarget({ activity: "weird", mic: 5, play: -2 }, 12.3)]) {
      expect(Object.values(pose).every(Number.isFinite)).toBe(true);
    }
  });

  it("approaches a target exponentially, frame-rate independently, and never moves on a zero-length frame", () => {
    expect(approachOrbValue(0, 1, 0)).toBe(0);
    expect(approachOrbValue(0, 1, -50)).toBe(0);
    expect(approachOrbValue(0, 1, Number.NaN)).toBe(0);
    const one = approachOrbValue(0, 1, 16);
    expect(one).toBeCloseTo(1 - Math.exp(-0.016 * ORB_MOTION_EASE_RATE), 10);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(0.2);
    // Four 16 ms frames equal one 64 ms frame: no dependence on the display's refresh rate.
    let stepped = 0;
    for (let index = 0; index < 4; index += 1) stepped = approachOrbValue(stepped, 1, 16);
    expect(stepped).toBeCloseTo(approachOrbValue(0, 1, 64), 10);
    expect(approachOrbValue(1, 0, 1_000)).toBeLessThan(0.001);
    expect(approachOrbValue(0.4, Number.NaN, 16)).toBe(0.4);
  });

  it("eases every channel toward the new pose", () => {
    const from: OrbMotionPose = { spinSpeed: 0.3, radialScale: 1, brightness: 0.8, halo: 0.4, corePulse: 0.5 };
    const to: OrbMotionPose = { spinSpeed: 3.4, radialScale: 0.6, brightness: 0.9, halo: 0.5, corePulse: 0.72 };
    const step = orbMotionPoseStep(from, to, 16);
    for (const key of Object.keys(from) as Array<keyof OrbMotionPose>) {
      expect(step[key]).toBeGreaterThan(Math.min(from[key], to[key]));
      expect(step[key]).toBeLessThan(Math.max(from[key], to[key]));
    }
    expect(orbMotionPoseStep(from, to, 0)).toEqual(from);
  });

  it("muting while thinking no longer snaps the particle field inward in a single frame", () => {
    // A live call is in 'thinking' (violet swirl, orbit pulled in to ~0.6). The user clicks Mute: the tracker now reports
    // idle (breathing, orbit ~1.0). The drawn pose must travel between the two instead of jumping.
    const thinking = { activity: "thinking", mic: 0, play: 0 };
    const idle = { activity: "idle", mic: 0, play: 0 };
    const rate = ORB_MOTION_EASE_RATE;
    let pose = orbMotionTarget(thinking, 0);
    const before = pose.radialScale;
    const targetIdleFrame = orbMotionTarget(idle, 0.016);
    const snapDistance = Math.abs(targetIdleFrame.radialScale - before);
    expect(snapDistance).toBeGreaterThan(0.38); // the raw discontinuity that used to be drawn
    pose = orbMotionPoseStep(pose, targetIdleFrame, 16, rate);
    expect(Math.abs(pose.radialScale - before)).toBeLessThan(snapDistance * 0.2);
    expect(Math.abs(pose.spinSpeed - 3.4)).toBeLessThan(3.1 * 0.2);
    let previous = pose;
    let largestStep = Math.abs(pose.radialScale - before);
    for (let frame = 2; frame <= 90; frame += 1) {
      const t = frame * 0.016;
      const next = orbMotionPoseStep(previous, orbMotionTarget(idle, t), 16, rate);
      largestStep = Math.max(largestStep, Math.abs(next.radialScale - previous.radialScale));
      previous = next;
    }
    expect(largestStep).toBeLessThan(snapDistance * 0.2); // every visible frame moves only a small fraction
    expect(previous.radialScale).toBeGreaterThan(0.95); // and after ~1.5 s the orbit has arrived at idle geometry
    expect(previous.spinSpeed).toBeLessThan(0.5);
    // Reduced motion settles faster but still never snaps in one frame.
    let reduced = orbMotionTarget(thinking, 0);
    reduced = orbMotionPoseStep(reduced, targetIdleFrame, 16, ORB_MOTION_REDUCED_EASE_RATE);
    expect(reduced.radialScale).toBeGreaterThan(orbMotionPoseStep(orbMotionTarget(thinking, 0), targetIdleFrame, 16, rate).radialScale);
    expect(reduced.radialScale).toBeLessThan(targetIdleFrame.radialScale);
  });
});
