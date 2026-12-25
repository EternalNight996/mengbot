// Runtime preflight for command MCP servers and the first-handshake budget of the probe.
// A package runner (npx/uvx/...) downloads its program on first start, so it gets a longer first handshake than a
// program already on disk. Preflight only resolves the executable and reads its path: it never runs the command.
import { launcherOf } from "../cloud/cloud-connections.ts";
import { resolveCliSpawn, whichExecutable } from "../env/env-path.ts";

/** Package runners that fetch their program on first start. */
export const MCP_PACKAGE_RUNNERS: ReadonlySet<string> = new Set(["uvx", "npx", "bunx", "pipx", "pnpm", "uv"]);
/** A cold package download plus install and initialize: generous enough for a slow first npx/uvx start. */
export const MCP_PACKAGE_START_TIMEOUT_MS = 120_000;
/** Ordinary stdio programs already on disk answer quickly; a whole silent minute would only hide a broken command. */
export const MCP_STDIO_PROBE_TIMEOUT_MS = 8_000;

export type McpRuntimeIssueCode = "runtime-missing" | "runtime-placeholder";

export type McpRuntimeCheck =
  | { ok: true; runtime: string }
  | { ok: false; code: McpRuntimeIssueCode; runtime: string; error: string };

/** The launcher a command names, ignoring extra words in the command string. */
export function launcherName(command: string): string {
  const head = command.trim().split(/\s+/u)[0] ?? "";
  return launcherOf(head);
}

/** Default first-handshake budget for a stdio server, before any caller-injected override. */
export function stdioProbeTimeoutMs(command: string): number {
  return MCP_PACKAGE_RUNNERS.has(launcherName(command)) ? MCP_PACKAGE_START_TIMEOUT_MS : MCP_STDIO_PROBE_TIMEOUT_MS;
}

const PYTHON_RUNTIMES: ReadonlySet<string> = new Set(["python", "python3", "py"]);
const STORE_PLACEHOLDER = /[\\/]windowsapps[\\/]python(?:3(?:\.[0-9]+)?)?\.exe$/iu;

function missingRuntimeError(runtime: string): string {
  if (runtime === "uv" || runtime === "uvx") {
    return "This plugin needs uv/uvx, which is not installed on this computer. Install uv (https://docs.astral.sh/uv/) or choose an npx-based MCP server instead.";
  }
  if (["node", "npx", "npm", "pnpm", "bun", "bunx", "deno"].includes(runtime)) {
    return `This plugin needs Node.js (${runtime}), which is not available. Install Node.js LTS (https://nodejs.org/) or choose another MCP server.`;
  }
  if (runtime === "docker") {
    return "This plugin needs Docker, but the docker command is not available. Install and start Docker Desktop, then try again.";
  }
  if (PYTHON_RUNTIMES.has(runtime)) {
    return "Python is not available on this computer. Install Python from https://www.python.org/downloads/ or choose an npx-based MCP server instead.";
  }
  return `Could not find the command "${runtime}". Check that it is installed and available on PATH.`;
}

export interface McpRuntimeOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  /** Test seam: where a command resolves; defaults to the real PATH lookup. */
  which?: (command: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => string | null;
}

/** Whether a stdio command can be started on this computer, with an actionable reason when it cannot. */
export function checkMcpCommandRuntime(command: string, options: McpRuntimeOptions = {}): McpRuntimeCheck {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const which = options.which ?? whichExecutable;
  const runtime = launcherName(command) || "command";
  let head = command.trim();
  try {
    // A command string may carry fixed arguments ("npx -y pkg"); the executable is its head after the same tokenizer spawn uses.
    head = resolveCliSpawn(command, [], env).command.trim() || head;
  } catch {
    // Resolution is best-effort; the lookup below still reports the raw command as missing.
  }
  const found = which(head, env, platform);
  if (!found) return { ok: false, code: "runtime-missing", runtime, error: missingRuntimeError(runtime) };
  if (PYTHON_RUNTIMES.has(runtime) && STORE_PLACEHOLDER.test(found)) {
    return {
      ok: false,
      code: "runtime-placeholder",
      runtime,
      error: "Python on this computer is only the Microsoft Store placeholder. Install Python from https://www.python.org/downloads/ or choose an npx-based MCP server instead.",
    };
  }
  return { ok: true, runtime };
}

/** The runtime a recipe launch would need, for logs and messages. */
export function runtimeCheckLogFields(check: McpRuntimeCheck): Record<string, unknown> {
  return check.ok ? { runtime: check.runtime } : { runtime: check.runtime, code: check.code };
}
