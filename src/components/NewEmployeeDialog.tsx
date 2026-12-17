/**
 * 新建员工: the one place where an employee is made.
 *
 * Three kinds are listed and only the kinds that can really connect are offered: a MengBot employee (the ordinary
 * bot, unchanged), a DeepSeek Harness employee (a bot whose turns the app on this computer runs), and Codex, which
 * this release lists and does not connect. Picking the desktop kind checks the app first — installing, then the
 * employee — because a desktop employee without its app is a row that cannot work.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Download, Loader2, RefreshCw, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api, useStore, type Bot } from "@/state/store";
import {
  clientDisplayName,
  clientEmployeeName,
  isWiredClientKind,
  type ClientEmployeeKind,
} from "../../shared/client-employee";
import { clientInstall, probeFailureKey, type ClientInstall } from "@/lib/client-employee-link";
import { ClientEmployeeAvatar } from "./ClientEmployeeAvatar";

export type KindChoice = "mengbot" | ClientEmployeeKind;

export interface EmployeeProbeResult {
  ok?: boolean;
  code?: "connected" | "notInstalled" | "launchFailed" | "timeout";
  reason?: string;
}

export interface NewEmployeeFlowProps {
  /** Which client this computer has, and where. */
  install: ClientInstall;
  /** The desktop-window engine (deepseek 桌面端 GUI): running window detected by the server, not a CLI install. */
  guiInstall?: ClientInstall;
  kind: KindChoice;
  onKind: (kind: KindChoice) => void;
  name: string;
  onName: (name: string) => void;
  /** The folder as typed; empty means “the one its client defaults to”, which is shown as the placeholder. */
  folder: string;
  onFolder: (folder: string) => void;
  /** The folder the server will pick when none is typed. */
  suggestedFolder: string;
  busy: boolean;
  /** Why the last create or check failed, already worded. */
  error?: string | null;
  /** How far creation has got: which step is running and the bar's percentage. Absent when nothing is being made. */
  progress?: { step: "create" | "workspace" | "hello"; percent: number } | null;
  onCreate: () => void;
  onCheck: () => void;
  /** MengBot employees go on through the ordinary new-bot dialog. */
  onMengbot: () => void;
}

const CARD = "flex min-w-0 flex-1 basis-[220px] flex-col gap-2 rounded-xl border p-4 text-left transition-colors";
const CARD_ON = "border-accent bg-accent/[0.06]";
const CARD_OFF = "border-hairline/50 bg-control/20 hover:bg-control/40";

/** One type card: the mark, the name, and the three facts that decide it. */
function KindCard({ selected, disabled, onSelect, mark, title, subtitle, rows, footnote, notWired, testId }: {
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  mark: ReactNode;
  title: string;
  subtitle: string;
  rows: Array<[string, string]>;
  footnote?: string;
  notWired?: string;
  testId: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-disabled={disabled ? true : undefined}
      disabled={disabled}
      data-employee-type={testId}
      data-employee-type-disabled={disabled ? "" : undefined}
      onClick={disabled ? undefined : onSelect}
      className={cn(CARD, selected && !disabled ? CARD_ON : CARD_OFF, disabled && "cursor-not-allowed opacity-60")}
    >
      <span className="flex items-center gap-2.5">
        {mark}
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold text-ink">{title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-control px-1.5 py-0.5 text-[10px] text-ink-secondary">{subtitle}</span>
            {notWired && <span data-employee-type-not-wired className="rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] text-warning">{notWired}</span>}
          </span>
        </span>
        {selected && !disabled && <Check size={14} aria-hidden="true" className="ml-auto shrink-0 text-accent" />}
      </span>
      <span className="mt-1 flex flex-col gap-1">
        {rows.map(([label, value]) => (
          <span key={label} className="flex items-baseline gap-2 text-[11.5px] leading-4">
            <span className="w-[52px] shrink-0 text-ink-tertiary">{label}</span>
            <span className="min-w-0 text-ink-secondary">{value}</span>
          </span>
        ))}
      </span>
      {footnote && <span className="mt-1 text-[11px] leading-4 text-ink-tertiary">{footnote}</span>}
    </button>
  );
}

