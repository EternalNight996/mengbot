import { z } from "zod";
import type { Audio, Voice } from "./elevenlabs.ts";

/** MOSS speech: the same key that runs its realtime calls, one request per utterance, WAV back so the clip plays
 * everywhere. Voice ids are the console's own UUIDs, so the list is fetched rather than guessed. */
const API = (process.env.MB_MOSS_TTS_API || "https://api.mosi.cn/v1").replace(/\/+$/, "");
export const DEFAULT_MOSS_TTS_MODEL = "moss-tts-1.5-flash";

const voicesSchema = z.object({
  data: z.array(z.object({ id: z.string().min(1), name: z.string().min(1) })),
});

function refusal(status: number): string {
  if (status === 401 || status === 403) return "MOSS rejected the key. Check the MOSS key in Settings.";
  if (status === 402) return "The MOSS account needs credits to generate speech.";
  if (status === 429) return "MOSS is rate-limiting speech. Wait a moment and try again.";
  if (status === 404) return "MOSS could not find that voice. Refresh the voice list and select one again.";
  return `MOSS voice failed (HTTP ${status}). Try again later.`;
}

async function request(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { ...init, redirect: "error" });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error("MOSS voice timed out. Try again.");
    }
    throw new Error("Could not reach MOSS voice. Check your connection.");
  }
  if (!response.ok) {
    await response.body?.cancel();
    // Remote error bodies can echo the key or the text: never pass them on.
    throw new Error(refusal(response.status));
  }
  return response;
}

export async function listVoices(key: string): Promise<Voice[]> {
  const response = await request("/audio/voices", {
    headers: { authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(20_000),
  });
  const parsed = voicesSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error("MOSS returned an invalid voice list. Try again later.");
  return parsed.data.data.map((voice) => ({ id: voice.id, label: voice.name }));
}

export const DEFAULT_MOSS_ASR_MODEL = "moss-transcribe-1.0";

/**
 * 语音转文字：把一段录音讲成文字。多段对话（diarize）模型不在默认里——先给最稳的一条路。
 * 返回接口自己报的时长，账本按秒记账时用得到（拿不到就是 undefined，不猜）。
 */
export async function transcribe(
  audio: Uint8Array,
  mime: string,
  key: string,
  model?: string,
): Promise<{ text: string; seconds?: number }> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime || "audio/wav" }), "audio");
  form.append("model", model?.trim() || DEFAULT_MOSS_ASR_MODEL);
  const response = await request("/audio/transcriptions", {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  const parsed = await response.json().catch(() => null) as { text?: unknown; usage?: { seconds?: unknown } } | null;
  if (!parsed || typeof parsed.text !== "string") throw new Error("MOSS returned an unreadable transcription. Try again later.");
  const seconds = typeof parsed.usage?.seconds === "number" && Number.isFinite(parsed.usage.seconds) ? parsed.usage.seconds : undefined;
  return { text: parsed.text.trim(), ...(seconds !== undefined ? { seconds } : {}) };
}

export async function verifyKey(key: string): Promise<void> {
  await request("/audio/voices", { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
}

export async function synthesize(text: string, voiceId: string, key: string, model?: string): Promise<Audio> {
  const response = await request("/audio/speech", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "audio/wav" },
    body: JSON.stringify({ model: model?.trim() || DEFAULT_MOSS_TTS_MODEL, input: text, voice: voiceId, response_format: "wav" }),
    signal: AbortSignal.timeout(60_000),
  });
  const mime = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!mime.startsWith("audio/")) {
    await response.body?.cancel();
    throw new Error("MOSS returned an unexpected audio format. Try again later.");
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new Error("MOSS audio download was interrupted. Try again.");
  }
  if (!bytes.byteLength) throw new Error("MOSS returned empty audio. Try again.");
  // WAV keeps its header (a player needs it); compressed audio is saved as MP3 whatever the container says.
  return { bytes, mime: mime.includes("wav") ? "audio/wav" : "audio/mpeg" };
}
