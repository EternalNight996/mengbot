import { useState } from "react";
import { AlertTriangle, Check, Copy, Download, ExternalLink, Loader2, MonitorSmartphone } from "lucide-react";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";
import { samePathText } from "../../shared/same-path";
import { ConfirmDialog } from "./ConfirmDialog";
import { RefreshEngines } from "./EngineLibrary";

/** One row of `GET /api/instances/:id/desktop-sessions`: a session the desktop app has on this computer. */
interface DesktopSessionRow {
  sessionId: string;
  cwd: string;
  lastActiveAt: number | null;
  firstMessage: string | null;
  source: "both" | "acp" | "disk";
}

interface DesktopSessionsAnswer { cli: string | null; sessions: DesktopSessionRow[]; acpError: string | null }

const DESKTOP_KIND = "dshDesktop";

/** The other engine card that already runs this exact executable, if one does: two cards for one program would share
 *  one sign-in and one set of settings, so the person is told which to keep. */
export function sameExecutableEngine(instance: InstanceInfo, instances: readonly InstanceInfo[]): InstanceInfo | null {
  const path = instance.cli ?? instance.cliDefault ?? null;
  if (!path) return null;
  for (const other of instances) {
    if (other.instanceId === instance.instanceId) continue;
    if (other.driverKind === instance.driverKind && samePathText(other.cli ?? other.cliDefault ?? null, path)) return other;
    if ((other.cliCandidates ?? []).some((candidate) => samePathText(candidate, path))) return other;
  }
  return null;
}

function sessionTime(at: number | null): string {
  if (!at) return t("engineSetup.desktop.sessionUnknownTime");
  return new Date(at).toLocaleString([], { dateStyle: "short", timeStyle: "short" });
}

