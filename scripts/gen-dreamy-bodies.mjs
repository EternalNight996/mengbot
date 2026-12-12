/**
 * Bakes the Dreamy bodies into `shared/dreamy-bodies.ts`.
 *
 *   pnpm gen:dreamy <path-to-dreamy-bodies.js>
 *
 * The reviewed prototype bundle is the source of truth; it is not committed.
 * Path coordinates are trimmed to one decimal: on a 240-unit canvas that is
 * 1/40 of a pixel at 230 px, and it keeps every body inside its 8 KB budget.
 * Run this instead of hand-editing the generated module.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [, , source] = process.argv;
if (!source) throw new Error("usage: pnpm gen:dreamy <path-to-dreamy-bodies.js>");
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "shared", "dreamy-bodies.ts");

const text = readFileSync(source, "utf8");
const start = text.indexOf("{");
const end = text.lastIndexOf("}");
if (start < 0 || end < 0) throw new Error("no JSON object in the bundle");
const raw = JSON.parse(text.slice(start, end + 1));

function trimNumbers(path) {
  return path.replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n) * 10) / 10));
}

const bodies = raw.bodies;
for (const id of Object.keys(bodies)) {
  const body = bodies[id];
  body.clip = trimNumbers(body.clip);
  for (const part of body.parts ?? []) part.d = trimNumbers(part.d);
}

const ids = Object.keys(bodies);
const bytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");
for (const id of ids) {
  const size = bytes(bodies[id]);
  if (size >= 8 * 1024) throw new Error(`${id}: ${size} B, over the 8 KB body budget`);
  console.log(`${id}: ${size} B`);
}
const bodyTotal = ids.reduce((sum, id) => sum + bytes(bodies[id]), 0);
console.log(`bodies total: ${bodyTotal} B (${(bodyTotal / 1024).toFixed(1)} KB)`);
if (bodyTotal >= 45 * 1024) throw new Error(`bodies total ${bodyTotal} B, over 45 KB`);

const literal = (value, indent) => JSON.stringify(value, null, 2).replace(/\n/g, `\n${indent}`);
const bodyMembers = ids.map((id) => `  ${JSON.stringify(id)}: ${literal(bodies[id], "  ")},`).join("\n");
const colorMembers = Object.entries(raw.colors).map(([key, value]) => `  ${key}: ${JSON.stringify(value)},`).join("\n");
const costumeMembers = Object.entries(raw.costume).map(([key, value]) => `  ${key}: ${JSON.stringify(value)},`).join("\n");

const file = `/**
 * The Dreamy bodies a bot can wear.
 *
 * GENERATED FILE — do not hand-edit. Run \`pnpm gen:dreamy <path-to-dreamy-bodies.js>\`
 * to rebuild it from the reviewed prototype bundle.
 *
 * Same contract as the Halloween bodies (240-unit square centred on x = 120,
 * eyes drawn as rects, the mouth as a stroked path) plus the optional fields
 * the physical bodies need: \`tint\`, \`opacity\`, \`part.op\`, and
 * \`eyes.face\` / \`eyes.mouthY\`. Paths are trimmed to one decimal.
 */

/** Every Dreamy body id, in the order the picker shows them. */
export const DREAMY_BODY_IDS = ${JSON.stringify(ids)} as const;

export type DreamyBodyId = (typeof DREAMY_BODY_IDS)[number];

/** The skin's own twelve-colour palette. */
export const DREAMY_COLORS = {
${colorMembers}
} as const;

export type DreamyColor = keyof typeof DREAMY_COLORS;

export interface DreamyEyes {
  cx: number;
  cy: number;
  dx: number;
  w: number;
  h: number;
  round: number;
  ink: string;
  mouth: boolean;
  mouthInk: string;
  /** Where the smile sits; the physical bodies move it clear of their layers. */
  mouthY: number | null;
  /** "light" flips the face to near-white, for the black hole's black disc. */
  face?: "light";
}

export interface DreamyPart {
  /** "body" | "accent" | "glow" | "ink", or any hex the drawing pins. */
  fill: string;
  d: string;
  /** Drawn outside the body clip, over everything else. */
  behind?: boolean;
  /** Stroked instead of filled. */
  stroke?: boolean;
  w?: number;
  /** Overrides the part's own opacity (accent defaults to 0.75, others to 1). */
  op?: number;
}

export interface DreamyBody {
  id: DreamyBodyId;
  name: string;
  /** "bot" fills with the bot's colour, "pale" with a near-white tint of it. */
  paint: "bot" | "pale" | "bone";
  /** Fixed base colour; overrides the bot's colour entirely (black is black). */
  tint?: string;
  /** Whole-body opacity, before any part opacity. */
  opacity?: number;
  eyes: DreamyEyes;
  /** The body's own outline; it is also the face mask. */
  clip: string;
  parts: ReadonlyArray<DreamyPart>;
}

export const DREAMY_BODIES: Record<DreamyBodyId, DreamyBody> = {
${bodyMembers}
};

/** The colour each of the twelve Dreamy palette colours wears when dressed up. */
export const DREAMY_COSTUME_FOR_PALETTE: Record<DreamyColor, DreamyBodyId> = {
${costumeMembers}
};
`;

writeFileSync(out, file);
console.log(`wrote ${out}: ${Buffer.byteLength(file, "utf8")} B`);
