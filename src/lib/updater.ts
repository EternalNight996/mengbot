import { useCallback, useEffect, useState } from "react";
import type { UpdaterState } from "@/types/ogb";
import { t } from "./i18n";

export type { UpdaterState };

/** How long a click may wait for the app to answer before the row says so instead of spinning forever. */
export const CHECK_TIMEOUT_MS = 45_000;

export function useUpdaterState(): UpdaterState | null {
  const [state, setState] = useState<UpdaterState | null>(null);
  useEffect(() => window.ogb?.updater?.onState(setState), []);
  return window.ogb?.updater ? state : null;
}

/** The row's phase for the app's own updater: what it is doing, or — once it is idle again — how the last check ended. */
export type UpdateCheckPhase = UpdaterState["status"] | "up-to-date";

/** What the app has confirmed about its own update state, as the person saw it happen:
 * - "none": nothing checked yet in this window (an idle app says nothing about releases);
 * - "checking": a check is running;
 * - "up-to-date": a check finished and found nothing newer;
 * - "error": the last check failed. */
export type LastCheck = "none" | "checking" | "up-to-date" | "error";

/** A check the app has answered with idle found no newer release; one still waiting reads as checking, so the row never
 * keeps an old "up to date" or an old failure while a new answer is on its way. */
export function updateCheckPhase(state: UpdaterState | null, last: LastCheck, waiting = false): UpdateCheckPhase {
  if (waiting) return "checking";
  const status = state?.status ?? "idle";
  if (status !== "idle") return status;
  return last === "up-to-date" ? "up-to-date" : last === "error" ? "error" : "idle";
}

export interface UpdateCheck {
  state: UpdaterState;
  phase: UpdateCheckPhase;
  /** A check has finished in this window, so "up to date" (or the last failure) is something the app said, not a guess. */
  checked: boolean;
  /** The version a check found, when it found one. */
  version?: string;
  /** Why the last check failed, in the app's words or the timeout's. */
  failure?: string;
  /** False when only quitting and reopening the app can recover (native work may still be running). */
  canRetry: boolean;
  /** A check, download or install is under way. */
  busy: boolean;
  /** A click the app has not answered yet: the row shows it working at once, without waiting for a push. */
  waiting: boolean;
  check(): void;
  install(): void;
}

/**
 * One update state machine for every row that offers "Check for updates": the Settings row and the sidebar entry must say
 * the same thing at the same time. A click reads as "checking" at once (no dead click), a finished check leaves a result
 * that stays until the next one, and a failure keeps a retry.
 *
 * The state is passed in (from useUpdaterState) rather than read here, so the row says what the caller's bridge reports.
 */
export function useUpdateCheck(state: UpdaterState | null): UpdateCheck | null {
  const updater = window.ogb?.updater;
  const [last, setLast] = useState<LastCheck>("none");
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState("");
  const status = state?.status ?? "idle";

  useEffect(() => {
    if (!updater) return;
    if (status === "checking") {
      setWaiting(false);
      setMessage("");
      setLast("checking");
      return;
    }
    if (status === "idle") {
      setWaiting(false);
      // Idle is also how a finished check reports that nothing newer exists.
      setLast((current) => (current === "checking" ? "up-to-date" : current));
      return;
    }
    if (status === "error") {
      setWaiting(false);
      setLast("error");
      return;
    }
    setWaiting(false);
  }, [status, updater]);

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      setWaiting(false);
      setLast("error");
      setMessage(t("settings.updates.checkTimeout"));
    }, CHECK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const check = useCallback(() => {
    if (!updater?.check) return;
    setMessage("");
    setLast("checking");
    setWaiting(true);
    // Failures arrive through the state stream; a rejected promise alone must not leave the row spinning.
    void Promise.resolve(updater.check()).catch(() => {});
  }, [updater]);

  const install = useCallback(() => {
    void Promise.resolve(updater?.install?.()).catch(() => {});
  }, [updater]);

  if (!updater || !state) return null;
  const phase = updateCheckPhase(state, last, waiting);
  const failure = phase === "error"
    ? state.message?.trim() || message || t("settings.updates.unknownError")
    : undefined;
  return {
    state,
    phase,
    checked: last !== "none",
    ...(state.version ? { version: state.version } : {}),
    ...(failure ? { failure } : {}),
    canRetry: state.retryable !== false,
    busy: phase === "checking" || phase === "downloading" || phase === "preparing" || phase === "installing",
    waiting,
    check,
    install,
  };
}
