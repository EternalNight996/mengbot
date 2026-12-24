// Host API for workbenches: persisted prefs, launch preflight and opening a task bound to a real bot/thread.
// The binding is written by the host store only; clients cannot submit or patch one.
import { json, readBody } from "../harness/http.ts";
import { parseWorkbenchBinding, WORKBENCH_BINDING_SCHEMA_VERSION, type WorkbenchTaskBinding } from "../../shared/workbench/binding.ts";
import { resolveWorkbenchContext } from "../../shared/workbench/context.ts";
import { workbenchEngineRefusal, workbenchEngineSupported } from "../../shared/workbench/enforcement.ts";
import { compileWorkbenchToolScope, conjoinToolScopes } from "../../shared/workbench/policy.ts";
import { allowsTool, parseToolScope } from "../../shared/tool-scope.ts";
import type { WorkbenchExpert, WorkbenchPackage, WorkbenchTask } from "../../shared/workbench/contract.ts";
import type { WorkbenchRegistry } from "../../shared/workbench/registry.ts";
import type { WorkbenchPrefsStore } from "../workbench/prefs.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** Minimal bot fields the launch decision reads. Structural so tests can pass plain fixtures. */
export interface WorkbenchBotLike {
  id: string;
  threadId?: string | null;
  movedTo?: unknown;
  clientKind?: unknown;
  toolScope?: unknown;
  modelSelection?: { instanceId: string };
  voice?: string;
  voiceNotes?: boolean;
}

