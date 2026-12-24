/**
 * Turn-time resolution of a bound workbench task. Shared so the launch API, `beginTurn` and the
 * tests all use the same rules: official registry -> task/role/tools match -> compiled scope
 * conjoined with the bot's persisted selection -> engine must be one that really enforces it.
 */
import type { WorkbenchPackage, WorkbenchTask } from "./contract.ts";
import { resolveWorkbenchContext } from "./context.ts";
import { parseWorkbenchBinding, type WorkbenchTaskBinding } from "./binding.ts";
import { compileWorkbenchToolScope, conjoinToolScopes } from "./policy.ts";
import type { WorkbenchRegistry } from "./registry.ts";
import type { ToolScope } from "../tool-scope.ts";
import { TOOL_SCOPE_SUPPORT } from "../tool-scope-support.ts";

/**
 * Engines whose own driver reads the effective `turn.toolScope` and enforces the `agents` MCP
 * allowlist at the model-call layer. This is deliberately narrower than TOOL_SCOPE_SUPPORT:
 * presence in that matrix is not proof of enforcement.
 *
 * - openai-chat runtime (server/drivers/openai-chat.ts:686-689): parses turn.toolScope and mounts
 *   only the permitted MCP tools via mountChatTools (server/drivers/chat-mcp-tools.ts:331+).
 * - claudeAgent: server/drivers/claude.ts consumes turn.toolScope for its MCP gate.
 * - codex: server/drivers/codex.ts:487/590/602 filters MCP servers and wraps them with gateServer(toolScope).
 * - piAgent: server/drivers/pi.ts:440-474 hands the scope to its MCP extension; pi-mcp-servers.ts:12/42 gates each server.
 * - grokAgent: server/drivers/acp/grok.ts:427-458 filters and verifies MCP tools against turn.toolScope.
 * - museCode: server/drivers/muse-code.ts:547 -> turnStdioMcpServers (server/drivers/turn-mcp.ts:55-58) filters and gates.
 * - ACP core engines: createAcpDriver parses turn.toolScope (server/drivers/acp/core.ts:1135-1137) and binds MCP
 *   servers through acpMcpServers -> turnStdioMcpServers (core.ts:1193; drivers/turn-mcp.ts:24/55-58).
 *
 * Not listed on purpose: dshGui (forwards only user text to another desktop assistant),
 * copilotAgent (launcher-owned MCP configuration, mcpServersFromLaunch: true, not this turn's scope),
 * and every unknown/absent engine. Those fail closed when a task is bound.
 */
export const WORKBENCH_ENGINE_EVIDENCE: Readonly<Record<string, string>> = {
  claudeAgent: "server/drivers/claude.ts:974,1128-1131 turn.toolScope -> canUseMcpServer/gateServer",
  codex: "server/drivers/codex.ts:487,590,602 gateServer(toolScope)",
  piAgent: "server/drivers/pi.ts:440-474 + pi-mcp-servers.ts:12,42",
  grok: "server/drivers/grok.ts:43 -> createOpenAIChatRuntime -> mountChatTools",
  grokAgent: "server/drivers/acp/grok.ts:427-458",
  "openai-compat": "server/drivers/openai-compat.ts -> createOpenAIChatRuntime; openai-chat.ts:686-689 -> mountChatTools",
  mistral: "openai-chat runtime: openai-chat.ts:686-689 -> mountChatTools",
  minimax: "openai-chat runtime: openai-chat.ts:686-689 -> mountChatTools",
  cerebras: "openai-chat runtime: openai-chat.ts:686-689 -> mountChatTools",
  groq: "openai-chat runtime: openai-chat.ts:686-689 -> mountChatTools",
  greenference: "openai-chat runtime: openai-chat.ts:686-689 -> mountChatTools",
  meta: "openai-chat runtime: openai-chat.ts:686-689 -> mountChatTools",
  museCode: "server/drivers/muse-code.ts:547 -> turnStdioMcpServers(turn):55-58",
  geminiAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  kimiAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  droidAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  cursorAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  opencodeGo: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  qwenAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  hermesAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  clineAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  deepseekAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  customAcp: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  antigravityAgent: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
  dshDesktop: "acp/core.ts:1135,1193 -> acpMcpServers -> turnStdioMcpServers:55-58",
};

