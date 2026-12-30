import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { framingOf } from "../web-panel-framing.ts";
import {
  bundledMemoryEternalRuntime, builtinMemoryEternalServer, ensureBuiltinMemoryEternal, memoryEternalVaultDir, MEMORY_ETERNAL_SERVER_NAME,
  MEMORY_ETERNAL_STATE_FILE,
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
function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "mb-mem-data-")); dirs.push(dir); return dir;
}
const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
const ownVault = join(home, ".mengbot", "memory-vault");
const legacyVault = join(home, ".dsh", "memory-vault");
const bundledEntry = (root: string, execPath = "/app/MengBot") => ({
  command: execPath,
  args: [join(root, "memory-eternal", "bin", "dsh-memory.mjs"), "mcp"],
  env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: ownVault },
  enabled: true,
});

describe("built-in memory-eternal MCP server", () => {
  it("builds the bundled stdio entry with Electron as Node and MengBot's own vault by default", () => {
    const root = resources();
    expect(builtinMemoryEternalServer({ resourcesPath: root, execPath: "C:/MengBot/MengBot.exe", env: {} })).toEqual({
      command: "C:/MengBot/MengBot.exe",
      args: [join(root, "memory-eternal", "bin", "dsh-memory.mjs"), "mcp"],
      env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: ownVault }, enabled: true,
    });
    expect(memoryEternalVaultDir({})).toBe(join(home, ".mengbot", "memory-vault"));
    expect(memoryEternalVaultDir({ MB_MEMORY_ETERNAL_VAULT: "D:/shared-vault" })).toBe("D:/shared-vault");
    expect(builtinMemoryEternalServer({ resourcesPath: root, execPath: "C:/MengBot/MengBot.exe", env: { MB_MEMORY_ETERNAL_VAULT: "D:/shared-vault" } }))
      .toMatchObject({ env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: "D:/shared-vault" } });
    expect(bundledMemoryEternalRuntime(undefined)).toBeUndefined();
    expect(bundledMemoryEternalRuntime(root)).toBe(join(root, "memory-eternal"));
  });

  it("seeds memory-eternal on first run, writes the install marker, and leaves other servers alone", () => {
    const root = resources(); const dir = dataDir(); const persist = vi.fn();
    const cfg = { mcpServers: { jianying: { command: "npx", args: ["-y", "@capcut/jianying-mcp@0.8.120"], enabled: true } } };
    expect(ensureBuiltinMemoryEternal({ cfg, persist, resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: dir })).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
    const next = persist.mock.calls[0]![0] as Record<string, any>;
    expect(next.jianying).toEqual(cfg.mcpServers.jianying);
    expect(next[MEMORY_ETERNAL_SERVER_NAME]).toEqual(bundledEntry(root));
    const marker = join(dir, MEMORY_ETERNAL_STATE_FILE);
    expect(existsSync(marker)).toBe(true);
    expect(JSON.parse(readFileSync(marker, "utf8"))).toMatchObject({ installed: true, vault: ownVault });
    // Second boot with the seeded entry in place: nothing to persist.
    expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: next }, persist, resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: dir })).toBe(false);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("never re-installs after the person removes the entry from the MCP settings", () => {
    const root = resources(); const dir = dataDir(); const persist = vi.fn();
    const opts = { resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: dir, persist };
    expect(ensureBuiltinMemoryEternal({ ...opts, cfg: { mcpServers: {} } })).toBe(true);
    // Removed in settings: config has no memory-eternal, but the marker remembers the install.
    expect(ensureBuiltinMemoryEternal({ ...opts, cfg: { mcpServers: { other: { command: "x", enabled: true } } } })).toBe(false);
    expect(persist).toHaveBeenCalledTimes(1);
    // A marker created by an earlier launch (e.g. the bundled entry was already present) blocks seeding too.
    const otherDir = dataDir(); writeFileSync(join(otherDir, MEMORY_ETERNAL_STATE_FILE), "{\"installed\":true}\n");
    const persist2 = vi.fn();
    expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: {} }, persist: persist2, resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: otherDir })).toBe(false);
    expect(persist2).not.toHaveBeenCalled();
  });

  it("leaves manual DSH-profile, npx, remote and unrelated entries untouched and records the marker", () => {
    const root = resources();
    const manual = [
      { 'memory-eternal': { command: 'C:/node/node.exe', args: ['C:/Users/x/.dsh/profiles/desktop/node_modules/@mengbot/mem/bin/dsh-memory.mjs', 'mcp'], env: { MEMORY_VAULT_DIR: 'E:/my-vault' }, enabled: false } },
      { 'memory-eternal': { command: 'npx', args: ['-y', '-p', '@mengbot/mem', 'dsh-memory', 'mcp'], enabled: true } },
      { 'memory-eternal': { url: "https://mem.example/memory-eternal/api/mcp", type: "http", enabled: true } },
      { 'memory-eternal': { command: "npx", args: ["-y", "other-memory", "mcp"], enabled: true } },
    ];
    for (const servers of manual) {
      const dir = dataDir(); const persist = vi.fn();
      const cfg = { mcpServers: { ...servers } };
      expect(ensureBuiltinMemoryEternal({ cfg, persist, resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: dir })).toBe(false);
      expect(persist).not.toHaveBeenCalled();
      expect(existsSync(join(dir, MEMORY_ETERNAL_STATE_FILE))).toBe(true);
      // If the person later deletes that manual entry, it is not silently replaced by the bundled one.
      expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: {} }, persist, resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: dir })).toBe(false);
      expect(persist).not.toHaveBeenCalled();
    }
  });

  it("normalizes the bundled entry written by 0.1.101 to the current runtime and MengBot's own vault", () => {
    const root = resources(); const dir = dataDir(); const persist = vi.fn();
    const legacy = {
      command: "C:/Old/MengBot.exe",
      args: ["C:\\Program Files\\MengBot\\resources\\memory-eternal\\bin\\dsh-memory.mjs", "mcp"],
      env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: legacyVault, EXTRA_FLAG: "keep" },
      enabled: false,
    };
    const cfg = { mcpServers: { 'memory-eternal': legacy } };
    expect(ensureBuiltinMemoryEternal({ cfg, persist, resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: dir })).toBe(true);
    const next = persist.mock.calls[0]![0] as Record<string, any>;
    expect(next['memory-eternal']).toMatchObject({
      command: "/app/MengBot",
      args: [join(root, "memory-eternal", "bin", "dsh-memory.mjs"), "mcp"],
      enabled: false,
      env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: ownVault, EXTRA_FLAG: "keep" },
    });
    expect(existsSync(join(dir, MEMORY_ETERNAL_STATE_FILE))).toBe(true);
    // DSH's vault itself is untouched by this normalization.
    expect(next['memory-eternal'].env.MEMORY_VAULT_DIR).not.toBe(legacyVault);
    // Already normalized: a later boot does not write again.
    expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: next }, persist, resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: dir })).toBe(false);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("keeps a custom vault and enabled switch on bundled entries and does nothing without the bundled runtime", () => {
    const root = resources(); const dir = dataDir(); const persist = vi.fn();
    const custom = {
      command: "C:/Old/MengBot.exe",
      args: ["C:\\Resources\\memory-eternal\\bin\\dsh-memory.mjs", "mcp"],
      env: { ELECTRON_RUN_AS_NODE: "1", MEMORY_VAULT_DIR: "E:/my-vault" },
      enabled: true,
    };
    expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: { 'memory-eternal': custom } }, persist, resourcesPath: root, execPath: "/app/MengBot", env: {}, dataDir: dir })).toBe(true);
    const next = persist.mock.calls[0]![0] as Record<string, any>;
    expect(next['memory-eternal']).toMatchObject({ command: "/app/MengBot", enabled: true, env: { MEMORY_VAULT_DIR: "E:/my-vault" } });
    const bare = dataDir(); const persist2 = vi.fn();
    expect(ensureBuiltinMemoryEternal({ cfg: { mcpServers: {} }, persist: persist2, resourcesPath: undefined, execPath: "/app/MengBot", env: {}, dataDir: bare })).toBe(false);
    expect(persist2).not.toHaveBeenCalled();
    expect(existsSync(join(bare, MEMORY_ETERNAL_STATE_FILE))).toBe(false);
  });

  it("vendored runtime allows the MengBot loopback frame and still refuses remote origins", () => {
    const source = readFileSync(new URL("../../third_party/memory-eternal/lib/api.js", import.meta.url), "utf8");
    const line = source.split(/\r?\n/).find((entry) => entry.includes('"frame-ancestors'));
    const directive = line?.match(/"([^"]+)"/)?.[1];
    expect(directive).toBe("frame-ancestors 'self' dsh-app: http://127.0.0.1:* http://localhost:*");
    const headers = { "content-security-policy": `default-src 'self'; ${directive}; base-uri 'none'` };
    expect(framingOf(headers, "http://127.0.0.1:18799/", "http://127.0.0.1:8799")).toBe("allowed");
    expect(framingOf(headers, "http://127.0.0.1:18799/", "http://localhost:5173")).toBe("allowed");
    expect(framingOf(headers, "http://127.0.0.1:18799/", "https://evil.example")).toBe("blocked");
  });
});
