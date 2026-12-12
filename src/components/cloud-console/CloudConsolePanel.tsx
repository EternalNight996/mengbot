import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, Check, Cloud, CreditCard, Gauge, Globe, Loader2, Monitor, RefreshCw, Sparkles, Users } from "lucide-react";

import type { CloudAccountBridge, CloudAccountState } from "../../../electron/cloud-account.mjs";
import type { CloudListEntry, CloudListStatus } from "../../../electron/cloud-list.mjs";
import type { CloudSetupStep } from "../../../electron/cloud-home.mjs";
import { CloudCancelPlan, type CloudRenewalActions } from "../CloudCancelPlan";
import { CloudSetupSteps } from "../CloudSetupSteps";
import { MeterRow } from "../CloudUsageMeter";
import { cloudAccountUrl } from "@/lib/cloud-endpoints";
import { siteUrl } from "@/lib/site-domain";
import { cloudCreditLine, cloudPlanLabel, cloudPlanLine, cloudPlanView, cloudTrialView } from "@/lib/cloud-plan";
import { openExternalLink } from "@/lib/app-links";
import { showToast } from "@/lib/toast";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useStore } from "@/state/store";

const MACHINE_TEXT = {
  provisioning: "cloudHome.provisioning", ready: "cloudHome.ready", stopped: "cloudHome.stopped",
  "payment-problem": "cloudHome.paymentProblem", failed: "cloudHome.failed",
} as const satisfies Record<string, LocaleKey>;

const CLOUD_STATUS: Record<CloudListStatus, LocaleKey> = {
  checkout: "cloudConsole.status.checkout", setting_up: "cloudConsole.status.settingUp", ready: "cloudConsole.status.ready",
  stopped: "cloudConsole.status.stopped", payment_problem: "cloudConsole.status.payment", ended: "cloudConsole.status.ended",
  offline: "cloudConsole.status.offline",
};

const STEP: Record<CloudSetupStep, LocaleKey> = {
  reserving: "cloudHome.step.reserving", storage: "cloudHome.step.storage", starting: "cloudHome.step.starting", checking: "cloudHome.step.checking",
};

const PITCH: ReadonlyArray<readonly [LocaleKey, LocaleKey]> = [
  ["cloudAccount.pitch.always", "cloudAccount.pitch.alwaysDetail"],
  ["cloudAccount.pitch.computer", "cloudAccount.pitch.computerDetail"],
  ["cloudAccount.pitch.phone", "cloudAccount.pitch.phoneDetail"],
  ["cloudAccount.pitch.team", "cloudAccount.pitch.teamDetail"],
];

const ROLE: Record<CloudListEntry["role"], LocaleKey> = {
  owner: "cloudConsole.role.owner", admin: "cloudConsole.role.admin", member: "cloudConsole.role.member",
};

const dateOf = (value: number) => new Intl.DateTimeFormat(activeLocale(), { dateStyle: "medium" }).format(new Date(value));

