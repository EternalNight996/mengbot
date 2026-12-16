/**
 * Bakes the mascot body catalog into `shared/mascot-bodies.ts`. Run with `pnpm gen:bodies`.
 *
 * Fails with a non-zero exit if any expression would clip at any body's final anchor at
 * any aim: fix the geometry, never the check.
 *
 * Loaded by `node --experimental-strip-types`, so only erasable type syntax.
 */

import { writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { FACE_CENTRE, MOUTH_STROKE } from "../src/components/cursor-face-data.ts"
import { DEER_FACES, deerFaceFrame } from "../src/components/deer-face.ts"
import { DEER_SILHOUETTE } from "../src/components/deer-silhouette.ts"
import { authoredFaceFrame, faceRings } from "../src/components/face-geometry.ts"
import { owlFaceSet } from "../src/components/owl-face.ts"
import { OWL_LOOK, OWL_LOOK_CANDIDATES, type OwlLook } from "../src/components/owl-look.ts"
import { owlSilhouette, OWL_SILHOUETTE } from "../src/components/owl-silhouette.ts"
import { BODY_DEFS, type BodyDef } from "./mascot-bodies/builders.ts"
import { applyFit, boundsOf, fitTransform, flatten } from "./mascot-bodies/geometry.ts"
import { maskFromPolylines } from "./mascot-bodies/raster.ts"
import { fieldFromMask, largestInscribedCircle, sampleSdf, type Sdf } from "./mascot-bodies/sdf.ts"
import { buildClouds, maxScaleAt, report } from "./mascot-bodies/solve.ts"

// The fork ships the square body as the mascot (the icon is a triangle no longer).
const DEFAULT_ID = "squircle"

/** The body existing installs already wear; the shared face scale must not shrink it. */
const LEGACY_ID = "cursor"

/** The avatar renders every expression facing forward, which zeroes the authored gaze. */
const LOOK_AROUND = 0

const AIMS = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 },
] as const

/** Mask resolution. 256 puts a pixel at ~0.9 face-space units. */
const RASTER_SIZE = 256

interface Anchor {
  x: number
  y: number
  scale: number
}

type Fit = ReturnType<typeof fitTransform>

interface Solved {
  def: BodyDef
  fit: Fit
  sdf: Sdf
  scale: number
  seed: Anchor
}


const CLOUD_SETS = AIMS.map(aim => buildClouds(LOOK_AROUND, MOUTH_STROKE, aim))

/** Pooled, not solved per aim: a face has one anchor, so the four aims constrain the same
 * placement. */
const ALL_CLOUDS = CLOUD_SETS.flat()

/** The scale cap. 1.0 reproduces the proportions the expressions were drawn at. */
const CAP = 1

function solveBody(def: BodyDef): Solved {
  // `def.viewBox` is advisory and wrong for two bodies; bounds come from the outline.
  const polylines = flatten(def.d)
  const fit = fitTransform(boundsOf(polylines))
  const mask = maskFromPolylines(applyFit(polylines, fit), RASTER_SIZE)
  const sdf = fieldFromMask(mask, RASTER_SIZE)

  // Seed at the largest inscribed circle, then sweep outward coarse to fine. Every level
  // runs (no early break): a ring that improves nothing says nothing about the next one.
  const circle = largestInscribedCircle(sdf)
  let best: Anchor = {
    x: circle.x,
    y: circle.y,
    scale: maxScaleAt(ALL_CLOUDS, sdf, circle.x, circle.y, CAP),
  }
  let step = Math.max(circle.radius, 12)
  for (let level = 0; level < 8; level++) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (!dx && !dy) continue
        const x = best.x + dx * step
        const y = best.y + dy * step
        const scale = maxScaleAt(ALL_CLOUDS, sdf, x, y, CAP)
        if (scale > best.scale + 1e-4) best = { x, y, scale }
      }
    }
    step /= 2
  }

  // Rounding can nudge a marginal expression back over the edge, so round first and then
  // walk the scale down until the rounded numbers are clean.
  const seed: Anchor = {
    x: round(best.x, 2),
    y: round(best.y, 2),
    scale: Math.max(Math.floor(best.scale * 1000) / 1000, 0.02),
  }
  for (let i = 0; i < 40 && seed.scale > 0.02 && clearanceAt(sdf, seed) < 0; i++) {
    seed.scale = round(seed.scale - 0.005, 3)
  }

  return { def, fit, sdf, scale: seed.scale, seed }
}

