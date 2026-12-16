/**
 * 守夜's drawing as numbers.
 *
 * The owl is not one solved outline like the other bodies: its head, its ear feathers, its head lamp and its face are
 * hand-drawn from the approved C2 exports. Those numbers live here, once, so the silhouette (owl-silhouette.ts), the
 * face table (owl-face.ts) and the generator that bakes the catalog (scripts/gen-mascot-bodies.ts) all read the same
 * proportions — and so a candidate look can be rendered without a second implementation.
 *
 * Two coordinate spaces, as everywhere in the mascot: BODY units are the 200 x 200 body box the outline is drawn in and
 * FACE units are the shared face space (centre 120, 122.5) the expression engine draws in. Each field says which it is.
 */

export interface OwlLook {
  /** Short id, used by previews and tests. */
  id: string
  /** The two face discs: their radius, in face units. */
  discRadius: number
  /** How far each disc sits from the face centre, in face units. The gap between the two discs is the seam the beak sits in. */
  discOffset: number
  /** The discs' vertical centre, in face units. */
  discY: number
  /** The open eye: its radii, in face units. */
  eyeRx: number
  eyeRy: number
  /** How far the eyes sit above the discs' centre, in face units: the export draws them 2 units high. */
  eyeLift: number
  /** The beak: half its width at the base, and its height from apex to base, in face units. */
  beakHalfWidth: number
  beakHeight: number
  /** The ear feathers, in body units: how far they reach above the crown, and how wide their base is. */
  earHeight: number
  earWidth: number
  /** The head lamp's bead radius, in body units. */
  lampRadius: number
}

/**
 * The three candidate looks the person gets to choose between. They share one implementation and differ only in these
 * numbers: V1 copies the C2 export's proportions (the discs fill the head and meet in a narrow seam), V2 keeps a little
 * more plate around them, V3 only grows today's eyes by 30% and leaves their spacing alone.
 */
export const OWL_LOOKS = {
  v1: {
    id: "v1",
    discRadius: 44.3,
    discOffset: 51.4,
    discY: 103.5,
    eyeRx: 17.2,
    eyeRy: 18.2,
    eyeLift: 2,
    beakHalfWidth: 9.6,
    beakHeight: 17.1,
    earHeight: 25,
    earWidth: 21,
    lampRadius: 6,
  },
  v2: {
    id: "v2",
    discRadius: 42,
    discOffset: 47,
    discY: 105,
    eyeRx: 16.2,
    eyeRy: 17,
    eyeLift: 2,
    beakHalfWidth: 8.8,
    beakHeight: 16,
    earHeight: 22,
    earWidth: 19,
    lampRadius: 5.8,
  },
  v3: {
    id: "v3",
    discRadius: 41,
    discOffset: 28.8,
    discY: 108,
    eyeRx: 19,
    eyeRy: 20,
    eyeLift: 2,
    beakHalfWidth: 8,
    beakHeight: 15,
    earHeight: 28,
    earWidth: 17,
    lampRadius: 6,
  },
} satisfies Record<string, OwlLook>

export type OwlLookId = keyof typeof OWL_LOOKS

/** The look 守夜 ships with; the generator bakes this one into the catalog. */
export const OWL_LOOK: OwlLook = OWL_LOOKS.v1

/** Every candidate, in the order the comparison sheet shows them. */
export const OWL_LOOK_CANDIDATES: readonly OwlLook[] = [OWL_LOOKS.v1, OWL_LOOKS.v2, OWL_LOOKS.v3]
