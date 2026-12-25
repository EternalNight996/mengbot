// HTTP surface of the local video assembly workbench.
//
//   GET  /api/video-assembly/jobs                         recent persisted jobs
//   POST /api/video-assembly/jobs                         start a job (extract-subtitles | burn-subtitles | understand)
//   GET  /api/video-assembly/jobs/:id                     one job with measured progress / sanitized error
//   GET  /api/video-assembly/jobs/:id/artifacts/:key      produced file (audio | srt | mp4 | brief | frame-NN); ?download=1
//   POST /api/video-assembly/media                        multipart upload of one video file
//   POST /api/video-assembly/media/local                  import a video path already on this machine
//
// All handlers here run behind the server's normal request authentication. Uploads are bounded
// while streaming; file names and ids are re-validated by the engine before touching disk.
import { createReadStream, statSync } from "node:fs";
import { Readable, Transform } from "node:stream";

import { VIDEO_MAX_UPLOAD_BYTES } from "../../shared/video-assembly.ts";
import { VideoEngineError, type VideoAssemblyEngine } from "../video-assembly/engine.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface VideoAssemblyRouteDeps {
  engine: VideoAssemblyEngine;
  /** Test seam: overrides the multipart body limit. */
  maxUploadBytes?: number;
}

const JOBS = /^\/api\/video-assembly\/jobs$/;
const JOB = /^\/api\/video-assembly\/jobs\/([^/]+)$/;
const ARTIFACT = /^\/api\/video-assembly\/jobs\/([^/]+)\/artifacts\/([^/]+)$/;
const MEDIA = /^\/api\/video-assembly\/media$/;
const MEDIA_LOCAL = /^\/api\/video-assembly\/media\/local$/;
const MAX_FORM_OVERHEAD = 1024 * 1024;

function safeDecode(value: string): string {
  try { return decodeURIComponent(value); } catch { return ""; }
}

function tooLargeMessage(limit: number): string {
  return "文件太大（上限 " + Math.round(limit / 1024 / 1024) + " MB）。";
}

async function readJson(req: RouteContext["req"], readBody: RouteContext["readBody"], limit: number): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await readBody(req, limit);
  } catch (error) {
    const status = (error as { status?: number } | null)?.status;
    if (status === 413) throw new VideoEngineError(413, "too_large", "请求内容太大。");
    throw new VideoEngineError(400, "invalid_request", "请求格式不正确。");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new VideoEngineError(400, "invalid_request", "请求格式不正确。");
  return body as Record<string, unknown>;
}

/** Reads one multipart `file` part, enforcing the byte limit on the stream and again on the decoded bytes. */
async function uploadedVideo(req: RouteContext["req"], limit: number): Promise<{ name: string; bytes: Uint8Array }> {
  const type = String(req.headers["content-type"] ?? "");
  if (!/^multipart\/form-data;/i.test(type)) throw new VideoEngineError(415, "unsupported_type", "请通过表单上传视频文件。");
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit + MAX_FORM_OVERHEAD) throw new VideoEngineError(413, "too_large", tooLargeMessage(limit));
  let bytes = 0;
  const limited = req.pipe(new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      done(bytes > limit + MAX_FORM_OVERHEAD ? new VideoEngineError(413, "too_large", tooLargeMessage(limit)) : null, chunk);
    },
  }));
  req.once("error", (error) => limited.destroy(error));
  let form: FormData;
  try {
    form = await new Request("http://upload.invalid/", {
      method: "POST", headers: { "content-type": type }, body: Readable.toWeb(limited) as ReadableStream, duplex: "half",
    } as RequestInit).formData();
  } catch (error) {
    if (error instanceof VideoEngineError) throw error;
    if (bytes > limit + MAX_FORM_OVERHEAD) throw new VideoEngineError(413, "too_large", tooLargeMessage(limit));
    throw new VideoEngineError(400, "invalid_request", "上传表单无法解析，请重新选择视频文件。");
  }
  const files = form.getAll("file").filter((entry): entry is File => typeof entry !== "string");
  if (files.length === 0) throw new VideoEngineError(400, "invalid_request", "没有收到视频文件，请重新选择。");
  if (files.length > 1) throw new VideoEngineError(400, "invalid_request", "一次只能上传一个视频文件。");
  const file = files[0]!;
  const data = new Uint8Array(await file.arrayBuffer());
  if (data.byteLength > limit) throw new VideoEngineError(413, "too_large", tooLargeMessage(limit));
  return { name: file.name, bytes: data };
}

interface ByteRange { start: number; end: number; }

/** Parses a single `bytes=start-end` range; null means "serve the whole file". */
export function parseRangeHeader(header: string | undefined, size: number): ByteRange | "invalid" | null {
  if (!header || size <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return "invalid";
  let start: number;
  let end: number;
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? size - 1 : Number(rawEnd);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) return "invalid";
  return { start, end: Math.min(end, size - 1) };
}

