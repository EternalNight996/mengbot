
export const SKIN_IDS = [
  "midnight",
  "atelier",
  "foundry",
  "lagoon",
  "graphite",
  "linen",
  "dusk",
  "daylight",
  "meadow",
  "pop",
  "halloween",
  "dreamy",
  "bio",
  "ukiyoe",
  "stag",
  "owl",
  "hummingbird",
  "otter",
  "fox",
  "rabbit",
] as const;
export type SkinId = (typeof SKIN_IDS)[number];

export type Skin = {
  id: SkinId;
  name: string;
  tagline: string;
};

export const SKINS: readonly Skin[] = [
  { id: "midnight", name: "Midnight", tagline: "The original. Cool and dark." },
  { id: "atelier", name: "Atelier", tagline: "Daylight on paper, warm and quiet." },
  { id: "foundry", name: "Foundry", tagline: "Night shift. Dark, warm, lit in brass." },
  { id: "lagoon", name: "Lagoon", tagline: "Cool daylight. Porcelain and deep teal." },
  { id: "graphite", name: "Graphite", tagline: "Quiet charcoal and softened steel blue." },
  { id: "linen", name: "Linen", tagline: "Clean daylight with a restrained navy accent." },
  { id: "dusk", name: "Dusk", tagline: "Muted plum after dark, calm and low-key." },
  { id: "daylight", name: "Daylight", tagline: "Midnight in reverse. Near-white, ink-black bubbles." },
  { id: "meadow", name: "Meadow", tagline: "Fresh white with a calm green. The MengBot look." },
  { id: "pop", name: "Pop", tagline: "Cream paper, thick ink outlines, hard shadows. Chunky and cheerful." },
  { id: "halloween", name: "Halloween", tagline: "Plum after dark, lit in pumpkin orange. Bats optional." },
  { id: "dreamy", name: "Dreamy", tagline: "Starlight, soft bodies, and a little gravity." },
  { id: "bio", name: "Bio", tagline: "Deep-sea light, led by the jellyfish." },
  { id: "ukiyoe", name: "Ukiyo-e", tagline: "Prussian blue on washi, inked outlines, still as a print." },
  // The animal family: one night scene per animal, each with its own moon.
  { id: "stag", name: "Stag", tagline: "Indigo night, a gold moon, and antlers against the pines." },
  { id: "owl", name: "Owl", tagline: "Lamplit pages, an amber moon, and a keeper of books." },
  { id: "hummingbird", name: "Hummingbird", tagline: "Jade dusk, a quick wing, the last light on the leaves." },
  { id: "otter", name: "Otter", tagline: "Cold water and moonlight, drifting on your back." },
  { id: "fox", name: "Fox", tagline: "Ember light at a roadside stall, one ear turned to you." },
  { id: "rabbit", name: "Rabbit", tagline: "Lilac dark, a gate left open, and somewhere to run." },
];

/** "system" follows the OS between the light and dark skins below; anything else pins one skin. */
export type SkinChoice = SkinId | "system";
export const THEME_SKINS = { light: "daylight", dark: "midnight" } as const satisfies Record<"light" | "dark", SkinId>;

/** First run wears Midnight; the retired themes below are no longer offered. */
export const DEFAULT_SKIN_CHOICE: SkinChoice = "midnight";
export const PRIOR_INSTALL_SKIN: SkinId = "midnight";

/** Themes removed from the picker: keep their ids/styles for old installs, but never offer them again. */
export const RETIRED_SKIN_IDS: ReadonlySet<SkinId> = new Set<SkinId>([
  "graphite", "bio", "stag", "owl", "hummingbird", "otter", "fox", "rabbit",
]);

/**
 * The themes the chooser offers, in display order. `SKIN_IDS` keeps the whole
 * catalog so stored choices and stylesheet blocks stay valid; the retired
 * family is no longer offered.
 */
export const PICKER_SKIN_IDS = [
  "dreamy",
  "halloween",
  "pop",
  "foundry",
  "meadow",
  "daylight",
  "dusk",
  "midnight",
] as const satisfies readonly SkinId[];

export const PICKER_SKINS: readonly Skin[] = PICKER_SKIN_IDS.map(
  (id) => SKINS.find((skin) => skin.id === id)!,
);

const KEY = "mengbot-skin";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function isSkinId(value: unknown): value is SkinId {
  return SKIN_IDS.includes(value as SkinId);
}

function isSkinChoice(value: unknown): value is SkinChoice {
  return value === "system" || isSkinId(value);
}

function systemPrefersDark(): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia(DARK_QUERY).matches;
  } catch {
    return true;
  }
}

export function resolveSkin(choice: SkinChoice, prefersDark = systemPrefersDark()): SkinId {
  if (choice !== "system") return choice;
  return prefersDark ? THEME_SKINS.dark : THEME_SKINS.light;
}

// With storage blocked the localStorage getter itself throws, and `typeof` alone doesn't shield it.
function getStore(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function readSkinChoice(): SkinChoice {
  try {
    const store = getStore();
    const stored = store?.getItem(KEY);
    if (isSkinChoice(stored) && stored !== "system" && !RETIRED_SKIN_IDS.has(stored)) return stored;
    return DEFAULT_SKIN_CHOICE;
  } catch {
    return DEFAULT_SKIN_CHOICE;
  }
}

export function readSkin(): SkinId {
  return resolveSkin(readSkinChoice());
}

let followingSystem: { query: MediaQueryList; onChange: () => void } | null = null;
const listeners = new Set<() => void>();

export function subscribeSkin(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function paintSkin(id: SkinId): void {
  document.documentElement.dataset.skin = id;
  for (const listener of listeners) listener();
  // On Windows the caption buttons sit in a native overlay the main process paints, out of CSS's reach.
  try {
    void window.ogb?.applySkin?.(id)?.catch(() => undefined);
  } catch {
  }
}

function followSystem(follow: boolean): void {
  if (followingSystem && !follow) {
    followingSystem.query.removeEventListener("change", followingSystem.onChange);
    followingSystem = null;
  }
  if (!follow || followingSystem || typeof matchMedia !== "function") return;
  try {
    const query = matchMedia(DARK_QUERY);
    const onChange = () => paintSkin(resolveSkin("system", query.matches));
    query.addEventListener("change", onChange);
    followingSystem = { query, onChange };
  } catch {
  }
}

/** Wears a skin another page chose, without keeping it as this page's own choice or telling the app (the window's rail
 * wearing the skin of the page beside it). */
export function wearSkin(value: unknown): void {
  if (!isSkinId(value)) return;
  document.documentElement.dataset.skin = value;
  for (const listener of listeners) listener();
}

export function applySkinChoice(choice: SkinChoice): void {
  try {
    getStore()?.setItem(KEY, choice);
  } catch {
  }
  followSystem(choice === "system");
  paintSkin(resolveSkin(choice));
}

export function applySkin(id: SkinId): void {
  applySkinChoice(id);
}
