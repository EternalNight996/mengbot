// Host API for workbenches: persisted prefs, launch preflight, opening a task bound to a real
// bot/thread, local project organization and the completed-artifact read model.
//
// Bindings are written by the host store only; clients cannot submit or patch one. Project APIs
// filter every bot/thread through the same Team Cloud visibility as the rest of the host, and the
// legacy preflight/launch routes now do the same (an invisible botId behaves like an unknown one).
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { VisibleSet } from "../bot/bot-visibility.ts";
import { isReusableWorkbenchBinding, parseWorkbenchBinding, WORKBENCH_BINDING_SCHEMA_VERSION, type WorkbenchTaskBinding } from "../../shared/workbench/binding.ts";
import { resolveWorkbenchContext } from "../../shared/workbench/context.ts";
import { resolveWorkbenchTurnPolicy, workbenchEngineRefusal, workbenchEngineSupported } from "../../shared/workbench/enforcement.ts";
import { allowsTool } from "../../shared/tool-scope.ts";
import { parseSemver, type WorkbenchExpert, type WorkbenchPackage, type WorkbenchTask } from "../../shared/workbench/contract.ts";
import type { WorkbenchCatalogEntry, WorkbenchCatalogPort, WorkbenchCatalogSnapshotResult } from "../workbench/catalog.ts";
import type { WorkbenchPrefsStore } from "../workbench/prefs.ts";
import type { WorkbenchDraftsStore } from "../workbench/drafts.ts";
import { WorkbenchProjectError, type WorkbenchProjectRecord, type WorkbenchProjectsStore } from "../workbench/projects.ts";
import type { WorkbenchMarketService } from "../workbench/service.ts";
import type { WorkbenchStore } from "../workbench/store.ts";
import {
  collectProjectArtifacts, decodeArtifactCursor, DEFAULT_ARTIFACT_PAGE_LIMIT, MAX_ARTIFACT_PAGE_LIMIT,
  type ArtifactPathMessage,
} from "../workbench/artifacts.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** The task fields the launch decision reads (how to project the engine of a task that would be reopened). */
export interface WorkbenchTaskLike {
  threadId: string;
  title?: string;
  archivedAt?: number;
  busy?: boolean;
  activity?: string;
  workbench?: unknown;
  modelSelection?: { instanceId: string; model: string };
}

/** Minimal bot fields the launch and project views read. Structural so tests can pass plain fixtures. */
export interface WorkbenchBotLike {
  id: string;
  name?: string;
  threadId?: string | null;
  movedTo?: unknown;
  clientKind?: unknown;
  toolScope?: unknown;
  modelSelection?: { instanceId: string };
  tasks?: readonly WorkbenchTaskLike[];
  voice?: string;
  voiceNotes?: boolean;
}

export interface WorkbenchRouteDeps {
  registry: WorkbenchCatalogPort;
  /** Dynamic market browse/install service; omitted by older embedded tests and read-only hosts. */
  market?: WorkbenchMarketService;
  /** Local immutable installation store, used by the no-network rollback endpoint. */
  store?: WorkbenchStore;
  prefs: WorkbenchPrefsStore;
  /** Local community drafts; omitted by read-only/older embedded tests. */
  drafts?: WorkbenchDraftsStore;
  projects: WorkbenchProjectsStore;
  bots(): readonly WorkbenchBotLike[];
  bot(id: string): WorkbenchBotLike | null | undefined;
  /** The authenticated viewer's existing visibility projection (Team Cloud bot sharing + private threads). */
  visibleFor(auth: RequestAuth): VisibleSet;
  /** Durable active-path projection for one thread (store.activeArtifactMessages). */
  artifactMessages(threadId: string): readonly ArtifactPathMessage[];
  /**
   * Driver kind the next direct turn would actually run on for this bot — after the task's own model
   * selection (when `task` is the existing task that would be reopened), forced chat takeover and the
   * client-employee projection. Undefined when no loaded instance can run it.
   */
  engineOf(bot: WorkbenchBotLike, task?: WorkbenchTaskLike): string | undefined;
  /** Host-truthful availability of the agents tools for this bot right now (provider configured, voice ready). */
  toolAvailability(bot: WorkbenchBotLike): Readonly<Record<string, boolean>>;
  /**
   * `reuseThreadId`: undefined keeps the original any-match behavior for direct store callers; null
   * means the visibility-aware route found no reusable task and a fresh one must be created; a string
   * says only that exact visible task may be reopened.
   */
  createBoundTask(botId: string, binding: WorkbenchTaskBinding, title?: string, reuseThreadId?: string | null): { threadId: string } | null;
  /** Compensation for a brand-new bound task whose project membership could not be written. */
  deleteTask(botId: string, threadId: string): unknown;
}

interface Refusal {
  ok: false;
  status: number;
  error: string;
  code: string;
  extra?: Record<string, unknown>;
}

