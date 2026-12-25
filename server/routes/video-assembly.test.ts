import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";

import { afterEach, describe, expect, it } from "vitest";

import { createVideoAssemblyEngine, type VideoProcessRunner } from "../video-assembly/engine.ts";
import { createVideoAssemblyRoutes, parseRangeHeader } from "./video-assembly.ts";
import { PASS } from "./table.ts";

const roots: string[] = [];
function root(): string {
  const dir = mkdtempSync(join(tmpdir(), "mb-video-routes-"));
  roots.push(dir);
  return dir;
}
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }); });

let ids = 0;
const nextId = () => (++ids).toString(16).padStart(24, "0");

const runner: VideoProcessRunner = async (_file, args, opts) => {
  const last = args[args.length - 1]!;
  if (args[0] === "-v") return { ok: true, code: 0, stdout: JSON.stringify({ format: { duration: "2", bit_rate: "1000", size: "10", format_name: "mp4" }, streams: [{ codec_type: "video", codec_name: "h264", width: 64, height: 36, avg_frame_rate: "10/1" }, { codec_type: "audio", codec_name: "aac" }] }), stderr: "", notFound: false, timedOut: false };
  if (args.includes("-filters")) return { ok: true, code: 0, stdout: " .. subtitles V->V Render text", stderr: "", notFound: false, timedOut: false };
  if (args.includes("libx264")) { writeFileSync(join(opts.cwd, last), Buffer.from("fake-mp4-stream-content")); return { ok: true, code: 0, stdout: "", stderr: "", notFound: false, timedOut: false }; }
  return { ok: false, code: 1, stdout: "", stderr: "", notFound: false, timedOut: false };
};

function engineFor(dir = root()) {
  return createVideoAssemblyEngine({ rootDir: dir, newId: nextId, runProcess: runner, resolveAsr: () => ({ ok: false, error: "未配置" }) });
}

interface JsonCall { method: string; path: string; url?: string; body?: unknown; headers?: Record<string, string>; req?: unknown; readError?: unknown; }
function jsonCall(engine: ReturnType<typeof engineFor>, call: JsonCall) {
  const handler = createVideoAssemblyRoutes({ engine });
  const sent: { status?: number; body?: any } = {};
  const ctx = {
    req: call.req ?? { headers: call.headers ?? {} },
    res: { setHeader: () => undefined, headersSent: false, writableEnded: false },
    path: call.path, method: call.method, url: new URL("http://local" + (call.url ?? call.path)), auth: {},
    json: (_res: never, status: number, payload: unknown) => { sent.status = status; sent.body = payload; return payload; },
    readBody: async () => { if (call.readError) throw call.readError; return call.body ?? {}; },
  };
  return Promise.resolve(handler(ctx as never)).then((result) => ({ result, sent }));
}

class Collector extends Writable {
  statusCode = 200;
  headers: Record<string, string> = {};
  chunks: Buffer[] = [];
  headersSent = false;
  writableEnded = false;
  _write(chunk: Buffer | string, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    this.chunks.push(Buffer.isBuffer(chunk) ? Buffer.from(chunk) : Buffer.from(chunk));
    callback();
  }
  setHeader(name: string, value: string | number | readonly string[]): this { this.headers[name.toLowerCase()] = String(value); return this; }
  getHeader(name: string): string | undefined { return this.headers[name.toLowerCase()]; }
  override end(chunk?: any, encoding?: any, callback?: any): this { const result = super.end(chunk, encoding, callback); this.headersSent = true; this.writableEnded = true; return result; }
  body(): Buffer { return Buffer.concat(this.chunks); }
}

