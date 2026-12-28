import {
  ArrowLeft,
  Check,
  Clapperboard,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Mic,
  Plus,
  Sparkles,
  UsersRound,
  Video,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import type { LocaleKey } from "@/locales";
import { t } from "@/lib/i18n";
import {
  checkWorkbenchTasks,
  launchWorkbenchTask,
  listWorkbenchProjects,
  loadWorkbenchPrefs,
  setWorkbenchEnabled,
  subscribeWorkbenchPrefs,
  workbenchCheckMessage,
  workbenchErrorMessage,
  workbenchProjectErrorMessage,
  workbenchPrefsSnapshot,
  listWorkbenchDrafts,
  deleteWorkbenchDraft,
  type WorkbenchDraftView,
  type WorkbenchProject,
  type WorkbenchPrefsSnapshot,
  type WorkbenchTaskCheck,
} from "@/lib/workbench-api";
import { pickWorkbenchAssistant, workbenchForDisplay } from "@/lib/workbench-host";
import { loadWorkbenchCatalog, useWorkbenchCatalog } from "@/lib/workbench-catalog";
import { cn } from "@/lib/cn";
import { useCloudFilesReady } from "@/lib/cloud-files";
import { openMarketHub } from "@/lib/market-hub";
import { useWebPanels } from "@/lib/web-panel-preferences";
import { addWorkspaceMember, removeWorkspaceMember, useWorkspaceMembers } from "@/lib/workspace-preferences";
import {
  WORKSPACE_TONE_CLASS,
  openWorkspace,
  workspaceAvailability,
  workspaceHubToolEntries,
  workspaceOptions,
  type WorkspaceHubToolEntry,
  type WorkspaceOption,
} from "@/lib/workspace-entries";
import { useStore } from "@/state/store";
import {
  WORKBENCH_HOST_CAPABILITIES,
  WORKBENCH_HOST_TOOLS,
  workbenchToolShortName,
  type WorkbenchPackage,
} from "../../shared/workbench/index.ts";
import { WorkbenchEditor } from "./WorkbenchEditor";
import { WorkbenchSubmitDialog } from "./WorkbenchSubmitDialog";
import { WorkbenchProjects, type WorkbenchProjectsLoadState } from "./WorkbenchProjects";
import { WorkspaceIcon } from "./WorkspaceIcon";

// A Map, not a plain object: icon keys come from a manifest, so values such as "__proto__" or
// "toString" must miss the whitelist instead of resolving to inherited properties and crashing.
const WORKBENCH_ICONS = new Map<string, LucideIcon>([
  ["clapperboard", Clapperboard],
  ["file-text", FileText],
  ["mic", Mic],
  ["image", ImageIcon],
  ["video", Video],
  ["sparkles", Sparkles],
  ["users-round", UsersRound],
  ["layout-grid", LayoutGrid],
]);

function WorkbenchGlyph({ name, size = 20 }: { name: string; size?: number }) {
  const Glyph = WORKBENCH_ICONS.get(name) ?? LayoutGrid;
  return <Glyph size={size} aria-hidden="true" />;
}

/** Host switches, read from the server. Loading starts once per mount and is shared across callers. */
function useHostPrefs(): WorkbenchPrefsSnapshot {
  const snapshot = useSyncExternalStore(subscribeWorkbenchPrefs, workbenchPrefsSnapshot, workbenchPrefsSnapshot);
  useEffect(() => {
    void loadWorkbenchPrefs();
  }, []);
  return snapshot;
}

function switchLabel(prefs: WorkbenchPrefsSnapshot, enabled: boolean): string {
  if (prefs.status === "error") return t("workbench.gallery.stateError");
  if (prefs.status !== "ready") return t("workbench.gallery.stateLoading");
  return enabled ? t("workbench.gallery.enabled") : t("workbench.gallery.disabled");
}

function EnabledSwitch({ workbench, prefs }: { workbench: WorkbenchPackage; prefs: WorkbenchPrefsSnapshot }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = prefs.status === "ready";
  const enabled = ready && prefs.enabled[workbench.id] !== false;
  // Never pretend a switch moved: it only changes when the host's saved answer says so.
  const busy = !ready || saving || Boolean(prefs.pending[workbench.id]);
  const toggle = async () => {
    if (busy) return;
    setSaving(true);
    setError(null);
    try {
      await setWorkbenchEnabled(workbench.id, !enabled);
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : String(failure);
      setError(t("workbench.gallery.saveFailed", { reason }));
    } finally {
      setSaving(false);
    }
  };
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-busy={busy}
        aria-label={`${enabled ? t("workbench.gallery.disable") : t("workbench.gallery.enable")} ${workbench.name}`}
        data-workbench-toggle={workbench.id}
        disabled={busy}
        onClick={() => void toggle()}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60",
          enabled ? "bg-success" : "bg-control",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform",
            enabled ? "translate-x-[18px]" : "translate-x-[3px]",
          )}
        />
      </button>
      {error && (
        <span role="alert" data-workbench-toggle-error={workbench.id} className="max-w-[260px] text-[11px] leading-snug text-danger">
          {error}
        </span>
      )}
    </span>
  );
}

