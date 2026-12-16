import { useEffect, useState } from "react";
import { BadgeCheck, Check, LogOut, Plus, UserRound, X } from "lucide-react";
import type { AccountsView, AccountSwitchResult, RailOpenResult } from "../../electron/cloud-account.mjs";
import { useMengBotApiIdentity, type MengBotApiIdentity } from "@/hooks/use-mengbot-identity";
import { signOutMengBotAccount, type UnifiedSignOutOutcome } from "@/lib/mengbot-signout";
import { cn } from "@/lib/cn";
import type { CloudSignInPhase } from "@/lib/cloud-plan";
import { t } from "@/lib/i18n";
import { showToast } from "@/lib/toast";
import { usePlaces } from "@/lib/places";
import { cloudAccountUrl } from "@/lib/cloud-endpoints";
import { CLOSE, Heading, PRIMARY, QUIET, SCREEN, SHEET } from "./cloud-buy/parts";
import { ConfirmDialog } from "./ConfirmDialog";
import { codeDigits, SignInScreen } from "./cloud-buy/SignInScreen";
import type { SidebarMenuItem } from "./SidebarPopoverMenu";
import { MengBotMascotAvatar } from "./MengBotMascot";

export interface AccountsAccess {
  /** This app's own page: who is signed in. Any other page has none. */
  view: AccountsView | null;
  /** Another page: main opens the sheet on the rail's page for it. */
  openSheet: (() => void) | null;
  /** No rail stands beside this page, so its ＋ can't be where another account is added. */
  noRail: boolean;
  signOut(id: string): void;
  add(email?: string): void;
}

/** What a click or sign-out that didn't go through says; null when it went through. */
export function switchNote(result: Pick<RailOpenResult | AccountSwitchResult, "outcome">): string | null {
  switch (result.outcome) {
    case "moving": return t("accounts.moving");
    case "gone": return t("accounts.gone");
    case "failed": return t("accounts.failed");
    default: return null;
  }
}

/** Why a unified sign-out did not finish, or null only when every requested grant confirmed signed-out. */
export function signOutProblem(outcome: UnifiedSignOutOutcome): string | null {
  if (outcome.api.attempted && !outcome.api.ok) return t("accounts.signOutFailed");
  if (outcome.cloud.attempted && !outcome.cloud.ok) {
    return outcome.cloud.result ? switchNote(outcome.cloud.result) ?? t("accounts.signOutFailed") : t("accounts.failed");
  }
  return null;
}

/** The one message after a confirmed sign-out; a best-effort server revocation warning is never hidden. */
export function signOutSuccessToast(outcome: UnifiedSignOutOutcome): string {
  return outcome.api.warning === "revoke_failed" ? t("mengbotAccount.revokeWarning") : t("accounts.signedOut");
}

