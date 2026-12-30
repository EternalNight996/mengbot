// One vendor, one key, every capability: the bundles behind "MengBot 聚合". A person picks a vendor and this table
// fills the address and model each capability calls, so chat, images, video, speech and realtime never get configured
// one by one. Traffic still goes straight to the vendor; only the defaults are aggregated here.
//
// Addresses and models are the vendors' published ones, checked against their own model lists where an API exists
// (MOSS: GET /v1/models; Ark: /api/v3/models needs an ordinary ARK key). Price is deliberately not here: it lives in
// the price list, and a vendor without published prices says so instead of showing a number.

import { rechargeUrl } from "../../shared/account-endpoints.mjs";

export type Capability = "chat" | "image" | "video" | "tts" | "asr" | "realtime" | "decision";

export const CAPABILITIES: readonly Capability[] = ["chat", "image", "video", "tts", "asr", "realtime", "decision"];

/** How a capability's requests authenticate: a bearer key, or a pair the vendor issues for its own console. */
export type AuthKind = "bearer" | "app-id-and-token";

export interface CapabilityDefault {
  /** The base address the app appends its own path to (…/chat/completions, /images/generations, …). */
  baseUrl: string;
  /** The vendor's model id the app uses unless the person picks another from the live list. */
  model: string;
  auth: AuthKind;
  /** Which endpoint family the vendor speaks, when a capability has more than one (video: "ark-task" | "openai-video").
   * Absent means the app's default for that capability. */
  protocol?: string;
  /** Words for the settings row: why this capability needs more than a key, or which endpoint family it uses. */
  note?: string;
  /** How the vendor charges, when it charges per unit rather than per token (our gateway: dreamcoin per image,
   * per task, per thousand characters). Absent means "the vendor's own token pricing applies". */
  price?: CapabilityPrice;
  /** The same capability offered at more than one price point — pictures are the case today: a cheap fast model
   * and a quality one. The first entry is the default; `model` above stays the default's model. */
  tiers?: readonly CapabilityTier[];
  /** Every model id the gateway says this capability can serve. The first one is the default. */
  models?: readonly string[];
  /** Voices a speech capability will accept, so the picker does not need a second request. */
  voices?: readonly CapabilityVoice[];
  /** Per-model prices from the gateway catalogue (speech capabilities price each model separately). */
  modelPrices?: Readonly<Record<string, CapabilityPrice>>;
  /** Voices each speech model accepts; a model absent here falls back to the capability-level `voices`. */
  modelVoices?: Readonly<Record<string, readonly CapabilityVoice[]>>;
  /** Output formats each speech model supports, when the gateway declares them. */
  modelFormats?: Readonly<Record<string, readonly string[]>>;
  /** Per-model transport, when one capability is served by several endpoint families (realtime relays).
   * Keyed by the gateway's model id; only `available: true` from the gateway counts as routable. */
  modelRoutes?: Readonly<Record<string, CapabilityModelRoute>>;
}

/** What the gateway declares for one model inside a multi-transport capability (`model_routes` / `relays`). */
export interface CapabilityModelRoute {
  /** Endpoint family the gateway forwards for this model: "moss-live", "seeduplex", "seed-realtime", "openai-ws", … */
  protocol: string;
  /** Gateway driver id (`seeduplex`, `moss-live`, `volc-realtime`, …) when the catalogue declared it. */
  driver?: string;
  /** Gateway engine id (`volc`, `moss`, `volc-realtime`, …) when the catalogue declared it. */
  engine?: string;
  /** Gateway-relative relay path, e.g. "/api/v1/realtime/volc-duplex". Never an absolute URL. */
  path?: string;
  /** Model id the vendor protocol carries in its own first frame (Seeduplex `session.create.session.model`). */
  wireModel?: string;
  /** Whether the relay accepts camera frames (SeedRealtime true, Seeduplex/MOSS false). */
  supportsVideo?: boolean;
  /** Gateway billing mode declared with the relay (`official_tokens`, `official_voice_video`, `active_standby`). */
  billing?: string;
  /** Gateway-declared availability: only an explicit `true` counts. */
  available: boolean;
  /** Gateway's reason when the route is not available (for example the upstream resource is not granted). */
  reason?: string;
}

/** A per-unit price, in the vendor's own unit (dreamcoin for our gateway) and the money it equals. */
export interface CapabilityPrice {
  /** "image" | "task" | "1k_chars" — what one charge buys. */
  unit: string;
  points: number;
  cny?: number;
  /** When the charge lands: "成功响应" today, i.e. only a successful call is billed. */
  chargedOn?: string;
  /** "mengbot-own" means we set the price because the upstream reports no amount. */
  source?: string;
}

export interface CapabilityTier {
  id: string;
  label: string;
  model: string;
  points: number;
  cny?: number;
}

export interface CapabilityVoice {
  id: string;
  label: string;
}

/** A model family a vendor lists that this client has no setting for yet (embedding, 3-D). It is recorded here so
 * the catalogue does not lose it, but it never becomes a Capability row, a settings field or a config patch. */
