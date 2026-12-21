import { AudioLines, Blocks, CalendarClock, Cloud, Film, Fingerprint, Image, LockKeyhole, Monitor, Phone, Search, Server, Zap, type LucideIcon } from "lucide-react";
import type { AppSettingsSection, ConfigStatus } from "@/state/store";
import type { SavedKey } from "@/state/config-status";
import type { KeyProvider } from "@/lib/analytics-allowlist";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { ProviderIconPreset } from "../../../shared/provider-icon";
import { IMAGE_PRESETS, type ImagePreset, type ImagePresetId } from "./domestic-presets";

export type KeySectionId = "ai" | "servers" | "voice" | "computers" | "apps" | "decisions" | "pictures";

export const KEY_SECTIONS: ReadonlyArray<{ id: KeySectionId; titleKey: LocaleKey; purposeKey: LocaleKey; categories?: readonly KeyGroupId[] }> = [
  { id: "ai", titleKey: "keys.section.ai", purposeKey: "keys.section.ai.purpose" },
  { id: "servers", titleKey: "keys.section.servers", purposeKey: "keys.section.servers.purpose" },
  // A long section is configured one kind at a time, through the category dropdown, so it takes a row of space.
  { id: "voice", titleKey: "keys.section.voice", purposeKey: "keys.section.voice.purpose", categories: ["calls", "speech"] },
  { id: "computers", titleKey: "keys.section.computers", purposeKey: "keys.section.computers.purpose" },
  { id: "apps", titleKey: "keys.section.apps", purposeKey: "keys.section.apps.purpose" },
  // One home for the decision and extraction model: Settings → Judgement and extraction. This page only points there,
  // so the same key, address and model are never configured twice.
  { id: "decisions", titleKey: "keys.section.decisions", purposeKey: "keys.section.decisions.purpose" },
  { id: "pictures", titleKey: "keys.section.pictures", purposeKey: "keys.section.pictures.purpose" },
];

/** A heading inside one section, so a long section reads as its kinds instead of one flat list. */
export type KeyGroupId = "decisions" | "pictures" | "calls" | "speech" | "otherClients";

export const KEY_GROUPS: ReadonlyArray<{ id: KeyGroupId; titleKey: LocaleKey }> = [
  { id: "decisions", titleKey: "keys.group.decisions" },
  { id: "pictures", titleKey: "keys.group.pictures" },
  { id: "calls", titleKey: "keys.category.calls" },
  { id: "speech", titleKey: "keys.category.speech" },
  { id: "otherClients", titleKey: "keys.group.otherClients" },
];

export type TestableProvider = "anthropic" | "openai" | "openrouter" | "openaiCompat" | "xai" | "mistral" | "cerebras" | "groq" | "greenference" | "meta" | "treg";

export type DesktopSlot = Parameters<NonNullable<NonNullable<Window["ogb"]>["setCredential"]>>[0];

export interface SavedState { configured: boolean; last4?: string; included?: boolean }

export interface KeyTarget {
  patch: (value: string, firstKey: boolean) => Record<string, unknown>;
  slot?: DesktopSlot;
  saved: (config: ConfigStatus) => SavedState;
  placeholder: string;
  placeholderKey?: LocaleKey;
  href?: string;
  test?: TestableProvider;
  verifiedOnSave?: boolean;
  analytics: KeyProvider;
  shape?: RegExp;
  warningKey?: LocaleKey;
  noteKey?: LocaleKey;
}

export type KeyId =
  | "openai" | "anthropic" | "xai" | "openrouter" | "mistral" | "cerebras" | "groq" | "greenference" | "meta" | "deepseek" | "opencodeGo" | "opencodeProviders"
  | "lmStudio" | "openaiCompat" | "liveDomestic" | "liveCalls" | "liveKey" | "elevenlabs" | "fishAudio" | "geminiTts"
  | "volcengineLiveKey"
  | "mengbotCloud" | "box" | "vps" | "bitwarden"
  | "mengbotProtocol" | "mcp" | "composio" | "treg" | "postiz"
  | "deciderHelper" | "imageOpenai" | "imageCustom" | "videoModel" | "mossVoice" | "ttsCompat" | "transcribeCompat" | ImagePresetId;