export function createVideoAssemblyRoutes(deps: VideoAssemblyRouteDeps): RouteHandler {
  const { engine } = deps;
  const limit = deps.maxUploadBytes ?? VIDEO_MAX_UPLOAD_BYTES;

  return async (ctx) => {
    const { req, res, path, method, json, readBody } = ctx;
    if (!path.startsWith("/api/video-assembly/")) return PASS;

    try {
      // ---- recent jobs -----------------------------------------------------------------------------------------
      if (JOBS.test(path)) {
        res.setHeader("cache-control", "no-store");
        if (method === "GET") return json(res, 200, { jobs: engine.listJobs() });
        if (method === "POST") {
          const body = await readJson(req, readBody, 1024 * 1024);
          const job = engine.createJob({ kind: body.kind, mediaId: body.mediaId, srt: body.srt, fontSize: body.fontSize, position: body.position, frames: body.frames });
          return json(res, 202, { job });
        }
        return json(res, 405, { error: "method not allowed", code: "invalid_request" });
      }

      // ---- media import ----------------------------------------------------------------------------------------
      if (MEDIA.test(path)) {
        if (method !== "POST") return json(res, 405, { error: "method not allowed", code: "invalid_request" });
        const upload = await uploadedVideo(req, limit);
        const media = engine.importUpload({ originalName: upload.name, bytes: upload.bytes });
        return json(res, 201, { media });
      }
      if (MEDIA_LOCAL.test(path)) {
        if (method !== "POST") return json(res, 405, { error: "method not allowed", code: "invalid_request" });
        const body = await readJson(req, readBody, 16 * 1024);
        const media = engine.importLocalPath(body.path);
        return json(res, 201, { media });
      }

      // ---- one job ---------------------------------------------------------------------------------------------
      const artifactMatch = ARTIFACT.exec(path);
      if (artifactMatch) {
        if (method !== "GET" && method !== "HEAD") return json(res, 405, { error: "method not allowed", code: "invalid_request" });
        const found = engine.artifact(safeDecode(artifactMatch[1]!), safeDecode(artifactMatch[2]!));
        if (!found) return json(res, 404, { error: "产物不存在，可能任务尚未完成或已被移除。", code: "not_found" });
        let size: number;
        try { size = statSync(found.path).size; } catch { return json(res, 404, { error: "产物不存在，可能任务尚未完成或已被移除。", code: "not_found" }); }
        const download = ctx.url.searchParams.get("download") === "1";
        const range = parseRangeHeader(typeof req.headers.range === "string" ? req.headers.range : undefined, size);
        if (range === "invalid") {
          res.setHeader("content-range", "bytes */" + size);
          return json(res, 416, { error: "请求的文件范围无效。", code: "invalid_request" });
        }
        res.setHeader("content-type", found.mime);
        res.setHeader("cache-control", "no-store");
        res.setHeader("accept-ranges", "bytes");
        res.setHeader("content-disposition", (download ? "attachment" : "inline") + '; filename="' + found.name.replace(/[^A-Za-z0-9._-]/g, "_") + '"');
        const start = range ? range.start : 0;
        const end = range ? range.end : size - 1;
        res.setHeader("content-length", String(size === 0 ? 0 : end - start + 1));
        if (range) res.setHeader("content-range", "bytes " + start + "-" + end + "/" + size);
        res.statusCode = range ? 206 : 200;
        if (method === "HEAD" || size === 0) { res.end(); return; }
        await new Promise<void>((resolvePromise) => {
          const stream = createReadStream(found.path, { start, end });
          stream.on("error", () => { res.destroy(); resolvePromise(); });
          res.on("close", () => { stream.destroy(); resolvePromise(); });
          stream.on("end", () => resolvePromise());
          stream.pipe(res);
        });
        return;
      }
      const jobMatch = JOB.exec(path);
      if (jobMatch) {
        res.setHeader("cache-control", "no-store");
        if (method !== "GET") return json(res, 405, { error: "method not allowed", code: "invalid_request" });
        const job = engine.getJob(safeDecode(jobMatch[1]!));
        if (!job) return json(res, 404, { error: "任务不存在，可能尚未创建或已被移除。", code: "not_found" });
        return json(res, 200, { job });
      }
      return json(res, 404, { error: "接口不存在。", code: "not_found" });
    } catch (error) {
      if (error instanceof VideoEngineError) return json(res, error.status, { error: error.message, code: error.code });
      console.warn("[video-assembly] request failed", error instanceof Error ? error.name : "unknown");
      return json(res, 500, { error: "服务暂时无法处理这个请求，请稍后重试。", code: "internal_error" });
    }
  };
}
