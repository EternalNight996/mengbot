/**
 * The server-authoritative binding between a real MengBot task and an official workbench task.
 *
 * Only the host writes it (the workbench launch API); ordinary messages, task patches from
 * clients and group/room turns never change it. It is stored on the task record (persisted
 * with bots.json) and is part of the Wire task the UI reads.
 */

export const WORKBENCH_BINDING_SCHEMA_VERSION = 1 as const;

/** Frozen copy of the official expert that was selected when the task was bound. */
export interface WorkbenchBoundRole {
  id: string;
  name: string;
  title: string;
  /** Role guidance the host injects into the system prompt (stable, cacheable part). */
  instructions: string;
}

/**
 * WorkbenchTaskBinding is what a bound task carries. Everything here is decided by the host
 * from the official registry; nothing in it is accepted from the browser.
 */
export interface WorkbenchTaskBinding {
  schemaVersion: typeof WORKBENCH_BINDING_SCHEMA_VERSION;
  workbenchId: string;
  workbenchVersion: string;
  /** The workbench task id (for example "shot-image"), not the MengBot thread id. */
  taskId: string;
  taskTitle: string;
  role?: WorkbenchBoundRole;
  /** The tool selectors the official task declares (resolved against the package), never a client list. */
  tools: string[];
  boundAt: number;
}

type Parsed = { ok: true; binding: WorkbenchTaskBinding } | { ok: false; error: string };

const fail = (error: string): Parsed => ({ ok: false, error });

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

const KNOWN_KEYS = new Set(["schemaVersion", "workbenchId", "workbenchVersion", "taskId", "taskTitle", "role", "tools", "boundAt"]);

/** Strictly validates a persisted or wire binding. Unknown keys, wrong schema versions and non-data shapes are rejected. */
export function parseWorkbenchBinding(value: unknown): Parsed {
  if (!isRecord(value)) return fail("Workbench binding must be an object.");
  for (const key of Object.keys(value)) {
    if (!KNOWN_KEYS.has(key)) return fail(`Unknown workbench binding field: ${key}`);
  }
  if (value.schemaVersion !== WORKBENCH_BINDING_SCHEMA_VERSION) return fail("Unsupported workbench binding schema version.");
  if (!text(value.workbenchId, 128) || !text(value.taskId, 128)) return fail("Workbench binding is missing its workbench or task id.");
  if (!text(value.workbenchVersion, 64) || !text(value.taskTitle, 200)) return fail("Workbench binding is missing its version or task title.");
  if (typeof value.boundAt !== "number" || !Number.isFinite(value.boundAt)) return fail("Workbench binding is missing its creation time.");
  if (!Array.isArray(value.tools) || value.tools.length > 32 || !value.tools.every((tool) => typeof tool === "string" && tool.length > 0 && tool.length <= 128)) {
    return fail("Workbench binding tools must be a short list of selectors.");
  }
  let role: WorkbenchBoundRole | undefined;
  if (value.role !== undefined) {
    const candidate = value.role;
    if (!isRecord(candidate)) return fail("Workbench binding role must be an object.");
    for (const key of Object.keys(candidate)) {
      if (key !== "id" && key !== "name" && key !== "title" && key !== "instructions") return fail(`Unknown workbench role field: ${key}`);
    }
    if (!text(candidate.id, 128) || !text(candidate.name, 120) || !text(candidate.title, 200) || !text(candidate.instructions, 20_000)) {
      return fail("Workbench binding role snapshot is incomplete.");
    }
    role = { id: candidate.id, name: candidate.name, title: candidate.title, instructions: candidate.instructions };
  }
  return {
    ok: true,
    binding: {
      schemaVersion: WORKBENCH_BINDING_SCHEMA_VERSION,
      workbenchId: value.workbenchId,
      workbenchVersion: value.workbenchVersion,
      taskId: value.taskId,
      taskTitle: value.taskTitle,
      ...(role ? { role } : {}),
      tools: [...new Set(value.tools as string[])],
      boundAt: value.boundAt,
    },
  };
}

/**
 * Semantic equality of two already-validated bindings. `boundAt` is bookkeeping and deliberately
 * ignored: the same official workbench task bound again at a later time is the same binding.
 */
export function workbenchBindingsEquivalent(left: WorkbenchTaskBinding, right: WorkbenchTaskBinding): boolean {
  if (left.schemaVersion !== right.schemaVersion || left.workbenchId !== right.workbenchId
    || left.workbenchVersion !== right.workbenchVersion || left.taskId !== right.taskId
    || left.taskTitle !== right.taskTitle) return false;
  if (left.role === undefined || right.role === undefined) {
    if (left.role !== undefined || right.role !== undefined) return false;
  } else if (left.role.id !== right.role.id || left.role.name !== right.role.name
    || left.role.title !== right.role.title || left.role.instructions !== right.role.instructions) {
    return false;
  }
  return left.tools.length === right.tools.length && left.tools.every((tool, index) => tool === right.tools[index]);
}

/**
 * Whether a persisted task binding can be reopened for a freshly validated plan binding.
 * The persisted value is strictly parsed first (unknown or malformed fields never match), and
 * only the semantic fields count — a stale version, changed role guidance, changed tools or a
 * changed task title means "not the same task any more", so the caller creates a new task
 * instead of silently rebinding or reopening a broken thread.
 */
export function isReusableWorkbenchBinding(existing: unknown, next: WorkbenchTaskBinding): boolean {
  const parsed = parseWorkbenchBinding(existing);
  return parsed.ok && workbenchBindingsEquivalent(parsed.binding, next);
}
