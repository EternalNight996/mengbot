// The turn policy's compiled scope, fed unchanged to the real MCP gate process and to the chat runtime's
// in-process mount. This proves a bound media task cannot reach undeclared agents actions through either
// a direct tool name or the bridge, while its one declared action is still advertised.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseWorkbenchBinding, WORKBENCH_BINDING_SCHEMA_VERSION } from "../../shared/workbench/binding.ts";
import { resolveWorkbenchContext } from "../../shared/workbench/context.ts";
import { resolveWorkbenchTurnPolicy, WORKBENCH_ENGINE_EVIDENCE, workbenchEngineSupported } from "../../shared/workbench/enforcement.ts";
import { createOfficialWorkbenchRegistry } from "../../shared/workbench/registry.ts";
import { workbenchHostFacts } from "../../shared/workbench/host.ts";
import { officialWorkbenchCopy } from "./official.ts";
import type { SendTurnInput } from "../contracts.ts";
import { TOOL_BRIDGE_ENV } from "../drivers/agents-bridge.ts";
import { mountChatTools, type ChatToolSession } from "../drivers/chat-mcp-tools.ts";
import { buildMcpServers } from "../drivers/pi-mcp-servers.ts";
import { turnStdioMcpServers } from "../drivers/turn-mcp.ts";
import { gateServer } from "../mcp/mcp-gate-config.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { waitForExit } from "../testing/cleanup.ts";
import { childEnv } from "../testing/mengbot-env.ts";
import { buildSystemPrompt } from "../system-prompt.ts";
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import { TOOL_SCOPE_SUPPORT } from "../../shared/tool-scope-support.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const registry = createOfficialWorkbenchRegistry(workbenchHostFacts("0.1.36"), officialWorkbenchCopy);
const workbench = (() => { const found = registry.resolve("official-short-video"); if (!found.ok) throw new Error("official workbench missing"); return found.workbench; })();
const GENERATE_IMAGE = "mcp:agents:generate_image";
const EXCLUDED = { code: -32602, message: "Tool selection excludes this tool. Check the bot's Access settings." };

function shotImageScope() {
  const context = resolveWorkbenchContext(workbench, { taskId: "shot-image" });
  if (!context.ok || !context.context.task) throw new Error("shot-image task missing");
  const role = context.context.role;
  const parsed = parseWorkbenchBinding({
    schemaVersion: WORKBENCH_BINDING_SCHEMA_VERSION, workbenchId: workbench.id, workbenchVersion: workbench.version,
    taskId: "shot-image", taskTitle: context.context.task.title,
    ...(role ? { role: { id: role.id, name: role.name, title: role.title, instructions: role.instructions } } : {}),
    tools: [...context.context.tools], boundAt: 1,
  });
  if (!parsed.ok) throw new Error(parsed.error);
  const policy = resolveWorkbenchTurnPolicy(parsed.binding, registry, { engine: "claudeAgent", baseScope: undefined });
  if (!policy.ok) throw new Error(policy.error);
  return policy.policy.scope!;
}

