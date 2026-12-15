// Identity of the person's MengBot account (apikey.mengbot.com.cn) as the renderer already receives it from main.
// This is intentionally separate from useMengBotAccount: the bottom account entry and native rail sheet only follow the
// non-secret state main publishes (status/email, plus a sign-out warning), never a token, and never start a refresh.
import { useEffect, useState } from "react";
import type { MengBotAccountSnapshot } from "./use-mengbot-account";

/** The non-secret identity of a connected MengBot API account. Cloud device accounts are a separate bridge. */
export interface MengBotApiIdentity {
  email: string | null;
}

export interface MengBotIdentityState {
  /** The preload exposes the MengBot account bridge in this window. */
  available: boolean;
  /** The bridge has answered (or there is no bridge); false only while the first state() read is in flight. */
  loaded: boolean;
  /** True only after state() resolved or onState pushed a snapshot; a refused/failed read is not mistaken for signed-out. */
  confirmed: boolean;
  /** Present only for a connected API account. Signed-out, waiting, expired and failed states are null. */
  identity: MengBotApiIdentity | null;
}

/**
 * Follows `mengbotAccount.state/onState` without exposing a token. Without a bridge it is immediately loaded and has no
 * identity, so callers keep their existing Cloud-only or browser presentation.
 */
export function useMengBotIdentityState(): MengBotIdentityState {
  const bridge = typeof window !== "undefined" ? window.ogb?.mengbotAccount : undefined;
  const [snapshot, setSnapshot] = useState<MengBotAccountSnapshot | null>(null);
  const [loaded, setLoaded] = useState(() => !bridge);
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    if (!bridge) { setLoaded(true); return; }
    let alive = true;
    let pushed = false;
    setLoaded(false);
    setConfirmed(false);
    const apply = (next: MengBotAccountSnapshot | null | undefined) => {
      if (!alive || !next || typeof next !== "object") return;
      setSnapshot(next);
      setLoaded(true);
      setConfirmed(true);
    };
    let off: (() => void) | undefined;
    try {
      off = bridge.onState?.((next) => {
        if (!next || typeof next !== "object") return;
        pushed = true;
        apply(next);
      });
    } catch {
      // An older bridge without a working subscription still gets one state() read below.
    }
    try {
      void Promise.resolve(bridge.state?.()).then((next) => {
        if (!pushed && alive) {
          if (next && typeof next === "object") { setSnapshot(next); setConfirmed(true); }
          setLoaded(true);
        }
      }).catch(() => { if (!pushed && alive) setLoaded(true); });
    } catch {
      // A bridge that refuses the read is treated like a disconnected one, never like a fake signed-in account.
      if (!pushed) setLoaded(true);
    }
    return () => {
      alive = false;
      try { if (typeof off === "function") off(); } catch {}
    };
  }, [bridge]);
  const identity = bridge && snapshot?.status === "connected"
    ? { email: typeof snapshot.email === "string" && snapshot.email.trim() ? snapshot.email.trim() : null }
    : null;
  return { available: Boolean(bridge), loaded: bridge ? loaded : true, confirmed: Boolean(bridge) && confirmed, identity };
}

/** Identity-only view for the account summary cards; null unless main reports a connected API account. */
export function useMengBotApiIdentity(): MengBotApiIdentity | null {
  return useMengBotIdentityState().identity;
}
