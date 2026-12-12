import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Check, Info, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { dismissToast, subscribeToasts, toastItems, type ToastItem } from "@/lib/toast";

/** The countdown under the words: the bar runs out as the message's time does, and the number says how long is left. */
function Countdown({ ms, tone }: { ms: number; tone: ToastItem["tone"] }) {
  const [left, setLeft] = useState(ms);
  const [drained, setDrained] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrained(true));
    const tick = window.setInterval(() => setLeft((value) => Math.max(0, value - 100)), 100);
    return () => { cancelAnimationFrame(id); window.clearInterval(tick); };
  }, []);
  return <div className="mt-2.5 flex items-center gap-2">
    <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-ink/10">
      <div
        data-toast-countdown
        className={cn("h-full rounded-full ease-linear", tone === "ok" ? "bg-success" : "bg-accent")}
        style={{ width: drained ? "0%" : "100%", transitionProperty: "width", transitionDuration: `${ms}ms` }}
      />
    </div>
    <span className="w-5 shrink-0 text-end text-[11px] tabular-nums text-ink-tertiary">{Math.ceil(left / 1000)}s</span>
  </div>;
}

/** Where showToast's messages appear: a box in the middle of the window, gone after its countdown. */
export function ToastHost() {
  const items = useSyncExternalStore(subscribeToasts, toastItems, () => []);
  if (items.length === 0) return null;
  const item = items[0];
  return createPortal(
    <div aria-live="polite" data-toast-host className="pointer-events-none fixed inset-0 z-[95] flex items-center justify-center p-4">
      <div
        role="status"
        data-toast={item.tone}
        className={cn(
          "pointer-events-auto w-[min(400px,calc(100vw-2rem))] rounded-2xl border bg-panel p-4 text-[13px] leading-5 text-ink shadow-2xl shadow-black/25",
          item.tone === "ok" ? "border-success/35" : "border-hairline/50",
        )}
      >
        <div className="flex items-start gap-3">
          <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full", item.tone === "ok" ? "bg-success/15 text-success" : "bg-accent/15 text-accent-text")}>
            {item.tone === "ok" ? <Check size={13} aria-hidden="true" /> : <Info size={13} aria-hidden="true" />}
          </span>
          <p className="min-w-0 flex-1 break-words text-[14px] font-medium">{item.text}</p>
          <button type="button" onClick={() => dismissToast(item.id)} aria-label={t("common.close")} className="shrink-0 rounded-md p-0.5 text-ink-tertiary hover:bg-raised hover:text-ink">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        <Countdown key={item.id} ms={item.ms} tone={item.tone} />
      </div>
    </div>,
    document.body,
  );
}
