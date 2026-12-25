// Local video workbench engine: media import, isolated job directories, real ffmpeg/ffprobe runs
// (argument arrays, no shell), ASR through MengBot's configured transcription runner, and a small
// persisted job log. No result is invented: every artifact points at a file this engine wrote, every
// progress percentage comes from ffmpeg's own output timestamp or completed work units.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, resolve } from "node:path";

import {
  VIDEO_MAX_FRAMES, VIDEO_MAX_UPLOAD_BYTES, VIDEO_RECENT_LIMIT,
  buildAudioExtractArgs, buildChunkArgs, buildFrameArgs, buildProbeArgs, buildSubtitleBurnArgs,
  cuesFromTranscriptChunks, formatSrt, isSafeVideoId, isTerminalVideoJobStatus, isVideoArtifactKey, isVideoJobKind,
  parseProbeOutput, parseSrt, planFrameTimestamps, planTranscriptionWindows, progressPercentFromOutTime,
  progressVideoJob, sanitizeDisplayName, sanitizeErrorMessage, settleVideoJob, startVideoJob,
  videoArtifactUrl, videoExtensionFor,
  type VideoAsrOutcome, type VideoErrorCode, type VideoJobArtifact, type VideoJobKind, type VideoJobPhase,
  type VideoJobRecord, type VideoJobView, type VideoMediaInfo, type VideoMediaView, type VideoSubtitleCue,
  type VideoSubtitleFontSize, type VideoSubtitlePosition,
} from "../../shared/video-assembly.ts";
import { artifactFilename, artifactMime, resolveInside } from "./paths.ts";

export class VideoEngineError extends Error {
  readonly status: number;
  readonly code: VideoErrorCode;
  constructor(status: number, code: VideoErrorCode, message: string) {
    super(message);
    this.name = "VideoEngineError";
    this.status = status;
    this.code = code;
  }
}

export interface VideoProcessResult {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  notFound: boolean;
  timedOut: boolean;
}

export interface VideoProcessOptions {
  cwd: string;
  /** Called with ffmpeg's reported output timestamp (microseconds) whenever it reports progress. */
  onOutTimeUs?: (outTimeUs: number | null) => void;
  timeoutMs?: number;
}

export type VideoProcessRunner = (file: string, args: string[], options: VideoProcessOptions) => Promise<VideoProcessResult>;

/** Spawns a binary directly with an argument array (never a shell string). */
export const runVideoProcess: VideoProcessRunner = (file, args, options) => new Promise((resolvePromise) => {
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(file, args, { cwd: options.cwd, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    resolvePromise({ ok: false, code: null, stdout: "", stderr: "", notFound: (error as NodeJS.ErrnoException).code === "ENOENT", timedOut: false });
    return;
  }
  let stdout = "";
  let stderr = "";
  let lineBuffer = "";
  let lastOutTimeUs: number | null = null;
  let settled = false;
  let timedOut = false;
  const timeoutMs = options.timeoutMs ?? 30 * 60_000;
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
  const finish = (result: VideoProcessResult) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolvePromise(result);
  };
  child.on("error", (error) => finish({ ok: false, code: null, stdout, stderr, notFound: (error as NodeJS.ErrnoException).code === "ENOENT", timedOut: false }));
  child.stdout?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    if (stdout.length < 2_000_000) stdout += text;
    if (!options.onOutTimeUs) return;
    lineBuffer += text;
    const lines = lineBuffer.split(/\r?\n/);
    lineBuffer = lines.pop() ?? "";
    for (const line of lines) {
      const eq = line.indexOf("=");
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      const value = line.slice(eq + 1).trim();
      if (key === "out_time_us" || key === "out_time_ms") {
        const parsed = Number(value);
        if (Number.isFinite(parsed) && parsed >= 0) lastOutTimeUs = parsed;
      } else if (key === "progress") {
        options.onOutTimeUs(lastOutTimeUs);
      }
    }
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
    if (stderr.length > 16_000) stderr = stderr.slice(-16_000);
  });
  child.on("close", (code) => finish({ ok: code === 0, code, stdout, stderr, notFound: false, timedOut }));
});

export type VideoTranscriber = (audio: Uint8Array, mime: string, model?: string) => Promise<{ text: string; seconds?: number }>;
export type VideoAsrResolution = { ok: true; run: VideoTranscriber } | { ok: false; error: string };

export interface VideoAssemblyOptions {
  /** DATA_DIR/video-assembly: media/, jobs/ and the persisted indexes live here. */
  rootDir: string;
  ffmpegPath?: string;
  ffprobePath?: string;
  /** Resolves MengBot's already-configured ASR runner (resolveTranscription from routes/transcribe.ts). */
  resolveAsr?: () => VideoAsrResolution;
  now?: () => number;
  newId?: () => string;
  maxUploadBytes?: number;
  concurrency?: number;
  runProcess?: VideoProcessRunner;
}