interface LaunchPlan {
  ok: true;
  workbench: WorkbenchPackage;
  task: WorkbenchTask;
  role: WorkbenchExpert | undefined;
  /** The host-resolved tool selectors of the official task (never a client list). */
  tools: string[];
  /** The host-formed, strictly validated binding (with `boundAt: 0`; the launch stamps the real time). */
  binding: WorkbenchTaskBinding;
  bot: WorkbenchBotLike;
  /** The exact visible, non-archived task the store may reopen; undefined means a new task will be created. */
  reusable: WorkbenchTaskLike | undefined;
  /** The verified target project when launching into one. */
  project?: WorkbenchProjectRecord;
}

function refuse(status: number, code: string, error: string, extra?: Record<string, unknown>): Refusal {
  return { ok: false, status, code, error, ...(extra ? { extra } : {}) };
}

function refusalBody(refusal: Refusal): Record<string, unknown> {
  return { error: refusal.error, code: refusal.code, ...(refusal.extra ?? {}) };
}

/**
 * The single launch decision shared by the POST that creates the bound task and the GET preflight
 * the UI reads before enabling task cards. Pure read: never writes prefs, tasks or bindings.
 */
function planLaunch(deps: WorkbenchRouteDeps, auth: RequestAuth, workbenchId: string, taskId: string, botId: string | undefined, targetProjectId?: string): LaunchPlan | Refusal {
  const visible = deps.visibleFor(auth);
  const found = deps.registry.resolve(workbenchId);
  if (!found.ok) return refuse(404, "workbench_unknown", "No such workbench is installed.");
  const workbench = found.workbench;
  if (!deps.prefs.isEnabled(workbench.id)) {
    return refuse(409, "workbench_disabled", "This workbench is turned off. Turn it on before starting a new task; existing bound conversations keep working.");
  }
  // A launch into a project is scoped to that project. Project-book errors are thrown and mapped
  // by the route (projects_corrupt/projects_unavailable); a missing project refuses before any task work.
  const targetProject = targetProjectId !== undefined ? deps.projects.get(workbench.id, targetProjectId) : null;
  if (targetProjectId !== undefined && !targetProject) return refuse(404, "project_unknown", "No such project exists in this workbench.");
  const context = resolveWorkbenchContext(workbench, { taskId });
  if (!context.ok || !context.context.task) return refuse(404, "task_unknown", "No such task exists in this workbench.");
  const task = context.context.task;
  const role = context.context.role;

  let bot: WorkbenchBotLike | undefined;
  if (botId !== undefined) {
    bot = deps.bot(botId) ?? undefined;
    // An invisible bot is indistinguishable from a missing one. Check visibility before any other field.
    if (!bot || !visible.bot(bot.id)) return refuse(404, "bot_unavailable", "No such assistant.");
    if (!bot.threadId || bot.movedTo || bot.clientKind) return refuse(409, "bot_unavailable", "This assistant cannot host a workbench conversation.");
  } else {
    bot = deps.bots().find((candidate) => visible.bot(candidate.id) && candidate.threadId && !candidate.movedTo && !candidate.clientKind);
    if (!bot) return refuse(404, "bot_unavailable", "No assistant is available to host this task.");
  }

  // The candidate binding comes only from the verified official manifest; the client supplied ids only.
  const officialTools = [...context.context.tools];
  const candidate: WorkbenchTaskBinding = {
    schemaVersion: WORKBENCH_BINDING_SCHEMA_VERSION,
    workbenchId: workbench.id,
    workbenchVersion: workbench.version,
    taskId: task.id,
    taskTitle: task.title,
    ...(role ? { role: { id: role.id, name: role.name, title: role.title, instructions: role.instructions } } : {}),
    tools: officialTools,
    boundAt: 0,
  };
  const checked = parseWorkbenchBinding(candidate);
  if (!checked.ok) return refuse(500, "binding_invalid", `The host could not form a valid binding: ${checked.error}`);
  // Exactly the task the store may reopen (same semantic binding, not archived) that this viewer may see.
  // A hidden private task with the same binding is never selected and never drives the engine projection.
  // When launching into a project, only a task that is ALREADY a member of that target project may be
  // reused. A same-binding task organized in another project (or in no project) is never reopened or
  // moved: a fresh bound task is created for the target and the store receives reuseThreadId: null.
  const targetMembers = targetProject
    ? new Set(targetProject.sessions.filter((session) => session.botId === bot.id).map((session) => session.threadId))
    : null;
  const reusable = (bot.tasks ?? []).find((existing) => existing.archivedAt === undefined
    && visible.thread(existing.threadId)
    && (!targetMembers || targetMembers.has(existing.threadId))
    && isReusableWorkbenchBinding(existing.workbench, checked.binding));
  const engine = deps.engineOf(bot, reusable);
  if (!workbenchEngineSupported(engine)) {
    return refuse(409, "engine_unsupported", workbenchEngineRefusal(engine), { engine: engine ?? null });
  }
  // The same resolver beginTurn uses: official manifest consistency, tool compilation, conjoin with the
  // bot's persisted selection and the refusal of native narrowing on engines that cannot enforce it.
  const resolved = resolveWorkbenchTurnPolicy(checked.binding, deps.registry, { engine, baseScope: bot.toolScope });
  if (!resolved.ok) return refuse(409, "tool_policy_invalid", resolved.error);
  const scope = resolved.policy.scope;

  const availability = deps.toolAvailability(bot);
  const missing = officialTools.filter((selector) => {
    if (availability[selector] !== true) return true;
    // Also refuse when this bot's own persisted selection would already deny the declared action.
    return scope?.allow !== undefined && !allowsTool(scope, { kind: "mcp", server: "agents", name: selector.slice("mcp:agents:".length) });
  });
  if (missing.length > 0) {
    return refuse(409, "tools_unavailable", `The selected assistant cannot use the tools this task needs: ${missing.join(", ")}. Configure the provider or choose another assistant.`, { missing });
  }
  return { ok: true, workbench, task, role, tools: officialTools, binding: checked.binding, bot, reusable, ...(targetProject ? { project: targetProject } : {}) };
}

