/**
 * 守夜 (night watch): the owl mascot's own face — two cream face discs, round ink eyes and a warm-sand beak, in the
 * eight expressions the design language has (calm, happy, focus, thinking, sleepy, confused, sorry, celebrate) plus the
 * rest of the engine's ids, mapped onto them.
 *
 * The design exports draw the face as one flat group (eyes, beak, smile); here the same proportions are authored in face
 * space so the shared expression engine can morph them: spring transitions, blinks, gaze, lip-sync and reduced motion all
 * keep working, exactly as they do for the fawn.
 *
 * Every number here is a multiple of the look's own eye radii and disc offset (owl-look.ts), so one table draws every
 * candidate: the expressions keep their own personalities as the eyes grow, rather than being re-authored per size.
 *
 * Two materials never follow the bot's colour: the cream face discs (which follow the chosen face colour instead) and the
 * sand beak. The eyes take the ink that reads on the disc — the design's 墨 on a cream face, cream on a dark one — so the
 * white/black face feature always leaves the eyes visible. The maths lives in face-geometry.ts.
 */

import type { AuthoredFace, AuthoredFrame, AuthoredEye } from "./face-geometry.ts";
import { authoredFaceFrame, catchlightGlow, closedEye, faceRings, openEye } from "./face-geometry.ts";
import { OWL_LOOK, type OwlLook } from "./owl-look.ts";

/** tokens.json: 奶油 cream — the two face discs. */
export const OWL_CREAM = "#F7F4EC";
/** tokens.json: 墨 ink — the eyes on a cream face. */
export const OWL_INK = "#17102E";
/** tokens.json: 暖砂 sand — the beak (and the head lamp the body carries). */
export const OWL_SAND = "#E0C8A2";
/** tokens.json: 盘紫 plate — the design's own body colour, used where the flat mark is drawn. */
export const OWL_PLATE = "#2B1B56";

export interface OwlPalette {
  /** The face disc behind each eye. */
  disc: string;
  /** The eyes, the smile and the catchlights' opposite: whichever ink reads on the disc. */
  ink: string;
  /** The beak, always warm sand: a material colour the palette never repaints. */
  beak: string;
}

/**
 * What the chosen face feature paints on the owl: nothing chosen keeps the design's cream discs and ink eyes, white is a
 * white disc with ink eyes, black is a dark disc with cream eyes. The two features stay a contrast pair, so no choice can
 * hide the eyes inside the disc.
 */
export function owlFacePalette(faceColor?: unknown): OwlPalette {
  const chosen = faceColor === "white" || faceColor === "black" ? faceColor : null;
  if (chosen === "black") return { disc: OWL_INK, ink: OWL_CREAM, beak: OWL_SAND };
  if (chosen === "white") return { disc: "#FFFFFF", ink: OWL_INK, beak: OWL_SAND };
  return { disc: OWL_CREAM, ink: OWL_INK, beak: OWL_SAND };
}

/** One eye, as multiples of the look's own eye: offsets and radii are fractions of `eyeRx` / `eyeRy`. */
interface OwlEyeSpec {
  /** Offset from the eye's own centre, in eye radii. */
  dx?: number;
  dy?: number;
  /** An open eye: the radii, in eye radii. */
  rx?: number;
  ry?: number;
  tilt?: number;
  sparkle?: number;
  /** A closed lid: half its width (eye radii), its sagitta and its lash weight. */
  lid?: { rx: number; curve: number; weight: number };
}

/** One expression: both eyes and the smile, all in eye radii. */
interface OwlFaceSpec {
  left: OwlEyeSpec;
  right: OwlEyeSpec;
  mouth: { dx?: number; dy?: number; halfWidth: number; bow: number; angle?: number };
}