/** Negative means something clips. */
function clearanceAt(sdf: Sdf, anchor: Anchor): number {
  let worst = Infinity
  for (const clouds of CLOUD_SETS) {
    const c = report(clouds, sdf, anchor).clearance
    if (c < worst) worst = c
  }
  return worst
}

function clippingAt(sdf: Sdf, anchor: Anchor): number[][] {
  return CLOUD_SETS.map(clouds => report(clouds, sdf, anchor).clipping)
}

const round = (n: number, places: number) => Number(n.toFixed(places))

/** Candidates are rounded to emit precision before scoring, so the winning anchor is one
 * that was actually measured. */
function anchorAt(sdf: Sdf, seed: Anchor, scale: number): Anchor {
  const circle = largestInscribedCircle(sdf)
  const candidates: Anchor[] = [
    { x: round(seed.x, 2), y: round(seed.y, 2), scale },
    { x: round(circle.x, 2), y: round(circle.y, 2), scale },
  ]
  let best = candidates[0]
  let bestClearance = clearanceAt(sdf, best)
  for (const candidate of candidates.slice(1)) {
    const clearance = clearanceAt(sdf, candidate)
    if (clearance > bestClearance) {
      best = candidate
      bestClearance = clearance
    }
  }

  let step = Math.max(circle.radius, 12)
  for (let level = 0; level < 7; level++) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (!dx && !dy) continue
        const candidate = {
          x: round(best.x + dx * step, 2),
          y: round(best.y + dy * step, 2),
          scale,
        }
        const clearance = clearanceAt(sdf, candidate)
        if (clearance > bestClearance) {
          best = candidate
          bestClearance = clearance
        }
      }
    }
    step /= 2
  }
  return best
}


const quote = (s: string) => JSON.stringify(s)

