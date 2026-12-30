// How a row measured by the second, the character or the picture reads on the usage page. A row measured by the token
// keeps the token columns it always had, so nothing here ever prints a figure that adds tokens to seconds.
import { t } from "@/lib/i18n";
import { formatTokens, hasFiniteCost } from "@/lib/usage";
import { formatCost } from "@/lib/usage-trace";
import type { TraceMedia } from "../../../shared/usage-trace";

/** The unit names the server books (see PriceUnit in server/prices.ts); an unknown one still prints as "12 unit". */
const WORDS = { second: "usage.unit.second", minute: "usage.unit.minute", character: "usage.unit.character", image: "usage.unit.image" } as const;

type UnitWords = typeof WORDS;
const isKnownUnit = (unit: string): unit is keyof UnitWords => unit in WORDS;

/** The unit in words, for the rate: "$0.02/second", "$0.02/秒". */
export function unitWord(unit: string): string {
  return isKnownUnit(unit) ? t(WORDS[unit]) : unit;
}

/** A measured amount as a person reads it: "12 分 30 秒", "3 张", "12.5k 字符". */
export function formatUnits(unit: string, quantity: number): string {
  const count = Number.isFinite(quantity) ? Math.max(0, quantity) : 0;
  switch (unit) {
    case "second": {
      const whole = Math.round(count);
      return whole >= 60
        ? t("usage.unit.duration", { minutes: String(Math.floor(whole / 60)), seconds: String(whole % 60) })
        : t("usage.unit.seconds", { count: String(whole) });
    }
    case "minute":
      return t("usage.unit.minutes", { count: String(Math.round(count * 10) / 10) });
    case "character":
      return t("usage.unit.characters", { count: formatTokens(count) });
    case "image":
      return t("usage.unit.images", { count: String(count) });
    default:
      return t("usage.unit.measured", { count: formatTokens(count), unit });
  }
}

/** What one unit cost: "$0.02/秒". Null when the money or the quantity is unknown, so no rate is invented. */
export function unitRate(unit: string, quantity: number, costUsd: number | null | undefined): string | null {
  if (!hasFiniteCost(costUsd) || costUsd <= 0 || !(quantity > 0)) return null;
  return t("usage.unit.rate", { price: formatCost(costUsd / quantity), unit: unitWord(unit) });
}

/** "12 分 30 秒 · $0.02/秒", or just the amount when nobody priced that unit. */
export function unitLine(unit: string, quantity: number, costUsd: number | null | undefined): string {
  const amount = formatUnits(unit, quantity);
  const rate = unitRate(unit, quantity, costUsd);
  return rate ? `${amount} · ${rate}` : amount;
}

/** One line per meter a group measured: seconds, characters and pictures never merge into a single figure. */
export function unitLines(
  units: Partial<Record<string, number>> | undefined,
  unitCostUsd: Partial<Record<string, number>> | undefined,
  /** When the whole group is pictures/clips, its seconds are requested video length and its pictures are generated images. */
  mediaKind?: "image" | "video" | "mixed",
): string[] {
  const lines: string[] = [];
  for (const [unit, quantity] of Object.entries(units ?? {})) {
    if (typeof quantity !== "number" || !(quantity > 0)) continue;
    const money = unitCostUsd?.[unit];
    const media = (mediaKind === "image" || mediaKind === "mixed") && unit === "image" ? { kind: "image" as const, unit: "image" as const, units: quantity }
      : (mediaKind === "video" || mediaKind === "mixed") && unit === "second" ? { kind: "video" as const, unit: "second" as const, units: quantity }
        : undefined;
    if (media) {
      const rate = unitRate(unit, quantity, money);
      lines.push(rate ? `${mediaUsageLine(media)} · ${rate}` : mediaUsageLine(media));
    } else {
      lines.push(unitLine(unit, quantity, money));
    }
  }
  return lines;
}

function quantityText(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

/** A standalone media charge in words: a picture count, or a video's requested length (never the delivered clip's length). */
export function mediaUsageLine(media: TraceMedia): string {
  if (media.kind === "image") {
    return media.units > 0 ? t("usage.media.images", { count: quantityText(media.units) }) : t("usage.media.quantityUnrecorded");
  }
  return media.units > 0
    ? t("usage.media.videoRequested", { seconds: quantityText(media.units) })
    : t("usage.media.videoUnrecorded");
}
