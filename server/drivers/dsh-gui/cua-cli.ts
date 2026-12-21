// Thin Node wrapper around the repository's bundled cua-driver.exe.
//
// cua-driver is invoked through its CLI (`cua-driver.exe call <tool>`), with the tool arguments as JSON on stdin:
// PowerShell strips quotes from multi-field JSON passed as positional arguments, stdin does not. Its daemon is
// started lazily (`serve --no-overlay`) and only stopped again when this client was the one that started it.
import { execFile, spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { HARNESS_PROCESS_NAME, isHarnessWindowTitle, type WindowSnapshot } from "./snapshot.ts";

export const DSH_GUI_DRIVER_ENV = "MENGBOT_DSH_GUI_CUA_DRIVER";

export interface CuaWindowRecord {
  pid: number;
  window_id: number;
  title: string;
  is_on_screen?: boolean;
  minimized?: boolean;
  z_index?: number | null;
  app_name?: string;
  [key: string]: unknown;
}

export interface CuaClient {
  call<T = unknown>(tool: string, args: Record<string, unknown>): Promise<T>;
  listWindows(): Promise<CuaWindowRecord[]>;
  ensureDaemon?(): Promise<void>;
  dispose?(): Promise<void>;
}

export class CuaCliError extends Error {
  readonly code: string;
  readonly exitCode: number | null;
  readonly detail: string;

  constructor(message: string, code: string, exitCode: number | null = null, detail = "") {
    super(message);
    this.name = "CuaCliError";
    this.code = code;
    this.exitCode = exitCode;
    this.detail = detail;
  }
}

export interface ResolveCuaDriverOptions {
  /** Explicit path from the instance config or a caller (tests). */
  explicit?: string | null;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  cwd?: string;
  moduleDir?: string;
  resourcesPath?: string;
  exists?: (path: string) => boolean;
}

/** Where the bundled cua-driver.exe lives: explicit, env override, packaged resources, then the repo's dist-native. */
export function resolveCuaDriverPath(options: ResolveCuaDriverOptions = {}): string | null {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32") return null;
  const env = options.env ?? process.env;
  const exists = options.exists ?? existsSync;
  const candidates: string[] = [];
  const add = (path: string | null | undefined) => {
    const trimmed = path?.trim();
    if (trimmed && !candidates.includes(trimmed)) candidates.push(trimmed);
  };
  add(options.explicit);
  add(env[DSH_GUI_DRIVER_ENV]);
  add(env.CUA_DRIVER_PATH);
  const resources = options.resourcesPath ?? (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resources) {
    add(join(resources, "cua-driver.exe"));
    add(join(resources, "cua-driver-background.exe"));
  }
  const cwd = options.cwd ?? process.cwd();
  add(join(cwd, "dist-native", "cua-win32-x64", "cua-driver.exe"));
  const moduleDir = options.moduleDir ?? dirname(fileURLToPath(import.meta.url));
  add(join(moduleDir, "..", "..", "..", "dist-native", "cua-win32-x64", "cua-driver.exe"));
  return candidates.find((path) => exists(path)) ?? null;
}

/** cua-driver stdout is UTF-8 with a BOM; tolerate the BOM and any log lines printed before the JSON object. */
export function parseCuaOutput(stdout: string): unknown {
  const text = String(stdout ?? "").replace(/^\uFEFF/, "").trim();
  if (!text) throw new CuaCliError("cua-driver returned no output", "empty_output");
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try { return JSON.parse(text.slice(start, end + 1)); } catch { /* fall through */ }
    }
    throw new CuaCliError(`cua-driver returned non-JSON output: ${text.slice(0, 200)}`, "invalid_output");
  }
}

interface ProcessResult { code: number | null; stdout: string; stderr: string }

type SpawnLike = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

function runProcess(spawnImpl: SpawnLike, command: string, args: string[], input: string | null, timeoutMs: number, env: NodeJS.ProcessEnv): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawnImpl(command, args, { windowsHide: true, env, stdio: ["pipe", "pipe", "pipe"] });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (fn: () => void) => { if (settled) return; settled = true; clearTimeout(timer); fn(); };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* already gone */ }
      finish(() => reject(new CuaCliError(`cua-driver ${args.join(" ")} timed out after ${timeoutMs}ms`, "timeout")));
    }, timeoutMs);
    timer.unref?.();
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr?.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", (error) => finish(() => reject(error)));
    child.on("close", (code) => finish(() => resolve({ code, stdout, stderr })));
    child.stdin?.on("error", () => { /* the process may exit before reading stdin */ });
    if (input !== null) child.stdin?.end(input); else child.stdin?.end();
  });
}

