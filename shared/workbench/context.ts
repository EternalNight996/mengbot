// Carrying a workbench task into the normal chat: resolve the task/role/tool scope, write a visible + machine-readable
// envelope into the composer draft, and read it back. The envelope is prompt-level guidance only — it does not alter
// engine permissions or any other conversation, and only ever lives in the draft of the conversation it was launched for.
import type { WorkbenchExpert, WorkbenchPackage, WorkbenchTask } from "./contract.ts";
import { workbenchToolShortName } from "./host.ts";
import type { WorkbenchRegistry } from "./registry.ts";

/** A workbench selection resolved against a manifest. */
export interface WorkbenchTaskContext {
  workbench: WorkbenchPackage;
  task?: WorkbenchTask;
  role?: WorkbenchExpert;
  /** Effective assistant tool selectors for this task: `task.tools` when declared, otherwise the package tools. */
  tools: string[];
}

export type WorkbenchContextResolution =
  | { ok: true; context: WorkbenchTaskContext }
  | { ok: false; error: string };

/**
 * Resolves a task and/or role inside a workbench package.
 *
 * @param workbench validated package
 * @param selection task id (any task card of the package) and optional role id that overrides the task's own role
 * @returns the context with the effective tool selectors, or a readable error for an unknown task/role
 */
export function resolveWorkbenchContext(workbench: WorkbenchPackage, selection: { taskId?: string; roleId?: string } = {}): WorkbenchContextResolution {
  let task: WorkbenchTask | undefined;
  if (selection.taskId !== undefined) {
    for (const group of workbench.home.quickGroups) {
      const found = group.tasks.find((candidate) => candidate.id === selection.taskId);
      if (found) {
        task = found;
        break;
      }
    }
    if (!task) return { ok: false, error: `Task "${selection.taskId}" does not exist in workbench "${workbench.id}".` };
  }
  const roleId = selection.roleId ?? task?.roleId;
  let role: WorkbenchExpert | undefined;
  if (roleId !== undefined) {
    role = workbench.home.experts.find((expert) => expert.id === roleId);
    if (!role) return { ok: false, error: `Role "${roleId}" does not exist in workbench "${workbench.id}".` };
  }
  const tools = [...(task ? task.tools ?? workbench.tools : workbench.tools)];
  return { ok: true, context: { workbench, task, role, tools } };
}

/** Machine-readable part of the envelope; stored as one JSON line in the draft and nowhere else. */
export interface WorkbenchSessionMeta {
  workbenchId: string;
  version: string;
  roleId?: string;
  taskId?: string;
  tools: string[];
}

/** Visible lines of the envelope, as templates with `{name}` placeholders. */
export interface WorkbenchEnvelopeCopy {
  /** Placeholders: {workbench}, {role}, {task}. */
  title: string;
  /** Placeholder: {role}. Omitted when the task has no role. */
  role: string;
  /** Placeholder: {task}. Omitted when no task card is selected. */
  task: string;
  /** Placeholder: {instructions}. Omitted when the task has no role. */
  instructions: string;
  /** Placeholder: {tools}. */
  tools: string;
  noTools: string;
  boundary: string;
}

/** English fallback used in tests and when a translation is missing. */
export const DEFAULT_WORKBENCH_ENVELOPE_COPY: WorkbenchEnvelopeCopy = {
  title: "Workbench: {workbench}{role}{task}",
  role: " · Role: {role}",
  task: " · Task: {task}",
  instructions: "Role guidance: {instructions}",
  tools: "Assistant tools this task may guide the assistant to use: {tools}",
  noTools: "This task needs no assistant tools; plan and write in chat.",
  boundary:
    "Stay within this workbench, role and task. This block guides only this conversation: it does not change engine permissions, other conversations, or guarantee that a listed tool is configured. If a tool is unavailable or not configured, say so plainly and fall back to text help. Never claim composing, editing or rendering that no available tool can do.",
};

const META_OPEN = "<!-- mengbot-workbench ";
const META_CLOSE = " -->";
const BLOCK_END = "<!-- /mengbot-workbench -->";

function fillTemplate(template: string, values: Record<string, string>): string {
  let result = template;
  for (const [name, value] of Object.entries(values)) result = result.split(`{${name}}`).join(value);
  return result;
}

/** The metadata line stored at the top of a workbench-launched draft. */
export function workbenchSessionMeta(context: WorkbenchTaskContext): WorkbenchSessionMeta {
  return {
    workbenchId: context.workbench.id,
    version: context.workbench.version,
    ...(context.role ? { roleId: context.role.id } : {}),
    ...(context.task ? { taskId: context.task.id } : {}),
    tools: [...context.tools],
  };
}

/**
 * Builds the chat context block for a resolved workbench task.
 *
 * The block starts with a one-line JSON header (workbench id, version, role, task, tool selectors) and ends with a
 * closing marker. The visible lines explain the role and the tool guidance to the assistant. The tool line is
 * deliberately phrased as guidance: the host does not lock engine tools from here.
 */
export function composeWorkbenchEnvelope(context: WorkbenchTaskContext, copy: WorkbenchEnvelopeCopy = DEFAULT_WORKBENCH_ENVELOPE_COPY): string {
  const { workbench, task, role, tools } = context;
  const meta = workbenchSessionMeta(context);
  const lines: string[] = [`${META_OPEN}${JSON.stringify(meta)}${META_CLOSE}`];
  lines.push(
    fillTemplate(copy.title, {
      workbench: workbench.name,
      role: role ? fillTemplate(copy.role, { role: `${role.name} · ${role.title}` }) : "",
      task: task ? fillTemplate(copy.task, { task: task.title }) : "",
    }),
  );
  if (role) lines.push(fillTemplate(copy.instructions, { instructions: role.instructions }));
  lines.push(tools.length ? fillTemplate(copy.tools, { tools: tools.map(workbenchToolShortName).join(", ") }) : copy.noTools);
  lines.push(copy.boundary);
  lines.push(BLOCK_END);
  return lines.join("\n");
}

