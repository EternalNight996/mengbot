import type { HelperFollowupField } from "./helper-followup.ts";
import type { MascotBodyId } from "./mascot-bodies.ts";
import type { MengColor } from "./wire.ts";

/** MengBot: every person's built-in helper. A new install's first bot (its Chief of Staff too); an existing place or
 * person without one is given one once. It can be renamed and recoloured, hidden from the sidebar, never deleted. */
export const DEFAULT_BOT_NAME = "小梦";
export const DEFAULT_BOT_NAME_EN = "MengBot";

/** The built-in helper's name in the app's language: Chinese in Chinese (and before a language is saved), English everywhere else. */
export function defaultBotName(language?: string): string {
  if (!language?.trim()) return DEFAULT_BOT_NAME;
  return /^zh(?:-|$)/i.test(language.trim()) ? DEFAULT_BOT_NAME : DEFAULT_BOT_NAME_EN;
}
/** The built-in helper's own look: a warm orange mascot, never the chrome test finish or the brand logo. */
export const DEFAULT_BOT_COLOR: MengColor = "orange";
/** The body the built-in helper wears by default: 守夜, MengBot's own night-watch owl. */
export const DEFAULT_BOT_BODY: MascotBodyId = "owl";
/** Bodies that are still the helper's official look: the owl it ships with, and the deer releases up to beta.24 gave it.
 * Both draw the owl; a body its person picks for itself is their own look from then on. */
export const OFFICIAL_DEFAULT_BOT_BODIES: readonly MascotBodyId[] = [DEFAULT_BOT_BODY, "deer"];
/** Releases up to beta.18 stored the helper as chrome with no mascot body chosen; that is the old default, not a choice. */
export const LEGACY_DEFAULT_BOT_COLOR: MengColor = "chrome";

/** True while the helper still wears its official look: a record from before body ids (unset), the owl body, or the deer
 * body earlier releases shipped. */
export function isOfficialDefaultBotLook(bot: { defaultBot?: unknown; mascotBody?: unknown }): boolean {
  return Boolean(bot.defaultBot)
    && (bot.mascotBody == null || OFFICIAL_DEFAULT_BOT_BODIES.includes(bot.mascotBody as MascotBodyId));
}

/** An older record whose chrome only ever meant "the default helper look": no mascot body was chosen over it. Once a
 * body is chosen, or another colour is picked, the stored colour is the person's own and is never second-guessed. */
export function isLegacyDefaultBotChrome(bot: { defaultBot?: unknown; color?: unknown; mascotBody?: unknown }): boolean {
  return Boolean(bot.defaultBot) && bot.color === LEGACY_DEFAULT_BOT_COLOR && bot.mascotBody == null;
}

/** The colour a bot should be drawn in: legacy unmodified helpers read as orange, everyone else keeps their colour. */
export function effectiveBotColor<T extends { color: MengColor }>(bot: T & { defaultBot?: unknown; mascotBody?: unknown }): MengColor {
  return isLegacyDefaultBotChrome(bot) ? DEFAULT_BOT_COLOR : bot.color;
}

export interface DefaultBotMark {
  /** Team Cloud only: the lowercased email of the member this MengBot belongs to. Absent: the place's own. */
  person?: string;
}

export interface DefaultBotFields {
  /** This bot is its place's (or, on a Team Cloud, its member's) MengBot. Never deleted or archived. */
  defaultBot?: DefaultBotMark;
  /** Settings → General "Show MengBot in the sidebar" is off: the bot keeps working, only its sidebar row is gone. */
  sidebarHidden?: boolean;
  /** Its person has seen MengBot's first-launch welcome here and chose Add or Not now. */
  welcomed?: boolean;
}

export interface HelperIntroField extends HelperFollowupField {
  /** MengBot's introduction. Clients that know it say it in the viewer's language with example asks; `text` is the
   * English fallback the model and older clients read. */
  helperIntro?: true;
}

export const defaultBotPerson = (bot: DefaultBotFields): string => bot.defaultBot?.person?.trim().toLowerCase() ?? "";

/** The MengBot a viewer sees as theirs: their own on a Team Cloud (by email), else the place's. */
export function viewersDefaultBot<T extends DefaultBotFields>(bots: readonly T[], email?: string | null): T | undefined {
  const person = email?.trim().toLowerCase() ?? "";
  return (person ? bots.find((bot) => bot.defaultBot && defaultBotPerson(bot) === person) : undefined)
    ?? bots.find((bot) => bot.defaultBot && !defaultBotPerson(bot));
}
