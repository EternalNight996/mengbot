// Browser client for the host-authoritative workbench API.
//
// The host decides whether a workbench is enabled, whether an assistant may host a task, which
// tools it may use and what role guidance applies. Nothing here writes role guidance into a draft
// or stores an execution switch in browser storage: the UI only reads host state and asks the host
// to open a real, bound conversation.
import { ApiError, api } from "@/state/api";
import { useEffect, useSyncExternalStore } from "react";
import { t } from "./i18n";

export interface WorkbenchTaskCheck {
  ok: boolean;
  code?: string;
  error?: string;
  engine?: string | null;
  missing?: string[];
}

export interface WorkbenchLaunchAnswer {
  botId: string;
  threadId: string;
  task: { threadId: string; title?: string };
  projectId?: string;
}

/** Host-refused reasons and how the person should read them. */
function refusalMessage(code: string, detail: { engine?: string | null; missing?: string[]; rollback?: unknown } = {}, fallback = t("workbench.launch.failed")): string {
  switch (code) {
    case "workbench_disabled":
      return t("workbench.launch.disabled");
    case "engine_unsupported":
      return t("workbench.launch.engineUnsupported", { engine: detail.engine ?? t("workbench.launch.unknownEngine") });
    case "tools_unavailable":
      return t("workbench.launch.toolsUnavailable", { tools: (detail.missing ?? []).join(", ") });
    case "tool_policy_invalid":
      return t("workbench.launch.toolPolicyInvalid");
    case "bot_unavailable":
      return t("workbench.launch.botUnavailable");
    case "project_name_invalid":
      return t("workbench.projects.error.nameInvalid");
    case "project_limit":
      return t("workbench.projects.error.projectLimit");
    case "session_limit":
      return t("workbench.projects.error.sessionLimit");
    case "session_other_project":
      return t("workbench.projects.error.sessionOtherProject");
    case "session_invalid":
      return t("workbench.projects.error.sessionInvalid");
    case "session_unavailable":
      return t("workbench.projects.error.sessionUnavailable");
    case "project_unknown":
    case "project_not_found":
      return t("workbench.projects.error.projectUnknown");
    case "projects_corrupt":
      return t("workbench.projects.error.corrupt");
    case "projects_write_failed":
      return t("workbench.projects.error.writeFailed");
    case "project_attach_failed":
      // Never claim cleanup the host did not confirm: the response's rollback field is authoritative.
      if (detail.rollback === "complete") return t("workbench.projects.error.attachFailedRolledBack");
      if (detail.rollback === "failed") return t("workbench.projects.error.attachFailedRollbackFailed");
      if (detail.rollback === "not_needed") return t("workbench.projects.error.attachFailedReused");
      return t("workbench.projects.error.attachFailed");
    default:
      return fallback;
  }
}

/** Localized explanation for a failed launch (ApiError from the host, or a network/unknown error). */
export function workbenchErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body.code === "string") {
    const body = error.body as { code: string; engine?: string | null; missing?: unknown; rollback?: unknown };
    return refusalMessage(body.code, { engine: body.engine, missing: Array.isArray(body.missing) ? body.missing.filter((item): item is string => typeof item === "string") : [], rollback: body.rollback });
  }
  return t("workbench.launch.failed");
}

/** Localized explanation for a failed project/book/artifact operation (never an optimistic success message). */
export function workbenchProjectErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body.code === "string") {
    const rollback = (error.body as { rollback?: unknown }).rollback;
    return refusalMessage(error.body.code, { rollback }, t("workbench.projects.failed"));
  }
  return t("workbench.projects.failed");
}

/** Localized reason why a preflighted task cannot start (empty when it can). */
export function workbenchCheckMessage(check: WorkbenchTaskCheck | undefined): string {
  if (!check || check.ok) return "";
  return refusalMessage(check.code ?? "", { engine: check.engine, missing: check.missing });
}

export interface WorkbenchPrefsSnapshot {
  status: "idle" | "loading" | "ready" | "error";
  /** workbench id -> host-persisted switch. Empty until the first successful load. */
  enabled: Record<string, boolean>;
  /** Workbench ids whose PUT is in flight. */
  pending: Record<string, boolean>;
  /** Last load failure; null when the host answered. */
  error: string | null;
}