export interface OwlFaceSet {
  /** The two cream discs, centred on the eyes as the export draws them. */
  discs: ReadonlyArray<{ cx: number; cy: number; r: number }>;
  /** The beak: a warm-sand triangle, apex up, sitting in the seam between the discs. */
  beak: { apex: readonly [number, number]; left: readonly [number, number]; right: readonly [number, number] };
  beakPath: string;
  /** 25 slots, indexed like the shared expression ids so engine code can stay a pure lookup. */
  faces: readonly AuthoredFace[];
}

/**
 * The authored faces, in multiples of the look. Slots 0–15 are the designed faces; 16–24 borrow a fitting one so every
 * engine id stays drawable.
 */
const OWL_FACE_SPECS: readonly OwlFaceSpec[] = [
  // 0 — calm: the resting night watch, round ink eyes and no mouth at all.
  { left: { tilt: -2 }, right: { tilt: 2 }, mouth: { halfWidth: 0, bow: 0, dy: 2.35 } },
  // 1 — happy: both eyes closed into upward arcs, and a smile under the beak.
  {
    left: { dx: 0.068, dy: 0.338, tilt: -3, lid: { rx: 1.164, curve: -0.649, weight: 0.584 } },
    right: { dx: -0.068, dy: 0.338, tilt: 3, lid: { rx: 1.164, curve: -0.649, weight: 0.584 } },
    mouth: { dx: 0.034, dy: 2.6, halfWidth: 0.685, bow: 0.351 },
  },
  // 2 — curious: bigger round eyes, one a touch wider, and a small round mouth.
  {
    left: { dx: -0.041, dy: -0.039, rx: 1.082, ry: 1.078, tilt: -2.5 },
    right: { dx: 0.041, dy: -0.065, rx: 1.123, ry: 1.117, tilt: 2.5 },
    mouth: { dx: 0.068, dy: 2.6, halfWidth: 0.37, bow: 0.208 },
  },
  // 3 — drowsy: soft half-lidded eyes keeping only a faint glimmer, tiny resting mouth.
  {
    left: { dx: -0.014, dy: 0.143, rx: 1.055, ry: 0.545, tilt: -3, sparkle: 0.55 },
    right: { dx: 0.014, dy: 0.143, rx: 1.055, ry: 0.545, tilt: 3, sparkle: 0.55 },
    mouth: { dx: 0.034, dy: 2.6, halfWidth: 0.301, bow: 0.065 },
  },
  // 4 — focus: the design's 专注 face, the eyes pressed into two flat bars over a straight mouth.
  {
    left: { lid: { rx: 1.123, curve: 0, weight: 0.877 } },
    right: { lid: { rx: 1.123, curve: 0, weight: 0.877 } },
    mouth: { dy: 2.5, halfWidth: 0.438, bow: 0 },
  },
  // 5 — thinking: a glance up and to the side, one eye a little wider, a small pursed mouth.
  {
    left: { dx: 0.342, dy: -0.156, rx: 0.973, ry: 0.987, tilt: 4 },
    right: { dx: 0.397, dy: -0.338, rx: 1.027, ry: 1.026, tilt: 4 },
    mouth: { dx: 0.137, dy: 2.6, halfWidth: 0.301, bow: 0.052, angle: -8 },
  },
  // 6 — listening: tall bright attentive eyes and a small soft smile.
  {
    left: { dx: -0.027, dy: -0.026, ry: 1.078, tilt: -2 },
    right: { dx: 0.027, dy: -0.026, ry: 1.078, tilt: 2 },
    mouth: { dx: 0.034, dy: 2.6, halfWidth: 0.411, bow: 0.182 },
  },
  // 7 — sleeping: two soft downward lids bowed in peace, and no mouth.
  {
    left: { dx: 0.082, dy: 0.169, tilt: -3, lid: { rx: 1.151, curve: 0.545, weight: 0.545 } },
    right: { dx: -0.082, dy: 0.169, tilt: 3, lid: { rx: 1.151, curve: 0.545, weight: 0.545 } },
    mouth: { halfWidth: 0, bow: 0, dy: 2.35 },
  },
  // 8 — suspicious: one bright open eye, one gently narrowed, a wry little mouth.
  {
    left: { dx: 0.055, rx: 1.014, ry: 1.013, tilt: -1.5 },
    right: { dx: 0.014, dy: 0.104, rx: 0.973, ry: 0.61, tilt: 1.5, sparkle: 0.7 },
    mouth: { dx: 0.034, dy: 2.6, halfWidth: 0.384, bow: -0.065, angle: -4 },
  },
  // 9 — proud: large bright eyes lifted a little, a broad pleased smile.
  {
    left: { dx: 0.014, dy: -0.052, rx: 1.041, ry: 1.052, tilt: -3 },
    right: { dx: -0.014, dy: -0.052, rx: 1.041, ry: 1.052, tilt: 3 },
    mouth: { dx: 0.055, dy: 2.6, halfWidth: 0.589, bow: 0.286, angle: -1 },
  },
  // 10 — celebrate / laughing: the biggest eyes and the biggest smile.
  {
    left: { dx: -0.055, dy: -0.052, rx: 1.11, ry: 1.091, tilt: -3 },
    right: { dx: 0.055, dy: -0.052, rx: 1.11, ry: 1.091, tilt: 3 },
    mouth: { dx: 0.034, dy: 2.65, halfWidth: 0.712, bow: 0.429 },
  },
  // 11 — surprised: wide round eyes and a tiny round gasp.
  {
    left: { dx: -0.014, dy: -0.078, rx: 1.137, ry: 1.117, tilt: -1 },
    right: { dx: 0.014, dy: -0.078, rx: 1.137, ry: 1.117, tilt: 1 },
    mouth: { dy: 2.6, halfWidth: 0.247, bow: 0.208 },
  },
  // 12 — playful: a sparkly open eye and a happy wink.
  {
    left: { dx: 0.014, ry: 1.026, tilt: -2.5 },
    right: { dx: -0.068, dy: 0.299, tilt: 3, lid: { rx: 1.123, curve: -0.623, weight: 0.545 } },
    mouth: { dx: 0.055, dy: 2.6, halfWidth: 0.534, bow: 0.273, angle: 2 },
  },
  // 13 — sad / sorry: drooping lids and a small down-turned mouth.
  {
    left: { dx: 0.055, dy: 0.078, tilt: -5, lid: { rx: 1.11, curve: 0.519, weight: 0.506 } },
    right: { dx: -0.055, dy: 0.078, tilt: 5, lid: { rx: 1.11, curve: 0.519, weight: 0.506 } },
    mouth: { dx: 0.034, dy: 2.6, halfWidth: 0.384, bow: -0.234 },
  },
  // 14 — angry / determined: narrowed eyes pressing in, a resolute little frown.
  {
    left: { dx: -0.014, dy: 0.065, rx: 0.973, ry: 0.87, tilt: 8 },
    right: { dx: 0.014, dy: 0.065, rx: 0.973, ry: 0.87, tilt: -8 },
    mouth: { dx: 0.034, dy: 2.6, halfWidth: 0.356, bow: -0.156 },
  },
  // 15 — shy: smaller, lower, softer eyes and a tiny bashful smile.
  {
    left: { dx: 0.055, dy: 0.104, rx: 0.877, ry: 0.896, tilt: -5 },
    right: { dx: -0.055, dy: 0.104, rx: 0.877, ry: 0.896, tilt: 5 },
    mouth: { dx: 0.034, dy: 2.6, halfWidth: 0.301, bow: 0.169 },
  },
]