interface Baked {
  id: string
  name: string
  fit: Fit
  d: string
  anchor: Anchor
  clearance: number
  /** Only the Kotlin catalog carries them: Android's native path bounds are the cubic
   * control hull, which is wider than the drawn shape. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

interface CatalogEntry {
  id: string
  name: string
  fit: string
  body: string
  clip: string
  anchor: Anchor
}

/** 守夜 is hand-drawn, multi-part vector art rather than one solved outline; it rides in the same catalog, first, as the
 * built-in helper's own look. */
const OWL_ENTRY: CatalogEntry = {
  id: OWL_SILHOUETTE.id,
  name: OWL_SILHOUETTE.name,
  fit: OWL_SILHOUETTE.fit,
  body: OWL_SILHOUETTE.body,
  clip: OWL_SILHOUETTE.clip,
  anchor: OWL_SILHOUETTE.anchor,
}

/** The deer is hand-drawn, multi-part vector art rather than one solved outline; it rides in the same catalog. */
const DEER_ENTRY: CatalogEntry = {
  id: DEER_SILHOUETTE.id,
  name: DEER_SILHOUETTE.name,
  fit: DEER_SILHOUETTE.fit,
  body: DEER_SILHOUETTE.body,
  clip: DEER_SILHOUETTE.clip,
  anchor: DEER_SILHOUETTE.anchor,
}

function emit(bodies: Baked[]): string {
  const entriesInOrder: CatalogEntry[] = [
    OWL_ENTRY,
    DEER_ENTRY,
    ...bodies.map(body => ({
      id: body.id,
      name: body.name,
      fit: body.fit.transform,
      body: `<path fill="{{GRADIENT}}" d="${body.d}"/>`,
      clip: `<path d="${body.d}"/>`,
      anchor: body.anchor,
    })),
  ]
  const ids = entriesInOrder.map(entry => quote(entry.id)).join(", ")
  const entries = entriesInOrder
    .map(entry =>
      [
        `  ${entry.id}: {`,
        `    id: ${quote(entry.id)},`,
        `    name: ${quote(entry.name)},`,
        `    fit: ${quote(entry.fit)},`,
        `    body: ${quote(entry.body)},`,
        `    clip: ${quote(entry.clip)},`,
        `    anchor: { x: ${entry.anchor.x}, y: ${entry.anchor.y}, scale: ${entry.anchor.scale} },`,
        `  },`,
      ].join("\n")
    )
    .join("\n")

  return `/**
 * The mascot bodies a bot can wear.
 *
 * GENERATED FILE — do not hand-edit. Run \`pnpm gen:bodies\` to rebuild it from
 * \`scripts/gen-mascot-bodies.ts\`, which solves each face placement against the real
 * expression geometry and verifies that nothing clips.
 *
 * Every body carries the same face at the same size: the generator clamps the whole
 * catalog to the smallest face any one body can hold, so the mascot reads as one
 * character in different bodies rather than ten different mascots. Roomier bodies simply
 * end up with more margin around the face.
 *
 * The fields match \`CursorSilhouette\` exactly, so a body can be handed to the renderer
 * with no adapter in between.
 */

import { z } from "zod";

/** Every selectable body id, in the order the picker shows them. */
export const MASCOT_BODY_IDS = [${ids}] as const;

export type MascotBodyId = (typeof MASCOT_BODY_IDS)[number];

export const mascotBodySchema = z.enum(MASCOT_BODY_IDS);

export interface MascotBody {
  id: MascotBodyId;
  /** Human-readable name, used for the picker and the accessible label. */
  name: string;
  /** Transform mapping the outline into the face box. */
  fit: string;
  /** Body markup. \`{{GRADIENT}}\` is replaced with the bot's own gradient. */
  body: string;
  /** The same outline without a fill, used as the clip region. */
  clip: string;
  /** Where the face sits inside the body, in face-space units. */
  anchor: { x: number; y: number; scale: number };
}

/** The shipped mascot, and the fallback for any unrecognised value. */
export const DEFAULT_MASCOT_BODY: MascotBodyId = ${quote(DEFAULT_ID)};

export const MASCOT_BODIES: Record<MascotBodyId, MascotBody> = {
${entries}
};

/** Runtime-safe read of an untrusted persisted or streamed body id. */
export function botMascotBody(value: unknown): MascotBodyId {
  return mascotBodySchema.safeParse(value).data ?? DEFAULT_MASCOT_BODY;
}
`
}


function wrapPathTokens(d: string, width = 100): string {
  const tokens = d.trim().split(/\s+/)
  const lines: string[] = []
  let line = ""
  for (const token of tokens) {
    if (line.length === 0) line = token
    else if (line.length + 1 + token.length <= width) line += " " + token
    else {
      lines.push(line)
      line = token
    }
  }
  if (line.length > 0) lines.push(line)
  return lines.join("\n")
}

function indent(text: string, spaces: number): string {
  const pad = " ".repeat(spaces)
  return text
    .split("\n")
    .map(line => pad + line)
    .join("\n")
}

/** JSON escaping is enough for the plain ASCII names and ids here. */
const swiftQuote = (s: string) => JSON.stringify(s)

/** CoreGraphics only, no SwiftUI. The fit is emitted as numbers: Swift has no SVG
 * transform parser. */
function emitSwift(bodies: Baked[]): string {
  const order = bodies.map(s => swiftQuote(s.id)).join(", ")

  const entries = bodies
    .map(body => {
      const path = indent(wrapPathTokens(body.d), 16)
      return [
        `        ${swiftQuote(body.id)}: Body(`,
        `            id: ${swiftQuote(body.id)},`,
        `            name: ${swiftQuote(body.name)},`,
        `            path:`,
        `                """`,
        `${path}`,
        `                """,`,
        `            fit: (scale: ${body.fit.scale}, tx: ${body.fit.tx}, ty: ${body.fit.ty}),`,
        `            anchor: (x: ${body.anchor.x}, y: ${body.anchor.y}, scale: ${body.anchor.scale})`,
        `        ),`,
      ].join("\n")
    })
    .join("\n")

  return `// The mascot bodies a bot can wear — the phone's half of the same solve that
// bakes \`shared/mascot-bodies.ts\`.
//
// GENERATED FILE — do not hand-edit. Run \`pnpm gen:bodies\` to rebuild it from
// \`scripts/gen-mascot-bodies.ts\`, which solves each face placement against the real
// expression geometry and verifies that nothing clips. One solve, two writers: this file
// and \`shared/mascot-bodies.ts\` come from the same solved anchors, which is what stops
// the two renderers drifting apart the way desktop's 0.74 and iOS's 0.84 already did once.
//
// CoreGraphics only, no SwiftUI — \`CompanionCore\` is everything the phone knows that is
// not a view (see \`ios/Package.swift\`). The fit is numbers, not an SVG transform string:
// iOS has no SVG transform parser, so it builds a \`CGAffineTransform\` from
// \`scale\`/\`tx\`/\`ty\` directly.
//
// Path data is absolute \`M\`, \`C\`, \`Z\` only — the same twenty-line parser convention as
// \`MengSilhouette\` in \`ios/App/MengAvatar.swift\`, which treats newlines as separators.
import CoreGraphics

enum MengBodies {
    struct Body {
        let id: String
        let name: String
        let path: String
        let fit: (scale: CGFloat, tx: CGFloat, ty: CGFloat)
        let anchor: (x: CGFloat, y: CGFloat, scale: CGFloat)
    }

    /// Every selectable body id, in the order the picker shows them.
    static let order: [String] = [${order}]

    /// The shipped mascot, and the fallback for any unrecognised value.
    static let defaultID = "cursor"

    static let all: [String: Body] = [
${entries}
    ]

    /// Looks up a body by id, falling back to \`defaultID\` for anything unrecognised
    /// (including a nil id, e.g. an untrusted persisted or streamed value).
    static func body(_ id: String?) -> Body {
        if let id, let match = all[id] { return match }
        return all[defaultID]!
    }
}
`
}


/** JS prints small values in exponent form; both forms are valid with an `f` suffix. */
const kotlinFloat = (n: number) => `${n}f`

function emitKotlin(bodies: Baked[]): string {
  const order = bodies.map(s => quote(s.id)).join(", ")

  const entries = bodies
    .map(body => {
      const path = indent(wrapPathTokens(body.d), 16)
      return [
        `        ${quote(body.id)} to Body(`,
        `            id = ${quote(body.id)},`,
        `            name = ${quote(body.name)},`,
        `            path =`,
        `                """`,
        `${path}`,
        `                """,`,
        `            fitScale = ${kotlinFloat(body.fit.scale)},`,
        `            fitTx = ${kotlinFloat(body.fit.tx)},`,
        `            fitTy = ${kotlinFloat(body.fit.ty)},`,
        `            left = ${kotlinFloat(body.bounds.minX)},`,
        `            top = ${kotlinFloat(body.bounds.minY)},`,
        `            right = ${kotlinFloat(body.bounds.maxX)},`,
        `            bottom = ${kotlinFloat(body.bounds.maxY)},`,
        `            anchorX = ${kotlinFloat(body.anchor.x)},`,
        `            anchorY = ${kotlinFloat(body.anchor.y)},`,
        `            anchorScale = ${kotlinFloat(body.anchor.scale)},`,
        `        ),`,
      ].join("\n")
    })
    .join("\n")

  return `package com.mengbot.companion.ui

/**
 * The mascot bodies a bot can wear — the Android half of the same solve that bakes
 * \`shared/mascot-bodies.ts\` and \`ios/Sources/CompanionCore/MengBodies.swift\`.
 *
 * GENERATED FILE — do not hand-edit. Run \`pnpm gen:bodies\` to rebuild it from
 * \`scripts/gen-mascot-bodies.ts\`, which solves each face placement against the real
 * expression geometry and verifies that nothing clips. One solve, three writers, so the
 * three renderers cannot drift apart the way desktop's 0.74 and iOS's 0.84 already did once.
 *
 * Plain Kotlin, no Compose: [MengSilhouette] parses the path and caches the result per
 * body. The fit is numbers, not an SVG transform string. The bounds are the tight bounds
 * of the fitted outline: Android's native path bounds are the cubic control hull, which is
 * wider than the drawn shape, and the gradient's corners have to sit on the shape.
 *
 * Path data is absolute \`M\`, \`C\`, \`Z\` only, with newlines as separators.
 */
internal object MengBodies {
    data class Body(
        val id: String,
        val name: String,
        val path: String,
        val fitScale: Float,
        val fitTx: Float,
        val fitTy: Float,
        val left: Float,
        val top: Float,
        val right: Float,
        val bottom: Float,
        val anchorX: Float,
        val anchorY: Float,
        val anchorScale: Float,
    )

    /** Every selectable body id, in the order the picker shows them. */
    val order: List<String> = listOf(${order})

    /** The shipped mascot, and the fallback for any unrecognised value. */
    const val DEFAULT_ID: String = "${DEFAULT_ID}"

    val all: Map<String, Body> = mapOf(
${entries}
    )

    /**
     * Looks up a body by id, falling back to [DEFAULT_ID] for anything unrecognised
     * (including a null id, e.g. an untrusted persisted or streamed value).
     */
    fun body(id: String?): Body = id?.let { all[it] } ?: all.getValue(DEFAULT_ID)
}
`
}


/** The deer keeps the shared face size and must clear its own head clip across every expression and aim, like every solved body. */
function validateDeer(shared: number): { raw: number; ink: number } {
  if (DEER_SILHOUETTE.anchor.scale !== shared) {
    throw new Error(`the deer face scale ${DEER_SILHOUETTE.anchor.scale} must equal the shared face scale ${shared}`)
  }
  const clipPath = /^<path d="([^"]+)"\/>$/.exec(DEER_SILHOUETTE.clip.trim())
  const fit = /^translate\(0 0\) scale\(([0-9.]+)\)$/.exec(DEER_SILHOUETTE.fit)
  if (!clipPath || !fit) throw new Error("the deer silhouette must carry one plain <path> clip and a translate(0 0) scale(s) fit")
  const mask = maskFromPolylines(applyFit(flatten(clipPath[1]!), { scale: Number(fit[1]), tx: 0, ty: 0 }), RASTER_SIZE)
  const sdf = fieldFromMask(mask, RASTER_SIZE)
  let clearance = Infinity
  const clipped: string[] = []
  CLOUD_SETS.forEach((clouds, i) => {
    const result = report(clouds, sdf, DEER_SILHOUETTE.anchor)
    clearance = Math.min(clearance, result.clearance)
    if (result.clipping.length) clipped.push(`aim (${AIMS[i]!.x}, ${AIMS[i]!.y}): expressions ${result.clipping.join(", ")}`)
  })
  if (clipped.length) {
    throw new Error(`the deer face clips at ${clipped.length} aim(s):\n  ${clipped.join("\n  ")}\nWiden the head clip or adjust the anchor; never relax this check.`)
  }

  // The fawn actually draws its own rounded eyes, soft lids and little mouths (src/components/deer-face.ts), so
  // check that ink too: every eye outline and every stroked mouth sample must sit inside the head clip with PAD to spare.
  const PAD = 2
  const anchor = DEER_SILHOUETTE.anchor
  const toView = (x: number, y: number): [number, number] => [
    anchor.x + (x - FACE_CENTRE[0]) * anchor.scale,
    anchor.y + (y - FACE_CENTRE[1]) * anchor.scale,
  ]
  let ink = Infinity
  const spills: string[] = []
  DEER_FACES.forEach((_, index) => {
    const frame = deerFaceFrame(index, index, 1)
    frame.rings.forEach((ring, eye) => {
      for (const [x, y] of ring) {
        const margin = sampleSdf(sdf, ...toView(x, y))
        ink = Math.min(ink, margin)
        if (margin < PAD) { spills.push(`face ${index} eye ${eye} at (${x.toFixed(1)}, ${y.toFixed(1)}): ${margin.toFixed(2)}`); break }
      }
    })
    const mouth = frame.mouth
    const radians = (mouth.angle * Math.PI) / 180
    const strokeReach = (MOUTH_STROKE / 2) * anchor.scale
    for (let step = 0; step <= 20; step++) {
      const t = step / 20
      const lx = (1 - t) * (1 - t) * -mouth.halfWidth + t * t * mouth.halfWidth
      const ly = 2 * (1 - t) * t * mouth.bow
      const x = mouth.x + lx * Math.cos(radians) - ly * Math.sin(radians)
      const y = mouth.y + lx * Math.sin(radians) + ly * Math.cos(radians)
      const margin = sampleSdf(sdf, ...toView(x, y)) - strokeReach
      ink = Math.min(ink, margin)
      if (margin < PAD) { spills.push(`face ${index} mouth at (${x.toFixed(1)}, ${y.toFixed(1)}): ${margin.toFixed(2)}`); break }
    }
  })
  if (spills.length > 0) {
    throw new Error(`the deer's drawn eyes or mouth leave the head clip:\n  ${spills.join("\n  ")}\nSoften the face shapes; never relax this check.`)
  }
  return { raw: clearance, ink }
}