export interface CatalogOnlyModel {
  /** What kind of model it is, in the vendor's own terms; `Capability` has no id for these yet. */
  kind: "embedding" | "3d";
  /** The vendor's model id, as GET …/models returns it. */
  model: string;
  /** Further ids of the same kind worth keeping beside the first. */
  also?: readonly string[];
  /** Why it stays catalog-only, and whether this account has opened it. */
  note: string;
}

/** One gateway-published use-case group (mengbot.use_case.v1). Titles/models/order are data, never inferred. */
export interface VendorUseCase {
  id: string;
  order?: number;
  title?: string;
  kind?: string;
  description?: string;
  models?: readonly string[];
  role?: string;
  apiCapability?: string;
  realtimeApi?: string;
  realtimeApis?: readonly string[];
  protocols?: readonly string[];
  voiceFrontends?: readonly string[];
}

export interface VendorBundle {
  id: string;
  name: string;
  keyUrl: string;
  docsUrl: string;
  capabilities: Partial<Record<Capability, CapabilityDefault>>;
  /** Models the vendor lists that no client setting can use yet; see CatalogOnlyModel. */
  catalogOnly?: readonly CatalogOnlyModel[];
  /** Gateway-declared purpose/use-case groups for realtime and action models. */
  useCases?: readonly VendorUseCase[];
}

/** Our own gateway. It is first because it is the one vendor that asks only for a subscription or dreamcoin balance,
 * and because its capability list is the one the remote catalogue can grow at runtime: what is listed here is the
 * part we can promise without asking the gateway (chat and judgement, the two capabilities the TokenHub channel
 * already serves). Everything else — pictures, clips, speech, transcription, live calls — arrives from
 * GET /v1/catalog once the gateway has a channel that really supports it, so this table never claims a model id we
 * have not seen. */
export const OWN_GATEWAY_BUNDLE_ID = "mengbot";

