import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildSubtitleFilter, type VideoJobView } from "../../shared/video-assembly.ts";
import { VideoAssemblyEngine, VideoEngineError, createVideoAssemblyEngine, type VideoProcessOptions, type VideoProcessResult, type VideoProcessRunner } from "./engine.ts";
import { artifactFilename, artifactMime, requireVideoId, resolveInside } from "./paths.ts";

const PROBE_WIDTH = 160;
const PROBE_HEIGHT = 90;

const ok = (stdout = ""): VideoProcessResult => ({ ok: true, code: 0, stdout, stderr: "", notFound: false, timedOut: false });
const failed = (stderr = "internal ffmpeg details C:\\secret\\path key=sk-should-not-leak"): VideoProcessResult => ({ ok: false, code: 1, stdout: "", stderr, notFound: false, timedOut: false });

function probeJson(duration: number): string {
  return JSON.stringify({
    format: { duration: String(duration), bit_rate: "117828", size: "382943", format_name: "mov,mp4,m4a,3gp,3g2,mj2" },
    streams: [
      { codec_type: "video", codec_name: "h264", width: PROBE_WIDTH, height: PROBE_HEIGHT, avg_frame_rate: "10/1", r_frame_rate: "10/1" },
      { codec_type: "audio", codec_name: "aac" },
    ],
  });
}

interface Recorder {
  calls: Array<{ file: string; args: string[]; cwd: string }>;
  asrInputs: Uint8Array[];
  onAudioProgress?: () => void;
}

function fakeRunner(options: { duration?: number; filterSupport?: boolean; failKind?: "audio" | "burn" | "segment"; probeFails?: boolean; notFound?: boolean } = {}): { runner: VideoProcessRunner; recorder: Recorder } {
  const duration = options.duration ?? 25.04;
  const recorder: Recorder = { calls: [], asrInputs: [] };
  const runner: VideoProcessRunner = async (file, args, opts: VideoProcessOptions) => {
    recorder.calls.push({ file, args: [...args], cwd: opts.cwd });
    if (options.notFound) return { ok: false, code: null, stdout: "", stderr: "", notFound: true, timedOut: false };
    const last = args[args.length - 1]!;
    if (args[0] === "-v" && args[1] === "error") {
      if (options.probeFails) return failed("moov atom not found");
      return ok(probeJson(duration));
    }
    if (args.includes("-filters")) return ok(options.filterSupport === false ? " ... drawtext V->V Draw text" : " ... ass V->V Render\n .. subtitles V->V Render text");
    if (args.includes("segment")) {
      if (options.failKind === "segment") return failed();
      const window = Number(args[args.indexOf("-segment_time") + 1]);
      const count = Math.max(1, Math.ceil(duration / window));
      for (let i = 0; i < count; i += 1) writeFileSync(join(opts.cwd, "chunk-00" + i + ".wav"), Buffer.from("RIFF-chunk-" + i));
      opts.onOutTimeUs?.(Math.round(duration * 1_000_000));
      return ok();
    }
    if (args.includes("-vf") && args.some((arg) => arg.includes("subtitles="))) {
      if (options.failKind === "burn") return failed();
      opts.onOutTimeUs?.(1_000_000);
      opts.onOutTimeUs?.(Math.round(duration * 1_000_000));
      writeFileSync(join(opts.cwd, last), Buffer.from("fake-mp4-bytes"));
      return ok();
    }
    if (args.includes("-frames:v")) {
      writeFileSync(join(opts.cwd, last), Buffer.from("fake-jpeg-" + last));
      return ok();
    }
    if (args.includes("-ar") && args.includes("16000")) {
      if (options.failKind === "audio") return failed();
      opts.onOutTimeUs?.(Math.round(duration * 0.4 * 1_000_000));
      recorder.onAudioProgress?.();
      writeFileSync(join(opts.cwd, last), Buffer.from("RIFF-fake-16k-wav"));
      opts.onOutTimeUs?.(Math.round(duration * 1_000_000));
      return ok();
    }
    return failed("unexpected ffmpeg invocation");
  };
  return { runner, recorder };
}

let counter = 0;
const nextId = () => (++counter).toString(16).padStart(24, "0");

