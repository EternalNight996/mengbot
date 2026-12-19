import type { LocaleKey } from "@/locales";
import { imagePreset, type ImagePresetId as SharedImagePresetId } from "@/lib/image-presets";
import { rechargeUrl } from "../../../shared/account-endpoints.mjs";

/** One China-hosted preset on the keys page: the address and model its vendor documents, plus where to get a key.
 * The keys page only presets them — the same `decider` / `imageGen` settings carry them, so nothing else changes. */

export const DECIDER_PRESET_IDS = ["mengbotDecider", "deepseekDecider", "zhipuDecider", "qwenDecider", "moonshotDecider", "minimaxDecider", "hunyuanDecider", "mimoDecider"] as const;
export type DeciderPresetId = (typeof DECIDER_PRESET_IDS)[number];

export interface DeciderPreset {
  id: DeciderPresetId;
  labelKey: LocaleKey;
  purposeKey: LocaleKey;
  /** The vendor's name as people write it, searched alongside the labels. */
  name: string;
  /** The OpenAI-compatible base URL the decision model calls; the server appends `/chat/completions`. */
  baseUrl: string;
  /** The chat model the vendor documents for JSON answers. */
  model: string;
  keyUrl: string;
  words: readonly string[];
}

/** 国内优先：前三家是主力（DeepSeek、Kimi、千问），腾讯与小米紧随其后，再往后才是备选；顺序即界面顺序。 */
export const DECIDER_PRESETS: readonly DeciderPreset[] = [
  {
    // Our own gateway first: one key covers judgement the same way it covers chat, and the model id is the alias the
    // gateway serves, so the screen names it instead of showing a bare model string.
    id: "mengbotDecider",
    labelKey: "keys.domestic.mengbot.label",
    purposeKey: "keys.domestic.mengbot.purpose",
    name: "MengBot",
    baseUrl: "https://apikey.mengbot.com.cn/api/v1",
    model: "mengbot-deepseek-flash",
    // Unified account centre wallet: recharge / create a key there. Legacy paywall subscriptions are closed.
    keyUrl: rechargeUrl(),
    words: ["mengbot", "聚合", "网关", "gateway", "aggregate", "国内", "判断", "提取", "decisions", "extraction", "helper"],
  },
  {
    id: "deepseekDecider",
    labelKey: "keys.domestic.deepseek.label",
    purposeKey: "keys.domestic.deepseek.purpose",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-flash",
    keyUrl: "https://platform.deepseek.com/api_keys",
    words: ["deepseek", "深度求索", "国内", "判断", "提取", "decisions", "extraction", "helper"],
  },
  {
    id: "moonshotDecider",
    labelKey: "keys.domestic.moonshot.label",
    purposeKey: "keys.domestic.moonshot.purpose",
    name: "Moonshot",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "kimi-k3",
    keyUrl: "https://platform.moonshot.cn/console/api-keys",
    words: ["moonshot", "kimi", "月之暗面", "国内", "判断", "decisions", "helper"],
  },
  {
    id: "qwenDecider",
    labelKey: "keys.domestic.qwen.label",
    purposeKey: "keys.domestic.qwen.purpose",
    name: "Qwen",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen3.7-plus",
    keyUrl: "https://bailian.console.aliyun.com/",
    words: ["qwen", "通义", "千问", "dashscope", "aliyun", "阿里", "国内", "判断", "decisions", "helper"],
  },
  {
    id: "hunyuanDecider",
    labelKey: "keys.domestic.hunyuan.label",
    purposeKey: "keys.domestic.hunyuan.purpose",
    name: "Tencent Hunyuan",
    baseUrl: "https://tokenhub.tencentmaas.com/v1",
    model: "hy4-flash",
    keyUrl: "https://cloud.tencent.com/document/product/1823/130058",
    words: ["hunyuan", "混元", "腾讯", "tencent", "国内", "判断", "decisions", "helper"],
  },
  {
    id: "mimoDecider",
    labelKey: "keys.domestic.mimo.label",
    purposeKey: "keys.domestic.mimo.purpose",
    name: "Xiaomi MiMo",
    baseUrl: "https://api.xiaomimimo.com/v1",
    model: "mimo-v2.6-flash",
    keyUrl: "https://platform.xiaomimimo.com/#/console/api-keys",
    words: ["mimo", "小米", "xiaomi", "国内", "判断", "decisions", "helper"],
  },
  {
    id: "zhipuDecider",
    labelKey: "keys.domestic.zhipu.label",
    purposeKey: "keys.domestic.zhipu.purpose",
    name: "Zhipu GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    words: ["zhipu", "智谱", "glm", "bigmodel", "国内", "判断", "decisions", "helper"],
  },
  {
    id: "minimaxDecider",
    labelKey: "keys.domestic.minimax.label",
    purposeKey: "keys.domestic.minimax.purpose",
    name: "MiniMax",
    baseUrl: "https://api.minimaxi.com/v1",
    model: "MiniMax-Text-01",
    keyUrl: "https://platform.minimaxi.com/user-center/basic-information/interface-key",
    words: ["minimax", "国内", "判断", "decisions", "helper"],
  },
];

