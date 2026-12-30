// Auto-capture MengBot bot conversations into the bundled memory-eternal vault.
//
// The DSH plugin (@mengbot/mem) captures at DSH session end; MengBot talks to the same memory-eternal
// through MCP + its web/API service but has no DSH session hook, so nothing was ever captured automatically.
// This worker closes that gap: on a finished 1:1 owner<->bot turn it builds the last exchange and runs the
// vendored runtime's own standalone capture pipeline (lib/capture-run.js), the same one used by its CLI and
// hooks. It respects memory-eternal-config.json (enabled/autoCapture/captureMinChars/captureCooldownMs/
// maxCardsPerDay/distillEnabled/auditMode) and never touches DSH's config or vault.
//
// Cost: without MEMORY_LLM_* (or OPENAI_BASE_URL + MEMORY_LLM_MODEL) the runtime writes a raw card with zero
// LLM calls; only when the person configures a capture LLM does it distill. distillEnabled:false forces raw.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { bundledMemoryEternalRuntime, memoryEternalVaultDir } from "../mcp/builtin-memory-eternal.ts";

export interface MemoryEternalCaptureConfig {
  enabled?: boolean;
  autoCapture?: boolean;
  captureMinChars?: number;
  captureCooldownMs?: number;
  maxCardsPerDay?: number;
  distillEnabled?: boolean;
  auditMode?: "all" | "none";
  [key: string]: unknown;
}

export interface StandaloneCaptureResult {
  ok: boolean;
  action?: string;
  path?: string;
  reason?: string;
  degraded?: boolean;
}

export type StandaloneCapture = (
  vaultRoot: string,
  text: string,
  options: { source?: string; env?: NodeJS.ProcessEnv; minChars?: number; llm?: unknown },
) => Promise<StandaloneCaptureResult>;

export interface MemoryEternalCaptureDeps {
  vaultDir?: string;
  configPath?: string;
  runtimeDir?: string;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  /** Injected for tests; defaults to the bundled runtime's lib/capture-run.js. */
  capture?: StandaloneCapture;
  log?: (line: string) => void;
}

/** The runtime reads its shared config from DSH_HOME; the built-in sidecar uses dirname(vault). */
export function memoryEternalCaptureConfigPath(vaultDir: string): string {
  return join(dirname(vaultDir), "memory-eternal-config.json");
}

