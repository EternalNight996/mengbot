/**
 * The one card standing for the DeepSeek Harness subscription **and** the desktop app that runs it.
 *
 * Two records, one visual unit: the head is the subscription (its sign-in, its version), the body is the app’s own
 * panel, and the middle is the choice between them — let the app host the turns, or run each one on a model from the
 * list. Hosting is a row of its own, so the card’s engine switch keeps meaning exactly one thing.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MonitorSmartphone, Play } from "lucide-react";

import { api, useStore, type ConfigStatus, type InstanceInfo } from "@/state/store";
import { cn } from "@/lib/cn";
import { t, activeLocale } from "@/lib/i18n";
import { localizedRelativeTime } from "@/lib/relative-time";
import { engineReady, EngineCard } from "./EngineLibrary";
import { DshDesktopEngine } from "./EngineDesktopApp";
import { ProviderToggle } from "./ProviderToggle";
import { Switch } from "./SettingsPrimitives";
import type { DeepSeekHarnessPair } from "@/lib/engine-merge";

/** A connection nobody proved for this long is not a connection: the app stops writing, the row says so. */
export const HOST_STALE_MS = 30_000;
/** How often the app’s journal folders are read while hosting: cheap, and it never spawns the CLI. */
export const HOST_HEARTBEAT_MS = 10_000;

export type DesktopHostFailure = "notInstalled" | "launchFailed" | "timeout";

export type DesktopHostStatus = "idle" | "connecting" | "connected" | "disconnected";

interface HostAnswer {
  ok: boolean;
  code: "connected" | DesktopHostFailure;
  reason?: string;
  cli: string | null;
  sessions?: number;
  lastActiveAt?: number | null;
  at: number;
}

interface SessionsAnswer { sessions?: Array<{ lastActiveAt: number | null }> }

/** The three failures, in the person’s words. A failure is never silent: the card says which one it was. */
export function hostFailureText(code: DesktopHostFailure): string {
  return code === "notInstalled" ? t("engines.merged.error.notInstalled")
    : code === "timeout" ? t("engines.merged.error.timeout")
      : t("engines.merged.error.launchFailed");
}

/** What the status row says, given the switch, the app and the last proof either of them gave. */
export function hostStatusOf(input: {
  hosted: boolean;
  launching: boolean;
  installed: boolean;
  lastProofAt: number | null;
  now: number;
}): DesktopHostStatus {
  if (input.launching) return "connecting";
  if (!input.hosted) return "idle";
  if (!input.installed) return "disconnected";
  const fresh = input.lastProofAt !== null && input.now - input.lastProofAt <= HOST_STALE_MS;
  return fresh ? "connected" : "disconnected";
}

function HostStatusLine({ status, sessions, lastActiveAt }: { status: DesktopHostStatus; sessions: number | null; lastActiveAt: number | null }) {
  const label = status === "connecting" ? t("engines.merged.state.connecting")
    : status === "connected" ? t("engines.merged.state.connected")
      : status === "disconnected" ? t("engines.merged.state.disconnected")
        : t("engines.merged.state.idle");
  const detail = status === "connected" && sessions !== null
    ? [t("engines.merged.sessions", { count: sessions }),
      lastActiveAt ? t("engines.merged.lastActive", { when: localizedRelativeTime(lastActiveAt, activeLocale()) }) : t("engines.merged.noRecentActivity")].join(" · ")
    : null;
  return (
    <p data-desktop-host-status={status} className={cn("mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-4",
      status === "connected" ? "text-success" : status === "connecting" ? "text-ink-secondary" : "text-ink-tertiary")}>
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full",
        status === "connected" ? "bg-success" : status === "connecting" ? "bg-warning" : "bg-control")} />
      <span className="font-medium">{label}</span>
      {detail && <span className="min-w-0 text-ink-secondary">{detail}</span>}
    </p>
  );
}

