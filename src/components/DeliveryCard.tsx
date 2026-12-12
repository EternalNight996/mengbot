import type { ThreadDelivery } from "@/state/delivery";
import { t } from "@/lib/i18n";

/** What a work item delivered when its turn ran out of budget: done, left, how to verify, next. Deliberately plain —
 * four short lists and a dismiss, no summary prose (the bot's own answer is already in the transcript). */
export function DeliveryCard({ delivery, onDismiss }: { delivery: ThreadDelivery; onDismiss: () => void }) {
  const { report } = delivery;
  const sections = [
    { key: "done", label: t("chat.delivery.doneLabel"), items: report.done },
    { key: "left", label: t("chat.delivery.leftLabel"), items: report.left },
    { key: "verify", label: t("chat.delivery.verifyLabel"), items: report.verify },
    { key: "next", label: t("chat.delivery.nextLabel"), items: report.next },
  ].filter((section) => section.items.length > 0);
  if (!sections.length) return null;
  return (
    <div data-delivery-card className="rounded-xl border border-hairline/40 bg-raised/60 p-3 text-[13px] leading-relaxed">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium text-ink">{t(report.left.length ? "chat.delivery.partial" : "chat.delivery.done")}</p>
        <button type="button" className="shrink-0 text-[12px] text-ink-secondary underline underline-offset-2 hover:text-ink" onClick={onDismiss}>
          {t("chat.error.dismiss")}
        </button>
      </div>
      {sections.map((section) => (
        <div key={section.key} data-delivery-section={section.key} className="mt-2">
          <p className="text-[12px] text-ink-secondary">{section.label}</p>
          <ul className="mt-0.5 list-disc ps-4 text-ink">
            {section.items.map((item, index) => <li key={index}>{item}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}
