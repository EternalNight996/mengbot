/**
 * The employee’s own card: who runs it, whether that is connected right now, which model it is on (the client’s
 * choice, never MengBot’s), and the folder it works in — the one field a person edits here.
 *
 * Nothing on this card is stored twice: the status is derived from the client’s own sessions and the last proof they
 * gave, so it cannot contradict what the app is doing.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MonitorSmartphone } from "lucide-react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { api, useStore, type Bot } from "@/state/store";
import { localizedRelativeTime } from "@/lib/relative-time";
import { clientDisplayName, clientLinkState, type ClientEmployeeKind } from "../../shared/client-employee";
import { clientInstall } from "@/lib/client-employee-link";
import { ClientEmployeeAvatar } from "./ClientEmployeeAvatar";

export interface EmployeeLink {
  state: "connected" | "disconnected";
  /** The version the client reports, when it reports one. */
  version: string | null;
  /** How many conversations it has here; null while nothing has been read. */
  sessions: number | null;
  lastActiveAt: number | null;
}

export interface ClientEmployeeFactsProps {
  name: string;
  kind: ClientEmployeeKind;
  /** Where the client’s own tool is, when the engine row knows a path. */
  path?: string | null;
  link: EmployeeLink;
  workspace: string | null;
  onReconnect?: () => void;
  onSaveWorkspace?: (folder: string) => void;
  saving?: boolean;
  saved?: boolean;
  error?: string | null;
}

/** “已连接 · v0.3.0-rc.3 · 会话 3 个”, or “已断开 · 重新连接”. */
function StatusRow({ link, onReconnect }: { link: EmployeeLink; onReconnect?: () => void }) {
  const connected = link.state === "connected";
  const detail = connected
    ? [link.version, link.sessions === null ? null : t("employee.status.sessions", { count: link.sessions })].filter(Boolean).join(" · ")
    : null;
  return (
    <div data-employee-status={link.state}
      className={cn("flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-2",
        connected ? "bg-success/10" : "bg-warning/10")}>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
        <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", connected ? "bg-success" : "bg-warning")} />
        <span className={cn("font-medium", connected ? "text-success" : "text-warning")}>
          {connected ? t("employee.status.connected") : t("employee.status.disconnected")}
        </span>
        {detail && <span className="min-w-0 text-ink-secondary">{detail}</span>}
      </span>
      {!connected && onReconnect && (
        <button type="button" data-employee-reconnect onClick={onReconnect}
          className="shrink-0 rounded-lg px-2 py-1 text-[12px] font-medium text-ink hover:bg-control">
          {t("employee.reconnect")}
        </button>
      )}
    </div>
  );
}

function FactRow({ label, children, testId }: { label: string; children: ReactNode; testId: string }) {
  return (
    <div data-employee-fact={testId} className="flex flex-col gap-0.5 border-t border-hairline/30 py-2 first:border-t-0">
      <span className="text-[11px] text-ink-tertiary">{label}</span>
      <span className="min-w-0 text-[12.5px] leading-5 text-ink-secondary">{children}</span>
    </div>
  );
}

/** The card as markup, every answer handed in. Both statuses are drawable without any request. */
export function ClientEmployeeFacts(props: ClientEmployeeFactsProps) {
  const client = clientDisplayName(props.kind);
  const [draft, setDraft] = useState<string | null>(null);
  const folder = draft ?? props.workspace ?? "";
  const changed = draft !== null && draft.trim() !== (props.workspace ?? "");
  return (
    <section data-client-employee-card={props.kind} className="flex flex-col gap-2 rounded-xl border border-hairline/50 bg-control/20 p-3">
      <header className="flex items-center gap-2.5">
        <ClientEmployeeAvatar kind={props.kind} size={40} label={props.name} />
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold text-ink">{props.name}</span>
          <span data-employee-kind-label className="mt-0.5 inline-block rounded-full bg-control px-1.5 py-0.5 text-[10px] text-ink-secondary">
            {t("employee.setup.title", { name: client })}
          </span>
        </span>
      </header>
      <StatusRow link={props.link} onReconnect={props.onReconnect} />
      <FactRow label={t("employee.card.execution")} testId="execution">
        <span className="flex flex-wrap items-center gap-x-1.5">
          <MonitorSmartphone size={12} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
          <span className="text-ink">{t("employee.card.executionValue", { name: client })}</span>
        </span>
        {props.path && <span className="mt-0.5 block break-all font-mono text-[10.5px] text-ink-tertiary">{props.path}</span>}
      </FactRow>
      <FactRow label={t("employee.type.models")} testId="model">
        <span data-employee-model className="text-ink">{t("employee.model.decided", { name: client })}</span>
        <span className="mt-0.5 block text-[11px] text-ink-tertiary">{t("employee.model.hint")}</span>
      </FactRow>
      <FactRow label={t("employee.folder.label")} testId="folder">
        <span className="flex flex-wrap items-center gap-1.5">
          <input data-employee-folder-input value={folder} spellCheck={false} disabled={props.saving || !props.onSaveWorkspace}
            onChange={(event) => setDraft(event.target.value)}
            aria-label={t("employee.folder.label")}
            className="min-w-0 flex-1 rounded-lg border border-hairline/50 bg-inset px-2 py-1 font-mono text-[11.5px] text-ink outline-none focus:border-accent-border disabled:opacity-70" />
          {props.onSaveWorkspace && (
            <button type="button" data-employee-folder-save disabled={!changed || props.saving}
              onClick={() => { if (draft !== null) props.onSaveWorkspace?.(draft.trim()); }}
              className="shrink-0 rounded-lg bg-control px-2 py-1 text-[11.5px] font-medium text-ink hover:bg-raised disabled:opacity-40">
              {props.saving ? t("employee.folder.saving") : props.saved ? t("employee.folder.saved") : t("employee.folder.save")}
            </button>
          )}
        </span>
        {props.error && <span data-employee-folder-error className="mt-1 block text-[11px] text-danger">{props.error}</span>}
      </FactRow>
    </section>
  );
}

