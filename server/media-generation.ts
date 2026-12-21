// Pictures and short videos a bot asks for in a conversation: one request to the model the person configured, one
// attachment in the data folder. The generator never throws: every refusal is a sentence the tool can hand back,
// because a provider's status line can carry a signed URL or an echoed credential.
import type { ReadableStreamReadResult } from "node:stream/web";
import { basename } from "node:path";

import type { AvatarImageProvider } from "../shared/image-generation.ts";
import { IMAGE_MAX_BYTES, saveFile, saveImage } from "./attachments.ts";
import { avatarImageStatus } from "./avatar-image.ts";
import type { AppConfig, VideoGenerationConfig, VideoProtocol } from "./config.ts";
import { classifyGatewayFailure, type GatewayFailure } from "./gateway-error.ts";
import { decodeGeneratedImage } from "./generated-image.ts";
import { resolveAiModel, type AiResolveFailure } from "./ai-model-resolver.ts";

/** The most a prompt may carry; longer asks are cut by the tool schema before they reach here. */
export const MEDIA_PROMPT_MAX_CHARS = 2_000;
export const MEDIA_IMAGE_TIMEOUT_MS = 120_000;
/** A whole video job: create the task, poll it, then download the clip. */
export const MEDIA_VIDEO_TIMEOUT_MS = 180_000;
export const MEDIA_VIDEO_POLL_MS = 3_000;
export const MEDIA_IMAGE_SIZES = ["1024x1024", "1024x1536", "1536x1024"] as const;
export const MEDIA_VIDEO_RATIOS = ["16:9", "9:16", "1:1"] as const;
export const MEDIA_VIDEO_MIN_SECONDS = 2;
export const MEDIA_VIDEO_MAX_SECONDS = 20;
/** The largest clip stored; attachments.ts refuses anything past its own ceiling too. */
export const MEDIA_VIDEO_MAX_BYTES = 200 * 1024 * 1024;

const IMAGE_SIDE_MIN = 256;
const IMAGE_SIDE_MAX = 2_048;
const IMAGE_SIZE = /^(\d{3,4})x(\d{3,4})$/;
const VIDEO_TASK_ID = /^[A-Za-z0-9._:-]{1,200}$/;
const PROVIDER_NAMES: Record<AvatarImageProvider, string> = { openai: "OpenAI", xai: "xAI", custom: "the picture service" };
/** A refusal names this instead of the model id, which is configuration the person can read for themselves. */
const VIDEO_FAILURE_NAME = "video model";

/** One tool call's ask. `size` is a canvas such as 1024x1024; `durationSeconds` and `ratio` shape a clip. */
export interface MediaRequest {
  kind: "image" | "video";
  prompt: string;
  size?: string;
  durationSeconds?: number;
  ratio?: string;
}

export interface MediaAttachment {
  /** Where the saved file is served: /api/attachments/<name>. */
  url: string;
  mime: string;
  bytes: number;
  /** Generated pictures and clips: the model id actually sent to the provider for this file. Absent on older attachments. */
  model?: string;
  /** Generated pictures and clips: the friendly name that came with that model, when one is known. */
  modelLabel?: string;
  /** Generated pictures and clips: where that model was resolved from, the MengBot gateway or the workspace's own provider. */
  source?: "mb" | "own";
}

export type MediaResult =
  | { ok: true; attachment: MediaAttachment }
  | { ok: false; error: string; failure?: GatewayFailure };

export interface MediaGenerator {
  generate(input: MediaRequest): Promise<MediaResult>;
}

export interface MediaGeneratorDeps {
  /** Read on every call: a switch turned off meanwhile must stop the very next request. */
  config(): AppConfig;
  fetch?: typeof fetch;
}

/** What the two switches and the saved credentials add up to, without any secret. */
export interface MediaSettings {
  image: { enabled: boolean; chat: boolean; configured: boolean; provider: AvatarImageProvider; model: string };
  video: { enabled: boolean; configured: boolean; model: string; baseUrl: string; protocol: VideoProtocol };
}

/** A clip needs an address and a model; the key stays optional for a local server. */
export function videoConfigured(video: VideoGenerationConfig | undefined): boolean {
  return Boolean(video?.baseUrl?.trim() && video?.model?.trim());
}