const IDLE: WorkbenchPrefsSnapshot = { status: "idle", enabled: {}, pending: {}, error: null };
let snapshot: WorkbenchPrefsSnapshot = IDLE;
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function publish(next: WorkbenchPrefsSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

function sanitizeEnabled(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const enabled: Record<string, boolean> = {};
  for (const [id, flag] of Object.entries(value as Record<string, unknown>)) {
    if (id === "__proto__" || id === "constructor" || id === "prototype") continue;
    if (typeof flag === "boolean") enabled[id] = flag;
  }
  return enabled;
}

export function workbenchPrefsSnapshot(): WorkbenchPrefsSnapshot {
  return snapshot;
}

export function subscribeWorkbenchPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Shared host-switch hook: subscribes to the module snapshot and asks the host once per mount.
 * The sidebar switcher, the workspace hub and every workbench home read the same answer, so a
 * disabled workbench disappears from the switcher as soon as the host says so.
 */
export function useWorkbenchPrefs(): WorkbenchPrefsSnapshot {
  const current = useSyncExternalStore(subscribeWorkbenchPrefs, workbenchPrefsSnapshot, workbenchPrefsSnapshot);
  useEffect(() => { void loadWorkbenchPrefs(); }, []);
  return current;
}

/**
 * Reads the host's switches. Concurrent callers share one request; a ready snapshot is reused
 * unless `force` is set (the retry button after an error).
 */
export function loadWorkbenchPrefs(force = false): Promise<void> {
  if (loading) return loading;
  if (snapshot.status === "ready" && !force) return Promise.resolve();
  publish({ ...snapshot, status: "loading", error: null });
  loading = api<{ enabled?: unknown }>("/api/workbenches/prefs")
    .then((answer) => {
      publish({ ...snapshot, status: "ready", enabled: sanitizeEnabled(answer?.enabled), error: null });
    })
    .catch((error: unknown) => {
      console.warn("workbench preferences could not be loaded", error instanceof Error ? error.message : error);
      publish({ ...snapshot, status: "error", error: error instanceof Error ? error.message : "request failed" });
    })
    .finally(() => { loading = null; });
  return loading;
}

/**
 * Asks the host to persist one switch and adopts the host's answer. Rejects when the host refuses
 * or cannot be reached; the previous value is kept and the caller shows the failure.
 */
export async function setWorkbenchEnabled(id: string, enabled: boolean): Promise<void> {
  if (snapshot.status !== "ready") throw new Error("Workbench switches are not loaded from the host yet.");
  if (snapshot.pending[id]) throw new Error("A workbench switch is already being saved.");
  publish({ ...snapshot, pending: { ...snapshot.pending, [id]: true } });
  try {
    const answer = await api<{ enabled?: unknown }>("/api/workbenches/prefs", {
      method: "PUT",
      body: JSON.stringify({ workbenchId: id, enabled }),
    });
    const { [id]: _settled, ...pending } = snapshot.pending;
    publish({ ...snapshot, enabled: sanitizeEnabled(answer?.enabled), pending, status: "ready", error: null });
  } catch (error) {
    const { [id]: _settled, ...pending } = snapshot.pending;
    publish({ ...snapshot, pending });
    throw error;
  }
}

/**
 * Asks the host to open a real conversation bound to an official workbench task. The host picks
 * the role, tools and system prompt; this request carries only ids.
 */
export async function launchWorkbenchTask(input: { workbenchId: string; taskId: string; botId?: string; projectId?: string }): Promise<WorkbenchLaunchAnswer> {
  const answer = await api<WorkbenchLaunchAnswer>("/api/workbenches/tasks", {
    method: "POST",
    body: JSON.stringify({
      workbenchId: input.workbenchId, taskId: input.taskId,
      ...(input.botId ? { botId: input.botId } : {}),
      ...(input.projectId ? { projectId: input.projectId } : {}),
    }),
  });
  if (!answer || typeof answer.botId !== "string" || typeof answer.threadId !== "string") {
    throw new Error("The host returned an invalid workbench launch answer.");
  }
  return answer;
}

/** Reads, per task card, whether the host would start it right now for this assistant. Never creates anything. */
export async function checkWorkbenchTasks(input: { workbenchId: string; botId?: string; projectId?: string }): Promise<Record<string, WorkbenchTaskCheck>> {
  const query = new URLSearchParams({ workbenchId: input.workbenchId });
  if (input.botId) query.set("botId", input.botId);
  if (input.projectId) query.set("projectId", input.projectId);
  const answer = await api<{ tasks?: unknown }>(`/api/workbenches/tasks?${query.toString()}`);
  if (!answer || !answer.tasks || typeof answer.tasks !== "object" || Array.isArray(answer.tasks)) {
    throw new Error("The host returned an invalid workbench preflight answer.");
  }
  const tasks: Record<string, WorkbenchTaskCheck> = {};
  for (const [id, value] of Object.entries(answer.tasks as Record<string, unknown>)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const raw = value as Record<string, unknown>;
    tasks[id] = {
      ok: raw.ok === true,
      ...(typeof raw.code === "string" ? { code: raw.code } : {}),
      ...(typeof raw.error === "string" ? { error: raw.error } : {}),
      ...(typeof raw.engine === "string" || raw.engine === null ? { engine: raw.engine as string | null } : {}),
      ...(Array.isArray(raw.missing) ? { missing: raw.missing.filter((item): item is string => typeof item === "string") } : {}),
    };
  }
  return tasks;
}

// ---------------------------------------------------------------------------------------------------------------
// Project book, live member view and completed real media.

export interface WorkbenchProjectSession {
  botId: string;
  threadId: string;
  addedAt: number;
  botName: string;
  /** Current task title and the official task title from the host binding. */
  title: string;
  taskTitle: string;
  roleName: string | null;
  /** Runtime truth from the host: only these fields drive the UI's working/waiting/idle label. */
  busy: boolean;
  activity: "working" | "waiting-on-you" | "idle" | "no-signal" | "dead" | "parked.computer";
}

export interface WorkbenchProject {
  id: string;
  workbenchId: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Only visible, live, open bound tasks. Deleted/archived/invisible references are already omitted by the host. */
  sessions: WorkbenchProjectSession[];
}

export interface WorkbenchArtifact {
  id: string;
  messageId: string;
  threadId: string;
  botId: string;
  at: number;
  kind: "image" | "video" | "audio" | "other";
  origin: "generated" | "voice" | "other";
  mime: string;
  displayName: string;
  /** Basename only: the UI builds the existing preview/file requests from this, never from an absolute path. */
  attachmentName: string;
  model?: string;
  modelLabel?: string;
  source?: "mb" | "own";
  text?: string;
}

export interface WorkbenchArtifactPage {
  artifacts: WorkbenchArtifact[];
  hasMore: boolean;
  nextCursor: string | null;
}

const ACTIVITIES = new Set<WorkbenchProjectSession["activity"]>(["working", "waiting-on-you", "idle", "no-signal", "dead", "parked.computer"]);
const ARTIFACT_KINDS = new Set<WorkbenchArtifact["kind"]>(["image", "video", "audio", "other"]);
const ARTIFACT_ORIGINS = new Set<WorkbenchArtifact["origin"]>(["generated", "voice", "other"]);

function text(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function parseProject(value: unknown): WorkbenchProject {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The host returned an invalid workbench project.");
  const raw = value as Record<string, unknown>;
  if (!text(raw.id) || !text(raw.workbenchId) || typeof raw.name !== "string" || typeof raw.createdAt !== "number" || typeof raw.updatedAt !== "number" || !Array.isArray(raw.sessions)) {
    throw new Error("The host returned an invalid workbench project.");
  }
  const sessions: WorkbenchProjectSession[] = raw.sessions.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("The host returned an invalid workbench project session.");
    const session = entry as Record<string, unknown>;
    if (!text(session.botId) || !text(session.threadId) || typeof session.addedAt !== "number" || typeof session.botName !== "string"
      || typeof session.title !== "string" || typeof session.taskTitle !== "string" || typeof session.busy !== "boolean"
      || typeof session.activity !== "string" || !ACTIVITIES.has(session.activity as WorkbenchProjectSession["activity"])
      || !(session.roleName === null || typeof session.roleName === "string")) {
      throw new Error("The host returned an invalid workbench project session.");
    }
    return {
      botId: session.botId, threadId: session.threadId, addedAt: session.addedAt, botName: session.botName,
      title: session.title, taskTitle: session.taskTitle, roleName: session.roleName,
      busy: session.busy, activity: session.activity as WorkbenchProjectSession["activity"],
    };
  });
  return { id: raw.id, workbenchId: raw.workbenchId, name: raw.name, createdAt: raw.createdAt, updatedAt: raw.updatedAt, sessions };
}

