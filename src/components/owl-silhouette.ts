import type { MascotBody } from "../../shared/mascot-bodies";

/**
 * 守夜 (night watch): MengBot's own owl, drawn from the approved C2 design exports as regular vector art. It is a
 * regular gradient body like the fawn — the plate, the ear feathers and the folded wings all take the bot's own
 * gradient through {{GRADIENT}} — while the shared expression engine draws its face on top from owl-face.ts (two cream
 * face discs that meet into one facial disc, round ink eyes, a warm-sand beak and its own eight expressions).
 *
 * The art is the *avatar crop* of the design, which is what every avatar slot shows: the head, the two ear feathers and
 * the body plate. The wings and feet live on the figure (MengBotMascotFigure, unchanged) where there is room for a whole
 * body; a 40px avatar draws a head.
 *
 * Coordinates are in the 200 x 200 body space, scaled into the view box by fit exactly like the fawn and the squircle.
 * The face anchor is in final view-box coordinates, and `pnpm gen:bodies` checks every one of the owl's expressions,
 * its face discs and its beak against this head clip.
 */

/** Mirror an absolute M/C path around x = 100. */
const mirrorPath = (d: string) =>
  d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) => `${200 - Number(x)} ${y}`);

/** The plate: a soft owl egg, wider at the shoulders than the crown. */
const PLATE = "M100 40 C142 40 161 68 161 108 C161 156 137 190 100 190 C63 190 39 156 39 108 C39 68 58 40 100 40 Z";

/** The two ear feathers, lifted off the crown as the export draws them: broad base, tapering to an outer tip. */
const EAR_LEFT = "M71 46 C61.66667 32.66667 58.66667 21.33333 62 12 C71.33333 18.66667 81 30.66667 91 48 Z";
const EAR_RIGHT = mirrorPath(EAR_LEFT);

/** Folded wings: a softer feather lobe tucked down each side, read as a sheen rather than a second colour. */
const WING_LEFT = "M60 118 C48 134 48 160 58 178 C68 164 71 138 67 122 Z";
const WING_RIGHT = mirrorPath(WING_LEFT);

/** The head lamp's bead: the one warm-sand piece the body carries, as the export draws it, above the facial disc. */
export const OWL_LAMP = { x: 100, y: 70, r: 6 };

const BODY = `
    <path fill="{{GRADIENT}}" d="${EAR_LEFT}"/>
    <path fill="{{GRADIENT}}" d="${EAR_RIGHT}"/>
    <path fill="{{GRADIENT}}" d="${PLATE}"/>
    <path fill="#FFFFFF" opacity="0.12" d="${WING_LEFT}"/>
    <path fill="#FFFFFF" opacity="0.12" d="${WING_RIGHT}"/>
    <circle cx="${OWL_LAMP.x}" cy="${OWL_LAMP.y}" r="12" fill="#E0C8A2" opacity="0.16"/>
    <circle cx="${OWL_LAMP.x}" cy="${OWL_LAMP.y}" r="${OWL_LAMP.r}" fill="#E0C8A2"/>
  `;

export const OWL_SILHOUETTE = {
  id: "owl",
  name: "守夜",
  fit: "translate(0 0) scale(1.142705)",
  body: BODY,
  clip: `<path d="${PLATE}"/>`,
  anchor: { x: 114.27, y: 136, scale: 0.791 },
} as unknown as MascotBody;
