/** Every body a bot can wear: the gradient catalog, the Halloween bodies, and the Dreamy bodies. */

import { z } from "zod";

import { DEFAULT_MASCOT_BODY, MASCOT_BODY_IDS } from "./mascot-bodies.ts";
import { HALLOWEEN_BODY_IDS, type HalloweenBodyId } from "./halloween-bodies.ts";
import { DREAMY_BODY_IDS, DREAMY_COSTUME_FOR_PALETTE, type DreamyBodyId } from "./dreamy-bodies.ts";
import type { MengColor } from "./wire.ts";

export const BOT_BODY_IDS = [...MASCOT_BODY_IDS, ...HALLOWEEN_BODY_IDS, ...DREAMY_BODY_IDS] as const;

export type BotBodyId = (typeof BOT_BODY_IDS)[number];

export const botBodySchema = z.enum(BOT_BODY_IDS);

/** Runtime-safe read of an untrusted persisted or streamed body id. */
export function botBodyId(value: unknown): BotBodyId {
  return botBodySchema.safeParse(value).data ?? DEFAULT_MASCOT_BODY;
}

export function isHalloweenBody(value: unknown): value is HalloweenBodyId {
  return (HALLOWEEN_BODY_IDS as readonly unknown[]).includes(value);
}

export function isDreamyBody(value: unknown): value is DreamyBodyId {
  return (DREAMY_BODY_IDS as readonly unknown[]).includes(value);
}

/** The costume each bot colour wears when "Dress my bots up" is on with the Halloween skin. */
export const COSTUME_FOR_COLOR: Record<Exclude<MengColor, "silver" | "chrome">, HalloweenBodyId> = {
  orange: "pumpkin",
  purple: "ghost",
  teal: "witch",
  red: "bat",
  blue: "cat",
  cyan: "skull",
  green: "monster",
  yellow: "mummy",
  coral: "vampire",
  pink: "spider",
};

/** The costume each bot colour wears when "Dress my bots up" is on with the Dreamy skin. */
export const DREAMY_COSTUME_FOR_COLOR: Record<Exclude<MengColor, "silver" | "chrome">, DreamyBodyId> = {
  green: DREAMY_COSTUME_FOR_PALETTE.mint,
  blue: DREAMY_COSTUME_FOR_PALETTE.periwinkle,
  red: DREAMY_COSTUME_FOR_PALETTE.blush,
  orange: DREAMY_COSTUME_FOR_PALETTE.gold,
  purple: DREAMY_COSTUME_FOR_PALETTE.lilac,
  cyan: DREAMY_COSTUME_FOR_PALETTE.sky,
  pink: DREAMY_COSTUME_FOR_PALETTE.rose,
  yellow: DREAMY_COSTUME_FOR_PALETTE.gold,
  teal: DREAMY_COSTUME_FOR_PALETTE.aqua,
  coral: DREAMY_COSTUME_FOR_PALETTE.rose,
};
