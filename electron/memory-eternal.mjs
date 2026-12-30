// Built-in Memory Eternal sidecar: starts the bundled memory web/API service on MengBot's own loopback port so the
// Memory Eternal workbench page works out of the box. It never reuses another host's instance (DSH / Chatbot use 7999).
import { spawn as spawnChild } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { get } from "node:http";
import { connect } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const MEMORY_ETERNAL_PORT = 18799;
export const MEMORY_ETERNAL_HEALTH_PATH = "/memory-eternal/api/health";

export function memoryEternalPort(env = process.env) {
  const value = Number(env.MB_MEMORY_ETERNAL_PORT);
  return Number.isInteger(value) && value > 0 && value < 65536 ? value : MEMORY_ETERNAL_PORT;
}

/** MengBot's own vault by default, so DSH and other hosts' knowledge cards are never read or modified. */
export function memoryEternalVaultDir(env = process.env) {
  const custom = env.MB_MEMORY_ETERNAL_VAULT?.trim();
  return custom ? custom : join(homedir(), ".mengbot", "memory-vault");
}

/** True only when the port answers as a healthy memory-eternal service, never for a random web server. */
export function checkMemoryEternalHealth(port = MEMORY_ETERNAL_PORT, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; resolve(value); } };
    const req = get({ host: "127.0.0.1", port, path: MEMORY_ETERNAL_HEALTH_PATH, timeout: timeoutMs, headers: { accept: "application/json" } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { if (body.length < 65536) body += chunk; });
      res.on("end", () => {
        if (res.statusCode !== 200) return done(false);
        try { const data = JSON.parse(body); done(Boolean(data && data.ok === true && typeof data.version === "string")); }
        catch { done(false); }
      });
    });
    req.on("timeout", () => { req.destroy(); done(false); });
    req.on("error", () => done(false));
  });
}

function portAccepting(port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; socket.destroy(); resolve(value); } };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/**
 * Starts lib/web.js from resources/memory-eternal with Electron's own Node runtime. Never blocks on readiness;
 * callers may await `ready` (true once /memory-eternal/api/health reports ok). Returns status:
 * missing (no bundled runtime), reused (healthy service already on the port), port-busy (another program),
 * started (handle with stop/ready), or failed.
 */
export async function startMemoryEternal(options = {}) {
  const env = options.env ?? process.env;
  const port = options.port ?? memoryEternalPort(env);
  const vault = options.vaultDir ?? memoryEternalVaultDir(env);
  const runtimeDir = options.runtimeDir ?? (options.resourcesPath ? join(options.resourcesPath, "memory-eternal") : undefined);
  const log = options.log ?? (() => {});
  if (!runtimeDir || !existsSync(join(runtimeDir, "lib", "web.js")) || !existsSync(join(runtimeDir, "bin", "dsh-memory.mjs"))) {
    return { status: "missing", port, vault };
  }
  if (await checkMemoryEternalHealth(port)) {
    log(`memory-eternal: reusing healthy service on 127.0.0.1:${port}`);
    return { status: "reused", port, vault };
  }
  if (await portAccepting(port)) {
    log(`memory-eternal: port ${port} is held by another service; not starting`);
    return { status: "port-busy", port, vault };
  }
  const logs = join(vault, "logs");
  try { mkdirSync(logs, { recursive: true }); }
  catch (error) { log(`memory-eternal: cannot create vault folder: ${error?.message ?? error}`); return { status: "failed", port, vault }; }
  let outFd;
  let errFd;
  try {
    outFd = openSync(join(logs, "web-out.log"), "a");
    errFd = openSync(join(logs, "web-err.log"), "a");
  } catch (error) {
    try { if (outFd !== undefined) closeSync(outFd); } catch {}
    try { if (errFd !== undefined) closeSync(errFd); } catch {}
    log(`memory-eternal: cannot open logs: ${error?.message ?? error}`);
    return { status: "failed", port, vault };
  }
  const spawn = options.spawnImpl ?? spawnChild;
  const child = spawn(options.execPath ?? process.execPath, [join(runtimeDir, "lib", "web.js"), "--port", String(port), "--vault", vault], {
    cwd: runtimeDir,
    env: { ...env, ELECTRON_RUN_AS_NODE: "1", MEMORY_DB_FILE: "memory-eternal.db", DSH_HOME: dirname(vault) },
    windowsHide: true,
    stdio: ["ignore", outFd, errFd],
  });
  try { closeSync(outFd); } catch {}
  try { closeSync(errFd); } catch {}
  let stopped = false;
  child.once("exit", (code, signal) => { if (!stopped) log(`memory-eternal: service exited (${code ?? signal ?? "unknown"})`); });
  child.once("error", (error) => log(`memory-eternal: service failed: ${error?.message ?? error}`));
  log(`memory-eternal: starting bundled service pid=${child.pid ?? "?"} port=${port} vault=${vault}`);
  const ready = (async () => {
    for (let i = 0; i < 40; i += 1) {
      if (await checkMemoryEternalHealth(port)) return true;
      if (child.exitCode !== null && child.exitCode !== undefined) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return false;
  })();
  return {
    status: "started", port, vault, child, ready,
    stop() { stopped = true; try { child.kill(); } catch {} },
  };
}
