// Server side of the live-call fast input lane: a tiny request/response client over Electron's private utility
// parent port (the same port that carries the local-computer grant). Only the desktop app's own server child has this
// port; a plain Node server or a second MengBot instance gets {unavailable} and the voice model is told to use
// mengbot_operate instead. No HTTP route, socket or file is exposed for raw input.
import { randomUUID } from "node:crypto";
import type { LiveFastButton } from "../../shared/live-fast-actions.ts";
import type { PixelPoint } from "../../shared/live-fast-trajectory.ts";
import { FastInputError, type FastInputSession, type FastInputTransport, type FastScreenInfo } from "./live-fast-actions.ts";

export const FAST_INPUT_MESSAGE_TYPES = {
  screen: "mengbot:cua-fast-screen",
  input: "mengbot:cua-fast-input",
  cancel: "mengbot:cua-fast-cancel",
  close: "mengbot:cua-fast-close",
  reply: "mengbot:cua-fast-reply",
  /** Host -> server: a physical takeover (Esc / pointer hook) cancelled this call; carries only callId and reason. */
  takeover: "mengbot:cua-fast-taken-over",
} as const;

export interface FastParentPort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data?: unknown }) => void): unknown;
  off?(event: "message", listener: (event: { data?: unknown }) => void): unknown;
}