function parseProjectAnswer(answer: { project?: unknown } | null | undefined): WorkbenchProject {
  if (!answer || typeof answer !== "object") throw new Error("The host returned an invalid workbench project.");
  return parseProject(answer.project);
}

export async function listWorkbenchProjects(workbenchId: string): Promise<WorkbenchProject[]> {
  const query = new URLSearchParams({ workbenchId });
  const answer = await api<{ projects?: unknown }>(`/api/workbenches/projects?${query.toString()}`);
  if (!answer || !Array.isArray(answer.projects)) throw new Error("The host returned an invalid workbench projects answer.");
  return answer.projects.map(parseProject);
}

export async function createWorkbenchProject(input: { workbenchId: string; name: string }): Promise<WorkbenchProject> {
  return parseProjectAnswer(await api<{ project?: unknown }>("/api/workbenches/projects", {
    method: "POST", body: JSON.stringify({ workbenchId: input.workbenchId, name: input.name }),
  }));
}

export async function renameWorkbenchProject(input: { workbenchId: string; projectId: string; name: string }): Promise<WorkbenchProject> {
  return parseProjectAnswer(await api<{ project?: unknown }>(`/api/workbenches/projects/${encodeURIComponent(input.projectId)}`, {
    method: "PATCH", body: JSON.stringify({ workbenchId: input.workbenchId, name: input.name }),
  }));
}

