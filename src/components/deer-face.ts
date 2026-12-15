import type { Ring } from "./cursor-face-data";

/**
 * The deer mascot's own face shapes. The shared cursor dataset draws heavy, tilted polygons that give a
 * blob character its attitude, but on the round fawn they read as dull dark beans: uneven blobs, cross looks
 * and thick bar "closed" eyes. Deer keep the same expression engine (spring morphs, blinks, gaze, lip-sync,
 * reduced motion) while drawing softer, rounded eyes from this small, isolated table instead.
 *
 * Everything here is in face space, the coordinates the engine's face is authored in (face centre 120,122.5).
 * Only the deer silhouette turns this on; every other mascot keeps the untouched cursor shapes.
 */

export type DeerOpenEye = {
  kind: "open";
  cx: number;
  cy: number;
  /** horizontal and vertical radius of the rounded eye. */
  rx: number;
  ry: number;
  /** clockwise degrees in the y-down face space. */
  tilt?: number;
  /** How lively the catchlights are, 0..1. Drowsy eyes keep only a faint glimmer. */
  sparkle?: number;
};

export type DeerClosedEye = {
  kind: "closed";
  cx: number;
  cy: number;
  /** Half the width of the soft arc. */
  rx: number;
  /** Signed sagitta: negative arches up like a happy smile, positive bows down like a sleepy lid. */
  curve: number;
  /** Thickest part of the tapered lash. */
  weight?: number;
  tilt?: number;
};

export type DeerEye = DeerOpenEye | DeerClosedEye;

export type DeerMouth = {
  /** Centre on the face. */
  x: number;
  y: number;
  /** Half width of the smile curve. */
  halfWidth: number;
  /** Positive bows down into a smile, negative turns down at the corners. */
  bow: number;
  /** Degrees, positive clockwise. */
  angle?: number;
};

export type DeerFace = { left: DeerEye; right: DeerEye; mouth: DeerMouth };

const open = (cx: number, cy: number, rx: number, ry: number, tilt = 0, sparkle = 1): DeerOpenEye => ({ kind: "open", cx, cy, rx, ry, tilt, sparkle });
const closed = (cx: number, cy: number, rx: number, curve: number, weight = 8.4, tilt = 0): DeerClosedEye => ({ kind: "closed", cx, cy, rx, curve, weight, tilt });

const EYES = (): DeerFace => ({
  left: open(91.2, 119.4, 15.4, 19.6, -3),
  right: open(148.8, 119.4, 15.4, 19.6, 3),
  mouth: { x: 120.4, y: 166.5, halfWidth: 15.5, bow: 5.4 },
});