const ARTIFACT_NAMES: Record<string, string> = {
  audio: "audio-16k.wav",
  srt: "subtitles.srt",
  mp4: "subtitled-video.mp4",
  brief: "video-brief.md",
};

function artifactName(key: string): string {
  return ARTIFACT_NAMES[key] ?? key + ".jpg";
}

function toolsMissing(): VideoEngineError {
  return new VideoEngineError(503, "tools_missing", "本机找不到视频处理工具（ffmpeg / ffprobe）。请安装 ffmpeg 并加入 PATH，或设置 MB_FFMPEG_PATH / MB_FFPROBE_PATH 后重启 MengBot。");
}

/** Keeps provider/IO messages short, strips control characters and anything that looks like a local path. */
function redactMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : "";
  const withoutSecrets = raw
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "[已隐藏]")
    .replace(/\bsk-[A-Za-z0-9_-]{4,}\b/g, "[已隐藏]")
    .replace(/(?:api[_-]?key|access[_-]?token|token|secret|password)\s*[=:]\s*[^\s，。；;,]+/gi, "[已隐藏]");
  const withoutPaths = withoutSecrets.replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\s，。；;]+/g, "[本地路径]");
  return sanitizeErrorMessage(withoutPaths, fallback);
}

interface ProbedMedia extends VideoMediaInfo { hasVideo: boolean; hasAudio: boolean; }

interface StoredJobFile { version: 1; jobs: VideoJobRecord[]; }
interface StoredMediaFile { version: 1; media: VideoMediaView[]; }

const BURN_SIZES: readonly VideoSubtitleFontSize[] = ["small", "medium", "large"];

export class VideoAssemblyEngine {
  readonly rootDir: string;
  private readonly mediaDir: string;
  private readonly jobsDir: string;
  private readonly jobsFile: string;
  private readonly mediaFile: string;
  private readonly ffmpegPath: string;
  private readonly ffprobePath: string;
  private readonly resolveAsr?: () => VideoAsrResolution;
  private readonly now: () => number;
  private readonly mintId: () => string;
  private readonly maxUploadBytes: number;
  private readonly concurrency: number;
  private readonly runner: VideoProcessRunner;
  private jobs: VideoJobRecord[] = [];
  private media: VideoMediaView[] = [];
  private readonly queue: string[] = [];
  private active = 0;
  private subtitleFilterCache: boolean | undefined;

  constructor(options: VideoAssemblyOptions) {
    this.rootDir = resolve(options.rootDir);
    this.mediaDir = resolveInside(this.rootDir, "media");
    this.jobsDir = resolveInside(this.rootDir, "jobs");
    this.jobsFile = resolveInside(this.rootDir, "jobs.json");
    this.mediaFile = resolveInside(this.rootDir, "media.json");
    this.ffmpegPath = options.ffmpegPath ?? process.env.MB_FFMPEG_PATH ?? "ffmpeg";
    this.ffprobePath = options.ffprobePath ?? process.env.MB_FFPROBE_PATH ?? "ffprobe";
    if (options.resolveAsr) this.resolveAsr = options.resolveAsr;
    this.now = options.now ?? (() => Date.now());
    this.mintId = options.newId ?? (() => randomBytes(12).toString("hex"));
    this.maxUploadBytes = options.maxUploadBytes ?? VIDEO_MAX_UPLOAD_BYTES;
    this.concurrency = Math.max(1, Math.min(4, options.concurrency ?? 2));
    this.runner = options.runProcess ?? runVideoProcess;
    mkdirSync(this.rootDir, { recursive: true });
    mkdirSync(this.mediaDir, { recursive: true });
    mkdirSync(this.jobsDir, { recursive: true });
    this.loadState();
  }

  // ------------------------------------------------------------------------------------------------------------
  // Persistence

  private loadState(): void {
    try {
      const raw = JSON.parse(readFileSync(this.jobsFile, "utf8")) as Partial<StoredJobFile>;
      if (raw && Array.isArray(raw.jobs)) {
        this.jobs = raw.jobs.filter((job): job is VideoJobRecord => Boolean(job) && typeof job === "object"
          && isSafeVideoId(String(job.id)) && isVideoJobKind(job.kind) && Array.isArray(job.artifacts));
      }
    } catch { /* first run or unreadable index: start with an empty recent list */ }
    try {
      const raw = JSON.parse(readFileSync(this.mediaFile, "utf8")) as Partial<StoredMediaFile>;
      if (raw && Array.isArray(raw.media)) {
        this.media = raw.media.filter((item): item is VideoMediaView => Boolean(item) && typeof item === "object" && isSafeVideoId(String(item.id)) && typeof item.ext === "string");
      }
    } catch { /* no imported media yet */ }
    // Jobs that were in flight when the process stopped can never finish: record that honestly.
    let changed = false;
    const at = this.now();
    this.jobs = this.jobs.map((job) => {
      if (isTerminalVideoJobStatus(job.status)) return job;
      changed = true;
      return settleVideoJob(job, { ok: false, error: { code: "interrupted", message: "服务重启时该任务仍在运行，已中断；请重新运行。" } }, at);
    });
    if (changed) this.persistJobs();
  }

