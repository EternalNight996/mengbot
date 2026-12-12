// server/runtime/chat-session.ts
// chat.ts 的 session 域小簇。
import { type InternalCapability } from "./answers.ts";
import { botForThread } from "./computers.ts";
import { approvalModeFor } from "../../shared/approval-mode.ts";
import { randomBytes } from "node:crypto";

export const sessionCredentials = new Map<string, Map<string, { grants: string; token: string }>>();

export function sessionGrants({ generation: _turn, ...grants }: Omit<InternalCapability, "orphanExpiresAt">): string {
  const thread = botForThread(grants.botId, grants.threadId);
  return JSON.stringify({ ...grants, approval: thread ? approvalModeFor(thread) : null });
}

export function sessionBearer(capability: Omit<InternalCapability, "orphanExpiresAt">): string {
  const credentials = sessionCredentials.get(capability.threadId) ?? new Map<string, { grants: string; token: string }>();
  sessionCredentials.set(capability.threadId, credentials);
  const slot = `${capability.botId} ${capability.kind}${capability.connectorsFor ? ` ${capability.connectorsFor}` : ""}`;
  const grants = sessionGrants(capability);
  const held = credentials.get(slot);
  if (held?.grants === grants) return held.token;
  const token = randomBytes(24).toString("hex");
  credentials.set(slot, { grants, token });
  return token;
}
