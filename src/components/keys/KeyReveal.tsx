import { useEffect, useId, useRef, useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import { keyRevealGate, revealSavedKey, type RevealGate } from "@/lib/key-reveal";
import { t } from "@/lib/i18n";
import { errorText } from "./key-save";

/** How long a shown key stays on screen before it hides itself again. */
export const REVEAL_VISIBLE_MS = 15_000;

type Gate = RevealGate | "server-side";

/** What the panel says when the key cannot be shown, phrased for the reason. */
export function revealGateNote(gate: Gate): string {
  switch (gate) {
    case "need-sign-in": return t("keys.reveal.needSignIn");
    case "unsupported": return t("keys.reveal.unsupported");
    case "server-side": return t("keys.reveal.serverSide");
    default: return t("keys.reveal.lead");
  }
}

const BUTTON = "flex size-7 shrink-0 items-center justify-center rounded-md text-ink-tertiary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60";
const FIELD = "w-full rounded-lg border border-hairline bg-inset px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent/60";

/**
 * The eye beside a saved key. A key saved only on this computer can be shown again, but only to the person who owns the
 * Cloud account, and only for a few seconds; a key the server keeps is write-only by design and says so.
 */
export function KeyReveal({ slot, onReveal }: { slot?: string; onReveal: (value: string | null) => void }) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const [open, setOpen] = useState(false);
  const [gate, setGate] = useState<Gate>("server-side");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (!open) return;
    if (gate === "ready") inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, gate]);

  const hide = () => {
    window.clearTimeout(timer.current);
    setShown(false);
    onReveal(null);
  };

  const close = () => {
    setOpen(false);
    setPassword("");
    setProblem(null);
    setBusy(false);
  };

  const ask = async () => {
    setProblem(null);
    setPassword("");
    // Ask what this window can do before opening, so the panel never flashes the wrong reason.
    setGate(slot ? await keyRevealGate() : "server-side");
    setOpen(true);
  };

  const show = async () => {
    if (busy || !password || !slot) return;
    setBusy(true);
    setProblem(null);
    try {
      const value = await revealSavedKey(slot, password);
      onReveal(value);
      setShown(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(hide, REVEAL_VISIBLE_MS);
      close();
    } catch (cause) {
      setProblem(errorText(cause));
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        data-key-reveal
        aria-label={shown ? t("keys.row.hideKey") : t("keys.row.showKey")}
        aria-pressed={shown}
        title={shown ? t("keys.row.hideKey") : t("keys.row.showKey")}
        onClick={() => (shown ? hide() : void ask())}
        className={BUTTON}
      >
        {shown ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6" onMouseDown={(event) => event.target === event.currentTarget && close()}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            data-key-reveal-dialog={gate}
            className="flex w-full max-w-[360px] flex-col gap-3 rounded-2xl border border-hairline/50 bg-panel p-5 text-left shadow-2xl"
          >
            <h2 id={titleId} className="text-[15px] font-semibold text-ink">{t("keys.reveal.title")}</h2>
            <p role="status" data-key-reveal-note className="text-[12px] leading-4 text-ink-secondary">{revealGateNote(gate)}</p>
            {gate === "ready" ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void show();
                }}
              >
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-ink-secondary">{t("keys.reveal.password")}</span>
                  <input
                    ref={inputRef}
                    data-key-reveal-password
                    type="password"
                    value={password}
                    autoComplete="current-password"
                    spellCheck={false}
                    onChange={(event) => { setPassword(event.target.value); setProblem(null); }}
                    className={FIELD}
                  />
                </label>
                {problem && <p role="alert" data-key-reveal-error className="text-[12px] leading-4 text-danger">{problem}</p>}
                <div className="flex items-center justify-end gap-2">
                  <button type="button" data-key-reveal-cancel className="ui-button" onClick={close}>{t("common.cancel")}</button>
                  <button type="submit" data-key-reveal-show className="ui-button ui-button-primary" disabled={!password || busy}>
                    {busy && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
                    {t("keys.reveal.show")}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex justify-end">
                <button type="button" data-key-reveal-close className="ui-button" onClick={close}>{t("keys.reveal.close")}</button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