/** Every task card the official manifest offers, in declaration order. */
function taskIds(workbench: WorkbenchPackage): string[] {
  return workbench.home.quickGroups.flatMap((group) => group.tasks.map((task) => task.id));
}

interface ProjectSessionView {
  botId: string;
  threadId: string;
  addedAt: number;
  botName: string;
  title: string;
  taskTitle: string;
  roleName: string | null;
  busy: boolean;
  activity: string;
}

interface WorkbenchProjectView {
  id: string;
  workbenchId: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  sessions: ProjectSessionView[];
}

const ACTIVITIES = new Set(["working", "waiting-on-you", "idle", "no-signal", "dead", "parked.computer"]);

/**
 * Structural liveness of a project member, independent of the current viewer. Used only for capacity
 * and conflict accounting and opportunistic pruning: deleted/archived tasks and foreign-workbench
 * bindings stop consuming slots, while a valid member that is merely invisible to this viewer stays
 * in the book and continues to belong to the project.
 */
function isLiveProjectSession(deps: WorkbenchRouteDeps, workbenchId: string, session: { botId: string; threadId: string }): boolean {
  const bot = deps.bot(session.botId);
  if (!bot) return false;
  const task = (bot.tasks ?? []).find((candidate) => candidate.threadId === session.threadId);
  if (!task || task.archivedAt !== undefined) return false;
  const binding = parseWorkbenchBinding(task.workbench);
  return binding.ok && binding.binding.workbenchId === workbenchId;
}

/**
 * Resolves one stored membership against live host state and the viewer's visibility. Deleted tasks,
 * archived tasks, removed bots, invisible bots/threads and bindings from another workbench are
 * skipped; the project book itself is never mutated by a read.
 */
function resolveProjectSession(
  deps: WorkbenchRouteDeps,
  visible: VisibleSet,
  project: Pick<WorkbenchProjectRecord, "workbenchId">,
  session: { botId: string; threadId: string; addedAt: number },
): ProjectSessionView | null {
  if (!visible.bot(session.botId) || !visible.thread(session.threadId)) return null;
  const bot = deps.bot(session.botId);
  if (!bot) return null;
  const task = (bot.tasks ?? []).find((candidate) => candidate.threadId === session.threadId);
  if (!task || task.archivedAt !== undefined) return null;
  const binding = parseWorkbenchBinding(task.workbench);
  if (!binding.ok || binding.binding.workbenchId !== project.workbenchId) return null;
  const activity = typeof task.activity === "string" && ACTIVITIES.has(task.activity) ? task.activity : "idle";
  return {
    botId: session.botId,
    threadId: session.threadId,
    addedAt: session.addedAt,
    botName: bot.name?.trim() || bot.id,
    title: task.title?.trim() || binding.binding.taskTitle,
    taskTitle: binding.binding.taskTitle,
    roleName: binding.binding.role?.name ?? null,
    busy: task.busy === true,
    activity,
  };
}

function projectView(deps: WorkbenchRouteDeps, visible: VisibleSet, project: WorkbenchProjectRecord): WorkbenchProjectView {
  const sessions = project.sessions
    .map((session) => resolveProjectSession(deps, visible, project, session))
    .filter((session): session is ProjectSessionView => session !== null)
    .sort((a, b) => b.addedAt - a.addedAt || (a.threadId < b.threadId ? 1 : a.threadId > b.threadId ? -1 : 0));
  return { id: project.id, workbenchId: project.workbenchId, name: project.name, createdAt: project.createdAt, updatedAt: project.updatedAt, sessions };
}

const PROJECT_ERROR_STATUS: Record<string, number> = {
  project_name_invalid: 400,
  session_invalid: 400,
  project_not_found: 404,
  project_limit: 409,
  session_limit: 409,
  session_other_project: 409,
  projects_corrupt: 500,
  projects_write_failed: 500,
};