/** Which designed owl face each engine state wears. Nothing here cycles into the heavy cursor shapes. */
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

export const owlExpressionForState = (state: string): number => STATE_FACE[state] ?? 0;

/** Where the eyes sit for a look: the discs' centres, lifted by the export's two units. */
const eyeCentreFor = (look: OwlLook, side: -1 | 1): [number, number] => [
  120 + side * look.discOffset,
  look.discY - look.eyeLift,
];

function eyeFor(look: OwlLook, side: -1 | 1, spec: OwlEyeSpec): AuthoredEye {
  const [baseX, baseY] = eyeCentreFor(look, side);
  const cx = baseX + (spec.dx ?? 0) * look.eyeRx;
  const cy = baseY + (spec.dy ?? 0) * look.eyeRy;
  if (spec.lid) {
    return closedEye(cx, cy, spec.lid.rx * look.eyeRx, spec.lid.curve * look.eyeRy, spec.lid.weight * look.eyeRy, spec.tilt ?? 0);
  }
  return openEye(cx, cy, (spec.rx ?? 1) * look.eyeRx, (spec.ry ?? 1) * look.eyeRy, spec.tilt ?? 0, spec.sparkle ?? 1);
}

/** Everything the face table and the body art need for one look, in face units. */
export function owlFaceSet(look: OwlLook = OWL_LOOK): OwlFaceSet {
  const [leftX, leftY] = eyeCentreFor(look, -1);
  const [rightX] = eyeCentreFor(look, 1);
  const discs = [
    { cx: leftX, cy: look.discY, r: look.discRadius },
    { cx: rightX, cy: look.discY, r: look.discRadius },
  ] as const;
  const apexY = look.discY + look.beakHeight;
  const baseY = apexY + look.beakHeight;
  const beak = {
    apex: [120, apexY] as const,
    left: [120 - look.beakHalfWidth, baseY] as const,
    right: [120 + look.beakHalfWidth, baseY] as const,
  };
  const beakPath = `M${beak.apex[0]} ${beak.apex[1]} L${beak.right[0]} ${beak.right[1]} L${beak.left[0]} ${beak.left[1]} Z`;

  const faces: AuthoredFace[] = [];
  const at = (spec: OwlFaceSpec, leftEyeY: number) => ({
    left: eyeFor(look, -1, spec.left),
    right: eyeFor(look, 1, spec.right),
    mouth: {
      x: 120 + (spec.mouth.dx ?? 0) * look.eyeRx,
      y: leftEyeY + (spec.mouth.dy ?? 2.6) * look.eyeRy,
      halfWidth: spec.mouth.halfWidth * look.eyeRx,
      bow: spec.mouth.bow * look.eyeRy,
      angle: spec.mouth.angle ?? 0,
    },
  });
  for (const spec of OWL_FACE_SPECS) faces.push(at(spec, leftY));
  // The remaining engine ids borrow a fitting designed face so every id stays drawable.
  const aliases = [0, 6, 2, 9, 10, 0, 4, 1, 8, 3];
  for (let index = 16; index < 25; index++) faces.push(faces[aliases[index - 16]!]!);

  return { discs, beak, beakPath, faces };
}