async function waitTerminal(engine: VideoAssemblyEngine, id: string, timeoutMs = 3000): Promise<VideoJobView> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = engine.getJob(id);
    if (job && (job.status === "succeeded" || job.status === "failed")) return job;
    if (Date.now() > deadline) throw new Error("job did not settle: " + id + " " + JSON.stringify(engine.getJob(id)));
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function expectEngineError(action: () => unknown, code: string, status?: number): Promise<VideoEngineError> {
  try {
    await action();
  } catch (error) {
    expect(error).toBeInstanceOf(VideoEngineError);
    const engineError = error as VideoEngineError;
    expect(engineError.code).toBe(code);
    if (status !== undefined) expect(engineError.status).toBe(status);
    return engineError;
  }
  throw new Error("expected a VideoEngineError " + code);
}

const tempRoots: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "mb-video-engine-"));
  tempRoots.push(dir);
  return dir;
}

beforeEach(() => { counter = 0; });
afterEach(() => { for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("video assembly path guards", () => {
  it("keeps every resolved target inside its root", () => {
    const root = tempDir();
    expect(resolveInside(root, "jobs", "abc")).toBe(join(root, "jobs", "abc"));
    for (const bad of ["..", "../x", "a/b", "a\\b", "C:\\Windows", "a:b", ".", ""]) {
      expect(() => resolveInside(root, bad), bad).toThrow();
    }
    expect(requireVideoId("a".repeat(24))).toBe("a".repeat(24));
    expect(() => requireVideoId("../../x")).toThrow();
    expect(artifactFilename("audio")).toBe("audio.wav");
    expect(artifactFilename("srt")).toBe("subtitles.srt");
    expect(artifactFilename("mp4")).toBe("output.mp4");
    expect(artifactFilename("frame-03")).toBe("frame-03.jpg");
    expect(artifactFilename("../secret")).toBeNull();
    expect(artifactFilename("input.srt")).toBeNull();
    expect(artifactMime("mp4")).toBe("video/mp4");
    expect(artifactMime("frame-01")).toBe("image/jpeg");
  });
});

describe("media import", () => {
  it("validates upload type, emptiness and size, then stores bytes under a server-minted id with a sanitized display name", () => {
    const root = tempDir();
    const { runner } = fakeRunner();
    const engine = createVideoAssemblyEngine({ rootDir: root, ffmpegPath: "ffmpeg", ffprobePath: "ffprobe", maxUploadBytes: 16, newId: nextId, runProcess: runner });
    expect(() => engine.importUpload({ originalName: "../../evil.exe", bytes: new Uint8Array([1]) })).toThrowError(/仅支持/);
    try { engine.importUpload({ originalName: "clip.exe", bytes: new Uint8Array([1]) }); } catch (error) { expect((error as VideoEngineError).code).toBe("unsupported_type"); expect((error as VideoEngineError).status).toBe(415); }
    expect(() => engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array() })).toThrowError(/空的/);
    try { engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array(17) }); } catch (error) { expect((error as VideoEngineError).code).toBe("too_large"); expect((error as VideoEngineError).status).toBe(413); }
    const media = engine.importUpload({ originalName: "C:\\Users\\me\\私人 视频.MP4", bytes: new Uint8Array([1, 2, 3, 4]) });
    expect(media).toMatchObject({ name: "私人 视频.MP4", ext: ".mp4", sizeBytes: 4 });
    expect(media.id).toMatch(/^[a-f0-9]{24}$/);
    const stored = join(root, "media", media.id, "source.mp4");
    expect(existsSync(stored)).toBe(true);
    expect([...readFileSync(stored)]).toEqual([1, 2, 3, 4]);
    expect(existsSync(join(root, "media", media.id, "私人 视频.MP4"))).toBe(false);
  });

  it("imports an existing absolute local path by copying, refusing relative, missing, wrong-type and oversized files", () => {
    const root = tempDir();
    const uploads = join(root, "uploads");
    mkdirSync(uploads);
    const source = join(uploads, "本地 素材.MOV");
    writeFileSync(source, Buffer.from("fake-mov-content"));
    const oversized = join(uploads, "big.mp4");
    writeFileSync(oversized, Buffer.alloc(64));
    const wrong = join(uploads, "notes.txt");
    writeFileSync(wrong, "hello");
    const { runner } = fakeRunner();
    const engine = createVideoAssemblyEngine({ rootDir: join(root, "data"), maxUploadBytes: 32, newId: nextId, runProcess: runner });
    expect(() => engine.importLocalPath("clip.mp4")).toThrowError(/绝对路径/);
    expect(() => engine.importLocalPath(join(uploads, "missing.mp4"))).toThrowError(/找不到/);
    expect(() => engine.importLocalPath("")).toThrowError(/完整路径/);
    expect(() => engine.importLocalPath(join(uploads, "no-such-dir", "clip.mp4"))).toThrowError(/找不到/);
    expect(() => engine.importLocalPath(wrong)).toThrowError(/仅支持/);
    expect(() => engine.importLocalPath(oversized)).toThrowError(/太大/);
    expect(() => engine.importLocalPath(uploads)).toThrowError(/仅支持/);
    const media = engine.importLocalPath('"' + source + '"');
    expect(media).toMatchObject({ name: "本地 素材.MOV", ext: ".mov", sizeBytes: 16 });
    const copied = join(root, "data", "media", media.id, "source.mov");
    expect(readFileSync(copied, "utf8")).toBe("fake-mov-content");
    // The original stays where it was; importing copies into the isolated media store.
    expect(existsSync(source)).toBe(true);
  });
});