export interface DesktopFastInputOptions {
  /** Electron utilityProcess parentPort, or a fake EventEmitter-like port in tests. */
  port?: FastParentPort | null;
  /** Per-request acknowledgement budget. A cold pointer helper compile is covered by the host's own start timeout. */
  requestTimeoutMs?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
/** Fixed, content-free takeover reasons the host may report. */
const TAKEOVER_REASONS = new Set(["escape", "mouse", "shortcut", "takeover"]);

interface PendingRequest {
  resolve: (result: unknown) => void;
  reject: (error: FastInputError) => void;
  timer: ReturnType<typeof setTimeout>;
  /** Present for call-bound input requests so a host takeover can reject exactly that call's in-flight work at once. */
  callId?: string;
}

interface HostCancelSink {
  handler: ((reason: string) => void) | null;
  pendingReason: string | null;
}

/**
 * Creates the real fast input transport. One parent-port listener resolves replies by requestId and accepts the host's
 * unsolicited takeover notice (Esc / physical hook). Each request is acknowledged exactly once by the host; a timeout
 * rejects with FastInputError("timeout"), leaving the outcome to the executor's honest "uncertain" report. Nothing
 * here retries.
 */
export function createDesktopFastInputTransport({ port, requestTimeoutMs = 3_000 }: DesktopFastInputOptions = {}): FastInputTransport {
  const timeoutMs = Math.max(50, Math.round(requestTimeoutMs));
  const pending = new Map<string, PendingRequest>();
  const hostCancels = new Map<string, HostCancelSink>();
  const onMessage = (event: { data?: unknown }): void => {
    const message = event?.data;
    if (!isRecord(message)) return;
    if (message.type === FAST_INPUT_MESSAGE_TYPES.takeover && typeof message.callId === "string") {
      const callId = message.callId;
      const rawReason = typeof message.reason === "string" ? message.reason : "";
      const reason = TAKEOVER_REASONS.has(rawReason) ? rawReason : "takeover";
      // Stop waiting on this call's in-flight primitives immediately; any later host reply for them is ignored.
      for (const [requestId, waiter] of [...pending]) {
        if (waiter.callId !== callId) continue;
        pending.delete(requestId);
        clearTimeout(waiter.timer);
        waiter.reject(new FastInputError("cancelled", "用户已接管，动作已取消"));
      }
      const sink = hostCancels.get(callId);
      if (sink) {
        if (sink.handler) { try { sink.handler(reason); } catch { /* the executor owns its own failure path */ } }
        else sink.pendingReason = reason;
      }
      return;
    }
    if (message.type !== FAST_INPUT_MESSAGE_TYPES.reply) return;
    const requestId = message.requestId;
    if (typeof requestId !== "string") return;
    const waiter = pending.get(requestId);
    if (!waiter) return;
    pending.delete(requestId);
    clearTimeout(waiter.timer);
    if (message.ok === true) { waiter.resolve(message.result); return; }
    const code = typeof message.code === "string" && ["unavailable", "cancelled", "timeout", "rejected", "helper_error", "screen_failed"].includes(message.code)
      ? message.code as FastInputError["code"] : "helper_error";
    const text = typeof message.error === "string" && message.error.trim() ? message.error.trim().slice(0, 300) : "桌面主机拒绝了这次输入";
    waiter.reject(new FastInputError(code, text));
  };
  port?.on("message", onMessage);

  const request = (payload: Record<string, unknown>, op: string, callId?: string): Promise<unknown> => new Promise<unknown>((resolve, reject) => {
    if (!port) { reject(new FastInputError("unavailable", "桌面主机未启动")); return; }
    const requestId = randomUUID();
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new FastInputError("timeout", `桌面主机未在 ${timeoutMs} 毫秒内确认 ${op}`));
    }, timeoutMs);
    timer.unref?.();
    pending.set(requestId, { resolve, reject, timer, ...(callId !== undefined ? { callId } : {}) });
    try {
      port.postMessage({ ...payload, requestId });
    } catch (error) {
      pending.delete(requestId);
      clearTimeout(timer);
      reject(new FastInputError("unavailable", error instanceof Error ? error.message : "桌面主机连接已关闭"));
    }
  });

  return {
    open(callId: string): FastInputSession {
      if (!port) throw new FastInputError("unavailable", "桌面主机未启动（当前不是 MengBot 桌面应用托管的服务）");
      let closed = false;
      const sink: HostCancelSink = { handler: null, pendingReason: null };
      hostCancels.set(callId, sink);
      const send = (op: string, fields: Record<string, unknown>): Promise<unknown> => {
        if (closed) return Promise.reject(new FastInputError("cancelled", "这次快通道会话已关闭"));
        return request({ type: FAST_INPUT_MESSAGE_TYPES.input, callId, op, ...fields }, op, callId);
      };
      return {
        async screen(): Promise<FastScreenInfo> {
          if (closed) throw new FastInputError("cancelled", "这次快通道会话已关闭");
          const result = await request({ type: FAST_INPUT_MESSAGE_TYPES.screen }, "screen");
          if (!isRecord(result) || typeof result.width !== "number" || typeof result.height !== "number") throw new FastInputError("screen_failed", "桌面主机没有返回屏幕尺寸");
          return { width: result.width, height: result.height, ...(typeof result.scaleFactor === "number" ? { scaleFactor: result.scaleFactor } : {}) };
        },
        async move(point: PixelPoint): Promise<void> {
          await send("move", { x: Math.round(point.x), y: Math.round(point.y) });
        },
        async buttonDown(button: LiveFastButton): Promise<void> { await send("down", { button }); },
        async buttonUp(button: LiveFastButton): Promise<void> { await send("up", { button }); },
        async wheel(deltaXNotches: number, deltaYNotches: number): Promise<void> { await send("wheel", { dx: Math.round(deltaXNotches), dy: Math.round(deltaYNotches) }); },
        async releaseAll(): Promise<void> { await send("release", {}); },
        onHostCancel(listener: (reason: string) => void): void {
          if (closed) return;
          sink.handler = listener;
          if (sink.pendingReason !== null) {
            const reason = sink.pendingReason;
            sink.pendingReason = null;
            listener(reason);
          }
        },
        cancel(): void {
          if (closed) return;
          try { port.postMessage({ type: FAST_INPUT_MESSAGE_TYPES.cancel, callId }); } catch { /* parent already gone */ }
        },
        close(): void {
          if (closed) return;
          closed = true;
          if (hostCancels.get(callId) === sink) hostCancels.delete(callId);
          try { port.postMessage({ type: FAST_INPUT_MESSAGE_TYPES.close, callId }); } catch { /* parent already gone */ }
        },
      };
    },
  };
}