function cleanStderr(stderr: string): string {
  return stderr.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line && !/content-free product telemetry|telemetry disable|telemetry status/i.test(line)).join(" ");
}

export interface CuaCliOptions {
  driverPath: string;
  /** Private daemon endpoint; absent generates one per client so an older installed MengBot's shared driver cannot collide. */
  socketPath?: string;
  env?: NodeJS.ProcessEnv;
  spawnImpl?: SpawnLike;
  callTimeoutMs?: number;
  daemonStartTimeoutMs?: number;
}

export interface CuaCli extends CuaClient {
  ensureDaemon(): Promise<void>;
  listWindows(): Promise<CuaWindowRecord[]>;
  dispose(): Promise<void>;
  readonly startedDaemon: boolean;
}

export function createCuaCli(options: CuaCliOptions): CuaCli {
  const env = options.env ?? process.env;
  const spawnImpl: SpawnLike = options.spawnImpl ?? ((command, args, spawnOptions) => spawn(command, args as string[], spawnOptions));
  const callTimeoutMs = options.callTimeoutMs ?? 30_000;
  const daemonStartTimeoutMs = options.daemonStartTimeoutMs ?? 15_000;
  let ready = false;
  let starting: Promise<void> | null = null;
  let startedDaemon = false;
  const socketPath = options.socketPath ?? `\\\\.\\pipe\\mengbot-dsh-gui-${process.pid}-${randomUUID().replace(/-/g, "").slice(0, 12)}`;

  const rawCall = async (tool: string, args: Record<string, unknown>, timeoutMs = callTimeoutMs): Promise<unknown> => {
    const result = await runProcess(spawnImpl, options.driverPath, ["call", "--socket", socketPath, tool], `${JSON.stringify(args)}\n`, timeoutMs, env);
    const detail = cleanStderr(result.stderr);
    let parsed: unknown;
    try {
      parsed = parseCuaOutput(result.stdout);
    } catch (error) {
      if (/daemon is not running|not running on/i.test(`${detail} ${result.stdout}`)) {
        throw new CuaCliError("cua-driver daemon is not running", "daemon_not_running", result.code, detail);
      }
      const reason = error instanceof Error ? error.message : String(error);
      throw new CuaCliError(`cua-driver ${tool} failed (exit ${result.code ?? "null"}): ${detail || reason}`, "cli_failed", result.code, detail);
    }
    if (result.code !== 0 && (parsed === null || typeof parsed !== "object")) {
      throw new CuaCliError(`cua-driver ${tool} failed (exit ${result.code}): ${detail || "no output"}`, "cli_failed", result.code, detail);
    }
    return parsed;
  };

  const ensureDaemon = async (): Promise<void> => {
    if (ready) return;
    if (starting) return starting;
    starting = (async () => {
      try {
        await rawCall("list_windows", {}, 5_000);
        ready = true;
        return;
      } catch (error) {
        if (!(error instanceof CuaCliError) || error.code !== "daemon_not_running") throw error;
      }
      let child: ChildProcess;
      try {
        // --embedded keeps this automation daemon on its private socket without the
        // global pipe lock an installed older MengBot may already hold.
        child = spawnImpl(options.driverPath, ["serve", "--no-overlay", "--embedded", "--socket", socketPath], { detached: true, stdio: "ignore", windowsHide: true, env });
      } catch (error) {
        throw new CuaCliError(`could not start cua-driver daemon: ${error instanceof Error ? error.message : String(error)}`, "daemon_start_failed");
      }
      child.on("error", () => { /* reported by the readiness poll below */ });
      child.unref();
      startedDaemon = true;
      const deadline = Date.now() + daemonStartTimeoutMs;
      let lastError: unknown;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        try {
          await rawCall("list_windows", {}, 3_000);
          ready = true;
          return;
        } catch (error) {
          lastError = error;
          if (error instanceof CuaCliError && (error.code === "daemon_not_running" || error.code === "timeout" || error.code === "empty_output")) continue;
          throw error;
        }
      }
      throw new CuaCliError(`cua-driver daemon did not become ready within ${daemonStartTimeoutMs}ms: ${lastError instanceof Error ? lastError.message : String(lastError)}`, "daemon_start_failed");
    })().finally(() => { starting = null; });
    return starting;
  };

  const call = async <T = unknown>(tool: string, args: Record<string, unknown>): Promise<T> => {
    await ensureDaemon();
    return await rawCall(tool, args) as T;
  };

  const listWindows = async (): Promise<CuaWindowRecord[]> => {
    const answer = await call<{ windows?: unknown; _legacy_windows?: unknown }>("list_windows", {});
    const rows = Array.isArray(answer?.windows) ? answer.windows : Array.isArray(answer?._legacy_windows) ? answer._legacy_windows : [];
    const out: CuaWindowRecord[] = [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const record = row as Record<string, unknown>;
      const pid = Number(record.pid);
      const windowId = Number(record.window_id);
      const title = typeof record.title === "string" ? record.title : "";
      if (!Number.isFinite(pid) || !Number.isFinite(windowId)) continue;
      out.push({
        pid, window_id: windowId, title,
        is_on_screen: record.is_on_screen !== false,
        minimized: record.minimized === true,
        z_index: typeof record.z_index === "number" ? record.z_index : null,
        app_name: typeof record.app_name === "string" ? record.app_name : "",
      });
    }
    return out;
  };

  const dispose = async (): Promise<void> => {
    ready = false;
    if (!startedDaemon) return;
    startedDaemon = false;
    try { await runProcess(spawnImpl, options.driverPath, ["stop", "--socket", socketPath], null, 5_000, env); } catch { /* best effort */ }
  };

  return { call, listWindows, ensureDaemon, dispose, get startedDaemon() { return startedDaemon; } };
}