describe("subtitle extraction", () => {
  it("extracts a real 16 kHz WAV, reports measured ffmpeg progress, and fails honestly when ASR is not configured", async () => {
    const root = tempDir();
    const { runner, recorder } = fakeRunner({ duration: 25.04 });
    let engine!: VideoAssemblyEngine;
    recorder.onAudioProgress = () => {
      const running = engine.listJobs().find((job) => job.status === "running");
      if (running) observed.push({ phase: running.phase, progress: running.progress });
    };
    const observed: Array<{ phase: string; progress: number | null }> = [];
    engine = createVideoAssemblyEngine({ rootDir: root, ffmpegPath: "C:\\tools\\ffmpeg.exe", ffprobePath: "C:\\tools\\ffprobe.exe", newId: nextId, runProcess: runner, resolveAsr: () => ({ ok: false, error: "语音转写还没有钥匙：设置 → 模型与提供方里填一把 DeepSeek API Key。" }) });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1, 2, 3]) });
    const queued = engine.createJob({ kind: "extract-subtitles", mediaId: media.id });
    expect(queued).toMatchObject({ status: "queued", phase: "queued", progress: null, artifacts: [] });
    const job = await waitTerminal(engine, queued.id);
    expect(job.status).toBe("failed");
    expect(job.error).toEqual({ code: "asr_not_configured", message: "语音转写还没有钥匙：设置 → 模型与提供方里填一把 DeepSeek API Key。" });
    expect(job.artifacts).toHaveLength(1);
    expect(job.artifacts[0]).toMatchObject({ key: "audio", name: "audio-16k.wav", mime: "audio/wav", bytes: 17 });
    expect(job.artifacts[0]!.url).toBe("/api/video-assembly/jobs/" + job.id + "/artifacts/audio");
    const probeCall = recorder.calls.find((call) => call.args[0] === "-v");
    expect(probeCall?.file).toBe("C:\\tools\\ffprobe.exe");
    const audioCall = recorder.calls.find((call) => call.args.includes("-ar"));
    expect(audioCall?.file).toBe("C:\\tools\\ffmpeg.exe");
    expect(audioCall?.cwd).toBe(join(root, "jobs", job.id));
    expect(audioCall?.args).toEqual(expect.arrayContaining(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-progress", "pipe:1", "-nostats"]));
    expect(observed).toEqual([{ phase: "extracting-audio", progress: 40 }]);
    const artifact = engine.artifact(job.id, "audio");
    expect(artifact).toMatchObject({ name: "audio-16k.wav", mime: "audio/wav" });
    expect(artifact?.path).toBe(join(root, "jobs", job.id, "audio.wav"));
    expect(engine.artifact(job.id, "../source.mp4")).toBeNull();
    expect(engine.artifact("f".repeat(24), "audio")).toBeNull();
  });

  it("splits the audio into real-time windows and writes a canonical SRT whose cue times are the window boundaries", async () => {
    const root = tempDir();
    const { runner, recorder } = fakeRunner({ duration: 25.04 });
    const text = ["第一段转写", "第二段转写", "第三段\n换行"];
    const transcribe = vi.fn(async (bytes: Uint8Array, mime: string) => { recorder.asrInputs.push(bytes); void bytes; expect(mime).toBe("audio/wav"); return { text: text[transcribe.mock.calls.length - 1] ?? "" }; });
    const engine = createVideoAssemblyEngine({ rootDir: root, ffmpegPath: "ffmpeg", ffprobePath: "ffprobe", newId: nextId, runProcess: runner, resolveAsr: () => ({ ok: true, run: transcribe }) });
    const media = engine.importUpload({ originalName: "访谈.mp4", bytes: new Uint8Array([9]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "extract-subtitles", mediaId: media.id }).id);
    expect(job.status).toBe("succeeded");
    expect(job.error).toBeUndefined();
    expect(job.phase).toBe("finalizing");
    expect(job.progress).toBe(100);
    expect(job.subtitleCueCount).toBe(3);
    expect(job.transcript).toBe("第一段转写\n第二段转写\n第三段\n换行");
    expect(job.artifacts.map((artifact) => artifact.key)).toEqual(["audio", "srt"]);
    expect(transcribe).toHaveBeenCalledTimes(3);
    expect(Buffer.from(recorder.asrInputs[0]!).toString("utf8")).toBe("RIFF-chunk-0");
    const srt = readFileSync(join(root, "jobs", job.id, "subtitles.srt"), "utf8");
    expect(srt).toBe("1\n00:00:00,000 --> 00:00:12,000\n第一段转写\n\n2\n00:00:12,000 --> 00:00:24,000\n第二段转写\n\n3\n00:00:24,000 --> 00:00:25,040\n第三段\n换行\n");
    const chunkCall = recorder.calls.find((call) => call.args.includes("segment"));
    expect(chunkCall?.args).toEqual(expect.arrayContaining(["-f", "segment", "-segment_time", "12", "-reset_timestamps", "1", "-c:a", "pcm_s16le"]));
    expect(engine.artifact(job.id, "srt")?.mime).toBe("application/x-subrip; charset=utf-8");
  });

  it("sanitizes ASR failures (no provider path/key echoed) and keeps the extracted audio", async () => {
    const root = tempDir();
    const { runner } = fakeRunner({ duration: 3 });
    const engine = createVideoAssemblyEngine({
      rootDir: root, ffmpegPath: "ffmpeg", ffprobePath: "ffprobe", newId: nextId, runProcess: runner,
      resolveAsr: () => ({ ok: true, run: async () => { throw new Error("provider rejected request at C:\\Users\\me\\.mengbot\\config.json token=sk-secret"); } }),
    });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "extract-subtitles", mediaId: media.id }).id);
    expect(job.status).toBe("failed");
    expect(job.error?.code).toBe("asr_failed");
    expect(job.error?.message).toContain("[本地路径]");
    expect(job.error?.message).not.toContain("C:\\Users");
    expect(job.error?.message).not.toContain("sk-secret");
    expect(job.artifacts.map((artifact) => artifact.key)).toEqual(["audio"]);
  });

  it("fails cleanly when the video has no audio stream or ffprobe rejects it", async () => {
    const root = tempDir();
    const silentRunner: VideoProcessRunner = async (_file, args) => {
      if (args[0] === "-v") return ok(JSON.stringify({ format: { duration: "2" }, streams: [{ codec_type: "video", codec_name: "h264", width: 10, height: 10 }] }));
      return failed();
    };
    const engine = createVideoAssemblyEngine({ rootDir: join(root, "a"), newId: nextId, runProcess: silentRunner, resolveAsr: () => ({ ok: false, error: "x" }) });
    const media = engine.importUpload({ originalName: "silent.mp4", bytes: new Uint8Array([1]) });
    const silent = await waitTerminal(engine, engine.createJob({ kind: "extract-subtitles", mediaId: media.id }).id);
    expect(silent.error).toMatchObject({ code: "no_audio_stream" });
    expect(silent.artifacts).toEqual([]);
    const { runner } = fakeRunner({ probeFails: true });
    const broken = createVideoAssemblyEngine({ rootDir: join(root, "b"), newId: nextId, runProcess: runner });
    const media2 = broken.importUpload({ originalName: "broken.mp4", bytes: new Uint8Array([1]) });
    const failedJob = await waitTerminal(broken, broken.createJob({ kind: "understand", mediaId: media2.id }).id);
    expect(failedJob.error).toMatchObject({ code: "ffprobe_failed" });
    expect(failedJob.error?.message).not.toContain("moov");
  });

  it("reports missing ffmpeg tools with a clear code", async () => {
    const { runner } = fakeRunner({ notFound: true });
    const engine = createVideoAssemblyEngine({ rootDir: tempDir(), newId: nextId, runProcess: runner });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "understand", mediaId: media.id }).id);
    expect(job.status).toBe("failed");
    expect(job.error?.code).toBe("tools_missing");
    expect(job.error?.message).toContain("ffmpeg");
  });
});