function GalleryCard({ workbench, origin, prefs, stale, added }: {
  workbench: WorkbenchPackage;
  origin: "builtin" | "market" | "local";
  prefs: WorkbenchPrefsSnapshot;
  stale: boolean;
  /** Whether this workbench is joined to the workspace list (a navigation preference, not a host switch). */
  added: boolean;
}) {
  const { dispatch } = useStore();
  const enabled = prefs.status === "ready" && prefs.enabled[workbench.id] !== false;
  return (
    <article
      data-workbench-card={workbench.id}
      data-workbench-origin={origin}
      data-workbench-card-version={workbench.version}
      data-workbench-added={added ? "true" : "false"}
      className="flex flex-col gap-3 rounded-xl border border-hairline/40 bg-card p-4 transition-colors hover:bg-raised/40"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent">
          <WorkbenchGlyph name={workbench.icon} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold text-ink">{workbench.name}</h2>
            <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[11px] font-medium text-accent">
              {t(origin === "market" ? "workbench.gallery.fromMarket" : "workbench.gallery.builtIn")}
            </span>
            {stale && (
              <span data-workbench-badge="stale" className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">
                {t("workbench.gallery.stale")}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12px] text-ink-tertiary">{t("workbench.gallery.version", { version: workbench.version })}</p>
        </div>
      </div>
      <p className="flex-1 text-[13px] leading-relaxed text-ink-secondary">{workbench.tagline}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <EnabledSwitch workbench={workbench} prefs={prefs} />
          <span
            data-workbench-enabled-state={workbench.id}
            className={cn("text-[12px] font-medium", prefs.status !== "ready" ? "text-ink-tertiary" : enabled ? "text-success" : "text-ink-tertiary")}
          >
            {switchLabel(prefs, enabled)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Joining is independent of the host's enabled switch: it only adds the workbench to the
              switcher and tools column. Removing never uninstalls, disables or deletes anything. */}
          <button
            type="button"
            data-workbench-join={workbench.id}
            aria-pressed={added}
            disabled={stale}
            onClick={() => {
              if (added) removeWorkspaceMember(workbench.id);
              else addWorkspaceMember(workbench.id);
            }}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55",
              added ? "border-hairline/60 text-ink-secondary hover:bg-raised hover:text-ink" : "border-accent/50 text-accent hover:bg-accent/10",
            )}
          >
            {t(added ? "workspace.hub.leave" : "workspace.hub.join")}
          </button>
          <button
            type="button"
            data-workbench-open={workbench.id}
            disabled={stale}
            onClick={() => {
              // Entering joins too (idempotent with the store wrapper's membership record for showWorkbench).
              addWorkspaceMember(workbench.id);
              dispatch({ type: "showWorkbench", id: workbench.id });
            }}
            className="rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {t("workbench.gallery.open")}
          </button>
        </div>
      </div>
    </article>
  );
}

/** One joined entry in the hub's "我的工作台": a real workbench, a built-in tool or a pinned page. */
function JoinedWorkspaceCard({ option }: { option: WorkspaceOption }) {
  const { dispatch } = useStore();
  return (
    <article
      data-workspace-joined-item={option.activeId}
      data-workspace-joined-kind={option.kind}
      className="flex items-start gap-3 rounded-xl border border-hairline/40 bg-card p-4 transition-colors hover:bg-raised/40"
    >
      <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", WORKSPACE_TONE_CLASS[option.tone])}>
        <WorkspaceIcon name={option.icon} size={22} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 truncate text-[15px] font-semibold text-ink">{option.name}</h3>
          <span className="rounded-full bg-control px-2 py-0.5 text-[11px] font-medium text-ink-secondary">{option.hint}</span>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{option.description}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-workspace-enter={option.activeId}
            aria-label={t("workspace.hub.openNamed", { name: option.name })}
            onClick={() => openWorkspace(option.activeId, dispatch)}
            className="rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {t("workbench.gallery.open")}
          </button>
          <button
            type="button"
            data-workspace-leave={option.memberKey}
            aria-label={t("workspace.hub.removeNamed", { name: option.name })}
            onClick={() => removeWorkspaceMember(option.memberKey)}
            className="rounded-lg border border-hairline/60 px-3 py-1.5 text-[13px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {t("workspace.hub.leave")}
          </button>
          <span className="text-[12px] text-ink-tertiary">{t("workspace.hub.addedHint")}</span>
        </div>
      </div>
    </article>
  );
}

/** One card in "内置工具（原工具栏迁入）": an old toolbar tool or a pinned page, addable and enterable. */
function HubToolCard({ entry, added }: { entry: WorkspaceHubToolEntry; added: boolean }) {
  const { dispatch } = useStore();
  const primary = "rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
  const secondary = "rounded-lg border border-hairline/60 px-3 py-1.5 text-[13px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
  return (
    <article
      data-workspace-tool-card={entry.memberKey}
      data-workspace-tool-added={added ? "true" : "false"}
      className="flex flex-col gap-3 rounded-xl border border-hairline/40 bg-card p-4 transition-colors hover:bg-raised/40"
    >
      <div className="flex items-start gap-3">
        <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", WORKSPACE_TONE_CLASS[entry.tone])}>
          <WorkspaceIcon name={entry.icon} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 truncate text-[15px] font-semibold text-ink">{entry.name}</h3>
            <span className="rounded-full bg-control px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
              {t(entry.badge === "web" ? "workspace.hub.webBadge" : "workspace.hub.builtinBadge")}
            </span>
          </div>
          {added && (
            <p className="mt-0.5 flex items-center gap-1 text-[12px] text-success">
              <Check size={12} aria-hidden="true" />{t("workspace.hub.addedHint")}
            </p>
          )}
        </div>
      </div>
      <p className="flex-1 text-[13px] leading-relaxed text-ink-secondary">{entry.description}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {added ? (
          <>
            <button
              type="button"
              data-workspace-tool-open={entry.memberKey}
              aria-label={t("workspace.hub.openNamed", { name: entry.name })}
              onClick={() => openWorkspace(entry.activeId, dispatch)}
              className={primary}
            >
              {t("workbench.gallery.open")}
            </button>
            <button
              type="button"
              data-workspace-tool-leave={entry.memberKey}
              aria-label={t("workspace.hub.removeNamed", { name: entry.name })}
              onClick={() => removeWorkspaceMember(entry.memberKey)}
              className={secondary}
            >
              {t("workspace.hub.remove")}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              data-workspace-tool-join={entry.memberKey}
              aria-label={t("workspace.hub.joinNamed", { name: entry.name })}
              onClick={() => addWorkspaceMember(entry.memberKey)}
              className={primary}
            >
              {t("workspace.hub.join")}
            </button>
            <button
              type="button"
              data-workspace-tool-open={entry.memberKey}
              aria-label={t("workspace.hub.openNamed", { name: entry.name })}
              onClick={() => openWorkspace(entry.activeId, dispatch)}
              className={secondary}
            >
              {t("workbench.gallery.open")}
            </button>
          </>
        )}
      </div>
    </article>
  );
}