/** Image name of a Windows PID (without .exe), or null when the process is gone or cannot be read. */
export function windowsProcessName(pid: number): Promise<string | null> {
  if (process.platform !== "win32") return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile("tasklist.exe", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { windowsHide: true, timeout: 5_000 }, (error, stdout) => {
      if (error) { resolve(null); return; }
      const line = String(stdout).split(/\r?\n/).map((row) => row.trim()).find(Boolean);
      if (!line || /^INFO:/i.test(line)) { resolve(null); return; }
      const quoted = /^"([^"]+)"/.exec(line);
      const raw = quoted ? quoted[1] : line.split(",")[0];
      const name = String(raw ?? "").replace(/^"|"$/g, "").replace(/\.exe$/i, "").trim();
      resolve(name || null);
    });
  });
}

export function isHarnessProcessName(name: unknown): boolean {
  return typeof name === "string" && name.trim().replace(/\.exe$/i, "").toLowerCase() === HARNESS_PROCESS_NAME.toLowerCase();
}

export interface DiscoverHarnessOptions {
  processNameOf?: (pid: number) => Promise<string | null>;
}

/** Find the visible, non-minimized DeepSeek Harness window owned by the DeepSeek Harness process. */
export async function discoverHarnessWindow(client: CuaClient, options: DiscoverHarnessOptions = {}): Promise<CuaWindowRecord> {
  const processNameOf = options.processNameOf ?? windowsProcessName;
  const windows = await client.listWindows();
  const candidates = windows.filter((window) => isHarnessWindowTitle(window.title) && window.is_on_screen !== false && window.minimized !== true);
  const confirmed: CuaWindowRecord[] = [];
  for (const candidate of candidates) {
    let name: string | null = null;
    try { name = await processNameOf(candidate.pid); } catch { name = null; }
    if (!name && candidate.app_name) name = candidate.app_name;
    if (isHarnessProcessName(name)) confirmed.push(candidate);
  }
  if (confirmed.length === 0) {
    const error = new Error("未找到正在运行的 deepseek 桌面端（DeepSeek Harness）窗口；请先打开应用并保持窗口可见。");
    (error as Error & { code?: string }).code = "window_not_found";
    throw error;
  }
  const ranked = confirmed.filter((window) => typeof window.z_index === "number");
  if (ranked.length === confirmed.length) return ranked.reduce((best, window) => (window.z_index! > best.z_index! ? window : best));
  return confirmed[0]!;
}

/** Fetch the current UIA snapshot of one window; throws when the answer is not a snapshot object. */
export async function readWindowSnapshot(client: CuaClient, pid: number, windowId: number, session: string): Promise<WindowSnapshot> {
  // Cua Driver 0.76 returns compact Markdown by default; this reader still
  // needs the structured elements array from the full response.
  const snapshot = await client.call<WindowSnapshot>("get_window_state", {
    pid, window_id: windowId, include_screenshot: false, session, full_output: true,
    // 0.76 enforces a 1 s UIA walk budget by default; the DSH window can exceed
    // it while rendering, returning an empty partial tree. Give the walk room.
    timeout_ms: 8_000,
  });
  if (!snapshot || typeof snapshot !== "object" || !Array.isArray(snapshot.elements)) {
    const error = new Error("cua-driver 返回的窗口快照缺少 elements 数组。");
    (error as Error & { code?: string }).code = "protocol";
    throw error;
  }
  return snapshot;
}
