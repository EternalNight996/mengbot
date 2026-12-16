import type { MascotBody } from "../../shared/mascot-bodies"
import { OWL_LOOK, type OwlLook } from "./owl-look.ts"

/**
 * 守夜 (night watch): MengBot's own owl, drawn from the approved C2 design exports as regular vector art. It is a
 * regular gradient body like the fawn — the plate, the ear feathers, the feet and the folded wings all take the bot's own
 * gradient through {{GRADIENT}} — while the shared expression engine draws its face on top from owl-face.ts (two cream
 * face discs that meet into one facial disc with a narrow seam, round ink eyes with big catchlights, a tiny warm-sand beak
 * and its own sixteen expressions).
 *
 * The body is the *avatar crop* of the design: a short, round head that the two face discs nearly fill, two small ear
 * feathers (broad and close to the crown, never thin antennae), a weak forehead lamp and two stubby feet. The wings and
 * the chest token live on the figure (MengBotMascotFigure, unchanged) where there is room for a whole body; a 40px avatar
 * draws a head.
 *
 * Coordinates are in the 200 x 200 body space, scaled into the view box by fit exactly like the fawn and the squircle.
 * The face anchor is in final view-box coordinates, and `pnpm gen:bodies` checks every one of the owl's expressions, its
 * face discs and its beak against this head clip.
 */

/** Mirror an absolute point list around x = 100. */
const mirrorPath = (d: string) =>
  d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) => `${200 - Number(x)} ${y}`)

/**
 * The plate: a short, round head, wider at the cheeks than at the crown — the export's own egg, flattened just enough
 * that the two face discs fill it. A tall outline is what made the first drawing read as a grub rather than an owl.
 */
const PLATE_TOP = 34
const PLATE =
  "M100 34 C164.5 34 169 68.1 169 91.9 " +
  "C169 145.3 145.3 164.6 100 164.6 " +
  "C54.7 164.6 31 145.3 31 91.9 " +
  "C31 68.1 35.5 34 100 34 Z"

/**
 * The ear feathers: a broad, soft tuft sitting on the crown, blunt at the tip and widest at its base.
 * They stop well short of the old antennae — the export draws ears, not feelers.
 */
function earPath(look: OwlLook, side: -1 | 1): string {
  const w = look.earWidth
  const base = PLATE_TOP + 8
  const near = 100 + side * 12
  const far = 100 + side * (12 + w)
  const tipX = 100 + side * (12 + w * 0.62)
  const tipY = base - look.earHeight
  // A soft ear tuft, not a feeler: the outer edge sweeps up from the crown, the tip is blunt, and the inner edge drops
  // back to the plate. Two cubics are enough, and the tip keeps a little width so it reads round at 32px.
  return (
    `M${near.toFixed(2)} ${base.toFixed(2)} ` +
    `C${(near + side * w * 0.55).toFixed(2)} ${(base - look.earHeight * 0.5).toFixed(2)} ${(tipX - side * w * 0.12).toFixed(2)} ${(base - look.earHeight * 0.92).toFixed(2)} ${tipX.toFixed(2)} ${tipY.toFixed(2)} ` +
    `C${(tipX + side * w * 0.3).toFixed(2)} ${(base - look.earHeight * 0.86).toFixed(2)} ${(far + side * w * 0.18).toFixed(2)} ${(base - look.earHeight * 0.45).toFixed(2)} ${far.toFixed(2)} ${(base - look.earHeight * 0.04).toFixed(2)} Z`
  )
}

/** Folded wings: a softer feather lobe tucked down each side, read as a sheen rather than a second colour. */
const WING_LEFT = "M50 104 C40 120 40 140 48 152 C57 140 59 120 56 106 Z"
const WING_RIGHT = mirrorPath(WING_LEFT)

/** Two stubby feet, drawn under the plate so only their toes show: the engine body keeps the figure's little feet. They
 * are warm sand like the figure's, which is the one place the body carries a second material besides the lamp. */
const FOOT = { y: 150, width: 20, height: 26, inset: 24 }

/** The head lamp's bead: the one warm-sand piece the body carries, weakened so it reads as a lamp, not a horn. */
export const owlLamp = (look: OwlLook = OWL_LOOK) => ({ x: 100, y: PLATE_TOP + 10, r: look.lampRadius })

export function owlBodyMarkup(look: OwlLook = OWL_LOOK): string {
  const lamp = owlLamp(look)
  return [
    `<rect x="${100 - FOOT.inset - FOOT.width / 2}" y="${FOOT.y}" width="${FOOT.width}" height="${FOOT.height}" rx="${FOOT.width / 2}" fill="#E0C8A2"/>`,
    `<rect x="${100 + FOOT.inset - FOOT.width / 2}" y="${FOOT.y}" width="${FOOT.width}" height="${FOOT.height}" rx="${FOOT.width / 2}" fill="#E0C8A2"/>`,
    `<path fill="{{GRADIENT}}" d="${earPath(look, -1)}"/>`,
    `<path fill="{{GRADIENT}}" d="${earPath(look, 1)}"/>`,
    `<path fill="{{GRADIENT}}" d="${PLATE}"/>`,
    `<path fill="#FFFFFF" opacity="0.12" d="${WING_LEFT}"/>`,
    `<path fill="#FFFFFF" opacity="0.12" d="${WING_RIGHT}"/>`,
    `<circle cx="${lamp.x}" cy="${lamp.y}" r="${(lamp.r * 2.4).toFixed(2)}" fill="#E0C8A2" opacity="0.13"/>`,
    `<circle cx="${lamp.x}" cy="${lamp.y}" r="${lamp.r}" fill="#E0C8A2"/>`,
  ].join("\n    ")
}

/** The owl's body for one look: the same art, the same fit, different numbers. */
export function owlSilhouette(look: OwlLook = OWL_LOOK): MascotBody {
  return {
    id: "owl",
    name: "守夜",
    fit: "translate(0 0) scale(1.142705)",
    body: `\n    ${owlBodyMarkup(look)}\n  `,
    clip: `<path d="${PLATE}"/>`,
    anchor: { x: 114.27, y: 109.9, scale: 0.791 },
  } as MascotBody
}

export const OWL_SILHOUETTE = owlSilhouette(OWL_LOOK)
