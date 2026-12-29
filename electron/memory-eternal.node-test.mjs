// Built-in Memory Eternal runtime: the vendored package serves the web UI/API and the MCP stdio tools without DSH.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkMemoryEternalHealth, memoryEternalPort, memoryEternalVaultDir, startMemoryEternal } from "./memory-eternal.mjs";

const runtimeDir = fileURLToPath(new URL("../third_party/memory-eternal", import.meta.url));

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("environment defaults and missing runtime are handled honestly", async () => {
  assert.equal(memoryEternalPort({}), 18799);
  assert.equal(memoryEternalPort({ MB_MEMORY_ETERNAL_PORT: "8123" }), 8123);
  assert.equal(memoryEternalVaultDir({ MB_MEMORY_ETERNAL_VAULT: "D:/custom-vault" }), "D:/custom-vault");
  assert.match(memoryEternalVaultDir({}).replace(/\\/g, "/"), /\/\.mengbot\/memory-vault$/);
  const missing = await startMemoryEternal({ runtimeDir: join(tmpdir(), "no-such-memory-eternal-runtime"), port: await freePort(), vaultDir: join(tmpdir(), "unused-vault"), log: () => {} });
  assert.equal(missing.status, "missing");
});

test("bundled runtime starts the web/API service, becomes healthy, and is reused when already running", { timeout: 40000 }, async (t) => {
  const port = await freePort();
  const vault = mkdtempSync(join(tmpdir(), "mengbot-mem-vault-"));
  const logs = [];
  const started = await startMemoryEternal({ runtimeDir, port, vaultDir: vault, log: (line) => logs.push(line) });
  t.after(async () => { try { started.stop?.(); } catch {} await new Promise((resolve) => setTimeout(resolve, 400)); try { rmSync(vault, { recursive: true, force: true }); } catch {} });
  assert.equal(started.status, "started", logs.join("\n"));
  assert.equal(await started.ready, true, logs.join("\n"));
  assert.equal(await checkMemoryEternalHealth(port), true);
  const headers = await new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path: "/" }, (res) => { res.resume(); res.on("end", () => resolve(res.headers)); });
    req.on("error", reject); req.end();
  });
  const csp = String(headers["content-security-policy"] ?? "");
  assert.ok(csp.includes("frame-ancestors 'self' dsh-app: http://127.0.0.1:* http://localhost:*"), csp);
  const again = await startMemoryEternal({ runtimeDir, port, vaultDir: vault, log: () => {} });
  assert.equal(again.status, "reused");
});

test("bundled MCP entry answers tools/list with the five memory tools", { timeout: 30000 }, async (t) => {
  const vault = mkdtempSync(join(tmpdir(), "mengbot-mem-mcp-"));
  const child = spawn(process.execPath, [join(runtimeDir, "bin", "dsh-memory.mjs"), "mcp"], { env: { ...process.env, MEMORY_VAULT_DIR: vault }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  t.after(() => { try { child.kill(); } catch {} try { rmSync(vault, { recursive: true, force: true }); } catch {} });
  const tools = await new Promise((resolve, reject) => {
    let buffer = ""; const timer = setTimeout(() => reject(new Error("MCP tools/list timed out")), 15000);
    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1);
        if (!line) continue;
        let message; try { message = JSON.parse(line); } catch { continue; }
        if (message.id === 1) {
          child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
          child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
        } else if (message.id === 2) { clearTimeout(timer); resolve((message.result?.tools ?? []).map((tool) => tool.name)); }
      }
    });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "mengbot-test", version: "0" } } }) + "\n");
  });
  assert.deepEqual(tools, ["memory_recall", "memory_capture", "memory_stats", "memory_audit_list", "memory_revise"]);
});
