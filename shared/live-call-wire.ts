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

/** Which kind of voice line a domestic realtime call runs on, by wire protocol rather than by provider id:
 * "seeduplex" is 豆包 Seeduplex (火山引擎 direct or a MengBot gateway relay), "moss" is MOSS-Live (native or the aggregate relay). */
export type LiveVoiceTrack = "moss" | "seeduplex";

/** One bot's character values for one voice track. Same fields as the legacy top-level {@link LiveRole} fields. */
export interface LiveTrackRole {
  /** The name it uses on a call; empty follows the bot's own name. */
  name?: string;
  /** Preset id shown as the selected chip ("gentle", "advisor", "energetic", "calm", "custom"). */
  type?: string;
  /** Speaking style and persona rules the voice model is told to keep. */
  prompt?: string;
  /** Voice id for this track's line: a 豆包 Seeduplex official voice on the seeduplex track, a MOSS voice on the moss track. */
  voice?: string;
  /** Opening line template; {name} is replaced by the call name. */
  greeting?: string;
  /** False silences the opening greeting for this bot. */
  greetingEnabled?: boolean;
}

/**
 * How much of the past a call carries into its fresh vendor session, and what it leaves behind (per bot, saved in
 * `live.roles[botId].memory`). Omitted fields take the defaults of `resolveLiveCallMemory`:
 * historyTurns 15 (0..20), historyChars 12000 (0..30000), includeLongTerm true, rememberCall true.
 * A new call always starts a brand-new temporary vendor context; none of these settings ever clears long-term memory or the chat store.
 */
export interface LiveCallMemory {
  /** Complete user/assistant exchanges of this chat's active branch the call starts with. 0 = none. Default 15, range 0..20
   * (Seeduplex accepts at most 20 turns / 40 items of initial history in one injection, always paired). */
  historyTurns?: number;
  /** Total character budget (UTF-16 characters, not bytes) for that history; oldest whole turns are dropped first. Default 12000, range 0..30000. 0 = none. */
  historyChars?: number;
  /** Include this bot's saved long-term memory (MEMORY.md), the user's profile / team memory as background notes. Default true. */
  includeLongTerm?: boolean;
  /** This call should be remembered: when it ends, what was said is written back into this conversation so text chat and the next call can read it. Default true.
   * It never means "wipe": turning it off only stops the write-back of this call's transcript. */
  rememberCall?: boolean;
}

/** One bot's character in a voice call: how it introduces itself, its style, voice and opening line. */
export interface LiveRole extends LiveTrackRole {
  /** Per-track characters keyed by wire protocol. When present on the call's track it wins over the legacy top-level
   * fields below, field by field. A voice that does not belong to the active track is dropped, never sent to it. */
  tracks?: Partial<Record<LiveVoiceTrack, LiveTrackRole>>;
  /** How much context this bot's calls carry and whether a call is written back. */
  memory?: LiveCallMemory;
}

/** One voice a track offers: its wire id and the label people see. */
export interface LiveVoiceOption {
  readonly id: string;
  readonly label: string;
}

/** Read-only description of the voice line calls run on right now (from the saved provider / resolved call model). */
export interface LiveActiveVoice {
  readonly track: LiveVoiceTrack;
  /** The service actually speaking: e.g. "火山引擎 豆包 Seeduplex", "MengBot 聚合 · Seeduplex", "MengBot 聚合实时语音" or "MOSS-Live". */
  readonly providerName: string;
  /** The real speech model on that line: e.g. "doubao-seed-duplex-1.2.6.1" / "1.2.6.1" or "moss-vl-realtime-1.0". */
  readonly model: string;
  /** Voices this track accepts: the official volcengine voices for seeduplex, the mengbot MOSS voices for moss. */
  readonly voices: readonly LiveVoiceOption[];
  /** True when this line is SeedRealtime and accepts camera frames (only when camera mode was explicitly enabled). */
  readonly video?: boolean;
}

/** Read-only directory status of the aggregate's camera line (Doubao-Seed-Realtime-1.0). Never contains a key. */
export interface LiveCameraCapability {
  /** Gateway commercial model id (ledger/UI); the wire model stays on the transport. */
  readonly model: string;
  /** True only when the directory declares the line available AND this build has the AV driver. */
  readonly available: boolean;
  /** Why it is unavailable: directory availabilityReason, unsupported protocol or a missing route. */
  readonly reason?: string;
  /** Directory pricing sentence, e.g. 仅语音 ¥0.20/分钟；视频含语音 ¥0.40/分钟. */
  readonly price?: string;
}