export interface ParsedWorkbenchEnvelope {
  meta: WorkbenchSessionMeta;
  /** Everything after the closing marker, with the separating blank line trimmed. */
  rest: string;
}

function isMeta(value: unknown): value is WorkbenchSessionMeta {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.workbenchId !== "string" || !record.workbenchId) return false;
  if (typeof record.version !== "string" || !record.version) return false;
  if (record.roleId !== undefined && typeof record.roleId !== "string") return false;
  if (record.taskId !== undefined && typeof record.taskId !== "string") return false;
  if (!Array.isArray(record.tools) || !record.tools.every((tool) => typeof tool === "string")) return false;
  return true;
}

/**
 * Reads a workbench envelope from the start of a draft.
 *
 * Only a leading, complete block counts: a header without its closing marker, invalid JSON or a malformed shape all
 * return undefined, so arbitrary draft text is never stripped or mistaken for a workbench session.
 */
export function readWorkbenchEnvelope(text: string): ParsedWorkbenchEnvelope | undefined {
  if (!text.startsWith(META_OPEN)) return undefined;
  const lineEnd = text.indexOf("\n");
  if (lineEnd < 0) return undefined;
  const header = text.slice(0, lineEnd).replace(/\r$/, "");
  if (!header.endsWith(META_CLOSE)) return undefined;
  const json = header.slice(META_OPEN.length, header.length - META_CLOSE.length);
  let meta: unknown;
  try {
    meta = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!isMeta(meta)) return undefined;
  const afterHeader = lineEnd + 1;
  const endIndex = text.indexOf(BLOCK_END, afterHeader);
  if (endIndex < 0) return undefined;
  const rest = text.slice(endIndex + BLOCK_END.length).replace(/^(?:\r?\n)+/, "");
  return { meta, rest };
}

/** True when the draft starts with a complete workbench envelope. */
export function hasWorkbenchEnvelope(text: string): boolean {
  return readWorkbenchEnvelope(text) !== undefined;
}

/** Removes a leading workbench envelope and returns the remaining draft; text without an envelope is returned as-is. */
export function stripWorkbenchEnvelope(text: string): string {
  return readWorkbenchEnvelope(text)?.rest ?? text;
}

export interface ComposeWorkbenchDraftInput {
  /** Current text of the target conversation's composer draft. */
  existingDraft: string;
  /** Envelope from {@link composeWorkbenchEnvelope}. */
  envelope: string;
  /** The task card's prompt. */
  prompt: string;
  /**
   * Prompt of the task the existing envelope was launched from. When it is still unchanged at the top (alone, or
   * followed by a blank line and user text), it is replaced by the new one. An edited old prompt is kept as user text.
   */
  previousPrompt?: string;
}

/**
 * Places a workbench envelope + task prompt at the top of a conversation draft without losing the user's own text.
 *
 * - An existing workbench envelope is replaced; its old task prompt is dropped only when it is unchanged from launch.
 * - Any other existing text (user-typed or user-edited) stays below the new prompt.
 */
export function composeWorkbenchDraft({ existingDraft, envelope, prompt, previousPrompt }: ComposeWorkbenchDraftInput): string {
  let rest = existingDraft;
  const parsed = readWorkbenchEnvelope(existingDraft);
  if (parsed) {
    rest = parsed.rest;
    const oldPrompt = previousPrompt?.trim();
    // Drop the old prompt only when it is still exactly as launched: either the whole remainder, or followed by a
    // blank line (the separator the launcher writes) and then the user's own text. Text appended directly to the old
    // prompt means the user edited it, so the edited prompt stays below the new one untouched.
    if (oldPrompt) {
      const leading = rest.trimStart();
      if (leading === oldPrompt) rest = "";
      else if (leading.startsWith(`${oldPrompt}\n\n`) || leading.startsWith(`${oldPrompt}\r\n\r\n`)) rest = leading.slice(oldPrompt.length);
    }
  }
  rest = rest.trim();
  const head = `${envelope.trimEnd()}\n\n${prompt.trim()}`;
  return rest ? `${head}\n\n${rest}` : head;
}

/**
 * Looks up the prompt of the task recorded in an existing envelope, so re-launching a card can replace its own old
 * prompt. Returns undefined when there is no envelope or the recorded workbench/task is no longer installed.
 */
export function previousWorkbenchPrompt(text: string, registry: WorkbenchRegistry): string | undefined {
  const parsed = readWorkbenchEnvelope(text);
  if (!parsed) return undefined;
  return promptForSessionMeta(parsed.meta, registry);
}

/** Prompt of the task a session metadata block refers to, if the workbench and task still exist. */
export function promptForSessionMeta(meta: WorkbenchSessionMeta, registry: WorkbenchRegistry): string | undefined {
  const resolved = registry.resolve(meta.workbenchId);
  if (!resolved.ok) return undefined;
  const context = resolveWorkbenchContext(resolved.workbench, { taskId: meta.taskId, roleId: meta.roleId });
  return context.ok ? context.context.task?.prompt : undefined;
}