/** Absent means the shape every earlier configuration was written in. */
export function videoProtocolOf(video: VideoGenerationConfig | undefined): VideoProtocol {
  return video?.protocol === "openai-video" ? "openai-video" : "ark-task";
}

export function mediaSettings(cfg: AppConfig): MediaSettings {
  const status = avatarImageStatus(cfg);
  return {
    image: {
      enabled: cfg.imageGen?.enabled === true,
      chat: cfg.imageGen?.chat === true,
      configured: status.configured,
      provider: status.provider,
      model: status.model,
    },
    video: {
      enabled: cfg.videoGen?.enabled === true,
      configured: videoConfigured(cfg.videoGen),
      model: cfg.videoGen?.model?.trim() ?? "",
      baseUrl: cfg.videoGen?.baseUrl?.trim() ?? "",
      protocol: videoProtocolOf(cfg.videoGen),
    },
  };
}

/** The picture tool is listed only when it can actually run: switched on, allowed in chat, and set up. */
export function imageChatAvailable(cfg: AppConfig): boolean {
  const settings = mediaSettings(cfg).image;
  const forced = cfg.ai?.takeover === true && cfg.ai.forceTakeover === true;
  return (forced || (settings.enabled && settings.chat)) && resolveAiModel(cfg, "image", "image").ok;
}

export function videoGenerationAvailable(cfg: AppConfig): boolean {
  const settings = mediaSettings(cfg).video;
  const forced = cfg.ai?.takeover === true && cfg.ai.forceTakeover === true;
  return (forced || settings.enabled) && resolveAiModel(cfg, "video", "video").ok;
}

export function createMediaGenerator(deps: MediaGeneratorDeps): MediaGenerator {
  const send = deps.fetch ?? fetch;
  return {
    async generate(input) {
      try {
        return input.kind === "video"
          ? await generateVideo(deps.config(), input, send)
          : await generateImage(deps.config(), input, send);
      } catch (error) {
        const failure = (error as { failure?: GatewayFailure } | null)?.failure;
        return {
          ok: false,
          error: error instanceof Error && error.message ? error.message : "Making that did not work.",
          ...(failure ? { failure } : {}),
        };
      }
    },
  };
}

function attachmentFailure(message: string): Error {
  return Object.assign(new Error(message), { status: 502 });
}

function promptOf(input: MediaRequest): string {
  return typeof input.prompt === "string" ? input.prompt.trim().slice(0, MEDIA_PROMPT_MAX_CHARS) : "";
}

/** A fixed model that cannot run says so; nothing silently takes its place. */
function resolutionError(result: AiResolveFailure): string {
  if (result.code === "not-wired") return "That fixed model is not wired into this app yet; pick another model or automatic.";
  if (result.code === "no-model") return "No model is available for this capability. Connect MengBot or configure a provider first.";
  return "The fixed model is not available right now; pick another model or switch back to automatic.";
}

/** Reads a response body under a byte cap; the cap, not the advertised length, is the real memory boundary. */
async function readBoundedBody(response: Response, maxBytes: number, failure: string): Promise<Buffer> {
  const advertised = Number(response.headers.get("content-length"));
  if (Number.isFinite(advertised) && advertised > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw attachmentFailure(failure);
  }
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        throw attachmentFailure(failure);
      }
      if (chunk.done) break;
      received += chunk.value.byteLength;
      if (received > maxBytes) {
        await reader.cancel().catch(() => {});
        throw attachmentFailure(failure);
      }
      chunks.push(chunk.value);
    }
    return Buffer.concat(chunks);
  } finally {
    reader.releaseLock();
  }
}

/** One outbound request whose answer must arrive in time and must not exceed a byte cap. */
async function sendRequest(
  send: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string,
  unreachableMessage: string,
): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    return await send(url, { ...init, redirect: "error", signal });
  } catch (error) {
    const timedOut = signal.aborted || (error instanceof Error && error.name === "TimeoutError");
    throw attachmentFailure(timedOut ? timeoutMessage : unreachableMessage);
  }
}