function useCloudAccount() {
  const bridge: CloudAccountBridge | undefined = window.ogb?.remoteClient?.active ? undefined : window.ogb?.cloudAccount;
  const [account, setAccount] = useState<CloudAccountState | null>(null);
  const [error, setError] = useState(false);
  const [reads, setReads] = useState(0);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    if (!bridge) return;
    let updated = false;
    const off = bridge.onState((next) => { updated = true; if (live.current) setAccount(next); });
    void bridge.state().then((next) => { if (live.current && !updated) setAccount(next); }).catch(() => { if (live.current) setError(true); });
    return () => { live.current = false; off(); };
  }, [bridge, reads]);
  // Coming back from the browser (checkout, account page) is exactly when the local snapshot is stale.
  useEffect(() => {
    if (!bridge) return;
    const onFocus = () => { void bridge.refresh().catch(() => {}); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [bridge]);
  return { bridge, account, error, reread: () => { setError(false); setReads((value) => value + 1); } };
}

function Stat({ icon, label, value, detail }: { icon: ReactNode; label: string; value: ReactNode; detail?: ReactNode }) {
  return <div className="flex min-w-0 items-start gap-3 rounded-xl border border-hairline/40 bg-card p-4">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-inset text-ink-secondary">{icon}</span>
    <div className="min-w-0">
      <p className="text-[12px] text-ink-tertiary">{label}</p>
      <p className="mt-0.5 break-words text-[15px] font-semibold text-ink">{value}</p>
      {detail && <div className="mt-1 text-[12px] text-ink-secondary">{detail}</div>}
    </div>
  </div>;
}

/** The in-app Cloud console page: the plan, the machine, the month's allowances, every Cloud and team on the
 * account, and the browser page that holds orders and payment. It is a place of its own, not a dialog. */
export function CloudConsolePage() {
  const { dispatch } = useStore();
  const { bridge, account, error, reread } = useCloudAccount();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const lastMachine = useRef<string | null>(null);
  useEffect(() => {
    const status = account?.machine?.status ?? null;
    if (lastMachine.current === "provisioning" && status === "ready") showToast(t("cloudConsole.readyToast"));
    lastMachine.current = status;
  }, [account?.machine?.status]);

  const run = (key: string, work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(key);
    void work().catch(() => showToast(t("cloudConsole.actionFailed"), { tone: "info" })).finally(() => setBusy(null));
  };
  const view = cloudPlanView(account);
  const line = cloudPlanLine(view);
  const usage = account?.usage;
  const trial = account?.trial ? cloudTrialView(account.trial, account.credit) : null;
  const renewal: CloudRenewalActions | null = bridge?.cancelPlan && bridge?.keepPlan ? {
    cancel: (survey) => bridge.cancelPlan!(survey), keep: () => bridge.keepPlan!(),
  } : null;
  const clouds = account?.clouds ?? [];
  const teams = account?.teams ?? [];
  const connected = account?.status === "connected";

  return <main data-cloud-console aria-labelledby="cloud-console-title" className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-app">
        <header className="flex flex-wrap items-center gap-3 border-b border-hairline/40 px-5 py-4 sm:px-8">
          <button type="button" onClick={() => dispatch({ type: "showChat" })} aria-label={t("cloudConsole.back")} title={t("cloudConsole.back")}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-raised hover:text-ink"><ArrowLeft size={18} aria-hidden="true" /></button>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent-text"><Cloud size={20} aria-hidden="true" /></span>
          <div className="min-w-0">
            <h2 id="cloud-console-title" className="text-[17px] font-semibold text-ink">{t("cloudConsole.title")}</h2>
            <p className="truncate text-[12px] text-ink-secondary">{account?.account?.email ?? t("cloudConsole.subtitle")}</p>
          </div>
          <div className="ms-auto flex items-center gap-2">
            <button type="button" disabled={!bridge || busy === "refresh"} onClick={() => run("refresh", async () => { await bridge?.refresh(); reread(); })}
              className="ui-button h-8 gap-1.5 px-3 text-[12px]">
              {busy === "refresh" ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}{t("organization.refresh")}
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <div className="mx-auto w-full max-w-[1120px]">
          {error && <p role="alert" className="mb-4 rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger">{t("cloudConsole.unreachable")}</p>}
          {!bridge && <p className="rounded-xl bg-raised/60 px-4 py-6 text-[13px] text-ink-secondary">{t("cloudAccount.desktopOnly")}</p>}
          {bridge && !account && <div role="status" className="flex items-center justify-center gap-2 py-16 text-[13px] text-ink-secondary"><Loader2 size={16} className="animate-spin" aria-hidden="true" />{t("cloudAccount.loading")}</div>}
          {account && !connected && <section data-cloud-console-onboarding className="overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/[0.10] via-app to-app">
            <div className="p-5 sm:p-7">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-2.5 py-1 text-[11px] font-medium text-accent-text"><Cloud size={12} aria-hidden="true" />MengBot Cloud</span>
              <h3 className="mt-3 text-[20px] font-semibold leading-7 text-ink">{t("cloudConsole.heroTitle")}</h3>
              <p className="mt-1.5 max-w-[640px] text-[13px] leading-relaxed text-ink-secondary">{t("cloudConsole.heroLead")}</p>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {PITCH.map(([title, detail]) => <li key={title} className="flex items-start gap-2 rounded-lg bg-panel/70 px-3 py-2">
                  <Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
                  <span className="min-w-0 text-[12px] leading-5 text-ink-secondary"><b className="font-medium text-ink">{t(title)}</b> · {t(detail)}</span>
                </li>)}
              </ul>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {account.status === "reauth-required" && <button type="button" className="ui-button ui-button-primary" disabled={!bridge || busy === "again"} onClick={() => run("again", async () => { await bridge?.signInAgain(); reread(); })}>{t("cloudAccount.signInAgain")}</button>}
                {account.status === "signed-out" && <button type="button" className="ui-button ui-button-primary" disabled={!bridge || busy === "signin"} onClick={() => run("signin", async () => { await bridge?.begin(); reread(); })}>{t("cloudConsole.signIn")}</button>}
                {account.status === "connecting" && <span role="status" className="flex items-center gap-2 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("cloudConsole.connecting")}</span>}
                {account.status === "unavailable" && <button type="button" className="ui-button" onClick={() => run("refresh", async () => { await bridge?.refresh(); reread(); })}>{t("organization.refresh")}</button>}
                <a className="ui-button" href={siteUrl("pay", "/subscribe?source=client.app_menu")} target="_blank" rel="noreferrer">{t("cloudConsole.seePlans")}</a>
              </div>
              <p className="mt-3 text-[12px] text-ink-tertiary">{t("cloudConsole.heroNote")}</p>
            </div>
          </section>}

          {account && connected && <>
            {account.checking && <p role="status" className="mb-4 rounded-lg bg-raised/70 px-3 py-2 text-[12px] text-ink-secondary">{t("cloudAccount.checking")}</p>}
            {(account.machine?.status === "payment-problem" || account.machine?.status === "stopped" || account.machine?.status === "failed") && <div data-cloud-console-attention className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3">
              <p className="min-w-0 flex-1 text-[13px] text-ink">{t(account.machine.status === "payment-problem" ? "cloudConsole.paymentBanner" : account.machine.status === "stopped" ? "cloudConsole.stoppedBanner" : "cloudConsole.failedBanner")}</p>
              <button type="button" className="ui-button" disabled={!bridge || busy === "manage"} onClick={() => run("manage", async () => { await bridge?.openDashboard(); })}>{t("cloudAccount.manage")}</button>
            </div>}
            {account.staging && <p className="mb-4 rounded-lg bg-warning/10 px-3 py-2 text-[12px] text-warning">{t("cloudConsole.staging")}</p>}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Stat icon={<CreditCard size={16} aria-hidden="true" />} label={t("cloudConsole.plan")} value={line ?? t("cloudAccount.free")}
                detail={account.subscription ? t("cloudConsole.subscription", { plan: account.subscription.name, date: dateOf(Date.parse(account.subscription.activeUntil)) }) : view.kind === "free" ? t("cloudConsole.freeHint") : undefined} />
              <Stat icon={<Monitor size={16} aria-hidden="true" />} label={t("cloudConsole.machine")}
                value={account.machine ? t(MACHINE_TEXT[account.machine.status]) : t("cloudConsole.noMachine")}
                detail={account.machine?.setup ? t("cloudHome.provisioning") : account.machine?.disk ? t("cloudConsole.disk", { used: account.machine.disk.gb, max: account.machine.disk.maxGb }) : undefined} />
              <Stat icon={<Gauge size={16} aria-hidden="true" />} label={t("cloudConsole.usage")}
                value={usage ? cloudPlanLabel(usage.tier) : t("cloudConsole.noUsage")}
                detail={usage ? t("cloudConsole.resets", { date: dateOf(usage.resetsAt) }) : t("cloudConsole.usageHint")} />
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_1fr]">
              <section className="rounded-xl border border-hairline/40 bg-card p-4" aria-labelledby="cloud-console-plan">
                <div className="flex items-center gap-2"><CreditCard size={16} className="text-ink-secondary" aria-hidden="true" /><h3 id="cloud-console-plan" className="text-[14px] font-semibold text-ink">{t("cloudConsole.planActions")}</h3></div>
                <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">{line ?? t("cloudConsole.freeHint")}</p>
                {account.subscription && <p className="mt-1 text-[12px] text-ink-secondary">{t("cloudConsole.subscription", { plan: account.subscription.name, date: dateOf(Date.parse(account.subscription.activeUntil)) })}</p>}
                {account.entitlement?.expiresAt && <p className="mt-1 text-[12px] text-ink-secondary">{t("cloudConsole.expires", { date: dateOf(account.entitlement.expiresAt) })}</p>}
                {account.renewal?.renewsAt && !account.renewal.cancelled && <p className="mt-1 text-[12px] text-ink-secondary">{t("cloudConsole.renews", { date: dateOf(account.renewal.renewsAt) })}</p>}
                {account.renewal?.cancelled && account.renewal.endsAt && <p className="mt-1 text-[12px] text-warning">{t("cloudConsole.ends", { date: dateOf(account.renewal.endsAt) })}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {view.kind === "free"
                    ? <button type="button" className="ui-button ui-button-primary" onClick={() => dispatch({ type: "openCloudAdd", source: "app_settings" })}>{t("cloudConsole.subscribe")}</button>
                    : <button type="button" className="ui-button ui-button-primary" disabled={!bridge || busy === "manage"} onClick={() => run("manage", async () => { await bridge?.openDashboard(); })}>{t("cloudAccount.manage")}</button>}
                  <button type="button" className="ui-button" disabled={!bridge || busy === "account"} onClick={() => run("account", async () => { await openExternalLink(cloudAccountUrl()); })}>{t("cloudConsole.accountPage")}</button>
                  <button type="button" className="ui-button" disabled={!bridge || busy === "refresh"} onClick={() => run("refresh", async () => { await bridge?.refresh(); reread(); })}>{t("organization.refresh")}</button>
                </div>
                {account.status === "connected" && account.renewal && <CloudCancelPlan renewal={account.renewal} actions={renewal} onChanged={reread} />}
              </section>

              <section className="rounded-xl border border-hairline/40 bg-card p-4" aria-labelledby="cloud-console-machine">
                <div className="flex items-center gap-2"><Monitor size={16} className="text-ink-secondary" aria-hidden="true" /><h3 id="cloud-console-machine" className="text-[14px] font-semibold text-ink">{t("cloudConsole.machine")}</h3></div>
                {account.machine ? <>
                  <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">{t(MACHINE_TEXT[account.machine.status])}</p>
                  {account.machine.setup && <div className="mt-2"><CloudSetupSteps step={account.machine.setup.step} /></div>}
                  {account.machine.disk && <p className="mt-2 text-[12px] text-ink-secondary">{t("cloudConsole.disk", { used: account.machine.disk.gb, max: account.machine.disk.maxGb })}</p>}
                  {account.machine.unreachable && <p className="mt-2 text-[12px] text-warning">{t(account.machine.unreachable.cause === "host" ? "cloudHome.unreachableHost" : "cloudHome.unreachable")}</p>}
                  {account.machine.hold && account.machine.hold.until && <p className="mt-2 text-[12px] text-warning">{t("cloudConsole.hold", { date: dateOf(account.machine.hold.until) })}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="ui-button ui-button-primary" disabled={!bridge || busy === "open" || account.machine.status === "provisioning"} onClick={() => run("open", async () => { dispatch({ type: "showChat" }); await bridge?.connectHome(); })}>{t("cloudAccount.openCloud")}</button>
                    {account.addCloud?.canAdd && <button type="button" className="ui-button" onClick={() => { dispatch({ type: "openCloudAdd", source: "app_settings" }); }}>{t("cloudConsole.addCloud")}</button>}
                  </div>
                </> : <div className="mt-2 flex flex-col items-start gap-3">
                  <p className="text-[13px] text-ink-secondary">{t("cloudConsole.noMachineHint")}</p>
                  <button type="button" className="ui-button ui-button-primary" onClick={() => { dispatch({ type: "openCloudAdd", source: "app_settings" }); }}>{t("cloudConsole.createCloud")}</button>
                </div>}
              </section>
            </div>

            {(trial || account.credit) && <section className="mt-4 rounded-xl border border-accent/25 bg-accent/[0.06] p-4" aria-labelledby="cloud-console-trial">
              <div className="flex items-center gap-2"><Sparkles size={16} className="text-accent-text" aria-hidden="true" /><h3 id="cloud-console-trial" className="text-[14px] font-semibold text-ink">{t("cloudConsole.trial")}</h3></div>
              {trial && <><p className="mt-2 text-[13px] font-medium text-ink">{trial.title}</p><p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">{trial.body}</p>{trial.credit && <p className="mt-1 text-[12px] text-ink-secondary">{trial.credit}</p>}</>}
              {account.credit && <p className="mt-2 text-[12px] text-ink-secondary">{cloudCreditLine(account.credit)}</p>}
              {trial?.action && <div className="mt-3"><button type="button" className="ui-button" onClick={() => {
                if (trial.action!.kind === "subscribe") { dispatch({ type: "openCloudAdd", source: "app_settings" }); }
                else void bridge?.openDashboard();
              }}>{trial.action.label}</button></div>}
            </section>}

            {usage && <section className="mt-4 rounded-xl border border-hairline/40 bg-card p-4" aria-labelledby="cloud-console-use">
              <div className="flex items-center gap-2"><Gauge size={16} className="text-ink-secondary" aria-hidden="true" /><h3 id="cloud-console-use" className="text-[14px] font-semibold text-ink">{t("cloudConsole.usageTitle")}</h3></div>
              <div className="mt-2">{usage.meters.map((meter) => <MeterRow key={meter.kind} meter={meter} />)}</div>
              <p className="mt-1 text-[12px] text-ink-tertiary">{t("cloudConsole.resets", { date: dateOf(usage.resetsAt) })}</p>
            </section>}

            <section className="mt-4" aria-labelledby="cloud-console-clouds">
              <div className="mb-2 flex items-center gap-2"><Cloud size={16} className="text-ink-secondary" aria-hidden="true" /><h3 id="cloud-console-clouds" className="text-[14px] font-semibold text-ink">{t("cloudConsole.clouds")}</h3><span className="text-[12px] text-ink-tertiary">{clouds.length}</span></div>
              {clouds.length === 0 ? <p className="rounded-xl bg-raised/50 px-4 py-4 text-[13px] text-ink-secondary">{t("cloudConsole.noClouds")}</p> :
                <ul className="grid gap-2 md:grid-cols-2">
                  {clouds.map((cloud) => <li key={cloud.id} data-cloud-entry={cloud.id} className="rounded-xl border border-hairline/40 bg-card p-3.5">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{cloud.name}</span>
                      {cloud.primary && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] text-accent-text">{t("cloudConsole.primary")}</span>}
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px]", cloud.status === "ready" ? "bg-success/10 text-success" : cloud.status === "payment_problem" || cloud.status === "ended" ? "bg-danger/10 text-danger" : "bg-raised text-ink-secondary")}>{t(CLOUD_STATUS[cloud.status])}</span>
                    </div>
                    <p className="mt-1 truncate text-[12px] text-ink-secondary">{[cloud.tier ? cloudPlanLabel(cloud.tier) : null, t(ROLE[cloud.role]), cloud.runsOn === "cloud" ? "MengBot Cloud" : t("cloudConsole.ownServer")].filter(Boolean).join(" · ")}</p>
                    {cloud.setup && <div className="mt-2"><div className="h-1.5 overflow-hidden rounded-full bg-inset"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.round((cloud.setup.progress ?? 0) * 100)}%` }} /></div><p className="mt-1 text-[11px] text-ink-tertiary">{cloud.setup.step ? t(STEP[cloud.setup.step]) : t("cloudConsole.setup")}</p></div>}
                  </li>)}
                </ul>}
            </section>

            {teams.length > 0 && <section className="mt-4" aria-labelledby="cloud-console-teams">
              <div className="mb-2 flex items-center gap-2"><Users size={16} className="text-ink-secondary" aria-hidden="true" /><h3 id="cloud-console-teams" className="text-[14px] font-semibold text-ink">{t("cloudConsole.teams")}</h3></div>
              <ul className="grid gap-2 md:grid-cols-2">{teams.map((team) => <li key={team.id} className="flex items-center gap-3 rounded-xl border border-hairline/40 bg-card p-3">
                <span className="flex size-8 items-center justify-center rounded-lg bg-inset text-ink-secondary"><Users size={14} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{team.name}</span>
                <span className="shrink-0 text-[11px] text-ink-tertiary">{t(ROLE[team.role])}{team.machine ? ` · ${t(MACHINE_TEXT[team.machine.status])}` : ""}</span>
              </li>)}</ul>
            </section>}

            <footer className="mt-5 flex flex-wrap items-center gap-2 border-t border-hairline/40 pt-4">
              <button type="button" className="ui-button gap-1.5" disabled={!bridge || busy === "orders"} onClick={() => run("orders", async () => { await openExternalLink(cloudAccountUrl()); })}>
                <ArrowUpRight size={13} aria-hidden="true" />{t("cloudConsole.accountPage")}
              </button>
              <a className="ui-button gap-1.5" href={siteUrl("pay", "/subscribe?source=client.app_pages")} target="_blank" rel="noreferrer"><Globe size={13} aria-hidden="true" />{t("cloudAccount.subscribe")}</a>
              <div className="ms-auto flex items-center gap-2">
                {!confirmOut ? <button type="button" className="ui-button text-danger" onClick={() => setConfirmOut(true)}>{t("cloudAccount.signOut")}</button> : <>
                  <span className="text-[12px] text-ink-secondary">{t("cloudConsole.signOutAsk")}</span>
                  <button type="button" className="ui-button" onClick={() => setConfirmOut(false)}>{t("cloudConsole.cancel")}</button>
                  <button type="button" className="ui-button text-danger" disabled={busy === "signout"} onClick={() => run("signout", async () => { await bridge?.signOut(); dispatch({ type: "showChat" }); showToast(t("cloudAccount.signedOut")); })}>{t("cloudAccount.signOut")}</button>
                </>}
              </div>
            </footer>
          </>}
          </div>
        </div>
    </main>;
}