/** What a message sent during a live call does when the bot is already busy with a turn. */
export type LiveCallFollowUp = "steer" | "queue";
export type LiveActionBrainMode = "auto" | "off";
/** The aggregate Seed chat models offered for the realtime voice assistant's desktop-control (action) turns. */
export const LIVE_ACTION_BRAIN_MODEL_IDS = [
  "doubao-seed-2-2-turbo-261215",
  "doubao-seed-2-1-pro-260915",
  "doubao-seed-evolving",
  "doubao-seed-2-1-lite-260915",
] as const;
export type LiveActionBrainModelId = typeof LIVE_ACTION_BRAIN_MODEL_IDS[number];
/** Chat models also allowed as desktop-control action brains even when the gateway use_case_groups has not tagged them yet.
 * They remain ordinary chat models too; multi-use-case does not remove them from the dialogue shelf. */
export const EXTRA_DESKTOP_ACTION_MODELS = ["qwen4-35b-a3b"] as const;
export const LIVE_ACTION_BRAIN_MODELS: readonly { readonly id: LiveActionBrainModelId; readonly label: string }[] = [
  { id: "doubao-seed-2-2-turbo-261215", label: "doubao-seed-2-2-turbo" },
  { id: "doubao-seed-2-1-pro-260915", label: "doubao-seed-2-1-pro" },
  { id: "doubao-seed-evolving", label: "doubao-seed-evolving" },
  { id: "doubao-seed-2-1-lite-260915", label: "doubao-seed-2-1-lite" },
];
/** One selectable desktop-control model row: availability, protocol, official price and honest reason. */
export interface LiveActionBrainModelOption {
  readonly model: string;
  readonly label?: string;
  readonly available: boolean;
  readonly protocol?: string;
  readonly price?: string;
  readonly reason?: string;
}
/** One official CNY price component exactly as the model directory declared it. */
export interface LiveActionBrainPriceComponent {
  readonly meter: string;
  readonly label?: string;
  readonly priceCny: number;
  readonly unit: string;
}
/** Read-only status of the Live call's desktop action brain (selected Seed chat model from the aggregate catalogues). */
export interface LiveActionBrainCapability {
  readonly mode: LiveActionBrainMode;
  readonly model: string;
  readonly label?: string;
  readonly available: boolean;
  readonly protocol?: string;
  readonly price?: string;
  readonly official?: boolean;
  readonly markupPercent?: number;
  readonly components?: readonly LiveActionBrainPriceComponent[];
  readonly reason?: string;
  /** Every selectable desktop-control model with live availability/price; the selected row is also flattened above. */
  readonly models?: readonly LiveActionBrainModelOption[];
}
/**
 * Whether a refusal or drop reason is the gateway saying the account cannot pay (HTTP 402 / insufficient balance).
 * Such a drop is never reported as a network fault: the gateway closes the socket itself once a metered tick fails.
 */
export function isInsufficientBalanceReason(reason: string | null | undefined): boolean {
  return /余额不足|额度不足|insufficient[_ -]?balance|payment required|\bHTTP 402\b|\b402\b/i.test(reason ?? "");
}

/** Missing / legacy / unknown values mean the new default: interject into the running turn. */
export const LIVE_CALL_FOLLOW_UP_DEFAULT: LiveCallFollowUp = "steer";
export function liveCallFollowUp(value: unknown): LiveCallFollowUp {
  return value === "queue" ? "queue" : LIVE_CALL_FOLLOW_UP_DEFAULT;
}

/** One model inside a gateway use-case group, with live availability/price. */
export interface LiveUseCaseModel {
  readonly model: string;
  readonly label?: string;
  readonly available: boolean;
  readonly price?: string;
  readonly reason?: string;
}

/** Gateway-published realtime use case (camera conversation / desktop control / pure voice) and its models. */
export interface LiveUseCaseView {
  readonly id: string;
  readonly order?: number;
  readonly title: string;
  readonly kind?: string;
  readonly description?: string;
  readonly role?: string;
  readonly models: readonly LiveUseCaseModel[];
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
  /** Read-only: which voice line calls run on now and what it offers. Absent for OpenAI, Azure and openai-ws vendors. */
  activeVoice?: LiveActiveVoice;
  /** Per-bot "allow the bot to act for me during a call" switch, keyed by bot id. On by default: a bot with no entry (a new
   * bot, or an older config without this map) may act; only an explicit `false` for that bot turns it off. Server-enforced:
   * when off, no tools are offered to the voice model and any tool call that still arrives is refused without running anything. */
  allowCallActions?: Record<string, boolean>;
  /** Messages sent during a live call while the bot is busy: "steer" (default) interjects into the running turn,
   * "queue" keeps the old wait-until-after-this-turn behaviour. Engines that cannot steer fall back to queueing. */
  callFollowUp?: LiveCallFollowUp;
  /** Camera mode (default off): only when explicitly on does the MengBot aggregate use SeedRealtime with video declared. */
  cameraMode?: boolean;
  /** Read-only: the aggregate camera line's directory availability and price, for the settings switch and notice. */
  camera?: LiveCameraCapability;
  /** Live action brain (default auto): selected Seed desktop-control model from the aggregate directory. */
  actionBrain?: LiveActionBrainCapability;
  /** Gateway use-case groups with every published model and its live availability. */
  useCases?: readonly LiveUseCaseView[];
}