/** A provider's JSON answer, parsed. A non-2xx status never exposes its body, which may repeat a key or a signed URL. */
async function requestJson(
  send: typeof fetch,
  url: string,
  init: RequestInit,
  options: { failureName: string; timeoutMs: number; timeoutMessage: string; unreachableMessage: string; maxBytes: number },
): Promise<Record<string, unknown>> {
  const response = await sendRequest(send, url, init, options.timeoutMs, options.timeoutMessage, options.unreachableMessage);
  const unreadable = "The " + options.failureName + " answer could not be read";
  let body: Buffer;
  try {
    body = await readBoundedBody(response, options.maxBytes, unreadable);
  } catch (error) {
    if (!response.ok) throw attachmentFailure("The " + options.failureName + " request failed (HTTP " + response.status + ")");
    throw error;
  }
  if (!response.ok) {
    // 只把网关自己的结构化字段用起来（error / message / topup_url / needed / capability），不把整段 body
    // 拼进消息：那里可能重复钥匙或签名地址。402 与 403/503 的处理方式完全不同，分类交给 gateway-error。
    let refused: unknown = null;
    try { refused = JSON.parse(body.toString("utf8")); } catch { refused = null; }
    const failure = classifyGatewayFailure(response.status, refused);
    throw Object.assign(attachmentFailure(failure.message), { failure });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    throw attachmentFailure("The " + options.failureName + " sent an answer this app cannot read");
  }
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** An asked-for canvas, or the default when it is not one this app accepts. */
function imageSizeOf(requested: string | undefined): string {
  const asked = requested?.trim() ?? "";
  const match = IMAGE_SIZE.exec(asked);
  if (!match) return MEDIA_IMAGE_SIZES[0];
  const width = Number(match[1]);
  const height = Number(match[2]);
  const inRange = (side: number) => side >= IMAGE_SIDE_MIN && side <= IMAGE_SIDE_MAX;
  return inRange(width) && inRange(height) ? width + "x" + height : MEDIA_IMAGE_SIZES[0];
}

/** xAI takes a frame shape rather than a canvas. */
function aspectRatioOf(size: string): string {
  const [width = 0, height = 0] = size.split("x").map(Number);
  if (!width || !height) return "1:1";
  if (width === height) return "1:1";
  const wide = width / height;
  if (wide >= 1.5) return "16:9";
  if (wide <= 1 / 1.5) return "9:16";
  return wide > 1 ? "4:3" : "3:4";
}

/** Each provider's own endpoint and key; a key never travels to another provider. */
function imageEndpoint(cfg: AppConfig, provider: AvatarImageProvider): { url: string; apiKey?: string } {
  if (provider === "openai") return { url: "https://api.openai.com/v1/images/generations", apiKey: cfg.imageGen?.key?.trim() };
  if (provider === "xai") return { url: "https://api.x.ai/v1/images/generations", apiKey: cfg.xai?.key?.trim() };
  return { url: avatarImageStatus(cfg).customUrl + "/images/generations", apiKey: cfg.imageGen?.customApiKey?.trim() };
}

function attachmentUrl(path: string): string {
  return "/api/attachments/" + basename(path);
}

async function generateImage(cfg: AppConfig, input: MediaRequest, send: typeof fetch): Promise<MediaResult> {
  const settings = mediaSettings(cfg);
  const forced = cfg.ai?.takeover === true && cfg.ai.forceTakeover === true;
  if (!settings.image.enabled && !forced) return { ok: false, error: "Pictures are switched off in this workspace, so nothing was made." };
  if (!settings.image.chat && !forced) return { ok: false, error: "Pictures in a conversation are switched off; the person can turn them on under Settings, AI, Image models." };
  const resolved = resolveAiModel(cfg, "image", "image");
  if (!resolved.ok) return { ok: false, error: settings.image.configured ? resolutionError(resolved) : "No picture service is set up yet: add its address, model and key under Settings, AI, Image models." };
  const prompt = promptOf(input);
  if (!prompt) return { ok: false, error: "Say what the picture should show." };

  const provider: AvatarImageProvider = resolved.source === "mb" ? "custom" : (resolved.provider as AvatarImageProvider) ?? "custom";
  const name = resolved.source === "mb" ? "the MengBot picture model" : PROVIDER_NAMES[provider];
  const size = imageSizeOf(input.size);
  const gateway = resolved.source === "mb" ? resolved.gateway : undefined;
  const { url, apiKey } = gateway
    ? { url: gateway.baseUrl + "/images/generations", apiKey: gateway.token }
    : imageEndpoint(cfg, provider);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (apiKey) headers.authorization = "Bearer " + apiKey;
  // The MengBot gateway forwards the OpenAI/Ark image shape. Its default response is a URL; this app only accepts
  // inline bytes from a generator, so explicitly ask the account gateway for base64 PNG/JPEG/WebP data.
  const body = resolved.source === "mb"
    ? { model: resolved.model, prompt, size, n: 1, response_format: "b64_json" }
    : provider === "openai"
      ? { model: resolved.model, prompt, size, n: 1 }
    : provider === "xai"
      ? { model: resolved.model, prompt, response_format: "b64_json", aspect_ratio: aspectRatioOf(size) }
      : { model: resolved.model, prompt, size, n: 1, response_format: "b64_json" };

  const answer = await requestJson(send, url, { method: "POST", headers, body: JSON.stringify(body) }, {
    failureName: name + " picture",
    timeoutMs: MEDIA_IMAGE_TIMEOUT_MS,
    timeoutMessage: name + " did not finish the picture in time; try a shorter, simpler prompt.",
    unreachableMessage: "This computer could not reach " + name + ". Check the address and the connection.",
    maxBytes: Math.ceil(IMAGE_MAX_BYTES / 3) * 4 + 64 * 1024,
  });
  const first = Array.isArray(answer.data) && answer.data.length ? answer.data[0] : undefined;
  const encoded = first !== null && typeof first === "object" ? stringField((first as Record<string, unknown>).b64_json) : "";
  if (!encoded) {
    // Never fetch a URL a provider returns: a compatible gateway must answer with inline base64.
    return { ok: false, error: name + " returned no picture data (this needs an endpoint that answers with b64_json)." };
  }
  let image: ReturnType<typeof decodeGeneratedImage>;
  try {
    image = decodeGeneratedImage(encoded);
  } catch {
    return { ok: false, error: name + " returned picture data that is not a supported PNG, JPEG or WebP image." };
  }
  if (image.mime === "image/gif") return { ok: false, error: name + " returned a GIF, which this app does not show as a made picture." };
  const saved = saveImage(image.bytes, image.mime);
  // Every provider branch above sent `resolved.model`; the saved picture keeps that exact id for its message and usage.
  return {
    ok: true,
    attachment: {
      url: attachmentUrl(saved.path),
      mime: saved.mime,
      bytes: saved.bytes,
      model: resolved.model,
      ...(resolved.label ? { modelLabel: resolved.label } : {}),
      source: resolved.source,
    },
  };
}

function videoSecondsOf(asked: number | undefined): number | undefined {
  if (asked === undefined || !Number.isFinite(asked)) return undefined;
  const seconds = Math.trunc(asked);
  return seconds >= MEDIA_VIDEO_MIN_SECONDS && seconds <= MEDIA_VIDEO_MAX_SECONDS ? seconds : undefined;
}

function videoRatioOf(asked: string | undefined): string | undefined {
  const value = asked?.trim() ?? "";
  return (MEDIA_VIDEO_RATIOS as readonly string[]).includes(value) ? value : undefined;
}

async function generateVideo(cfg: AppConfig, input: MediaRequest, send: typeof fetch): Promise<MediaResult> {
  const settings = mediaSettings(cfg);
  const forced = cfg.ai?.takeover === true && cfg.ai.forceTakeover === true;
  if (!settings.video.enabled && !forced) return { ok: false, error: "Making videos is switched off in this workspace, so nothing was made." };
  const resolved = resolveAiModel(cfg, "video", "video");
  if (!resolved.ok) return { ok: false, error: settings.video.configured ? resolutionError(resolved) : "No video model is set up yet: add its address and model under Settings, AI, Video models." };
  const prompt = promptOf(input);
  if (!prompt) return { ok: false, error: "Say what the clip should show." };

  const headers: Record<string, string> = { "content-type": "application/json" };
  const gateway = resolved.source === "mb" ? resolved.gateway : undefined;
  const apiKey = gateway?.token ?? cfg.videoGen?.apiKey?.trim();
  if (apiKey) headers.authorization = "Bearer " + apiKey;
  const duration = videoSecondsOf(input.durationSeconds);
  const ratio = videoRatioOf(input.ratio);
  const deadline = Date.now() + MEDIA_VIDEO_TIMEOUT_MS;
  const video: MediaSettings["video"] = gateway
    ? {
      enabled: true,
      configured: true,
      model: resolved.model,
      baseUrl: gateway.baseUrl,
      protocol: resolved.protocol === "ark-task" ? "ark-task" : "openai-video",
    }
    : { ...settings.video, model: resolved.model };

  const result = video.protocol === "openai-video"
    ? await generateOpenAiVideo(video, headers, prompt, duration, deadline, send)
    : await generateArkVideo(video, headers, prompt, duration, ratio, deadline, send);
  if (!result.ok) return result;
  // Both protocols send `video.model`, which is the resolved model for this request. Put that exact id on the saved
  // clip so the message can name the model that made it, even when the settings change or a gateway model was chosen.
  return {
    ok: true,
    attachment: {
      ...result.attachment,
      model: resolved.model,
      ...(resolved.label ? { modelLabel: resolved.label } : {}),
      source: resolved.source,
    },
  };
}

/** The shape every configuration written before `protocol` existed uses: an Ark task, polled until it names a clip. */
async function generateArkVideo(
  video: MediaSettings["video"],
  headers: Record<string, string>,
  prompt: string,
  duration: number | undefined,
  ratio: string | undefined,
  deadline: number,
  send: typeof fetch,
): Promise<MediaResult> {
  const base = video.baseUrl;

  const created = await requestJson(send, base + "/contents/generations/tasks", {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: video.model,
      content: [{ type: "text", text: prompt }],
      ...(duration ? { duration } : {}),
      ...(ratio ? { ratio } : {}),
    }),
  }, {
    failureName: VIDEO_FAILURE_NAME,
    timeoutMs: Math.max(1_000, deadline - Date.now()),
    timeoutMessage: "The video model did not accept the request in time.",
    unreachableMessage: "This computer could not reach the video model. Check the address and the connection.",
    maxBytes: 64 * 1024,
  });
  const taskId = stringField(created.id);
  if (!taskId || !VIDEO_TASK_ID.test(taskId)) return { ok: false, error: "The video model did not answer with a task id, so there is nothing to wait for." };

  const pollUrl = base + "/contents/generations/tasks/" + encodeURIComponent(taskId);
  for (;;) {
    const state = await requestJson(send, pollUrl, { method: "GET", headers }, {
      failureName: VIDEO_FAILURE_NAME,
      timeoutMs: Math.max(1_000, deadline - Date.now()),
      timeoutMessage: "The video model did not answer while the clip was being made.",
      unreachableMessage: "This computer lost the video model while the clip was being made.",
      maxBytes: 64 * 1024,
    });
    const status = stringField(state.status);
    if (status === "succeeded") {
      const content = state.content !== null && typeof state.content === "object" ? state.content as Record<string, unknown> : {};
      const videoUrl = stringField(content.video_url);
      if (!videoUrl) return { ok: false, error: "The video model finished without a clip to download." };
      return await downloadClip(videoUrl, base, deadline, send);
    }
    if (status === "failed" || status === "cancelled") {
      const reported = state.error !== null && typeof state.error === "object" ? stringField((state.error as Record<string, unknown>).code) : "";
      const why = reported && /^[A-Za-z0-9_.-]{1,64}$/.test(reported) ? " (" + reported + ")" : "";
      return { ok: false, error: status === "cancelled" ? "The video job was cancelled before the clip was ready." : "The video model could not make this clip" + why + ". Try a shorter or simpler prompt." };
    }
    if (Date.now() + MEDIA_VIDEO_POLL_MS >= deadline) {
      return { ok: false, error: "The video model did not finish in about three minutes. A shorter clip or a simpler prompt usually works; try again later." };
    }
    await new Promise((resolve) => setTimeout(resolve, MEDIA_VIDEO_POLL_MS));
  }
}