/** 25 slots, indexed like the shared expression ids so engine code can stay a pure lookup. */
export const DEER_FACES: readonly DeerFace[] = (() => {
  const faces: DeerFace[] = [];
  const set = (index: number, face: DeerFace) => { faces[index] = face; };
  // 0 — idle: warm, even, friendly.
  set(0, EYES());
  // 1 — happy: bright upward smiling eyes and a wide, open smile.
  set(1, {
    left: closed(92.2, 125.6, 17.8, -10.2, 8.4, -3),
    right: closed(147.8, 125.6, 17.8, -10.2, 8.4, 3),
    mouth: { x: 120.5, y: 168.2, halfWidth: 24.5, bow: 13.5 },
  });
  // 2 — curious: big round sparkling eyes, only a touch of natural asymmetry.
  set(2, {
    left: open(91, 119.2, 17.2, 19.2, -3),
    right: open(149, 118.2, 18.1, 19.9, 3),
    mouth: { x: 121.6, y: 166.8, halfWidth: 10.5, bow: 5.2 },
  });
  // 3 — drowsy: soft half-lidded eyes, only a faint glimmer, tiny resting mouth.
  set(3, {
    left: open(91, 122.2, 16.4, 9.4, -4, 0.55),
    right: open(149, 122.2, 16.4, 9.4, 4, 0.55),
    mouth: { x: 120.5, y: 167.2, halfWidth: 11.5, bow: 1.4 },
  });
  // 4 — working: keen, slightly narrowed eyes leaning in, small confident smile.
  set(4, {
    left: open(91, 120.2, 14.8, 18.4, 2.6),
    right: open(149, 120.2, 14.8, 18.4, -2.6),
    mouth: { x: 120.6, y: 167, halfWidth: 13.5, bow: 3.4 },
  });
  // 5 — thinking: a glance up and to the side, one eye a little wider, pursed little mouth.
  set(5, {
    left: open(97, 117.4, 14.8, 18.2, 5),
    right: open(155.5, 113.8, 15.8, 19.2, 5),
    mouth: { x: 123.5, y: 167.2, halfWidth: 11, bow: 1.6, angle: -10 },
  });
  // 6 — listening: tall, bright, attentive eyes and a small soft smile.
  set(6, {
    left: open(90.8, 119, 15.6, 21.2, -2.5),
    right: open(149.2, 119, 15.6, 21.2, 2.5),
    mouth: { x: 120.5, y: 167.2, halfWidth: 12.2, bow: 4.8 },
  });
  // 7 — sleeping: two soft downward lids, peacefully bowed, tiny relaxed mouth.
  set(7, {
    left: closed(92.4, 122.6, 17.4, 8.8, 8.2, -3),
    right: closed(147.6, 122.6, 17.4, 8.8, 8.2, 3),
    mouth: { x: 120.5, y: 167, halfWidth: 11, bow: 1.4 },
  });
  // 8 — suspicious: one bright open eye, one gently narrowed, wry little mouth.
  set(8, {
    left: open(92, 119.4, 15.6, 19.2, -2),
    right: open(149, 121.2, 15.2, 11.6, 2, 0.75),
    mouth: { x: 120.5, y: 167.4, halfWidth: 13, bow: -1.2, angle: -5 },
  });
  // 9 — proud: large bright eyes lifted a little, broad pleased smile.
  set(9, {
    left: open(91.4, 118.6, 16.2, 20.2, -4),
    right: open(148.6, 118.6, 16.2, 20.2, 4),
    mouth: { x: 120.8, y: 168, halfWidth: 21, bow: 10.2, angle: -2 },
  });
  // 10 — excited / laughing: biggest sparkling eyes, biggest smile.
  set(10, {
    left: open(90.4, 118.8, 18.2, 20.4, -3.5),
    right: open(149.6, 118.8, 18.2, 20.4, 3.5),
    mouth: { x: 120.5, y: 168.4, halfWidth: 24, bow: 13.2 },
  });
  // 11 — surprised: wide round eyes, tiny round gasp.
  set(11, {
    left: open(91, 118.4, 18.8, 21.8, -1),
    right: open(149, 118.4, 18.8, 21.8, 1),
    mouth: { x: 120.5, y: 167, halfWidth: 8.6, bow: 5.8 },
  });
  // 12 — playful: a sparkly open eye and a happy wink.
  set(12, {
    left: open(91.4, 119.4, 15.6, 20.2, -3),
    right: closed(147.8, 124.8, 17.2, -9.8, 8.2, 3),
    mouth: { x: 120.8, y: 168, halfWidth: 19, bow: 9.4, angle: 2 },
  });
  // 13 — sad: drooping lids and a small down-turned mouth.
  set(13, {
    left: closed(92, 120.8, 16.8, 8.2, 7.8, -6),
    right: closed(148, 120.8, 16.8, 8.2, 7.8, 6),
    mouth: { x: 120.5, y: 167.4, halfWidth: 12.5, bow: -5.5 },
  });
  // 14 — angry / determined: narrowed eyes pressing in, resolute little frown.
  set(14, {
    left: open(91, 120.8, 15, 15.4, 9),
    right: open(149, 120.8, 15, 15.4, -9),
    mouth: { x: 120.5, y: 167.2, halfWidth: 12, bow: -3.6 },
  });
  // 15 — shy: smaller, lower, softer eyes and a tiny bashful smile.
  set(15, {
    left: open(92, 121.2, 13.4, 16.2, -6),
    right: open(148, 121.2, 13.4, 16.2, 6),
    mouth: { x: 120.5, y: 167, halfWidth: 9.4, bow: 4.2 },
  });
  // Remaining engine ids borrow a fitting designed face so every id stays drawable.
  const aliases = [0, 6, 2, 9, 10, 0, 4, 1, 8, 3];
  for (let index = 16; index < 25; index++) set(index, faces[aliases[index - 16]!]!);
  return faces;
})();

/** Which designed deer face each engine state wears. Nothing here cycles into the heavy cursor shapes. */
const STATE_FACE: Record<string, number> = {
  idle: 0,
  happy: 1,
  curious: 2,
  drowsy: 3,
  working: 4,
  thinking: 5,
  listening: 6,
  sleeping: 7,
  suspicious: 8,
  proud: 9,
  excited: 10,
  laughing: 10,
  celebrate: 10,
  surprised: 11,
  scared: 11,
  alerting: 11,
  playful: 12,
  shy: 15,
  sad: 13,
  angry: 14,
  confused: 5,
  searching: 5,
  bored: 3,
  waking: 3,
  powering_down: 3,
  "powering-down": 3,
  orbit: 4,
  radar: 6,
  progress: 4,
  spawning: 2,
  humming: 0,
  loading: 6,
  dictating: 6,
  writing: 5,
  sending: 10,
  receiving: 6,
  uploading: 4,
  notifying: 11,
  dragging: 2,
  bouncing: 10,
};

export const deerExpressionForState = (state: string): number => STATE_FACE[state] ?? 0;

const POINTS = 48;
const TAU = Math.PI * 2;

const rotate = (x: number, y: number, degrees: number): [number, number] => {
  if (!degrees) return [x, y];
  const radians = (degrees * Math.PI) / 180;
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return [x * c - y * s, x * s + y * c];
};