/** The sessions the app has here: listed, never opened. Reading them is one GET; nothing is resumed or written. */
function DesktopSessions({ instance }: { instance: InstanceInfo }) {
  // Who a session belongs to: an employee's own folder means MengBot sent that work; anything else was typed in the
  // desktop app by the person. Read from the bots' workspaces, so the list says which is which at a glance.
  const bots = useStore().state.bots;
  const employeeOf = (cwd: string): string | null => {
    if (!cwd) return null;
    const owner = bots.find((bot) => bot.clientKind === DESKTOP_KIND && Boolean(bot.clientWorkspace) && samePathText(bot.clientWorkspace, cwd));
    return owner?.name ?? null;
  };
  const [rows, setRows] = useState<DesktopSessionRow[] | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [takeover, setTakeover] = useState<DesktopSessionRow | null>(null);
  const load = async () => {
    setBusy(true);
    setReason(null);
    try {
      const answer = await api<DesktopSessionsAnswer>(`/api/instances/${encodeURIComponent(instance.instanceId)}/desktop-sessions`);
      setRows(answer.sessions ?? []);
      if (answer.acpError) setReason(answer.acpError);
    } catch (cause) {
      setRows([]);
      setReason(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const copy = async (sessionId: string) => {
    const result = await copyText(sessionId);
    if (result === "empty") return;
    setCopied(sessionId);
    window.setTimeout(() => setCopied((current) => (current === sessionId ? null : current)), 2000);
  };
  return (
    <div data-desktop-sessions className="mt-3 border-t border-hairline/40 pt-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">{t("engineSetup.desktop.sessionsTitle")}</div>
          <p className="mt-0.5 text-[11px] leading-4 text-ink-tertiary">{t("engineSetup.desktop.sessionsHint")}</p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}
          className="shrink-0 rounded-lg bg-control px-2.5 py-1.5 text-[12px] font-medium text-ink hover:bg-raised-hover disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : t("engineSetup.desktop.showSessions")}
        </button>
      </div>
      {reason && <p role="status" className="mt-2 text-[11px] leading-4 text-warning">{t("engineSetup.desktop.sessionsFailed", { reason })}</p>}
      {rows !== null && rows.length === 0 && !reason && <p className="mt-2 text-[12px] text-ink-tertiary">{t("engineSetup.desktop.sessionsEmpty")}</p>}
      {rows !== null && rows.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {rows.map((row) => (
            <li key={row.sessionId} data-desktop-session={row.sessionId} className="rounded-lg border border-hairline/40 bg-app px-2.5 py-2">
              <div className="flex min-w-0 items-start justify-between gap-2">
                <p dir="auto" className="min-w-0 flex-1 text-[12px] leading-4 text-ink">
                  {row.firstMessage ?? t("engineSetup.desktop.sessionNoMessage")}
                </p>
                <button type="button" onClick={() => void copy(row.sessionId)} title={row.sessionId}
                  aria-label={t("engineSetup.desktop.copyId")}
                  className="flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[11px] text-ink-secondary hover:bg-control hover:text-ink">
                  {copied === row.sessionId ? <Check size={11} className="text-success" aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                  {copied === row.sessionId ? t("engineSetup.desktop.copied") : t("engineSetup.desktop.copyId")}
                </button>
              </div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-tertiary">
                {(() => {
                  const owner = employeeOf(row.cwd);
                  return (
                    <span data-session-owner={owner ? "employee" : "client"}
                      className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", owner ? "bg-accent/15 text-accent" : "bg-control text-ink-secondary")}>
                      {owner ? t("engineSetup.desktop.sessionFromEmployee", { name: owner }) : t("engineSetup.desktop.sessionFromClient")}
                    </span>
                  );
                })()}
                <span className="tabular-nums">{sessionTime(row.lastActiveAt)}</span>
                {row.cwd && <span dir="ltr" className="min-w-0 truncate font-mono" title={row.cwd}>{row.cwd}</span>}
                <button type="button" onClick={() => setTakeover(row)}
                  className="ms-auto rounded px-1 text-[11px] font-medium text-ink-secondary hover:bg-control hover:text-ink">
                  {t("engineSetup.desktop.takeover")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {rows !== null && rows.length > 0 && (
        <p className="mt-2 text-[11px] tabular-nums text-ink-tertiary">{t("engineSetup.desktop.sessionCount", { count: rows.length })}</p>
      )}
      {/* The safety valve: nothing in this build continues a session, and the person is told exactly that before they
          acknowledge the conflict a takeover would create. */}
      <ConfirmDialog
        open={takeover !== null}
        title={t("engineSetup.desktop.takeoverTitle")}
        body={<span className="whitespace-pre-line">{t("engineSetup.desktop.takeoverBody")}</span>}
        confirmLabel={t("engineSetup.desktop.takeoverConfirm")}
        tone="neutral"
        onCancel={() => setTakeover(null)}
        onConfirm={() => setTakeover(null)}
      />
    </div>
  );
}

/** The desktop app's own card body: installed or not, which executable it runs, and the sessions it holds here. */
export function DshDesktopEngine({ instance, instances }: { instance: InstanceInfo; instances: readonly InstanceInfo[] }) {
  if (instance.driverKind !== DESKTOP_KIND) return null;
  const ready = instance.snapshot.state === "available" && Boolean(instance.snapshot.version?.trim());
  const path = instance.cliDefault || instance.cli || "";
  const same = sameExecutableEngine(instance, instances);
  const docsUrl = instance.install?.docsUrl;
  return (
    <div data-desktop-engine className={cn("mt-3 rounded-xl border border-hairline/40 bg-control/30 p-3")}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-inset text-ink-secondary">
          {ready ? <MonitorSmartphone size={14} /> : <AlertTriangle size={14} />}
        </span>
        <div className="min-w-0 flex-1">
          {ready ? (
            <p className="text-[12px] leading-relaxed text-ink-secondary">
              {t("engineSetup.desktop.cliLine", { path })}
            </p>
          ) : (
            <p className="text-[12px] leading-relaxed text-ink">{t("engineSetup.desktop.notInstalled")}</p>
          )}
          {ready && instance.snapshot.version && (
            <p className="mt-1 text-[11px] tabular-nums text-ink-tertiary">v{instance.snapshot.version}</p>
          )}
          {ready && <p className="mt-1 text-[11px] leading-4 text-ink-tertiary">{t("engineSetup.desktop.modelNote")}</p>}
        </div>
      </div>
          {same && (
            <p data-desktop-same-executable className="mt-2 text-[11px] leading-4 text-warning">
              {t("engineSetup.desktop.sameExecutable", { name: same.displayName, path })}
            </p>
          )}
          {!ready && instance.snapshot.reason && (
            <details data-desktop-reason className="mt-2 text-[11px] leading-4 text-ink-tertiary">
              <summary className="cursor-pointer select-none hover:text-ink-secondary">{t("engineSetup.details")}</summary>
              <p className="mt-1 whitespace-pre-wrap">{instance.snapshot.reason}</p>
            </details>
          )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {docsUrl && (
          <a href={docsUrl} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-[12px] font-semibold text-white hover:brightness-110">
            <Download size={12} aria-hidden="true" /> {t("engineSetup.desktop.download")}
          </a>
        )}
        <RefreshEngines key={instance.instanceId} />
        {!ready && docsUrl && (
          <a href={docsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
            <ExternalLink size={11} aria-hidden="true" /> {t("engineSetup.viewGuide")}
          </a>
        )}
      </div>
      {ready && <DesktopSessions instance={instance} />}
    </div>
  );
}