/** Whether this engine kind is allowed to run bound workbench tasks. Unknown/absent is never supported. */
export function workbenchEngineSupported(engine: unknown): engine is string {
  return typeof engine === "string" && Object.prototype.hasOwnProperty.call(WORKBENCH_ENGINE_EVIDENCE, engine)
    && TOOL_SCOPE_SUPPORT[engine as keyof typeof TOOL_SCOPE_SUPPORT] !== undefined;
}

/** Human-readable reason shown when the selected engine cannot enforce workbench policy. */
export function workbenchEngineRefusal(engine: unknown): string {
  const label = typeof engine === "string" && engine ? engine : "this engine";
  return `Workbench tasks cannot start on ${label}: this engine cannot enforce the host's tool policy for the agents tools. Choose a supported engine before opening a workbench task.`;
}

/**
 * Stable system-prompt part generated from the verified official task and role. Both the task
 * instructions (`task.prompt`) and the role guidance come from the installed official manifest
 * resolved by the host; no draft or client text is involved. The task's own operational
 * requirements are authoritative for this conversation, including when a general role wording
 * (for example "text only") would otherwise contradict a tool the task explicitly enables.
 */
export function workbenchSystemPrompt(binding: WorkbenchTaskBinding, task: Pick<WorkbenchTask, "title" | "prompt">): string {
  const lines = [
    "## Workbench task (bound by the host)",
    "",
    `This conversation is bound by the MengBot host to workbench task "${task.title}" (${binding.taskId}) of workbench ${binding.workbenchId}@${binding.workbenchVersion}.`,
  ];
  if (binding.role) {
    lines.push(
      "",
      "### Role",
      "",
      `Your role for this task is ${binding.role.name} — ${binding.role.title}.`,
      "",
      binding.role.instructions.trim(),
    );
  }
  // A task that enables a media tool may sit under a general role whose wording says "text only"; say explicitly
  // which wins, and only present the tool-precedence rule to tasks that actually enable a tool.
  const toolPrecedence = binding.tools.length > 0
    ? "- Where the general role description is broader or more cautious than the task instructions (for example, when the role says it plans or writes text only, while this task explicitly instructs you to call generate_image, generate_video or send_voice_note after confirming the details), the task instructions take precedence for that action. Use a tool only when this task enables it and only in the way the task instructions describe, including any confirmation they require."
    : "- This task enables no assistant media tool. Do not claim to generate images, video or voice notes; if the general role description is broader, the task instructions take precedence for this conversation.";
  lines.push(
    "",
    `### Official task instructions for "${task.title}"`,
    "",
    task.prompt.trim(),
    "",
    "### Precedence and boundaries",
    "",
    "- The official task instructions above are the host's authoritative requirements for this specific task. Follow them for this conversation.",
    toolPrecedence,
    "- The host enforces this task's tool policy on every turn. Only the actions allowed for this binding are available; do not claim to have used a capability that was refused or is unavailable. If the task needs something you cannot do, or a tool named in the task instructions is unavailable or refused, say so plainly and tell the user what is missing, then continue with what you can do in text.",
  );
  return lines.join("\n");
}

/** Why a bound workbench turn cannot run inside a confined/API-fenced thread, or undefined when it may. */
export function workbenchConfinementRefusal(confinement: { guestDriven: boolean; readAndDraftFence: boolean; botApi: boolean }): string | undefined {
  if (confinement.botApi) {
    return "This workbench-bound conversation cannot run on a bot API thread: that fence withholds the host's workbench instructions, so the task would run without its official requirements. Start the task in a normal conversation.";
  }
  if (confinement.guestDriven || confinement.readAndDraftFence) {
    return "This workbench-bound conversation cannot run as a confined, guest-driven or read-and-draft turn: that fence withholds the host's workbench instructions, so the task would run without its official requirements. Start the task in a normal conversation.";
  }
  return undefined;
}

