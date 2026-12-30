// Renderer client for the local video assembly API. Every call surfaces the server's sanitized
// message/code as VideoAssemblyApiError; nothing is optimistically marked done here.
import {
  videoArtifactUrl,
  type VideoJobKind, type VideoJobResponse, type VideoJobsResponse, type VideoJobView,
  type VideoMediaResponse, type VideoMediaView, type VideoSubtitleFontSize, type VideoSubtitlePosition,
} from "../../shared/video-assembly.ts";

export class VideoAssemblyApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status = 0, code = "network_error") {
    super(message);
    this.name = "VideoAssemblyApiError";
    this.status = status;
    this.code = code;
  }
}

export const VIDEO_ASSEMBLY_API = "/api/video-assembly";

async function failure(response: Response, fallback: string): Promise<VideoAssemblyApiError> {
  let payload: unknown = null;
  try { payload = await response.json(); } catch { /* non-JSON error body */ }
  const record = payload && typeof payload === "object" ? payload as { error?: unknown; code?: unknown } : {};
  const message = typeof record.error === "string" && record.error.trim() ? record.error : fallback;
  const code = typeof record.code === "string" && record.code.trim() ? record.code : "http_" + response.status;
  return new VideoAssemblyApiError(message, response.status, code);
}

async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new VideoAssemblyApiError("连不上本机 MengBot 服务，请确认服务仍在运行后重试。", 0, "network_error");
  }
  if (!response.ok) throw await failure(response, "本机服务没有完成这个请求（HTTP " + response.status + "）。");
  try {
    return await response.json() as T;
  } catch {
    throw new VideoAssemblyApiError("本机服务返回了无法识别的内容。", response.status, "bad_response");
  }
}

/** Recent jobs, newest first, as persisted by the local server. */
export async function listVideoJobs(signal?: AbortSignal): Promise<VideoJobView[]> {
  const data = await requestJson<Partial<VideoJobsResponse>>(VIDEO_ASSEMBLY_API + "/jobs", { signal, headers: { accept: "application/json" } });
  if (!data || !Array.isArray(data.jobs)) throw new VideoAssemblyApiError("任务列表返回格式异常。", 200, "bad_response");
  return data.jobs;
}

export async function getVideoJob(id: string, signal?: AbortSignal): Promise<VideoJobView> {
  const data = await requestJson<Partial<VideoJobResponse>>(VIDEO_ASSEMBLY_API + "/jobs/" + encodeURIComponent(id), { signal, headers: { accept: "application/json" } });
  if (!data || !data.job || typeof data.job !== "object") throw new VideoAssemblyApiError("任务状态返回格式异常。", 200, "bad_response");
  return data.job;
}

export interface VideoJobInput {
  kind: VideoJobKind;
  mediaId: string;
  srt?: string;
  fontSize?: VideoSubtitleFontSize;
  position?: VideoSubtitlePosition;
  frames?: number;
}

export async function createVideoJob(input: VideoJobInput): Promise<VideoJobView> {
  const data = await requestJson<Partial<VideoJobResponse>>(VIDEO_ASSEMBLY_API + "/jobs", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(input),
  });
  if (!data || !data.job || typeof data.job !== "object") throw new VideoAssemblyApiError("任务创建返回格式异常。", 200, "bad_response");
  return data.job;
}

async function parseMedia(response: Response): Promise<VideoMediaView> {
  let data: Partial<VideoMediaResponse> | null = null;
  try { data = await response.json() as Partial<VideoMediaResponse>; } catch { /* handled below */ }
  if (!data || !data.media || typeof data.media.id !== "string" || typeof data.media.name !== "string") throw new VideoAssemblyApiError("素材导入返回格式异常。", response.status, "bad_response");
  return data.media;
}

/** Uploads one browser-selected video as multipart form data (the browser sets the boundary). */
export async function uploadVideoMedia(file: File): Promise<VideoMediaView> {
  const form = new FormData();
  form.append("file", file, file.name);
  let response: Response;
  try {
    response = await fetch(VIDEO_ASSEMBLY_API + "/media", { method: "POST", body: form, headers: { accept: "application/json" } });
  } catch {
    throw new VideoAssemblyApiError("连不上本机 MengBot 服务，请确认服务仍在运行后重试。", 0, "network_error");
  }
  if (!response.ok) throw await failure(response, "素材上传失败（HTTP " + response.status + "）。");
  return parseMedia(response);
}

/** Imports a video already on this machine by absolute path; the server copies it into its media store. */
export async function importLocalVideoPath(path: string): Promise<VideoMediaView> {
  let response: Response;
  try {
    response = await fetch(VIDEO_ASSEMBLY_API + "/media/local", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ path }),
    });
  } catch {
    throw new VideoAssemblyApiError("连不上本机 MengBot 服务，请确认服务仍在运行后重试。", 0, "network_error");
  }
  if (!response.ok) throw await failure(response, "本机素材导入失败（HTTP " + response.status + "）。");
  return parseMedia(response);
}

/** Fetches a generated artifact as text (used to reuse a generated SRT in the burn tool). */
export async function fetchVideoArtifactText(jobId: string, key: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(videoArtifactUrl(jobId, key), { headers: { accept: "text/plain, */*" } });
  } catch {
    throw new VideoAssemblyApiError("连不上本机 MengBot 服务，请确认服务仍在运行后重试。", 0, "network_error");
  }
  if (!response.ok) throw await failure(response, "读取生成的 SRT 失败（HTTP " + response.status + "）。");
  return response.text();
}

/** URL for inline preview (`<video>`, `<img>`). */
export function videoArtifactPreviewUrl(jobId: string, key: string): string {
  return videoArtifactUrl(jobId, key);
}

/** URL that makes the browser download the artifact with a safe filename. */
export function videoArtifactDownloadUrl(jobId: string, key: string): string {
  return videoArtifactUrl(jobId, key) + "?download=1";
}