export async function deleteWorkbenchProject(input: { workbenchId: string; projectId: string }): Promise<void> {
  const query = new URLSearchParams({ workbenchId: input.workbenchId });
  await api<{ ok?: unknown }>(`/api/workbenches/projects/${encodeURIComponent(input.projectId)}?${query.toString()}`, { method: "DELETE" });
}

export async function addWorkbenchProjectSession(input: { workbenchId: string; projectId: string; botId: string; threadId: string }): Promise<WorkbenchProject> {
  return parseProjectAnswer(await api<{ project?: unknown }>(`/api/workbenches/projects/${encodeURIComponent(input.projectId)}/sessions`, {
    method: "POST", body: JSON.stringify({ workbenchId: input.workbenchId, botId: input.botId, threadId: input.threadId }),
  }));
}

export async function removeWorkbenchProjectSession(input: { workbenchId: string; projectId: string; botId: string; threadId: string }): Promise<WorkbenchProject> {
  const query = new URLSearchParams({ workbenchId: input.workbenchId, botId: input.botId, threadId: input.threadId });
  return parseProjectAnswer(await api<{ project?: unknown }>(`/api/workbenches/projects/${encodeURIComponent(input.projectId)}/sessions?${query.toString()}`, { method: "DELETE" }));
}

function parseArtifact(value: unknown): WorkbenchArtifact {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The host returned an invalid workbench artifact.");
  const raw = value as Record<string, unknown>;
  if (!text(raw.id) || !text(raw.messageId) || !text(raw.threadId) || !text(raw.botId) || typeof raw.at !== "number"
    || typeof raw.kind !== "string" || !ARTIFACT_KINDS.has(raw.kind as WorkbenchArtifact["kind"])
    || typeof raw.origin !== "string" || !ARTIFACT_ORIGINS.has(raw.origin as WorkbenchArtifact["origin"])
    || !text(raw.mime) || typeof raw.displayName !== "string" || !text(raw.attachmentName)) {
    throw new Error("The host returned an invalid workbench artifact.");
  }
  return {
    id: raw.id, messageId: raw.messageId, threadId: raw.threadId, botId: raw.botId, at: raw.at,
    kind: raw.kind as WorkbenchArtifact["kind"], origin: raw.origin as WorkbenchArtifact["origin"],
    mime: raw.mime, displayName: raw.displayName, attachmentName: raw.attachmentName,
    ...(typeof raw.model === "string" ? { model: raw.model } : {}),
    ...(typeof raw.modelLabel === "string" ? { modelLabel: raw.modelLabel } : {}),
    ...(raw.source === "mb" || raw.source === "own" ? { source: raw.source } : {}),
    ...(typeof raw.text === "string" ? { text: raw.text } : {}),
  };
}