export type KeyMark = { driverKind: string; preset?: ProviderIconPreset } | { icon: LucideIcon };

export interface KeyEntry {
  id: KeyId;
  section: KeySectionId;
  labelKey: LocaleKey;
  purposeKey: LocaleKey;
  name: string;
  env: readonly string[];
  words: readonly string[];
  mark: KeyMark;
  kind: "key" | "uses" | "panel" | "elsewhere";
  target?: KeyTarget;
  uses?: KeyId;
  opens?: AppSettingsSection;
  /** Set up on the Apps page instead of a Settings section. */
  plugins?: "apps" | "mcp";
  /** A sub-heading inside its section. */
  group?: KeyGroupId;
  /** One of the first rows of its section, in a two-column row on wide windows. */
  top?: boolean;
  whereKey?: LocaleKey;
  status?: (config: ConfigStatus) => SavedState;
}

function flag(saved: SavedKey | undefined): SavedState {
  return { configured: saved?.configured === true, ...(saved?.configured && saved.last4 ? { last4: saved.last4 } : {}) };
}

type TopLevelKey = "openai" | "openrouter" | "xai" | "mistral" | "cerebras" | "groq" | "greenference" | "meta" | "deepseek" | "treg";

function providerKey(name: TopLevelKey, rest: Omit<KeyTarget, "patch" | "saved">): KeyTarget {
  return { patch: (value) => ({ [name]: { key: value } }), saved: (config) => flag(config[name]), ...rest };
}

const OPENAI_SHAPE = /^sk-(proj|svcacct|admin)-/;
const provider = (driverKind: string, preset?: ProviderIconPreset): KeyMark => ({ driverKind, ...(preset ? { preset } : {}) });

/** A China-hosted picture model: saved as the custom picture provider, so "connected" means the saved address is
 * this vendor's — the same host, whether or not the person changed the path or the model. */
function imagePresetEntry(preset: ImagePreset): KeyEntry {
  return {
    id: preset.id, section: "pictures", labelKey: preset.labelKey, purposeKey: preset.purposeKey, name: preset.name,
    env: [], words: preset.words, mark: { icon: Image }, kind: "elsewhere", opens: "engines", whereKey: "keys.where.imageModels",
    status: (config) => {
      const image = config.imageGen;
      return { configured: image !== undefined && image.configured && image.provider === "custom" && sameHost(image.customUrl, preset.baseUrl) };
    },
  };
}

/** Two addresses on one vendor: the stored connection is that vendor's whatever path or model was typed. */
function sameHost(saved?: string, preset?: string): boolean {
  try { return Boolean(saved && preset) && new URL(saved!).hostname.toLowerCase() === new URL(preset!).hostname.toLowerCase(); } catch { return false; }
}