/** Who is signed in on this device, on this app's own page; on any other page, only whether main offers the sheet. */
export function useAccounts(): AccountsAccess & {
  /** Whether this app page has read the Cloud account list once. Other pages have no list to read. */
  loaded: boolean;
  sheet: { email: string | null; note: string | null } | null;
  closeSheet(): void;
  /** A sign-out clicked, waiting for the person to say yes in the dialog the page renders. */
  pendingSignOut: { id: string; email: string } | null;
  confirmSignOut(): void;
  cancelSignOut(): void;
  /** Applies the view returned by accounts.signOut right away, before main's change event reaches this page. */
  syncView(view: AccountsView): void;
} {
  const bridge = window.ogb?.remoteClient?.active ? undefined : window.ogb?.accounts;
  const remote = window.ogb?.accountSheet;
  const own = window.ogb?.app?.ownPage === true && Boolean(bridge);
  const places = usePlaces();
  const [view, setView] = useState<AccountsView | null>(null);
  const [loaded, setLoaded] = useState(!own);
  const [offered, setOffered] = useState(false);
  const [sheet, setSheet] = useState<{ email: string | null; note: string | null } | null>(null);
  const [pendingSignOut, setPendingSignOut] = useState<{ id: string; email: string } | null>(null);
  useEffect(() => {
    if (!own) { setLoaded(true); return; }
    let alive = true;
    setLoaded(false);
    const read = () => { void bridge!.list().then((next) => { if (alive) { setView(next); setLoaded(true); } }).catch(() => { if (alive) setLoaded(true); }); };
    read();
    const off = bridge!.onChanged(read);
    return () => { alive = false; if (typeof off === "function") off(); };
  }, [own, bridge]);
  useEffect(() => {
    if (own || !remote) return;
    let alive = true;
    void remote.offered().then((yes) => { if (alive) setOffered(yes === true); }).catch(() => {});
    return () => { alive = false; };
  }, [own, remote]);
  const performSignOut = (id: string) => {
    void bridge?.signOut(id).then((result) => {
      // The AI MengBot account belongs to the person, not to this device: signing out of the account here must not
      // leave the previous email or an apikey grant behind in AI settings. Only the active account's sign-out does it,
      // so signing out a second account does not disconnect the one still in use.
      if (view?.active?.id === id) void window.ogb?.mengbotAccount?.signOut?.().catch(() => {});
      setView(result.view);
      const note = switchNote(result);
      if (note) setSheet({ email: null, note });
      else showToast(t("accounts.signedOut"));
    }).catch(() => setSheet({ email: null, note: t("accounts.failed") }));
  };
  return {
    view: own ? view : null,
    loaded: own ? loaded : true,
    openSheet: !own && offered && remote ? () => { void remote.open().catch(() => {}); } : null,
    noRail: !places.beside && !places.places.length,
    // Signing out asks first: the menu and the sheet only record the click, and the dialog the page renders decides.
    signOut: (id) => setPendingSignOut({ id, email: view?.active?.email ?? "" }),
    add: (email) => setSheet({ email: email ?? "", note: null }),
    sheet,
    closeSheet: () => setSheet(null),
    pendingSignOut,
    confirmSignOut: () => { const pending = pendingSignOut; setPendingSignOut(null); if (pending) performSignOut(pending.id); },
    cancelSignOut: () => setPendingSignOut(null),
    syncView: (next) => setView(next),
  };
}

/** The You menu's row for the MengBot Cloud page, on this app's own page: Sign in while nobody is signed in here, so whoever was
 * told to sign in finds the words. Any other page knows nothing of who is signed in. */
export function cloudRowLabel(view: AccountsView | null): string {
  return t(view && !view.active ? "accounts.signIn" : "settings.section.cloudAccount");
}

/** The connected MengBot account's identity row. A tap opens where its API authorization can be managed. */
export function mengbotAccountMenuItem(api: MengBotApiIdentity, onSelect: () => void): SidebarMenuItem {
  const email = api.email ?? t("mengbotAccount.title");
  return {
    key: "mengbot-account",
    heading: t("mengbotAccount.title"),
    label: email,
    ...(api.email ? { title: api.email } : {}),
    subtitle: t("mengbotAccount.connected"),
    // The account's own mark, not a generic check: this row is the MengBot account, and the row text says so. 18px
    // rather than the row's 16px icon box: at 16 the head lamp loses its bead, and the avatar may stand 1px proud of
    // the icon column without touching the label (the row has a 2px gap and no clipping).
    icon: <MengBotMascotAvatar size={18} />,
    onSelect,
  };
}

/** The You menu's Sign in row goes straight to the Cloud's sign-in in the browser, not Settings → Cloud: Settings only
 * held the link there. `begin` is the desktop bridge's device approval, which signs this computer in as it goes; without
 * a bridge, or when it cannot start, the account page still opens. */
export async function cloudSignIn({ begin, openExternal }: {
  begin?: () => Promise<unknown>;
  openExternal: (url: string) => Promise<unknown> | void;
}): Promise<void> {
  if (begin) {
    try {
      const state = await begin() as { status?: string } | undefined;
      // The bridge can answer "signed-out" instead of throwing when Cloud refuses the device
      // request; the browser then still opens so the click has an answer.
      if (state?.status === "connecting") return;
    } catch {
      // The bridge refused (offline, already connecting): the website can still take over.
    }
  }
  await openExternal(cloudAccountUrl());
}