function sendProjectFailure(res: Parameters<RouteHandler>[0]["res"], error: unknown): void {
  if (error instanceof WorkbenchProjectError) {
    json(res, PROJECT_ERROR_STATUS[error.code] ?? 500, { code: error.code, error: error.message });
    return;
  }
  console.error("[workbench projects] unexpected failure:", error);
  json(res, 500, { code: "projects_unavailable", error: "The workbench projects operation failed." });
}

function nonEmptyString(value: unknown, max = 200): value is string {
  // oxlint-disable-next-line no-control-regex -- ids cannot carry C0/C1 control characters
  return typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}

const WORKBENCH_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function validReleaseTarget(record: Record<string, unknown>): record is { id: string; version: string } {
  return typeof record.id === "string" && record.id.length <= 64 && WORKBENCH_ID_PATTERN.test(record.id)
    && typeof record.version === "string" && record.version.length <= 32 && parseSemver(record.version) !== undefined;
}

function catalogSnapshot(registry: WorkbenchCatalogPort): WorkbenchCatalogSnapshotResult {
  if (typeof registry.snapshot === "function") return registry.snapshot();
  return {
    ok: true,
    workbenches: registry.list().map((manifest): WorkbenchCatalogEntry => ({ manifest, origin: "builtin", active: true })),
  };
}

