/** A Live call as the wire carries it: its state, the record a finished call
 * leaves, and the non-secret Live settings. Types only; `wire.ts` re-exports them. */

import type { DomesticLiveProviderId } from "./live-providers.ts";

/** Which app holds the microphone of a Live call: the desktop app (its own
 * page or a server's page in it), a web browser, or a phone. Self-declared;
 * for display and logs only. The phone apps show a value they do not know as
 * "another device". */
export type LiveClient = "desktop" | "web" | "ios" | "android";
export type LiveCallStatus = "connecting" | "live" | "ending" | "ended";
/** Why a call ended. "signed-out": the sign-in or paired phone that started
 * it was signed out, revoked or unpaired. A client that does not know a
 * reason shows the call's `error` text, or plain "Call ended.". */
export type LiveEndReason =
  | "hung-up" | "idle" | "expired" | "content" | "remote-hangup" | "connection-lost"
  | "sideband-lost" | "deleted" | "shutdown" | "signed-out" | "error";

/** The one Live call a harness runs. Never carries the key or any speech. */
export interface LiveCallState {
  callId: string;
  botId: string;
  threadId: string;
  client: LiveClient;
  voice: string;
  /** epoch ms when the session was created */
  startedAt: number;
  status: LiveCallStatus;
  endReason?: LiveEndReason;
  /** short, user-facing; present when the call ended on a problem */
  error?: string;
}

/** One finished Live call, written once when a call that went live ends. Never carries speech. */
export interface LiveCallRecord {
  callId: string;
  botId: string;
  client: LiveClient;
  /** epoch ms, = LiveCallState.startedAt */
  startedAt: number;
  /** epoch ms when the call ended */
  endedAt: number;
  /** whole seconds: OpenAI usage seconds when given, else wall clock */
  seconds: number;
  endReason: LiveEndReason;
  /** only when LLM thread titles are on and the engine can generateText */
  title?: string;
}

/**
 * 一通真语音通话里说出来的话，按顺序存下来：谁说的、说了什么。
 * 与 {@link LiveCallRecord} 分开：那个结构是「绝不含语音内容」的元数据，这份是内容本身，挂在那条通话消息上。
 */
export interface LiveCallTranscript {
  lines: Array<{ role: "user" | "assistant"; text: string }>;
  /** 说得太多时只留前 N 行，界面据此提示「只保留了一部分」。 */
  truncated?: boolean;
}

/** Who runs a Live call's GPT-Live session: OpenAI itself, or a GPT-Live deployment on the user's own Azure OpenAI / Foundry resource. */
export type LiveProvider = "openai" | "azure";

/** Everything a person can choose for a call: the two GPT-Live hosts, or a China-hosted realtime model that speaks its own WebSocket protocol. */
export type LiveProviderChoice = LiveProvider | DomesticLiveProviderId;

/** `live`: the key saved for Live calls only; `openai`: the OpenAI API key from Settings → API keys, used when there is no `live` key. */
export type LiveKeySource = "live" | "openai";

/** One bot's character in a voice call: how it introduces itself, its style, voice and opening line. */
export interface LiveRole {
  /** The name it uses on a call; empty follows the bot's own name. */
  name?: string;
  /** Preset id shown as the selected chip ("gentle", "advisor", "energetic", "calm", "custom"). */
  type?: string;
  /** Speaking style and persona rules, appended to what the voice model is told. */
  prompt?: string;
  /** MOSS voice id for this bot. Empty uses the offered warm default. */
  voice?: string;
  /** Opening line template; {name} is replaced by the call name. */
  greeting?: string;
  /** False silences the opening greeting for this bot. */
  greetingEnabled?: boolean;
}

/** Non-secret Live settings, as GET /api/config and PATCH /api/live/settings report them. */
export interface LiveSettings {
  /** A Live call has everything it needs: a key (`keySource` says which; never the key itself) and, for Azure, a valid endpoint and deployment. */
  configured: boolean;
  keySource?: LiveKeySource;
  /** Absent means "openai". With "azure" only the `live` key is used, never the OpenAI API key. */
  provider?: LiveProviderChoice;
  /** The Azure resource endpoint as saved, e.g. `https://my-resource.openai.azure.com`. Not a secret. */
  azureEndpoint?: string;
  /** The Azure deployment of gpt-live-1; empty means "gpt-live-1". */
  azureDeployment?: string;
  /** A China-hosted provider's own WebSocket address, as saved; empty means the vendor's published default. Not a secret. */
  liveEndpoint?: string;
  /** A China-hosted provider's model id, as saved; empty means the vendor's published default. */
  liveModel?: string;
  voice: string;
  readTypedReplies: boolean;
  idleMinutes: number;
  /** Per-bot call characters, keyed by bot id. */
  roles?: Record<string, LiveRole>;
}