export interface WorkbenchTurnPolicy {
  binding: WorkbenchTaskBinding;
  workbench: WorkbenchPackage;
  task: WorkbenchTask;
  /** Effective scope after conjoining with the bot's persisted selection. */
  scope: ToolScope | undefined;
  prompt: string;
}

export type WorkbenchPolicyResolution = { ok: true; policy: WorkbenchTurnPolicy } | { ok: false; error: string };

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Verifies a persisted binding against the installed official registry and the selected engine,
 * then computes the effective scope for this turn. Any mismatch fails closed.
 */
export function resolveWorkbenchTurnPolicy(
  value: unknown,
  registry: Pick<WorkbenchRegistry, "resolveBound">,
  options: { engine: unknown; baseScope: unknown },
): WorkbenchPolicyResolution {
  const parsed = parseWorkbenchBinding(value);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const binding = parsed.binding;
  if (!workbenchEngineSupported(options.engine)) return { ok: false, error: workbenchEngineRefusal(options.engine) };
  // Resolve the exact version frozen into the binding, never the current active version: an update
  // or rollback must leave an existing conversation on the manifest it was bound to.
  const found = registry.resolveBound(binding.workbenchId, binding.workbenchVersion);
  if (!found.ok) return { ok: false, error: `The workbench bound to this task changed version or its exact release is not installed: ${found.error}` };
  const workbench = found.workbench;
  if (workbench.version !== binding.workbenchVersion) {
    return { ok: false, error: `The workbench bound to this task changed version (${binding.workbenchVersion} -> ${workbench.version}); it cannot run under the new manifest without being bound again.` };
  }
  const context = resolveWorkbenchContext(workbench, { taskId: binding.taskId });
  if (!context.ok) return { ok: false, error: context.error };
  const task = context.context.task;
  if (!task) return { ok: false, error: "The workbench task bound to this conversation no longer exists." };
  if (task.title !== binding.taskTitle) {
    return { ok: false, error: "The workbench task title recorded on this task no longer matches the installed official task." };
  }
  const role = context.context.role;
  if ((role?.id ?? undefined) !== (binding.role?.id ?? undefined)) {
    return { ok: false, error: "The workbench role recorded on this task no longer matches the official task." };
  }
  if (role && binding.role && (role.name !== binding.role.name || role.title !== binding.role.title || role.instructions !== binding.role.instructions)) {
    return { ok: false, error: "The workbench role guidance recorded on this task no longer matches the installed official role." };
  }
  if (!sameList(context.context.tools, binding.tools)) {
    return { ok: false, error: "The tools recorded on this task no longer match the official task declaration." };
  }
  const compiled = compileWorkbenchToolScope(context.context.tools);
  if (!compiled.ok) return { ok: false, error: compiled.error };
  const conjoined = conjoinToolScopes(options.baseScope, compiled.scope);
  if (!conjoined.ok) return { ok: false, error: conjoined.error };
  if (conjoined.scope?.allow !== undefined && !conjoined.scope.allow.includes("native:*")) {
    // Engines outside native-and-mcp cannot narrow native tools; assertToolScopeSupported would refuse them later.
    const support = TOOL_SCOPE_SUPPORT[options.engine as keyof typeof TOOL_SCOPE_SUPPORT];
    if (support !== "native-and-mcp") return { ok: false, error: `${options.engine}: this bot's tool selection narrows native tools, which the selected engine cannot enforce for workbench tasks.` };
  }
  return { ok: true, policy: { binding, workbench, task, scope: conjoined.scope, prompt: workbenchSystemPrompt(binding, task) } };
}
