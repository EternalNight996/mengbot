import { BOT_NAME_POOL_EN as NAMES, BOT_NAME_POOL_ZH as CHINESE_NAMES } from "../shared/bot-name-pools.ts";

function freeName(pool: readonly string[], taken: Set<string>): string {
  const free = pool.filter((name) => !taken.has(name.trim().toLowerCase()));
  if (free.length > 0) return free[Math.floor(Math.random() * free.length)]!;
  const base = pool[Math.floor(Math.random() * pool.length)]!;
  for (let i = 2; ; i++) {
    if (!taken.has(`${base.toLowerCase()} ${i}`)) return `${base} ${i}`;
  }
}

export function pickBotName(taken: Iterable<string>, language?: string): string {
  const used = new Set([...taken].map((name) => name.trim().toLowerCase()));
  return freeName(/^zh(?:-|$)/i.test(language?.trim() ?? "") ? CHINESE_NAMES : NAMES, used);
}

const PICKED = new Set([...NAMES, ...CHINESE_NAMES].map((name) => name.toLowerCase()));
const ENGLISH_PICKED = new Set(NAMES.map((name) => name.toLowerCase()));

/** A name pickBotName could have given ("Pesto", "Pesto 2"): New bot sends one from /api/bot-defaults' suggestedName. */
export function isPickedBotName(name: string): boolean {
  return PICKED.has(name.trim().toLowerCase().replace(/ \d+$/, ""));
}

/** An untouched name from the English pool, safe to replace with a Chinese one when the app is Chinese. */
export function isEnglishPickedName(name: string): boolean {
  return ENGLISH_PICKED.has(name.trim().toLowerCase().replace(/ \d+$/, ""));
}
