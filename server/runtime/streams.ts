// server/runtime/streams.ts
// SSE 客户端注册表 + 帧构造。状态在这里，帧也在里；广播（broadcast）仍在 chat.ts，
// 因为它依赖 sessions / configStatus 这类装配期对象。
import { ReplayBuffer } from "../host/sse-replay.ts";
import { STREAM_ID } from "./chat-misc.ts";
import type { SseClient } from "./chat-misc.ts";

export const sseClients = new Set<SseClient>();

export const replayBuffer = new ReplayBuffer();

export const wants = (client: SseClient, kind: string) => kind !== "screen" || client.screens;

/** configForAccess 由调用方传入，避免把 chat.ts 的装配对象拖进本模块。 */
export function teamConfigFrame(
  client: SseClient,
  seq: number,
  payload: Record<string, unknown>,
  configForAccess: (cfg: never, admin: boolean, person?: unknown) => unknown,
): string {
  const own = configForAccess(payload as never, client.admin, client.person);
  return `id: ${STREAM_ID}:${seq}\ndata: ${JSON.stringify({ ...(own as object), seq })}\n\n`;
}