export async function listWorkbenchProjectArtifacts(input: { workbenchId: string; projectId: string; limit?: number; before?: string }): Promise<WorkbenchArtifactPage> {
  const query = new URLSearchParams({ workbenchId: input.workbenchId });
  if (input.limit !== undefined) query.set("limit", String(input.limit));
  if (input.before) query.set("before", input.before);
  const answer = await api<{ artifacts?: unknown; hasMore?: unknown; nextCursor?: unknown }>(`/api/workbenches/projects/${encodeURIComponent(input.projectId)}/artifacts?${query.toString()}`);
  if (!answer || !Array.isArray(answer.artifacts) || typeof answer.hasMore !== "boolean"
    || !(answer.nextCursor === null || typeof answer.nextCursor === "string")) {
    throw new Error("The host returned an invalid workbench artifacts answer.");
  }
  const artifacts = answer.artifacts.map(parseArtifact);
  if (answer.hasMore && !answer.nextCursor) throw new Error("The host returned an invalid workbench artifacts answer.");
  return { artifacts, hasMore: answer.hasMore, nextCursor: answer.nextCursor as string | null };
}

/** One local community draft as the host validated it. Secrets never belong in a manifest. */
export interface WorkbenchDraftIssue { path: string; code: string; message: string }
export interface WorkbenchDraftView { manifest: unknown; valid: boolean; issues?: WorkbenchDraftIssue[]; updatedAt: string; revision: number }
const draftIssues = (value: unknown): WorkbenchDraftIssue[] => Array.isArray(value) ? value.flatMap((raw) => { if (!raw || typeof raw !== "object") return []; const issue = raw as Record<string, unknown>; return typeof issue.path === "string" && typeof issue.code === "string" && typeof issue.message === "string" ? [{ path: issue.path, code: issue.code, message: issue.message }] : []; }) : [];
/** Host-side validation with the current real host facts (same shared validator as save). */
export async function validateWorkbenchDraft(manifest: unknown): Promise<{ ok: boolean; issues: WorkbenchDraftIssue[] }> {
  const answer = await api<{ ok?: unknown; issues?: unknown }>("/api/workbenches/validate", { method: "POST", body: JSON.stringify({ manifest }) });
  return { ok: answer?.ok === true, issues: draftIssues(answer?.issues) };
}
/** Lists every stored draft, including invalid ones so the author can fix them. */
export async function listWorkbenchDrafts(): Promise<WorkbenchDraftView[]> {
  const answer = await api<{ drafts?: unknown }>("/api/workbenches/drafts");
  if (!Array.isArray(answer?.drafts)) return [];
  return answer.drafts.flatMap((raw) => { if (!raw || typeof raw !== "object") return []; const row = raw as Record<string, unknown>; return typeof row.revision === "number" && typeof row.updatedAt === "string" ? [{ manifest: row.manifest, valid: row.valid === true, ...(row.valid === true ? {} : { issues: draftIssues(row.issues) }), updatedAt: row.updatedAt, revision: row.revision }] : []; });
}
/** Creates or updates one local draft. The host answers 422 draft_invalid with issues, 409 id_reserved/version_in_use/draft_limit. */
export async function saveWorkbenchDraft(manifest: { id: string }): Promise<{ ok: true; id: string; revision: number }> {
  return api<{ ok: true; id: string; revision: number }>("/api/workbenches/drafts/" + encodeURIComponent(manifest.id), { method: "PUT", body: JSON.stringify({ manifest }) });
}
/** Deletes an unbound local draft; a version already bound by a task is protected by the host (409 draft_in_use). */
export async function deleteWorkbenchDraft(id: string): Promise<void> {
  await api<{ ok?: unknown }>("/api/workbenches/drafts/" + encodeURIComponent(id), { method: "DELETE" });
}
