/**
 * 守夜 (night watch): the owl mascot's own face — two cream face discs, round ink eyes and a warm-sand beak, in the
 * eight expressions the design language has (calm, happy, focus, thinking, sleepy, confused, sorry, celebrate) plus the
 * rest of the engine's ids, mapped onto them.
 *
 * The design exports draw the face as one flat group (eyes, beak, smile); here the same proportions are authored in face
 * space so the shared expression engine can morph them: spring transitions, blinks, gaze, lip-sync and reduced motion all
 * keep working, exactly as they do for the fawn.
 *
 * Two materials never follow the bot's colour: the cream face discs (which follow the chosen face colour instead) and the
 * sand beak. The eyes take the ink that reads on the disc — the design's 墨 on a cream face, cream on a dark one — so the
 * white/black face feature always leaves the eyes visible. The maths lives in face-geometry.ts.
 */

import type { AuthoredFrame } from "./face-geometry.ts";
import { authoredFaceFrame, catchlightGlow, closedEye, faceRings, openEye, type AuthoredFace } from "./face-geometry.ts";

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

/**
 * The two cream discs, centred on the eyes as the export draws them. They meet in the middle, so on the mascot body they
 * read as the owl's one facial disc with a waist, the way the design's two near-touching discs do on the flat crop.
 */
export const OWL_FACE_DISCS = [
  { cx: 91.2, cy: 119.4, r: 40 },
  { cx: 148.8, cy: 119.4, r: 40 },
] as const;

/** The beak: a warm-sand triangle, apex up, just under the eyes — the design's own beak (18 x 16 against an 84 disc). */
export const OWL_BEAK = { apex: [120, 126] as const, left: [111.5, 141] as const, right: [128.5, 141] as const };

export const OWL_BEAK_PATH = `M${OWL_BEAK.apex[0]} ${OWL_BEAK.apex[1]} L${OWL_BEAK.right[0]} ${OWL_BEAK.right[1]} L${OWL_BEAK.left[0]} ${OWL_BEAK.left[1]} Z`;

const open = openEye;
const closed = closedEye;

/** The resting face: two round ink eyes and no mouth at all — the design's calm crop. */
const CALM = (): AuthoredFace => ({
  left: open(91.2, 119.4, 14.6, 15.4, -2),
  right: open(148.8, 119.4, 14.6, 15.4, 2),
  mouth: { x: 120.4, y: 147, halfWidth: 0, bow: 0 },
});

