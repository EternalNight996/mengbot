// The person's MengBot account (apikey.mengbot.com.cn): sign in once here and every bot can use the account instance
// without a pasted key. This card only ever sees the state main chooses to publish: email, plan, models, 梦币 and the
// short user_code while a device grant waits. It never sees a token, and it has no way to ask for one.
import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Coins, ExternalLink, Loader2, LogIn, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { openExternalLink } from "@/lib/app-links";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { GATEWAY_TOPUP_URL } from "../../../shared/gateway-failure";

type AccountState = NonNullable<Awaited<ReturnType<NonNullable<NonNullable<Window["ogb"]>["mengbotAccount"]>["state"]>>>;

const BUTTON = "ui-button";
const PRIMARY = "ui-button ui-button-primary";

function formatCode(code: string | undefined): string {
  return code ?? "";
}

function expiryLabel(expiresAt: string | undefined, now: number): string | null {
  if (!expiresAt) return null;
  const at = Date.parse(expiresAt);
  if (!Number.isFinite(at)) return null;
  const minutes = Math.max(0, Math.ceil((at - now) / 60_000));
  return t("mengbotAccount.expires", { minutes });
}

export function MengBotAccountCard() {
  const { state: appState } = useStore();
  const bridge = window.ogb?.mengbotAccount;
  const [state, setState] = useState<AccountState | null>(null);
  const [busy, setBusy] = useState<"connect" | "cancel" | "refresh" | "signOut" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const mounted = useRef(true);
  const configAccount = appState.config?.mengbotAccount;

  const apply = useCallback((next: AccountState | null | undefined) => {
    if (!mounted.current || !next) return;
    setState(next);
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (!bridge) return;
    const off = bridge.onState(apply);
    void bridge.state().then((next) => {
      apply(next);
      // A saved token is proven again on open; main throttles this, so opening Settings twice is not two calls.
      if (next?.status === "connected") void bridge.refresh().then(apply).catch(() => {});
    }).catch(() => {});
    return () => { mounted.current = false; off(); };
  }, [apply, bridge]);

  useEffect(() => {
    if (state?.status !== "waiting") return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [state?.status]);

  const call = (what: "connect" | "cancel" | "refresh" | "signOut") => {
    if (!bridge || busy) return;
    setBusy(what);
    setError(null);
    const action = what === "signOut" ? bridge.signOut() : what === "cancel" ? bridge.cancel() : what === "refresh" ? bridge.refresh() : bridge.connect();
    void action.then(apply).catch((reason: unknown) => {
      if (!mounted.current) return;
      setError(reason instanceof Error ? reason.message : String(reason));
    }).finally(() => { if (mounted.current) setBusy(null); });
  };

  const copyCode = () => {
    const code = state?.userCode;
    if (!code) return;
    void copyText(code).then((result) => {
      if (result !== "copied") return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    });
  };

  // In a browser tab (no desktop bridge) the card still says what the account is, without pretending it can sign in.
  const status = state?.status ?? (configAccount?.connected ? "reauth-required" : "signed-out");
  const email = state?.email ?? configAccount?.email ?? null;
  const dreamcoin = state?.dreamcoin;
  const models = state?.models?.length ?? 0;
  const expiry = expiryLabel(state?.expiresAt, now);

  return (
    <section data-mengbot-account={status} aria-label={t("mengbotAccount.title")}
      className="mx-1 my-1 rounded-xl border border-hairline/50 bg-card px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="grid size-7 place-items-center rounded-lg bg-accent/10 text-[12px] font-semibold text-accent-text">MB</span>
            <span className="text-[14px] font-medium text-ink">{t("mengbotAccount.title")}</span>
            {status === "connected" && <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[11px] text-success">
              <BadgeCheck size={12} aria-hidden="true" />{t("mengbotAccount.connected")}</span>}
            {status !== "connected" && <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] text-ink-secondary">
              {t(status === "waiting" ? "mengbotAccount.waiting" : status === "reauth-required" ? "mengbotAccount.reauthShort" : status === "error" ? "mengbotAccount.errorShort" : "mengbotAccount.notConnected")}</span>}
          </div>
          <p className="mt-1 max-w-[560px] text-[12px] leading-[18px] text-ink-secondary">{t("mengbotAccount.subtitle")}</p>
        </div>
        {status === "connected" && <p data-mengbot-balance className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <Coins size={14} aria-hidden="true" className="text-accent-text" />
          {dreamcoin === null || dreamcoin === undefined ? t("mengbotAccount.balanceUnknown") : t("mengbotAccount.balance", { points: String(dreamcoin) })}
        </p>}
      </div>

      {status === "signed-out" && <>
        {email && <p className="mt-2 text-[12px] leading-[18px] text-ink-tertiary">{t("mengbotAccount.signedOutFor", { email })}</p>}
        <p className="mt-2 max-w-[560px] text-[12px] leading-[18px] text-ink-secondary">{t("mengbotAccount.activateHint")}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={PRIMARY} disabled={!bridge || busy !== null} onClick={() => call("connect")}>
            {busy === "connect" ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <LogIn size={14} aria-hidden="true" />}
            {t("mengbotAccount.activate")}
          </button>
          {!bridge && <p className="text-[12px] text-ink-tertiary">{t("mengbotAccount.desktopOnly")}</p>}
        </div>
      </>}

      {status === "waiting" && <>
        <p className="mt-2 text-[12px] leading-[18px] text-ink-secondary">{t("mengbotAccount.waitingBody")}</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <code data-mengbot-code className="select-all rounded-lg border border-hairline/60 bg-raised px-3 py-1.5 text-[18px] font-semibold tracking-[0.18em] text-ink">{formatCode(state?.userCode)}</code>
          <button type="button" className={BUTTON} onClick={copyCode}>{copied ? t("mengbotAccount.copied") : t("mengbotAccount.copy")}</button>
          {(state?.verificationUriComplete || state?.verificationUri) && <a className={BUTTON} href={state.verificationUriComplete ?? state.verificationUri} target="_blank" rel="noreferrer">
            <ExternalLink size={13} aria-hidden="true" />{t("mengbotAccount.openBrowser")}</a>}
          <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => call("cancel")}>{t("mengbotAccount.cancel")}</button>
        </div>
        {expiry && <p className="mt-1.5 text-[12px] text-ink-tertiary">{expiry}</p>}
      </>}

      {status === "connected" && <>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-secondary">
          {email && <span data-mengbot-email>{email}</span>}
          <span>{state?.plan ? t("mengbotAccount.plan", { plan: state.plan }) : t("mengbotAccount.payAsYouGo")}</span>
          {models > 0 && <span>{t("mengbotAccount.models", { count: models })}</span>}
          {state?.defaultModel && <span>{t("mengbotAccount.defaultModel", { model: state.defaultModel })}</span>}
          {state?.requests !== null && state?.requests !== undefined && <span data-mengbot-requests>{t("mengbotAccount.requests", { count: String(state.requests) })}</span>}
          {state?.stale && <span className="text-warning">{t("mengbotAccount.balanceStale")}</span>}
        </div>
        {dreamcoin === 0 && <p className="mt-2 text-[12px] leading-[18px] text-warning">{t("mengbotAccount.zeroBalance")}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => call("refresh")}>
            {busy === "refresh" ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
            {t("mengbotAccount.refresh")}
          </button>
          {dreamcoin === 0 && <button type="button" className={BUTTON} data-mengbot-topup onClick={() => { void openExternalLink(GATEWAY_TOPUP_URL); }}>
            <Coins size={13} aria-hidden="true" />{t("mengbotAccount.topUp")}
          </button>}
          <button type="button" className={BUTTON} disabled={busy !== null} onClick={() => call("signOut")}>
            <LogOut size={13} aria-hidden="true" />{t("mengbotAccount.closeApi")}
          </button>
        </div>
        <p className="mt-1.5 max-w-[560px] text-[12px] leading-[18px] text-ink-tertiary">{t("mengbotAccount.closeApiHint")}</p>
        {state?.warning === "revoke_failed" && <p role="status" className="mt-2 text-[12px] leading-[18px] text-warning">{t("mengbotAccount.revokeWarning")}</p>}
      </>}

      {status === "reauth-required" && <>
        <p role="alert" className="mt-2 flex items-start gap-2 text-[12px] leading-[18px] text-warning">
          <ShieldAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0" />{t(state?.reason === "device_revoked" ? "mengbotAccount.revokedBody" : "mengbotAccount.reauthBody")}
        </p>
        {email && <p data-mengbot-email className="mt-1 text-[12px] text-ink-secondary">{email}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={PRIMARY} disabled={!bridge || busy !== null} onClick={() => call("connect")}>
            <LogIn size={14} aria-hidden="true" />{t("mengbotAccount.reauth")}
          </button>
          <button type="button" className={BUTTON} disabled={!bridge || busy !== null} onClick={() => call("signOut")}>{t("mengbotAccount.signOut")}</button>
        </div>
      </>}

      {status === "error" && <>
        <p role="alert" className="mt-2 text-[12px] leading-[18px] text-danger">
          {state?.code === "keyring_unavailable" ? t("mengbotAccount.keyring") : state?.message || t("mengbotAccount.errorBody")}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={PRIMARY} disabled={!bridge || busy !== null} onClick={() => call("connect")}>
            <RefreshCw size={14} aria-hidden="true" />{t("mengbotAccount.retry")}
          </button>
        </div>
      </>}

      {error && <p role="alert" className="mt-2 text-[12px] leading-[18px] text-danger">{error}</p>}
    </section>
  );
}