  private writeJsonAtomic(file: string, data: unknown): void {
    const temp = file + ".tmp-" + process.pid;
    writeFileSync(temp, JSON.stringify(data), "utf8");
    renameSync(temp, file);
  }

  private persistJobs(): void {
    this.writeJsonAtomic(this.jobsFile, { version: 1, jobs: this.jobs } satisfies StoredJobFile);
  }

  private persistMedia(): void {
    this.writeJsonAtomic(this.mediaFile, { version: 1, media: this.media } satisfies StoredMediaFile);
  }

  private current(id: string): VideoJobRecord | undefined {
    return this.jobs.find((job) => job.id === id);
  }

  private patchJob(id: string, update: (job: VideoJobRecord) => VideoJobRecord): VideoJobRecord | undefined {
    const index = this.jobs.findIndex((job) => job.id === id);
    if (index < 0) return undefined;
    const next = update(this.jobs[index]!);
    if (next === this.jobs[index]) return next;
    this.jobs[index] = next;
    this.persistJobs();
    return next;
  }

  private jobDir(id: string): string {
    return resolveInside(this.jobsDir, id);
  }

  private mediaPath(media: VideoMediaView): string {
    return resolveInside(this.mediaDir, media.id, "source" + media.ext);
  }

  // ------------------------------------------------------------------------------------------------------------
  // Public reads / imports

  toView(job: VideoJobRecord): VideoJobView {
    return { ...job, artifacts: job.artifacts.map((artifact) => ({ ...artifact, url: videoArtifactUrl(job.id, artifact.key) })) };
  }

  listJobs(): VideoJobView[] {
    return [...this.jobs].sort((a, b) => b.createdAt - a.createdAt).map((job) => this.toView(job));
  }

  getJob(id: string): VideoJobView | undefined {
    if (!isSafeVideoId(id)) return undefined;
    const job = this.current(id);
    return job ? this.toView(job) : undefined;
  }

  /** Absolute path + download metadata for a produced artifact, or null when it never existed. */
  artifact(id: string, key: string): { path: string; name: string; mime: string } | null {
    if (!isSafeVideoId(id) || !isVideoArtifactKey(key)) return null;
    const job = this.current(id);
    if (!job || !job.artifacts.some((artifact) => artifact.key === key)) return null;
    const filename = artifactFilename(key);
    if (!filename) return null;
    try {
      const path = resolveInside(this.jobDir(id), filename);
      if (!existsSync(path)) return null;
      return { path, name: artifactName(key), mime: artifactMime(key) };
    } catch {
      return null;
    }
  }

  importUpload(input: { originalName: unknown; bytes: Uint8Array }): VideoMediaView {
    const originalName = typeof input.originalName === "string" ? input.originalName : "";
    const ext = videoExtensionFor(originalName);
    if (!ext) throw new VideoEngineError(415, "unsupported_type", "仅支持 MP4、MOV、MKV、WebM、M4V、AVI 视频文件。");
    const size = input.bytes.byteLength;
    if (size === 0) throw new VideoEngineError(400, "empty_file", "文件是空的，请重新选择视频。");
    if (size > this.maxUploadBytes) throw new VideoEngineError(413, "too_large", "文件太大（上限 " + Math.round(this.maxUploadBytes / 1024 / 1024) + " MB）。");
    const id = this.mintId();
    const dir = resolveInside(this.mediaDir, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolveInside(dir, "source" + ext), input.bytes);
    return this.rememberMedia({ id, name: sanitizeDisplayName(originalName), ext, sizeBytes: size, createdAt: this.now() });
  }

