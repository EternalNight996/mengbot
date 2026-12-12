// server/runtime/chat-consts.ts
// 端口、上限与常量。
import { type HandoffView } from "../coordinator.ts";

export const PORT = Number(process.env.MB_PORT || process.env.OGB_PORT || 8799);

export const WEBHOOK_PORT = Number(process.env.MB_WEBHOOK_PORT || PORT + 1);

export const INTERNAL_CAPABILITY_ORPHAN_MS = 30 * 24 * 60 * 60_000;

export const MAX_COMMS_DEPTH = 1;

export const ENDED: ReadonlySet<HandoffView["status"]> = new Set(["completed", "failed", "cancelled"]);

export const DEFAULT_PAGE = 50;