export const KEY_CATALOG: readonly KeyEntry[] = [
  { id: "openai", section: "ai", labelKey: "keys.openai.label", purposeKey: "keys.purpose.openai", name: "OpenAI", env: ["MB_OPENAI_API_KEY"],
    words: ["openai", "chatgpt", "gpt", "live calls"], mark: provider("openai-compat", "openai"), kind: "key",
    target: providerKey("openai", { placeholder: "sk-…", href: "https://platform.openai.com/api-keys", test: "openai", analytics: "openai", shape: OPENAI_SHAPE, noteKey: "keys.openai.note" }) },
  { id: "anthropic", section: "ai", labelKey: "keys.anthropic.label", purposeKey: "keys.purpose.anthropic", name: "Anthropic", env: ["MB_ANTHROPIC_API_KEY"],
    words: ["anthropic", "claude"], mark: provider("claudeAgent", "anthropic"), kind: "key",
    target: { patch: (value, firstKey) => ({ anthropic: { key: value, ...(firstKey && value ? { everyClaudeBot: false } : {}) } }), saved: (config) => flag(config.anthropic),
      placeholder: "sk-ant-…", href: "https://console.anthropic.com/settings/keys", test: "anthropic", analytics: "anthropic", shape: /^sk-ant-/ } },
  { id: "xai", section: "ai", labelKey: "keys.xai.label", purposeKey: "keys.purpose.xai", name: "xAI", env: ["XAI_API_KEY"],
    words: ["xai", "grok", "pictures", "images"], mark: provider("grok", "xai"), kind: "key",
    target: providerKey("xai", { slot: "xaiApiKey", placeholder: "xai-…", href: "https://console.x.ai", test: "xai", analytics: "xai", shape: /^xai-/ }) },
  { id: "openrouter", section: "ai", labelKey: "keys.openrouter.label", purposeKey: "keys.purpose.openrouter", name: "OpenRouter", env: ["MB_OPENROUTER_API_KEY"],
    words: ["openrouter", "router", "models"], mark: provider("openai-compat", "openrouter"), kind: "key",
    target: providerKey("openrouter", { placeholder: "sk-or-v1-…", href: "https://openrouter.ai/keys", test: "openrouter", analytics: "openrouter", shape: /^sk-or-/ }) },
  { id: "mistral", section: "ai", labelKey: "keys.mistral.label", purposeKey: "keys.purpose.mistral", name: "Mistral", env: ["MISTRAL_API_KEY"],
    words: ["mistral"], mark: provider("mistral", "mistral"), kind: "key",
    target: providerKey("mistral", { placeholder: "…", placeholderKey: "keys.mistral.placeholder", href: "https://console.mistral.ai/api-keys", test: "mistral", analytics: "mistral" }) },
  { id: "cerebras", section: "ai", labelKey: "keys.cerebras.label", purposeKey: "keys.purpose.cerebras", name: "Cerebras", env: ["CEREBRAS_API_KEY"],
    words: ["cerebras", "fast"], mark: provider("cerebras"), kind: "key",
    target: providerKey("cerebras", { placeholder: "csk-…", href: "https://cloud.cerebras.ai/", test: "cerebras", analytics: "cerebras", shape: /^csk-/ }) },
  { id: "groq", section: "ai", labelKey: "keys.groq.label", purposeKey: "keys.purpose.groq", name: "Groq", env: ["MB_GROQ_API_KEY"],
    words: ["groq", "fast"], mark: provider("groq"), kind: "key",
    target: providerKey("groq", { placeholder: "gsk_…", href: "https://console.groq.com/keys", test: "groq", analytics: "groq", shape: /^gsk_/ }) },
  { id: "greenference", section: "ai", labelKey: "keys.greenference.label", purposeKey: "keys.purpose.greenference", name: "Greenference", env: ["MB_GREENFERENCE_API_KEY"],
    words: ["greenference", "green", "open models"], mark: provider("greenference"), kind: "key",
    target: providerKey("greenference", { placeholder: "…", placeholderKey: "keys.greenference.placeholder", href: "https://greenference.com/dashboard/tokens", test: "greenference", analytics: "greenference" }) },
  { id: "meta", section: "ai", labelKey: "keys.meta.label", purposeKey: "keys.purpose.meta", name: "Meta", env: ["MB_META_API_KEY"],
    words: ["meta", "muse", "llama"], mark: provider("meta", "meta"), kind: "key",
    target: providerKey("meta", { placeholder: "LLM|…", href: "https://dev.meta.ai/docs/authentication", test: "meta", analytics: "meta", shape: /^LLM\|/ }) },
  { id: "deepseek", section: "ai", labelKey: "keys.deepseek.label", purposeKey: "keys.purpose.deepseek", name: "DeepSeek", env: ["MB_DEEPSEEK_API_KEY"],
    words: ["deepseek", "dsh", "harness"], mark: provider("deepseekAgent", "deepseek"), kind: "key",
    target: providerKey("deepseek", { placeholder: "sk-…", href: "https://platform.deepseek.com/api_keys", analytics: "deepseek" }) },
  { id: "opencodeGo", section: "ai", labelKey: "keys.opencode.label", purposeKey: "keys.purpose.opencodeGo", name: "OpenCode", env: ["OPENCODE_API_KEY"],
    words: ["opencode", "zen", "go"], mark: provider("opencodeGo"), kind: "key",
    target: { patch: (value) => ({ opencodeGo: { apiKey: value } }), slot: "opencodeGoApiKey", saved: (config) => flag(config.opencodeGo),
      placeholder: "…", placeholderKey: "keys.opencode.placeholder", href: "https://opencode.ai/docs/providers/", analytics: "opencode_go" } },
  { id: "opencodeProviders", section: "ai", labelKey: "keys.opencode.otherProviders.title", purposeKey: "keys.purpose.opencodeProviders", name: "OpenCode", env: [],
    words: ["opencode", "venice", "providers", "provider keys"], mark: provider("opencodeGo"), kind: "panel",
    status: (config) => ({ configured: (config.opencodeGo?.providerKeys?.length ?? 0) > 0 }) },
  { id: "lmStudio", section: "servers", labelKey: "lmStudio.title", purposeKey: "keys.purpose.lmStudio", name: "LM Studio", env: [],
    words: ["lm studio", "lmstudio", "llm studio", "local", "bionic"], mark: { icon: Server }, kind: "panel" },
  { id: "openaiCompat", section: "ai", group: "otherClients", labelKey: "keys.openaiCompat.label", purposeKey: "keys.purpose.openaiCompat", name: "OpenAI-compatible", env: ["OPENAI_COMPAT_API_KEY", "OPENAI_COMPAT_URL"],
    words: ["openai-compatible", "openai compatible", "ollama", "together", "gemini", "google ai studio", "base url", "server", "endpoint"], mark: { icon: Server }, kind: "key",
    target: { patch: (value) => ({ openaiCompat: { key: value } }), saved: (config) => flag(config.openaiCompat), placeholder: "…", placeholderKey: "keys.openaiCompat.placeholder",
      href: "https://platform.openai.com/docs/api-reference", test: "openaiCompat", analytics: "openai_compat" } },
  { id: "liveDomestic", section: "voice", group: "calls", labelKey: "keys.liveDomestic.label", purposeKey: "keys.purpose.liveDomestic", name: "Live", env: [],
    words: ["moss", "moss-live", "通义", "qwen", "豆包", "火山", "智谱", "glm", "minimax", "讯飞", "实时语音", "realtime"], mark: { icon: AudioLines }, kind: "uses", uses: "liveKey" },
  { id: "liveCalls", section: "voice", group: "calls", labelKey: "call.live.key", purposeKey: "keys.purpose.liveCalls", name: "OpenAI", env: [],
    words: ["openai", "live calls", "calls", "voice", "talk", "gpt-live"], mark: { icon: Phone }, kind: "uses", uses: "openai" },
  { id: "liveKey", section: "voice", group: "calls", labelKey: "keys.label.liveKey", purposeKey: "keys.purpose.liveKey", name: "OpenAI", env: ["MB_OPENAI_LIVE_KEY"],
    words: ["openai", "live calls", "calls", "voice", "gpt-live", "azure", "foundry"], mark: { icon: Phone }, kind: "key",
    target: { patch: (value) => ({ live: { key: value } }), slot: "openaiLiveKey",
      saved: (config) => flag(config.savedKeys?.openaiLiveKey ?? { configured: config.live?.keySource === "live" }),
      placeholder: "sk-…", href: "https://platform.openai.com/api-keys", analytics: "openai_live", shape: OPENAI_SHAPE, noteKey: "keys.liveKey.domesticNote" } },
  // Native Seeduplex uses a Speech API key, not the OpenAI-compatible Live key. Desktop stores it in its own
  // encrypted slot. It is selected through shownKeyEntry("liveKey", …) rather than listed as a second input row.
  // Registering it here keeps the encrypted-store inventory complete without changing the visible key list.
  { id: "volcengineLiveKey", section: "voice", group: "calls", labelKey: "keys.label.liveKey", purposeKey: "keys.purpose.liveKey", name: "豆包 Seeduplex", env: ["MB_VOLCENGINE_LIVE_KEY"],
    words: [], mark: { icon: Phone }, kind: "panel" },
  { id: "elevenlabs", section: "voice", group: "speech", labelKey: "keys.label.elevenlabs", purposeKey: "keys.purpose.elevenlabs", name: "ElevenLabs", env: ["MB_TTS_KEY"],
    words: ["elevenlabs", "eleven labs", "voice", "voices", "speech", "tts"], mark: { icon: AudioLines }, kind: "key",
    target: { patch: (value) => ({ tts: { key: value } }), slot: "ttsKey", verifiedOnSave: true,
      saved: (config) => ({ ...flag(config.savedKeys?.ttsKey ?? { configured: config.tts?.provider === "elevenlabs" && config.tts.configured && !config.tts.included }),
        ...(config.tts?.included ? { included: true } : {}) }),
      placeholder: "sk_…", href: "https://elevenlabs.io/app/settings/api-keys", analytics: "elevenlabs", shape: /^sk_/, noteKey: "keys.elevenlabs.domesticNote" } },
  { id: "geminiTts", section: "voice", group: "speech", labelKey: "keys.label.geminiTts", purposeKey: "keys.purpose.geminiTts", name: "Gemini", env: ["MB_GEMINI_API_KEY"],
    words: ["google", "gemini", "speech", "voice", "tts"], mark: { icon: AudioLines }, kind: "key",
    target: { patch: (value) => ({ tts: { geminiKey: value } }), slot: "geminiTtsKey",
      saved: (config) => flag(config.savedKeys?.geminiTtsKey), placeholderKey: "voice.gemini.keyPlaceholder", placeholder: "...",
      href: "https://aistudio.google.com/api-keys", analytics: "gemini_tts", noteKey: "keys.geminiTts.domesticNote" } },
  { id: "fishAudio", section: "voice", group: "speech", labelKey: "keys.label.fishAudio", purposeKey: "keys.purpose.fishAudio", name: "Fish Audio", env: ["MB_FISH_AUDIO_API_KEY"],
    words: ["fish", "fish audio", "voice", "voices", "speech", "tts"], mark: { icon: AudioLines }, kind: "key",
    target: { patch: (value) => ({ tts: { fishKey: value } }), slot: "fishAudioKey", verifiedOnSave: true,
      saved: (config) => flag(config.savedKeys?.fishAudioKey ?? { configured: config.tts?.provider === "fish" && config.tts.configured }),
      placeholder: "…", placeholderKey: "voice.fish.keyPlaceholder", href: "https://fish.audio/app/api-keys/", analytics: "fish_audio" } },
  // MOSS speech: the same vendor key that runs live calls, in the slot speech reads.
  { id: "mossVoice", section: "voice", group: "speech", labelKey: "keys.label.mossVoice", purposeKey: "keys.purpose.mossVoice", name: "MOSS", env: ["MB_MOSS_TTS_KEY"],    words: ["moss", "mosi", "语音", "speech", "tts", "voice"], mark: { icon: AudioLines }, kind: "key",
    target: { patch: (value) => ({ tts: { mossKey: value } }), slot: "mossTtsKey",
      saved: (config) => flag(config.savedKeys?.mossTtsKey ?? { configured: config.tts?.provider === "moss" && config.tts.configured }),
      placeholder: "sk-…", placeholderKey: "voice.moss.keyPlaceholder", href: "https://platform.moss.cn/console", analytics: "moss_tts" } },
  // The OpenAI-compatible speech endpoint saved under Voice: a local server has no key, an aggregated gateway wants one.
  { id: "ttsCompat", section: "voice", group: "speech", labelKey: "keys.label.ttsCompat", purposeKey: "keys.purpose.ttsCompat", name: "OpenAI-compatible", env: ["MB_TTS_COMPAT_KEY"],
    words: ["openai-compatible", "speech", "tts", "gateway", "aggregate", "mengbot", "base url", "endpoint"], mark: { icon: AudioLines }, kind: "key",
    target: { patch: (value) => ({ tts: { compatKey: value } }), slot: "ttsCompatKey",
      saved: (config) => flag(config.savedKeys?.ttsCompatKey),
      placeholder: "sk-…", href: "https://mengbot.com.cn/docs/capabilities", analytics: "openai_speech" } },
  // The OpenAI-compatible transcription endpoint saved under Voice; the gateway and MOSS are the two providers.
  { id: "transcribeCompat", section: "voice", group: "speech", labelKey: "keys.label.transcribeCompat", purposeKey: "keys.purpose.transcribeCompat", name: "OpenAI-compatible", env: ["MB_TRANSCRIBE_KEY"],
    words: ["openai-compatible", "transcribe", "transcription", "asr", "speech to text", "gateway", "mengbot"], mark: { icon: AudioLines }, kind: "key",
    target: { patch: (value) => ({ transcribe: { key: value } }), slot: "transcribeCompatKey",
      saved: (config) => flag(config.savedKeys?.transcribeCompatKey),
      placeholder: "sk-…", href: "https://mengbot.com.cn/docs/capabilities", analytics: "openai_transcribe" } },
  { id: "mengbotCloud", section: "computers", labelKey: "keys.mengbotCloud.label", purposeKey: "keys.mengbotCloud.purpose", name: "MengBot Cloud", env: [],
    words: ["mengbot", "cloud", "hosted", "server", "address", "云端", "服务器"], mark: { icon: Cloud }, kind: "panel" },
  { id: "box", section: "computers", labelKey: "keys.boat.label", purposeKey: "keys.purpose.box", name: "boat.dev", env: ["BOX_TOKEN"],
    words: ["boat", "box", "cloud desktop", "cloud computer", "computer", "sandbox"], mark: { icon: Monitor }, kind: "key",
    target: { patch: (value) => ({ box: { token: value } }), slot: "boxToken", verifiedOnSave: true,
      saved: (config) => ({ ...flag(config.box?.included ? undefined : config.box), ...(config.box?.included ? { included: true } : {}) }),
      placeholder: "boat_…", href: "https://docs.boat.dev/api-keys", analytics: "boat", shape: /^(boat|box)_/, warningKey: "keys.boat.warning", noteKey: "keys.boat.domesticNote" } },
  { id: "vps", section: "computers", labelKey: "keys.vps.label", purposeKey: "keys.purpose.vps", name: "VPS", env: [],
    words: ["vps", "ssh", "server", "self-hosted", "computer", "docker"], mark: { icon: Server }, kind: "panel",
    status: (config) => ({ configured: config.vps?.configured === true }) },
  { id: "bitwarden", section: "computers", labelKey: "settings.logins.bitwarden.title", purposeKey: "keys.purpose.bitwarden", name: "Bitwarden", env: [],
    words: ["bitwarden", "vaultwarden", "vault", "passwords", "logins"], mark: { icon: LockKeyhole }, kind: "elsewhere",
    opens: "logins", whereKey: "keys.where.logins" },
  { id: "mengbotProtocol", section: "apps", labelKey: "keys.mengbotProtocol.label", purposeKey: "keys.mengbotProtocol.purpose", name: "MengBot", env: [],
    words: ["mengbot", "protocol", "cloud", "address", "协议", "云端"], mark: { icon: Blocks }, kind: "panel", top: true },
  { id: "mcp", section: "apps", labelKey: "keys.mcp.label", purposeKey: "keys.mcp.purpose", name: "MCP", env: [],
    words: ["mcp", "model context protocol", "servers", "tools", "服务器", "工具"], mark: { icon: Server }, kind: "elsewhere",
    plugins: "mcp", whereKey: "keys.where.mcp", top: true },
  { id: "composio", section: "apps", labelKey: "keys.composio.label", purposeKey: "keys.purpose.composio", name: "Composio", env: ["COMPOSIO_API_KEY"],
    words: ["composio", "connected apps", "apps", "gmail", "slack", "github", "notion", "self-host"], mark: { icon: Blocks }, kind: "key",
    target: { patch: (value) => ({ composio: { apiKey: value } }), slot: "composioApiKey", verifiedOnSave: true,
      saved: (config) => ({ ...flag((config.composio?.mode ?? "self-hosted") === "self-hosted" ? config.composio : undefined),
        ...(config.composio?.mode === "managed" ? { included: true } : {}) }),
      placeholder: "ak_…", href: "https://dashboard.composio.dev", analytics: "composio", shape: /^ak_/, noteKey: "keys.composio.domesticNote" } },
  { id: "treg", section: "apps", labelKey: "keys.treg.label", purposeKey: "keys.purpose.treg", name: "treg", env: ["MB_TREG_KEY"],
    words: ["treg", "research", "x", "twitter", "companies", "people", "funding", "news"], mark: { icon: Search }, kind: "key",
    target: { ...providerKey("treg", { slot: "tregApiKey", placeholder: "…", placeholderKey: "keys.treg.placeholder", href: "https://treg.to", test: "treg", analytics: "treg", noteKey: "keys.treg.domesticNote" }),
      saved: (config) => ({ ...flag(config.treg), ...(config.xResearch?.included && !config.treg?.configured ? { included: true } : {}) }) } },
  { id: "postiz", section: "apps", labelKey: "keys.postiz.label", purposeKey: "keys.purpose.postiz", name: "Postiz", env: ["MB_POSTIZ_API_KEY"],
    words: ["postiz", "social", "social media", "posts", "schedule", "linkedin", "instagram", "x", "twitter"], mark: { icon: CalendarClock }, kind: "key",
    target: { patch: (value) => ({ postiz: { key: value } }), slot: "postizApiKey", verifiedOnSave: true, saved: (config) => flag(config.postiz),
      placeholder: "…", placeholderKey: "keys.postiz.placeholder", href: "https://platform.postiz.com/settings", analytics: "postiz", noteKey: "keys.postiz.domesticNote" } },
  // The decision and extraction model keeps one home: Settings → Judgement and extraction. These three keys are
  // stored there, so this row only points at it.
  { id: "deciderHelper", section: "decisions", labelKey: "keys.deciderHelper.label", purposeKey: "keys.deciderHelper.purpose", name: "Judgement and extraction",
    env: ["MB_JEV_API_KEY", "MB_OPENROUTER_DECIDER_KEY", "MB_WORKERS_AI_TOKEN"],
    words: ["jev", "typesafe", "openrouter", "cloudflare", "workers ai", "decisions", "extraction", "helper", "judgement", "判断", "提取"],
    mark: { icon: Zap }, kind: "panel",
    status: (config) => flag(config.decider) },
  // Pictures: their own section, so a picture connection is never mixed up with the judgement model.
  ...IMAGE_PRESETS.map(imagePresetEntry),
  { id: "imageOpenai", section: "pictures", labelKey: "keys.label.imageOpenai", purposeKey: "keys.purpose.imageOpenai", name: "OpenAI", env: ["MB_OPENAI_IMAGE_KEY"],
    words: ["openai", "image", "images", "pictures", "avatar", "gpt image"], mark: { icon: Image }, kind: "key",
    target: { patch: (value) => ({ imageGen: { key: value } }), slot: "openaiImageApiKey",
      saved: (config) => flag(config.savedKeys?.openaiImageApiKey ?? { configured: config.imageGen?.openaiConfigured === true }),
      placeholder: "sk-…", href: "https://platform.openai.com/api-keys", analytics: "openai_image", shape: OPENAI_SHAPE } },
  // Video is configured beside the picture connections, in Settings → AI; this row only points there.
  { id: "videoModel", section: "pictures", labelKey: "keys.label.videoModel", purposeKey: "keys.purpose.videoModel", name: "Video",
    env: ["MB_VIDEO_API_KEY"], words: ["video", "视频", "clip", "seedance", "sora"],
    mark: { icon: Film }, kind: "elsewhere", opens: "engines", whereKey: "keys.where.videoModel",
    status: (config) => flag(config.videoGen) },
  { id: "imageCustom", section: "pictures", labelKey: "keys.label.imageCustom", purposeKey: "keys.purpose.imageCustom", name: "Custom", env: ["MB_CUSTOM_IMAGE_KEY"],
    words: ["image", "images", "pictures", "avatar", "custom", "custom endpoint"], mark: { icon: Fingerprint }, kind: "elsewhere",
    opens: "engines", whereKey: "keys.where.imageModels",
    status: (config) => flag(config.savedKeys?.customImageApiKey ?? { configured: config.imageGen?.customKeyConfigured === true }) },
];