/** The hub's route to the workbench market tab in the existing app market overlay. */
function AddMoreWorkbenchCard() {
  return (
    <article data-workspace-add-more className="flex flex-col gap-2 rounded-xl border border-dashed border-hairline/70 bg-card/40 p-4">
      <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
        <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-hairline text-ink-secondary"><Plus size={14} /></span>
        {t("workspace.hub.addMore")}
      </div>
      <p className="flex-1 text-[12px] leading-relaxed text-ink-secondary">{t("workspace.hub.addMoreHint")}</p>
      <div>
        <button
          type="button"
          data-workspace-open-market=""
          onClick={() => openMarketHub("workbenches")}
          className="rounded-lg border border-hairline/60 bg-card px-3 py-1.5 text-[13px] font-medium text-ink transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          {t("workspace.hub.addMoreAction")}
        </button>
      </div>
    </article>
  );
}

/**
 * Shared alert for a catalog read/refresh that did not answer, with a retry that asks the host again.
 * `blocked` is the workbench page's own wording: a stale entry may not be opened or started until
 * the host confirms the current active version again.
 */
function CatalogError({ retained, blocked = false, refreshing = false }: { retained: boolean; blocked?: boolean; refreshing?: boolean }) {
  const message = blocked ? "workbench.home.catalogError" : retained ? "workbench.catalog.refreshFailed" : "workbench.catalog.loadFailed";
  return (
    <div
      role="alert"
      data-workbench-catalog-error
      data-workbench-catalog-error-scope={blocked ? "workbench" : "catalog"}
      className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger"
    >
      <span>{t(message)}</span>
      <button
        type="button"
        data-workbench-catalog-retry
        disabled={refreshing}
        aria-busy={refreshing}
        onClick={() => void loadWorkbenchCatalog(true)}
        className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-55"
      >
        {t("workbench.catalog.retry")}
      </button>
    </div>
  );
}

/**
 * "工作空间" hub. It replaces the old workbench gallery page as the destination of the default
 * workspace's 工作空间 entry: the same host-catalog gallery cards and EnabledSwitch stay for real
 * workbenches, with joined items and the old toolbar's tools (built-in entries) on the same page.
 */
function LocalDraftCard({ draft, onOpen, onEdit, onSubmit, onDeleted }: { draft: WorkbenchDraftView; onOpen: () => void; onEdit: () => void; onSubmit: () => void; onDeleted: () => void }) {
  const raw = (draft.manifest && typeof draft.manifest === "object" ? draft.manifest : {}) as Partial<WorkbenchPackage>;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    if (!confirming) { setConfirming(true); return; }
    setBusy(true); setError(null);
    try {
      await deleteWorkbenchDraft(typeof raw.id === "string" ? raw.id : "");
      await loadWorkbenchCatalog(true).catch(() => undefined);
      onDeleted();
    } catch (failure) {
      const body = failure && typeof failure === "object" && "body" in failure ? (failure as { body?: { code?: string } }).body : undefined;
      const code = body?.code ?? "";
      setError(code === "draft_in_use" ? "这个版本已被任务使用，不能删除；请升级版本后保存新草稿。" : code === "draft_not_found" ? "草稿已不存在，刷新后重试。" : (failure instanceof Error ? failure.message : String(failure)));
      setConfirming(false);
    } finally { setBusy(false); }
  };
  return (
    <article data-workbench-draft={typeof raw.id === "string" ? raw.id : undefined} data-workbench-draft-valid={draft.valid ? "true" : "false"} className="flex flex-col gap-2 rounded-xl border border-hairline/40 bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[15px] font-semibold text-ink">{typeof raw.name === "string" && raw.name ? raw.name : (typeof raw.id === "string" ? raw.id : "未命名草稿")}</h3>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", draft.valid ? "bg-success/15 text-success" : "bg-danger/12 text-danger")}>{draft.valid ? "校验通过 · 本机自建" : `待修复 · ${draft.issues?.length ?? 0} 个问题`}</span>
        <span className="text-[12px] text-ink-tertiary">v{typeof raw.version === "string" ? raw.version : "—"} · 修订 {draft.revision}</span>
      </div>
      <p className="text-[12px] leading-relaxed text-ink-secondary">{typeof raw.tagline === "string" ? raw.tagline : ""}</p>
      {draft.issues && draft.issues.length > 0 && (
        <p className="text-[12px] leading-relaxed text-danger">{draft.issues.slice(0, 2).map((issue) => `${issue.path || "(manifest)"}：${issue.message}`).join("；")}</p>
      )}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {draft.valid && <button type="button" onClick={onOpen} data-workbench-draft-open className="inline-flex h-8 items-center rounded-lg bg-accent px-3 text-[12px] font-medium text-accent-ink">打开</button>}
        <button type="button" onClick={onEdit} data-workbench-draft-edit className="inline-flex h-8 items-center rounded-lg border border-hairline/60 px-3 text-[12px] font-medium text-ink-secondary hover:bg-raised">编辑</button>
        {draft.valid && <button type="button" onClick={onSubmit} data-workbench-draft-submit className="inline-flex h-8 items-center rounded-lg border border-hairline/60 px-3 text-[12px] font-medium text-ink-secondary hover:bg-raised">提交审核</button>}
        <button type="button" onClick={() => void remove()} disabled={busy} data-workbench-draft-delete className={cn("ml-auto inline-flex h-8 items-center rounded-lg border px-3 text-[12px] font-medium disabled:opacity-50", confirming ? "border-danger/50 bg-danger/10 text-danger" : "border-hairline/60 text-ink-secondary hover:bg-raised")}>{busy ? "删除中…" : confirming ? "确认删除" : "删除"}</button>
      </div>
    </article>
  );
}