  /** Imports a video that already exists on this machine by copying it into the workbench media store. */
  importLocalPath(inputPath: unknown): VideoMediaView {
    if (typeof inputPath !== "string") throw new VideoEngineError(400, "invalid_request", "请填写本机视频文件的完整路径。");
    const candidate = inputPath.trim().replace(/^"(.*)"$/, "$1");
    if (!candidate || candidate.length > 4096 || candidate.includes("\0")) throw new VideoEngineError(400, "invalid_request", "请填写本机视频文件的完整路径。");
    if (!isAbsolute(candidate)) throw new VideoEngineError(400, "invalid_request", "本地路径必须是绝对路径（例如 D:\\videos\\clip.mp4）。");
    const ext = videoExtensionFor(candidate);
    if (!ext) throw new VideoEngineError(415, "unsupported_type", "仅支持 MP4、MOV、MKV、WebM、M4V、AVI 视频文件。");
    let size: number;
    try {
      const info = statSync(candidate);
      if (!info.isFile()) throw new Error("not a file");
      size = info.size;
    } catch {
      throw new VideoEngineError(400, "invalid_request", "找不到这个本地文件，或它不是一个可读取的视频文件。");
    }
    if (size === 0) throw new VideoEngineError(400, "empty_file", "文件是空的，请重新选择视频。");
    if (size > this.maxUploadBytes) throw new VideoEngineError(413, "too_large", "文件太大（上限 " + Math.round(this.maxUploadBytes / 1024 / 1024) + " MB）。");
    const id = this.mintId();
    const dir = resolveInside(this.mediaDir, id);
    mkdirSync(dir, { recursive: true });
    try {
      copyFileSync(candidate, resolveInside(dir, "source" + ext));
    } catch {
      throw new VideoEngineError(400, "invalid_request", "无法读取这个本地文件，请确认路径和权限后重试。");
    }
    return this.rememberMedia({ id, name: sanitizeDisplayName(basename(candidate)), ext, sizeBytes: size, createdAt: this.now() });
  }

  private rememberMedia(record: VideoMediaView): VideoMediaView {
    this.media = [record, ...this.media.filter((item) => item.id !== record.id)];
    this.persistMedia();
    return { ...record };
  }

  // ------------------------------------------------------------------------------------------------------------
  // Job creation / queue

  createJob(input: { kind: unknown; mediaId: unknown; srt?: unknown; fontSize?: unknown; position?: unknown; frames?: unknown }): VideoJobView {
    if (!isVideoJobKind(input.kind)) throw new VideoEngineError(400, "invalid_request", "不支持的任务类型。");
    const kind: VideoJobKind = input.kind;
    const mediaId = typeof input.mediaId === "string" ? input.mediaId : "";
    const media = isSafeVideoId(mediaId) ? this.media.find((item) => item.id === mediaId) : undefined;
    if (!media) throw new VideoEngineError(404, "media_not_found", "素材不存在或已被移除，请重新选择视频。");
    const fontSize: VideoSubtitleFontSize = BURN_SIZES.includes(input.fontSize as VideoSubtitleFontSize) ? input.fontSize as VideoSubtitleFontSize : "medium";
    const position: VideoSubtitlePosition = input.position === "top" ? "top" : "bottom";
    const frames = typeof input.frames === "number" && Number.isFinite(input.frames) ? Math.max(1, Math.min(VIDEO_MAX_FRAMES, Math.floor(input.frames))) : 6;
    const id = this.mintId();
    let normalizedSrt: string | undefined;
    let cueCount: number | undefined;
    if (kind === "burn-subtitles") {
      if (typeof input.srt !== "string" || input.srt.trim() === "") throw new VideoEngineError(400, "invalid_srt", "请先粘贴 SRT 字幕文本，或从「字幕提取」结果里选择一份 SRT。");
      let cues: VideoSubtitleCue[];
      try { cues = parseSrt(input.srt); } catch (error) { throw new VideoEngineError(400, "invalid_srt", error instanceof Error ? error.message : "SRT 字幕格式不正确。"); }
      normalizedSrt = formatSrt(cues);
      cueCount = cues.length;
    }
    const dir = this.jobDir(id);
    mkdirSync(dir, { recursive: true });
    if (normalizedSrt !== undefined) writeFileSync(resolveInside(dir, "input.srt"), normalizedSrt, "utf8");
    const record: VideoJobRecord = {
      id, kind, status: "queued", phase: "queued", progress: null, createdAt: this.now(), mediaId: media.id, sourceName: media.name, artifacts: [],
      ...(kind === "burn-subtitles" ? { options: { fontSize, position }, subtitleCueCount: cueCount } : {}),
      ...(kind === "understand" ? { options: { frames } } : {}),
    };
    this.jobs.unshift(record);
    if (this.jobs.length > VIDEO_RECENT_LIMIT) this.jobs = this.jobs.slice(0, VIDEO_RECENT_LIMIT);
    this.persistJobs();
    this.queue.push(id);
    this.pump();
    return this.toView(record);
  }

  private pump(): void {
    while (this.active < this.concurrency && this.queue.length > 0) {
      const id = this.queue.shift()!;
      this.active += 1;
      void this.runJob(id).catch((error: unknown) => {
        console.warn("[video-assembly] worker failed", id, error instanceof Error ? error.name : "unknown");
      }).finally(() => {
        this.active -= 1;
        this.pump();
      });
    }
  }