/** OpenAI's Videos API, which is what our gateway publishes: create, poll, then fetch the bytes from /content. */
async function generateOpenAiVideo(
  video: MediaSettings["video"],
  headers: Record<string, string>,
  prompt: string,
  duration: number | undefined,
  deadline: number,
  send: typeof fetch,
): Promise<MediaResult> {
  const base = video.baseUrl;

  const created = await requestJson(send, base + "/videos", {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: video.model,
      prompt,
      ...(duration ? { seconds: String(duration) } : {}),
    }),
  }, {
    failureName: VIDEO_FAILURE_NAME,
    timeoutMs: Math.max(1_000, deadline - Date.now()),
    timeoutMessage: "The video model did not accept the request in time.",
    unreachableMessage: "This computer could not reach the video model. Check the address and the connection.",
    maxBytes: 64 * 1024,
  });
  const taskId = stringField(created.id);
  if (!taskId || !VIDEO_TASK_ID.test(taskId)) return { ok: false, error: "The video model did not answer with a job id, so there is nothing to wait for." };

  const pollUrl = base + "/videos/" + encodeURIComponent(taskId);
  for (;;) {
    const state = await requestJson(send, pollUrl, { method: "GET", headers }, {
      failureName: VIDEO_FAILURE_NAME,
      timeoutMs: Math.max(1_000, deadline - Date.now()),
      timeoutMessage: "The video model did not answer while the clip was being made.",
      unreachableMessage: "This computer lost the video model while the clip was being made.",
      maxBytes: 64 * 1024,
    });
    const status = stringField(state.status);
    if (status === "completed" || status === "succeeded") {
      // The bytes live behind /content; the job response itself only describes them.
      return await downloadClip(pollUrl + "/content", base, deadline, send);
    }
    if (status === "failed" || status === "cancelled" || status === "canceled") {
      const reported = state.error !== null && typeof state.error === "object" ? stringField((state.error as Record<string, unknown>).code) : "";
      const why = reported && /^[A-Za-z0-9_.-]{1,64}$/.test(reported) ? " (" + reported + ")" : "";
      return { ok: false, error: status === "failed" ? "The video model could not make this clip" + why + ". Try a shorter or simpler prompt." : "The video job was cancelled before the clip was ready." };
    }
    if (Date.now() + MEDIA_VIDEO_POLL_MS >= deadline) {
      return { ok: false, error: "The video model did not finish in about three minutes. A shorter clip or a simpler prompt usually works; try again later." };
    }
    await new Promise((resolve) => setTimeout(resolve, MEDIA_VIDEO_POLL_MS));
  }
}

