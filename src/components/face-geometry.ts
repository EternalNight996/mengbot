/**
 * The authored-face core both designed mascots draw from: the fawn (deer-face.ts) and the night-watch owl (owl-face.ts).
 * The shared cursor dataset draws heavy, tilted polygons that give a blob character its attitude; a designed mascot needs
 * its own rounded eyes, soft lids and little mouths instead, while keeping the same engine (spring morphs, blinks, gaze,
 * lip-sync, reduced motion). This module is that engine's shape table and morph maths, and nothing else.
 *
 * Everything here is in face space, the coordinates the engine's face is authored in (face centre 120,122.5).
 *
 * Plain TS with no imports: `scripts/gen-mascot-bodies.ts` loads it with Node's `--experimental-strip-types` to check
 * every authored eye, lid and mouth against the hand-drawn silhouette it is drawn inside.
 */

export type FaceRing = [number, number][]

export type AuthoredOpenEye = {
  kind: "open"
  cx: number
  cy: number
  /** horizontal and vertical radius of the rounded eye. */
  rx: number
  ry: number
  /** clockwise degrees in the y-down face space. */
  tilt?: number
  /** How lively the catchlights are, 0..1. Drowsy eyes keep only a faint glimmer. */
  sparkle?: number
}

export type AuthoredClosedEye = {
  kind: "closed"
  cx: number
  cy: number
  /** Half the width of the soft arc. */
  rx: number
  /** Signed sagitta: negative arches up like a happy smile, positive bows down like a sleepy lid. */
  curve: number
  /** Thickest part of the tapered lash. */
  weight?: number
  tilt?: number
}

export type AuthoredEye = AuthoredOpenEye | AuthoredClosedEye

export type AuthoredMouth = {
  /** Centre on the face. */
  x: number
  y: number
  /** Half width of the smile curve. 0 means this face has no mouth at all. */
  halfWidth: number
  /** Positive bows down into a smile, negative turns down at the corners. */
  bow: number
  /** Degrees, positive clockwise. */
  angle?: number
}

export type AuthoredFace = { left: AuthoredEye; right: AuthoredEye; mouth: AuthoredMouth }

export const openEye = (cx: number, cy: number, rx: number, ry: number, tilt = 0, sparkle = 1): AuthoredOpenEye => ({ kind: "open", cx, cy, rx, ry, tilt, sparkle })

export const closedEye = (cx: number, cy: number, rx: number, curve: number, weight = 8.4, tilt = 0): AuthoredClosedEye => ({ kind: "closed", cx, cy, rx, curve, weight, tilt })

const POINTS = 48
const TAU = Math.PI * 2

const rotate = (x: number, y: number, degrees: number): [number, number] => {
  if (!degrees) return [x, y]
  const radians = (degrees * Math.PI) / 180
  const c = Math.cos(radians)
  const s = Math.sin(radians)
  return [x * c - y * s, x * s + y * c]
}

/** A smooth rounded eye, clockwise from its rightmost point. */
function openRing(eye: AuthoredOpenEye): FaceRing {
  return Array.from({ length: POINTS }, (_, index): [number, number] => {
    const angle = (index / POINTS) * TAU
    const [x, y] = rotate(Math.cos(angle) * eye.rx, Math.sin(angle) * eye.ry, eye.tilt ?? 0)
    return [eye.cx + x, eye.cy + y]
  })
}

/**
 * A soft, tapered lid: a thick arc that melts into fine tips instead of a blunt bar. The outline walks the
 * same clockwise right -> bottom -> left -> top loop as an open eye so the engine's spring can morph
 * between the two without a jump.
 */