/** 守夜 keeps the shared face size like every other body, and its own face art must clear its head clip across every
 * expression and aim, exactly as the fawn's does. Every candidate look is checked, not only the one that ships, so a look
 * the person picks later can never be the one that clips. */
function validateOwl(shared: number, look: OwlLook): { raw: number; ink: number } {
  const silhouette = owlSilhouette(look)
  const { discs, beak, faces } = owlFaceSet(look)
  const rings = faceRings(faces)
  if (silhouette.anchor.scale !== shared) {
    throw new Error(`the 守夜 owl face scale ${silhouette.anchor.scale} (${look.id}) must equal the shared face scale ${shared}`)
  }
  const clipPath = /^<path d="([^"]+)"\/>$/.exec(silhouette.clip.trim())
  const fit = /^translate\(0 0\) scale\(([0-9.]+)\)$/.exec(silhouette.fit)
  if (!clipPath || !fit) throw new Error("the owl silhouette must carry one plain <path> clip and a translate(0 0) scale(s) fit")
  const sdf = fieldFromMask(maskFromPolylines(applyFit(flatten(clipPath[1]!), { scale: Number(fit[1]), tx: 0, ty: 0 }), RASTER_SIZE), RASTER_SIZE)

  let clearance = Infinity
  const clipped: string[] = []
  CLOUD_SETS.forEach((clouds, i) => {
    const result = report(clouds, sdf, silhouette.anchor)
    clearance = Math.min(clearance, result.clearance)
    if (result.clipping.length) clipped.push(`aim (${AIMS[i]!.x}, ${AIMS[i]!.y}): expressions ${result.clipping.join(", ")}`)
  })
  if (clipped.length) {
    throw new Error(`the owl face (${look.id}) clips at ${clipped.length} aim(s):\n  ${clipped.join("\n  ")}\nWiden the head clip or adjust the anchor; never relax this check.`)
  }

  // The owl draws its own face discs, its beak (owl-face.ts) and the engine draws its eyes and smiles in face space, so
  // check that ink too: every disc rim, every beak edge, every eye outline and every stroked mouth sample must sit
  // inside the head clip with PAD to spare.
  const PAD = 2
  const anchor = silhouette.anchor
  const toView = (x: number, y: number): [number, number] => [
    anchor.x + (x - FACE_CENTRE[0]) * anchor.scale,
    anchor.y + (y - FACE_CENTRE[1]) * anchor.scale,
  ]
  let ink = Infinity
  const spills: string[] = []
  const sample = (x: number, y: number, label: string) => {
    const margin = sampleSdf(sdf, ...toView(x, y))
    ink = Math.min(ink, margin)
    if (margin < PAD && spills.length < 12) spills.push(`${label} at (${x.toFixed(1)}, ${y.toFixed(1)}): ${margin.toFixed(2)}`)
  }

  discs.forEach((disc, index) => {
    for (let step = 0; step < DISC_SAMPLES; step++) {
      const angle = (step / DISC_SAMPLES) * Math.PI * 2
      sample(disc.cx + Math.cos(angle) * disc.r, disc.cy + Math.sin(angle) * disc.r, `face disc ${index} rim`)
    }
  })

  const beakPoints = [beak.apex, beak.right, beak.left]
  for (let edge = 0; edge < beakPoints.length; edge++) {
    const [ax, ay] = beakPoints[edge]!
    const [bx, by] = beakPoints[(edge + 1) % beakPoints.length]!
    for (let step = 0; step <= DISC_SAMPLES; step++) {
      const t = step / DISC_SAMPLES
      sample(ax + (bx - ax) * t, ay + (by - ay) * t, `beak edge ${edge}`)
    }
  }

  faces.forEach((_, index) => {
    const frame = authoredFaceFrame(faces, rings, index, index, 1)
    frame.rings.forEach((ring, eye) => {
      for (const [x, y] of ring) sample(x, y, `face ${index} eye ${eye}`)
    })
    const mouth = frame.mouth
    if (mouth.halfWidth <= 0) return
    const radians = (mouth.angle * Math.PI) / 180
    const strokeReach = (MOUTH_STROKE / 2) * anchor.scale
    for (let step = 0; step <= 20; step++) {
      const t = step / 20
      const lx = (1 - t) * (1 - t) * -mouth.halfWidth + t * t * mouth.halfWidth
      const ly = 2 * (1 - t) * t * mouth.bow
      const x = mouth.x + lx * Math.cos(radians) - ly * Math.sin(radians)
      const y = mouth.y + lx * Math.sin(radians) + ly * Math.cos(radians)
      const margin = sampleSdf(sdf, ...toView(x, y)) - strokeReach
      ink = Math.min(ink, margin)
      if (margin < PAD && spills.length < 12) spills.push(`face ${index} mouth at (${x.toFixed(1)}, ${y.toFixed(1)}): ${margin.toFixed(2)}`)
    }
  })

  if (spills.length > 0) {
    throw new Error(`the owl's (${look.id}) face discs, beak, eyes or smiles leave the head clip:\n  ${spills.join("\n  ")}\nSoften the face shapes or widen the head; never relax this check.`)
  }
  return { raw: clearance, ink }
}

