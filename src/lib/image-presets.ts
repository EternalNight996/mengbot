/** The China-hosted picture services the app offers as ready-made presets.
 *
 * One table for every screen: the keys page offers the presets whose `surfaces` include "keys", and the avatar
 * generator offers the ones that include "avatar". Addresses and model ids live here only, so a vendor that
 * changes one is a single edit rather than two copies drifting apart.
 */

export type ImagePresetSurface = "keys" | "avatar";

export const IMAGE_PRESET_IDS = ["wanx", "siliconflow", "cogview", "volcengine", "volcenginePlan"] as const;
export type ImagePresetId = (typeof IMAGE_PRESET_IDS)[number];

export interface ImagePreset {
  readonly id: ImagePresetId;
  /** The vendor's product name as its buttons show it, in the Chinese the vendors themselves use. */
  readonly label: string;
  /** The OpenAI-compatible base URL; the server appends `/images/generations`. */
  readonly baseUrl: string;
  readonly model: string;
  /** Where a key is made; the keys page links here. */
  readonly keyUrl: string;
  /** Which screens offer this preset. */
  readonly surfaces: readonly ImagePresetSurface[];
}

export const IMAGE_PRESETS: readonly ImagePreset[] = [
  {
    id: "wanx",
    label: "通义万相",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "wanx2.1-t2i-turbo",
    keyUrl: "https://bailian.console.aliyun.com/",
    surfaces: ["keys"],
  },
  {
    id: "siliconflow",
    label: "硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "Kwai-Kolors/Kolors",
    keyUrl: "https://cloud.siliconflow.cn/account/ak",
    surfaces: ["keys", "avatar"],
  },
  {
    id: "cogview",
    label: "智谱 CogView",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "cogview-3-flash",
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
    surfaces: ["avatar"],
  },
  {
    // Ark's ordinary endpoint: a normal ARK key, and a model or inference endpoint the account has opened.
    // Model ID 来源：GET https://ark.cn-beijing.volces.com/api/v3/models，2026-11-25 实测返回 55 个 ID；
    // 对话模型已开通 3 个，但图片模型 doubao-seedream-5-0-pro-260628 未开通，实测 404 ModelNotOpen；
    // 开通后去掉标注，别让用户以为开箱可用。
    id: "volcengine",
    label: "火山方舟",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    model: "doubao-seedream-5-0-pro-260628",
    keyUrl: "https://console.volcengine.com/ark",
    surfaces: ["keys", "avatar"],
  },
  {
    // Ark's Agent Plan endpoint: a plan key only works here, and only the models the plan offers (seedream 5.0 flash).
    // GET /api/v3/models（2026-11-25）返回的 flash ID 是 doubao-seedream-5-0-flash-260915；plan 的 key 只能用 flash，用不了 pro。
    id: "volcenginePlan",
    label: "火山方舟（Agent Plan）",
    baseUrl: "https://ark.cn-beijing.volces.com/api/plan/v3",
    model: "doubao-seedream-5-0-flash-260915",
    keyUrl: "https://console.volcengine.com/ark",
    surfaces: ["keys", "avatar"],
  },
];

export function imagePreset(id: ImagePresetId): ImagePreset {
  const preset = IMAGE_PRESETS.find((candidate) => candidate.id === id);
  if (!preset) throw new Error(`no image preset ${id}`);
  return preset;
}

/** The presets one screen offers, in table order. */
export function imagePresetsFor(surface: ImagePresetSurface): readonly ImagePreset[] {
  return IMAGE_PRESETS.filter((preset) => preset.surfaces.includes(surface));
}
