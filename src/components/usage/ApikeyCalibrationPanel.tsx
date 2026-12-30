// Independent authoritative panel fed by the server-side apikey calibration snapshot. The renderer never sees the
// account token and never calls apikey directly: this component only rereads the local snapshot route.
import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Loader2, Plug, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { activeLocale, documentLanguage, t } from "@/lib/i18n";
import { api } from "@/state/store";
import type { LocaleKey } from "@/locales";
import type { ApikeyCalibrationErrorCode, ApikeyCalibrationItem, ApikeyUsageSnapshot } from "../../../shared/apikey-usage";

/** Only rereads the local snapshot; upstream apikey is still polled by the server every 1–5 minutes. */
export const APIKEY_CALIBRATION_POLL_MS = 20_000;
export const APIKEY_CALIBRATION_VISIBLE_ROWS = 50;

type Tone = "ok" | "info" | "warn" | "bad" | "muted";

const TONE_BADGE: Record<Tone, string> = {
  ok: "bg-success/12 text-success",
  info: "bg-accent/12 text-accent",
  warn: "bg-warning/15 text-warning",
  bad: "bg-danger/12 text-danger",
  muted: "bg-raised text-ink-secondary",
};

const ERROR_KEYS: Record<ApikeyCalibrationErrorCode, LocaleKey> = {
  not_connected: "apikeyCal.disabled",
  unsupported_credential: "apikeyCal.disabledUnsupported",
  not_our_gateway: "apikeyCal.error.not_our_gateway",
  network: "apikeyCal.error.network",
  timeout: "apikeyCal.error.timeout",
  aborted: "apikeyCal.error.aborted",
  unauthorized: "apikeyCal.authHint",
  forbidden: "apikeyCal.authHint",
  rate_limited: "apikeyCal.error.rate_limited",
  server_error: "apikeyCal.error.server_error",
  http_error: "apikeyCal.error.http_error",
  bad_response: "apikeyCal.error.bad_response",
};

const STATUS_KEYS: Record<ApikeyUsageSnapshot["status"], { key: LocaleKey; tone: Tone }> = {
  idle: { key: "apikeyCal.status.idle", tone: "muted" },
  connecting: { key: "apikeyCal.status.connecting", tone: "info" },
  ok: { key: "apikeyCal.status.ok", tone: "ok" },
  auth_failed: { key: "apikeyCal.status.auth_failed", tone: "bad" },
  error: { key: "apikeyCal.status.error", tone: "bad" },
  disabled: { key: "apikeyCal.status.disabled", tone: "muted" },
};

function errorKey(snapshot: ApikeyUsageSnapshot): LocaleKey {
  return snapshot.errorCode ? ERROR_KEYS[snapshot.errorCode] : "apikeyCal.error.unknown";
}

/** Snapshot status as a badge: failures that still hold last-good rows say so explicitly. */
export function calibrationStatusView(snapshot: ApikeyUsageSnapshot): { key: LocaleKey; tone: Tone } {
  if (snapshot.status === "error" && snapshot.lastSuccessAt && snapshot.items.length > 0) return { key: "apikeyCal.status.errorRetained", tone: "bad" };
  return STATUS_KEYS[snapshot.status];
}

export function formatCalibrationTime(value: string | null | undefined): string {
  if (!value) return "—";
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString(documentLanguage(activeLocale()), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });
}

/** Dreamcoins as apikey reports them: up to four decimals, no invented precision. */
export function formatDreamcoins(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return String(Number(value.toFixed(4)));
}

/** Authoritative CNY supplied by apikey (the API's cny field), not the local USD estimate conversion. */
export function formatAuthoritativeCny(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (value !== 0 && Math.abs(value) < 0.01) return `¥${value.toFixed(4)}`;
  return `¥${value.toFixed(2)}`;
}

function quantityText(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1_000) / 1_000);
}