export function createWorkbenchRoutes(deps: WorkbenchRouteDeps): RouteHandler {
  async function readRecord(req: Parameters<RouteHandler>[0]["req"]): Promise<Record<string, unknown> | null> {
    let body: unknown;
    try {
      body = await readBody(req);
    } catch {
      return null;
    }
    return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
  }

  return async ({ req, res, path, method, url, auth }) => {
    const isRoot = path === "/api/workbenches";
    const isMarket = path === "/api/workbenches/market";
    const isInstall = path === "/api/workbenches/install";
    const isRollback = path === "/api/workbenches/rollback";
    const isActivate = path === "/api/workbenches/activate";
    const isReset = path === "/api/workbenches/reset-installed";
    const isPrefs = path === "/api/workbenches/prefs";
    const isTasks = path === "/api/workbenches/tasks";
    const isProjects = path === "/api/workbenches/projects" || path.startsWith("/api/workbenches/projects/");
    const isDrafts = path === "/api/workbenches/drafts" || path.startsWith("/api/workbenches/drafts/");
    const isValidate = path === "/api/workbenches/validate";
    if (!isRoot && !isMarket && !isInstall && !isRollback && !isActivate && !isReset && !isPrefs && !isTasks && !isProjects && !isDrafts && !isValidate) return PASS;

    if (isValidate) {
      if (method !== "POST") return json(res, 405, { code: "method_not_allowed", error: "Use POST to validate a workbench manifest." });
      if (!deps.drafts) return json(res, 503, { code: "drafts_unavailable", error: "Local workbench drafts are not available right now." });
      const record = await readRecord(req);
      if (!record || Object.keys(record).some((key) => key !== "manifest") || !("manifest" in record)) return json(res, 400, { code: "bad_request", error: "Expected {\"manifest\": object}." });
      const checked = deps.drafts.validate(record.manifest);
      return json(res, 200, checked.ok ? { ok: true, issues: [] } : { ok: false, issues: checked.issues });
    }

    if (isDrafts) {
      if (!deps.drafts) return json(res, 503, { code: "drafts_unavailable", error: "Local workbench drafts are not available right now." });
      if (path === "/api/workbenches/drafts") {
        if (method === "GET") return json(res, 200, { drafts: deps.drafts.list() });
        return json(res, 405, { code: "method_not_allowed", error: "Use GET to list drafts or PUT /api/workbenches/drafts/:id to save one." });
      }
      let draftId = "";
      try { draftId = decodeURIComponent(path.slice("/api/workbenches/drafts/".length)); } catch { draftId = ""; }
      if (!draftId || draftId.includes("/") || draftId.length > 64) return json(res, 400, { code: "bad_request", error: "Expected one draft id in the path." });
      if (method === "PUT") {
        const record = await readRecord(req);
        if (!record || Object.keys(record).some((key) => key !== "manifest") || !("manifest" in record)) return json(res, 400, { code: "bad_request", error: "Expected {\"manifest\": object}." });
        const saved = deps.drafts.save(draftId, record.manifest);
        if (!saved.ok) return json(res, saved.status, { code: saved.code, error: saved.error, ...(saved.issues ? { issues: saved.issues } : {}) });
        return json(res, 200, { ok: true, id: saved.id, revision: saved.revision });
      }
      if (method === "DELETE") {
        const removed = deps.drafts.remove(draftId);
        if (!removed.ok) return json(res, removed.status, { code: removed.code, error: removed.error });
        return json(res, 200, { ok: true });
      }
      return json(res, 405, { code: "method_not_allowed", error: "Use PUT or DELETE for one draft." });
    }

    if (isRoot) {
      if (method !== "GET") return json(res, 405, { code: "method_not_allowed", error: "Use GET for workbenches." });
      const current = catalogSnapshot(deps.registry);
      if (!current.ok) return json(res, 503, { code: current.code, error: current.error });
      return json(res, 200, { workbenches: current.workbenches });
    }

    if (isMarket) {
      if (method !== "GET") return json(res, 405, { code: "method_not_allowed", error: "Use GET for the workbench market." });
      if (!deps.market) return json(res, 503, { code: "market_unavailable", error: "The workbench market is not available right now." });
      const result = await deps.market.browse();
      if (!result.ok) return json(res, result.status, { code: result.code, error: result.error });
      return json(res, 200, result.market);
    }

    if (isInstall) {
      if (method !== "POST") return json(res, 405, { code: "method_not_allowed", error: "Use POST to install a workbench release." });
      const record = await readRecord(req);
      if (!record || Object.keys(record).some((key) => key !== "id" && key !== "version") || !validReleaseTarget(record)) {
        return json(res, 400, { code: "bad_request", error: "Expected {\"id\": string, \"version\": string}." });
      }
      if (!deps.market) return json(res, 503, { code: "market_unavailable", error: "The workbench market is not available right now." });
      const result = await deps.market.install(record.id, record.version);
      if (!result.ok) return json(res, result.status, { code: result.code, error: result.error });
      return json(res, 200, { ok: true, id: result.id, version: result.version, idempotent: result.idempotent });
    }

    if (isRollback) {
      if (method !== "POST") return json(res, 405, { code: "method_not_allowed", error: "Use POST to roll back a workbench." });
      const record = await readRecord(req);
      if (!record || Object.keys(record).some((key) => key !== "id" && key !== "version") || !validReleaseTarget(record)) {
        return json(res, 400, { code: "bad_request", error: "Expected {\"id\": string, \"version\": string}." });
      }
      if (!deps.store) return json(res, 503, { code: "store_unavailable", error: "Workbench installation storage is not available right now." });
      const result = await deps.store.rollback(record.id, record.version);
      if (!result.ok) return json(res, result.status, { code: result.code, error: result.error });
      return json(res, 200, { ok: true, id: result.id, version: result.version, idempotent: result.idempotent });
    }

    if (isActivate) {
      if (method !== "POST") return json(res, 405, { code: "method_not_allowed", error: "Use POST to activate an installed workbench release." });
      if (!auth.scopes.includes("admin")) return json(res, 403, { code: "admin_required", error: "Administrator access is required to activate an installed workbench." });
      const record = await readRecord(req);
      if (!record || Object.keys(record).some((key) => key !== "id" && key !== "version") || !validReleaseTarget(record)) {
        return json(res, 400, { code: "bad_request", error: "Expected {\"id\": string, \"version\": string}." });
      }
      if (!deps.store) return json(res, 503, { code: "store_unavailable", error: "Workbench installation storage is not available right now." });
      const result = await deps.store.activate(record.id, record.version);
      if (!result.ok) return json(res, result.status, { code: result.code, error: result.error });
      return json(res, 200, { ok: true, id: result.id, version: result.version, idempotent: result.idempotent });
    }

    if (isReset) {
      if (method !== "POST") return json(res, 405, { code: "method_not_allowed", error: "Use POST to reset the installed workbench store." });
      if (!auth.scopes.includes("admin")) return json(res, 403, { code: "admin_required", error: "Administrator access is required to reset installed workbenches." });
      if (!deps.store) return json(res, 503, { code: "store_unavailable", error: "Workbench installation storage is not available right now." });
      const result = await deps.store.resetInstalled();
      if (!result.ok) return json(res, result.status, { code: result.code, error: result.error });
      return json(res, 200, { ok: true, reset: result.reset, backupCreated: result.backupCreated });
    }

    if (isPrefs && method === "GET") {
      const stored = deps.prefs.read().enabled;
      const enabled: Record<string, boolean> = {};
      for (const workbench of deps.registry.list()) enabled[workbench.id] = stored[workbench.id] !== false;
      return json(res, 200, { enabled });
    }

    if (isPrefs && method === "PUT") {
      const record = await readRecord(req);
      if (!record || Object.keys(record).some((key) => key !== "workbenchId" && key !== "enabled")
        || typeof record.workbenchId !== "string" || typeof record.enabled !== "boolean") {
        return json(res, 400, refusalBody(refuse(400, "bad_request", "Expected {\"workbenchId\": string, \"enabled\": boolean}.")));
      }
      if (!deps.registry.has(record.workbenchId)) return json(res, 404, refusalBody(refuse(404, "workbench_unknown", "No such workbench is installed.")));
      deps.prefs.setEnabled(record.workbenchId, record.enabled);
      const stored = deps.prefs.read().enabled;
      const enabled: Record<string, boolean> = {};
      for (const workbench of deps.registry.list()) enabled[workbench.id] = stored[workbench.id] !== false;
      return json(res, 200, { enabled });
    }

    if (isTasks && method === "GET") {
      // Launch preflight: the same authority that would create the task answers whether each task
      // could start right now, so the UI can disable cards and show the real reason in advance.
      const query = url ?? new URL(req.url ?? "/", "http://127.0.0.1");
      const workbenchId = query.searchParams.get("workbenchId") ?? "";
      const botId = query.searchParams.get("botId") ?? undefined;
      const projectId = query.searchParams.get("projectId");
      if (!workbenchId) {
        return json(res, 400, refusalBody(refuse(400, "bad_request", "Expected workbenchId and optional botId/projectId query parameters.")));
      }
      if (projectId !== null && !nonEmptyString(projectId, 80)) {
        return json(res, 400, refusalBody(refuse(400, "bad_request", "projectId must be a non-empty project id.")));
      }
      const found = deps.registry.resolve(workbenchId);
      if (!found.ok) return json(res, 404, refusalBody(refuse(404, "workbench_unknown", "No such workbench is installed.")));
      const tasks: Record<string, Record<string, unknown>> = {};
      try {
        for (const taskId of taskIds(found.workbench)) {
          const plan = planLaunch(deps, auth, found.workbench.id, taskId, botId === "" ? undefined : botId, projectId ?? undefined);
          if (!plan.ok && plan.code === "project_unknown") return json(res, plan.status, refusalBody(plan));
          tasks[taskId] = plan.ok ? { ok: true } : { ok: false, ...refusalBody(plan) };
        }
      } catch (error) {
        return sendProjectFailure(res, error);
      }
      return json(res, 200, { tasks });
    }

    if (isTasks && method === "POST") {
      const record = await readRecord(req);
      if (!record || Object.keys(record).some((key) => !["workbenchId", "taskId", "botId", "projectId"].includes(key))
        || typeof record.workbenchId !== "string" || typeof record.taskId !== "string"
        || (record.botId !== undefined && typeof record.botId !== "string")
        || (record.projectId !== undefined && !nonEmptyString(record.projectId, 80))) {
        return json(res, 400, refusalBody(refuse(400, "bad_request", "Expected {\"workbenchId\": string, \"taskId\": string, \"botId\"?: string, \"projectId\"?: string}.")));
      }
      const projectId = record.projectId as string | undefined;
      let plan: LaunchPlan | Refusal;
      try {
        plan = planLaunch(deps, auth, record.workbenchId, record.taskId, record.botId, projectId);
      } catch (error) {
        return sendProjectFailure(res, error);
      }
      if (!plan.ok) return json(res, plan.status, refusalBody(plan));

      if (projectId !== undefined) {
        // Validate before creating anything: project belongs to this workbench, membership is allowed
        // for this exact bot/thread (or a fresh thread will be created), and capacity/corruption is known.
        try {
          if (!plan.project) return json(res, 404, refusalBody(refuse(404, "project_unknown", "No such project exists in this workbench.")));
          deps.projects.checkAddSession(plan.workbench.id, projectId, plan.bot.id, plan.reusable?.threadId, {
            isLive: (session, projectWorkbenchId) => isLiveProjectSession(deps, projectWorkbenchId, session),
          });
        } catch (error) {
          return sendProjectFailure(res, error);
        }
      }

      // Same host-formed binding the preflight validated; only the bookkeeping stamp is new.
      const binding: WorkbenchTaskBinding = { ...plan.binding, boundAt: Date.now() };
      const checked = parseWorkbenchBinding(binding);
      if (!checked.ok) return json(res, 500, refusalBody(refuse(500, "binding_invalid", `The host could not form a valid binding: ${checked.error}`)));
      const created = deps.createBoundTask(plan.bot.id, checked.binding, plan.task.title, plan.reusable ? plan.reusable.threadId : null);
      if (!created) return json(res, 404, refusalBody(refuse(404, "bot_unavailable", "No such assistant.")));
      // A locally authored version that a task now binds becomes immutable: changing its content requires a version bump.
      deps.drafts?.markBound(plan.workbench.id, checked.binding.workbenchVersion);

      if (projectId !== undefined) {
        try {
          deps.projects.addSession(plan.workbench.id, projectId, { botId: plan.bot.id, threadId: created.threadId }, {
            isLive: (session, projectWorkbenchId) => isLiveProjectSession(deps, projectWorkbenchId, session),
          });
        } catch (error) {
          // Only a task created by this request is rolled back. A reused task was never modified by
          // the store's reopen path, so it stays exactly as it was before the failed organization write.
          let rollback: "complete" | "failed" | "not_needed" = "not_needed";
          if (!plan.reusable) {
            try {
              const removed = deps.deleteTask(plan.bot.id, created.threadId);
              if (removed === null || removed === false) throw new Error("the host store did not remove the new task");
              rollback = "complete";
            } catch (rollbackError) {
              rollback = "failed";
              console.error("[workbench projects] could not roll back a new bound task:", rollbackError);
            }
          }
          const message = error instanceof WorkbenchProjectError ? error.message : "The project membership could not be saved.";
          if (!(error instanceof WorkbenchProjectError)) console.error("[workbench projects] membership write failed:", error);
          return json(res, 500, { code: "project_attach_failed", error: message, rollback });
        }
      }
      return json(res, 200, {
        botId: plan.bot.id, threadId: created.threadId, task: created,
        ...(projectId !== undefined ? { projectId } : {}),
      });
    }

    if (!isProjects) return PASS;
    const visible = deps.visibleFor(auth);

    if (path === "/api/workbenches/projects") {
      if (method === "GET") {
        const workbenchId = url.searchParams.get("workbenchId") ?? "";
        if (!nonEmptyString(workbenchId, 80)) return json(res, 400, { code: "bad_request", error: "Expected a workbenchId query parameter." });
        if (!deps.registry.has(workbenchId)) return json(res, 404, { code: "workbench_unknown", error: "No such workbench is installed." });
        try {
          const projects = deps.projects.listForWorkbench(workbenchId).map((project) => projectView(deps, visible, project))
            .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
          return json(res, 200, { projects });
        } catch (error) {
          return sendProjectFailure(res, error);
        }
      }
      if (method === "POST") {
        const record = await readRecord(req);
        if (!record || Object.keys(record).some((key) => key !== "workbenchId" && key !== "name")
          || !nonEmptyString(record.workbenchId, 80)) {
          return json(res, 400, { code: "bad_request", error: "Expected {\"workbenchId\": string, \"name\": string}." });
        }
        if (!deps.registry.has(record.workbenchId)) return json(res, 404, { code: "workbench_unknown", error: "No such workbench is installed." });
        try {
          const project = deps.projects.create(record.workbenchId, record.name);
          return json(res, 200, { project: projectView(deps, visible, project) });
        } catch (error) {
          return sendProjectFailure(res, error);
        }
      }
      return json(res, 405, { code: "method_not_allowed", error: "Use GET or POST for workbench projects." });
    }

    const projectMatch = /^\/api\/workbenches\/projects\/([^/]+)$/.exec(path);
    if (projectMatch) {
      const projectId = projectMatch[1]!;
      if (method === "PATCH") {
        const record = await readRecord(req);
        if (!record || Object.keys(record).some((key) => key !== "workbenchId" && key !== "name")
          || !nonEmptyString(record.workbenchId, 80)) {
          return json(res, 400, { code: "bad_request", error: "Expected {\"workbenchId\": string, \"name\": string}." });
        }
        if (!deps.registry.has(record.workbenchId)) return json(res, 404, { code: "workbench_unknown", error: "No such workbench is installed." });
        try {
          const project = deps.projects.rename(record.workbenchId, projectId, record.name);
          return json(res, 200, { project: projectView(deps, visible, project) });
        } catch (error) {
          return sendProjectFailure(res, error);
        }
      }
      if (method === "DELETE") {
        const workbenchId = url.searchParams.get("workbenchId") ?? "";
        if (!nonEmptyString(workbenchId, 80)) return json(res, 400, { code: "bad_request", error: "Expected a workbenchId query parameter." });
        if (!deps.registry.has(workbenchId)) return json(res, 404, { code: "workbench_unknown", error: "No such workbench is installed." });
        try {
          const removed = deps.projects.remove(workbenchId, projectId);
          // Organization record only: no task, transcript or attachment is deleted here.
          return json(res, 200, { ok: true, project: projectView(deps, visible, removed) });
        } catch (error) {
          return sendProjectFailure(res, error);
        }
      }
      return json(res, 405, { code: "method_not_allowed", error: "Use PATCH or DELETE for a workbench project." });
    }

    const sessionsMatch = /^\/api\/workbenches\/projects\/([^/]+)\/sessions$/.exec(path);
    if (sessionsMatch) {
      const projectId = sessionsMatch[1]!;
      if (method === "POST") {
        const record = await readRecord(req);
        if (!record || Object.keys(record).some((key) => !["workbenchId", "botId", "threadId"].includes(key))
          || !nonEmptyString(record.workbenchId, 80) || !nonEmptyString(record.botId) || !nonEmptyString(record.threadId)) {
          return json(res, 400, { code: "bad_request", error: "Expected {\"workbenchId\": string, \"botId\": string, \"threadId\": string}." });
        }
        if (!deps.registry.has(record.workbenchId)) return json(res, 404, { code: "workbench_unknown", error: "No such workbench is installed." });
        const { workbenchId, botId, threadId } = record as { workbenchId: string; botId: string; threadId: string };
        try {
          const project = deps.projects.get(workbenchId, projectId);
          if (!project) return json(res, 404, { code: "project_unknown", error: "No such project exists in this workbench." });
          const bot = deps.bot(botId);
          if (!bot || !visible.bot(botId) || !visible.thread(threadId)) {
            return json(res, 404, { code: "session_unavailable", error: "No such visible conversation." });
          }
          const task = (bot.tasks ?? []).find((candidate) => candidate.threadId === threadId);
          const binding = task ? parseWorkbenchBinding(task.workbench) : null;
          if (!task || task.archivedAt !== undefined || !binding?.ok || binding.binding.workbenchId !== workbenchId) {
            return json(res, 409, { code: "session_invalid", error: "Only an open conversation bound to this workbench can be added to its project." });
          }
          const saved = deps.projects.addSession(workbenchId, projectId, { botId, threadId }, {
            isLive: (session, projectWorkbenchId) => isLiveProjectSession(deps, projectWorkbenchId, session),
          });
          return json(res, 200, { project: projectView(deps, visible, saved.project), added: saved.added });
        } catch (error) {
          return sendProjectFailure(res, error);
        }
      }
      if (method === "DELETE") {
        const workbenchId = url.searchParams.get("workbenchId") ?? "";
        const botId = url.searchParams.get("botId") ?? "";
        const threadId = url.searchParams.get("threadId") ?? "";
        if (![workbenchId, botId, threadId].every((value) => nonEmptyString(value))) {
          return json(res, 400, { code: "bad_request", error: "Expected workbenchId, botId and threadId query parameters." });
        }
        if (!deps.registry.has(workbenchId)) return json(res, 404, { code: "workbench_unknown", error: "No such workbench is installed." });
        try {
          const project = deps.projects.get(workbenchId, projectId);
          if (!project) return json(res, 404, { code: "project_unknown", error: "No such project exists in this workbench." });
          if (!visible.bot(botId) || !visible.thread(threadId)) {
            return json(res, 404, { code: "session_unavailable", error: "No such visible conversation." });
          }
          // Removes the membership only; the task, its transcript and its attachments are untouched.
          const saved = deps.projects.removeSession(workbenchId, projectId, botId, threadId);
          return json(res, 200, { project: projectView(deps, visible, saved.project), removed: saved.removed });
        } catch (error) {
          return sendProjectFailure(res, error);
        }
      }
      return json(res, 405, { code: "method_not_allowed", error: "Use POST or DELETE for project conversations." });
    }

    const artifactsMatch = /^\/api\/workbenches\/projects\/([^/]+)\/artifacts$/.exec(path);
    if (artifactsMatch) {
      const projectId = artifactsMatch[1]!;
      if (method !== "GET") return json(res, 405, { code: "method_not_allowed", error: "Use GET for project artifacts." });
      const workbenchId = url.searchParams.get("workbenchId") ?? "";
      if (!nonEmptyString(workbenchId, 80)) return json(res, 400, { code: "bad_request", error: "Expected a workbenchId query parameter." });
      if (!deps.registry.has(workbenchId)) return json(res, 404, { code: "workbench_unknown", error: "No such workbench is installed." });
      const rawLimit = url.searchParams.get("limit");
      let limit = DEFAULT_ARTIFACT_PAGE_LIMIT;
      if (rawLimit !== null) {
        if (!/^\d+$/.test(rawLimit)) return json(res, 400, { code: "bad_request", error: "limit must be an integer between 1 and 100." });
        limit = Number(rawLimit);
        if (limit < 1 || limit > MAX_ARTIFACT_PAGE_LIMIT) return json(res, 400, { code: "bad_request", error: "limit must be an integer between 1 and 100." });
      }
      const rawBefore = url.searchParams.get("before");
      const before = rawBefore === null ? undefined : decodeArtifactCursor(rawBefore);
      if (rawBefore !== null && !before) return json(res, 400, { code: "bad_request", error: "before is not a valid artifact cursor." });
      try {
        const project = deps.projects.get(workbenchId, projectId);
        if (!project) return json(res, 404, { code: "project_unknown", error: "No such project exists in this workbench." });
        const seen = new Set<string>();
        const inputs = [];
        for (const stored of project.sessions) {
          const session = resolveProjectSession(deps, visible, project, stored);
          if (!session) continue;
          const key = `${session.botId}\u0000${session.threadId}`;
          if (seen.has(key)) continue;
          seen.add(key);
          // Read one durable active path at a time; rows are compact SQL projections, never cached bot.messages pages.
          const messages = deps.artifactMessages(session.threadId);
          inputs.push({ botId: session.botId, threadId: session.threadId, messages });
        }
        const page = collectProjectArtifacts(inputs, { ...(before ? { before } : {}), limit });
        return json(res, 200, page);
      } catch (error) {
        return sendProjectFailure(res, error);
      }
    }

    return json(res, 404, { code: "not_found", error: "Unknown workbench project endpoint." });
  };
}