export function readMemoryEternalCaptureConfig(configPath: string): MemoryEternalCaptureConfig {
  try {
    const parsed: unknown = JSON.parse(readFileSync(configPath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as MemoryEternalCaptureConfig : {};
  } catch { return {}; }
}

function numberOr(value: unknown, fallback: number, min: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(min, parsed) : fallback;
}

/** The last exchange in the same 用户/助手 shape memory-eternal's own capture pipeline cleans and titles. */
export function formatCaptureText(botName: string, person: string, reply: string): string {
  const who = botName.trim() || "助手";
  return `用户：${person.trim()}\n助手（${who}）：${reply.trim()}`;
}

export function createMemoryEternalCapture(deps: MemoryEternalCaptureDeps = {}) {
  const env = deps.env ?? process.env;
  const vaultDir = deps.vaultDir ?? memoryEternalVaultDir(env);
  const configPath = deps.configPath ?? memoryEternalCaptureConfigPath(vaultDir);
  const runtimeDir = deps.runtimeDir ?? bundledMemoryEternalRuntime(env.MB_RESOURCES_PATH);
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((line: string) => console.warn(line));
  const runtimeEnv: NodeJS.ProcessEnv = { ...env, DSH_HOME: dirname(vaultDir) };
  const MAX_TEXT_CHARS = 16000;

  let captureImpl: StandaloneCapture | undefined = deps.capture;
  let appendLogImpl: ((entry: Record<string, unknown>, env?: NodeJS.ProcessEnv) => Promise<void>) | undefined;
  let runtimeLoading: Promise<void> | null = null;
  const loadRuntime = async (): Promise<void> => {
    if (appendLogImpl && (captureImpl || deps.capture)) return;
    if (!runtimeDir) return;
    if (!runtimeLoading) {
      runtimeLoading = (async () => {
        const captureMod = await import(pathToFileURL(join(runtimeDir, "lib", "capture-run.js")).href) as { runStandaloneCapture?: StandaloneCapture };
        if (!deps.capture && typeof captureMod.runStandaloneCapture === "function") captureImpl = captureMod.runStandaloneCapture;
        try {
          const logMod = await import(pathToFileURL(join(runtimeDir, "lib", "capture-log.js")).href) as {
            appendCaptureLog?: (entry: Record<string, unknown>, env?: NodeJS.ProcessEnv) => Promise<void>;
          };
          if (typeof logMod.appendCaptureLog === "function") appendLogImpl = logMod.appendCaptureLog;
        } catch { /* capture log is optional */ }
      })().catch((error) => { log(`memory-eternal auto-capture: runtime unavailable: ${error instanceof Error ? error.message : String(error)}`); });
    }
    await runtimeLoading;
  };
  const appendLog = async (entry: Record<string, unknown>): Promise<void> => {
    try { await loadRuntime(); await appendLogImpl?.(entry, runtimeEnv); } catch { /* logging must never break capture */ }
  };

  const lastCaptureAt = new Map<string, number>();
  const writeStamps: number[] = [];
  let queue: Promise<void> = Promise.resolve();

  /** Queue one finished exchange for capture; runs sequentially so vault writes never race. */
  const queueCapture = (threadId: string, botName: string, text: string): void => {
    queue = queue.then(async () => {
      const cfg = readMemoryEternalCaptureConfig(configPath);
      if (cfg.enabled === false || cfg.autoCapture === false) return;
      const raw = String(text || "");
      const minChars = numberOr(cfg.captureMinChars, 120, 1);
      if (raw.length < minChars) {
        await appendLog({ time: now(), sessionId: threadId, action: "skip", bot: botName, reason: `text too short (${raw.length} < ${minChars})` });
        return;
      }
      const cooldown = numberOr(cfg.captureCooldownMs, 60000, 0);
      const at = now();
      const last = lastCaptureAt.get(threadId) ?? 0;
      if (cooldown > 0 && last > 0 && at - last < cooldown) {
        await appendLog({ time: at, sessionId: threadId, action: "skip", bot: botName, reason: `cooldown (${Math.round((at - last) / 1000)}s < ${Math.round(cooldown / 1000)}s)` });
        return;
      }
      const dayStart = at - 86_400_000;
      while (writeStamps.length > 0 && writeStamps[0]! < dayStart) writeStamps.shift();
      const maxCards = numberOr(cfg.maxCardsPerDay, 1000, 0);
      if (writeStamps.length >= maxCards) {
        await appendLog({ time: at, sessionId: threadId, action: "skip", bot: botName, reason: `daily quota reached (${writeStamps.length}/${maxCards})` });
        return;
      }
      lastCaptureAt.set(threadId, at);
      try {
        await loadRuntime();
        if (!captureImpl) {
          await appendLog({ time: at, sessionId: threadId, action: "skip", bot: botName, reason: "bundled memory runtime not found" });
          return;
        }
        const input = raw.length > MAX_TEXT_CHARS ? raw.slice(-MAX_TEXT_CHARS) : raw;
        const result = await captureImpl(vaultDir, input, {
          source: "mengbot",
          env: runtimeEnv,
          minChars,
          // false (not null) bypasses createLlmFromEnv inside runStandaloneCapture: raw card, no LLM cost.
          ...(cfg.distillEnabled === false ? { llm: false } : {}),
        });
        if (result && result.ok) {
          if (result.action === "created" || result.action === "appended") writeStamps.push(now());
          await appendLog({ time: now(), sessionId: threadId, action: result.action || "created", bot: botName, ...(result.path ? { path: result.path } : {}), degraded: Boolean(result.degraded), ...(result.degraded ? { reason: "raw card (no capture LLM or distillation disabled)" } : {}) });
        } else {
          await appendLog({ time: now(), sessionId: threadId, action: "skip", bot: botName, reason: result?.reason || "capture skipped" });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(`memory-eternal auto-capture failed: ${message}`);
        await appendLog({ time: now(), sessionId: threadId, action: "fail", bot: botName, reason: message.slice(0, 300) });
      }
    }).catch(() => { /* keep the queue alive */ });
  };

  return { queueCapture, flush: (): Promise<void> => queue };
}