function capabilityKey(capability: string): LocaleKey | null {
  switch (capability.toLowerCase()) {
    case "chat": return "apikeyCal.kind.chat";
    case "image": return "apikeyCal.kind.image";
    case "video": return "apikeyCal.kind.video";
    case "tts": return "apikeyCal.kind.tts";
    case "asr": return "apikeyCal.kind.asr";
    case "realtime": return "apikeyCal.kind.realtime";
    default: return null;
  }
}

/** What was metered: chat input/output tokens, image count, requested video seconds, or the other media measure. */
export function calibrationUsageText(item: ApikeyCalibrationItem): string {
  const capability = item.capability.toLowerCase();
  if (item.recordType === "chat" || capability === "chat") {
    return `${t("apikeyCal.kind.chat")} · ${t("apikeyCal.chat.tokens", { input: String(item.inputTokens), output: String(item.outputTokens) })}`;
  }
  const label = capabilityKey(capability);
  const name = label ? t(label) : (item.capability || t("apikeyCal.kind.other"));
  const quantity = item.quantity === null ? null : quantityText(item.quantity);
  let detail: string;
  if (capability === "image") detail = quantity !== null ? t("apikeyCal.image.qty", { count: quantity }) : t("apikeyCal.image.qtyUnknown");
  else if (capability === "video") detail = quantity !== null ? t("apikeyCal.video.qty", { seconds: quantity }) : t("apikeyCal.video.qtyUnknown");
  else detail = quantity !== null ? `${quantity}${item.unit ? ` ${item.unit}` : ""}` : "";
  return [name, detail, item.tier ? t("apikeyCal.tier", { tier: item.tier }) : ""].filter(Boolean).join(" · ");
}

const MEDIA_STATUS: Record<string, { key: LocaleKey; tone: Tone }> = {
  charged: { key: "apikeyCal.mediaStatus.charged", tone: "ok" },
  settled: { key: "apikeyCal.mediaStatus.settled", tone: "ok" },
  refunded: { key: "apikeyCal.mediaStatus.refunded", tone: "ok" },
  estimated: { key: "apikeyCal.mediaStatus.estimated", tone: "warn" },
  underpaid_due: { key: "apikeyCal.mediaStatus.underpaid_due", tone: "bad" },
  uncollected: { key: "apikeyCal.mediaStatus.uncollected", tone: "bad" },
  failed_unrefunded: { key: "apikeyCal.mediaStatus.failed_unrefunded", tone: "bad" },
  failed: { key: "apikeyCal.mediaStatus.failed", tone: "muted" },
  adjustment_only: { key: "apikeyCal.mediaStatus.adjustment_only", tone: "warn" },
};

/** Server status codes mapped to the local language; unknown codes stay visible instead of guessed. */
export function calibrationItemStatus(item: ApikeyCalibrationItem): { label: string; tone: Tone } {
  if (item.recordType === "media") {
    const known = MEDIA_STATUS[item.status];
    if (known) return { label: t(known.key), tone: known.tone };
    return { label: item.status || t("apikeyCal.mediaStatus.unknown"), tone: "muted" };
  }
  const status = item.status.toLowerCase();
  const code = item.statusCode ?? 0;
  if (status === "success" || status === "ok" || status === "succeeded" || status === "completed" || (!status && code >= 200 && code < 300)) return { label: t("apikeyCal.chatStatus.ok"), tone: "ok" };
  if (status === "error" || status === "failed" || status === "fail" || status === "failure" || code >= 400) return { label: t("apikeyCal.chatStatus.failed"), tone: "bad" };
  if (status === "timeout" || status === "timed_out") return { label: t("apikeyCal.chatStatus.timeout"), tone: "warn" };
  if (status === "cancelled" || status === "canceled" || status === "aborted" || status === "client_closed") return { label: t("apikeyCal.chatStatus.cancelled"), tone: "warn" };
  if (status === "pending" || status === "running") return { label: t("apikeyCal.chatStatus.pending"), tone: "muted" };
  return { label: item.status || t("apikeyCal.chatStatus.unknown"), tone: "muted" };
}

