import {
  ArrowLeft, Check, FolderPlus, LoaderCircle, MessageSquare, Pencil, Plus, RotateCw, Trash2, X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import type { WorkbenchPackage } from "../../shared/workbench/index.ts";
import type { LocaleKey } from "@/locales";
import { t } from "@/lib/i18n";
import {
  addWorkbenchProjectSession, createWorkbenchProject, deleteWorkbenchProject, listWorkbenchProjectArtifacts,
  removeWorkbenchProjectSession, renameWorkbenchProject, workbenchProjectErrorMessage,
  type WorkbenchArtifact, type WorkbenchProject, type WorkbenchProjectSession,
} from "@/lib/workbench-api";
import { cn } from "@/lib/cn";
import { useStore } from "@/state/store";
import { AttachmentGallery, type GalleryFile } from "./AttachmentGallery";

export type WorkbenchProjectsLoadState =
  | { status: "loading" | "error"; projects: WorkbenchProject[]; error: string | null }
  | { status: "ready"; projects: WorkbenchProject[]; error: null };

/** UI status is a direct projection of host runtime fields; it is never a percentage or invented stage. */
export function sessionStatusLabel(session: Pick<WorkbenchProjectSession, "busy" | "activity">): "working" | "waiting" | "idle" {
  if (session.busy || session.activity === "working") return "working";
  if (session.activity === "waiting-on-you") return "waiting";
  return "idle";
}

/** Existing gallery component wants a gallery file; only the safe attachment basename is ever supplied. */
export function artifactGalleryFile(artifact: WorkbenchArtifact): GalleryFile {
  return {
    path: artifact.attachmentName,
    name: artifact.displayName,
    private: true,
    mime: artifact.mime,
    ...(artifact.model ? { model: artifact.model } : {}),
    ...(artifact.modelLabel ? { modelLabel: artifact.modelLabel } : {}),
    ...(artifact.source ? { source: artifact.source } : {}),
  };
}

function formatTime(at: number): string {
  return new Date(at).toLocaleString();
}

function statusLabel(status: ReturnType<typeof sessionStatusLabel>): string {
  return t(`workbench.projects.status.${status}` as LocaleKey);
}

function artifactKindLabel(artifact: WorkbenchArtifact): string {
  if (artifact.origin === "voice") return t("workbench.projects.artifacts.kind.voice");
  if (artifact.kind === "image") return t("workbench.projects.artifacts.kind.image");
  if (artifact.kind === "video") return t("workbench.projects.artifacts.kind.video");
  return t("workbench.projects.artifacts.kind.other");
}

function mergeLiveSessions(project: WorkbenchProject, bots: ReturnType<typeof useStore>["state"]["bots"]): WorkbenchProjectSession[] {
  return project.sessions.map((session) => {
    const bot = bots.find((candidate) => candidate.id === session.botId);
    const task = bot?.tasks?.find((candidate) => candidate.threadId === session.threadId);
    if (!task) return session;
    const activity = task.activity && ["working", "waiting-on-you", "idle", "no-signal", "dead", "parked.computer"].includes(task.activity)
      ? task.activity as WorkbenchProjectSession["activity"] : "idle";
    const role = task.workbench?.role?.name;
    return {
      ...session,
      ...(task.title ? { title: task.title } : {}),
      roleName: role ?? session.roleName,
      busy: task.busy === true,
      activity,
    };
  });
}

interface ArtifactsProps {
  workbenchId: string;
  projectId: string;
  refreshKey: string;
}

function ProjectArtifacts({ workbenchId, projectId, refreshKey }: ArtifactsProps) {
  const { dispatch } = useStore();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [artifacts, setArtifacts] = useState<WorkbenchArtifact[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const moreRef = useRef(false);
  // Every initial reload (project, refreshKey, manual token, unmount) advances this generation.
  // Both first-page and load-more responses check it before touching state, so a late response
  // from project A or from before a refresh can never append to or replace project B's cursor.
  const generationRef = useRef(0);

  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    setStatus("loading");
    setArtifacts([]);
    setHasMore(false);
    setNextCursor(null);
    setError(null);
    setMoreError(null);
    moreRef.current = false;
    setLoadingMore(false);
    listWorkbenchProjectArtifacts({ workbenchId, projectId, limit: 12 }).then((page) => {
      if (generationRef.current !== generation) return;
      setArtifacts(page.artifacts);
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
      setStatus("ready");
    }, (failure: unknown) => {
      if (generationRef.current !== generation) return;
      setError(workbenchProjectErrorMessage(failure));
      setStatus("error");
    });
    return () => {
      if (generationRef.current === generation) generationRef.current += 1;
    };
  }, [workbenchId, projectId, refreshKey, token]);

  const loadMore = async () => {
    if (moreRef.current || !nextCursor) return;
    const generation = generationRef.current;
    moreRef.current = true;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await listWorkbenchProjectArtifacts({ workbenchId, projectId, limit: 12, before: nextCursor });
      if (generationRef.current !== generation) return;
      setArtifacts((current) => {
        const seen = new Set(current.map((artifact) => artifact.id));
        return [...current, ...page.artifacts.filter((artifact) => !seen.has(artifact.id))];
      });
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
    } catch (failure) {
      if (generationRef.current !== generation) return;
      setMoreError(workbenchProjectErrorMessage(failure));
    } finally {
      if (generationRef.current === generation) {
        moreRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const visible = artifacts.filter((artifact) => artifact.origin === "generated" || artifact.origin === "voice");
  const others = artifacts.length - visible.length;

  return (
    <section data-workbench-artifacts className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[13px] font-semibold text-ink">{t("workbench.projects.artifacts.title")}</h4>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-tertiary">{t("workbench.projects.artifacts.hint")}</p>
        </div>
        <button
          type="button"
          data-workbench-artifacts-refresh
          disabled={status === "loading"}
          onClick={() => setToken((value) => value + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-hairline/50 px-2.5 py-1 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-55"
        >
          <RotateCw size={12} aria-hidden="true" />{t("workbench.projects.refresh")}
        </button>
      </div>

      {status === "loading" && (
        <div role="status" data-workbench-artifacts-loading className="mt-2.5 rounded-xl border border-hairline/40 bg-card px-3.5 py-3 text-[12px] text-ink-secondary">
          {t("workbench.projects.artifacts.loading")}
        </div>
      )}
      {status === "error" && (
        <div role="alert" data-workbench-artifacts-error className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[12px] text-danger">
          <span>{error ?? t("workbench.projects.failed")}</span>
          <button
            type="button"
            data-workbench-artifacts-retry
            onClick={() => setToken((value) => value + 1)}
            className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {t("workbench.prefs.retry")}
          </button>
        </div>
      )}
      {status === "ready" && visible.length === 0 && (
        <div data-workbench-artifacts-empty className="mt-2.5 rounded-xl border border-dashed border-hairline/60 bg-card/60 px-3.5 py-3 text-[12px] leading-relaxed text-ink-secondary">
          {t("workbench.projects.artifacts.empty")}
        </div>
      )}
      {status === "ready" && others > 0 && (
        <p data-workbench-artifacts-other className="mt-2 text-[11px] leading-relaxed text-ink-tertiary">
          {t("workbench.projects.artifacts.other", { count: others })}
        </p>
      )}
      {status === "ready" && visible.length > 0 && (
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
          {visible.map((artifact) => (
            <article
              key={artifact.id}
              data-workbench-artifact={artifact.id}
              data-artifact-kind={artifact.kind}
              data-artifact-origin={artifact.origin}
              className="flex min-w-0 flex-col gap-2 rounded-xl border border-hairline/40 bg-card p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-medium",
                      artifact.origin === "generated" ? "bg-accent/12 text-accent" : "bg-success/15 text-success",
                    )}>{artifactKindLabel(artifact)}</span>
                    {artifact.modelLabel || artifact.model ? (
                      <span data-workbench-artifact-model className="truncate text-[11px] text-ink-tertiary">{artifact.modelLabel ?? artifact.model}</span>
                    ) : null}
                  </div>
                  <div className="mt-1 break-all text-[12px] font-medium text-ink">{artifact.displayName}</div>
                </div>
                <time dateTime={new Date(artifact.at).toISOString()} className="shrink-0 text-[11px] text-ink-tertiary">{formatTime(artifact.at)}</time>
              </div>
              <div className="min-w-0" data-workbench-artifact-preview>
                {artifact.kind === "image" && artifact.origin === "generated" ? (
                  <AttachmentGallery
                    images={[artifact.attachmentName]}
                    message={{ threadId: artifact.threadId, messageId: artifact.messageId }}
                    className="mb-0 w-full"
                  />
                ) : (artifact.kind === "video" || artifact.kind === "audio") && (artifact.origin === "generated" || artifact.origin === "voice") ? (
                  <AttachmentGallery
                    files={[artifactGalleryFile(artifact)]}
                    message={{ threadId: artifact.threadId, messageId: artifact.messageId }}
                    className="mb-0 w-full"
                  />
                ) : artifact.origin === "voice" && artifact.text ? (
                  <p data-workbench-artifact-text className="whitespace-pre-wrap break-words rounded-lg bg-inset/60 px-2.5 py-2 text-[12px] leading-relaxed text-ink-secondary">{artifact.text}</p>
                ) : null}
              </div>
              {artifact.origin === "voice" && artifact.text && artifact.kind === "audio" && (
                <p data-workbench-artifact-text className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-ink-secondary">{artifact.text}</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  data-workbench-artifact-open
                  onClick={() => dispatch({ type: "switchTask", botId: artifact.botId, threadId: artifact.threadId })}
                  className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[12px] font-medium text-accent transition-colors hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <MessageSquare size={12} aria-hidden="true" />{t("workbench.projects.artifacts.openSource")}
                </button>
                <span className="text-[11px] text-ink-tertiary">{t("workbench.projects.artifacts.completed")}</span>
              </div>
            </article>
          ))}
        </div>
      )}
      {status === "ready" && moreError && (
        <div role="alert" data-workbench-artifacts-more-error className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-[12px] text-danger">
          <span>{moreError}</span>
          <button type="button" onClick={() => void loadMore()} className="rounded-lg border border-danger/30 px-2 py-0.5 font-medium">{t("workbench.prefs.retry")}</button>
        </div>
      )}
      {status === "ready" && hasMore && nextCursor && (
        <button
          type="button"
          data-workbench-artifacts-more
          disabled={loadingMore}
          onClick={() => void loadMore()}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-hairline/50 px-3 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-wait disabled:opacity-60"
        >
          {loadingMore && <LoaderCircle size={12} className="animate-spin" aria-hidden="true" />}
          {loadingMore ? t("workbench.projects.artifacts.loadingMore") : t("workbench.projects.artifacts.loadMore")}
        </button>
      )}
    </section>
  );
}

export interface WorkbenchProjectsProps {
  workbench: WorkbenchPackage;
  projects: WorkbenchProject[];
  status: WorkbenchProjectsLoadState["status"];
  error: string | null;
  selectedId: string | null;
  onSelect(id: string | null): void;
  onRetry(): void;
  onSaved(project: WorkbenchProject): void;
  onDeleted(projectId: string): void;
  /** Changes whenever a relevant live task's busy/activity/title changes; artifacts are reloaded on completion. */
  refreshKey: string;
}

export function WorkbenchProjects({
  workbench, projects, status, error, selectedId, onSelect, onRetry, onSaved, onDeleted, refreshKey,
}: WorkbenchProjectsProps) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [candidateKey, setCandidateKey] = useState("");
  const confirmDeleteRef = useRef<HTMLButtonElement>(null);

  // The destructive confirmation replaces the action row: move keyboard focus into it so the
  // choice is available immediately instead of dropping focus onto the document body.
  useEffect(() => {
    if (confirmDelete) confirmDeleteRef.current?.focus();
  }, [confirmDelete]);

  const selected = projects.find((project) => project.id === selectedId) ?? null;
  const liveSelected = useMemo(() => selected ? { ...selected, sessions: mergeLiveSessions(selected, state.bots) } : null, [selected, state.bots]);

  useEffect(() => {
    setRenaming(false);
    setConfirmDelete(false);
    setActionError(null);
    setCandidateKey("");
    if (selected) setRenameValue(selected.name);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps -- only reset drafts when switching projects

  useEffect(() => {
    if (status === "ready" && selectedId && !projects.some((project) => project.id === selectedId)) onSelect(null);
  }, [status, projects, selectedId, onSelect]);

  const candidates = useMemo(() => {
    if (!liveSelected) return [] as Array<{ key: string; botId: string; botName: string; threadId: string; title: string }>;
    const organized = new Set<string>();
    for (const project of projects) for (const session of project.sessions) organized.add(`${session.botId}\u0000${session.threadId}`);
    const found: Array<{ key: string; botId: string; botName: string; threadId: string; title: string }> = [];
    for (const bot of state.bots) {
      for (const task of bot.tasks ?? []) {
        if (task.workbench?.workbenchId !== workbench.id || task.archivedAt !== undefined) continue;
        const key = `${bot.id}\u0000${task.threadId}`;
        if (organized.has(key)) continue;
        found.push({ key: `${bot.id}:${task.threadId}`, botId: bot.id, botName: bot.name ?? bot.id, threadId: task.threadId, title: task.workbench.taskTitle || task.title });
      }
    }
    return found;
  }, [liveSelected, projects, state.bots, workbench.id]);

  const createProject = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setActionError(t("workbench.projects.error.nameInvalid"));
      return;
    }
    setSaving("create");
    setActionError(null);
    try {
      const created = await createWorkbenchProject({ workbenchId: workbench.id, name: trimmed });
      onSaved(created);
      setName("");
      onSelect(created.id);
    } catch (failure) {
      setActionError(workbenchProjectErrorMessage(failure));
    } finally {
      setSaving(null);
    }
  };

  const saveRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!liveSelected || saving) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setActionError(t("workbench.projects.error.nameInvalid"));
      return;
    }
    setSaving("rename");
    setActionError(null);
    try {
      const renamed = await renameWorkbenchProject({ workbenchId: workbench.id, projectId: liveSelected.id, name: trimmed });
      onSaved(renamed);
      setRenameValue(renamed.name);
      setRenaming(false);
    } catch (failure) {
      setActionError(workbenchProjectErrorMessage(failure));
    } finally {
      setSaving(null);
    }
  };

  const deleteProject = async () => {
    if (!liveSelected || saving) return;
    setSaving("delete");
    setActionError(null);
    try {
      await deleteWorkbenchProject({ workbenchId: workbench.id, projectId: liveSelected.id });
      onDeleted(liveSelected.id);
      setConfirmDelete(false);
    } catch (failure) {
      setActionError(workbenchProjectErrorMessage(failure));
    } finally {
      setSaving(null);
    }
  };

  const addSession = async () => {
    if (!liveSelected || saving) return;
    const candidate = candidates.find((entry) => entry.key === candidateKey);
    if (!candidate) return;
    setSaving("add-session");
    setActionError(null);
    try {
      const saved = await addWorkbenchProjectSession({
        workbenchId: workbench.id, projectId: liveSelected.id, botId: candidate.botId, threadId: candidate.threadId,
      });
      onSaved(saved);
      setCandidateKey("");
    } catch (failure) {
      setActionError(workbenchProjectErrorMessage(failure));
    } finally {
      setSaving(null);
    }
  };

  const removeSession = async (session: WorkbenchProjectSession) => {
    if (!liveSelected || saving) return;
    setSaving(`remove:${session.botId}:${session.threadId}`);
    setActionError(null);
    try {
      const saved = await removeWorkbenchProjectSession({
        workbenchId: workbench.id, projectId: liveSelected.id, botId: session.botId, threadId: session.threadId,
      });
      onSaved(saved);
    } catch (failure) {
      setActionError(workbenchProjectErrorMessage(failure));
    } finally {
      setSaving(null);
    }
  };

  return (
    <section data-workbench-projects className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-ink">{t("workbench.projects.title")}</h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{t("workbench.projects.subtitle")}</p>
        </div>
        <button
          type="button"
          data-workbench-projects-refresh
          disabled={status === "loading"}
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded-lg border border-hairline/50 px-2.5 py-1 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-55"
        >
          <RotateCw size={12} aria-hidden="true" />{t("workbench.projects.refresh")}
        </button>
      </div>

      {status === "error" && (
        <div role="alert" data-workbench-projects-error className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[12px] text-danger">
          <span>{error ?? t("workbench.projects.failed")}</span>
          <button
            type="button"
            data-workbench-projects-retry
            onClick={onRetry}
            className="rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {t("workbench.prefs.retry")}
          </button>
        </div>
      )}
      {status === "loading" && projects.length === 0 && (
        <div role="status" data-workbench-projects-loading className="mt-3 rounded-xl border border-hairline/40 bg-card px-3.5 py-3 text-[12px] text-ink-secondary">
          {t("workbench.projects.loading")}
        </div>
      )}

      {status !== "error" || projects.length > 0 ? (
        <>
          {status === "ready" && (
            <form onSubmit={(event) => void createProject(event)} className="mt-3 flex flex-wrap items-end gap-2" data-workbench-project-create-form>
              <label className="min-w-[180px] flex-1">
                <span className="sr-only">{t("workbench.projects.nameLabel")}</span>
                <input
                  type="text"
                  value={name}
                  maxLength={80}
                  disabled={saving !== null}
                  data-workbench-project-name-input
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t("workbench.projects.namePlaceholder")}
                  className="h-9 w-full rounded-lg border border-hairline/60 bg-card px-3 text-[13px] text-ink placeholder:text-ink-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60"
                />
              </label>
              <button
                type="submit"
                data-workbench-project-create
                disabled={saving !== null || !name.trim()}
                aria-busy={saving === "create"}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-55"
              >
                {saving === "create" ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <FolderPlus size={14} aria-hidden="true" />}
                {t("workbench.projects.create")}
              </button>
            </form>
          )}

          {status === "ready" && projects.length === 0 && (
            <div data-workbench-projects-empty className="mt-3 rounded-xl border border-dashed border-hairline/60 bg-card/60 px-4 py-4 text-[12px] leading-relaxed text-ink-secondary">
              {t("workbench.projects.empty")}
            </div>
          )}
          {projects.length > 0 && (
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => {
                const current = project.id === selectedId;
                return (
                  <article key={project.id} data-workbench-project={project.id} className={cn(
                    "flex min-w-0 flex-col rounded-xl border bg-card transition-colors",
                    current ? "border-accent/60 ring-1 ring-accent/25" : "border-hairline/40 hover:border-accent/35",
                  )}>
                    <button
                      type="button"
                      data-workbench-project-open
                      aria-pressed={current}
                      onClick={() => onSelect(project.id)}
                      className="flex min-w-0 flex-1 flex-col gap-1 rounded-xl px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    >
                      <span className="break-words text-[14px] font-semibold text-ink">{project.name}</span>
                      <span data-workbench-project-count className="text-[12px] text-ink-secondary">
                        {t("workbench.projects.sessionCount", { count: project.sessions.length })}
                      </span>
                      <span className="text-[11px] text-ink-tertiary">{t("workbench.projects.updated", { time: formatTime(project.updatedAt) })}</span>
                    </button>
                  </article>
                );
              })}
            </div>
          )}

          {actionError && (
            <div role="alert" data-workbench-project-action-error className="mt-3 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[12px] text-danger">
              {actionError}
            </div>
          )}

          {liveSelected && (
            <section data-workbench-project-detail={liveSelected.id} aria-label={t("workbench.projects.detailAria", { name: liveSelected.name })} className="mt-4 rounded-xl border border-hairline/40 bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <button
                    type="button"
                    data-workbench-project-back
                    onClick={() => onSelect(null)}
                    className="inline-flex items-center gap-1 text-[12px] text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded"
                  >
                    <ArrowLeft size={13} aria-hidden="true" />{t("workbench.projects.back")}
                  </button>
                  <h3 className="mt-2 break-words text-[17px] font-semibold text-ink">{liveSelected.name}</h3>
                  <p className="mt-0.5 text-[11px] text-ink-tertiary">{t("workbench.projects.updated", { time: formatTime(liveSelected.updatedAt) })}</p>
                </div>
                {!renaming && !confirmDelete && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-workbench-project-rename
                      disabled={saving !== null}
                      onClick={() => { setRenameValue(liveSelected.name); setRenaming(true); setActionError(null); }}
                      className="inline-flex items-center gap-1 rounded-lg border border-hairline/50 px-2.5 py-1 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-55"
                    >
                      <Pencil size={12} aria-hidden="true" />{t("workbench.projects.rename")}
                    </button>
                    <button
                      type="button"
                      data-workbench-project-delete
                      disabled={saving !== null}
                      onClick={() => { setConfirmDelete(true); setRenaming(false); setActionError(null); }}
                      className="inline-flex items-center gap-1 rounded-lg border border-danger/30 px-2.5 py-1 text-[12px] font-medium text-danger transition-colors hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-55"
                    >
                      <Trash2 size={12} aria-hidden="true" />{t("workbench.projects.delete")}
                    </button>
                  </div>
                )}
              </div>

              {renaming && (
                <form onSubmit={(event) => void saveRename(event)} className="mt-3 flex flex-wrap items-end gap-2" data-workbench-project-rename-form>
                  <label className="min-w-[180px] flex-1">
                    <span className="sr-only">{t("workbench.projects.nameLabel")}</span>
                    <input
                      type="text"
                      autoFocus
                      value={renameValue}
                      maxLength={80}
                      disabled={saving !== null}
                      data-workbench-project-rename-input
                      onChange={(event) => setRenameValue(event.target.value)}
                      className="h-9 w-full rounded-lg border border-hairline/60 bg-inset px-3 text-[13px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60"
                    />
                  </label>
                  <button type="submit" data-workbench-project-rename-save disabled={saving !== null || !renameValue.trim()} className="inline-flex h-9 items-center gap-1 rounded-lg bg-accent px-3 text-[12px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-55">
                    {saving === "rename" ? <LoaderCircle size={13} className="animate-spin" aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}{t("workbench.projects.save")}
                  </button>
                  <button type="button" disabled={saving !== null} onClick={() => { setRenaming(false); setRenameValue(liveSelected.name); setActionError(null); }} className="inline-flex h-9 items-center gap-1 rounded-lg border border-hairline/50 px-3 text-[12px] font-medium text-ink-secondary disabled:opacity-55">
                    <X size={13} aria-hidden="true" />{t("workbench.projects.cancel")}
                  </button>
                </form>
              )}

              {confirmDelete && (
                <div role="alertdialog" aria-label={t("workbench.projects.deleteConfirm.title")} data-workbench-project-delete-confirm className="mt-3 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-3">
                  <div className="text-[13px] font-semibold text-danger">{t("workbench.projects.deleteConfirm.title", { name: liveSelected.name })}</div>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("workbench.projects.deleteConfirm.body")}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      ref={confirmDeleteRef}
                      data-workbench-project-delete-confirm-button
                      disabled={saving !== null}
                      onClick={() => void deleteProject()}
                      className="inline-flex items-center gap-1 rounded-lg bg-danger px-3 py-1.5 text-[12px] font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-55"
                    >
                      {saving === "delete" && <LoaderCircle size={12} className="animate-spin" aria-hidden="true" />}{t("workbench.projects.deleteConfirm.confirm")}
                    </button>
                    <button type="button" disabled={saving !== null} onClick={() => { setConfirmDelete(false); setActionError(null); }} className="rounded-lg border border-hairline/50 px-3 py-1.5 text-[12px] font-medium text-ink-secondary disabled:opacity-55">
                      {t("workbench.projects.cancel")}
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-5">
                <h4 className="text-[13px] font-semibold text-ink">{t("workbench.projects.sessions.title")}</h4>
                <p className="mt-0.5 text-[12px] leading-relaxed text-ink-tertiary">{t("workbench.projects.sessions.hint")}</p>
                {liveSelected.sessions.length === 0 ? (
                  <div data-workbench-project-sessions-empty className="mt-2.5 rounded-xl border border-dashed border-hairline/60 px-3.5 py-3 text-[12px] leading-relaxed text-ink-secondary">
                    {t("workbench.projects.sessions.empty")}
                  </div>
                ) : (
                  <ul className="mt-2.5 flex flex-col gap-2">
                    {liveSelected.sessions.map((session) => {
                      const statusKey = sessionStatusLabel(session);
                      const removing = saving === `remove:${session.botId}:${session.threadId}`;
                      return (
                        <li key={`${session.botId}:${session.threadId}`} data-workbench-project-session={session.threadId} className="flex flex-col gap-2 rounded-xl border border-hairline/40 bg-inset/40 px-3.5 py-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span data-workbench-session-status={statusKey} className={cn(
                                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                                statusKey === "working" ? "bg-accent/12 text-accent" : statusKey === "waiting" ? "bg-warning/15 text-warning" : "bg-control text-ink-secondary",
                              )}>
                                {statusLabel(statusKey)}
                              </span>
                              <span data-workbench-session-role className="rounded-full bg-control px-2 py-0.5 text-[11px] text-ink-secondary">
                                {session.roleName ? t("workbench.projects.role", { role: session.roleName }) : t("workbench.projects.noRole")}
                              </span>
                            </div>
                            <div className="mt-1.5 break-words text-[13px] font-medium text-ink">{session.title}</div>
                            <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-ink-tertiary">
                              <span>{session.botName}</span>
                              {session.taskTitle && session.taskTitle !== session.title && <span>· {session.taskTitle}</span>}
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              data-workbench-open-session
                              onClick={() => dispatch({ type: "switchTask", botId: session.botId, threadId: session.threadId })}
                              className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                            >
                              <MessageSquare size={12} aria-hidden="true" />{t("workbench.projects.sessions.open")}
                            </button>
                            <button
                              type="button"
                              data-workbench-remove-session
                              disabled={saving !== null}
                              aria-label={t("workbench.projects.sessions.removeAria", { title: session.title })}
                              onClick={() => void removeSession(session)}
                              className="inline-flex items-center gap-1 rounded-lg border border-hairline/50 px-2.5 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-55"
                            >
                              {removing ? <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> : <X size={12} aria-hidden="true" />}{t("workbench.projects.sessions.remove")}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="mt-2 text-[11px] leading-relaxed text-ink-tertiary">{t("workbench.projects.sessions.retainHint")}</p>

                <div className="mt-3 flex flex-wrap items-end gap-2" data-workbench-project-add-session>
                  <label className="min-w-[190px] flex-1">
                    <span className="mb-1 block text-[11px] font-medium text-ink-secondary">{t("workbench.projects.sessions.addLabel")}</span>
                    <select
                      data-workbench-project-add-session-select
                      value={candidateKey}
                      disabled={saving !== null || candidates.length === 0}
                      onChange={(event) => setCandidateKey(event.target.value)}
                      className="h-8 w-full rounded-lg border border-hairline/60 bg-inset px-2.5 text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-55"
                    >
                      <option value="">{candidates.length === 0 ? t("workbench.projects.sessions.noCandidates") : t("workbench.projects.sessions.chooseCandidate")}</option>
                      {candidates.map((candidate) => (
                        <option key={candidate.key} value={candidate.key}>{candidate.botName} · {candidate.title}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    data-workbench-project-add-session-button
                    disabled={saving !== null || !candidateKey}
                    onClick={() => void addSession()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-hairline/50 px-2.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {saving === "add-session" ? <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> : <Plus size={12} aria-hidden="true" />}{t("workbench.projects.sessions.add")}
                  </button>
                </div>
              </div>

              <ProjectArtifacts key={`${workbench.id}:${liveSelected.id}`} workbenchId={workbench.id} projectId={liveSelected.id} refreshKey={refreshKey} />
            </section>
          )}
        </>
      ) : null}
    </section>
  );
}