/**
 * The You menu's account section: one MengBot account identity, optional Cloud multi-account controls, and Sign out.
 * With an API account the rows are one identity + Sign out; while Cloud is also active its current email is the primary
 * label and the API connection is only a secondary note. Without an API account, Cloud's original rows are unchanged.
 * `onSignOutMengbot` is the unified sign-out (both grants); without it the old Cloud-only callback is used.
 */
export function accountMenuItems({ view, openSheet, noRail, signOut, add, mengbot = null, onMengbot, onSignOutMengbot }: AccountsAccess & {
  mengbot?: MengBotApiIdentity | null;
  onMengbot?: () => void;
  onSignOutMengbot?: () => void;
}): SidebarMenuItem[] {
  if (openSheet) return [{ key: "accounts-sheet", label: t("accounts.manage"), icon: <UserRound size={18} />, onSelect: openSheet }];
  const active = view?.active;
  const api = mengbot ? mengbotAccountMenuItem(mengbot, onMengbot ?? (() => {})) : null;
  const logout: SidebarMenuItem = {
    key: "accounts-sign-out",
    label: t("accounts.signOut"),
    icon: <LogOut size={18} />,
    onSelect: () => { if (onSignOutMengbot) onSignOutMengbot(); else if (active) signOut(active.id); },
  };
  if (!active) return api ? [api, logout] : [];
  return [
    { key: "accounts-active", heading: api ? t("mengbotAccount.title") : t("accounts.heading"), label: active.email, title: active.email, checked: true, icon: <Check size={18} />, disabled: !active.signIn, ...(active.signIn ? { subtitle: t("accounts.needsSignIn") } : {}), ...(api ? { note: t("accounts.mengbotConnected") } : {}), onSelect: () => { if (active.signIn) add(active.email); } },
    ...(noRail ? [{ key: "accounts-add", label: t("accounts.add"), icon: <Plus size={18} />, onSelect: () => add() }] : []),
    logout,
  ];
}

const EMAIL_STEP: CloudSignInPhase = { step: "email", intent: false, problem: null };

/** Add another account in place: the emailed code, or the browser for single sign-on and two-step. The account in use goes
 * on until this succeeds; the code's attempt and the token stay in main. */
