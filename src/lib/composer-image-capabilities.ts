// src/lib/composer-image-capabilities.ts
// 输入框的图片门禁：引擎自己能收图，或者运行时会先把图转成文字（OCR 桥）。
// 两者都没有才硬拦；把「能转文字」误当成「能收图」会让后端拒包，反之会让用户以为图片发出去了。
import { readsImagesNatively, type NativeImageCapabilities } from "../../shared/image-input";

export interface ComposerImageCapabilities extends NativeImageCapabilities {
  /** 引擎自己的 prompt 能带图片。 */
  images?: boolean;
  /** 运行时在发回合前把图片读成文字（DeepSeek Harness 的 OCR 桥）。 */
  imageOcr?: boolean;
}

/** 输入框可以接受图片附件：原生收图，或转文字后再发；`model` 用于模型级原生读图。 */
export function capabilitiesAcceptImages(
  capabilities?: ComposerImageCapabilities | null,
  model?: string | null,
): boolean {
  return capabilities?.images === true || capabilities?.imageOcr === true || readsImagesNatively(capabilities, model);
}

/** 图片原样发给引擎（原生多模态），不需要转文字。 */
export function capabilitiesReadImagesNatively(
  capabilities?: ComposerImageCapabilities | null,
  model?: string | null,
): boolean {
  return capabilities?.images === true || readsImagesNatively(capabilities, model);
}

/** 能发，但发送前必须转文字：界面要提前说清楚，而不是发完才解释。 */
export function capabilitiesNeedImageOcr(
  capabilities?: ComposerImageCapabilities | null,
  model?: string | null,
): boolean {
  return !capabilitiesReadImagesNatively(capabilities, model) && capabilities?.imageOcr === true;
}