export function keyEntry(id: KeyId): KeyEntry {
  const entry = KEY_CATALOG.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`no key ${id}`);
  return entry;
}

/** With Azure OpenAI chosen for Live calls, the row for their key is about the Azure resource: required, and no OpenAI key. */
export function shownKeyEntry(id: KeyId, config: ConfigStatus | null | undefined): KeyEntry {
  const entry = keyEntry(id);
  if (id === "liveKey" && config?.live?.provider === "volcengine" && entry.target) {
    // Seeduplex has its own Speech API key. On desktop it must use its own OS-store slot; the generic slot is
    // mirrored into MB_OPENAI_LIVE_KEY, which native calls deliberately never use.
    const { shape: _openAiShape, href: _openAiHref, noteKey: _openAiNote, ...target } = entry.target;
    return { ...entry, name: "豆包 Seeduplex", target: { ...target, slot: "volcengineLiveKey", patch: (value) => ({ live: { volcengineKey: value } }),
      saved: (current) => flag(current.savedKeys?.volcengineLiveKey), placeholder: "API Key" } };
  }
  if (id !== "liveKey" || config?.live?.provider !== "azure" || !entry.target) return entry;
  const { shape: _openAiShape, ...target } = entry.target;
  return { ...entry, name: "Azure OpenAI", labelKey: "call.live.azureKeyField", purposeKey: "keys.purpose.liveKeyAzure", target: { ...target, placeholder: "…", href: "https://portal.azure.com" } };
}

