// Browser client for the host-authoritative workbench API.
//
// The host decides whether a workbench is enabled, whether an assistant may host a task, which
// tools it may use and what role guidance applies. Nothing here writes role guidance into a draft
// or stores an execution switch in browser storage: the UI only reads host state and asks the host
// to open a real, bound conversation.
import { ApiError, api } from "@/state/api";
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
}

/** Host-refused reasons and how the person should read them. */
function refusalMessage(code: string, detail: { engine?: string | null; missing?: string[] } = {}): string {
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
    default:
      return t("workbench.launch.failed");
  }
}

/** Localized explanation for a failed launch (ApiError from the host, or a network/unknown error). */
export function workbenchErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body.code === "string") {
    const body = error.body as { code: string; engine?: string | null; missing?: unknown };
    return refusalMessage(body.code, { engine: body.engine, missing: Array.isArray(body.missing) ? body.missing.filter((item): item is string => typeof item === "string") : [] });
  }
  return t("workbench.launch.failed");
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
export async function launchWorkbenchTask(input: { workbenchId: string; taskId: string; botId?: string }): Promise<WorkbenchLaunchAnswer> {
  const answer = await api<WorkbenchLaunchAnswer>("/api/workbenches/tasks", {
    method: "POST",
    body: JSON.stringify({ workbenchId: input.workbenchId, taskId: input.taskId, ...(input.botId ? { botId: input.botId } : {}) }),
  });
  if (!answer || typeof answer.botId !== "string" || typeof answer.threadId !== "string") {
    throw new Error("The host returned an invalid workbench launch answer.");
  }
  return answer;
}

/** Reads, per task card, whether the host would start it right now for this assistant. Never creates anything. */
export async function checkWorkbenchTasks(input: { workbenchId: string; botId?: string }): Promise<Record<string, WorkbenchTaskCheck>> {
  const query = new URLSearchParams({ workbenchId: input.workbenchId });
  if (input.botId) query.set("botId", input.botId);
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