describe("burning subtitles", () => {
  const SRT = "1\n00:00:00,500 --> 00:00:03,000\n你好，视频组装工作台\n\n2\n00:00:04,000 --> 00:00:06,200\nsecond line\n";

  it("validates SRT before creating a job and rejects unknown kinds / media", async () => {
    const { runner } = fakeRunner();
    const engine = createVideoAssemblyEngine({ rootDir: tempDir(), newId: nextId, runProcess: runner });
    expect(() => engine.createJob({ kind: "delete-everything", mediaId: "x" })).toThrowError(/不支持/);
    expect(() => engine.createJob({ kind: "burn-subtitles", mediaId: "a".repeat(24), srt: SRT })).toThrowError(/素材不存在/);
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const invalid = await expectEngineError(() => engine.createJob({ kind: "burn-subtitles", mediaId: media.id, srt: "not a subtitle" }), "invalid_srt", 400);
    expect(invalid.message).toContain("SRT");
    expect((await expectEngineError(() => engine.createJob({ kind: "burn-subtitles", mediaId: media.id, srt: "  " }), "invalid_srt", 400)).message).toContain("SRT");
    expect(engine.listJobs()).toEqual([]);
  });

  it("renders a hard-subtitled MP4 with the chosen style and records the artifact", async () => {
    const root = tempDir();
    const { runner, recorder } = fakeRunner({ duration: 6.5 });
    const engine = createVideoAssemblyEngine({ rootDir: root, newId: nextId, runProcess: runner });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1, 2]) });
    const queued = engine.createJob({ kind: "burn-subtitles", mediaId: media.id, srt: SRT, fontSize: "large", position: "top" });
    expect(queued.options).toEqual({ fontSize: "large", position: "top" });
    expect(queued.subtitleCueCount).toBe(2);
    const job = await waitTerminal(engine, queued.id);
    expect(job.status).toBe("succeeded");
    expect(job.artifacts).toHaveLength(1);
    expect(job.artifacts[0]).toMatchObject({ key: "mp4", name: "subtitled-video.mp4", mime: "video/mp4", bytes: 14 });
    const burn = recorder.calls.find((call) => call.args.includes("libx264"));
    expect(burn?.cwd).toBe(join(root, "jobs", job.id));
    expect(burn?.args[burn.args.indexOf("-vf") + 1]).toBe(buildSubtitleFilter("input.srt", { fontSize: "large", position: "top" }));
    expect(burn?.args).toEqual(expect.arrayContaining(["-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats"]));
    expect(burn?.args[burn.args.length - 1]).toBe("output.mp4");
    // Normalized SRT and the source copy live in the job's own directory.
    expect(readFileSync(join(root, "jobs", job.id, "input.srt"), "utf8")).toContain("00:00:00,500 --> 00:00:03,000\n你好，视频组装工作台");
    expect(statSync(engine.artifact(job.id, "mp4")!.path).isFile()).toBe(true);
  });

  it("fails clearly when ffmpeg has no subtitles filter, and never reports a produced MP4", async () => {
    const { runner, recorder } = fakeRunner({ duration: 6.5, filterSupport: false });
    const engine = createVideoAssemblyEngine({ rootDir: tempDir(), newId: nextId, runProcess: runner });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "burn-subtitles", mediaId: media.id, srt: SRT }).id);
    expect(job.status).toBe("failed");
    expect(job.error?.code).toBe("subtitle_filter_unavailable");
    expect(job.error?.message).toContain("libass");
    expect(job.artifacts).toEqual([]);
    expect(recorder.calls.some((call) => call.args.includes("libx264"))).toBe(false);
    expect(engine.artifact(job.id, "mp4")).toBeNull();
  });

  it("sanitizes ffmpeg render failures into a readable message", async () => {
    const { runner } = fakeRunner({ duration: 6.5, failKind: "burn" });
    const engine = createVideoAssemblyEngine({ rootDir: tempDir(), newId: nextId, runProcess: runner });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "burn-subtitles", mediaId: media.id, srt: SRT }).id);
    expect(job.status).toBe("failed");
    expect(job.error?.code).toBe("ffmpeg_failed");
    expect(job.error?.message).toContain("字幕压制失败");
    expect(job.error?.message).not.toContain("secret");
    expect(job.error?.message).not.toContain("sk-should-not-leak");
  });
});