async function waitTerminal(engine: ReturnType<typeof engineFor>, id: string) {
  for (let i = 0; i < 200; i += 1) {
    const job = engine.getJob(id);
    if (job && (job.status === "succeeded" || job.status === "failed")) return job;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("job did not settle");
}

describe("video assembly HTTP routes", () => {
  it("passes unrelated paths and rejects unknown sub-routes", async () => {
    const engine = engineFor();
    const handler = createVideoAssemblyRoutes({ engine });
    expect(await handler({ req: {}, res: {}, path: "/api/workbenches", method: "GET", url: new URL("http://local/api/workbenches"), json: () => undefined } as never)).toBe(PASS);
    const { sent } = await jsonCall(engine, { method: "GET", path: "/api/video-assembly/unknown" });
    expect(sent.status).toBe(404);
    expect(sent.body.code).toBe("not_found");
  });

  it("lists persisted jobs, fetches one job, and returns sanitized 404s", async () => {
    const engine = engineFor();
    const empty = await jsonCall(engine, { method: "GET", path: "/api/video-assembly/jobs" });
    expect(empty.sent).toEqual({ status: 200, body: { jobs: [] } });
    expect((await jsonCall(engine, { method: "GET", path: "/api/video-assembly/jobs/" + "a".repeat(24) })).sent.status).toBe(404);
    expect((await jsonCall(engine, { method: "GET", path: "/api/video-assembly/jobs/not-an-id" })).sent.status).toBe(404);
    expect((await jsonCall(engine, { method: "DELETE", path: "/api/video-assembly/jobs" })).sent.status).toBe(405);
    expect((await jsonCall(engine, { method: "GET", path: "/api/video-assembly/media" })).sent.status).toBe(405);
  });

  it("imports media by local path and rejects invalid bodies without echoing them", async () => {
    const dir = root();
    const engine = engineFor(dir);
    const file = join(dir, "sample.mp4");
    writeFileSync(file, Buffer.from("video-bytes"));
    const ok = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/media/local", body: { path: file } });
    expect(ok.sent.status).toBe(201);
    expect(ok.sent.body.media).toMatchObject({ name: "sample.mp4", ext: ".mp4", sizeBytes: 11 });
    const bad = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/media/local", body: { path: "relative/secret/path.mp4" } });
    expect(bad.sent.status).toBe(400);
    expect(bad.sent.body.code).toBe("invalid_request");
    expect(JSON.stringify(bad.sent.body)).not.toContain("relative/secret");
    const arrayBody = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/media/local", body: [] });
    expect(arrayBody.sent.status).toBe(400);
    const tooBig = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/jobs", body: {}, readError: Object.assign(new Error("body too large"), { status: 413 }) });
    expect(tooBig.sent).toMatchObject({ status: 413, body: { code: "too_large" } });
  });

  it("accepts a single multipart video upload, enforces the limit and rejects other content types", async () => {
    const engine = createVideoAssemblyEngine({ rootDir: root(), newId: nextId, maxUploadBytes: 8, runProcess: runner });
    const routes = createVideoAssemblyRoutes({ engine });
    const boundary = "----mengbotVideoBoundary";
    const payload = Buffer.from("123456789");
    const body = Buffer.concat([
      Buffer.from("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"C:\\tmp\\my clip.mp4\"\r\nContent-Type: video/mp4\r\n\r\n"),
      payload, Buffer.from("\r\n--" + boundary + "--\r\n"),
    ]);
    const sent: { status?: number; body?: any } = {};
    const req = Readable.from([body]) as Readable & { headers: Record<string, string> };
    req.headers = { "content-type": "multipart/form-data; boundary=" + boundary, "content-length": String(body.length) };
    await routes({ req, res: { setHeader: () => undefined, headersSent: false, writableEnded: false }, path: "/api/video-assembly/media", method: "POST", url: new URL("http://local/api/video-assembly/media"), auth: {}, json: (_r: never, status: number, p: unknown) => { sent.status = status; sent.body = p; return p; }, readBody: async () => ({}) } as never);
    // The route-level upload cap is 500 MB; the engine's own (smaller, injected) cap rejects the decoded bytes with a sanitized 413.
    expect(sent.status).toBe(413);
    expect(sent.body.code).toBe("too_large");
    expect(JSON.stringify(sent.body)).not.toContain("tmp");
    const notMultipart = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/media", req: { headers: { "content-type": "application/json" } } });
    expect(notMultipart.sent).toMatchObject({ status: 415, body: { code: "unsupported_type" } });
    // A small upload succeeds and is stored under a server id, never under the submitted filename.
    const small = createVideoAssemblyEngine({ rootDir: root(), newId: nextId, runProcess: runner });
    const smallRoutes = createVideoAssemblyRoutes({ engine: small });
    const smallBody = Buffer.concat([
      Buffer.from("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"..\\..\\evil name.mp4\"\r\n\r\n"),
      Buffer.from("abc"), Buffer.from("\r\n--" + boundary + "--\r\n"),
    ]);
    const req2 = Readable.from([smallBody]) as Readable & { headers: Record<string, string> };
    req2.headers = { "content-type": "multipart/form-data; boundary=" + boundary };
    const sent2: { status?: number; body?: any } = {};
    await smallRoutes({ req: req2, res: { setHeader: () => undefined, headersSent: false, writableEnded: false }, path: "/api/video-assembly/media", method: "POST", url: new URL("http://local/api/video-assembly/media"), auth: {}, json: (_r: never, status: number, p: unknown) => { sent2.status = status; sent2.body = p; return p; }, readBody: async () => ({}) } as never);
    expect(sent2.status).toBe(201);
    expect(sent2.body.media).toMatchObject({ name: "evil name.mp4", ext: ".mp4", sizeBytes: 3 });
  });

  it("starts jobs with validated input and exposes the real state with artifact URLs", async () => {
    const dir = root();
    const engine = engineFor(dir);
    const file = join(dir, "clip.mp4");
    writeFileSync(file, Buffer.from("video"));
    const media = engine.importLocalPath(file);
    const badKind = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/jobs", body: { kind: "rm-rf", mediaId: media.id } });
    expect(badKind.sent).toMatchObject({ status: 400, body: { code: "invalid_request" } });
    const missing = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/jobs", body: { kind: "extract-subtitles", mediaId: "a".repeat(24) } });
    expect(missing.sent).toMatchObject({ status: 404, body: { code: "media_not_found" } });
    const badSrt = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/jobs", body: { kind: "burn-subtitles", mediaId: media.id, srt: "nope" } });
    expect(badSrt.sent.status).toBe(400);
    expect(badSrt.sent.body.code).toBe("invalid_srt");
    const created = await jsonCall(engine, { method: "POST", path: "/api/video-assembly/jobs", body: { kind: "burn-subtitles", mediaId: media.id, srt: "1\n00:00:00,000 --> 00:00:01,000\nhello\n", fontSize: "large", position: "top" } });
    expect(created.sent.status).toBe(202);
    expect(created.sent.body.job).toMatchObject({ kind: "burn-subtitles", status: "queued", phase: "queued", progress: null, options: { fontSize: "large", position: "top" }, artifacts: [] });
    const job = await waitTerminal(engine, created.sent.body.job.id);
    expect(job.status).toBe("succeeded");
    const fetched = await jsonCall(engine, { method: "GET", path: "/api/video-assembly/jobs/" + job.id });
    expect(fetched.sent.status).toBe(200);
    expect(fetched.sent.body.job.status).toBe("succeeded");
    expect(fetched.sent.body.job.artifacts[0]).toMatchObject({ key: "mp4", url: "/api/video-assembly/jobs/" + job.id + "/artifacts/mp4", mime: "video/mp4" });
    const listed = await jsonCall(engine, { method: "GET", path: "/api/video-assembly/jobs" });
    expect(listed.sent.body.jobs.map((item: { id: string }) => item.id)).toEqual([job.id]);
    expect((await jsonCall(engine, { method: "POST", path: "/api/video-assembly/jobs/abc", body: {} })).sent.status).toBe(405);
  });

  it("streams artifacts with byte ranges and download headers, and refuses unknown keys", async () => {
    const dir = root();
    const engine = engineFor(dir);
    const file = join(dir, "clip.mp4");
    writeFileSync(file, Buffer.from("video"));
    const media = engine.importLocalPath(file);
    const created = engine.createJob({ kind: "burn-subtitles", mediaId: media.id, srt: "1\n00:00:00,000 --> 00:00:01,000\nhello\n" });
    const job = await waitTerminal(engine, created.id);
    const routes = createVideoAssemblyRoutes({ engine });
    const streamRoute = async (url: string, headers: Record<string, string> = {}, method = "GET") => {
      const res = new Collector();
      const req = { headers } as never;
      const result = await routes({ req, res, path: url.split("?")[0], method, url: new URL("http://local" + url), auth: {}, json: (r: Collector, status: number, payload: unknown) => { r.statusCode = status; r.end(JSON.stringify(payload)); return payload; }, readBody: async () => ({}) } as never);
      return { result, res };
    };
    const full = await streamRoute("/api/video-assembly/jobs/" + job.id + "/artifacts/mp4?download=1");
    expect(full.res.statusCode).toBe(200);
    expect(full.res.headers["content-type"]).toBe("video/mp4");
    expect(full.res.headers["content-disposition"]).toContain("attachment");
    expect(full.res.headers["accept-ranges"]).toBe("bytes");
    expect(full.res.body().toString("utf8")).toBe("fake-mp4-stream-content");
    expect(full.res.headers["content-length"]).toBe(String("fake-mp4-stream-content".length));
    const partial = await streamRoute("/api/video-assembly/jobs/" + job.id + "/artifacts/mp4", { range: "bytes=0-3" });
    expect(partial.res.statusCode).toBe(206);
    expect(partial.res.headers["content-range"]).toBe("bytes 0-3/23");
    expect(partial.res.body().toString("utf8")).toBe("fake");
    const suffix = await streamRoute("/api/video-assembly/jobs/" + job.id + "/artifacts/mp4", { range: "bytes=-4" });
    expect(suffix.res.statusCode).toBe(206);
    expect(suffix.res.body().toString("utf8")).toBe("tent");
    const invalid = await streamRoute("/api/video-assembly/jobs/" + job.id + "/artifacts/mp4", { range: "bytes=999-1000" });
    expect(invalid.res.statusCode).toBe(416);
    expect(invalid.res.headers["content-range"]).toBe("bytes */23");
    const missing = await streamRoute("/api/video-assembly/jobs/" + job.id + "/artifacts/srt");
    expect(missing.res.statusCode).toBe(404);
    expect(JSON.parse(missing.res.body().toString("utf8")).code).toBe("not_found");
    const traversal = await streamRoute("/api/video-assembly/jobs/" + job.id + "/artifacts/..%2F..%2Fjobs.json");
    expect(traversal.res.statusCode).toBe(404);
    const head = await streamRoute("/api/video-assembly/jobs/" + job.id + "/artifacts/mp4", {}, "HEAD");
    expect(head.res.statusCode).toBe(200);
    expect(head.res.body().length).toBe(0);
  });

  it("parses a single byte range only", () => {
    expect(parseRangeHeader(undefined, 100)).toBeNull();
    expect(parseRangeHeader("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRangeHeader("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
    expect(parseRangeHeader("bytes=10-999", 100)).toEqual({ start: 10, end: 99 });
    expect(parseRangeHeader("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRangeHeader("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRangeHeader("bytes=100-", 100)).toBe("invalid");
    expect(parseRangeHeader("bytes=20-10", 100)).toBe("invalid");
    expect(parseRangeHeader("bytes=-", 100)).toBe("invalid");
    expect(parseRangeHeader("items=0-5", 100)).toBeNull();
    expect(parseRangeHeader("bytes=0-9,20-29", 100)).toBeNull();
    expect(parseRangeHeader("bytes=0-0", 0)).toBeNull();
  });
});
