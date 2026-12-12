// shared/image-input.ts
// 图片输入能力的唯一判定入口（服务端回合调度与客户端输入框共用）。
// 有的引擎整体都能收图（nativeImageInput），有的只有部分模型能（nativeImageModels），
// 两者都不能被 imageOcr 的「能转文字」混为一谈。
export interface NativeImageCapabilities {
  /** 引擎的 prompt 统一携带图片。 */
  nativeImageInput?: boolean;
  /** 只有这些模型（选择器 id，如 provider/model）能原生读图；缺省表示没有模型级例外。 */
  nativeImageModels?: readonly string[];
}

/** 这一轮是否把图片原样交给引擎；`model` 是机器人当前的选择器 id。 */
export function readsImagesNatively(
  capabilities: NativeImageCapabilities | null | undefined,
  model?: string | null,
): boolean {
  if (capabilities?.nativeImageInput === true) return true;
  return Boolean(model && capabilities?.nativeImageModels?.includes(model));
}