function clipMime(bytes: Buffer): string | null {
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp") {
    return bytes.subarray(8, 12).toString("ascii") === "qt  " ? "video/quicktime" : "video/mp4";
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  return null;
}

/** A local video server may hand back plain HTTP; anything else must be TLS. */
function allowedClipUrl(videoUrl: string, base: string): boolean {
  try {
    const url = new URL(videoUrl);
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && new URL(base).protocol === "http:";
  } catch {
    return false;
  }
}

async function downloadClip(videoUrl: string, base: string, deadline: number, send: typeof fetch): Promise<MediaResult> {
  if (!allowedClipUrl(videoUrl, base)) return { ok: false, error: "The video model handed back a clip address this app will not open." };
  const response = await sendRequest(
    send, videoUrl, { method: "GET" }, Math.max(1_000, deadline - Date.now()),
    "Downloading the clip took too long; try a shorter clip.", "This computer could not download the clip from the video model.",
  );
  if (!response.ok) return { ok: false, error: "Downloading the clip failed (HTTP " + response.status + ")." };
  let bytes: Buffer;
  try {
    bytes = await readBoundedBody(response, MEDIA_VIDEO_MAX_BYTES, "The clip is larger than this app accepts");
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The clip could not be read." };
  }
  const mime = clipMime(bytes);
  if (!mime) return { ok: false, error: "The video model returned a file that is not an MP4, WebM or QuickTime clip." };
  let saved;
  try {
    saved = await saveFile(singleChunk(bytes), "generated-video-" + Date.now(), mime);
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 413) return { ok: false, error: "The clip is larger than this app stores, so it was not saved." };
    return { ok: false, error: "The clip could not be saved into this conversation." };
  }
  return { ok: true, attachment: { url: attachmentUrl(saved.path), mime: saved.mime, bytes: saved.bytes } };
}

async function* singleChunk(bytes: Buffer): AsyncGenerator<Uint8Array> {
  yield bytes;
}
