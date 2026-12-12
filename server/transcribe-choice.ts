// 语音转写走哪条路、有没有钥匙。只读配置，不碰网络：设置页、转写路由和 /api/config 共用这一个判断，避免三处各猜一套。
import type { AppConfig } from "./config.ts";

export type TranscriptionProvider = "openai-compatible" | "moss" | "deepseek";

/** 配了 OpenAI 兼容的地址+钥匙就用它；`provider` 明说时按明说的来；否则谁有钥匙用谁（MOSS 优先于 DeepSeek）。 */
export function transcriptionProvider(cfg: AppConfig): TranscriptionProvider {
  const chosen = cfg.transcribe?.provider;
  if (chosen === "openai-compatible" || chosen === "moss" || chosen === "deepseek") return chosen;
  // 没明说：聚合网关的地址+钥匙最具体，其次 MOSS 的专属钥匙，最后回落到对话同款的 DeepSeek 钥匙。
  if (cfg.transcribe?.baseUrl?.trim() && cfg.transcribe?.key?.trim()) return "openai-compatible";
  if (cfg.tts?.mossKey?.trim()) return "moss";
  if (cfg.deepseek?.key?.trim()) return "deepseek";
  return "moss";
}

/** 这条路要的钥匙在不在：决定输入框上显示不显示麦克风，也决定路由回 200 还是 409。 */
export function transcriptionConfigured(cfg: AppConfig): boolean {
  const provider = transcriptionProvider(cfg);
  if (provider === "deepseek") return Boolean(cfg.deepseek?.key?.trim());
  if (provider === "openai-compatible") return Boolean(cfg.transcribe?.baseUrl?.trim() && cfg.transcribe?.key?.trim());
  return Boolean(cfg.tts?.mossKey?.trim());
}
