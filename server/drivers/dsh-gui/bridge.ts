// Direct transport into the DeepSeek Harness Host through the token-protected loopback plugin.
// The plugin creates a fresh workspace/session in the same GUI instance, so the native window shows the live turn
// while MengBot avoids screenshots, UIA, invented keystrokes and native dialogs entirely.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { GuiTurnError } from "./run-turn.ts";

export const DSH_BRIDGE_FILE_ENV = "MENGBOT_DSH_BRIDGE_FILE";
export interface DshBridgeDiscovery { url: string; token: string; pid?: number; v?: number }
export interface BridgeUsage { inputTokens?: number; outputTokens?: number; totalTokens?: number }
export interface BridgeTurnResult { text: string; sessionId: string; workspaceId: string; workspacePath: string; usage: BridgeUsage | null; elapsedMs: number }

export function defaultBridgeFile(env: Record<string, string | undefined> = process.env): string {
  return env[DSH_BRIDGE_FILE_ENV]?.trim() || join(homedir(), ".dsh", "mengbot-bridge", "bridge.json");
}

export async function readBridgeDiscovery(file = defaultBridgeFile()): Promise<DshBridgeDiscovery | null> {
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as Partial<DshBridgeDiscovery>;
    if (typeof raw.url !== "string" || typeof raw.token !== "string" || raw.token.length < 16) return null;
    const url = new URL(raw.url);
    if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return null;
    return { url: url.origin, token: raw.token, ...(typeof raw.pid === "number" ? { pid: raw.pid } : {}), ...(typeof raw.v === "number" ? { v: raw.v } : {}) };
  } catch {
    return null;
  }
}

export async function bridgeAvailable(file = defaultBridgeFile(), fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const found = await readBridgeDiscovery(file);
  if (!found) return false;
  try {
    const response = await fetchImpl(found.url + "/v1/health", { signal: AbortSignal.timeout(1500) });
    if (!response.ok) return false;
    const health = await response.json() as { ok?: unknown; name?: unknown };
    return health.ok === true && health.name === "mengbot-bridge";
  } catch {
    return false;
  }
}

interface BridgeRecord { type?: string; event?: { type?: string; data?: { message?: { content?: Array<{ type?: string; text?: string }> }; usage?: BridgeUsage } } }
interface WaitValue { reason?: string; output?: { records?: BridgeRecord[] } }

/** Extract the newest non-empty assistant text answer and its provider usage from a wait result. */
export function bridgeAnswer(value: WaitValue): { text: string; usage: BridgeUsage | null } | null {
  for (const record of value.output?.records ?? []) {
    if (record.type !== "event" || record.event?.type !== "assistant/message") continue;
    const parts = record.event.data?.message?.content ?? [];
    const text = parts.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text).join("\n").trim();
    if (text) return { text, usage: record.event.data?.usage ?? null };
  }
  return null;
}

export interface BridgeTurnOptions {
  prompt: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  bridgeFile?: string;
  pollMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

/** Run one turn through the injected DSH Host plugin. Returns null only when no live bridge exists. */
export async function runBridgeTurn(options: BridgeTurnOptions): Promise<BridgeTurnResult | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const found = await readBridgeDiscovery(options.bridgeFile);
  if (!found || !(await bridgeAvailable(options.bridgeFile, fetchImpl))) return null;
  const now = options.now ?? Date.now;
  const started = now();
  const timeoutMs = options.timeoutMs ?? 180_000;
  const deadline = started + timeoutMs;
  const pollMs = Math.max(50, Math.min(options.pollMs ?? 400, 2_000));
  const sleep = options.sleep ?? ((ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new GuiTurnError("aborted", "deepseek 桌面端 回合已停止等待。"));
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, ms);
    const abort = () => { clearTimeout(timer); reject(new GuiTurnError("aborted", "deepseek 桌面端 回合已停止等待。")); };
    signal?.addEventListener("abort", abort, { once: true });
  }));
  const auth = { authorization: "Bearer " + found.token };
  const call = async (path: string, init: RequestInit = {}, timeout = 15_000): Promise<Response> => {
    const signals: AbortSignal[] = [AbortSignal.timeout(timeout)];
    if (options.signal) signals.push(options.signal);
    try {
      return await fetchImpl(found.url + path, { ...init, headers: { ...auth, ...(init.headers ?? {}) }, signal: AbortSignal.any(signals) });
    } catch (error) {
      if (options.signal?.aborted) throw new GuiTurnError("aborted", "deepseek 桌面端 回合已停止等待。");
      throw new GuiTurnError("driver_error", "DSH 桥接插件请求失败：" + (error instanceof Error ? error.message : String(error)), { stage: "bridge" });
    }
  };
  const prompt = String(options.prompt ?? "").trim();
  if (!prompt) throw new GuiTurnError("empty_prompt", "没有可发送给 deepseek 桌面端 的文本内容。");
  const submitted = await call("/v1/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, title: prompt.replace(/\s+/g, " ").slice(0, 36) }) }, 25_000);
  const created = await submitted.json().catch(() => ({})) as { ok?: boolean; error?: string; task?: { sessionId?: string; workspaceId?: string; workspacePath?: string } };
  if (!submitted.ok || created.ok !== true || !created.task?.sessionId) throw new GuiTurnError("driver_error", "DSH 桥接插件未接受任务：" + (created.error ?? "HTTP " + submitted.status), { stage: "bridge" });
  const task = created.task as { sessionId: string; workspaceId: string; workspacePath: string };
  let lastReason: string | undefined;
  for (;;) {
    if (options.signal?.aborted) {
      try { await call("/v1/tasks/" + encodeURIComponent(task.sessionId) + "/cancel", { method: "POST" }, 2_000); } catch { /* best effort */ }
      throw new GuiTurnError("aborted", "deepseek 桌面端 回合已停止等待。");
    }
    if (now() > deadline) throw new GuiTurnError("timeout", `等待 DSH 原生界面中的模型完成超时（${timeoutMs}ms）。任务仍在 DSH 界面中运行，未自动重发。`, { stage: "bridge-wait" });
    const waitMs = Math.max(1, Math.min(1_000, deadline - now()));
    const response = await call("/v1/tasks/" + encodeURIComponent(task.sessionId) + "/wait?timeoutMs=" + waitMs, {}, waitMs + 5_000);
    const payload = await response.json().catch(() => ({})) as { ok?: boolean; error?: string; value?: WaitValue };
    if (!response.ok || payload.ok !== true) throw new GuiTurnError("driver_error", "DSH 桥接插件等待结果失败：" + (payload.error ?? "HTTP " + response.status), { stage: "bridge-wait" });
    lastReason = payload.value?.reason;
    if (lastReason === "idle") {
      const answer = bridgeAnswer(payload.value ?? {});
      if (answer) return { ...answer, sessionId: task.sessionId, workspaceId: task.workspaceId, workspacePath: task.workspacePath, elapsedMs: now() - started };
      throw new GuiTurnError("protocol", "DSH 回合已空闲，但桥接结果里没有可读的助手文本。", { stage: "bridge-answer" });
    }
    // input-required means DSH is waiting for the person in its native GUI (approval/question); keep the turn alive for them to answer.
    await sleep(pollMs, options.signal);
  }
}