/** "Let the app host": the switch, the launch button, the connection row, and the two ways out. */
export function DesktopHostPanel({ desktop }: { desktop: InstanceInfo }) {
  const { state, dispatch } = useStore();
  const hosted = state.config?.ai?.clientHosted === true;
  const revision = state.config?.ai?.revision ?? 0;
  const [busy, setBusy] = useState<"toggle" | "launch" | "open" | null>(null);
  const [answer, setAnswer] = useState<HostAnswer | null>(null);
  const [lastProofAt, setLastProofAt] = useState<number | null>(null);
  const [sessions, setSessions] = useState<number | null>(null);
  const [lastActiveAt, setLastActiveAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);
  const installed = engineReady(desktop);

  useEffect(() => () => { alive.current = false; }, []);

  // While hosting, read the app’s journal folders: that is the heartbeat the 30-second window is measured on.
  useEffect(() => {
    if (!hosted) return undefined;
    alive.current = true;
    const beat = async () => {
      try {
        const listed = await api<SessionsAnswer>(`/api/instances/${encodeURIComponent(desktop.instanceId)}/desktop-sessions?diskOnly=1`);
        if (!alive.current) return;
        const rows = listed.sessions ?? [];
        setSessions(rows.length);
        setLastActiveAt(rows.reduce<number | null>((newest, row) => row.lastActiveAt !== null && (newest === null || row.lastActiveAt > newest) ? row.lastActiveAt : newest, null));
        setLastProofAt(Date.now());
      } catch {
        // The app’s own folders are unreadable: no proof, and the row says "disconnected" instead of guessing.
        if (alive.current) setLastProofAt(null);
      } finally {
        if (alive.current) setNow(Date.now());
      }
    };
    void beat();
    const timer = window.setInterval(() => { void beat(); }, HOST_HEARTBEAT_MS);
    return () => { alive.current = false; window.clearInterval(timer); };
  }, [hosted, desktop.instanceId]);

  const setHosted = async (next: boolean) => {
    if (busy) return;
    setBusy("toggle");
    setError(null);
    try {
      const saved = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ ai: { clientHosted: next, revision } }) });
      if (saved) dispatch({ type: "configStatus", config: saved });
      if (!next) {
        // Stopping hosting only stops showing its state: the person’s app keeps running, untouched.
        setLastProofAt(null);
        setSessions(null);
        setLastActiveAt(null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const launch = async () => {
    if (busy) return;
    setBusy("launch");
    setError(null);
    setAnswer(null);
    try {
      const result = await api<HostAnswer>(`/api/instances/${encodeURIComponent(desktop.instanceId)}/desktop-host`, { method: "POST", body: JSON.stringify({}) });
      if (!alive.current) return;
      setAnswer(result);
      if (result?.ok) {
        setLastProofAt(result.at ?? Date.now());
        setSessions(result.sessions ?? null);
        setLastActiveAt(result.lastActiveAt ?? null);
        setNow(Date.now());
      }
    } catch (cause) {
      // The request itself failed: that is the launch failing, not a silent no-op.
      setAnswer({ ok: false, code: "launchFailed", reason: cause instanceof Error ? cause.message : String(cause), cli: null, at: Date.now() });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const open = async () => {
    if (busy) return;
    setBusy("open");
    setError(null);
    try {
      const result = await api<{ ok: boolean; code?: DesktopHostFailure }>(`/api/instances/${encodeURIComponent(desktop.instanceId)}/desktop-open`, { method: "POST", body: JSON.stringify({}) });
      if (!result?.ok) setAnswer({ ok: false, code: result?.code ?? "launchFailed", cli: null, at: Date.now() });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const status = hostStatusOf({ hosted, launching: busy === "launch", installed, lastProofAt, now });
  const failure: DesktopHostFailure | null = answer && !answer.ok && answer.code !== "connected" ? answer.code : null;
  return (
    <div data-desktop-host className="mt-3 rounded-xl border border-hairline/40 bg-control/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2.5">
          <Switch checked={hosted} disabled={busy === "toggle"} aria-label={t("engines.merged.host")} data-desktop-host-switch="" onClick={() => void setHosted(!hosted)} />
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-ink">{t("engines.merged.host")}</span>
            <span className="mt-0.5 block text-[11px] leading-4 text-ink-tertiary">{t("engines.merged.hostHint")}</span>
          </span>
        </span>
        <button type="button" data-desktop-host-launch="" disabled={busy !== null} onClick={() => void launch()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-[12px] font-semibold text-white hover:brightness-110 disabled:opacity-50">
          {busy === "launch" ? <MonitorSmartphone size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
          {busy === "launch" ? t("engines.merged.state.connecting") : t("engines.merged.launch")}
        </button>
      </div>
      {hosted && <HostStatusLine status={status} sessions={sessions} lastActiveAt={lastActiveAt} />}
      {hosted && <p className="mt-1 text-[11px] leading-4 text-ink-tertiary">{t("engines.merged.statusHint")}</p>}
      {hosted && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" data-desktop-host-open="" disabled={busy !== null} onClick={() => void open()}
            className="rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-50">
            {t("engines.merged.openInApp")}
          </button>
          <button type="button" data-desktop-host-stop="" disabled={busy !== null} onClick={() => void setHosted(false)}
            className="rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-50">
            {t("engines.merged.unhost")}
          </button>
        </div>
      )}
      {failure && (
        <p role="alert" data-desktop-host-error={failure} className="mt-2 text-[11px] leading-4 text-danger">
          {hostFailureText(failure)}{answer?.reason && failure === "launchFailed" ? ` ${t("engines.merged.error.detail", { reason: answer.reason })}` : ""}
        </p>
      )}
      {error && <p role="alert" className="mt-1 text-[11px] leading-4 text-danger">{error}</p>}
      <p className="mt-2 text-[11px] leading-4 text-ink-tertiary">{t("engines.merged.launchNote")}</p>
    </div>
  );
}

/**
 * The merged card: one head, one host row, and both instances’ own panels underneath, unchanged. The subscription’s
 * body arrives as children, so the settings page keeps owning what each engine’s body is while this file draws one card.
 */
export function MergedDeepSeekCard({ pair, instances, bare = false, children }: {
  pair: DeepSeekHarnessPair;
  instances: readonly InstanceInfo[];
  bare?: boolean;
  /** The subscription instance’s own panel: sign-in, setup, model switches, advanced. */
  children?: ReactNode;
}) {
  const { subscription, desktop } = pair;
  const ready = engineReady(subscription) || engineReady(desktop);
  const version = subscription.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0]
    ?? desktop.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
  const hosted = useStore().state.config?.ai?.clientHosted === true;
  return (
    <EngineCard instance={subscription} bare={bare} switchHint={t("engines.merged.switchHint")} summary={{
      title: subscription.displayName,
      subtitle: version ? t("engines.merged.subtitle", { version }) : t("engines.merged.subtitleNoVersion"),
      ready,
      status: ready ? t("onboarding.engines.ready") : t("onboarding.engines.needsSetup"),
      action: hosted ? t("engines.merged.clientDecides") : t("engines.merged.pickHint"),
    }}>
      <p data-desktop-merge-note className="text-[12px] leading-relaxed text-ink-secondary">
        <span className="font-medium text-ink">{t("engines.merged.sameThing")}</span> {t("engines.merged.sameThingHint")}
      </p>
      <DesktopHostPanel desktop={desktop} />
      <div data-desktop-merge-subscription className="mt-3 border-t border-hairline/40 pt-3">
        {children}
      </div>
      <div data-desktop-merge-client className="mt-3 rounded-xl border border-hairline/40 bg-control/30 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold text-ink">{t("engines.merged.desktopTitle")}</span>
            <span className="mt-0.5 block text-[11px] leading-4 text-ink-tertiary">{t("engines.merged.desktopHint")}</span>
          </span>
          <ProviderToggle instance={desktop} title={desktop.displayName} />
        </div>
        <DshDesktopEngine instance={desktop} instances={instances} />
      </div>
    </EngineCard>
  );
}
