// The welcome's first step on this computer: MengBot aggregate comes first. Signing in uses the same device flow and
// bridge state as Settings (useMengBotAccount); the AI account subscription path stays one click away underneath.
import { BadgeCheck, Check, Copy, ExternalLink, Loader2, LogIn, RefreshCw, ShieldAlert } from "lucide-react";
import { useMengBotAccount, type MengBotAccountBridge, type MengBotConfigAccount } from "@/hooks/use-mengbot-account";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { mcpSignInLink } from "@/lib/mcp-sign-in";
import { PILL } from "./SignInPill";

const BUTTON = "ui-button";
/** A quiet second pill: visible under the primary sign-in, but clearly the alternative. */
const SECONDARY = "ui-button ui-button-pill ui-button-lg mt-2 w-[288px] max-w-full";

export function MeetAggregate({ bridge, configAccount, onNext, onChooseAi }: {
  bridge: MengBotAccountBridge;
  configAccount?: MengBotConfigAccount;
  onNext: () => void;
  onChooseAi: () => void;
}) {
  const { state, loaded, pending, error, copied, copyCode, call, status: liveStatus, email, dreamcoin, models, expiry } = useMengBotAccount(bridge, configAccount);
  // Bridge state is authoritative. Only while it has not answered yet (or cannot be read) does a saved connection count,
  // so a working account is never shown a dead sign-in button.
  const status = liveStatus ?? (configAccount?.connected ? "connected" : "signed-out");
  const approvalUrl = mcpSignInLink(state?.verificationUriComplete) ?? mcpSignInLink(state?.verificationUri);
  const signingIn = pending.connect || pending.cancel || pending.refresh || pending.signOut;
  const serviceError = state?.status === "error"
    ? state.code === "keyring_unavailable" ? t("mengbotAccount.keyring") : state.message || t("mengbotAccount.errorBody")
    : null;
  // Leaving an unfinished approval for the AI route must not leave a device flow polling in the background.
  const chooseAi = () => {
    if (status === "waiting") call("cancel");
    onChooseAi();
  };

  return (
    <div data-aggregate="" data-aggregate-status={status}
      className="absolute left-1/2 top-[calc(50%+104px)] flex w-[348px] max-w-[calc(100%-32px)] -translate-x-1/2 flex-col items-center">
      {status === "connected" ? <>
        <p role="status" data-aggregate-connected="" className="flex items-center gap-1.5 text-[14px] font-medium leading-5 text-success">
          <BadgeCheck size={16} strokeWidth={2.2} aria-hidden="true" />{t("onboarding.meet.aggregate.connected")}
        </p>
        {(email || (dreamcoin !== null && dreamcoin !== undefined) || models > 0) && <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] leading-[18px] text-ink-secondary">
          {email && <span data-mengbot-email="">{email}</span>}
          {dreamcoin !== null && dreamcoin !== undefined && <span data-mengbot-balance="">{t("mengbotAccount.balance", { points: String(dreamcoin) })}</span>}
          {models > 0 && <span data-mengbot-models="">{t("mengbotAccount.models", { count: models })}</span>}
        </div>}
        {dreamcoin === 0 && <p className="mt-1.5 max-w-[320px] text-[12px] leading-[18px] text-warning">{t("mengbotAccount.zeroBalance")}</p>}
        <button type="button" data-primary="" onClick={onNext} className={cn(PILL, "mt-3")}>{t("onboarding.meet.next")}</button>
      </> : <>
        <p data-aggregate-lead="" className="text-[14px] font-medium leading-5 text-ink">{t("onboarding.meet.aggregate.lead")}</p>

        {status === "signed-out" && <>
          <p data-aggregate-body="" className="mt-1 max-w-[320px] text-[13px] leading-[18px] text-ink-secondary">{t("onboarding.meet.aggregate.body")}</p>
          <button type="button" data-primary="" data-aggregate-sign-in="" disabled={!loaded || signingIn} onClick={() => call("connect")} className={cn(PILL, "mt-3")}>
            {pending.connect ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <LogIn size={14} aria-hidden="true" />}
            {t("onboarding.meet.aggregate.signIn")}
          </button>
        </>}

        {status === "waiting" && <>
          <p role="status" data-aggregate-waiting="" className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium leading-[18px] text-ink">
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("mengbotAccount.waiting")}
          </p>
          <p data-aggregate-waiting-body="" className="mt-1 max-w-[320px] text-[13px] leading-[18px] text-ink-secondary">{t("mengbotAccount.waitingBody")}</p>
          {state?.userCode && <div className="mt-2 flex items-center justify-center gap-2">
            <code data-mengbot-code="" className="select-all rounded-lg border border-hairline/60 bg-raised px-3 py-1.5 text-[20px] font-semibold tracking-[0.18em] text-ink">{state.userCode}</code>
            <button type="button" data-aggregate-copy="" className={BUTTON} onClick={copyCode}>
              {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}{copied ? t("mengbotAccount.copied") : t("mengbotAccount.copy")}
            </button>
          </div>}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            {approvalUrl && <button type="button" data-aggregate-open="" className={BUTTON} onClick={() => { void openExternalLink(approvalUrl).catch(() => {}); }}>
              <ExternalLink size={13} aria-hidden="true" />{t("mengbotAccount.openBrowser")}
            </button>}
            <button type="button" data-aggregate-cancel="" className={BUTTON} disabled={pending.cancel || pending.signOut} onClick={() => call("cancel")}>
              {pending.cancel && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}{t("mengbotAccount.cancel")}
            </button>
          </div>
          {expiry && <p data-aggregate-expires="" className="mt-1.5 text-[12px] leading-[18px] text-ink-tertiary">{expiry}</p>}
        </>}

        {status === "reauth-required" && <>
          <p role="alert" data-aggregate-reauth="" className="mt-1.5 flex max-w-[340px] items-start gap-2 text-left text-[13px] leading-[18px] text-warning">
            <ShieldAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            {t(state?.reason === "device_revoked" ? "mengbotAccount.revokedBody" : "mengbotAccount.reauthBody")}
          </p>
          {email && <p data-mengbot-email="" className="mt-1 text-[12px] leading-[18px] text-ink-secondary">{email}</p>}
          <button type="button" data-primary="" data-aggregate-sign-in="" disabled={!loaded || signingIn} onClick={() => call("connect")} className={cn(PILL, "mt-3")}>
            {pending.connect ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <LogIn size={14} aria-hidden="true" />}
            {t("mengbotAccount.reauth")}
          </button>
        </>}

        {status === "error" && <>
          <p role="alert" data-aggregate-error="" className="mt-1.5 max-w-[340px] text-[13px] leading-[18px] text-danger">{serviceError}</p>
          <button type="button" data-primary="" data-aggregate-retry="" disabled={!loaded || signingIn} onClick={() => call("connect")} className={cn(PILL, "mt-3")}>
            {pending.connect ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
            {t("mengbotAccount.retry")}
          </button>
        </>}

        {error && <p role="alert" data-aggregate-error="" className="mt-2 max-w-[340px] text-[13px] leading-[18px] text-danger">{error}</p>}
        <button type="button" data-aggregate-ai="" onClick={chooseAi} className={SECONDARY}>
          <span className="min-w-0 whitespace-normal text-center leading-5">{t("onboarding.meet.aggregate.chooseAi")}</span>
        </button>
        <p className="mt-2 text-[13px] leading-[18px] text-ink-secondary">
          <button type="button" data-welcome-later="" onClick={onNext} className="rounded transition-colors hover:text-ink">{t("onboarding.meet.setupLater")}</button>
        </p>
      </>}
    </div>
  );
}