/** The keys page's picture presets: the shared defaults (src/lib/image-presets.ts), with this page's copy and
 * search words. Addresses and models are never repeated here. */
export const IMAGE_PRESET_IDS = ["wanxImage", "siliconflowImage", "volcengineImage", "volcenginePlanImage"] as const;
export type ImagePresetId = (typeof IMAGE_PRESET_IDS)[number];

export interface ImagePreset {
  id: ImagePresetId;
  labelKey: LocaleKey;
  purposeKey: LocaleKey;
  name: string;
  /** The OpenAI-compatible base URL; the server appends `/images/generations`. */
  baseUrl: string;
  model: string;
  keyUrl: string;
  words: readonly string[];
}

interface ImagePresetText {
  id: ImagePresetId;
  /** The vendor in the shared defaults table. */
  sharedId: SharedImagePresetId;
  labelKey: LocaleKey;
  purposeKey: LocaleKey;
  name: string;
  words: readonly string[];
}

const IMAGE_PRESET_TEXT: readonly ImagePresetText[] = [
  {
    id: "wanxImage",
    sharedId: "wanx",
    labelKey: "keys.domestic.wanx.label",
    purposeKey: "keys.domestic.wanx.purpose",
    name: "Tongyi Wanxiang",
    words: ["wanx", "wanxiang", "通义万相", "万相", "dashscope", "阿里", "图片", "头像", "image", "avatar"],
  },
  {
    id: "siliconflowImage",
    sharedId: "siliconflow",
    labelKey: "keys.domestic.siliconflow.label",
    purposeKey: "keys.domestic.siliconflow.purpose",
    name: "SiliconFlow",
    words: ["siliconflow", "硅基流动", "kolors", "图片", "头像", "image", "avatar"],
  },
  {
    id: "volcengineImage",
    sharedId: "volcengine",
    labelKey: "keys.domestic.volcengine.label",
    purposeKey: "keys.domestic.volcengine.purpose",
    name: "Volcengine Ark",
    words: ["volcengine", "volc", "火山", "方舟", "豆包", "doubao", "seedream", "图片", "头像", "image", "avatar"],
  },
  {
    // The same vendor, the other endpoint: an Agent Plan key only works on /api/plan, and only with the plan's models.
    id: "volcenginePlanImage",
    sharedId: "volcenginePlan",
    labelKey: "keys.domestic.volcenginePlan.label",
    purposeKey: "keys.domestic.volcenginePlan.purpose",
    name: "Volcengine Ark Agent Plan",
    words: ["volcengine", "volc", "火山", "方舟", "agent plan", "套餐", "豆包", "doubao", "seedream", "图片", "头像", "image", "avatar"],
  },
];

export const IMAGE_PRESETS: readonly ImagePreset[] = IMAGE_PRESET_TEXT.map((text) => {
  const defaults = imagePreset(text.sharedId);
  return {
    id: text.id,
    labelKey: text.labelKey,
    purposeKey: text.purposeKey,
    name: text.name,
    words: text.words,
    baseUrl: defaults.baseUrl,
    model: defaults.model,
    keyUrl: defaults.keyUrl,
  };
});