/** How finely the owl's own drawn ink is sampled against its head clip. */
const DISC_SAMPLES = 36

function main(): void {
  const solved = BODY_DEFS.map(solveBody)

  const floor = solved.find(s => s.def.id === LEGACY_ID)
  if (!floor) throw new Error(`the catalog has no ${LEGACY_ID} body to anchor its face size to`)

  const width = Math.max(...solved.map(s => s.def.id.length))
  console.log("largest face each body can hold, worst of the four pointer aims:")
  for (const body of solved) {
    console.log(`  ${body.def.id.padEnd(width)}  ${body.scale.toFixed(3).padStart(6)}`)
  }
  console.log("")

  const shared = solved.reduce((min, s) => Math.min(min, s.scale), Infinity)
  if (shared < floor.scale) {
    const tighter = solved
      .filter(s => s.scale < floor.scale)
      .map(s => `${s.def.id} (${s.scale})`)
      .join(", ")
    throw new Error(
      `the shared face scale ${shared} is below ${LEGACY_ID}'s own ${floor.scale}: ` +
        `${tighter} cannot hold the shipped face, so clamping the catalog would shrink ` +
        `the mascot everyone already has. Widen those outlines rather than lowering the floor.`
    )
  }

  for (const look of OWL_LOOK_CANDIDATES) {
    const owlClearance = validateOwl(shared, look)
    const shipped = look.id === OWL_LOOK.id ? " (ships)" : ""
    console.log(`守夜 owl ${look.id}${shipped} face scale ${OWL_SILHOUETTE.anchor.scale}, cursor-shape clearance ${owlClearance.raw.toFixed(1)}, designed-face ink clearance ${owlClearance.ink.toFixed(1)}`)
  }

  const deerClearance = validateDeer(shared)
  console.log(`deer (own outline) face scale ${DEER_SILHOUETTE.anchor.scale}, cursor-shape clearance ${deerClearance.raw.toFixed(1)}, designed-face ink clearance ${deerClearance.ink.toFixed(1)}`)

  const baked: Baked[] = []
  const clipped: string[] = []
  for (const body of solved) {
    const anchor = anchorAt(body.sdf, body.seed, shared)
    const clipping = clippingAt(body.sdf, anchor)
    clipping.forEach((expressions, i) => {
      if (expressions.length === 0) return
      const aim = AIMS[i]
      clipped.push(`${body.def.id} aim (${aim.x}, ${aim.y}): expressions ${expressions.join(", ")}`)
    })
    const fitted = boundsOf(applyFit(flatten(body.def.d), body.fit))
    baked.push({
      id: body.def.id,
      name: body.def.name,
      fit: body.fit,
      d: body.def.d,
      anchor,
      clearance: clearanceAt(body.sdf, anchor),
      bounds: {
        minX: round(fitted.minX, 4),
        minY: round(fitted.minY, 4),
        maxX: round(fitted.maxX, 4),
        maxY: round(fitted.maxY, 4),
      },
    })
  }

  console.log(`shared face scale ${shared} (${LEGACY_ID}'s own floor is ${floor.scale})`)
  console.log(`${"body".padEnd(width)}  ${"scale".padStart(6)}  ${"clearance".padStart(9)}`)
  for (const body of baked) {
    const scale = body.anchor.scale.toFixed(3).padStart(6)
    const clearance = body.clearance.toFixed(1).padStart(9)
    console.log(`${body.id.padEnd(width)}  ${scale}  ${clearance}`)
  }

  if (clipped.length > 0) {
    throw new Error(
      `the face clips at ${clipped.length} placement(s):\n  ${clipped.join("\n  ")}\n` +
        `An outline or the face data is wrong. Fix the geometry — this check is the ` +
        `whole point of the generator and must not be relaxed.`
    )
  }

  const out = fileURLToPath(new URL("../shared/mascot-bodies.ts", import.meta.url))
  writeFileSync(out, emit(baked))
  console.log(`wrote ${out}`)

  // `--swift <file>` and `--kotlin <file>` also write the native catalogs.
  for (const [flag, emitNative] of [["--swift", emitSwift], ["--kotlin", emitKotlin]] as const) {
    const at = process.argv.indexOf(flag)
    if (at === -1) continue
    const nativeOut = process.argv[at + 1]
    if (!nativeOut) throw new Error(`${flag} needs an output file`)
    writeFileSync(nativeOut, emitNative(baked))
    console.log(`wrote ${nativeOut}`)
  }
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
