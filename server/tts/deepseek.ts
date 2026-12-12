// DeepSeek 语音：同一把 DeepSeek API Key 的「语音合成」与「语音识别」（https://api-docs.deepseek.com/zh-cn/guides/tts · /asr）。
// 合成为整段 WAV；识别一次一整段（16-bit PCM WAV 或 Ogg Opus），不流式。
import type { Audio, Voice } from "./elevenlabs.ts";
import { deepSeekAsr, deepSeekTts } from "../deepseek/app-api.ts";

/** 记账与价目表用的模型 id（`DOMESTIC_UNIT_PRICES` 同名）。 */
export const DEEPSEEK_TTS_MODEL = "deepseek-tts";
export const DEEPSEEK_ASR_MODEL = "deepseek-asr";

/** 官方音色：stella 女声、tide 男声；语种按文本自动识别。 */
export const DEEPSEEK_VOICES: readonly Voice[] = [
  { id: "stella", label: "海星（女声）", description: "DeepSeek 官方音色，普通话 / 粤语 / 英语等自动识别。" },
  { id: "tide", label: "暗潮（男声）", description: "DeepSeek 官方音色，普通话 / 粤语 / 英语等自动识别。" },
];

export function isDeepSeekVoice(voice: string | undefined): boolean {
  return Boolean(voice && DEEPSEEK_VOICES.some((one) => one.id === voice));
}

export async function listVoices(key: string): Promise<Voice[]> {
  return key.trim() ? [...DEEPSEEK_VOICES] : [];
}

/** 整段合成；调用方按句子切块，首句更快出声。 */
export async function synthesize(text: string, voiceId: string, key: string, signal?: AbortSignal): Promise<Audio> {
  const audio = await deepSeekTts({ key, ...(signal ? { signal } : {}) }, {
    text,
    ...(isDeepSeekVoice(voiceId) ? { voiceId: voiceId as "stella" | "tide" } : {}),
  });
  return { bytes: audio.bytes, mime: audio.mime };
}

const WAV_OR_OGG = /^audio\/(wav|x-wav|wave|ogg)\b/i;

/**
 * 语音转文字。DeepSeek 只接受 16 位 PCM WAV 或 Ogg Opus：别的容器在发出去之前就说清楚，
 * 免得把一段必然失败的请求算进账单。拿不到时长就是 undefined，不猜。
 */
export async function transcribe(
  audio: Uint8Array,
  mime: string,
  key: string,
  signal?: AbortSignal,
): Promise<{ text: string; seconds?: number }> {
  if (!WAV_OR_OGG.test(mime || "audio/wav")) {
    throw new Error("DeepSeek 语音识别只接受 16 位 PCM WAV 或 Ogg Opus 录音。");
  }
  const transcript = await deepSeekAsr({ key, ...(signal ? { signal } : {}) }, {
    bytes: audio,
    mime: mime || "audio/wav",
    filename: /ogg/i.test(mime) ? "audio.ogg" : "audio.wav",
  });
  return { text: transcript.text, ...(transcript.seconds !== undefined ? { seconds: transcript.seconds } : {}) };
}