  private setPhase(id: string, phase: VideoJobPhase, progress: number | null): void {
    this.patchJob(id, (job) => job.status === "running" ? progressVideoJob(job, phase, progress) : job);
  }

  private recordArtifact(id: string, key: string): void {
    const filename = artifactFilename(key);
    if (!filename) return;
    try {
      const stat = statSync(resolveInside(this.jobDir(id), filename));
      const artifact: VideoJobArtifact = { key, name: artifactName(key), mime: artifactMime(key), bytes: stat.size };
      this.patchJob(id, (job) => ({ ...job, artifacts: [...job.artifacts.filter((item) => item.key !== key), artifact] }));
    } catch { /* the caller only records files it just wrote; a missing one stays absent */ }
  }

  private failJob(id: string, error: { code: VideoErrorCode; message: string }): void {
    this.patchJob(id, (job) => isTerminalVideoJobStatus(job.status) ? job : settleVideoJob(job, { ok: false, error }, this.now()));
  }

  private succeedJob(id: string, patch: Partial<VideoJobRecord> = {}): void {
    this.patchJob(id, (job) => isTerminalVideoJobStatus(job.status) ? job : { ...settleVideoJob(job, { ok: true }, this.now()), ...patch });
  }

  private async runJob(id: string): Promise<void> {
    try {
      const started = this.patchJob(id, (job) => isTerminalVideoJobStatus(job.status) ? job : startVideoJob(job, this.now()));
      if (!started || started.status !== "running") return;
      if (started.kind === "extract-subtitles") await this.runExtractSubtitles(id);
      else if (started.kind === "burn-subtitles") await this.runBurnSubtitles(id);
      else await this.runUnderstand(id);
    } catch (error) {
      const failure = error instanceof VideoEngineError
        ? error
        : new VideoEngineError(500, "internal_error", "任务执行失败，请稍后重试。");
      if (!(error instanceof VideoEngineError)) console.warn("[video-assembly] unexpected failure", id, error instanceof Error ? error.name : "unknown");
      this.failJob(id, { code: failure.code, message: failure.message });
    }
  }

  // ------------------------------------------------------------------------------------------------------------
  // ffmpeg / ffprobe primitives

  private async probe(mediaPath: string): Promise<ProbedMedia> {
    const result = await this.runner(this.ffprobePath, buildProbeArgs(mediaPath), { cwd: this.rootDir, timeoutMs: 60_000 });
    if (result.notFound) throw toolsMissing();
    if (result.timedOut) throw new VideoEngineError(504, "ffprobe_failed", "读取素材信息超时，请稍后重试。");
    if (!result.ok) throw new VideoEngineError(422, "ffprobe_failed", "无法识别这个视频文件：它可能已损坏，或不是受支持的视频格式。");
    try {
      return parseProbeOutput(result.stdout);
    } catch {
      throw new VideoEngineError(422, "ffprobe_failed", "无法识别这个视频文件：它可能已损坏，或不是受支持的视频格式。");
    }
  }

  private async runFfmpeg(id: string, phase: VideoJobPhase, durationSec: number | null, args: string[], failureCode: VideoErrorCode, failureMessage: string, timeoutMs = 30 * 60_000): Promise<void> {
    this.setPhase(id, phase, durationSec !== null && durationSec > 0 ? 0 : null);
    const result = await this.runner(this.ffmpegPath, args, {
      cwd: this.jobDir(id),
      timeoutMs,
      onOutTimeUs: (outTimeUs) => {
        if (outTimeUs === null) return;
        const percent = progressPercentFromOutTime(outTimeUs, durationSec);
        if (percent === null) return;
        this.setPhase(id, phase, Math.min(99, percent));
      },
    });
    if (result.notFound) throw toolsMissing();
    if (result.timedOut) throw new VideoEngineError(504, failureCode, "处理超时，已停止该任务。可以换一段更短或更小的素材再试。");
    if (!result.ok) throw new VideoEngineError(422, failureCode, failureMessage);
    this.setPhase(id, phase, 100);
  }

  private async subtitleFilterSupported(): Promise<boolean> {
    if (this.subtitleFilterCache !== undefined) return this.subtitleFilterCache;
    const result = await this.runner(this.ffmpegPath, ["-hide_banner", "-filters"], { cwd: this.rootDir, timeoutMs: 30_000 });
    if (result.notFound) throw toolsMissing();
    if (!result.ok || result.timedOut) throw new VideoEngineError(422, "ffmpeg_failed", "无法读取本机 ffmpeg 的滤镜列表。");
    this.subtitleFilterCache = /\bsubtitles\b/.test(result.stdout);
    return this.subtitleFilterCache;
  }