const DEFAULT_FACE_SET = owlFaceSet(OWL_LOOK);

/** The two cream discs, centred on the eyes as the export draws them. They meet in a narrow seam, so on the mascot body
 * they read as the owl's one facial disc with a waist, the way the design's two near-touching discs do on the flat crop. */
export const OWL_FACE_DISCS = DEFAULT_FACE_SET.discs;

/** The beak: a warm-sand triangle, apex up, sitting in the seam just under the eyes. */
export const OWL_BEAK = DEFAULT_FACE_SET.beak;

export const OWL_BEAK_PATH = DEFAULT_FACE_SET.beakPath;

/** 25 slots, indexed like the shared expression ids so engine code can stay a pure lookup. */
export const OWL_FACES: readonly AuthoredFace[] = DEFAULT_FACE_SET.faces;

/** Every designed face as ready-to-blend polygons. */
const RINGS: AuthoredFrame["rings"][] = faceRings(OWL_FACES);

/** Only on an open eye, never sitting on a closing lid — the rule the fawn shares. */
export const owlCatchlightGlow = catchlightGlow;

/** The owl's face at a point in the engine's morph between two expression slots. */
export const owlFaceFrame = (fromIndex: number, toIndex: number, progress: number): AuthoredFrame =>
  authoredFaceFrame(OWL_FACES, RINGS, fromIndex, toIndex, progress);