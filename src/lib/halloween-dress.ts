import { COSTUME_FOR_COLOR, isHalloweenBody, type BotBodyId } from "../../shared/bot-body";
import { createSkinDress } from "./skin-dress";

const dress = createSkinDress({
  key: "mengbot-halloween-dress",
  skin: "halloween",
  isSkinBody: isHalloweenBody,
  costumeFor: (color) => COSTUME_FOR_COLOR[color],
});

export const HALLOWEEN_DRESS_KEY = dress.key;

export const readDressUp = dress.readDressUp;
export const setDressUp = dress.setDressUp;
export const useDressUp = dress.useDressUp;
export const useHalloweenDressed = dress.useDressed;

/** The body a bot shows: its own, or its colour's costume while dressed up. A Halloween body it already wears is kept. */
export const wornBody = (body: BotBodyId | null | undefined, color: Parameters<typeof dress.wornBody>[1], dressed: boolean) =>
  dress.wornBody(body, color, dressed);