  private async runExtractSubtitles(id: string): Promise<void> {
    const job = this.current(id);
    if (!job) return;
    const media = this.media.find((item) => item.id === job.mediaId);
    if (!media) throw new VideoEngineError(404, "media_not_found", "素材不存在或已被移除，请重新选择视频。");
    const mediaPath = this.mediaPath(media);
    if (!existsSync(mediaPath)) throw new VideoEngineError(404, "media_not_found", "素材文件已不在本地，请重新导入视频。");
    this.setPhase(id, "probing", null);
    const probed = await this.probe(mediaPath);
    if (!probed.hasVideo) throw new VideoEngineError(422, "no_video_stream", "这个文件里没有视频画面，无法作为视频素材处理。");
    if (!probed.hasAudio) throw new VideoEngineError(422, "no_audio_stream", "这个视频没有音轨，无法提取语音字幕。");
    await this.runFfmpeg(id, "extracting-audio", probed.durationSec, buildAudioExtractArgs(mediaPath, "audio.wav"), "ffmpeg_failed", "音频提取失败：请确认视频文件完整且格式受支持。");
    this.recordArtifact(id, "audio");
    // Configuration is checked only after the 16 kHz WAV exists, so an unconfigured machine still gets a usable audio export.
    const asr = this.resolveAsr?.();
    if (!asr || !asr.ok) {
      throw new VideoEngineError(409, "asr_not_configured", (asr && !asr.ok ? asr.error : "") || "语音转写未配置：请到 设置 → 模型与能力 配置语音转写后重试。16 kHz 音频已保留，可先下载。");
    }
    let outcome: { cues: VideoSubtitleCue[]; transcript: string; chunks: number };
    try {
      outcome = await this.transcribeAudio(id, probed.durationSec, asr.run);
    } catch (error) {
      if (error instanceof VideoEngineError) throw error;
      throw new VideoEngineError(502, "asr_failed", redactMessage(error, "语音转写失败，请检查转写服务配置与网络后重试。"));
    }
    if (outcome.cues.length === 0) throw new VideoEngineError(422, "no_speech", "没有识别到语音内容（可能是静音或纯音乐），未生成字幕。音频已保留，可下载。");
    writeFileSync(resolveInside(this.jobDir(id), "subtitles.srt"), formatSrt(outcome.cues), "utf8");
    this.recordArtifact(id, "srt");
    this.patchJob(id, (current) => ({ ...current, transcript: outcome.transcript, subtitleCueCount: outcome.cues.length }));
    this.succeedJob(id);
  }

  /** Splits the extracted WAV into real-time windows and transcribes each with the configured runner. */
  private async transcribeAudio(id: string, durationSec: number | null, run: VideoTranscriber): Promise<{ cues: VideoSubtitleCue[]; transcript: string; chunks: number }> {
    const dir = this.jobDir(id);
    const duration = durationSec !== null && durationSec > 0 ? durationSec : 0;
    const windows = planTranscriptionWindows(duration);
    const windowSec = Math.max(1, Math.round((windows[0]?.endSec ?? 12) - (windows[0]?.startSec ?? 0)));
    let files: string[] = ["audio.wav"];
    if (windows.length > 1) {
      this.setPhase(id, "splitting-audio", null);
      const segmented = await this.runner(this.ffmpegPath, buildChunkArgs("audio.wav", windowSec), { cwd: dir, timeoutMs: 10 * 60_000 });
      if (segmented.notFound) throw toolsMissing();
      if (!segmented.ok || segmented.timedOut) throw new VideoEngineError(422, "ffmpeg_failed", "音频分段失败，无法继续转写。");
      files = readdirSync(dir).filter((name) => /^chunk-\d{3}\.wav$/.test(name)).sort();
      if (files.length === 0) throw new VideoEngineError(422, "ffmpeg_failed", "音频分段失败，无法继续转写。");
    }
    const parts: Array<{ startSec: number; endSec: number; text: string }> = [];
    this.setPhase(id, "transcribing", 0);
    for (let index = 0; index < files.length; index += 1) {
      const bytes = new Uint8Array(readFileSync(resolveInside(dir, files[index]!)));
      let text = "";
      try {
        const answer = await run(bytes, "audio/wav");
        text = typeof answer.text === "string" ? answer.text : "";
      } catch (error) {
        throw new VideoEngineError(502, "asr_failed", redactMessage(error, "语音转写失败，请检查转写服务配置与网络后重试。"));
      }
      const startSec = index * windowSec;
      const endSec = duration > 0 ? Math.min(duration, startSec + windowSec) : windows[0]?.endSec ?? startSec + windowSec;
      parts.push({ startSec, endSec, text });
      this.setPhase(id, "transcribing", ((index + 1) / files.length) * 100);
    }
    const cues = cuesFromTranscriptChunks(parts);
    return { cues, transcript: cues.map((cue) => cue.text).join("\n"), chunks: files.length };
  }

