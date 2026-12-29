// Built-in Memory Eternal MCP server: seeded from the bundled runtime (resources/memory-eternal) so every desktop
// install gets the long-term memory tools without a DSH profile or manual MCP configuration.
//
// Lifecycle (install / attach / remove / data isolation):
// - install: only when config has no memory-eternal entry AND the install marker is absent; writes the bundled entry
//   and then the marker.
// - attach: an existing entry is left untouched unless it is the bundled shape written by an earlier MengBot; then its
//   command/args are refreshed and the old shared ~/.dsh default vault moves to MengBot's own ~/.mengbot vault.
//   Manually configured DSH-profile / npx / remote / unrelated entries are never rewritten.
// - remove: any existing entry (or the seed) records the marker; once the marker exists a missing entry is NOT re-seeded,
//   so deleting it in the MCP settings sticks across restarts.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

export const MEMORY_ETERNAL_SERVER_NAME = "memory-eternal";
export const MEMORY_ETERNAL_STATE_FILE = "memory-eternal-state.json";

export interface BuiltinMemoryEternalOptions {
  resourcesPath?: string;
  execPath: string;
  env?: NodeJS.ProcessEnv;
}

export interface EnsureBuiltinMemoryEternalOptions extends BuiltinMemoryEternalOptions {
  cfg: { mcpServers?: Record<string, unknown> };
  persist: (next: Record<string, unknown>) => void;
  /** Directory holding the install marker (the desktop data directory). */
  dataDir?: string;
  /** Explicit marker file path; overrides dataDir (tests). */
  markerPath?: string;
}

/** MengBot's own vault by default: DSH's ~/.dsh/memory-vault is never read, shared or modified. */
export function memoryEternalVaultDir(env: NodeJS.ProcessEnv = process.env): string {
  const custom = env.MB_MEMORY_ETERNAL_VAULT?.trim();
  return custom || join(homedir(), ".mengbot", "memory-vault");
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

function pathKey(value: string): string {
  const normalized = resolve(value).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

/** True for the old shared default vault written by 0.1.101 (~/.dsh/memory-vault). */
function isLegacySharedVault(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "" && pathKey(value.trim()) === pathKey(join(homedir(), ".dsh", "memory-vault"));
}

/** A bundled stdio entry written by MengBot itself: Electron as Node + <resources>/memory-eternal/bin/dsh-memory.mjs mcp. */
function isBundledMemoryEternalEntry(entry: unknown): entry is Record<string, unknown> {
  if (!isRecord(entry) || typeof entry.url === "string") return false;
  const args = Array.isArray(entry.args) ? entry.args.filter((value): value is string => typeof value === "string") : [];
  return args.includes("mcp") && args.some((value) => /[\\/]memory-eternal[\\/]bin[\\/]dsh-memory\.mjs$/i.test(value));
}

/** Refresh command/args of a bundled entry; keep a custom vault, other env keys and the enabled switch. */
function refreshBundledEntry(existing: Record<string, unknown>, builtin: Record<string, unknown>): Record<string, unknown> {
  const builtinEnv = isRecord(builtin.env) ? builtin.env : {};
  const existingEnv = isRecord(existing.env) ? existing.env : {};
  const existingVault = existingEnv.MEMORY_VAULT_DIR;
  const keepVault = typeof existingVault === "string" && existingVault.trim() !== "" && !isLegacySharedVault(existingVault);
  return {
    ...existing,
    ...builtin,
    ...(existing.enabled === false ? { enabled: false } : {}),
    env: {
      ...builtinEnv,
      ...existingEnv,
      ELECTRON_RUN_AS_NODE: "1",
      MEMORY_VAULT_DIR: keepVault ? existingVault.trim() : builtinEnv.MEMORY_VAULT_DIR,
    },
  };
}

function markerFile(options: EnsureBuiltinMemoryEternalOptions): string {
  if (options.markerPath?.trim()) return options.markerPath;
  return join(options.dataDir?.trim() || join(homedir(), ".mengbot"), MEMORY_ETERNAL_STATE_FILE);
}

function writeInstallMarker(file: string, vault: unknown): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const record: Record<string, unknown> = { installed: true, installedAt: new Date().toISOString() };
    if (typeof vault === "string" && vault.trim() !== "") record.vault = vault;
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  } catch {
    // A missing marker only means the next boot re-checks the existing entry; config is never rewritten here.
  }
}

/**
 * Ensures config has a built-in memory-eternal MCP server without hijacking the person's own setup. Returns true when
 * the config was changed. Missing entry + no marker: seed it and record the marker. Existing bundled entry: refresh
 * command/args and move the old shared ~/.dsh default vault to MengBot's own vault, keeping custom vaults and the
 * enabled switch. Existing manual/remote entry: untouched, only the marker is recorded. Marker present + missing
 * entry (removed in settings): nothing is re-installed. No bundled runtime (non-desktop): nothing happens.
 */
export function ensureBuiltinMemoryEternal(options: EnsureBuiltinMemoryEternalOptions): boolean {
  const builtin = builtinMemoryEternalServer(options);
  if (!builtin) return false;
  const current = options.cfg.mcpServers ?? {};
  const existing = current[MEMORY_ETERNAL_SERVER_NAME];
  const marker = markerFile(options);
  const builtinEnv = isRecord(builtin.env) ? builtin.env : {};
  if (existing === undefined) {
    if (existsSync(marker)) return false;
    options.persist({ ...current, [MEMORY_ETERNAL_SERVER_NAME]: builtin });
    writeInstallMarker(marker, builtinEnv.MEMORY_VAULT_DIR);
    return true;
  }
  if (!isBundledMemoryEternalEntry(existing)) {
    const manualEnv = isRecord(existing) && isRecord(existing.env) ? existing.env : undefined;
    if (!existsSync(marker)) writeInstallMarker(marker, manualEnv?.MEMORY_VAULT_DIR);
    return false;
  }
  const next = refreshBundledEntry(existing, builtin);
  const changed = !isDeepStrictEqual(next, existing);
  if (changed) options.persist({ ...current, [MEMORY_ETERNAL_SERVER_NAME]: next });
  if (!existsSync(marker)) writeInstallMarker(marker, isRecord(next.env) ? next.env.MEMORY_VAULT_DIR : undefined);
  return changed;
}
