// Built-in Memory Eternal MCP server: seeded from the bundled runtime (resources/memory-eternal) so every desktop
// install gets the long-term memory tools without a DSH profile or manual MCP configuration.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const MEMORY_ETERNAL_SERVER_NAME = "memory-eternal";

export interface BuiltinMemoryEternalOptions {
  resourcesPath?: string;
  execPath: string;
  env?: NodeJS.ProcessEnv;
}

export interface EnsureBuiltinMemoryEternalOptions extends BuiltinMemoryEternalOptions {
  cfg: { mcpServers?: Record<string, unknown> };
  persist: (next: Record<string, unknown>) => void;
}

export function memoryEternalVaultDir(env: NodeJS.ProcessEnv = process.env): string {
  const custom = env.MB_MEMORY_ETERNAL_VAULT?.trim();
  return custom || join(homedir(), ".dsh", "memory-vault");
}

/** The bundled runtime directory, only when both the MCP entry and the web page entry exist. */
export function bundledMemoryEternalRuntime(resourcesPath: string | undefined): string | undefined {
  if (!resourcesPath?.trim()) return undefined;
  const runtime = join(resourcesPath, "memory-eternal");
  return existsSync(join(runtime, "bin", "dsh-memory.mjs")) && existsSync(join(runtime, "lib", "web.js")) ? runtime : undefined;
}

/** The stdio MCP entry stored in config.json: Electron's own Node runtime executes the bundled entry. */
export function builtinMemoryEternalServer(options: BuiltinMemoryEternalOptions): Record<string, unknown> | undefined {
  const runtime = bundledMemoryEternalRuntime(options.resourcesPath);
  if (!runtime) return undefined;
  const env = options.env ?? process.env;
  return {
    command: options.execPath,
    args: [join(runtime, "bin", "dsh-memory.mjs"), "mcp"],
    env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: memoryEternalVaultDir(env) },
    enabled: true,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** A manually configured stdio memory-eternal MCP server (node bin/dsh-memory.mjs or npx @mengbot/mem / memory-eternal). */
function isExternalMemoryEternalEntry(entry: unknown): entry is Record<string, unknown> {
  if (!isRecord(entry) || typeof entry.url === "string") return false;
  const args = Array.isArray(entry.args) ? entry.args.filter((value): value is string => typeof value === "string") : [];
  if (!args.includes("mcp")) return false;
  return args.some((value) => /dsh-memory\.m?js$/i.test(value) || /^@mengbot\/mem(@.*)?$/i.test(value) || /^memory-eternal(@.*)?$/i.test(value) || /^dsh-memory$/i.test(value));
}

/**
 * Ensures config has a built-in memory-eternal MCP server. Missing entry: seed it. Legacy manual stdio entry
 * (DSH profile path or npx docs): migrate command/args to the bundled runtime while keeping the person's vault
 * and enabled switch. Remote or custom entries are left untouched. Returns true when the config was changed.
 */
export function ensureBuiltinMemoryEternal(options: EnsureBuiltinMemoryEternalOptions): boolean {
  const builtin = builtinMemoryEternalServer(options);
  if (!builtin) return false;
  const current = options.cfg.mcpServers ?? {};
  const existing = current[MEMORY_ETERNAL_SERVER_NAME];
  if (existing === undefined) {
    options.persist({ ...current, [MEMORY_ETERNAL_SERVER_NAME]: builtin });
    return true;
  }
  if (!isExternalMemoryEternalEntry(existing)) return false;
  const existingEnv = isRecord(existing.env) ? existing.env : {};
  const next = {
    ...builtin,
    ...(existing.enabled === false ? { enabled: false } : {}),
    env: { ...(builtin.env as Record<string, unknown>), ...existingEnv },
  };
  options.persist({ ...current, [MEMORY_ETERNAL_SERVER_NAME]: next });
  return true;
}