  private async runBurnSubtitles(id: string): Promise<void> {
    const job = this.current(id);
    if (!job) return;
    const media = this.media.find((item) => item.id === job.mediaId);
    if (!media) throw new VideoEngineError(404, "media_not_found", "素材不存在或已被移除，请重新选择视频。");
    const mediaPath = this.mediaPath(media);
    if (!existsSync(mediaPath)) throw new VideoEngineError(404, "media_not_found", "素材文件已不在本地，请重新导入视频。");
    const dir = this.jobDir(id);
    if (!existsSync(resolveInside(dir, "input.srt"))) throw new VideoEngineError(500, "internal_error", "字幕数据丢失，请重新提交任务。");
    this.setPhase(id, "probing", null);
    const probed = await this.probe(mediaPath);
    if (!probed.hasVideo) throw new VideoEngineError(422, "no_video_stream", "这个文件里没有视频画面，无法压制字幕。");
    if (!(await this.subtitleFilterSupported())) {
      throw new VideoEngineError(422, "subtitle_filter_unavailable", "当前 ffmpeg 不带 libass/subtitles 滤镜，无法压制硬字幕。请换用带 libass 的 ffmpeg 构建（或设置 MB_FFMPEG_PATH）后重试。");
    }
    const options = { fontSize: job.options?.fontSize ?? "medium", position: job.options?.position ?? "bottom" };
    await this.runFfmpeg(id, "rendering", probed.durationSec, buildSubtitleBurnArgs(mediaPath, "input.srt", "output.mp4", options), "ffmpeg_failed", "字幕压制失败：请确认视频编码受支持后重试（可尝试调小字号）。");
    if (!existsSync(resolveInside(dir, "output.mp4"))) throw new VideoEngineError(422, "ffmpeg_failed", "字幕压制没有产出视频文件，请稍后重试。");
    this.recordArtifact(id, "mp4");
    this.succeedJob(id);
  }

  private async runUnderstand(id: string): Promise<void> {
    const job = this.current(id);
    if (!job) return;
    const media = this.media.find((item) => item.id === job.mediaId);
    if (!media) throw new VideoEngineError(404, "media_not_found", "素材不存在或已被移除，请重新选择视频。");
    const mediaPath = this.mediaPath(media);
    if (!existsSync(mediaPath)) throw new VideoEngineError(404, "media_not_found", "素材文件已不在本地，请重新导入视频。");
    const dir = this.jobDir(id);
    this.setPhase(id, "probing", null);
    const probed = await this.probe(mediaPath);
    if (!probed.hasVideo) throw new VideoEngineError(422, "no_video_stream", "这个文件里没有视频画面，无法拆解分镜。");
    const { hasVideo: _hasVideo, hasAudio, ...info } = probed;
    void _hasVideo;
    this.patchJob(id, (current) => ({ ...current, info }));

    // Real frames at evenly spaced, mid-bin timestamps.
    const stamps = planFrameTimestamps(probed.durationSec, job.options?.frames ?? 6);
    let framesOk = 0;
    this.setPhase(id, "extracting-frames", 0);
    for (let index = 0; index < stamps.length; index += 1) {
      const key = "frame-" + String(index + 1).padStart(2, "0");
      const filename = key + ".jpg";
      const result = await this.runner(this.ffmpegPath, buildFrameArgs(mediaPath, stamps[index]!, filename), { cwd: dir, timeoutMs: 60_000 });
      if (result.notFound) throw toolsMissing();
      if (result.ok && existsSync(resolveInside(dir, filename))) { this.recordArtifact(id, key); framesOk += 1; }
      this.setPhase(id, "extracting-frames", ((index + 1) / stamps.length) * 100);
    }
    if (framesOk === 0) throw new VideoEngineError(422, "ffmpeg_failed", "抽帧失败：无法从这段视频里读取画面，请确认文件完整。");

    let transcript: string | undefined;
    let cueCount: number | undefined;
    let asr: VideoAsrOutcome;
    const resolution = this.resolveAsr?.();
    if (!hasAudio) {
      asr = { status: "failed", message: "这个视频没有音轨，未进行语音转写；素材信息、抽帧与提示词仍可使用。" };
    } else if (!resolution || !resolution.ok) {
      asr = { status: "not_configured", message: (resolution && !resolution.ok ? resolution.error : "") || "语音转写未配置：请到 设置 → 模型与能力 配置语音转写后重试。素材信息、抽帧与提示词已生成。" };
    } else {
      try {
        await this.runFfmpeg(id, "extracting-audio", probed.durationSec, buildAudioExtractArgs(mediaPath, "audio.wav"), "ffmpeg_failed", "音频提取失败，未能进行语音转写。");
        this.recordArtifact(id, "audio");
        const outcome = await this.transcribeAudio(id, probed.durationSec, resolution.run);
        if (outcome.cues.length === 0) {
          asr = { status: "failed", message: "没有识别到语音内容（可能是静音或纯音乐）；素材信息、抽帧与提示词仍可使用。" };
        } else {
          transcript = outcome.transcript;
          cueCount = outcome.cues.length;
          writeFileSync(resolveInside(dir, "subtitles.srt"), formatSrt(outcome.cues), "utf8");
          this.recordArtifact(id, "srt");
          asr = { status: "ok", chunks: outcome.chunks };
        }
      } catch (error) {
        asr = { status: "failed", message: error instanceof VideoEngineError ? error.message : redactMessage(error, "语音转写失败；素材信息、抽帧与提示词仍可使用。") };
      }
    }

    const prompt = buildUnderstandingPrompt(info, transcript);
    writeFileSync(resolveInside(dir, "brief.md"), buildBrief(info, stamps.slice(0, framesOk), transcript, asr, prompt), "utf8");
    this.recordArtifact(id, "brief");
    this.patchJob(id, (current) => ({
      ...current, asr, prompt,
      ...(transcript !== undefined ? { transcript } : {}),
      ...(cueCount !== undefined ? { subtitleCueCount: cueCount } : {}),
    }));
    this.succeedJob(id);
  }
}

