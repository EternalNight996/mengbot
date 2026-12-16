import type { AuthoredClosedEye, AuthoredFrame, AuthoredOpenEye } from "./face-geometry.ts";
import { authoredFaceFrame, catchlightGlow, closedEye, faceRings, openEye, type AuthoredFace } from "./face-geometry.ts";

/**
 * The deer mascot's own face shapes. The shared cursor dataset draws heavy, tilted polygons that give a
 * blob character its attitude, but on the round fawn they read as dull dark beans: uneven blobs, cross looks
 * and thick bar "closed" eyes. Deer keep the same expression engine (spring morphs, blinks, gaze, lip-sync,
 * reduced motion) while drawing softer, rounded eyes from this small, isolated table instead.
 *
 * Everything here is in face space, the coordinates the engine's face is authored in (face centre 120,122.5).
 * The maths lives in face-geometry.ts, which the owl's own table shares; only the deer silhouette turns this on.
 */

export type DeerOpenEye = AuthoredOpenEye;
export type DeerClosedEye = AuthoredClosedEye;
export type DeerEye = DeerOpenEye | DeerClosedEye;
export type DeerMouth = AuthoredFace["mouth"];
export type DeerFace = AuthoredFace;
export type DeerFrame = AuthoredFrame;

const open = openEye;
const closed = closedEye;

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

/** Every designed face as ready-to-blend polygons. */
const RINGS: AuthoredFrame["rings"][] = faceRings(DEER_FACES);

/** The same catchlight rule the owl shares: only on an open eye, never sitting on a closing lid. */
export const deerCatchlightGlow = catchlightGlow;

/** The deer's face at a point in the engine's morph between two expression slots. */
export const deerFaceFrame = (fromIndex: number, toIndex: number, progress: number): DeerFrame =>
  authoredFaceFrame(DEER_FACES, RINGS, fromIndex, toIndex, progress);