/** A smooth rounded eye, clockwise from its rightmost point. */
function openRing(eye: DeerOpenEye): Ring {
  return Array.from({ length: POINTS }, (_, index): [number, number] => {
    const angle = (index / POINTS) * TAU;
    const [x, y] = rotate(Math.cos(angle) * eye.rx, Math.sin(angle) * eye.ry, eye.tilt ?? 0);
    return [eye.cx + x, eye.cy + y];
  });
}

/**
 * A soft, tapered lid: a thick arc that melts into fine tips instead of a blunt bar. The outline walks the
 * same clockwise right -> bottom -> left -> top loop as an open eye so the engine's spring can morph
 * between the two without a jump.
 */
function closedRing(eye: DeerClosedEye): Ring {
  const weight = eye.weight ?? 8.4;
  const tilt = eye.tilt ?? 0;
  const half = weight / 2;
  const at = (u: number, side: 1 | -1): [number, number] => {
    const slope = -2 * eye.curve * u;
    const length = Math.hypot(eye.rx, slope);
    const w = half * Math.pow(Math.max(0, 1 - u * u), 0.42);
    // Unit normal with positive y at the crown; + is the lower edge, - the upper edge.
    const nx = (-slope / length) * w * side;
    const ny = (eye.rx / length) * w * side;
    const [x, y] = rotate(u * eye.rx + nx, eye.curve * (1 - u * u) + ny, tilt);
    return [eye.cx + x, eye.cy + y];
  };
  const ring: Ring = [];
  for (let index = 0; index <= POINTS / 2; index++) {
    const u = 1 - (index / (POINTS / 2)) * 2;
    ring.push(at(u, 1));
  }
  for (let index = 1; index < POINTS / 2; index++) {
    const u = -1 + (index / (POINTS / 2)) * 2;
    ring.push(at(u, -1));
  }
  return ring;
}

const eyeRing = (eye: DeerEye): Ring => (eye.kind === "open" ? openRing(eye) : closedRing(eye));
const eyeOpen = (eye: DeerEye): number => (eye.kind === "open" ? 1 : 0);
const eyeSparkle = (eye: DeerEye): number => (eye.kind === "open" ? eye.sparkle ?? 1 : 0);

/** Every designed face as ready-to-blend polygons. */
const RINGS: Ring[][] = DEER_FACES.map((face) => [eyeRing(face.left), eyeRing(face.right)]);

export type DeerFrame = {
  rings: Ring[];
  /** 0 for a closed lid, 1 for a wide-open eye; catchlights follow this so lashes never wear white dots. */
  open: [number, number];
  /** How bright the catchlights should be on each open eye. */
  sparkle: [number, number];
  mouth: { x: number; y: number; halfWidth: number; bow: number; angle: number };
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * How visible an eye's catchlights may be: only on an open eye, scaled by its liveliness, and gone as soon as the
 * lids narrow past `blink` 0.74 on the way to 0.42 — so a blink, a soft lash or a sleeping eye never shows white
 * dots sitting on the lid.
 */
export function deerCatchlightGlow(open: number, sparkle: number, blink: number): number {
  return clamp01(open * sparkle * clamp01((blink - 0.42) / 0.32));
}

/** The deer's face at a point in the engine's morph between two expression slots. */
export function deerFaceFrame(fromIndex: number, toIndex: number, progress: number): DeerFrame {
  const from = DEER_FACES[fromIndex] ?? DEER_FACES[0]!;
  const to = DEER_FACES[toIndex] ?? DEER_FACES[0]!;
  const fromRings = RINGS[fromIndex] ?? RINGS[0]!;
  const toRings = RINGS[toIndex] ?? RINGS[0]!;
  const t = Math.min(1, Math.max(0, progress));
  const rings = t >= 1 || from === to
    ? toRings.map((ring) => ring.map(([x, y]): [number, number] => [x, y]))
    : fromRings.map((ring, eye) => ring.map(([x, y], point): [number, number] => [lerp(x, toRings[eye]![point]![0], t), lerp(y, toRings[eye]![point]![1], t)]));
  const [fl, fr] = [from.left, from.right];
  const [tl, tr] = [to.left, to.right];
  // Exact endpoints at rest, so a settled face is identical to its table entry and never jitters by an epsilon.
  const at = (a: number, b: number) => (t <= 0 ? a : t >= 1 ? b : a + (b - a) * t);
  return {
    rings,
    open: [at(eyeOpen(fl), eyeOpen(tl)), at(eyeOpen(fr), eyeOpen(tr))],
    sparkle: [at(eyeSparkle(fl), eyeSparkle(tl)), at(eyeSparkle(fr), eyeSparkle(tr))],
    mouth: {
      x: at(from.mouth.x, to.mouth.x),
      y: at(from.mouth.y, to.mouth.y),
      halfWidth: at(from.mouth.halfWidth, to.mouth.halfWidth),
      bow: at(from.mouth.bow, to.mouth.bow),
      angle: at(from.mouth.angle ?? 0, to.mouth.angle ?? 0),
    },
  };
}