export function keySection(entry: KeyEntry) {
  return KEY_SECTIONS.find((section) => section.id === entry.section)!;
}

export function savedState(entry: KeyEntry, config: ConfigStatus | null | undefined): SavedState {
  if (!config) return { configured: false };
  if (entry.uses) return savedState(keyEntry(entry.uses), config);
  return entry.target?.saved(config) ?? entry.status?.(config) ?? { configured: false };
}

export function keyMatches(entry: KeyEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [t(entry.labelKey), t(entry.purposeKey), t(keySection(entry).titleKey), entry.name, ...entry.words].some((part) => part.toLowerCase().includes(q));
}

export function looksLikeOtherKey(entry: KeyEntry, value: string): KeyEntry | null {
  const key = value.trim();
  const own = entry.uses ? keyEntry(entry.uses) : entry;
  if (!key || own.target?.shape?.test(key)) return null;
  return KEY_CATALOG.find((other) => other.name !== own.name && other.target?.shape?.test(key)) ?? null;
}

const INSTANCE_KEYS: Readonly<Record<string, KeyId>> = {
  openai: "openai", claudeApi: "anthropic", xaiApi: "xai", grok: "xai", openrouter: "openrouter", mistral: "mistral", cerebras: "cerebras",
  groq: "groq", greenference: "greenference", meta: "meta", deepseek: "deepseek", opencodeGo: "opencodeGo", openaiCompat: "openaiCompat",
};

export function keyForInstance(instanceId: string | undefined): KeyId | undefined {
  return instanceId ? INSTANCE_KEYS[instanceId] : undefined;
}
