// The person's MengBot account (apikey.mengbot.com.cn) as the renderer sees it: only the state main publishes (email,
// plan, dreamcoin, models and the short user code while a device grant waits), never a token. Shared by the Settings
// card and the welcome's MengBot aggregate step so both drive the same bridge the same way.
import { useCallback, useEffect, useRef, useState } from "react";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

export type MengBotAccountBridge = NonNullable<NonNullable<Window["ogb"]>["mengbotAccount"]>;
export type MengBotAccountSnapshot = NonNullable<Awaited<ReturnType<MengBotAccountBridge["state"]>>>;
export type MengBotAccountAction = "connect" | "cancel" | "refresh" | "signOut";
/** The non-secret part of GET /api/config the screens may fall back to while the bridge is starting up. */
export interface MengBotConfigAccount {
  connected?: boolean;
  email?: string;
  defaultModel?: string | null;
}

function expiryLabel(expiresAt: string | undefined, now: number): string | null {
  if (!expiresAt) return null;
  const at = Date.parse(expiresAt);
  if (!Number.isFinite(at)) return null;
  const minutes = Math.max(0, Math.ceil((at - now) / 60_000));
  return t("mengbotAccount.expires", { minutes });
}

/**
 * Drives `window.ogb.mengbotAccount`: subscribes to main's published state, loads the current snapshot, and wraps
 * connect / cancel / refresh / signOut with busy tracking so a second click cannot start a second flow. Each action is
 * locked on its own: cancelling an approval stays possible while the connect call that started it is still pending.
 * Nothing is called automatically except the read-only state() and the throttled balance refresh for a connected
 * account (as the Settings card always did). After unmount no promise may update React state, and the state
 * subscription and expiry timer are released.
 */
export function useMengBotAccount(bridge: MengBotAccountBridge | undefined, configAccount?: MengBotConfigAccount) {
  const [state, setState] = useState<MengBotAccountSnapshot | null>(null);
  const [loaded, setLoaded] = useState(() => !bridge);
  const [pending, setPending] = useState<Record<MengBotAccountAction, boolean>>({ connect: false, cancel: false, refresh: false, signOut: false });
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const mounted = useRef(true);
  const inflight = useRef<Record<MengBotAccountAction, boolean>>({ connect: false, cancel: false, refresh: false, signOut: false });

  const apply = useCallback((next: MengBotAccountSnapshot | null | undefined) => {
    if (!mounted.current || !next) return;
    setState(next);
    setLoaded(true);
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (!bridge) {
      setLoaded(true);
      return;
    }
    let off: (() => void) | undefined;
    try {
      off = bridge.onState(apply);
    } catch {
      // A bridge without a working subscription still gets one attempt at state().
    }
    void bridge.state().then((next) => {
      if (!mounted.current) return;
      apply(next);
      setLoaded(true);
      // A saved token is proven again on open; main throttles this, so seeing the card twice is not two calls.
      if (next?.status === "connected" && typeof bridge.refresh === "function") {
        void bridge.refresh().then(apply).catch(() => {});
      }
    }).catch(() => {
      if (mounted.current) setLoaded(true);
    });
    return () => {
      mounted.current = false;
      off?.();
    };
  }, [apply, bridge]);

  useEffect(() => {
    if (state?.status !== "waiting") return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [state?.status]);

  const call = useCallback((what: MengBotAccountAction) => {
    if (!bridge) return;
    const active = inflight.current;
    if (active[what]) return;
    if (what === "connect" && (active.signOut || active.cancel)) return;
    if (what === "cancel" && (active.cancel || active.signOut)) return;
    if ((what === "refresh" || what === "signOut") && (active.connect || active.cancel || active.refresh || active.signOut)) return;
    active[what] = true;
    setPending((current) => ({ ...current, [what]: true }));
    setError(null);
    let action: Promise<MengBotAccountSnapshot>;
    try {
      action = what === "signOut" ? bridge.signOut() : what === "cancel" ? bridge.cancel() : what === "refresh" ? bridge.refresh() : bridge.connect();
    } catch (reason) {
      active[what] = false;
      if (mounted.current) {
        setPending((current) => ({ ...current, [what]: false }));
        setError(reason instanceof Error ? reason.message : String(reason));
      }
      return;
    }
    void action.then(apply).catch((reason: unknown) => {
      if (!mounted.current) return;
      setError(reason instanceof Error ? reason.message : String(reason));
    }).finally(() => {
      active[what] = false;
      if (!mounted.current) return;
      setPending((current) => current[what] ? { ...current, [what]: false } : current);
    });
  }, [apply, bridge]);

  const { state: copyState, copy: copyCode } = useCopyFeedback(state?.userCode ?? "");
  // Cancelling wins the spinner: it is the latest action while an aborted connect settles.
  const busy: MengBotAccountAction | null = pending.cancel ? "cancel" : pending.connect ? "connect" : pending.refresh ? "refresh" : pending.signOut ? "signOut" : null;

  return {
    bridge,
    state,
    loaded,
    pending,
    busy,
    error,
    copied: copyState === "copied",
    copyCode,
    call,
    status: state?.status ?? null,
    email: state?.email ?? configAccount?.email ?? null,
    dreamcoin: state?.dreamcoin,
    models: state?.models?.length ?? 0,
    expiry: expiryLabel(state?.expiresAt, now),
  };
}