function closedRing(eye: AuthoredClosedEye): FaceRing {
  const weight = eye.weight ?? 8.4
  const tilt = eye.tilt ?? 0
  const half = weight / 2
  const at = (u: number, side: 1 | -1): [number, number] => {
    const slope = -2 * eye.curve * u
    const length = Math.hypot(eye.rx, slope)
    const w = half * Math.pow(Math.max(0, 1 - u * u), 0.42)
    // Unit normal with positive y at the crown; + is the lower edge, - the upper edge.
    const nx = (-slope / length) * w * side
    const ny = (eye.rx / length) * w * side
    const [x, y] = rotate(u * eye.rx + nx, eye.curve * (1 - u * u) + ny, tilt)
    return [eye.cx + x, eye.cy + y]
  }
  const ring: FaceRing = []
  for (let index = 0; index <= POINTS / 2; index++) {
    const u = 1 - (index / (POINTS / 2)) * 2
    ring.push(at(u, 1))
  }
  for (let index = 1; index < POINTS / 2; index++) {
    const u = -1 + (index / (POINTS / 2)) * 2
    ring.push(at(u, -1))
  }
  return ring
}

export const eyeRing = (eye: AuthoredEye): FaceRing => (eye.kind === "open" ? openRing(eye) : closedRing(eye))

const eyeOpen = (eye: AuthoredEye): number => (eye.kind === "open" ? 1 : 0)
const eyeSparkle = (eye: AuthoredEye): number => (eye.kind === "open" ? eye.sparkle ?? 1 : 0)

/** Every designed face as ready-to-blend polygons, in the same order as the table it is built from. */
export const faceRings = (faces: readonly AuthoredFace[]): FaceRing[][] => faces.map((face) => [eyeRing(face.left), eyeRing(face.right)])

export type AuthoredFrame = {
  rings: FaceRing[]
  /** 0 for a closed lid, 1 for a wide-open eye; catchlights follow this so lashes never wear white dots. */
  open: [number, number]
  /** How bright the catchlights should be on each open eye. */
  sparkle: [number, number]
  mouth: { x: number; y: number; halfWidth: number; bow: number; angle: number }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * How visible an eye's catchlights may be: only on an open eye, scaled by its liveliness, and gone as soon as the
 * lids narrow past `blink` 0.74 on the way to 0.42 — so a blink, a soft lash or a sleeping eye never shows white
 * dots sitting on the lid.
 */
export function catchlightGlow(open: number, sparkle: number, blink: number): number {
  return clamp01(open * sparkle * clamp01((blink - 0.42) / 0.32))
}

/** A designed face at a point in the engine's morph between two expression slots. */
export function authoredFaceFrame(faces: readonly AuthoredFace[], rings: readonly FaceRing[][], fromIndex: number, toIndex: number, progress: number): AuthoredFrame {
  const from = faces[fromIndex] ?? faces[0]!
  const to = faces[toIndex] ?? faces[0]!
  const fromRings = rings[fromIndex] ?? rings[0]!
  const toRings = rings[toIndex] ?? rings[0]!
  const t = Math.min(1, Math.max(0, progress))
  const morphed = t >= 1 || from === to
    ? toRings.map((ring) => ring.map(([x, y]): [number, number] => [x, y]))
    : fromRings.map((ring, eye) => ring.map(([x, y], point): [number, number] => [lerp(x, toRings[eye]![point]![0], t), lerp(y, toRings[eye]![point]![1], t)]))
  const [fl, fr] = [from.left, from.right]
  const [tl, tr] = [to.left, to.right]
  // Exact endpoints at rest, so a settled face is identical to its table entry and never jitters by an epsilon.
  const at = (a: number, b: number) => (t <= 0 ? a : t >= 1 ? b : a + (b - a) * t)
  return {
    rings: morphed,
    open: [at(eyeOpen(fl), eyeOpen(tl)), at(eyeOpen(fr), eyeOpen(tr))],
    sparkle: [at(eyeSparkle(fl), eyeSparkle(tl)), at(eyeSparkle(fr), eyeSparkle(tr))],
    mouth: {
      x: at(from.mouth.x, to.mouth.x),
      y: at(from.mouth.y, to.mouth.y),
      halfWidth: at(from.mouth.halfWidth, to.mouth.halfWidth),
      bow: at(from.mouth.bow, to.mouth.bow),
      angle: at(from.mouth.angle ?? 0, to.mouth.angle ?? 0),
    },
  }
}