describe("video understanding", () => {
  it("returns real ffprobe facts, sampled frames and a grounded prompt without inventing a transcript when ASR is absent", async () => {
    const root = tempDir();
    const { runner, recorder } = fakeRunner({ duration: 12.5 });
    const engine = createVideoAssemblyEngine({ rootDir: root, newId: nextId, runProcess: runner, resolveAsr: () => ({ ok: false, error: "语音转写还没有钥匙。" }) });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "understand", mediaId: media.id, frames: 4 }).id);
    expect(job.status).toBe("succeeded");
    expect(job.info).toEqual({ durationSec: 12.5, width: PROBE_WIDTH, height: PROBE_HEIGHT, videoCodec: "h264", audioCodec: "aac", frameRate: 10, bitrate: 117828, sizeBytes: 382943, formatName: "mov,mp4,m4a,3gp,3g2,mj2" });
    expect(job.asr).toEqual({ status: "not_configured", message: "语音转写还没有钥匙。" });
    expect(job.transcript).toBeUndefined();
    expect(job.artifacts.map((artifact) => artifact.key)).toEqual(["frame-01", "frame-02", "frame-03", "frame-04", "brief"]);
    const frameCalls = recorder.calls.filter((call) => call.args.includes("-frames:v"));
    expect(frameCalls).toHaveLength(4);
    expect(frameCalls[0]!.args[frameCalls[0]!.args.indexOf("-ss") + 1]).toBe("1.563");
    expect(recorder.calls.some((call) => call.args.includes("-ar"))).toBe(false);
    expect(job.prompt).toContain("【素材信息】");
    expect(job.prompt).toContain("时长：00:12（12.5 秒）");
    expect(job.prompt).toContain("分辨率：160 × 90");
    expect(job.prompt).toContain("（未获得语音转写");
    expect(job.prompt).not.toContain("第一段");
    const brief = readFileSync(join(root, "jobs", job.id, "brief.md"), "utf8");
    expect(brief).toContain("# 视频理解简报");
    expect(brief).toContain("未调用对话模型生成摘要");
    expect(brief).toContain("未获得转写：语音转写还没有钥匙。");
    expect(engine.artifact(job.id, "brief")?.name).toBe("video-brief.md");
    for (let index = 1; index <= 4; index += 1) {
      const frame = artifactFilename("frame-0" + index)!;
      expect(readFileSync(join(root, "jobs", job.id, frame), "utf8")).toBe("fake-jpeg-" + frame);
    }
  });

  it("adds real per-window transcript text and an SRT when ASR is configured", async () => {
    const { runner } = fakeRunner({ duration: 12 });
    const transcribe = vi.fn(async () => ({ text: "这是真实转写" }));
    const engine = createVideoAssemblyEngine({ rootDir: tempDir(), newId: nextId, runProcess: runner, resolveAsr: () => ({ ok: true, run: transcribe }) });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "understand", mediaId: media.id, frames: 2 }).id);
    expect(job.status).toBe("succeeded");
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(job.asr).toEqual({ status: "ok", chunks: 1 });
    expect(job.transcript).toBe("这是真实转写");
    expect(job.subtitleCueCount).toBe(1);
    expect(job.artifacts.map((artifact) => artifact.key)).toEqual(["frame-01", "frame-02", "audio", "srt", "brief"]);
    expect(job.prompt).toContain("这是真实转写");
    const srt = readFileSync(join(engine.artifact(job.id, "srt")!.path), "utf8");
    expect(srt).toBe("1\n00:00:00,000 --> 00:00:12,000\n这是真实转写\n");
  });

  it("keeps the facts, frames and prompt when speech fails during understanding", async () => {
    const { runner } = fakeRunner({ duration: 5 });
    const engine = createVideoAssemblyEngine({ rootDir: tempDir(), newId: nextId, runProcess: runner, resolveAsr: () => ({ ok: true, run: async () => { throw new Error("ASR gateway timeout"); } }) });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "understand", mediaId: media.id, frames: 1 }).id);
    expect(job.status).toBe("succeeded");
    expect(job.asr?.status).toBe("failed");
    expect(job.asr?.message).toContain("ASR gateway timeout");
    expect(job.transcript).toBeUndefined();
    expect(job.artifacts.map((artifact) => artifact.key)).toContain("brief");
    expect(job.artifacts.map((artifact) => artifact.key)).toContain("frame-01");
    expect(job.artifacts.some((artifact) => artifact.key === "srt")).toBe(false);
  });
});