export const VENDOR_BUNDLES: readonly VendorBundle[] = [
  {
    id: OWN_GATEWAY_BUNDLE_ID,
    name: "MengBot 聚合（自建）",
    // Unified account centre (wallet / keys). Legacy paywall subscriptions are closed after the cutover.
    keyUrl: rechargeUrl(),
    docsUrl: "https://mengbot.com.cn/docs/capabilities",
    capabilities: {
      chat: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash", auth: "bearer", note: "一把钥匙；模型清单由网关 /v1/models 提供" },
      decision: { baseUrl: "https://apikey.mengbot.com.cn/api/v1", model: "mengbot-deepseek-flash", auth: "bearer", note: "同一把钥匙，JSON 约束模式" },
    },
  },
  {
    id: "moss",
    name: "MOSS（蚂蚁/摩斯）",
    keyUrl: "https://platform.moss.cn/console",
    docsUrl: "https://platform.moss.cn/docs",
    capabilities: {
      chat: { baseUrl: "https://api.mosi.cn/v1", model: "nex-n2.6", auth: "bearer" },
      tts: { baseUrl: "https://api.mosi.cn/v1", model: "moss-tts-1.5-flash", auth: "bearer" },
      asr: { baseUrl: "https://api.mosi.cn/v1", model: "moss-transcribe-1.0", auth: "bearer" },
      realtime: { baseUrl: "wss://api.mosi.cn/v1/realtime", model: "moss-live-1.0", auth: "bearer" },
    },
  },
  {
    id: "ark",
    name: "火山方舟（豆包）",
    keyUrl: "https://console.volcengine.com/ark",
    docsUrl: "https://www.volcengine.com/docs/82379",
    // 模型 ID 来源：GET https://ark.cn-beijing.volces.com/api/v3/models，2026-11-25 13:15 返回 55 个 ID。
    // 2026-11-25 14:04 真 key 探针：账号只开通了 3 个对话模型（261017 / economy-261017 / 260910，均 200）；
    // doubao-seed-2-1-pro-260915 等对话模型，以及图片/视频模型，均 404 ModelNotOpen。
    // 未开通的不进任何可选列表；图片/视频保留 ID 只作预设，注释写明实测状态，开通后去掉标注。
    // 3D（doubao-seed3d-2-0-260328 等）在这 55 个 ID 里，但客户端没有 3D 能力位，本次不登记、不接线。
    // embedding 同样没有客户端设置位，只写进 catalogOnly，供以后接。
    capabilities: {
      chat: { baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "deepseek-v4-1-flash-261017", auth: "bearer" },
      // 同一把 ARK key，用已开通的 261017 做 JSON 判断/抽取；JSON 约束模式尚未单独实测。
      decision: { baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "deepseek-v4-1-flash-261017", auth: "bearer", note: "同一把 ARK key，用已开通的 261017；JSON 约束模式未单独实测" },
      // 未开通：2026-11-25 14:04 真 key 实测 404 ModelNotOpen，开通后去掉标注。
      image: { baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seedream-5-0-pro-260628", auth: "bearer", note: "2026-11-25 实测 404 ModelNotOpen（未开通）；Agent Plan 的 key 只能走 …/api/plan/v3，且只有 seedream 5.0 flash（doubao-seedream-5-0-flash-260915）" },
      // 未开通：2026-11-25 14:04 真 key 实测 404 ModelNotOpen，开通后去掉标注。
      video: { baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-seedance-2-5-260628", auth: "bearer", note: "2026-11-25 实测 404 ModelNotOpen（未开通）；视频是异步任务：POST /contents/generations/tasks 后轮询" },
      // 语音/实时通话要火山语音控制台的 App ID + Access Token，和 ARK key 不是一套凭证；旧占位 ID
      // “doubao-realtime”不在 55 个 ARK ID 里，已删掉，不写假 ID，本版也不填任何配置。
      realtime: { baseUrl: "wss://openspeech.bytedance.com/api/v3/realtime/dialogue", model: "", auth: "app-id-and-token", note: "语音与实时通话走火山语音控制台的 App ID + Access Token，不是方舟 ARK key；本版不接入，也不收集这对凭据。" },
    },
    // 客户端没有 embedding 设置入口：只登记 /models 返回的 ID，不接进任何配置。
    // 2026-11-25 未实测这些 ID 的开通状态，不能当成已开通。
    catalogOnly: [
      {
        kind: "embedding",
        model: "doubao-embedding-large-text-250515",
        also: ["doubao-embedding-vision-251215", "doubao-embedding-large-text-240915", "doubao-embedding-text-240715"],
        note: "客户端暂无 embedding 设置入口，只登记不接线；2026-11-25 未实测开通状态。",
      },
    ],
  },
  {
    id: "dashscope",
    name: "阿里百炼（通义）",
    keyUrl: "https://bailian.console.aliyun.com/",
    docsUrl: "https://help.aliyun.com/zh/model-studio/",
    capabilities: {
      chat: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus", auth: "bearer" },
      image: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "wanx2.1-t2i-turbo", auth: "bearer" },
      tts: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-tts", auth: "bearer" },
      asr: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen3-asr-flash", auth: "bearer" },
      realtime: { baseUrl: "wss://dashscope.aliyuncs.com/api-ws/v1/realtime", model: "qwen3-omni-flash-realtime", auth: "bearer" },
      decision: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus", auth: "bearer" },
    },
  },
  {
    id: "zhipu",
    name: "智谱 GLM",
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    docsUrl: "https://docs.bigmodel.cn/",
    capabilities: {
      chat: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", auth: "bearer" },
      image: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "cogview-3-flash", auth: "bearer" },
      asr: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-asr", auth: "bearer" },
      realtime: { baseUrl: "wss://open.bigmodel.cn/api/paas/v4/realtime", model: "glm-realtime", auth: "bearer" },
      decision: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash", auth: "bearer" },
    },
  },
  {
    id: "siliconflow",
    name: "硅基流动",
    keyUrl: "https://cloud.siliconflow.cn/account/ak",
    docsUrl: "https://docs.siliconflow.cn/",
    capabilities: {
      chat: { baseUrl: "https://api.siliconflow.cn/v1", model: "deepseek-ai/DeepSeek-V3", auth: "bearer" },
      image: { baseUrl: "https://api.siliconflow.cn/v1", model: "Kwai-Kolors/Kolors", auth: "bearer" },
      asr: { baseUrl: "https://api.siliconflow.cn/v1", model: "FunAudioLLM/SenseVoiceSmall", auth: "bearer" },
    },
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    keyUrl: "https://platform.deepseek.com/api_keys",
    docsUrl: "https://api-docs.deepseek.com/",
    capabilities: {
      chat: { baseUrl: "https://api.deepseek.com", model: "deepseek-flash", auth: "bearer" },
      decision: { baseUrl: "https://api.deepseek.com", model: "deepseek-flash", auth: "bearer" },
    },
  },
];

export function vendorBundle(id: string | undefined | null): VendorBundle | undefined {
  const wanted = id?.trim();
  return wanted ? VENDOR_BUNDLES.find((bundle) => bundle.id === wanted) : undefined;
}

/** What one vendor offers, in the words the settings row shows: "chat, image, video, realtime". */
export function capabilityLine(bundle: VendorBundle): string {
  return CAPABILITIES.filter((capability) => bundle.capabilities[capability]).join(", ");
}

/** The capabilities a bundle cannot serve, so the row can say "not this one" instead of leaving a blank. */
export function missingCapabilities(bundle: VendorBundle): Capability[] {
  return CAPABILITIES.filter((capability) => !bundle.capabilities[capability]);
}

/** Why a capability needs more than one key, when it does. */
export function capabilityNote(bundle: VendorBundle, capability: Capability): string | undefined {
  const entry = bundle.capabilities[capability];
  if (!entry) return undefined;
  if (entry.auth === "app-id-and-token") return entry.note ?? "Needs the vendor's App ID and Access Token, not just an API key.";
  return entry.note;
}
