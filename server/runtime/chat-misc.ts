// server/runtime/chat-misc.ts
// chat.ts 的 misc 域小簇。
import { resolveLoopbackTrust } from "../request-auth.ts";
import { DESKTOP_MANAGED, HOSTED_WORKSPACE, CLOUD_HOME } from "./context.ts";
import { type MemberProfile } from "../host/cloud-team-host.ts";
import { type HostTurnResult } from "../coordinator.ts";
import { ServerResponse } from "node:http";
import { type SessionRecord } from "../sessions.ts";
import { type Viewer, type StreamSeen } from "../bot/bot-visibility.ts";
import { type AskViewer } from "../host/team-owners.ts";
import { randomUUID } from "node:crypto";
import { type Notification } from "../notify.ts";
import { type ResolvedSender } from "../../shared/wire.ts";
import { type UsageTrigger } from "../usage/usage-ledger.ts";
import { type ChannelQueueItem } from "../channel-queue.ts";

export const CLOUD_HOME_LENDER = "cloud-home";

export const LOOPBACK = resolveLoopbackTrust({ desktopManaged: DESKTOP_MANAGED, hostedWorkspace: HOSTED_WORKSPACE, cloudHome: Boolean(CLOUD_HOME), fromSource: import.meta.url.endsWith(".ts") });

export const NOBODY_PROFILE: MemberProfile = { name: "", email: "", aboutMe: "" };

export type UtilityParentPort = {
  on(event: "message", listener: (event: { data?: object }) => void): void;
  postMessage(message: object): void;
};

export type DirectTurnOutcome = HostTurnResult;

export interface SseClient {
  res: ServerResponse;
  admin: boolean;
  /** On a Team Cloud, who the stream is for: its config frames carry that person's own profile. */
  person?: SessionRecord;
  screens: boolean;
  /** Revoking or expiring this session must end the stream, not just future requests. */
  sessionId?: string;
  backpressured: boolean;
  viewer: Viewer;
  seen: StreamSeen;
  ask: AskViewer;
  /** Stops the heartbeat and leaves `sseClients` before ending the response; every way a stream ends goes through it. */
  close: () => void;
}

export const STREAM_ID = randomUUID().slice(0, 8);

export type CardRespondResult = { ok: true } | { ok: false; status: number; error: string };

export const QUIET_TURN_NEWS: ReadonlySet<Notification["kind"]> = new Set(["done", "turn-failed", "incident"]);

export const UNATTENDED_TTL_MS = 30 * 60_000;

export const LOCAL_VM_DESKTOP_WAIT_MS = 90_000;

export const EXTERNAL_CONTEXT_MARKER_PREFIX = "__mengbot_external_context__:";

export const SCREEN_MIN_GAP_MS = 3000;

export const MAX_GROUP_HOPS = 1;

export type StartGroupTurnOptions = {
  threadId?: string;
  goalCoordinatorBotId?: string;
  goalRunId?: string; mentions?: string[];
  via?: "api";
  sender?: ResolvedSender;
  trigger?: UsageTrigger;
  queuedGroup?: ChannelQueueItem[];
};