function WorkbenchGallery({ onNew, onEdit, onSubmitWorkbench, onOpenSubmissions, reloadToken }: { onNew: () => void; onEdit: (manifest: unknown) => void; onSubmitWorkbench: (manifest: WorkbenchPackage) => void; onOpenSubmissions: () => void; reloadToken: number }) {
  // The host's active catalog is the only source of gallery cards: bundled built-ins, an active
  // signed market release replacing one, and market-only official workbenches all arrive here.
  const { dispatch } = useStore();
  const catalog = useWorkbenchCatalog();
  const [drafts, setDrafts] = useState<WorkbenchDraftView[] | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftsSeen, setDraftsSeen] = useState(0);
  useEffect(() => {
    let alive = true;
    void listWorkbenchDrafts().then((rows) => { if (!alive) return; setDrafts(rows); setDraftError(null); }).catch((failure) => { if (!alive) return; setDraftError(failure instanceof Error ? failure.message : String(failure)); });
    return () => { alive = false; };
  }, [reloadToken, draftsSeen]);
  const refreshDrafts = () => setDraftsSeen((count) => count + 1);
  const prefs = useHostPrefs();
  const members = useWorkspaceMembers();
  const webPanels = useWebPanels();
  const filesReady = useCloudFilesReady();
  const availability = workspaceAvailability(filesReady);
  const memberSet = new Set(members);
  const hasEntries = catalog.entries.length > 0;
  const initialLoading = !hasEntries && (catalog.status === "idle" || catalog.status === "loading");
  // Entries kept across a failed or in-flight refresh are the last answer, not confirmed active
  // versions. They stay visible for orientation but cannot be opened as if they were current.
  const stale = catalog.status === "error" || catalog.refreshing;
  const joined = workspaceOptions({ members, catalog, prefs, webPanels, availability });
  const hubTools = workspaceHubToolEntries({ webPanels, availability });
  return (
    <div data-workspace-hub="" className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 animate-pop-in">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-ink">{t("workspace.hub.title")}</h1>
            <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-secondary">{t("workspace.hub.subtitle")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" data-workbench-my-submissions onClick={onOpenSubmissions} className="inline-flex h-9 items-center rounded-lg border border-hairline/60 px-3 text-[13px] font-medium text-ink-secondary hover:bg-raised">我的投稿</button>
            <button type="button" data-workbench-new onClick={onNew} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-medium text-accent-ink">
              <Plus size={15} aria-hidden="true" />新建工作台
            </button>
          </div>
        </header>
        {prefs.status === "error" && (
          <div role="alert" data-workbench-prefs-error className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger">
            <span>{t("workbench.prefs.loadFailed")}</span>
            <button
              type="button"
              data-workbench-prefs-retry
              onClick={() => void loadWorkbenchPrefs(true)}
              className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium"
            >
              {t("workbench.prefs.retry")}
            </button>
          </div>
        )}
        {catalog.status === "error" && <CatalogError retained={hasEntries} refreshing={catalog.refreshing} />}
        {catalog.refreshing && catalog.status === "ready" && (
          <div role="status" data-workbench-catalog-refreshing className="mt-4 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[13px] text-warning">
            {t("workbench.catalog.refreshing")}
          </div>
        )}

        {drafts && drafts.length > 0 && (
          <section data-workbench-drafts className="mt-6">
            <div className="flex items-baseline justify-between gap-2">
              <SectionTitle>我的工作台（本机自建）</SectionTitle>
              <span className="text-[12px] text-ink-tertiary">共 {drafts.length} 份草稿</span>
            </div>
            {draftError && <p role="alert" className="mt-2 text-[12px] text-danger">{draftError}</p>}
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {drafts.map((draft, index) => {
                const raw = (draft.manifest && typeof draft.manifest === "object" ? draft.manifest : {}) as Partial<WorkbenchPackage>;
                const id = typeof raw.id === "string" ? raw.id : `draft-${index}`;
                return (
                  <LocalDraftCard
                    key={`${id}-${index}`}
                    draft={draft}
                    onOpen={() => dispatch({ type: "showWorkbench", id })}
                    onEdit={() => onEdit(draft.manifest)}
                    onSubmit={() => { if (draft.valid) onSubmitWorkbench(raw as WorkbenchPackage); }}
                    onDeleted={refreshDrafts}
                  />
                );
              })}
            </div>
          </section>
        )}

        <section data-workspace-hub-mine className="mt-6">
          <div className="flex items-baseline justify-between gap-2">
            <SectionTitle>{t("workspace.hub.mine")}</SectionTitle>
            <span data-workspace-joined-count className="text-[12px] text-ink-tertiary">{t("workspace.hub.mineCount", { count: joined.length })}</span>
          </div>
          {joined.length > 0 ? (
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {joined.map((option) => <JoinedWorkspaceCard key={option.activeId} option={option} />)}
            </div>
          ) : (
            <div data-workspace-hub-mine-empty className="mt-3 rounded-xl border border-dashed border-hairline/60 bg-card/50 px-4 py-4 text-[13px] leading-relaxed text-ink-secondary">
              {t("workspace.hub.mineEmpty")}
            </div>
          )}
        </section>

        <section data-workspace-hub-all className="mt-8">
          <SectionTitle>{t("workspace.hub.all")}</SectionTitle>
          {initialLoading && (
            <div role="status" data-workbench-catalog-loading className="mt-4 rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
              {t("workbench.catalog.loading")}
            </div>
          )}
          {catalog.status === "ready" && !hasEntries && (
            <div data-workbench-empty className="mt-4 rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
              {t("workbench.gallery.empty")}
            </div>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {catalog.entries.map((entry) => (
              <GalleryCard
                key={entry.manifest.id}
                workbench={workbenchForDisplay(entry.manifest, entry.origin)}
                origin={entry.origin}
                prefs={prefs}
                stale={stale}
                added={memberSet.has(entry.manifest.id)}
              />
            ))}
            <AddMoreWorkbenchCard />
          </div>
        </section>

        <section data-workspace-hub-builtins className="mt-8">
          <SectionTitle>{t("workspace.hub.builtins")}</SectionTitle>
          <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-ink-secondary">{t("workspace.hub.builtinsNote")}</p>
          {hubTools.length > 0 ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {hubTools.map((entry) => <HubToolCard key={entry.memberKey} entry={entry} added={memberSet.has(entry.memberKey)} />)}
            </div>
          ) : (
            <div data-workspace-hub-builtins-empty className="mt-3 rounded-xl border border-hairline/40 bg-card px-4 py-6 text-center text-[13px] text-ink-secondary">
              {t("workspace.hub.builtinsEmpty")}
            </div>
          )}
        </section>

        <p className="mt-6 text-[12px] leading-relaxed text-ink-tertiary">{t("workbench.gallery.officialOnly")}</p>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-[14px] font-semibold text-ink">{children}</h2>;
}

type CheckState =
  | { status: "idle" | "loading" | "error"; tasks: Record<string, WorkbenchTaskCheck> }
  | { status: "ready"; tasks: Record<string, WorkbenchTaskCheck> };

function WorkbenchHomeView({ workbench, selectedProjectId, onSelectProject, focusTaskId, focusTaskNonce = 0 }: {
  workbench: WorkbenchPackage;
  /** The project chosen for this workbench id, kept by the page across active-version updates. */
  selectedProjectId: string | null;
  onSelectProject: (workbenchId: string, id: string | null) => void;
  /** A task row picked from the tools column: enter the home with that task card highlighted in view. */
  focusTaskId?: string;
  focusTaskNonce?: number;
}) {
  const { state, dispatch } = useStore();
  const prefs = useHostPrefs();
  const prefsReady = prefs.status === "ready";
  const enabled = prefsReady && prefs.enabled[workbench.id] !== false;
  const assistant = pickWorkbenchAssistant(state.bots, state.deletingBots, state.selectedId);
  const assistantId = assistant?.id;
  const [checks, setChecks] = useState<CheckState>({ status: "idle", tasks: {} });
  const [reloadToken, setReloadToken] = useState(0);
  const [launching, setLaunching] = useState<string | null>(null);
  const launchingRef = useRef(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [highlightedTaskId, setHighlightedTaskId] = useState<string | null>(null);
  const homeRef = useRef<HTMLDivElement>(null);
  const [projectsLoad, setProjectsLoad] = useState<WorkbenchProjectsLoadState>({ status: "loading", projects: [], error: null });
  const [projectsToken, setProjectsToken] = useState(0);
  // Derived from the manifest's own capability list: a market release may advertise a capability the
  // bundled packages do not use. Known ids get their localized label; unknown ids stay plain text.
  const capabilities = workbench.capabilities.map((id) => {
    const known = WORKBENCH_HOST_CAPABILITIES.find((capability) => capability.id === id);
    const capabilityTools = known ? known.tools : WORKBENCH_HOST_TOOLS.filter((tool) => tool.capabilityId === id).map((tool) => tool.selector);
    return {
      id,
      label: known ? t(known.labelKey as LocaleKey) : id,
      mode: known ? known.mode : capabilityTools.length > 0 ? "tool" as const : "chat" as const,
      tools: capabilityTools,
    };
  });

  // Projects live in the host's local project book, scoped to this official workbench. Nothing is
  // invented client-side: the list is replaced only by a successful host answer.
  useEffect(() => {
    let cancelled = false;
    setProjectsLoad((previous) => ({ status: "loading", projects: previous.projects, error: null }));
    listWorkbenchProjects(workbench.id).then((projects) => {
      if (!cancelled) setProjectsLoad({ status: "ready", projects, error: null });
    }, (error: unknown) => {
      if (!cancelled) setProjectsLoad((previous) => ({ status: "error", projects: previous.projects, error: workbenchProjectErrorMessage(error) }));
    });
    return () => { cancelled = true; };
  }, [workbench.id, projectsToken]);

  const retryProjects = useCallback(() => setProjectsToken((value) => value + 1), []);
  const selectProject = useCallback((id: string | null) => onSelectProject(workbench.id, id), [onSelectProject, workbench.id]);
  // A selection kept across a version update is only valid while the host still lists that project.
  // If the refreshed project book no longer contains it, clear the choice instead of keeping it silently.
  useEffect(() => {
    if (projectsLoad.status !== "ready" || selectedProjectId === null) return;
    if (!projectsLoad.projects.some((project) => project.id === selectedProjectId)) selectProject(null);
  }, [projectsLoad, selectedProjectId, selectProject]);
  const projectSaved = useCallback((saved: WorkbenchProject) => {
    setProjectsLoad((previous) => {
      const projects = [saved, ...previous.projects.filter((project) => project.id !== saved.id)]
        .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
      return { status: "ready", projects, error: null };
    });
  }, []);
  const projectDeleted = useCallback((projectId: string) => {
    setProjectsLoad((previous) => ({
      status: "ready",
      projects: previous.projects.filter((project) => project.id !== projectId),
      error: null,
    }));
    if (selectedProjectId === projectId) selectProject(null);
  }, [selectedProjectId, selectProject]);

  // Only a currently ready host answer authorizes launch/preflight context. While projects are
  // reloading or their refresh failed, a retained id is not trusted as a target project.
  const selectedProject = projectsLoad.status === "ready"
    ? projectsLoad.projects.find((project) => project.id === selectedProjectId) ?? null
    : null;
  const targetProjectId = selectedProject?.id ?? null;
  // SSE/store updates reach this component through state.bots. Reload completed media only when the
  // real task lifecycle/title changes (busy, activity, title). updatedAt advances during streaming
  // and is deliberately not part of this key, so normal token/activity churn does not refetch the
  // gallery; a finished turn flips busy/activity and does. Manual refresh remains available.
  const projectsRefreshKey = selectedProject ? selectedProject.sessions.map((session) => {
    const bot = state.bots.find((candidate) => candidate.id === session.botId);
    const task = bot?.tasks?.find((candidate) => candidate.threadId === session.threadId);
    return `${session.botId}:${session.threadId}:${task?.busy === true}:${task?.activity ?? ""}:${task?.title ?? ""}`;
  }).join("|") : "";

  // Ask the host, ahead of any click, which task cards can actually start for this assistant.
  useEffect(() => {
    if (!assistantId || !prefsReady) {
      setChecks({ status: "idle", tasks: {} });
      return;
    }
    let cancelled = false;
    setChecks({ status: "loading", tasks: {} });
    checkWorkbenchTasks({ workbenchId: workbench.id, botId: assistantId, ...(targetProjectId ? { projectId: targetProjectId } : {}) }).then(
      (tasks) => { if (!cancelled) setChecks({ status: "ready", tasks }); },
      () => { if (!cancelled) setChecks({ status: "error", tasks: {} }); },
    );
    return () => { cancelled = true; };
  }, [workbench.id, workbench.version, assistantId, prefsReady, enabled, reloadToken, targetProjectId]);

  // A task row in the tools column navigates here with focusTaskId. Bring that card into view and
  // highlight it briefly; launching still goes through the card's own host preflight and startTask.
  useEffect(() => {
    if (!focusTaskId) return;
    const cards = homeRef.current?.querySelectorAll<HTMLElement>("[data-workbench-task]") ?? [];
    const target = Array.from(cards).find((card) => card.dataset.workbenchTask === focusTaskId);
    if (!target) return;
    setHighlightedTaskId(focusTaskId);
    target.scrollIntoView?.({ block: "center" });
    const timer = window.setTimeout(() => {
      setHighlightedTaskId((current) => (current === focusTaskId ? null : current));
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [focusTaskId, focusTaskNonce]);

  const startTask = async (taskId: string) => {
    if (launchingRef.current || !assistant || !enabled) return;
    if (checks.status !== "ready" || checks.tasks[taskId]?.ok !== true) return;
    launchingRef.current = true;
    setLaunching(taskId);
    setFailure(null);
    try {
      const opened = await launchWorkbenchTask({
        workbenchId: workbench.id, taskId, botId: assistant.id,
        ...(targetProjectId ? { projectId: targetProjectId } : {}),
      });
      // Launching a workbench keeps it joined to the workspace (idempotent); the top-left switcher
      // keeps showing this workbench while the bound conversation opens in chat.
      addWorkspaceMember(workbench.id);
      // The host created (or reopened) the bound task. Open that real conversation; the chat view
      // then reads the binding from the server snapshot, never from a client-side draft.
      dispatch({ type: "switchTask", botId: opened.botId, threadId: opened.threadId });
    } catch (error) {
      setFailure(workbenchErrorMessage(error));
      // The world may have changed since the preflight: ask the host again.
      setReloadToken((value) => value + 1);
      setProjectsToken((value) => value + 1);
    } finally {
      launchingRef.current = false;
      setLaunching(null);
    }
  };

  return (
    <div ref={homeRef} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 animate-pop-in">
        <button
          type="button"
          onClick={() => dispatch({ type: "showWorkbenches" })}
          className="flex items-center gap-1.5 text-[12px] text-ink-secondary transition-colors hover:text-ink"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          {t("workbench.home.back")}
        </button>

        <header className="mt-4 flex items-start gap-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/12 text-accent">
            <WorkbenchGlyph name={workbench.icon} size={24} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-ink">{workbench.home.hero.title}</h1>
            <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-secondary">{workbench.home.hero.subtitle}</p>
            <p className="mt-1.5 text-[12px] text-ink-tertiary">
              {workbench.name} · {t("workbench.home.version", { version: workbench.version })}
            </p>
          </div>
        </header>

        {prefs.status === "error" && (
          <div role="alert" data-workbench-prefs-error className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger">
            <span>{t("workbench.prefs.loadFailed")}</span>
            <button
              type="button"
              data-workbench-prefs-retry
              onClick={() => void loadWorkbenchPrefs(true)}
              className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium"
            >
              {t("workbench.prefs.retry")}
            </button>
          </div>
        )}
        {prefs.status !== "ready" && prefs.status !== "error" && (
          <div role="status" data-workbench-prefs-loading className="mt-4 rounded-xl border border-hairline/40 bg-card px-3.5 py-2.5 text-[13px] text-ink-secondary">
            {t("workbench.prefs.loading")}
          </div>
        )}
        {prefsReady && !enabled && (
          <div role="status" data-workbench-disabled-notice className="mt-4 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[13px] text-warning">
            {t("workbench.home.disabledNotice")}
          </div>
        )}
        {failure && (
          <div role="alert" data-workbench-launch-error className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger">
            {failure}
          </div>
        )}
        {!assistant && (
          <div role="status" data-workbench-no-assistant className="mt-4 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[13px] text-warning">
            {t("workbench.launch.noAssistant")}
          </div>
        )}
        {assistant && prefsReady && checks.status === "error" && (
          <div role="alert" data-workbench-preflight-error className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger">
            <span>{t("workbench.launch.preflightFailed")}</span>
            <button
              type="button"
              data-workbench-preflight-retry
              onClick={() => setReloadToken((value) => value + 1)}
              className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium"
            >
              {t("workbench.prefs.retry")}
            </button>
          </div>
        )}
        {selectedProject && (
          <div data-workbench-launch-project className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-2.5 text-[12px] text-ink-secondary">
            <span>{t("workbench.projects.launchContext", { name: selectedProject.name })}</span>
            <button
              type="button"
              data-workbench-launch-project-clear
              onClick={() => selectProject(null)}
              className="rounded-lg border border-hairline/50 px-2.5 py-1 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              {t("workbench.projects.launchWithout")}
            </button>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-6">
          {workbench.home.quickGroups.map((group) => (
            <section key={group.id} data-workbench-group={group.id}>
              <div className="flex items-center gap-2">
                <span className="text-ink-tertiary"><WorkbenchGlyph name={group.icon ?? "layout-grid"} size={15} /></span>
                <SectionTitle>{group.title}</SectionTitle>
              </div>
              {group.description && <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{group.description}</p>}
              <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                {group.tasks.map((task) => {
                  const role = task.roleId ? workbench.home.experts.find((expert) => expert.id === task.roleId) : undefined;
                  const tools = (task.tools ?? workbench.tools).map(workbenchToolShortName);
                  const check = checks.status === "ready" ? checks.tasks[task.id] : undefined;
                  const busy = launching === task.id;
                  const canStart = Boolean(assistant && enabled && check?.ok === true) && launching === null;
                  // Why the card is disabled, in the person's words. Empty while a check is still in flight.
                  const blockedReason = !assistant
                    ? t("workbench.launch.noAssistant")
                    : prefsReady && !enabled
                      ? t("workbench.launch.disabled")
                      : checks.status === "error"
                        ? t("workbench.launch.preflightFailed")
                        : checks.status === "ready"
                          ? (check ? workbenchCheckMessage(check) : t("workbench.launch.failed"))
                          : "";
                  return (
                    <button
                      key={task.id}
                      type="button"
                      data-workbench-task={task.id}
                      data-workbench-task-highlighted={highlightedTaskId === task.id ? "true" : undefined}
                      disabled={!canStart}
                      aria-busy={busy}
                      onClick={() => void startTask(task.id)}
                      className={cn(
                        "flex flex-col gap-1.5 rounded-xl border border-hairline/40 bg-card px-3.5 py-3 text-left transition-colors hover:border-accent/40 hover:bg-raised/50 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:border-hairline/40 disabled:hover:bg-card",
                        highlightedTaskId === task.id && "border-accent ring-2 ring-accent/40",
                      )}
                    >
                      <span className="text-[14px] font-medium text-ink">{task.title}</span>
                      <span className="text-[13px] leading-relaxed text-ink-secondary">{task.description}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-tertiary">
                        {role && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-control px-2 py-0.5 text-ink-secondary">
                            <UsersRound size={11} aria-hidden="true" />{role.name}
                          </span>
                        )}
                        {tools.length === 0 ? (
                          <span className="rounded-md bg-control px-2 py-0.5">{t("workbench.home.chatOnly")}</span>
                        ) : (
                          tools.map((tool) => (
                            <span key={tool} className="rounded-md bg-accent/10 px-2 py-0.5 font-medium text-accent">{tool}</span>
                          ))
                        )}
                      </span>
                      {busy && (
                        <span role="status" data-workbench-starting className="text-[12px] font-medium text-accent">{t("workbench.launch.starting")}</span>
                      )}
                      {!busy && !canStart && blockedReason && (
                        <span role="status" data-workbench-blocked-reason={task.id} className="text-[12px] leading-snug text-warning">{blockedReason}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          <section data-workbench-capabilities>
            <SectionTitle>{t("workbench.home.capabilities")}</SectionTitle>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {capabilities.map((capability) => (
                <div key={capability.id} className="flex items-start justify-between gap-3 rounded-xl border border-hairline/40 bg-card px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-ink">{capability.label}</div>
                    {capability.tools.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {capability.tools.map((tool) => (
                          <span key={tool} className="rounded-md bg-control px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">{workbenchToolShortName(tool)}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                    capability.mode === "chat" ? "bg-success/15 text-success" : "bg-accent/12 text-accent",
                  )}>
                    {t(capability.mode === "chat" ? "workbench.home.mode.chat" : "workbench.home.mode.tool")}
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-ink-tertiary">{t("workbench.home.toolHint")}</p>
          </section>

          <section data-workbench-experts>
            <SectionTitle>{t("workbench.home.experts")}</SectionTitle>
            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
              {workbench.home.experts.map((expert) => (
                <div key={expert.id} className="rounded-xl border border-hairline/40 bg-card px-3.5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/12 text-violet-500"><UsersRound size={14} aria-hidden="true" /></span>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-ink">{expert.name}</div>
                      <div className="truncate text-[11px] text-ink-tertiary">{expert.title}</div>
                    </div>
                  </div>
                  <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{expert.description}</p>
                </div>
              ))}
            </div>
          </section>

          <WorkbenchProjects
            workbench={workbench}
            projects={projectsLoad.projects}
            status={projectsLoad.status}
            error={projectsLoad.error}
            selectedId={selectedProjectId}
            onSelect={selectProject}
            onRetry={retryProjects}
            onSaved={projectSaved}
            onDeleted={projectDeleted}
            refreshKey={projectsRefreshKey}
          />

          <section data-workbench-boundary className="rounded-xl border border-hairline/40 bg-card px-4 py-3.5">
            <SectionTitle>{t("workbench.home.boundary.title")}</SectionTitle>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">{t("workbench.home.boundary.body")}</p>
          </section>
        </div>
      </div>
    </div>
  );
}

/**
 * The built-in workbench workspace: gallery of installed official workbenches, and each
 * workbench's declarative home whose task cards ask the host to open a bound conversation.
 */
export function WorkbenchPage() {
  const { state, dispatch } = useStore();
  const catalog = useWorkbenchCatalog();
  // Project choice belongs to the workbench id, not to one mounted home: an active-version update
  // remounts the home, and a still-existing selected project must stay selected for launches.
  const [selectedProjects, setSelectedProjects] = useState<Record<string, string | null>>({});
  const selectProject = useCallback((workbenchId: string, id: string | null) => {
    setSelectedProjects((previous) => (previous[workbenchId] === id ? previous : { ...previous, [workbenchId]: id }));
  }, []);
  const [editor, setEditor] = useState<{ initial?: unknown; lockId?: boolean } | null>(null);
  const [draftsToken, setDraftsToken] = useState(0);
  const [submitBox, setSubmitBox] = useState<{ manifest: WorkbenchPackage | null } | null>(null);
  const openNew = useCallback(() => setEditor({}), []);
  const openEdit = useCallback((manifest: unknown) => setEditor({ initial: manifest, lockId: true }), []);
  const openSubmit = useCallback((manifest: WorkbenchPackage) => setSubmitBox({ manifest }), []);
  const openMine = useCallback(() => setSubmitBox({ manifest: null }), []);
  const focus = state.workbenchFocus;
  if (focus.view === "gallery") {
    return (
      <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-app text-ink animate-workspace-in">
        <WorkbenchGallery onNew={openNew} onEdit={openEdit} onSubmitWorkbench={openSubmit} onOpenSubmissions={openMine} reloadToken={draftsToken} />
        {editor && (
          <WorkbenchEditor
            initial={editor.initial}
            lockId={editor.lockId === true}
            onClose={() => { setEditor(null); setDraftsToken((count) => count + 1); }}
            onSaved={() => setDraftsToken((count) => count + 1)}
            onSubmit={(manifest) => { setEditor(null); setDraftsToken((count) => count + 1); setSubmitBox({ manifest }); }}
            onUse={(manifest) => { setEditor(null); setDraftsToken((count) => count + 1); dispatch({ type: "showWorkbench", id: manifest.id }); }}
          />
        )}
        {submitBox && (
          <WorkbenchSubmitDialog
            manifest={submitBox.manifest}
            onClose={() => setSubmitBox(null)}
            onEditManifest={(manifest) => { setSubmitBox(null); setEditor({ initial: manifest, lockId: false }); }}
          />
        )}
      </main>
    );
  }
  const entry = catalog.entries.find((candidate) => candidate.manifest.id === focus.workbenchId);
  const loading = catalog.status === "idle" || catalog.status === "loading";
  // A retained entry is the last good answer, not a confirmation of the current active version.
  // While a refresh is in flight or after it failed, this page is blocked: no stale task cards, no
  // preflight, no launch against a version the host may already have replaced. Only a successful
  // refresh clears this state and mounts the home for whatever the host now reports as active.
  const catalogFailed = catalog.status === "error";
  const catalogUnsettled = catalogFailed || catalog.refreshing;
  const backButton = (
    <button
      type="button"
      onClick={() => dispatch({ type: "showWorkbenches" })}
      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white"
    >
      <ArrowLeft size={14} aria-hidden="true" />{t("workbench.home.back")}
    </button>
  );
  return (
    <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-app text-ink animate-workspace-in">
      {catalogUnsettled ? (
        <div className="min-h-0 flex-1 overflow-y-auto" data-workbench-home-unsettled>
          <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-8 animate-pop-in">
            {catalogFailed ? (
              <div data-workbench-home-catalog-error>
                <CatalogError retained={catalog.entries.length > 0} blocked refreshing={catalog.refreshing} />
              </div>
            ) : (
              <div role="status" data-workbench-home-refreshing className="mt-4 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-[13px] leading-relaxed text-warning">
                {t("workbench.home.catalogRefreshing")}
              </div>
            )}
            {backButton}
          </div>
        </div>
      ) : entry ? (
        // A new active version or content gets a fresh home: its preflight, projects and task cards
        // must come from the manifest the host would bind now, not from the version opened earlier.
        <WorkbenchHomeView
          key={`${entry.manifest.id}@${entry.manifest.version}:${entry.rawSha256 ?? entry.digest ?? entry.origin}`}
          workbench={workbenchForDisplay(entry.manifest, entry.origin)}
          selectedProjectId={selectedProjects[entry.manifest.id] ?? null}
          onSelectProject={selectProject}
          focusTaskId={focus.taskId}
          focusTaskNonce={focus.taskNonce ?? 0}
        />
      ) : loading ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-8 animate-pop-in">
            <div role="status" data-workbench-catalog-loading className="rounded-xl border border-hairline/40 bg-card px-4 py-5 text-[13px] text-ink-secondary">
              {t("workbench.catalog.loading")}
            </div>
            {backButton}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-8 animate-pop-in">
            <div role="alert" data-workbench-not-found className="rounded-xl border border-hairline/40 bg-card px-4 py-5 text-[13px] text-ink-secondary">
              {t("workbench.home.notFound")}
            </div>
            {backButton}
          </div>
        </div>
      )}
    </main>
  );
}