function AddAccount({ start, onDone, onBack }: { start: string; onDone: (note: string | null) => void; onBack: () => void }) {
  const bridge = window.ogb?.accounts;
  const [phase, setPhase] = useState<CloudSignInPhase>(EMAIL_STEP);
  const [email, setEmail] = useState(start);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [browser, setBrowser] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => () => { void bridge?.addCancel().catch(() => {}); }, [bridge]);
  const send = () => {
    if (busy || !bridge) return;
    setBusy(true);
    void bridge.addStart(email).then((result) => {
      if (result.outcome === "sent") { setPhase({ step: "code", intent: false, email: result.email, resendAt: result.resendAt, problem: null, triesLeft: null, ...(result.signupOpen === false ? { signupOpen: false } : {}) }); setCode(""); }
      else setPhase({ step: "email", intent: false, problem: result.outcome });
    }, () => setPhase({ step: "email", intent: false, problem: "failed" })).finally(() => setBusy(false));
  };
  const verify = (digits: string) => {
    if (!bridge || phase.step !== "code") return;
    const at = phase;
    setBusy(true);
    void bridge.addVerify(digits).then((result) => {
      if (result.outcome === "switched") onDone(null);
      else if (result.outcome === "added") onDone(t("accounts.added", { email: result.email ?? email }));
      else if (result.outcome === "already") onDone(t("accounts.already", { email: result.email ?? email }));
      else { setCode(""); setPhase({ ...at, problem: result.outcome, triesLeft: result.outcome === "wrong-code" ? result.triesLeft : null }); }
    }, () => setPhase({ ...at, problem: "failed", triesLeft: null })).finally(() => setBusy(false));
  };
  // The browser's way ends in main, which says how once the list changes: the account in use now, kept for after a move, or the
  // one in use already. Nothing else tells the sheet, and it would wait on "Finish signing in" for ever.
  useEffect(() => {
    if (!browser || !bridge) return;
    const look = () => { void bridge.addResult().then((result) => {
      if (!result) return;
      if (result.outcome === "switched") onDone(null);
      else if (result.outcome === "added") onDone(t("accounts.added", { email: result.email ?? email }));
      else if (result.outcome === "already") onDone(t("accounts.already", { email: result.email ?? email }));
      else { setBrowser(false); setPhase({ step: "email", intent: false, problem: "failed" }); }
    }).catch(() => {}); };
    look();
    return bridge.onChanged(look);
  }, [browser, bridge, onDone, email]);
  if (browser) return <div data-accounts-browser className={SCREEN}>
    <Heading title={t("accounts.browserTitle")} sub={t("accounts.browserBody")} />
    <button type="button" className={QUIET} onClick={() => { void bridge?.addReopen().catch(() => {}); }}>{t("accounts.browserOpen")}</button>
  </div>;
  return <SignInScreen phase={phase} email={email} code={code} profileEmail={null} busy={busy} now={now} onBack={onBack} onEmail={setEmail} onSend={send}
    onChangeEmail={() => { setPhase(EMAIL_STEP); void bridge?.addCancel().catch(() => {}); }}
    onCode={(value) => { const digits = codeDigits(value); setCode(digits); if (digits.length === 8 && !busy) verify(digits); }}
    onResend={send} onBrowser={() => { setBusy(true); void bridge?.addBrowser().then((result) => { if (result.outcome === "browser") setBrowser(true); else setPhase({ step: "email", intent: false, problem: "failed" }); }, () => setPhase({ step: "email", intent: false, problem: "failed" })).finally(() => setBusy(false)); }} />;
}

/** Over any place's page, on the rail's own page, or over this computer's: who is signed in here and Sign out, or a plain line
 * (`note`). `adding`: the sign-in, for this address when it has one: Add another account, or a saved account whose sign-in ended. */
