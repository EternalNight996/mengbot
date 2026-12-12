import { DREAMY_COSTUME_FOR_COLOR, isDreamyBody, type BotBodyId } from "../../shared/bot-body";
import { createSkinDress } from "./skin-dress";

const dress = createSkinDress({
  key: "mengbot-dreamy-dress",
  skin: "dreamy",
  isSkinBody: isDreamyBody,
  costumeFor: (color) => DREAMY_COSTUME_FOR_COLOR[color],
});

export const DREAMY_DRESS_KEY = dress.key;

export const readDreamyDressUp = dress.readDressUp;
export const setDreamyDressUp = dress.setDressUp;
export const useDreamyDressUp = dress.useDressUp;
export const useDreamyDressed = dress.useDressed;
/** True while the Dreamy skin is the one the window wears. */
export const useDreamyActive = dress.useActive;

/** The body a bot shows: its own, or its colour's Dreamy body while dressed up. A Dreamy body it already wears is kept. */
export const wornDreamyBody = (body: BotBodyId | null | undefined, color: Parameters<typeof dress.wornBody>[1], dressed: boolean) =>
  dress.wornBody(body, color, dressed);
