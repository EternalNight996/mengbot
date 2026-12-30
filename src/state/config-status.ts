// What GET /api/config tells the app about the server and its settings (re-exported by store.tsx).
import type { EffortLevel, LiveSettings } from "../../shared/wire";
import type { AiSettingsView } from "../../shared/ai-settings";
import type { OnboardingStatus } from "@/lib/onboarding";
import type { ModelSelection } from "./store";

/** A saved credential: whether it is set and, for admins, its last four characters. The key itself never comes back. */
export interface SavedKey { configured: boolean; last4?: string }

export type NestedKeyName = "ttsKey" | "fishAudioKey" | "geminiTtsKey" | "mossTtsKey" | "ttsCompatKey" | "transcribeCompatKey" | "videoGenApiKey" | "jevApiKey" | "openrouterDeciderKey" | "workersAiToken" | "openaiImageApiKey" | "customImageApiKey" | "openaiLiveKey" | "volcengineLiveKey";

/** GET /api/config — configured flags only; secrets are never echoed. */
export interface ConfigStatus {
  /** The workspace's banner picture (GET /api/workspace/banner), by a version that changes with it; null without one. */
  workspaceBanner?: import("@/lib/place-banner").BannerSummary | null;
  xai?: SavedKey;
  mistral?: SavedKey;
  cerebras?: SavedKey;
  groq?: SavedKey;
  greenference?: SavedKey;
  deepseek?: SavedKey;
  meta?: SavedKey;
  /** X research comes with MengBot Cloud plans: `included` while this server holds the plan's relay credential;
   * `unavailable` when the Admin said no to this desktop's paid sign-in. */
  xResearch?: { included: boolean; unavailable?: boolean };
  /** The person's own treg key for research: configured or not, never the key. */
  treg?: SavedKey;
  /** The Postiz organisation API key, and the Postiz server it belongs to when it is not Postiz Cloud. */
  postiz?: SavedKey & { url?: string };
  /** `everyClaudeBot`: the key runs every Claude bot, not only "Claude (API key)". */
  anthropic?: SavedKey & { everyClaudeBot?: boolean };
  openai?: SavedKey;
  openrouter?: SavedKey;
  openaiCompat?: SavedKey & { url?: string };
  /** The person's MengBot account (apikey.mengbot.com.cn), non-secret metadata only: the token never leaves main/server. */
  mengbotAccount?: {
    connected: boolean;
    email?: string;
    userId?: string;
    baseUrl?: string;
    defaultModel?: string;
    connectedAt?: number;
  };
  /** what this server is entitled to; Settings shows only what works here.
   * `license` reaches admins only, and only while the key is inside its
   * warning window or grace period. */
  edition?: {
    edition: "oss" | "enterprise";
    features: string[];
    license?: { expiresAt: string; expiresInDays: number; graceEndsAt?: string };
  };
  /** a fleet agent exists on this server (Settings → Workspaces) */
  fleet?: { available: boolean };
  budgets?: { monthlyUsd?: number; warnAtPercent?: number };
  billing?: { currency?: string; prices?: Record<string, { inputPerMillion: number; outputPerMillion: number; cachedInputPerMillion?: number }> };
  composio: SavedKey & { mode?: "managed" | "self-hosted" | "unavailable" };
  /** `included`: cloud computers come with Cloud Pro, no key is saved. */
  box: SavedKey & { included?: boolean };
  vps: { configured: boolean; sshAlias: string };
  rooms: { turnTimeoutMinutes: number };
  /** Per-call ceiling (minutes) for a bot's MCP tools. Absent from servers
   * older than the setting; read it with mcpCallTimeoutMinutes(). */
  mcp?: { callTimeoutMinutes: number };
  /** Workspace defaults for new bots; absent effort = no level is sent. */
  newBots?: { effort?: EffortLevel; autoAssign?: boolean };
  /** The unified AI screen: takeover, per-capability fixed overrides and advanced call parameters.
   * Absent from older servers; the screen then computes its migration defaults. */
  ai?: AiSettingsView;
  /** This Cloud is on the Starter plan, as the Admin last said; absent or false otherwise. */
  cloudStarter?: boolean;
  /** The most bots this Cloud's plan makes, its MengBot aside; absent when its plan has no such limit. */
  botLimit?: number;
  /** "cn" on the national build: the connected-app catalogue and the local password vault follow it. */
  region?: string;
  /** Where a person can buy an unlock when the operator configured it. */
  purchase?: { url?: string; contact?: string };
  /** A task on this Cloud is waiting for memory right now. */
  waitingForRoom?: boolean;
  threads?: { maxConcurrentPerBot: number; eventLogMaxBytes?: number; eventLogRetentionDays?: number };
  automaticRecovery?: { enabled: boolean; backup?: ModelSelection };
  /** Prompt-cache keep-warm for idle Claude threads. Absent from older servers. */
  cacheKeepWarm?: { enabled: boolean; windowMinutes: number };
  localVm: { mode: "shared" | "per-bot" | "pool"; maxInstances: number; idleTimeoutMinutes?: number; preserveInstalledApps?: boolean };
  /** `providerKeys`: names of the keys saved for OpenCode's other
   * providers, never the keys. */
  opencodeGo?: SavedKey & { providerKeys?: string[] };
  /** Voice. `configured` = the engine has what it needs (an ElevenLabs or
   * Fish Audio, Gemini or xAI key, or a Chatterbox server address); `ready` = that AND a voice, which is
   * what it takes to actually speak. The key itself is never echoed back;
   * `baseUrl` is the Chatterbox address; `model` selects Chatterbox or Gemini speech. */
  tts?: {
    configured: boolean;
    ready: boolean;
    voice: string;
    provider?: "elevenlabs" | "fish" | "system" | "chatterbox" | "xai" | "gemini" | "moss" | "deepseek" | "mengbot";
    baseUrl?: string;
    model?: string;
    /** Effective routing for speech UI: where this voice really comes from, never a credential. */
    source?: "mb" | "own" | "local" | "none";
    platformLabel?: string;
    modelLabel?: string;
    voiceLabel?: string;
    voices?: Array<{ id: string; label: string }>;
    price?: string;
    reason?: string;
    /** Self-configured speech providers that remain selectable while MengBot is the default; never a credential. */
    ownAvailable?: boolean;
    ownOptions?: Array<{ id: string; provider: string; label: string; model?: string; ready: boolean }>;
    ownReason?: string;
    /** Fish Audio speech model; present only while Fish is the provider. */
    fishModel?: "s2.1-pro" | "s2.1-pro-free";
    /** ElevenLabs voice comes with Cloud Pro; no key is saved. */
    included?: boolean;
  };
  /** Effective transcription route (MengBot aggregate or a self-configured provider); never a credential. */
  transcribe?: {
    provider: "openai-compatible" | "moss" | "deepseek" | "mengbot";
    configured: boolean;
    ready?: boolean;
    source?: "mb" | "own" | "local" | "none";
    platformLabel?: string;
    label?: string;
    model?: string;
    modelLabel?: string;
    price?: string;
    reason?: string;
    /** Self-configured transcription providers that remain selectable while MengBot is the default. */
    ownAvailable?: boolean;
    ownOptions?: Array<{ id: string; provider: string; label: string; model?: string; ready: boolean }>;
    ownReason?: string;
  };
  /** The decision model: switches and whether a key is on file. The key
   * itself never comes back. `enabled` is the switch as it takes effect
   * (off while no key is saved). `included`: Cloud Pro's decisions, no key
   * saved. OpenRouter only: `keySource` says which key is in use (its own, or
   * the one under Settings → API keys); `sharedKey`: that one is on file. */
  decider?: {
    provider: "jev" | "workersai" | "openrouter";
    /** The OpenRouter model in use; present only while OpenRouter is the provider. */
    model?: string;
    configured: boolean;
    keySource?: "own" | "shared";
    sharedKey?: boolean;
    included?: boolean;
    enabled: boolean;
    jobs: { roomRouting: boolean };
  };
  /** The decision and extraction models' keys: which of the person's own are on file, never a key. */
  helpers?: {
    own: { jev: boolean; workersAi: boolean; openrouter: boolean };
    sharedKey?: boolean;
    workersAiAccountId?: string;
    extraction: { provider?: "jev" | "workersai" | "openrouter"; included?: boolean; ready: boolean };
  };
  /** Live calls (OpenAI GPT-Live): configured-or-not, never the key. */
  live?: LiveSettings;
  /** Keys kept inside another setting (voice, decisions, pictures, live calls), by their desktop credential name. */
  savedKeys?: Partial<Record<NestedKeyName, SavedKey>>;
  /** Shared write-only credential for on-demand GPT Image avatars, and the two switches that govern making pictures:
   * `enabled` is the whole capability, `chat` also allows a picture made inside a conversation. */
  imageGen?: {
    configured: boolean;
    enabled?: boolean;
    chat?: boolean;
    provider?: "openai" | "xai" | "custom";
    model?: string;
    customUrl?: string;
    customModel?: string;
    openaiConfigured?: boolean;
    xaiConfigured?: boolean;
    customKeyConfigured?: boolean;
  };
  /** The outside video model: its address and model as saved (never the key), whether it is switched on, and whether a
   * key is on file. Absent until the person saved that screen once. */
  videoGen?: {
    enabled: boolean;
    configured: boolean;
    baseUrl?: string;
    model?: string;
    keyConfigured?: boolean;
  };
  /** who's using the app — collected in onboarding, shown in the sidebar */
  profile?: { name: string; email: string; aboutMe?: string; avatarUrl?: string };
  /** The server's sign-in allow list: only these accounts (and, when set, addresses) may sign in. */
  signIn?: { admins?: string[]; members?: string[]; ips?: string[] };
  /** UI language override; "" (or absent) follows the system language. */
  language?: string;
  /** What a paired phone calls this computer; "" uses the default. */
  computerName?: string;
  /** Opt-in flags. Absent means off. */
  features?: { mallSearch?: boolean; skillAuthoring: boolean; skillReview?: boolean; skillReviewSteps?: number; showToolCalls?: boolean; browser?: boolean; sharedComputers?: boolean; claudeUserMcp?: boolean; llmThreadTitles?: boolean; skillsLibrary?: boolean; shareLearnedSkills?: "off" | "ask" | "auto"; roomMemoryCapture?: boolean; savedSteps?: boolean; savedStepsHere?: boolean };
  /** First-run progress: whether the welcome tour was finished and which
   * one-time hints were dismissed. Server-owned so it follows the workspace. */
  onboarding?: OnboardingStatus;
  /** Which browser this server can give bots: the desktop app's surface, the
   * agent-browser engine, or nothing yet (with the reason). */
  browserEngine?: BrowserEngineSummary;
  /** Named browser sessions any bot can be pointed at. */
  browserProfiles?: BrowserProfile[];
  /** The enrolled organisation's read-only desktop policy; null when this
   * desktop is not enrolled or its Admin sends no policy. */
  managedPolicy?: ManagedPolicySummary | null;
  /** This server is a MengBot Cloud home: it offers no "this computer" and no
   * Local VM (server/cloud-home.ts). Absent everywhere else. */
  cloudHome?: boolean;
  /** A Team Cloud: the team this server is the home of, and the Plan page (MengBot Cloud) where its people and plan
   * are managed. Absent everywhere else. */
  team?: { id: string; name: string; cloudPage?: string };
}