export function AccountsSheet({ onClose, adding = null, note: given = null }: { onClose: () => void; adding?: string | null; note?: string | null }) {
  const bridge = window.ogb?.accounts;
  const apiBridge = window.ogb?.mengbotAccount;
  const mengbot = useMengBotApiIdentity();
  const [view, setView] = useState<AccountsView | null>(null);
  const [note, setNote] = useState<string | null>(given);
  const [add, setAdd] = useState<string | null>(adding);
  const [confirming, setConfirming] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  // Frozen at the click: the API identity may clear before the Cloud revocation/result settles.
  const [signOutCopy, setSignOutCopy] = useState({ unified: false, email: "" });
  useEffect(() => {
    if (!bridge) return;
    const read = () => { void bridge.list().then(setView).catch(() => setNote(t("accounts.failed"))); };
    read();
    return bridge.onChanged(read);
  }, [bridge]);
  const signOut = (id: string) => {
    setNote(null);
    void bridge?.signOut(id).then((result) => {
      setView(result.view);
      const said = switchNote(result);
      if (said) setNote(said);
      else { onClose(); showToast(t("accounts.signedOut")); }
    }, () => setNote(t("accounts.failed")));
  };
  const active = view?.active ?? null;
  const canSignOut = active !== null || mengbot !== null;
  // With the MengBot account bridge present one confirmation signs out every grant this computer holds: the active
  // Cloud device account (through the existing accounts bridge, keeping its cleanup) and the API account. A legacy
  // preload without that bridge keeps the original Cloud-only path.
  const signOutWithMengbot = async () => {
    if (signingOut || !canSignOut) return;
    setSigningOut(true);
    setNote(null);
    setSignOutError(null);
    const activeId = active?.id;
    const outcome = await signOutMengBotAccount({
      api: apiBridge,
      ...(activeId && bridge ? { cloud: () => bridge.signOut(activeId) } : {}),
    });
    setSigningOut(false);
    setConfirming(false);
    if (outcome.cloud.result) setView(outcome.cloud.result.view);
    const problem = signOutProblem(outcome);
    if (problem) { setSignOutError(problem); return; }
    onClose();
    showToast(signOutSuccessToast(outcome));
  };
  return <div className="ui-scrim fixed inset-0 z-[60] flex items-center justify-center p-4" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <div role="dialog" aria-modal="true" aria-labelledby="cloud-add-title" data-accounts-sheet className={cn(SHEET, "relative w-full max-w-[420px]")}>
      <button type="button" onClick={onClose} aria-label={t("accounts.close")} className={cn(CLOSE, "absolute end-4 top-4 z-10")}><X size={16} /></button>
      {add !== null
        ? <AddAccount start={add} onBack={() => (adding !== null ? onClose() : setAdd(null))} onDone={(said) => { setAdd(null); if (said) setNote(said); else onClose(); }} />
        : <div className={SCREEN}>
          <Heading title={t("accounts.title")} />
          {active && !given && <p data-accounts-active className="truncate text-[14px] text-ink" title={active.email}>{t("accounts.heading")} {active.email}</p>}
          {active && mengbot && !given && <p data-accounts-mengbot-status className="inline-flex items-center gap-1.5 text-[13px] text-success"><BadgeCheck size={14} aria-hidden="true" className="shrink-0" />{t("accounts.mengbotConnected")}</p>}
          {!active && mengbot && !given && <div data-accounts-mengbot className="rounded-lg border border-hairline/40 bg-raised px-3 py-2">
            <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink"><MengBotMascotAvatar size={18} />{t("mengbotAccount.title")}<span className="font-normal text-success">{t("mengbotAccount.connected")}</span></p>
            {mengbot.email && <p className="truncate text-[13px] text-ink-secondary" title={mengbot.email}>{mengbot.email}</p>}
          </div>}
          {note && <p role="status" data-accounts-note className="text-[13px] leading-5 text-ink-secondary">{note}</p>}
          {signOutError && <p role="alert" data-accounts-signout-error className="text-[13px] leading-5 text-danger">{signOutError}</p>}
          {canSignOut && !given && <button type="button" data-accounts-sign-out disabled={signingOut} className={PRIMARY} onClick={() => { setNote(null); setSignOutError(null); setSignOutCopy({ unified: mengbot !== null, email: active?.email ?? "" }); setConfirming(true); }}>{t("accounts.signOut")}</button>}
        </div>}
    </div>
    <ConfirmDialog
      open={confirming}
      title={signOutCopy.unified ? t("accounts.signOutMengbotTitle") : t("accounts.signOutTitle", { name: signOutCopy.email })}
      body={signOutCopy.unified ? t("accounts.signOutMengbotBody") : t("accounts.signOutBody", { email: signOutCopy.email })}
      confirmLabel={t("accounts.signOutConfirm")}
      cancelLabel={t("common.cancel")}
      pending={signingOut}
      onCancel={() => { if (!signingOut) setConfirming(false); }}
      onConfirm={() => {
        if (signingOut) return;
        if (!apiBridge) { setConfirming(false); if (active) signOut(active.id); return; }
        void signOutWithMengbot();
      }}
    />
  </div>;
}

/** The sheet as the rail's page keeps it: asked for by main, from the person's click on the page beside the rail. */
export function useAccountsSheet(): { open: boolean; close: () => void } {
  const bridge = window.ogb?.accounts;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    void bridge.sheetPending().then((pending) => { if (pending) setOpen(true); }).catch(() => {});
    return bridge.onOpenSheet(() => setOpen(true));
  }, [bridge]);
  useEffect(() => { if (open) void window.ogb?.rail?.expand?.(true)?.catch(() => {}); }, [open]);
  return { open, close: () => {
    setOpen(false);
    void window.ogb?.rail?.expand?.(false)?.catch(() => {});
    void bridge?.sheetClosed().catch(() => {});
  } };
}
