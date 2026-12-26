// DOM-free motion envelope for the orb. Each activity has its own orbit geometry and spin speed; switching state (for
// example muting while the real-time voice assistant is thinking) used to snap the particle field between them in one frame. The target pose is
// still computed per activity, but what is drawn eases toward it, frame-rate independently, exactly like the palette.
import type { OrbMotion } from "./jarvis-orb-theme";
import { orbTheme } from "./jarvis-orb-theme";

export interface OrbMotionSample {
  readonly activity: string;
  readonly mic: number;
  readonly play: number;
}

/** The five scalar inputs drawSphere animates with; the rest of the look is derived from them and elapsed time. */
export interface OrbMotionPose {
  /** Radians per second added to the particle spin phase. */
  readonly spinSpeed: number;
  /** Shrinks or swells the whole particle orbit (thinking pulls it in to about 0.6, listening pushes it out past 1). */
  readonly radialScale: number;
  readonly brightness: number;
  readonly halo: number;
  readonly corePulse: number;
}

/** Time constant of the pose follower: 1 / rate seconds. About 110 ms at rate 9 feels immediate but never snaps. */
export const ORB_MOTION_EASE_RATE = 9;
/** Faster follower for people who asked for reduced motion: state changes settle quickly without travel animations. */
export const ORB_MOTION_REDUCED_EASE_RATE = 22;

function clamp01(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 0;
}

/** Loudness that drives the current motion: playback for speaking, microphone for listening, a damped mix otherwise. */
export function orbMotionEnergy(activity: string, micInput: unknown, playInput: unknown): number {
  const mic = clamp01(micInput);
  const play = clamp01(playInput);
  const motion: OrbMotion = orbTheme(activity).motion;
  if (motion === "ripple") return play;
  if (motion === "breathe" && activity === "listening") return mic;
  return Math.max(mic, play) * 0.5;
}

/** The pose an activity asks for at time t (seconds). Oscillations here are deliberate; smoothing happens on output. */
export function orbMotionTarget(sample: OrbMotionSample, t: number): OrbMotionPose {
  const activity = orbTheme(sample.activity).activity;
  const motion: OrbMotion = orbTheme(activity).motion;
  const mic = clamp01(sample.mic);
  const play = clamp01(sample.play);
  const energy = orbMotionEnergy(activity, mic, play);
  let spinSpeed = 0.34;
  let radialScale = 1;
  let brightness = 0.82;
  let halo = 0.4;
  let corePulse = 0.5;
  switch (motion) {
    case "breathe": {
      const breath = 0.5 + 0.5 * Math.sin(t * 1.45);
      const listening = activity === "listening";
      spinSpeed = listening ? 0.5 + mic * 1.45 : 0.32 + mic * 0.42;
      radialScale = 1 + 0.026 * Math.sin(t * 1.45) + (listening ? mic * 0.07 : mic * 0.03);
      brightness = listening ? 0.8 + mic * 0.2 : 0.76 + 0.08 * breath;
      halo = listening ? 0.46 + mic * 0.36 : 0.34 + 0.16 * breath + mic * 0.1;
      corePulse = listening ? 0.52 + 0.36 * breath + mic * 0.28 : 0.5 + 0.28 * breath;
      break;
    }
    case "swirl": {
      spinSpeed = 3.4 + 0.6 * Math.sin(t * 1.2);
      radialScale = 0.6 + 0.11 * Math.sin(t * 1.8) + 0.04 * Math.sin(t * 3.4);
      brightness = 0.9 + 0.1 * Math.sin(t * 2.4);
      halo = 0.5 + 0.12 * Math.sin(t * 2.1);
      corePulse = 0.72 + 0.24 * Math.sin(t * 2.2);
      break;
    }
    case "pulse": {
      const beat = 0.5 + 0.5 * Math.sin(t * 5.8);
      spinSpeed = 1.35;
      radialScale = 1 + 0.034 * Math.sin(t * 5.8) + 0.013 * Math.sin(t * 2.3);
      brightness = 0.86 + 0.14 * beat;
      halo = 0.46 + 0.24 * beat;
      corePulse = 0.56 + 0.34 * beat;
      break;
    }
    case "ripple": {
      spinSpeed = 0.7 + energy * 1.5;
      radialScale = 1 + energy * (0.095 + 0.04 * Math.sin(t * 8.2));
      brightness = 0.72 + energy * 0.28;
      halo = 0.36 + 0.46 * energy;
      corePulse = 0.34 + 0.66 * energy;
      break;
    }
    case "shake": {
      spinSpeed = 0.45;
      radialScale = 1;
      brightness = 0.8;
      halo = 0.42 + 0.16 * Math.abs(Math.sin(t * 9));
      corePulse = 0.55 + 0.15 * Math.abs(Math.sin(t * 9));
      break;
    }
  }
  return { spinSpeed, radialScale, brightness, halo, corePulse };
}

/** Exponential approach that is independent of frame rate; non-finite input degrades to the previous value. */
export function approachOrbValue(from: number, to: number, elapsedMs: number, rate = ORB_MOTION_EASE_RATE): number {
  const start = Number.isFinite(from) ? from : 0;
  const ms = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  if (!Number.isFinite(to) || ms <= 0) return start;
  const target = to;
  const speed = Number.isFinite(rate) ? Math.max(0.01, rate) : ORB_MOTION_EASE_RATE;
  return start + (target - start) * (1 - Math.exp(-(ms / 1000) * speed));
}

/** One displayed frame of the pose: every channel eases from what was on screen toward the new target. */
export function orbMotionPoseStep(from: OrbMotionPose, to: OrbMotionPose, elapsedMs: number, rate = ORB_MOTION_EASE_RATE): OrbMotionPose {
  return {
    spinSpeed: approachOrbValue(from.spinSpeed, to.spinSpeed, elapsedMs, rate),
    radialScale: approachOrbValue(from.radialScale, to.radialScale, elapsedMs, rate),
    brightness: approachOrbValue(from.brightness, to.brightness, elapsedMs, rate),
    halo: approachOrbValue(from.halo, to.halo, elapsedMs, rate),
    corePulse: approachOrbValue(from.corePulse, to.corePulse, elapsedMs, rate),
  };
}
