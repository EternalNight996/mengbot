import { useEffect, useMemo, useState } from "react";
import { AtSign, Check, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { MentionPeer, MentionPerson } from "@/lib/mentions";
import { mentionEntries, type MentionScanRow } from "./mentions-jump";

/** 把时间戳压成「刚刚 / 5 分钟前 / 14:20 / 昨天」。 */
function shortTime(at: number | undefined): string {
  if (!at) return "";
  const now = Date.now();
  const diff = now - at;
  if (diff < 60_000) return t("mobile.mentions.justNow");
  if (diff < 3_600_000) return t("mobile.mentions.minutesAgo", { count: Math.floor(diff / 60_000) });
  const date = new Date(at);
  const sameDay = new Date(now).toDateString() === date.toDateString();
  const clock = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return sameDay ? clock : t("mobile.mentions.yesterday", { time: clock });
}

/**
 * 群聊里的「@我」入口：按钮显示未读 @ 数，点开是清单，点某条滚过去并闪一下。
 * 只在手机端出现（md:hidden），桌面有侧栏和通知，不需要它。
 */
export function MentionsJump({
  messages,
  peers,
  person,
  className,
}: {
  messages: readonly MentionScanRow[];
  peers: readonly MentionPeer[];
  person?: MentionPerson;
  className?: string;
}) {
  const entries = useMemo(() => mentionEntries(messages, peers, person), [messages, peers, person]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (entries.length === 0) return null;

  const jumpTo = (id: string) => {
    setOpen(false);
    const row = document.querySelector<HTMLElement>(`[data-message-id="${id.replace(/"/g, '\\"')}"]`);
    if (!row) return;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.setAttribute("data-mention-flash", "");
    window.setTimeout(() => row.removeAttribute("data-mention-flash"), 1400);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={t("mobile.mentions.aria", { count: entries.length })}
        aria-expanded={open}
        title={t("mobile.mentions.aria", { count: entries.length })}
        className={cn(
          "pointer-events-auto fixed right-3 z-30 flex h-10 items-center gap-1 rounded-full",
          "border border-accent/40 bg-panel/95 px-3 text-[12.5px] font-medium text-accent shadow-lg backdrop-blur",
          "bottom-[calc(env(safe-area-inset-bottom)+7.5rem)] md:hidden",
          className,
        )}
      >
        <AtSign size={14} aria-hidden="true" />
        {entries.length}
      </button>

      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" aria-label={t("mobile.mentions.close")} className="absolute inset-0 bg-black/45" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-2 bottom-[calc(env(safe-area-inset-bottom)+1rem)] overflow-hidden rounded-2xl border border-hairline/50 bg-menu shadow-2xl">
            <div className="flex items-center gap-2 border-b border-hairline/40 px-3 py-2.5">
              <AtSign size={14} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="text-[13px] font-medium text-ink">{t("mobile.mentions.title")}</span>
              <span className="text-[12px] text-ink-secondary">· {entries.length}</span>
              <button type="button" onClick={() => setOpen(false)} aria-label={t("mobile.mentions.close")} className="ml-auto rounded-md p-1 text-ink-secondary hover:bg-raised hover:text-ink">
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <ul className="max-h-[46vh] overflow-y-auto p-1">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => jumpTo(entry.id)}
                    className="flex w-full min-w-0 items-baseline gap-2 rounded-lg px-2 py-2 text-left hover:bg-menu-hover"
                  >
                    <span className="shrink-0 text-[12px] font-medium text-accent">{entry.senderName}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-ink-secondary">{entry.summary}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-ink-tertiary">{shortTime(entry.at)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-1.5 border-t border-hairline/40 px-3 py-2 text-[11.5px] text-ink-tertiary">
              <Check size={12} aria-hidden="true" />{t("mobile.mentions.hint")}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