/** Reads the local snapshot now, every 20 seconds and whenever the window/tab becomes visible again. */
export function useApikeyCalibrationSnapshot(): { snapshot: ApikeyUsageSnapshot | null; error: string | null } {
  const [snapshot, setSnapshot] = useState<ApikeyUsageSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    const load = () => {
      if (inFlight) return;
      inFlight = true;
      void api<ApikeyUsageSnapshot>("/api/usage/apikey").then((next) => {
        if (alive) { setSnapshot(next); setError(null); }
      }).catch((cause: unknown) => {
        if (alive) setError(cause instanceof Error ? cause.message : String(cause));
      }).finally(() => { inFlight = false; });
    };
    const timer = window.setInterval(load, APIKEY_CALIBRATION_POLL_MS);
    const onFocus = () => { if (document.visibilityState !== "hidden") load(); };
    const onVisibility = () => { if (document.visibilityState === "visible") load(); };
    load();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return { snapshot, error };
}

function Header({ children, basis = "ledger-net" }: { children?: ReactNode; basis?: string }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <ShieldCheck size={16} className="shrink-0 text-success" aria-hidden />
        <h3 className="text-[15px] font-semibold leading-snug text-ink">{t("apikeyCal.title")}</h3>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-md bg-success/12 px-2 py-0.5 text-[11px] font-medium text-success">{t("apikeyCal.badge")}</span>
        <span className="rounded-md bg-raised px-2 py-0.5 font-mono text-[11px] text-ink-secondary" data-testid="apikey-cal-basis">{basis}</span>
        {children}
      </div>
    </header>
  );
}

