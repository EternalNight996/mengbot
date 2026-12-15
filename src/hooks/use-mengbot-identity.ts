// Read-only identity of the person's connected MengBot API account (apikey.mengbot.com.cn).
// This is intentionally separate from useMengBotAccount: the bottom account entry and native rail sheet only need to
// reflect the state main already publishes. They never trigger refresh/sign-in, store anything, or change Cloud login.
import { useEffect, useState } from "react";
import type { MengBotAccountSnapshot } from "./use-mengbot-account";

/** The non-secret identity of a connected MengBot API account. Cloud device accounts are a separate bridge. */
export interface MengBotApiIdentity {
  email: string | null;
}

/**
 * Follows `mengbotAccount.state/onState` without exposing a token. Returns null without a bridge, before the account
 * is connected, or when the bridge cannot answer, so callers keep their existing Cloud-only presentation.
 */
export function useMengBotApiIdentity(): MengBotApiIdentity | null {
  const bridge = typeof window !== "undefined" ? window.ogb?.mengbotAccount : undefined;
  const [snapshot, setSnapshot] = useState<MengBotAccountSnapshot | null>(null);
  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    let pushed = false;
    const apply = (next: MengBotAccountSnapshot | null | undefined) => {
      if (alive && next && typeof next === "object") setSnapshot(next);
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
      void Promise.resolve(bridge.state?.()).then((next) => { if (!pushed) apply(next); }).catch(() => {});
    } catch {
      // A bridge that refuses the read is treated like an absent one: no identity, original UI.
    }
    return () => {
      alive = false;
      try { if (typeof off === "function") off(); } catch {}
    };
  }, [bridge]);
  if (!bridge || snapshot?.status !== "connected") return null;
  const email = typeof snapshot.email === "string" && snapshot.email.trim() ? snapshot.email.trim() : null;
  return { email };
}