export function createVideoAssemblyEngine(options: VideoAssemblyOptions): VideoAssemblyEngine {
  return new VideoAssemblyEngine(options);
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "未知";
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? hours + ":" + pad(minutes) + ":" + pad(secs) : pad(minutes) + ":" + pad(secs);
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "未知";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

export function describeMediaInfo(info: VideoMediaInfo): string[] {
  return [
    "时长：" + formatDuration(info.durationSec) + (info.durationSec !== null ? "（" + info.durationSec + " 秒）" : ""),
    "分辨率：" + (info.width !== null && info.height !== null ? info.width + " × " + info.height : "未知"),
    "帧率：" + (info.frameRate !== null ? info.frameRate + " fps" : "未知"),
    "视频编码：" + (info.videoCodec ?? "无"),
    "音频编码：" + (info.audioCodec ?? "无"),
    "码率：" + (info.bitrate !== null ? Math.round(info.bitrate / 1000) + " kbps" : "未知"),
    "文件大小：" + formatBytes(info.sizeBytes),
    "封装格式：" + (info.formatName ?? "未知"),
  ];
}

/** A copyable director prompt grounded in real probe facts and (when available) real ASR text. */
export function buildUnderstandingPrompt(info: VideoMediaInfo, transcript: string | undefined): string {
  const lines = [
    "你是一名资深视频编导。请根据下面的素材信息和语音转写，输出：",
    "1. 一句话摘要；",
    "2. 带时间点的章节大纲（时间点必须来自转写分段时间）；",
    "3. 3 个高光片段建议及理由；",
    "4. 可执行的剪辑与字幕优化建议。",
    "",
    "【素材信息】",
    ...describeMediaInfo(info).map((line) => "- " + line),
    "",
    "【语音转写】",
    transcript ?? "（未获得语音转写：请根据画面抽帧自行观看后补充，或先配置语音转写再重新分析。）",
  ];
  return lines.join("\n");
}

function buildBrief(info: VideoMediaInfo, frameStamps: number[], transcript: string | undefined, asr: VideoAsrOutcome, prompt: string): string {
  const lines = [
    "# 视频理解简报",
    "",
    "> 本简报由本机 ffprobe 信息、ffmpeg 抽帧与语音转写整理而成；未调用对话模型生成摘要，下方提示词可复制给任意对话模型继续分析。",
    "",
    "## 素材信息",
    "",
    ...describeMediaInfo(info).map((line) => "- " + line),
    "",
    "## 抽帧时间点",
    "",
    frameStamps.length > 0 ? frameStamps.map((stamp, index) => "- 第 " + (index + 1) + " 帧：" + stamp.toFixed(2) + " 秒").join("\n") : "- 无",
    "",
    "## 语音转写",
    "",
    asr.status === "ok" ? (transcript ?? "") : "未获得转写：" + (asr.message ?? (asr.status === "not_configured" ? "语音转写未配置。" : "语音转写失败。")),
    "",
    "## 可复制的视频理解提示词",
    "",
    "```text",
    prompt,
    "```",
    "",
  ];
  return lines.join("\n");
}