export interface WorkbenchRouteDeps {
  registry: WorkbenchRegistry;
  prefs: WorkbenchPrefsStore;
  bots(): readonly WorkbenchBotLike[];
  bot(id: string): WorkbenchBotLike | null | undefined;
  /** Driver kind of the model instance currently selected by this bot. */
  engineOf(bot: WorkbenchBotLike): string | undefined;
  /** Host-truthful availability of the agents tools for this bot right now (provider configured, voice ready). */
  toolAvailability(bot: WorkbenchBotLike): Readonly<Record<string, boolean>>;
  createBoundTask(botId: string, binding: WorkbenchTaskBinding, title?: string): { threadId: string } | null;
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
  bot: WorkbenchBotLike;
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
function planLaunch(deps: WorkbenchRouteDeps, workbenchId: string, taskId: string, botId: string | undefined): LaunchPlan | Refusal {
  const found = deps.registry.resolve(workbenchId);
  if (!found.ok) return refuse(404, "workbench_unknown", "No such workbench is installed.");
  const workbench = found.workbench;
  if (!deps.prefs.isEnabled(workbench.id)) {
    return refuse(409, "workbench_disabled", "This workbench is turned off. Turn it on before starting a new task; existing bound conversations keep working.");
  }
  const context = resolveWorkbenchContext(workbench, { taskId });
  if (!context.ok || !context.context.task) return refuse(404, "task_unknown", "No such task exists in this workbench.");
  const task = context.context.task;
  const role = context.context.role;

  let bot: WorkbenchBotLike | undefined;
  if (botId !== undefined) {
    bot = deps.bot(botId) ?? undefined;
    if (!bot) return refuse(404, "bot_unavailable", "No such assistant.");
    if (!bot.threadId || bot.movedTo || bot.clientKind) return refuse(409, "bot_unavailable", "This assistant cannot host a workbench conversation.");
  } else {
    bot = deps.bots().find((candidate) => candidate.threadId && !candidate.movedTo && !candidate.clientKind);
    if (!bot) return refuse(404, "bot_unavailable", "No assistant is available to host this task.");
  }

  const engine = deps.engineOf(bot);
  if (!workbenchEngineSupported(engine)) {
    return refuse(409, "engine_unsupported", workbenchEngineRefusal(engine), { engine: engine ?? null });
  }

  const compiled = compileWorkbenchToolScope(context.context.tools);
  if (!compiled.ok) return refuse(409, "tool_policy_invalid", compiled.error);

  const baseParsed = parseToolScope(bot.toolScope);
  if (!baseParsed.ok) return refuse(409, "tool_policy_invalid", `The assistant's tool selection is invalid: ${baseParsed.error}`);
  const conjoined = conjoinToolScopes(baseParsed.scope, compiled.scope);
  if (!conjoined.ok) return refuse(409, "tool_policy_invalid", conjoined.error);

  const availability = deps.toolAvailability(bot);
  const missing = context.context.tools.filter((selector) => {
    if (availability[selector] !== true) return true;
    // Also refuse when this bot's own persisted selection would already deny the declared action.
    return conjoined.scope?.allow !== undefined && !allowsTool(conjoined.scope, { kind: "mcp", server: "agents", name: selector.slice("mcp:agents:".length) });
  });
  if (missing.length > 0) {
    return refuse(409, "tools_unavailable", `The selected assistant cannot use the tools this task needs: ${missing.join(", ")}. Configure the provider or choose another assistant.`, { missing });
  }
  return { ok: true, workbench, task, role, tools: [...context.context.tools], bot };
}

/** Every task card the official manifest offers, in declaration order. */
function taskIds(workbench: WorkbenchPackage): string[] {
  return workbench.home.quickGroups.flatMap((group) => group.tasks.map((task) => task.id));
}

export function createWorkbenchRoutes(deps: WorkbenchRouteDeps): RouteHandler {
  return async ({ req, res, path, method, url }) => {
    if (path !== "/api/workbenches/prefs" && path !== "/api/workbenches/tasks") return PASS;

    if (path === "/api/workbenches/prefs" && method === "GET") {
      const stored = deps.prefs.read().enabled;
      const enabled: Record<string, boolean> = {};
      for (const workbench of deps.registry.list()) enabled[workbench.id] = stored[workbench.id] !== false;
      return json(res, 200, { enabled });
    }

    if (path === "/api/workbenches/prefs" && method === "PUT") {
      let body: unknown;
      try {
        body = await readBody(req);
      } catch {
        return json(res, 400, refusalBody(refuse(400, "bad_request", "The request body must be JSON.")));
      }
      const record = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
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

    if (path === "/api/workbenches/tasks" && method === "GET") {
      // Launch preflight: the same authority that would create the task answers whether each task
      // could start right now, so the UI can disable cards and show the real reason in advance.
      const query = url ?? new URL(req.url ?? "/", "http://127.0.0.1");
      const workbenchId = query.searchParams.get("workbenchId") ?? "";
      const botId = query.searchParams.get("botId") ?? undefined;
      if (!workbenchId) {
        return json(res, 400, refusalBody(refuse(400, "bad_request", "Expected workbenchId and an optional botId query parameter.")));
      }
      const found = deps.registry.resolve(workbenchId);
      if (!found.ok) return json(res, 404, refusalBody(refuse(404, "workbench_unknown", "No such workbench is installed.")));
      const tasks: Record<string, Record<string, unknown>> = {};
      for (const taskId of taskIds(found.workbench)) {
        const plan = planLaunch(deps, found.workbench.id, taskId, botId === "" ? undefined : botId);
        tasks[taskId] = plan.ok ? { ok: true } : { ok: false, ...refusalBody(plan) };
      }
      return json(res, 200, { tasks });
    }

    if (path === "/api/workbenches/tasks" && method === "POST") {
      let body: unknown;
      try {
        body = await readBody(req);
      } catch {
        return json(res, 400, refusalBody(refuse(400, "bad_request", "The request body must be JSON.")));
      }
      const record = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
      if (!record || Object.keys(record).some((key) => !["workbenchId", "taskId", "botId"].includes(key))
        || typeof record.workbenchId !== "string" || typeof record.taskId !== "string"
        || (record.botId !== undefined && typeof record.botId !== "string")) {
        return json(res, 400, refusalBody(refuse(400, "bad_request", "Expected {\"workbenchId\": string, \"taskId\": string, \"botId\"?: string}.")));
      }
      const plan = planLaunch(deps, record.workbenchId, record.taskId, record.botId);
      if (!plan.ok) return json(res, plan.status, refusalBody(plan));

      const binding: WorkbenchTaskBinding = {
        schemaVersion: WORKBENCH_BINDING_SCHEMA_VERSION,
        workbenchId: plan.workbench.id,
        workbenchVersion: plan.workbench.version,
        taskId: plan.task.id,
        taskTitle: plan.task.title,
        ...(plan.role ? { role: { id: plan.role.id, name: plan.role.name, title: plan.role.title, instructions: plan.role.instructions } } : {}),
        tools: [...plan.tools],
        boundAt: Date.now(),
      };
      const checked = parseWorkbenchBinding(binding);
      if (!checked.ok) return json(res, 500, refusalBody(refuse(500, "binding_invalid", `The host could not form a valid binding: ${checked.error}`)));
      const created = deps.createBoundTask(plan.bot.id, checked.binding, plan.task.title);
      if (!created) return json(res, 404, refusalBody(refuse(404, "bot_unavailable", "No such assistant.")));
      return json(res, 200, { botId: plan.bot.id, threadId: created.threadId, task: created });
    }

    return PASS;
  };
}