export interface ManagedPolicySummary {
  organizationName: string;
  version: number;
  companyModelsOnly: boolean;
  allowedEngines: "all" | string[];
  mcp: { allowCustom: boolean; allowlist: string[] };
  computers: { thisComputer: boolean; localVm: boolean; box: boolean; vps: boolean };
  remoteAccess: boolean;
  /** Connected apps by service slug; absent from an older Team Cloud and from an organisation's policy. */
  apps?: { allowAll: boolean; allowlist: string[] };
  /** A Team Cloud's rules rather than an organisation's. */
  team?: true;
}

export interface BrowserEngineSummary {
  kind: "engine" | "unavailable";
  reason?: string;
  installable?: boolean;
  version?: string;
  /** The browser the engine starts, e.g. "Google Chrome 153 (installed)", or while Chrome for Testing downloads,
   * "Chrome for Testing 153.0.8010.47 (downloading: 52 of 182 MB)". */
  chrome?: string;
  installing?: boolean;
  installError?: string;
  /** Whether a browser profile can use "My Chrome", the person's own running
   * Chrome: only where the bots run on their computer (the desktop app). */
  myChrome?: boolean;
  /** On My Cloud, the computer that lends its Chrome. */
  myChromeOn?: { name: string; device: "PC" | "Mac" | "computer"; online: boolean };
  /** On My Cloud with no computer lending Chrome: it can be lent from the desktop app. */
  myChromeLendable?: true;
  /** browserEngine.engine: "chrome" when the bots' browsers run on MengBot's own Chrome driver. */
  engine?: "agent-browser" | "chrome";
  /** Self-hosted servers only: whether bots' browsers may open this server's own sites and its local network
   * (browserEngine.egress.localNetwork, off by default). Absent on the desktop and on MengBot Cloud. */
  serverSites?: boolean;
}

export interface BrowserProfile {
  id: string;
  name: string;
  /** "chrome": the profile's bots use the person's own Chrome (My Chrome).
   * Absent is the built-in browser. */
  browser?: "chrome";
  /** Read-only durable Electron routing inherited from legacy profiles.
   * Config PATCH payloads must omit it. */
  partitionId?: string;
}
