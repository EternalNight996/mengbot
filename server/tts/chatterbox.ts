// The server address and model id are settings, not secrets (the server is the user's own machine): shown in full.
// A key is optional: a local Chatterbox server has none, while an aggregated `/audio/speech` endpoint wants a bearer
// key. When one is saved it goes to this address only, never to another voice provider.
import type { Audio, Voice } from "./elevenlabs.ts";

export const DEFAULT_MODEL = "chatterbox-turbo";

/** The headers every request to the configured speech endpoint carries. */
function headersFor(extra: Record<string, string>, apiKey?: string): Record<string, string> {
  const key = apiKey?.trim();
  return { ...extra, ...(key ? { authorization: "Bearer " + key } : {}) };
}

/** Most Chatterbox servers speak with one built-in voice unless told otherwise. */
export const FALLBACK_VOICES: Voice[] = [
  { id: "default", label: "Default", description: "the server's built-in Chatterbox voice" },
];

export function apiRoot(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  return /\/v1$/i.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

async function safeJson(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function message(status: number, what: string, body: any): string {
  const theirs =
    (typeof body?.error === "string" && body.error.trim()) ||
    (typeof body?.detail === "string" && body.detail.trim()) ||
    (typeof body?.message === "string" && body.message.trim()) ||
    "";
  return theirs ? `${what} failed: ${theirs}` : `${what} failed (${status})`;
}

async function request(url: string, init: RequestInit, what: string, baseUrl: string): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error(`${what} timed out — the Chatterbox server at ${baseUrl.trim()} did not answer`);
    }
    throw new Error(`couldn't reach the Chatterbox server at ${baseUrl.trim()} — check that it is running`);
  }
}

/**
 * Voices of an OpenAI-compatible speech endpoint.
 *
 * `/audio/voices` first: it is the endpoint that means "these are voices". `/models` second, because some
 * Chatterbox servers only publish there — but a general gateway (ours included) lists *models* there, and showing
 * `mengbot-deepseek-flash` in a voice picker is worse than showing the built-in fallback.
 */
export async function listChatterboxVoices(baseUrl: string, apiKey?: string): Promise<Voice[]> {
  const fromVoicesEndpoint = await voicesFromPath(baseUrl, apiKey);
  if (fromVoicesEndpoint.length) return fromVoicesEndpoint;
  const fromModels = await voicesFromModels(baseUrl, apiKey);
  if (fromModels.length) return fromModels;
  return FALLBACK_VOICES;
}

async function voicesFromPath(baseUrl: string, apiKey?: string): Promise<Voice[]> {
  try {
    const res = await request(
      `${apiRoot(baseUrl)}/audio/voices`,
      { headers: headersFor({ accept: "application/json" }, apiKey), signal: AbortSignal.timeout(10_000) },
      "listing voices",
      baseUrl,
    );
    if (!res.ok) return [];
    const body = await safeJson(res);
    return (body?.voices ?? [])
      .map((entry: any): Voice => {
        // Chatterbox-TTS-Server returns filename strings; its docs describe { filename, display_name } objects.
        if (typeof entry === "string") return { id: entry, label: entry };
        const id = String(entry?.filename ?? entry?.id ?? "");
        // `label` is what our own gateway sends ("女声·少女"); display_name/name are the other servers' spellings.
        return { id, label: String(entry?.label ?? entry?.display_name ?? entry?.name ?? id) };
      })
      .filter((v: Voice) => v.id);
  } catch {
    return [];
  }
}

async function voicesFromModels(baseUrl: string, apiKey?: string): Promise<Voice[]> {
  try {
    const res = await request(
      `${apiRoot(baseUrl)}/models`,
      { headers: headersFor({ accept: "application/json" }, apiKey), signal: AbortSignal.timeout(10_000) },
      "listing voices",
      baseUrl,
    );
    if (!res.ok) return [];
    const body = await safeJson(res);
    return (body?.data ?? [])
      .map((m: any): Voice => ({ id: String(m?.id ?? ""), label: String(m?.label ?? m?.name ?? m?.id ?? "") }))
      .filter((v: Voice) => v.id);
  } catch {
    return [];
  }
}

/** wav: every browser plays it and every compatible server makes it. The server's own content-type wins. */
export async function synthesizeChatterbox(
  text: string,
  voiceId: string,
  baseUrl: string,
  model?: string,
  apiKey?: string,
): Promise<Audio> {
  const res = await request(
    `${apiRoot(baseUrl)}/audio/speech`,
    {
      method: "POST",
      headers: headersFor({ "content-type": "application/json", accept: "audio/wav" }, apiKey),
      body: JSON.stringify({ model: model?.trim() || DEFAULT_MODEL, input: text, voice: voiceId, response_format: "wav" }),
      signal: AbortSignal.timeout(60_000),
    },
    "speaking",
    baseUrl,
  );
  if (!res.ok) throw new Error(message(res.status, "speaking", await safeJson(res)));
  const header = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const mime =
    header === "audio/mpeg" || header === "audio/mp3"
      ? "audio/mpeg"
      : header === "audio/x-wav"
        ? "audio/wav"
        : header.startsWith("audio/")
          ? header
          : "audio/wav";
  return { bytes: new Uint8Array(await res.arrayBuffer()), mime };
}
