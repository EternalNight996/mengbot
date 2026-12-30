// Built-in memory UI Agent MCP mount panel: the MengBot host row reflects the app's own MCP config
// (lib/mcp-hosts.js + lib/mcp-mount.js local patch #2 in third_party/memory-eternal/MENGBOT-PATCH.md).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { startMemoryEternal } from "./memory-eternal.mjs";
import { HOSTS } from "../third_party/memory-eternal/lib/mcp-hosts.js";

const runtimeDir = fileURLToPath(new URL("../third_party/memory-eternal", import.meta.url));

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function api(port, path, init = {}) {
  const response = await fetch("http://127.0.0.1:" + port + "/memory-eternal/api" + path, {
    ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
  return { status: response.status, body: await response.json() };
}

test("mengbot host adapter reflects the in-app MCP config and keeps project mode", () => {
  const home = mkdtempSync(join(tmpdir(), "mengbot-host-home-"));
  try {
    const appDir = join(home, ".mengbot");
    mkdirSync(appDir, { recursive: true });
    const config = join(appDir, "config.json");
    const vault = join(appDir, "memory-vault");
    const entry = { command: "C:/MengBot.exe", args: ["C:/MengBot/resources/memory-eternal/bin/dsh-memory.mjs", "mcp"], env: { MEMORY_VAULT_DIR: vault }, enabled: true };
    writeFileSync(config, JSON.stringify({ mcpServers: { "memory-eternal": entry } }));
    const env = { MEMORY_HOST_HOME: home };
    assert.deepEqual(HOSTS.mengbot.detect(env), { installed: true, path: config });
    assert.equal(HOSTS.mengbot.read(env).entry.command, "C:/MengBot.exe");
    assert.match(HOSTS.mengbot.label, /MengBot/);
    // Already mounted in the app config: a write from the panel is a no-op success (never rewrites the file).
    const noopWrite = HOSTS.mengbot.write(entry, env);
    assert.equal(noopWrite.ok, true);
    assert.equal(noopWrite.unchanged, true);
    // Removing it from the memory panel is refused — MengBot's MCP settings own that entry.
    const blockedRemove = HOSTS.mengbot.remove(env);
    assert.equal(blockedRemove.ok, false);
    assert.match(blockedRemove.error, /应用 → MCP servers/);
    assert.deepEqual(JSON.parse(readFileSync(config, "utf8")).mcpServers["memory-eternal"], entry);
    // Disabled in the app config = installed but not mounted.
    writeFileSync(config, JSON.stringify({ mcpServers: { "memory-eternal": { ...entry, enabled: false } } }));
    assert.equal(HOSTS.mengbot.detect(env).installed, true);
    assert.equal(HOSTS.mengbot.read(env).entry, null);
    const disabledWrite = HOSTS.mengbot.write(entry, env);
    assert.equal(disabledWrite.ok, false);
    assert.match(disabledWrite.error, /应用 → MCP servers/);
    // Explicit project mode keeps the upstream project .mcp.json behaviour (readable and writable).
    const project = join(home, "proj");
    mkdirSync(project, { recursive: true });
    const projectEnv = { MEMORY_HOST_HOME: home, MEMORY_HOST_MENGBOT_PROJECT: project };
    assert.deepEqual(HOSTS.mengbot.detect(projectEnv), { installed: true, path: join(project, ".mcp.json") });
    const written = HOSTS.mengbot.write(entry, projectEnv);
    assert.equal(written.ok, true);
    assert.equal(JSON.parse(readFileSync(join(project, ".mcp.json"), "utf8")).mcpServers["memory-eternal"].command, "C:/MengBot.exe");
    assert.equal(HOSTS.mengbot.read(projectEnv).entry.command, "C:/MengBot.exe");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("built-in memory service reports the in-app MCP as mounted and refuses to rewrite MengBot's config", { timeout: 40000 }, async (t) => {
  const port = await freePort();
  const home = mkdtempSync(join(tmpdir(), "mengbot-mem-home-"));
  const appDir = join(home, ".mengbot");
  mkdirSync(appDir, { recursive: true });
  const vault = join(appDir, "memory-vault");
  const configPath = join(appDir, "config.json");
  const entry = { command: process.execPath, args: [join(runtimeDir, "bin", "dsh-memory.mjs"), "mcp"], env: { MEMORY_VAULT_DIR: vault }, enabled: true };
  const original = { mcpServers: { "memory-eternal": entry, other: { command: "x", enabled: true } }, theme: "keep" };
  writeFileSync(configPath, JSON.stringify(original, null, 2));
  const started = await startMemoryEternal({ runtimeDir, port, vaultDir: vault, env: { ...process.env, MEMORY_HOST_HOME: home }, log: () => {} });
  t.after(async () => {
    try { started.stop?.(); } catch {}
    await new Promise((resolve) => setTimeout(resolve, 400));
    try { rmSync(home, { recursive: true, force: true }); } catch {}
  });
  assert.equal(started.status, "started");
  assert.equal(await started.ready, true);

  const status = await api(port, "/mcp/status");
  assert.equal(status.status, 200);
  assert.equal(status.body.mounted, true);
  assert.ok(status.body.mountedIn.includes("mengbot"));
  const host = status.body.hosts.find((item) => item.id === "mengbot");
  assert.equal(host.installed, true);
  assert.equal(host.mounted, true);
  assert.equal(host.path, configPath);
  assert.match(host.label, /MengBot/);
  // Self-test / drift use the mounted app entry; the local target vault is inferred from it.
  assert.equal(status.body.entry.command, entry.command);
  assert.equal(status.body.target && status.body.target.vault, vault);

  // Unmounting from the memory panel is refused; MengBot's config stays byte-for-byte intact.
  const blocked = await api(port, "/mcp/unmount", { method: "POST", body: JSON.stringify({ hosts: "mengbot" }) });
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.ok, false);
  assert.match(blocked.body.hosts[0].error, /MengBot/);
  assert.deepEqual(JSON.parse(readFileSync(configPath, "utf8")), original);
  assert.equal(existsSync(configPath + ".bak-mem"), false);

  // Disabled in MengBot = installed but not mounted (no false green).
  writeFileSync(configPath, JSON.stringify({ ...original, mcpServers: { ...original.mcpServers, "memory-eternal": { ...entry, enabled: false } } }, null, 2));
  const off = await api(port, "/mcp/status");
  const offHost = off.body.hosts.find((item) => item.id === "mengbot");
  assert.equal(offHost.installed, true);
  assert.equal(offHost.mounted, false);
  assert.equal(off.body.mounted, false);
  assert.equal(off.body.entry, null);
});
