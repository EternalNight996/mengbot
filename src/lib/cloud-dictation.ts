import { api, type ConfigStatus } from "@/state/store";
import { wavBlobFromAudio } from "./wav";
import { GATEWAY_TOPUP_URL } from "../../shared/gateway-failure";

/**
 * 云端听写：本机没有系统级语音识别时（Windows 常见），用已经配好的 MOSS 或 DeepSeek 钥匙把录音转成文字。
 * 录音只在内存里走一趟：MediaRecorder 收完 → 需要时转成 16 kHz WAV → base64 → 本机服务 /api/transcribe → 文字进输入框。
 */

/** 有钥匙就能用；没有就别在输入框上显示一枚按了没反应的麦克风。 */
export function cloudDictationAvailable(config: ConfigStatus | null | undefined): boolean {
  // 新服务端会说清楚走哪条路、有没有钥匙；老服务端只报 tts，按原来的 MOSS 判断兼容。
  if (config?.transcribe) return config.transcribe.configured;
  if (config?.savedKeys?.mossTtsKey?.configured) return true;
  return config?.tts?.provider === "moss" && config.tts.configured === true;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** 纯 JS 的 base64：页面里没有 Buffer，测试里也没有 FileReader，两边都用得上。 */
export function base64FromBytes(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : B64[c & 63];
  }
  return out;
}

/** 一段录音转文字。空结果返回空串，调用方据此不往输入框里塞东西。 */
export async function transcribeAudio(audio: Blob): Promise<string> {
  // DeepSeek 的语音识别只收 WAV / Ogg Opus：MediaRecorder 默认给 WebM，先在页面里转成单声道 WAV。
  // 已经是 WAV/Ogg 的原样上传；转不了也原样发，让服务端把话说清楚。
  const sendable = /^audio\/(wav|x-wav|wave|ogg)\b/i.test(audio.type) ? audio : (await wavBlobFromAudio(audio)) ?? audio;
  const bytes = new Uint8Array(await sendable.arrayBuffer());
  const base64 = bytes.byteLength ? base64FromBytes(bytes) : "";
  if (!base64) return "";
  const payload = JSON.stringify({ audio: base64, mime: sendable.type || audio.type || "audio/wav" });
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const answer = await api<{ text?: string }>("/api/transcribe", { method: "POST", body: payload });
      return String(answer?.text ?? "").trim();
    } catch (error) {
      lastError = error;
      const status = (error as { status?: unknown } | null)?.status;
      const retryable = status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
      if (!retryable || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
    }
  }
  throw lastError;
}

/**
 * 转写失败里能给出一条路的那种：梦币不足（402）。
 * 服务端把 topup_url 与 failure 放在响应体里，api() 抛的 ApiError 带着它；别处不要再从错误文本里猜。
 */
export function dictationTopUpUrl(error: unknown): string | null {
  const body = (error as { body?: Record<string, unknown> } | null)?.body;
  if (!body) return null;
  const insufficient = body.failure === "insufficient_balance" || body.error === "insufficient_balance";
  if (!insufficient) return null;
  return typeof body.topup_url === "string" && body.topup_url ? body.topup_url : GATEWAY_TOPUP_URL;
}

export interface CloudRecorder {  /** 停止录音并返回识别出的文字；没有录音设备或浏览器不支持时抛错。 */
  stop(): Promise<string>;
  /** 放弃这段录音，什么都不返回。 */
  cancel(): void;
}

/** Live microphone reading shared with the composer meter. Values are normalized audio levels, not transcription. */
export interface VoiceMeterReading { level: number; voiced: boolean; heard: boolean; silentMs: number; elapsedMs: number }
export const CLOUD_DICTATION_PAUSE_MS = 1_600;
export const CLOUD_DICTATION_MAX_MS = 120_000;
export const CLOUD_SPEECH_RMS = 0.008;

/** 开始录音。MediaRecorder 不存在就直接拒绝，让调用方显示「这台机器不支持」。
 * 默认由人点击结束，不再凭音量猜测是否说完；安全上限默认 2 分钟。onAutoStop 只用于达到上限时收尾。 */
export async function startCloudRecording(onAutoStop?: () => void, onMeter?: (reading: VoiceMeterReading) => void, options: { autoStopOnSilence?: boolean; maxMs?: number } = {}): Promise<CloudRecorder> {
  if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("recording-unsupported");
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  let stopped = false;
  recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
  recorder.start();
  let stopWatch: (() => void) | null = null;
  if ((onAutoStop || onMeter) && typeof AudioContext !== "undefined" && typeof AnalyserNode !== "undefined") {
    try {
      const context = new AudioContext();
      void context.resume().catch(() => {});
      const analyser = context.createAnalyser(); analyser.fftSize = 512;
      const source = context.createMediaStreamSource(stream); source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const began = Date.now(); let lastVoice = 0; let fired = false; let heard = false;
      const timer = setInterval(() => {
        if (fired) return;
        analyser.getFloatTimeDomainData(samples);
        let energy = 0; for (const value of samples) energy += value * value;
        const rms = Math.sqrt(energy / samples.length), now = Date.now();
        const voiced = rms > CLOUD_SPEECH_RMS;
        if (voiced) { lastVoice = now; heard = true; }
        const silentMs = heard ? now - lastVoice : 0;
        onMeter?.({ level: Math.min(1, rms / 0.12), voiced, heard, silentMs, elapsedMs: now - began });
        // Silence never ends a take by default: people pause to think mid-sentence. Only the hard safety cap closes it.
        if ((options.autoStopOnSilence === true && heard && silentMs > CLOUD_DICTATION_PAUSE_MS) || now - began > (options.maxMs ?? CLOUD_DICTATION_MAX_MS)) {
          fired = true; clearInterval(timer);
          void context.close().catch(() => {});
          onAutoStop?.();
        }
      }, 80);
      stopWatch = () => { fired = true; clearInterval(timer); void context.close().catch(() => {}); };
    } catch { /* Level metering is optional: manual click-to-finish remains available. */ }
  }
  const release = () => { stopWatch?.(); for (const track of stream.getTracks()) track.stop(); };
  const finish = () => new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
  });
  return {
    async stop() {
      if (stopped) return "";
      stopped = true;
      const done = finish();
      recorder.stop();
      const audio = await done;
      release();
      if (!audio.size) return "";
      return transcribeAudio(audio);
    },
    cancel() {
      if (stopped) return;
      stopped = true;
      try { recorder.stop(); } catch { /* already stopped */ }
      release();
    },
  };
}
