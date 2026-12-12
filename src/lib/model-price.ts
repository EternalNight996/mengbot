// How a model row says what it costs: RMB per million tokens, rounded to something a person can read at a glance.
// The figures come from the server's price view; nothing here converts or books money.
import type { ModelPriceView } from "../../shared/model-price";
import { t } from "./i18n";

/** ¥0.86, ¥8.55, ¥72, ¥216: two decimals below 10, one below 100, whole above it. */
export function formatCnyPerMillion(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value === 0) return "0";
  if (value < 0.005) return "<0.01";
  const rounded = Math.round(value * 100) / 100;
  if (rounded >= 100) return String(Math.round(rounded));
  if (rounded >= 10) return String(Math.round(rounded * 10) / 10);
  return rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function modelPriceText(price: ModelPriceView | undefined): string | undefined {
  if (!price) return undefined;
  if (price.free === "tier") return t("model.price.freeTier");
  if (price.free === "listed-zero") return t("model.price.listedZero");
  const base = t("model.price.perMillion", {
    input: formatCnyPerMillion(price.inputPerMillion),
    output: formatCnyPerMillion(price.outputPerMillion),
  });
  // 有空闲价就一并说清楚，免得账单比价目表低时读到两个互相矛盾的数。
  return price.offPeak
    ? `${base} · ${t("model.price.offPeak", {
        input: formatCnyPerMillion(price.offPeak.inputPerMillion),
        output: formatCnyPerMillion(price.offPeak.outputPerMillion),
      })}`
    : base;
}

export function modelPriceTooltip(price: ModelPriceView | undefined): string | undefined {
  if (!price) return undefined;
  const source = price.source === "list" ? t("model.price.source.list") : t("model.price.source.catalog");
  const base = t("model.price.tooltip", { source, date: price.asOf });
  const notes = [
    ...(price.offPeak ? [t("model.price.offPeakNote")] : []),
    ...(price.free === "listed-zero" ? [t("model.price.zeroNote")] : []),
  ];
  return notes.length ? `${base} ${notes.join(" ")}` : base;
}
