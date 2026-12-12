import { DEFAULT_MASCOT_BODY, MASCOT_BODY_IDS, type MascotBodyId } from "../../shared/mascot-bodies.ts";
import type { BotBodyId } from "../../shared/bot-body.ts";
import { MENG_COLOR_NAMES, type MengColor } from "../../shared/wire.ts";

export const STARTER_COLORS: readonly MengColor[] = MENG_COLOR_NAMES.filter((color) => color !== "silver" && color !== "chrome");
const ROTATION: readonly MengColor[] = ["green", "blue", "red", "orange", "purple", "cyan", "pink", "yellow", "teal", "coral"];

/** The colour of the bot made `index`-th when nothing else picks one. */
export const rotationColor = (index: number): MengColor => ROTATION[index % ROTATION.length]!;

/** A new bot's first look: always the mascot's own shape, in a random colour no bot here wears yet when one is left. */
export function freshLook(
  bots: ReadonlyArray<{ color: MengColor }>,
  random: () => number = Math.random,
): { color: MengColor; mascotBody: MascotBodyId } {
  const unworn = STARTER_COLORS.filter((color) => !bots.some((bot) => bot.color === color));
  const pool = unworn.length ? unworn : STARTER_COLORS;
  return { color: pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!, mascotBody: DEFAULT_MASCOT_BODY };
}

function bodyHash(value: string): number {
  // FNV-1a: tiny, stable across runs, and not tied to a locale's string comparison.
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * A new employee's body when no template named one. The same bot id always gets the same body;
 * among equally-used bodies the seed chooses. Bodies worn by more existing employees are avoided,
 * so a team does not end up full of one shape. The result is written to the bot record, so later
 * renders and later employee counts never change it.
 */
export function pickNewBotBody(
  botId: string,
  bots: ReadonlyArray<{ mascotBody?: BotBodyId | null }>,
): MascotBodyId {
  const used = new Map<MascotBodyId, number>(MASCOT_BODY_IDS.map((id) => [id, 0]));
  for (const bot of bots) {
    if (bot.mascotBody && (MASCOT_BODY_IDS as readonly string[]).includes(bot.mascotBody)) {
      const id = bot.mascotBody as MascotBodyId;
      used.set(id, (used.get(id) ?? 0) + 1);
    }
  }
  const least = Math.min(...used.values());
  const pool = MASCOT_BODY_IDS.filter((id) => (used.get(id) ?? 0) === least);
  return pool[bodyHash(botId) % pool.length]!;
}

/** A template's body wins; nothing requested means the stable random body; "none" keeps the
 * default bot's peach. */
export function bodyForNewBot(
  botId: string,
  requested: BotBodyId | null | undefined,
  bots: ReadonlyArray<{ mascotBody?: BotBodyId | null }>,
  mode: "random" | "none" = "random",
): BotBodyId | undefined {
  if (requested) return requested;
  return mode === "none" ? undefined : pickNewBotBody(botId, bots);
}