/**
 * The whole creation flow as markup, with every answer handed in: what the type cards say, whether the create
 * button can exist at all, and what the last check said. A person’s install is the only gate, and it is visible.
 */
export function NewEmployeeFlow(props: NewEmployeeFlowProps) {
  const desktop = props.kind === "dshDesktop" || props.kind === "dshGui" || props.kind === "codexDesktop" ? props.kind : null;
  const client = desktop ? clientDisplayName(desktop) : null;
  const wired = desktop ? isWiredClientKind(desktop) : false;
  const guiInstall: ClientInstall = props.guiInstall ?? { instance: null, installed: false, version: null, path: null, downloadUrl: null };
  const install = props.kind === "dshGui" ? guiInstall : props.install;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
      <section data-employee-types>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-ink">{t("employee.type.title")}</h3>
          <span className="text-[11px] text-ink-tertiary">{t("employee.type.hint")}</span>
        </div>
        <div role="radiogroup" aria-label={t("employee.type.title")} className="mt-2 flex flex-wrap gap-2.5">
          <KindCard testId="mengbot" selected={props.kind === "mengbot"} onSelect={() => props.onKind("mengbot")}
            mark={<img src="/app-icon.svg" alt="" data-mengbot-official-icon className="size-7 shrink-0 rounded-lg object-contain" />}
            title={t("employee.kind.mengbot.name")} subtitle={t("employee.kind.mengbot.subtitle")}
            rows={[[t("employee.type.runsOn"), "MengBot"], [t("employee.type.models"), t("employee.type.modelsMengbot")],
              [t("employee.type.client"), t("employee.kind.mengbot.needs")]]} />
          <KindCard testId="dshDesktop" selected={props.kind === "dshDesktop"} disabled={!install.installed}
            onSelect={() => props.onKind("dshDesktop")}
            mark={<ClientEmployeeAvatar kind="dshDesktop" size={28} />}
            title={t("employee.kind.dsh.name")} subtitle={t("employee.kind.dsh.subtitle")}
            rows={[[t("employee.type.runsOn"), clientDisplayName("dshDesktop")],
              [t("employee.type.models"), t("employee.type.modelsDsh")],
              [t("employee.type.client"), install.installed
                ? (install.version ? t("employee.installed", { version: install.version }) : t("employee.installedNoVersion"))
                : t("employee.notInstalled")]]}
            footnote={install.installed ? undefined : t("employee.installFirstShort")} />
          <KindCard testId="codexDesktop" selected={props.kind === "codexDesktop"} disabled
            onSelect={() => props.onKind("codexDesktop")}
            mark={<ClientEmployeeAvatar kind="codexDesktop" size={28} />}
            title={t("employee.kind.codex.name")} subtitle={t("employee.kind.codex.subtitle")}
            rows={[[t("employee.type.runsOn"), clientDisplayName("codexDesktop")],
              [t("employee.type.models"), t("employee.type.modelsCodex")],
              [t("employee.type.client"), t("employee.notInstalled")]]}
            notWired={t("employee.kind.codex.notWired")}
            footnote={t("employee.kind.codex.disabled")} />
          <KindCard testId="dshGui" selected={props.kind === "dshGui"} disabled={!guiInstall.installed}
            onSelect={() => props.onKind("dshGui")}
            mark={<ClientEmployeeAvatar kind="dshGui" size={28} />}
            title={t("employee.kind.dshGui.name")} subtitle={t("employee.kind.dshGui.subtitle")}
            rows={[[t("employee.type.runsOn"), clientDisplayName("dshGui")],
              [t("employee.type.models"), t("employee.type.modelsDshGui")],
              [t("employee.type.client"), guiInstall.installed ? t("employee.kind.dshGui.running") : t("employee.kind.dshGui.notRunning")]]}
            footnote={guiInstall.installed ? undefined : t("employee.kind.dshGui.openFirst")} />
        </div>
      </section>

      {props.kind === "mengbot" && (
        <section data-employee-mengbot className="rounded-xl border border-hairline/50 bg-control/20 p-4">
          <p className="text-[12.5px] leading-5 text-ink-secondary">{t("employee.kind.mengbot.subtitle")}</p>
          <button type="button" data-employee-continue onClick={props.onMengbot}
            className="mt-3 rounded-lg bg-control px-3 py-1.5 text-[12.5px] font-medium text-ink hover:bg-raised">
            {t("sidebar.newBot")}
          </button>
        </section>
      )}

      {desktop && wired && (install.installed ? (
        <section data-employee-setup className="rounded-xl border border-hairline/50 bg-control/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span data-employee-detected className="flex min-w-0 items-center gap-2 text-[12.5px] text-ink">
              <Check size={14} aria-hidden="true" className="shrink-0 text-success" />
              <span className="min-w-0">
                <span className="font-medium">
                  {desktop === "dshGui" ? t("employee.kind.dshGui.running") : install.version ? t("employee.installed", { version: install.version }) : t("employee.installedNoVersion")}
                </span>
                {install.path && <span className="ml-2 break-all text-[11px] text-ink-tertiary">{install.path}</span>}
              </span>
            </span>
            <button type="button" data-employee-recheck onClick={props.onCheck} disabled={props.busy}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] text-ink-secondary hover:bg-raised disabled:opacity-50">
              <RefreshCw size={12} aria-hidden="true" />{t("employee.card.recheck")}
            </button>
          </div>
          <label className="mt-3 block text-[12px] text-ink-secondary">
            {t("employee.setup.name")}
            <input data-employee-name value={props.name} disabled={props.busy}
              onChange={(event) => props.onName(event.target.value)}
              className="mt-1 w-full rounded-lg border border-hairline/50 bg-inset px-3 py-1.5 text-[13px] text-ink outline-none focus:border-accent-border" />
          </label>
          <label className="mt-2.5 block text-[12px] text-ink-secondary">
            {t("employee.setup.folder")}
            <input data-employee-folder value={props.folder} disabled={props.busy} spellCheck={false}
              placeholder={props.suggestedFolder}
              onChange={(event) => props.onFolder(event.target.value)}
              className="mt-1 w-full rounded-lg border border-hairline/50 bg-inset px-3 py-1.5 font-mono text-[12px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent-border" />
          </label>
          <p className="mt-1.5 text-[11px] leading-4 text-ink-tertiary">{t("employee.setup.folderHint")}</p>
          <p className="mt-1 text-[11px] leading-4 text-ink-tertiary">{t("employee.setup.willConnect")}</p>
          <p className="mt-1 text-[11px] leading-4 text-ink-tertiary">{t("employee.setup.onlyInClient", { name: client ?? "" })}</p>
        </section>
      ) : (
        <section data-employee-install className="rounded-xl border border-dashed border-warning/40 bg-warning/[0.05] p-4">
          <p className="text-[12.5px] leading-5 text-ink">{desktop === "dshGui" ? t("employee.kind.dshGui.openFirst") : t("employee.installFirst", { name: client ?? "" })}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {install.downloadUrl && (
              <a data-employee-download href={install.downloadUrl} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-control px-3 py-1.5 text-[12.5px] font-medium text-ink hover:bg-raised">
                <Download size={13} aria-hidden="true" />{t("employee.download", { name: client ?? "" })}
              </a>
            )}
            <button type="button" data-employee-recheck onClick={props.onCheck} disabled={props.busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent-border px-3 py-1.5 text-[12.5px] font-medium text-accent hover:bg-accent/10 disabled:opacity-50">
              {props.busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
              {props.busy ? t("employee.rechecking") : t("employee.recheck")}
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-4 text-ink-tertiary">{t("employee.installFirstShort")}</p>
        </section>
      ))}

      {props.progress && (() => {
        const order = ["create", "workspace", "hello"] as const;
        const activeIndex = order.indexOf(props.progress.step);
        const percent = Math.max(0, Math.min(100, Math.round(props.progress.percent)));
        const labels = {
          create: t("employee.progress.create"),
          workspace: t("employee.progress.workspace", { client: client ?? "DeepSeek Harness" }),
          hello: t("employee.progress.hello"),
        } as const;
        return <section data-employee-progress aria-label={t("employee.progress.title")} className="rounded-xl border border-hairline/50 bg-control/25 p-3.5">
          <div className="flex items-center justify-between text-[12px] text-ink-secondary">
            <span>{t("employee.progress.title")}</span><span data-employee-progress-percent>{percent}%</span>
          </div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-control">
            <div data-employee-progress-bar className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${percent}%` }} />
          </div>
          <ol className="mt-2.5 flex flex-col gap-1.5">
            {order.map((key, index) => {
              const done = percent >= 100 || index < activeIndex;
              const running = !done && index === activeIndex;
              return <li key={key} data-employee-progress-step={key} data-state={done ? "done" : running ? "active" : "pending"}
                className={cn("flex items-center gap-2 text-[12px] leading-4", done ? "text-ink-secondary" : running ? "text-ink" : "text-ink-tertiary")}>
                {done ? <Check size={13} aria-hidden="true" className="shrink-0 text-success" /> : running ? <Loader2 size={13} aria-hidden="true" className="shrink-0 animate-spin text-accent" /> : <span aria-hidden="true" className="mx-[3px] size-[7px] shrink-0 rounded-full bg-ink-tertiary/50" />}
                <span>{labels[key]}</span>
              </li>;
            })}
          </ol>
        </section>;
      })()}

      {props.error && <p role="alert" data-employee-error className="text-[12px] leading-4 text-danger">{props.error}</p>}
    </div>
  );
}

export interface NewEmployeeDialogProps {
  /** A card that already names its kind opens with it selected. */
  initialKind?: ClientEmployeeKind | null;
  onClose: () => void;
  /** MengBot employees are created by the ordinary new-bot dialog; this dialog only gets out of its way. */
  onMengbot?: () => void;
  onCreated?: (bot: Bot) => void;
}

/** The folder a new employee starts in, as this computer would name it: the client’s own folder, then the employee. */
export function suggestedEmployeeFolder(name: string, platform: string): string {
  const cleaned = name.trim().replace(/[<>:"/\\|?*]+/g, "-") || "employee";
  const separator = /windows/i.test(platform) ? "\\" : "/";
  return ["~", "Documents", "DeepSeek Harness", cleaned].join(separator);
}

export function NewEmployeeDialog({ initialKind = null, onClose, onMengbot, onCreated }: NewEmployeeDialogProps) {
  const { state, refreshInstances } = useStore();
  const install = useMemo(() => clientInstall(state.instances, "dshDesktop"), [state.instances]);
  const guiInstall = useMemo(() => clientInstall(state.instances, "dshGui"), [state.instances]);
  const [kind, setKind] = useState<KindChoice>(initialKind ?? "mengbot");
  // “deepseek 小梦”, “deepseek 小星”…: a client employee is a colleague with a brand and a given name.
  const [name, setName] = useState(() => clientEmployeeName({ kind: initialKind === "dshGui" ? "dshGui" : "dshDesktop", taken: state.bots.map((bot) => bot.name) }));
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [probe, setProbe] = useState<EmployeeProbeResult | null>(null);
  const [progress, setProgress] = useState<{ step: "create" | "workspace" | "hello"; percent: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const platform = typeof navigator === "undefined" ? "" : navigator.userAgent;

  const check = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      // A fresh read: the path cache is reset on the server for exactly this, so an app installed a minute ago shows up.
      await refreshInstances();
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [refreshInstances]);

  const create = async () => {
    const activeInstall = kind === "dshGui" ? guiInstall : install;
    if (busy || !activeInstall.installed || kind === "mengbot" || kind === "codexDesktop") return;
    setBusy(true);
    setError(null);
    setProbe(null);
    setProgress({ step: "create", percent: 10 });
    try {
      const catalog = activeInstall.instance?.models;
      // Prefer the signed-in DeepSeek account model when the app offers one: it needs no separate API key.
      const model = catalog?.options?.find((option) => option.id.startsWith("deepseek-account/"))?.id || catalog?.default || catalog?.options?.[0]?.id;
      const modelSelection = activeInstall.instance && model ? { instanceId: activeInstall.instance.instanceId, model } : undefined;
      const created = await api<{ bot: Bot; workspace?: { path: string; title: string; registered: boolean; workspaceId: string | null } }>("/api/bots", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), clientKind: kind, clientWorkspace: folder.trim() || undefined, ...(modelSelection ? { modelSelection } : {}) }),
      });
      // The server created the employee's folder and added it to DeepSeek Harness as a workspace named after it.
      // The GUI employee has no workspace registration step: its turns run in the desktop window's own workspace.
      if (alive.current) setProgress({ step: kind === "dshGui" ? "hello" : "workspace", percent: kind === "dshGui" ? 78 : created.workspace?.registered === false ? 45 : 58 });
      // Then one real test message through the new employee, so the client shows a first session that answered.
      if (alive.current) setProgress({ step: "hello", percent: 78 });
      try {
        await api(`/api/bots/${encodeURIComponent(created.bot.id)}/messages`, {
          method: "POST",
          body: JSON.stringify({ text: "你好", threadId: created.bot.threadId }),
        });
      } catch (cause) {
        throw new Error(`员工已创建，但测试消息「你好」发送失败：${cause instanceof Error ? cause.message : String(cause)}`);
      }
      if (alive.current) setProgress({ step: "hello", percent: 100 });
      // Creating connects it: one probe through the app’s own tool, and the employee’s own card carries the answer.
      if (kind === "dshDesktop" && activeInstall.instance) {
        try {
          const answer = await api<EmployeeProbeResult>(
            `/api/instances/${encodeURIComponent(activeInstall.instance.instanceId)}/desktop-host`,
            { method: "POST", body: JSON.stringify({}) },
          );
          if (alive.current) setProbe(answer ?? null);
        } catch (cause) {
          if (alive.current) setProbe({ ok: false, code: "launchFailed", reason: cause instanceof Error ? cause.message : String(cause) });
        }
      }
      if (alive.current) onCreated?.(created.bot);
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (alive.current) { setBusy(false); }
    }
  };

  const failure = probe && probe.ok === false ? probeFailureKey(probe.code) : null;
  const activeInstall = kind === "dshGui" ? guiInstall : install;
  const shownError = failure
    ? [t(failure), probe?.reason ? t("employee.error.detail", { reason: probe.reason }) : ""].join(" ").trim()
    : error;
  return (
    <div data-new-employee className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-3 sm:p-5">
      <div role="dialog" aria-modal="true" aria-label={t("sidebar.newBot")} aria-busy={busy}
        className="flex max-h-[92dvh] w-full max-w-[820px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-hairline/40 px-5 py-4">
          <h2 className="text-[17px] font-semibold text-ink">{t("sidebar.newBot")}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-control hover:text-ink">
            <X size={18} className="pointer-events-none" />
          </button>
        </div>
        <NewEmployeeFlow
          install={install}
          guiInstall={guiInstall}
          kind={kind}
          onKind={setKind}
          name={name}
          onName={setName}
          folder={folder}
          onFolder={setFolder}
          suggestedFolder={suggestedEmployeeFolder(name, platform)}
          busy={busy}
          error={shownError}
          progress={progress}
          onCreate={() => void create()}
          onCheck={() => void check()}
          onMengbot={() => (onMengbot ? onMengbot() : onClose())}
        />
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-hairline/40 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-[13px] text-ink-secondary hover:bg-control">
            {t("common.cancel")}
          </button>
          {kind !== "mengbot" && (
            <button type="button" data-employee-create disabled={!activeInstall.installed || busy || !name.trim()} onClick={() => void create()}
              className="ui-button-primary flex items-center gap-2 rounded-lg bg-accent px-5 py-2 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-40">
              {busy && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
              {busy ? t("employee.setup.creating") : t("employee.setup.create")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
