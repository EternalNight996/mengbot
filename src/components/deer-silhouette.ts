import type { MascotBody } from "../../shared/mascot-bodies";

/**
 * MengBot's own mascot: a chibi fawn drawn from scratch as pure vector art, inspired by the
 * official deer mark (branching antlers, leaf ears, a soft face tapering to a muzzle) rather
 * than the mark itself. It is a regular gradient body: the coat, ears and antlers all take
 * the bot's gradient through {{GRADIENT}}, while the shared expression engine draws the face
 * on top. The deer opts into its own rounded eyes, soft curved lids, catchlights and little
 * mouths (see deer-face.ts), so every expression, blink, lip-sync and reduced-motion rule
 * still applies while the look stays warm and fawn-like rather than borrowing the sharp
 * cursor-eye polygons.
 *
 * Coordinates are in the 200 x 200 body space, scaled into the view box by fit exactly like
 * the squircle. The face anchor is in final view-box coordinates.
 */

/** Mirror an absolute M/C path around x = 100. */
const mirrorPath = (d: string) =>
  d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) => `${200 - Number(x)} ${y}`);

/** Rounded teardrop head: wide crown and cheeks that taper into a soft muzzle. */
const HEAD =
  "M100 57 C72 57 46 65 31 84 C16 102 17 126 29 145 C43 167 71 184 100 197 C129 184 157 167 171 145 C183 126 184 102 169 84 C154 65 128 57 100 57 Z";

/** Two chunky branched antlers: one curved beam and two upward tines on each side. */
const ANTLERS_LEFT =
  "M79 76 C70 66 60 56 53 43 C47 31 44 20 47 9 M68 66 C62 53 64 40 74 26 M55 46 C46 42 37 35 29 23";
const ANTLERS_RIGHT = mirrorPath(ANTLERS_LEFT);

/** Leaf-shaped ears that stick out from the crown, with a lighter inner petal. */
const EAR_LEFT = "M68 86 C58 68 38 54 9 50 C9 72 20 96 48 110 C56 104 63 96 68 86 Z";
const EAR_RIGHT = mirrorPath(EAR_LEFT);
const EAR_INNER_LEFT = "M61 90 C53 76 38 65 19 60 C20 77 29 92 49 102 C54 98 58 94 61 90 Z";
const EAR_INNER_RIGHT = mirrorPath(EAR_INNER_LEFT);

const BODY = `
    <path d="${ANTLERS_LEFT}" fill="none" stroke="{{GRADIENT}}" stroke-width="8.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${ANTLERS_RIGHT}" fill="none" stroke="{{GRADIENT}}" stroke-width="8.4" stroke-linecap="round" stroke-linejoin="round"/>
    <path fill="{{GRADIENT}}" d="${HEAD}"/>
    <path fill="{{GRADIENT}}" d="${EAR_LEFT}"/>
    <path fill="{{GRADIENT}}" d="${EAR_RIGHT}"/>
    <path fill="#FFFFFF" opacity="0.46" d="${EAR_INNER_LEFT}"/>
    <path fill="#FFFFFF" opacity="0.46" d="${EAR_INNER_RIGHT}"/>
    <ellipse cx="100" cy="154" rx="40" ry="31" fill="#FFF6EC" opacity="0.6"/>
    <ellipse cx="45" cy="146" rx="13" ry="7.5" fill="#FFD2DC" opacity="0.5" transform="rotate(-14 45 146)"/>
    <ellipse cx="155" cy="146" rx="13" ry="7.5" fill="#FFD2DC" opacity="0.5" transform="rotate(14 155 146)"/>
    <ellipse cx="82" cy="75" rx="15" ry="5.5" fill="#FFFFFF" opacity="0.16" transform="rotate(-24 82 75)"/>
  `;

/** Warm espresso-cocoa ink: softer than black, still deep enough for the white catchlights and every coat colour. */
export const DEER_EYE_INK = "#45271A";

export const DEER_SILHOUETTE = {
  id: "deer",
  name: "Deer",
  fit: "translate(0 0) scale(1.142705)",
  body: BODY,
  clip: `<path d="${HEAD}"/>`,
  anchor: { x: 114.27, y: 146.3, scale: 0.791 },
} as unknown as MascotBody;
