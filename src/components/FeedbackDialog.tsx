import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ClipboardCopy, Mail, X } from "lucide-react";

import {
  APP_CONTACT_EMAIL,
  FEEDBACK_SUBJECT,
  FEEDBACK_URL,
  WEBMAIL_URL,
  feedbackBody,
  feedbackDraftText,
  openEmailDraft,
  openExternalLink,
} from "@/lib/app-links";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

export type FeedbackAttempt = "trying" | "opened" | "failed";
type CopyState = "idle" | "copied" | "failed";

/** What the panel says after asking the mail app. "opened" is only a best effort: Windows hands a mailto: link to
 * whichever program owns the association, and a browser cannot compose a draft, so the person may see nothing. */
export function feedbackAttemptNote(status: FeedbackAttempt): string {
  if (status === "trying") return t("feedback.opening");
  return t(status === "opened" ? "feedback.opened" : "feedback.failed", { email: APP_CONTACT_EMAIL });
}

const ROW = "flex items-start gap-3 py-1 text-[13px]";
const LABEL = "w-14 shrink-0 text-ink-secondary";
const VALUE = "min-w-0 flex-1 select-all break-words font-mono text-[12px] leading-[18px] text-ink";
const BUTTON = "ui-button min-h-8 gap-1.5 px-2.5 py-1 text-[12px]";

/**
 * Send Feedback: asks the system's mail app for a draft with the build the person is on. A computer with no mail app
 * (or one whose mailto: association is a browser) cannot be helped by shell.openExternal alone, so the panel also
 * carries the whole draft, a copy button and the mailbox's web page instead of leaving a blank page behind.
 */
export function FeedbackDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<FeedbackAttempt>("trying");
  const [copied, setCopied] = useState<CopyState>("idle");
  const [attempt, setAttempt] = useState(0);
  const body = feedbackBody();

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // The click that opened this panel is the moment to ask for the draft; the clipboard and webmail ways stay either way.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setStatus("trying");
    void openEmailDraft(FEEDBACK_URL).then(
      () => { if (alive) setStatus("opened"); },
      () => { if (alive) setStatus("failed"); },
    );
    return () => { alive = false; };
  }, [open, attempt]);

  if (!open) return null;

  const copy = () => {
    setCopied("idle");
    void copyText(feedbackDraftText()).then((result) => setCopied(result === "copied" ? "copied" : "failed"));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-dialog-title"
        data-feedback-dialog={status}
        className="flex w-full max-w-[440px] flex-col gap-3 rounded-2xl border border-hairline/50 bg-panel p-5 text-left shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="feedback-dialog-title" className="text-[16px] font-semibold text-ink">{t("feedback.title")}</h2>
          <button ref={closeRef} type="button" data-feedback-close onClick={onClose} aria-label={t("feedback.close")} className="ui-icon-button">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <p className="text-[13px] leading-[18px] text-ink-secondary">{t("feedback.lead")}</p>
        <div className="rounded-xl bg-inset/60 px-3 py-1">
          <div className={ROW}>
            <span className={LABEL}>{t("feedback.to")}</span>
            <span data-feedback-to className={VALUE}>{APP_CONTACT_EMAIL}</span>
          </div>
          <div className={ROW}>
            <span className={LABEL}>{t("feedback.subject")}</span>
            <span data-feedback-subject className={VALUE}>{FEEDBACK_SUBJECT}</span>
          </div>
          <div className={ROW}>
            <span className={LABEL}>{t("feedback.bodyLabel")}</span>
            <pre data-feedback-body className="min-w-0 flex-1 select-all whitespace-pre-wrap break-words font-mono text-[12px] leading-[18px] text-ink">{body}</pre>
          </div>
        </div>
        <p role="status" data-feedback-status={status} className="text-[12px] leading-4 text-ink-secondary">
          {feedbackAttemptNote(status)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-feedback-retry className={BUTTON} onClick={() => setAttempt((current) => current + 1)}>
            <Mail size={14} aria-hidden="true" />{t("feedback.tryAgain")}
          </button>
          <button type="button" data-feedback-copy className={BUTTON} onClick={copy}>
            <ClipboardCopy size={14} aria-hidden="true" />{t("feedback.copy")}
          </button>
          <button type="button" data-feedback-webmail className={BUTTON} onClick={() => void openExternalLink(WEBMAIL_URL).catch(() => {})}>
            <ArrowUpRight size={14} aria-hidden="true" />{t("feedback.webmail")}
          </button>
        </div>
        {copied !== "idle" && (
          <p role="alert" data-feedback-copied={copied} className={copied === "copied" ? "text-[12px] text-success" : "text-[12px] text-danger"}>
            {t(copied === "copied" ? "feedback.copied" : "feedback.copyFailed")}
          </p>
        )}
      </div>
    </div>
  );
}