describe("persistence and recovery", () => {
  it("persists the recent list and artifacts across engine restarts (new instance on the same data dir)", async () => {
    const root = tempDir();
    const { runner } = fakeRunner({ duration: 3 });
    const engine = createVideoAssemblyEngine({ rootDir: root, newId: nextId, runProcess: runner, resolveAsr: () => ({ ok: false, error: "未配置" }) });
    const media = engine.importUpload({ originalName: "clip.mp4", bytes: new Uint8Array([1]) });
    const job = await waitTerminal(engine, engine.createJob({ kind: "extract-subtitles", mediaId: media.id }).id);
    const restarted = createVideoAssemblyEngine({ rootDir: root, newId: nextId, runProcess: runner });
    expect(restarted.listJobs()).toEqual([engine.getJob(job.id)]);
    expect(restarted.getJob(job.id)).toMatchObject({ status: "failed", error: { code: "asr_not_configured" }, artifacts: [{ key: "audio" }] });
    expect(restarted.artifact(job.id, "audio")?.path).toBe(join(root, "jobs", job.id, "audio.wav"));
    // Media imported before the restart can still start a new job afterwards. The restarted instance has no ASR resolver wired.
    const next = await waitTerminal(restarted, restarted.createJob({ kind: "understand", mediaId: media.id, frames: 1 }).id);
    expect(next.status).toBe("succeeded");
    expect(next.asr?.status).toBe("not_configured");
    expect(next.artifacts.map((artifact) => artifact.key)).toEqual(["frame-01", "brief"]);
    expect(restarted.listJobs().map((item) => item.id)).toEqual([next.id, job.id]);
  });

  it("marks jobs that were running when the process stopped as interrupted and never leaves them spinning", () => {
    const root = tempDir();
    mkdirSync(join(root, "jobs"), { recursive: true });
    const stale = {
      id: "c".repeat(24), kind: "burn-subtitles", status: "running", phase: "rendering", progress: 57, createdAt: 100, startedAt: 200,
      mediaId: "d".repeat(24), sourceName: "clip.mp4", artifacts: [],
    };
    const done = { ...stale, id: "e".repeat(24), status: "succeeded", phase: "finalizing", progress: 100, finishedAt: 300 };
    const queued = { ...stale, id: "f".repeat(24), status: "queued", phase: "queued", progress: null };
    writeFileSync(join(root, "jobs.json"), JSON.stringify({ version: 1, jobs: [stale, done, queued] }));
    const engine = createVideoAssemblyEngine({ rootDir: root, newId: nextId, runProcess: fakeRunner().runner });
    const settled = engine.getJob("c".repeat(24));
    expect(settled).toMatchObject({ status: "failed", phase: "rendering", progress: null, error: { code: "interrupted" } });
    expect(settled?.finishedAt).toBeTypeOf("number");
    expect(engine.getJob("e".repeat(24))?.status).toBe("succeeded");
    expect(engine.getJob("f".repeat(24))).toMatchObject({ status: "failed", error: { code: "interrupted" } });
    // The recovery is persisted, so a further restart does not change it again.
    const again = createVideoAssemblyEngine({ rootDir: root, runProcess: fakeRunner().runner });
    expect(again.getJob("c".repeat(24))?.finishedAt).toBe(settled?.finishedAt);
  });
});
