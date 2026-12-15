// Factory reset, the experimental settings' one destructive action: a red warning, a confirmation that depends on
// whether anyone is signed in, a progress screen while the data folder empties, then a restart.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2, RotateCw } from "lucide-react";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";

/** The word the server wants; a wrong one never reaches the wipe. */
const CONFIRMATION = "initialize-all-data";

/** The signed-in account's email, when this is its own page: a signed-out installation has nobody to re-confirm. */
async function signedInEmail(): Promise<string | null> {
  try {
    const state = await window.ogb?.cloudAccount?.state?.();
    return state?.status === "connected" && state.account?.email ? state.account.email : null;
  } catch {
    return null;
  }
}

/** The desktop main process kept the reset pending after stopping its server (cleanup failed): the next launch
 * finishes it from the durable marker, so the person needs a way to restart right from the error state. */
class ResetNeedsRestartError extends Error {}

/** Erases this computer's data. The desktop shell does it in its main process: the server child must exit (releasing
 * its SQLite handles on Windows) before the folder can go, and a failed cleanup comes back as an error to show. A
 * standalone server or browser keeps using the server route, which now refuses as well when files stay behind. */
async function eraseAllData(): Promise<void> {
  const factoryReset = window.ogb?.factoryReset;
  if (typeof factoryReset === "function") {
    const result = await factoryReset(CONFIRMATION);
    if (!result?.ok) {
      const message = result?.error || t("reset.failed");
      throw result?.pending ? new ResetNeedsRestartError(message) : new Error(message);
    }
    return;
  }
  await api("/api/data/reset", {
    method: "POST",
    body: JSON.stringify({ confirmation: CONFIRMATION }),
    timeoutMs: 60_000,
  });
}

async function restartApp(): Promise<void> {
  try {
    const relaunched = await window.ogb?.relaunch?.();
    if (relaunched) return;
  } catch {
    // Fall through to a page reload: the server is already empty either way.
  }
  window.location.reload();
}

function FocusTrap({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[data-reset-initial-focus]")?.focus();
  }, []);
  return <div ref={ref}>{children}</div>;
}

function ResetDialog({
  email,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  email: string | null;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [ack, setAck] = useState(false);
  const needsEmail = email !== null;
  const emailOk = !needsEmail || typed.trim().toLowerCase() === email.trim().toLowerCase();
  const ready = emailOk && ack && !busy;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-6">
      <FocusTrap>
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="reset-all-title"
          aria-describedby="reset-all-body"
          data-reset-dialog
          className="w-full max-w-[460px] rounded-2xl border border-danger/40 bg-panel p-5 shadow-2xl"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 shrink-0 text-danger"><AlertTriangle size={20} /></span>
            <div className="min-w-0">
              <h2 id="reset-all-title" className="text-[16px] font-semibold text-danger">{t("reset.confirmTitle")}</h2>
              <p id="reset-all-body" className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">{t("reset.confirmBody")}</p>
            </div>
          </div>
          <ul className="mt-3 flex list-disc flex-col gap-1 pl-9 text-[12px] leading-relaxed text-ink-secondary">
            <li>{t("reset.erases.bots")}</li>
            <li>{t("reset.erases.keys")}</li>
            <li>{t("reset.keeps")}</li>
          </ul>
          {needsEmail && (
            <label className="mt-4 flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-ink">{t("reset.emailLabel")}</span>
              <input
                data-reset-email
                data-reset-initial-focus
                type="email"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                disabled={busy}
                onChange={(event) => setTyped(event.target.value)}
                placeholder={email ?? ""}
                className="h-9 w-full min-w-0 rounded-lg border border-hairline/60 bg-inset px-3 text-[13px] text-ink placeholder:text-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus/60"
              />
              <span className="text-[12px] leading-4 text-ink-tertiary">{t("reset.emailHint", { email: email ?? "" })}</span>
            </label>
          )}
          <label className="mt-4 flex items-start gap-2 text-[13px] leading-5 text-ink">
            <input
              data-reset-ack
              data-reset-initial-focus={needsEmail ? undefined : ""}
              type="checkbox"
              checked={ack}
              disabled={busy}
              onChange={(event) => setAck(event.target.checked)}
              className="mt-0.5 size-4 shrink-0"
            />
            <span>{t("reset.ack")}</span>
          </label>
          {error ? <p role="alert" className="mt-3 text-[12px] leading-5 text-danger">{error}</p> : null}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onCancel} disabled={busy} className="rounded-xl px-4 py-2 text-[13px] text-ink-secondary hover:bg-raised hover:text-ink">
              {t("common.cancel")}
            </button>
            <button
              type="button"
              data-reset-confirm
              onClick={onConfirm}
              disabled={!ready}
              className={cn(
                "rounded-xl bg-danger px-4 py-2 text-[13px] font-medium text-white hover:brightness-110",
                !ready && "cursor-not-allowed opacity-45 hover:brightness-100",
              )}
            >
              {t("reset.confirm")}
            </button>
          </div>
        </div>
      </FocusTrap>
    </div>,
    document.body,
  );
}