/** How often the client’s own journals are read: cheap, and it never spawns its tool. */
export const EMPLOYEE_PROOF_MS = 15_000;

interface SessionsAnswer { sessions?: Array<{ lastActiveAt: number | null }> }

/**
 * The card the bot panel shows for a client employee. It reads the client’s session list as its proof, exactly like
 * the AI card does, and turns silence into “disconnected” after the shared 30-second window.
 */
export function ClientEmployeeCard({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const kind = (bot.clientKind ?? null) as ClientEmployeeKind | null;
  const install = kind ? clientInstall(state.instances, kind) : null;
  const [sessions, setSessions] = useState<number | null>(null);
  const [lastActiveAt, setLastActiveAt] = useState<number | null>(null);
  const [lastProofAt, setLastProofAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const instanceId = install?.instance?.instanceId ?? null;
  // The GUI employee is driven through the running desktop window; there is no CLI session journal or host probe to read.
  const gui = kind === "dshGui";

  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    if (!instanceId || gui) return undefined;
    alive.current = true;
    const beat = async () => {
      try {
        const listed = await api<SessionsAnswer>(`/api/instances/${encodeURIComponent(instanceId)}/desktop-sessions?diskOnly=1`);
        if (!alive.current) return;
        const rows = listed.sessions ?? [];
        setSessions(rows.length);
        setLastActiveAt(rows.reduce<number | null>((newest, row) => row.lastActiveAt !== null && (newest === null || row.lastActiveAt > newest) ? row.lastActiveAt : newest, null));
        setLastProofAt(Date.now());
      } catch {
        // Unreadable journals are no proof: the row says disconnected instead of guessing.
        if (alive.current) setLastProofAt(null);
      } finally {
        if (alive.current) setNow(Date.now());
      }
    };
    void beat();
    const timer = window.setInterval(() => { void beat(); }, EMPLOYEE_PROOF_MS);
    return () => { alive.current = false; window.clearInterval(timer); };
  }, [instanceId, gui]);

  if (!kind) return null;
  const link: EmployeeLink = gui
    ? { state: install?.installed ? "connected" : "disconnected", version: null, sessions: null, lastActiveAt: null }
    : {
        state: clientLinkState({ linked: true, installed: Boolean(install?.installed), lastProofAt, now }),
        version: install?.version ?? null,
        sessions,
        lastActiveAt,
      };

  const reconnect = async () => {
    if (!instanceId) return;
    setError(null);
    try {
      const answer = await api<{ ok?: boolean; code?: string; reason?: string; at?: number }>(
        `/api/instances/${encodeURIComponent(instanceId)}/desktop-host`,
        { method: "POST", body: JSON.stringify({}) },
      );
      if (!alive.current) return;
      if (answer?.ok) {
        setLastProofAt(answer.at ?? Date.now());
        setNow(Date.now());
      } else {
        setLastProofAt(null);
        setError(answer?.reason ?? t("employee.error.launchFailed"));
      }
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const saveWorkspace = async (folder: string) => {
    if (!folder) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await api<{ bot?: Bot }>(`/api/bots/${encodeURIComponent(bot.id)}`, { method: "PATCH", body: JSON.stringify({ clientWorkspace: folder }) });
      if (!alive.current) return;
      if (saved?.bot) dispatch({ type: "botPatched", bot: saved.bot });
      setSaved(true);
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  return (
    <ClientEmployeeFacts
      name={bot.name}
      kind={kind}
      path={install?.path ?? null}
      link={link}
      workspace={bot.clientWorkspace ?? null}
      onReconnect={gui ? undefined : () => void reconnect()}
      onSaveWorkspace={(folder) => void saveWorkspace(folder)}
      saving={saving}
      saved={saved}
      error={error}
    />
  );
}

/** “最近活动 2 分钟前”, for a card that shows the client’s last conversation. */
export function employeeLastActive(at: number | null): string | null {
  return at === null ? null : localizedRelativeTime(at, activeLocale());
}
