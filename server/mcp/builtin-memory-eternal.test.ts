import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bundledMemoryEternalRuntime, builtinMemoryEternalServer, ensureBuiltinMemoryEternal, memoryEternalVaultDir, MEMORY_ETERNAL_SERVER_NAME,
} from "./builtin-memory-eternal.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function resources(): string {
  const root = mkdtempSync(join(tmpdir(), "mb-mem-res-")); dirs.push(root);
  mkdirSync(join(root, "memory-eternal", "bin"), { recursive: true });
  mkdirSync(join(root, "memory-eternal", "lib"), { recursive: true });
  writeFileSync(join(root, "memory-eternal", "bin", "dsh-memory.mjs"), "// mcp\n");
  writeFileSync(join(root, "memory-eternal", "lib", "web.js"), "// web\n");
  return root;
}

describe("built-in memory-eternal MCP server", () => {
  it("builds the bundled stdio entry with Electron as Node and the shared vault", () => {
    const root = resources();
    const entry = builtinMemoryEternalServer({ resourcesPath: root, execPath: "C:/MengBot/MengBot.exe", env: { MB_MEMORY_ETERNAL_VAULT: "D:/shared-vault" } });
    expect(entry).toEqual({
      command: "C:/MengBot/MengBot.exe",
      args: [join(root, "memory-eternal", "bin", "dsh-memory.mjs"), "mcp"],
      env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: "D:/shared-vault" }, enabled: true,
    });
    expect(memoryEternalVaultDir({})).toBe(join(process.env.USERPROFILE ?? process.env.HOME ?? "", ".dsh", "memory-vault"));
    expect(bundledMemoryEternalRuntime(undefined)).toBeUndefined();
    expect(bundledMemoryEternalRuntime(root)).toBe(join(root, "memory-eternal"));
  });

  it("seeds memory-eternal into config when absent, leaving other servers alone", () => {
    const root = resources(); const persist = vi.fn();
    const cfg = { mcpServers: { jianying: { command: "npx", args: ["-y", "@capcut/jianying-mcp@0.8.120"], enabled: true } } };
    expect(ensureBuiltinMemoryEternal({ cfg, persist, resourcesPath: root, execPath: "/app/MengBot", env: {} })).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
    const next = persist.mock.calls[0]![0] as Record<string, unknown>;
    expect(next.jianying).toEqual(cfg.mcpServers.jianying);
    expect(next[MEMORY_ETERNAL_SERVER_NAME]).toMatchObject({ command: "/app/MengBot", args: [join(root, "memory-eternal", "bin", "dsh-memory.mjs"), "mcp"], enabled: true });
  });

  it("migrates a manual DSH-profile entry to the bundled runtime and keeps the person's vault and disabled switch", () => {
    const root = resources(); const persist = vi.fn();
    const cfg = { mcpServers: { 'memory-eternal': { command: 'C:/node/node.exe', args: ['C:/Users/x/.dsh/profiles/desktop/node_modules/@mengbot/mem/bin/dsh-memory.mjs', 'mcp'], env: { MEMORY_VAULT_DIR: 'E:/my-vault' }, enabled: false } } };
    expect(ensureBuiltinMemoryEternal({ cfg, persist, resourcesPath: root, execPath: "/app/MengBot", env: {} })).toBe(true);
    const next = persist.mock.calls[0]![0] as Record<string, any>;
    expect(next['memory-eternal']).toMatchObject({ command: "/app/MengBot", args: [join(root, "memory-eternal", "bin", "dsh-memory.mjs"), "mcp"], enabled: false, env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: "E:/my-vault" } });
  });

  it("migrates the documented npx entry too", () => {
    const root = resources(); const persist = vi.fn();
    const cfg = { mcpServers: { 'memory-eternal': { command: 'npx', args: ['-y', '-p', '@mengbot/mem', 'dsh-memory', 'mcp'], enabled: true } } };
    expect(ensureBuiltinMemoryEternal({ cfg, persist, resourcesPath: root, execPath: "/app/MengBot", env: {} })).toBe(true);
    const next = persist.mock.calls[0]![0] as Record<string, any>;
    expect(next['memory-eternal'].command).toBe("/app/MengBot");
    expect(next['memory-eternal'].enabled).toBe(true);
  });

  it("leaves remote or unrelated entries untouched and does nothing without the bundled runtime", () => {
    const root = resources(); const persist = vi.fn();
    const remote = { url: "https://mem.example/memory-eternal/api/mcp", type: "http", enabled: true };
    expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: { 'memory-eternal': { ...remote } } }, persist, resourcesPath: root, execPath: "/app/MengBot", env: {} })).toBe(false);
    const unrelated = { command: "npx", args: ["-y", "other-memory", "mcp"], enabled: true };
    expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: { 'memory-eternal': { ...unrelated } } }, persist, resourcesPath: root, execPath: "/app/MengBot", env: {} })).toBe(false);
    expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: {} }, persist, resourcesPath: undefined, execPath: "/app/MengBot", env: {} })).toBe(false);
    expect(persist).not.toHaveBeenCalled();
  });
});