/** Pure presentation: tests render it from a fixture snapshot without timers or network. */
export function ApikeyCalibrationPanel({ snapshot, localError = null }: { snapshot: ApikeyUsageSnapshot | null; localError?: string | null }) {
  if (!snapshot) {
    return (
      <section className="rounded-2xl border border-hairline/50 bg-card p-4 sm:p-5" data-testid="apikey-calibration" aria-label={t("apikeyCal.title")}>
        <Header>
          <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-medium", localError ? TONE_BADGE.bad : TONE_BADGE.info)} data-testid="apikey-cal-status">
            {t(localError ? "apikeyCal.status.error" : "apikeyCal.status.connecting")}
          </span>
        </Header>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t("apikeyCal.scopeNote")}</p>
        {localError
          ? <p role="alert" className="mt-3 text-[12px] text-danger">{t("apikeyCal.localError", { error: localError })}</p>
          : <p className="mt-3 flex items-center gap-2 text-[12px] text-ink-secondary"><Loader2 size={13} className="animate-spin" />{t("apikeyCal.loading")}</p>}
      </section>
    );
  }
  if (snapshot.status === "disabled") {
    // Non-aggregate users (not connected, a manual credential, or an unlisted gateway) get a quiet local-only note:
    // no authoritative header, no green shield, no "actually charged" badge and no ledger-net tag.
    const reason = snapshot.errorCode;
    const unsupported = reason === "unsupported_credential" || reason === "not_our_gateway";
    return (
      <section className="rounded-2xl border border-hairline/50 bg-card p-4 sm:p-5" data-testid="apikey-calibration" data-status="disabled" data-mode="local-only" aria-label={t("apikeyCal.localOnly.title")}>
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Plug size={16} className="shrink-0 text-ink-tertiary" aria-hidden />
            <h3 className="text-[15px] font-semibold leading-snug text-ink">{t("apikeyCal.localOnly.title")}</h3>
          </div>
          <span className="rounded-md bg-raised px-2 py-0.5 text-[11px] font-medium text-ink-secondary" data-testid="apikey-cal-status">{t("apikeyCal.localOnly.badge")}</span>
        </header>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary" data-testid="apikey-cal-disabled">{t("apikeyCal.localOnly.body")}</p>
        {unsupported && (
          <p className="mt-1.5 text-[12px] leading-relaxed text-ink-tertiary" data-testid="apikey-cal-disabled-reason">
            {t(reason === "unsupported_credential" ? "apikeyCal.localOnly.unsupported" : "apikeyCal.localOnly.gateway")}
          </p>
        )}
        {localError && (
          <p role="status" className="mt-2 rounded-lg bg-raised px-3 py-2 text-[12px] leading-relaxed text-ink-secondary" data-testid="apikey-cal-local-error">{t("apikeyCal.localErrorStale", { error: localError })}</p>
        )}
      </section>
    );
  }
  const view = calibrationStatusView(snapshot);
  const status = snapshot.status;
  const hasRows = snapshot.items.length > 0;
  const visibleRows = snapshot.items.slice(0, APIKEY_CALIBRATION_VISIBLE_ROWS);
  const minutes = snapshot.intervalMs / 60_000;
  const interval = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1);
  return (
    <section className="rounded-2xl border border-hairline/50 bg-card p-4 sm:p-5" data-testid="apikey-calibration" aria-label={t("apikeyCal.title")} data-status={status}>
      <Header basis={snapshot.basis}>
        <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-medium", TONE_BADGE[view.tone])} data-testid="apikey-cal-status">{t(view.key)}</span>
      </Header>
      {localError && (
        <p role="status" className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-[12px] leading-relaxed text-warning" data-testid="apikey-cal-local-error">{t("apikeyCal.localErrorStale", { error: localError })}</p>
      )}
      <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t("apikeyCal.scopeNote")}</p>

      <>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-secondary">
            <span><span className="text-ink-tertiary">{t("apikeyCal.lastSuccessLabel")}</span>{" "}<span className="tabular-nums text-ink" data-testid="apikey-cal-last-success">{formatCalibrationTime(snapshot.lastSuccessAt)}</span></span>
            <span><span className="text-ink-tertiary">{t("apikeyCal.nextSyncLabel")}</span>{" "}<span className="tabular-nums text-ink" data-testid="apikey-cal-next-sync">{formatCalibrationTime(snapshot.nextSyncAt)}</span></span>
            <span className="text-ink-tertiary">{t("apikeyCal.interval", { minutes: interval })}</span>
            {snapshot.accountOrigin && <span className="break-all text-ink-tertiary" data-testid="apikey-cal-origin">{t("apikeyCal.sourceOrigin", { origin: snapshot.accountOrigin })}</span>}
          </div>

          {status === "auth_failed" && (
            <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-danger/10 px-3 py-2 text-[12px] leading-relaxed text-danger">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />{t("apikeyCal.authHint")}
            </p>
          )}
          {status === "error" && (
            <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-danger/10 px-3 py-2 text-[12px] leading-relaxed text-danger">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />{t(errorKey(snapshot))}
            </p>
          )}
          {status === "connecting" && !hasRows && (
            <p className="mt-3 flex items-center gap-2 text-[12px] text-ink-secondary"><Loader2 size={13} className="animate-spin" />{t("apikeyCal.loading")}</p>
          )}
          {snapshot.stale && hasRows && status !== "ok" && (
            <p className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-[12px] leading-relaxed text-warning" data-testid="apikey-cal-stale">{t("apikeyCal.stale")}</p>
          )}

          {(status === "ok" || hasRows) && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-secondary">
              <span data-testid="apikey-cal-total">
                {snapshot.total !== null && snapshot.counts
                  ? t("apikeyCal.total", { total: String(snapshot.total), chat: String(snapshot.counts.chat), media: String(snapshot.counts.media) })
                  : t("apikeyCal.totalUnknown")}
              </span>
              <span className="text-ink-tertiary" data-testid="apikey-cal-fetched">{t("apikeyCal.fetched", { count: String(snapshot.items.length), pages: String(snapshot.fetchedPages) })}</span>
            </div>
          )}
          {!snapshot.complete && (status === "ok" || hasRows) && (
            <p className="mt-1.5 text-[12px] leading-relaxed text-warning" data-testid="apikey-cal-partial">{t("apikeyCal.partial", { count: String(snapshot.items.length) })}</p>
          )}

          {hasRows ? (
            <div className="mt-3">
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h4 className="text-[13px] font-medium text-ink">{t("apikeyCal.listTitle")}</h4>
                <span className="text-[11px] text-ink-tertiary">{t("apikeyCal.listShowing", { shown: String(visibleRows.length), fetched: String(snapshot.items.length) })}</span>
              </div>
              <div className="max-h-[22rem] overflow-auto rounded-lg border border-hairline/40" data-testid="apikey-cal-list">
                <table className="w-full min-w-[760px] border-collapse text-left text-[12px]">
                  <thead className="sticky top-0 z-10 bg-card text-[11px] font-medium uppercase tracking-[0.06em] text-ink-secondary">
                    <tr className="border-b border-hairline/50">
                      <th scope="col" className="whitespace-nowrap px-3 py-2">{t("apikeyCal.col.time")}</th>
                      <th scope="col" className="px-3 py-2">{t("apikeyCal.col.type")}</th>
                      <th scope="col" className="px-3 py-2">{t("apikeyCal.col.model")}</th>
                      <th scope="col" className="px-3 py-2">{t("apikeyCal.col.status")}</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-2 text-right">{t("apikeyCal.col.points")}</th>
                      <th scope="col" className="whitespace-nowrap px-3 py-2 text-right">{t("apikeyCal.col.cny")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((item) => {
                      const state = calibrationItemStatus(item);
                      const model = item.model?.trim() ?? "";
                      const legacy = item.recordType === "media" && !model;
                      return (
                        <tr key={item.id} className="border-b border-hairline/25 align-top last:border-b-0" data-testid="apikey-cal-row" data-record-type={item.recordType} data-status={item.status}>
                          <td className="whitespace-nowrap px-3 py-2 align-top tabular-nums text-ink-secondary">{formatCalibrationTime(item.at)}</td>
                          <td className="min-w-[10rem] px-3 py-2 align-top text-ink">
                            <div className="leading-snug">{calibrationUsageText(item)}</div>
                            {item.taskId && <div className="mt-0.5 break-all text-[11px] leading-snug text-ink-tertiary" title={item.taskId}>{t("apikeyCal.task", { task: item.taskId })}</div>}
                          </td>
                          <td className="min-w-[10rem] max-w-[16rem] px-3 py-2 align-top leading-snug">
                            {legacy
                              ? <span className="break-words text-warning [overflow-wrap:anywhere]" data-testid="apikey-cal-legacy-model">{t("apikeyCal.model.legacy")}</span>
                              : <span className="break-words text-ink [overflow-wrap:anywhere]" title={model || undefined} data-testid="apikey-cal-model">{model || t("apikeyCal.model.unknown")}</span>}
                          </td>
                          <td className="px-3 py-2 align-top">
                            <span className={cn("inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium leading-snug", TONE_BADGE[state.tone])}>{state.label}</span>
                            {item.recordType === "media" && item.refundedPoints > 0 && (
                              <div className="mt-0.5 whitespace-nowrap text-[11px] text-ink-tertiary">{t("apikeyCal.refunded", { points: formatDreamcoins(item.refundedPoints) })}</div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums text-ink">{formatDreamcoins(item.chargedPoints)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums text-ink-secondary">{formatAuthoritativeCny(item.cny)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : status === "ok" ? (
            <p className="mt-3 text-[12px] text-ink-secondary" data-testid="apikey-cal-empty">{t("apikeyCal.empty")}</p>
          ) : null}
          {status === "error" && !hasRows && <p className="mt-2 text-[11px] text-ink-tertiary">{t("apikeyCal.retryHint")}</p>}
      </>
    </section>
  );
}

/** Connected wrapper used by the Usage page: polls only this machine's snapshot route. */
export function ApikeyCalibrationPanelLive() {
  const { snapshot, error } = useApikeyCalibrationSnapshot();
  return <ApikeyCalibrationPanel snapshot={snapshot} localError={error} />;
}