/** 25 slots, indexed like the shared expression ids so engine code can stay a pure lookup. */
export const OWL_FACES: readonly AuthoredFace[] = (() => {
  const faces: AuthoredFace[] = [];
  const set = (index: number, face: AuthoredFace) => { faces[index] = face; };
  // 0 — calm: the resting night watch, ink eyes and no mouth.
  set(0, CALM());
  // 1 — happy: both eyes closed into upward arcs, and a smile under the beak.
  set(1, {
    left: closed(92.2, 124.6, 17, -10, 9, -3),
    right: closed(147.8, 124.6, 17, -10, 9, 3),
    mouth: { x: 120.5, y: 150, halfWidth: 10, bow: 5.4 },
  });
  // 2 — curious: bigger round eyes, one a touch wider, and a small round mouth.
  set(2, {
    left: open(90.6, 118.8, 15.8, 16.6, -2.5),
    right: open(149.4, 118.4, 16.4, 17.2, 2.5),
    mouth: { x: 121, y: 150, halfWidth: 5.4, bow: 3.2 },
  });
  // 3 — drowsy: soft half-lidded eyes keeping only a faint glimmer, tiny resting mouth.
  set(3, {
    left: open(91, 121.6, 15.4, 8.4, -3, 0.55),
    right: open(149, 121.6, 15.4, 8.4, 3, 0.55),
    mouth: { x: 120.5, y: 150.5, halfWidth: 4.4, bow: 1 },
  });
  // 4 — focus: the design's 专注 face, the eyes pressed into two flat bars over a straight mouth.
  set(4, {
    left: closed(91.2, 119.4, 16.4, 0, 13.5),
    right: closed(148.8, 119.4, 16.4, 0, 13.5),
    mouth: { x: 120, y: 149.5, halfWidth: 6.4, bow: 0 },
  });
  // 5 — thinking: a glance up and to the side, one eye a little wider, a small pursed mouth.
  set(5, {
    left: open(96.2, 117, 14.2, 15.2, 4),
    right: open(154.6, 114.2, 15, 15.8, 4),
    mouth: { x: 122, y: 150, halfWidth: 4.4, bow: 0.8, angle: -8 },
  });
  // 6 — listening: tall bright attentive eyes and a small soft smile.
  set(6, {
    left: open(90.8, 119, 14.6, 16.6, -2),
    right: open(149.2, 119, 14.6, 16.6, 2),
    mouth: { x: 120.5, y: 150, halfWidth: 6, bow: 2.8 },
  });
  // 7 — sleeping: two soft downward lids bowed in peace, and no mouth.
  set(7, {
    left: closed(92.4, 122, 16.8, 8.4, 8.4, -3),
    right: closed(147.6, 122, 16.8, 8.4, 8.4, 3),
    mouth: { x: 120.4, y: 147, halfWidth: 0, bow: 0 },
  });
  // 8 — suspicious: one bright open eye, one gently narrowed, a wry little mouth.
  set(8, {
    left: open(92, 119.4, 14.8, 15.6, -1.5),
    right: open(149, 121, 14.2, 9.4, 1.5, 0.7),
    mouth: { x: 120.5, y: 150.5, halfWidth: 5.6, bow: -1, angle: -4 },
  });
  // 9 — proud: large bright eyes lifted a little, a broad pleased smile.
  set(9, {
    left: open(91.4, 118.6, 15.2, 16.2, -3),
    right: open(148.6, 118.6, 15.2, 16.2, 3),
    mouth: { x: 120.8, y: 150.5, halfWidth: 8.6, bow: 4.4, angle: -1 },
  });
  // 10 — celebrate / laughing: the biggest eyes and the biggest smile.
  set(10, {
    left: open(90.4, 118.6, 16.2, 16.8, -3),
    right: open(149.6, 118.6, 16.2, 16.8, 3),
    mouth: { x: 120.5, y: 151, halfWidth: 10.4, bow: 6.6 },
  });
  // 11 — surprised: wide round eyes and a tiny round gasp.
  set(11, {
    left: open(91, 118.2, 16.6, 17.2, -1),
    right: open(149, 118.2, 16.6, 17.2, 1),
    mouth: { x: 120, y: 150, halfWidth: 3.6, bow: 3.2 },
  });
  // 12 — playful: a sparkly open eye and a happy wink.
  set(12, {
    left: open(91.4, 119.4, 14.6, 15.8, -2.5),
    right: closed(147.8, 124, 16.4, -9.6, 8.4, 3),
    mouth: { x: 120.8, y: 150.5, halfWidth: 7.8, bow: 4.2, angle: 2 },
  });
  // 13 — sad / sorry: drooping lids and a small down-turned mouth.
  set(13, {
    left: closed(92, 120.6, 16.2, 8, 7.8, -5),
    right: closed(148, 120.6, 16.2, 8, 7.8, 5),
    mouth: { x: 120.5, y: 150.5, halfWidth: 5.6, bow: -3.6 },
  });
  // 14 — angry / determined: narrowed eyes pressing in, a resolute little frown.
  set(14, {
    left: open(91, 120.4, 14.2, 13.4, 8),
    right: open(149, 120.4, 14.2, 13.4, -8),
    mouth: { x: 120.5, y: 150, halfWidth: 5.2, bow: -2.4 },
  });
  // 15 — shy: smaller, lower, softer eyes and a tiny bashful smile.
  set(15, {
    left: open(92, 121, 12.8, 13.8, -5),
    right: open(148, 121, 12.8, 13.8, 5),
    mouth: { x: 120.5, y: 150.5, halfWidth: 4.4, bow: 2.6 },
  });
  // Remaining engine ids borrow a fitting designed face so every id stays drawable.
  const aliases = [0, 6, 2, 9, 10, 0, 4, 1, 8, 3];
  for (let index = 16; index < 25; index++) set(index, faces[aliases[index - 16]!]!);
  return faces;
})();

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

/** Every designed face as ready-to-blend polygons. */
const RINGS: AuthoredFrame["rings"][] = faceRings(OWL_FACES);

/** Only on an open eye, never sitting on a closing lid — the rule the fawn shares. */
export const owlCatchlightGlow = catchlightGlow;

/** The owl's face at a point in the engine's morph between two expression slots. */
export const owlFaceFrame = (fromIndex: number, toIndex: number, progress: number): AuthoredFrame =>
  authoredFaceFrame(OWL_FACES, RINGS, fromIndex, toIndex, progress);