function ProgressScreen({ step, restarting, onRestart }: { step: number; restarting: boolean; onRestart: () => void }) {
  const steps = [t("reset.progress.step1"), t("reset.progress.step2"), t("reset.progress.step3")];
  const done = restarting || step >= steps.length;
  return createPortal(
    <div data-reset-progress className="fixed inset-0 z-[80] flex items-center justify-center bg-app/95 p-6 backdrop-blur-sm">
      <div className="w-full max-w-[440px] rounded-2xl border border-hairline/50 bg-panel p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-danger/10 text-danger">
            {done ? <RotateCw size={18} /> : <Loader2 size={18} className="animate-spin" />}
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-ink">{done ? t("reset.doneTitle") : t("reset.progressTitle")}</h2>
            <p className="mt-0.5 text-[12px] leading-5 text-ink-secondary">{done ? t("reset.doneBody") : t("reset.progressBody")}</p>
          </div>
        </div>
        <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-ink/10">
          <div
            className="h-full rounded-full bg-danger transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: done ? "100%" : `${Math.min(90, 18 + step * 24)}%` }}
          />
        </div>
        <ol className="mt-4 flex flex-col gap-2">
          {steps.map((label, index) => (
            <li key={label} className="flex items-center gap-2 text-[12px] leading-5">
              <span className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-full border text-[10px]",
                done || index < step ? "border-success/40 bg-success/15 text-success" : index === step ? "border-danger/50 text-danger" : "border-hairline/60 text-ink-tertiary",
              )}>{index + 1}</span>
              <span className={cn(index <= step || done ? "text-ink-secondary" : "text-ink-tertiary")}>{label}</span>
            </li>
          ))}
        </ol>
        {done && (
          <button type="button" data-reset-restart onClick={onRestart} className="mt-5 w-full rounded-xl bg-ink px-4 py-2 text-[13px] font-medium text-app hover:bg-ink/85">
            {t("reset.restart")}
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function ResetAllDataCard() {
  const [phase, setPhase] = useState<"idle" | "confirm" | "running">("idle");
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [step, setStep] = useState(0);
  const [restarting, setRestarting] = useState(false);
  const [needsRestart, setNeedsRestart] = useState(false);
  const timer = useRef<number | null>(null);

  const stopTimer = () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stopTimer, []);

  const open = async () => {
    setError("");
    setNeedsRestart(false);
    const address = await signedInEmail();
    setEmail(address);
    setPhase("confirm");
  };

  const run = async () => {
    setPhase("running");
    setError("");
    setNeedsRestart(false);
    setStep(0);
    setRestarting(false);
    timer.current = window.setInterval(() => setStep((current) => Math.min(2, current + 1)), 1200);
    try {
      await eraseAllData();
      stopTimer();
      setStep(3);
      setRestarting(true);
      window.setTimeout(() => void restartApp(), 1_500);
    } catch (cause) {
      stopTimer();
      setPhase("idle");
      setStep(0);
      setError(cause instanceof Error ? cause.message : t("reset.failed"));
      setNeedsRestart(cause instanceof ResetNeedsRestartError);
    }
  };

  if (phase === "running") {
    return <ProgressScreen step={step} restarting={restarting} onRestart={() => void restartApp()} />;
  }

  return (
    <>
      <div data-reset-card className="mt-4 rounded-xl border border-danger/30 bg-danger/[0.04] p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[14px] font-medium text-danger">{t("reset.title")}</div>
            <div className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{t("reset.detail")}</div>
          </div>
          <button type="button" data-reset-open onClick={() => void open()} className="ui-button shrink-0 text-danger">
            {t("reset.action")}
          </button>
        </div>
        {error ? <p role="alert" className="mt-2 text-[12px] leading-5 text-danger">{error}</p> : null}
        {needsRestart ? (
          <button type="button" data-reset-recover onClick={() => void restartApp()} className="ui-button mt-2 text-danger">
            {t("reset.restart")}
          </button>
        ) : null}
      </div>
      {phase === "confirm" ? (
        <ResetDialog
          email={email}
          busy={false}
          error=""
          onCancel={() => setPhase("idle")}
          onConfirm={() => void run()}
        />
      ) : null}
    </>
  );
}