function officialBinding(taskId: string) {
  const context = resolveWorkbenchContext(workbench, { taskId });
  if (!context.ok || !context.context.task) throw new Error(`${taskId} task missing`);
  const role = context.context.role;
  const parsed = parseWorkbenchBinding({
    schemaVersion: WORKBENCH_BINDING_SCHEMA_VERSION, workbenchId: workbench.id, workbenchVersion: workbench.version,
    taskId, taskTitle: context.context.task.title,
    ...(role ? { role: { id: role.id, name: role.name, title: role.title, instructions: role.instructions } } : {}),
    tools: [...context.context.tools], boundAt: 1,
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.binding;
}

type Server = { command: string; args: string[]; env: Record<string, string> };
const BRIDGED: Server = {
  command: process.execPath, args: [join(HERE, "..", "drivers", "agents-proxy.ts")],
  env: { MB_HARNESS_URL: "http://127.0.0.1:9", MB_BOT_ID: "bot-gated", MB_THREAD_ID: "thread-gated", MB_COMMS_TOKEN: "unused", MB_TURN_DEPTH: "0", MB_IMAGE_GEN: "1", [TOOL_BRIDGE_ENV]: "1" },
};
type Answer = { id: number; result?: { tools?: Array<{ name: string }>; isError?: boolean }; error?: { code: number; message: string } };
type Ask = (method: string, params?: unknown) => Promise<Answer>;

async function withServer(server: Server, run: (ask: Ask) => Promise<void>): Promise<void> {
  const child = spawn(server.command, server.args, { env: childEnv(server.env), stdio: ["pipe", "pipe", "inherit"] });
  const waiting = new Map<number, { resolve(answer: Answer): void; reject(error: Error): void }>();
  let buffer = "";
  let nextId = 1;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const answer = JSON.parse(buffer.slice(0, newline)) as Answer;
      buffer = buffer.slice(newline + 1);
      waiting.get(answer.id)?.resolve(answer);
      waiting.delete(answer.id);
    }
  });
  const stopped = (why: string) => { for (const entry of waiting.values()) entry.reject(new Error(why)); waiting.clear(); };
  child.on("error", (error) => stopped(String(error)));
  child.on("exit", (code) => stopped(`the server exited (${code}) before answering`));
  try {
    await run((method, params) => new Promise<Answer>((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) })}\n`);
    }));
  } finally {
    await waitForExit(child, { signal: "SIGTERM" });
  }
}

describe("workbench policy reaches real MCP enforcement points", () => {
  it("admits only registered drivers that enforce turn scope, and leaves copilotAgent and dshGui refused", () => {
    const registered = BUILT_IN_DRIVERS.map((driver) => driver.driverKind).sort();
    // The support matrix and the real driver list agree; neither alone is the workbench allow-list.
    expect(Object.keys(TOOL_SCOPE_SUPPORT).sort()).toEqual(registered);
    expect(registered).toEqual(expect.arrayContaining(Object.keys(WORKBENCH_ENGINE_EVIDENCE)));
    expect(registered.filter((kind) => !workbenchEngineSupported(kind))).toEqual(["copilotAgent", "dshGui"]);
    // Each admitted family's real turn-mount code consumes the same turn's scope (sources checked in docs).
    for (const kind of ["claudeAgent", "codex", "piAgent", "grokAgent", "museCode", "geminiAgent", "kimiAgent", "droidAgent",
      "cursorAgent", "opencodeGo", "qwenAgent", "hermesAgent", "clineAgent", "deepseekAgent", "customAcp", "antigravityAgent", "dshDesktop",
      "grok", "openai-compat", "mistral", "minimax", "cerebras", "groq", "greenference", "meta"]) {
      expect(WORKBENCH_ENGINE_EVIDENCE[kind], kind).toBeTruthy();
    }
  });

  it("the official shot-image task compiles to native tools plus only generate_image", () => {
    expect(shotImageScope()).toEqual({ allow: ["native:*", GENERATE_IMAGE] });
  });

  it("puts each tool task's official operating instructions into the real system prompt's stable half", () => {
    const expected: Record<string, string[]> = {
      "shot-video": ["generate_video", "2 to 20 seconds", "Shot description:", "9:16 vertical and 5 seconds"],
      "shot-image": ["generate_image", "1024x1536", "Shot description:"],
      voiceover: ["send_voice_note", "1,000 characters"],
    };
    for (const [taskId, keywords] of Object.entries(expected)) {
      const binding = officialBinding(taskId);
      const resolved = resolveWorkbenchTurnPolicy(binding, registry, { engine: "claudeAgent", baseScope: undefined });
      expect(resolved.ok, taskId).toBe(true);
      if (!resolved.ok) continue;
      // This is the builder and the part id chat.ts hands it as { id: "workbench", label: "Workbench", text }.
      const prompt = buildSystemPrompt("You are a test assistant.", "", [{ id: "workbench", label: "Workbench", text: resolved.policy.prompt }]);
      expect(prompt.sections.some((section) => section.id === "workbench"), taskId).toBe(true);
      for (const keyword of keywords) {
        expect(prompt.stable, `${taskId} stable: ${keyword}`).toContain(keyword);
        expect(prompt.text, `${taskId} total: ${keyword}`).toContain(keyword);
        expect(prompt.volatile, `${taskId} volatile`).not.toContain(keyword);
      }
      // The general role wording remains, but the prompt resolves the conflict explicitly in favour of the task.
      expect(prompt.stable, taskId).toMatch(/task instructions take precedence/i);
      expect(prompt.stable, taskId).toContain(workbench.home.experts.find((expert) => expert.id === binding.role?.id)!.instructions);
    }
  });

  it("the spawned gate lists the declared action, refuses every undeclared action and offers no bridge tools", async () => {
    const gate = gateServer({ name: "agents", server: BRIDGED, threadId: "thread-gated", budget: 0, toolScope: shotImageScope() })!;
    expect(gate.args).toEqual([SPAWNED_PROXIES.mcpGate]);
    await withServer(gate, async (ask) => {
      const listed = await ask("tools/list");
      const names = listed.result!.tools!.map((tool) => tool.name);
      expect(names).toContain("generate_image");
      for (const absent of ["generate_video", "send_voice_note", "vm_exec", "list_bots", "use_tool", "find_tool", "trigger"]) {
        expect(names, absent).not.toContain(absent);
      }
      const call = (name: string, args: unknown = {}) => ask("tools/call", { name, arguments: args });
      expect((await call("generate_video", { prompt: "x" })).error).toEqual(EXCLUDED);
      expect((await call("send_voice_note", { text: "x" })).error).toEqual(EXCLUDED);
      expect((await call("vm_exec", { command: "whoami" })).error).toEqual(EXCLUDED);
      // The generic bridge name cannot smuggle a forbidden action through.
      expect((await call("use_tool", { name: "vm_exec", arguments: { command: "whoami" } })).error).toEqual(EXCLUDED);
      // The declared action reaches the (unreachable, test-only) harness rather than being refused by the gate.
      const allowed = await call("generate_image", {});
      expect(allowed.error).not.toEqual(EXCLUDED);
    });
  }, 30_000);

  it("every stdio/ACP and Pi mount wraps the workflow's policy in the gate", () => {
    const input = (): SendTurnInput => ({ threadId: "thread-gated", text: "hi", integrations: { agents: BRIDGED }, toolScope: shotImageScope() });
    for (const server of [turnStdioMcpServers(input()).find((entry) => entry.name === "agents")!, buildMcpServers(input())!.agents as Server]) {
      expect(server.args).toEqual([SPAWNED_PROXIES.mcpGate]);
    }
  });

  it("the chat runtime's own MCP mount advertises only the declared agents action and no bridge or forbidden tool", async () => {
    let session: ChatToolSession | undefined;
    try {
      const mounted = await mountChatTools({ agents: BRIDGED }, new AbortController().signal, false, shotImageScope());
      session = mounted;
      const names = mounted.definitions.map((definition) => definition.function.name);
      expect(names).toContain("agents_generate_image");
      for (const absent of ["agents_generate_video", "agents_send_voice_note", "agents_vm_exec", "agents_list_bots", "agents_use_tool", "agents_find_tool"]) {
        expect(names, absent).not.toContain(absent);
      }
      expect(mounted.view("agents_generate_image", {})).toMatchObject({ ask: false });
      expect(() => mounted.validate("agents_generate_video", {})).toThrow("not advertised for this turn");
      expect(() => mounted.validate("agents_vm_exec", { command: "whoami" })).toThrow("not advertised for this turn");
      expect(() => mounted.validate("agents_use_tool", { name: "generate_image" })).toThrow("not advertised for this turn");
    } finally {
      await session?.close();
    }
  });
});
