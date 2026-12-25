// Video assembly workbench: pure types and rules shared by the local video engine, its HTTP
// routes and the renderer. No Node or DOM APIs here so both bundles can import it.
//
// Everything the engine runs is a fixed, argument-array ffmpeg/ffprobe command (never a shell
// string). User input only ever reaches ffmpeg as a validated media file path, a numeric option,
// or a subtitle file we wrote ourselves from parsed cues.

export const VIDEO_MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
export const VIDEO_MAX_SRT_BYTES = 512 * 1024;
export const VIDEO_MAX_SRT_CUES = 5000;
export const VIDEO_MAX_FRAMES = 8;
export const VIDEO_FRAME_WIDTH = 640;
export const VIDEO_ASR_MAX_CHUNKS = 20;
export const VIDEO_ASR_MIN_WINDOW_SEC = 12;
export const VIDEO_RECENT_LIMIT = 50;

/** Containers accepted for upload/import. The real content is always validated by ffprobe. */
export const VIDEO_ALLOWED_EXTENSIONS = [".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"] as const;

export const VIDEO_JOB_KINDS = ["extract-subtitles", "burn-subtitles", "understand"] as const;
export type VideoJobKind = (typeof VIDEO_JOB_KINDS)[number];

export const VIDEO_JOB_STATUSES = ["queued", "running", "succeeded", "failed"] as const;
export type VideoJobStatus = (typeof VIDEO_JOB_STATUSES)[number];

export const VIDEO_JOB_PHASES = [
  "queued", "probing", "extracting-audio", "splitting-audio", "transcribing",
  "extracting-frames", "rendering", "finalizing",
] as const;
export type VideoJobPhase = (typeof VIDEO_JOB_PHASES)[number];

export type VideoErrorCode =
  | "invalid_request"
  | "not_found"
  | "too_large"
  | "unsupported_type"
  | "empty_file"
  | "media_not_found"
  | "tools_missing"
  | "ffmpeg_failed"
  | "ffprobe_failed"
  | "no_video_stream"
  | "no_audio_stream"
  | "subtitle_filter_unavailable"
  | "invalid_srt"
  | "asr_not_configured"
  | "asr_failed"
  | "no_speech"
  | "interrupted"
  | "internal_error";

export interface VideoJobError {
  code: VideoErrorCode;
  message: string;
}

export interface VideoMediaInfo {
  durationSec: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  frameRate: number | null;
  bitrate: number | null;
  sizeBytes: number | null;
  formatName: string | null;
}

export interface VideoSubtitleCue {
  index: number;
  startMs: number;
  endMs: number;
  text: string;
}

export type VideoSubtitleFontSize = "small" | "medium" | "large";
export type VideoSubtitlePosition = "bottom" | "top";

export interface VideoBurnOptions {
  fontSize: VideoSubtitleFontSize;
  position: VideoSubtitlePosition;
}

export const VIDEO_BURN_DEFAULTS: VideoBurnOptions = { fontSize: "medium", position: "bottom" };

export interface VideoJobArtifact {
  /** Stable artifact key: audio | srt | mp4 | brief | frame-01 ... */
  key: string;
  /** User-facing download filename. */
  name: string;
  mime: string;
  bytes: number;
}

export interface VideoJobArtifactView extends VideoJobArtifact {
  url: string;
}

/** The fields we send to the renderer for one media source. */
export interface VideoMediaView {
  id: string;
  name: string;
  ext: string;
  sizeBytes: number;
  createdAt: number;
}

export interface VideoAsrOutcome {
  status: "ok" | "not_configured" | "failed";
  message?: string;
  chunks?: number;
}

/** Persisted job shape (DATA_DIR/video-assembly/jobs.json). */
export interface VideoJobRecord {
  id: string;
  kind: VideoJobKind;
  status: VideoJobStatus;
  phase: VideoJobPhase;
  /** 0..100 while the current phase can measure real work; null when indeterminate or terminal. */
  progress: number | null;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  mediaId: string;
  sourceName: string;
  error?: VideoJobError;
  artifacts: VideoJobArtifact[];
  info?: VideoMediaInfo;
  asr?: VideoAsrOutcome;
  transcript?: string;
  prompt?: string;
  subtitleCueCount?: number;
  options?: Partial<VideoBurnOptions> & { frames?: number };
}

export interface VideoJobView extends Omit<VideoJobRecord, "artifacts"> {
  artifacts: VideoJobArtifactView[];
}

export interface VideoJobsResponse {
  jobs: VideoJobView[];
}

export interface VideoMediaResponse {
  media: VideoMediaView;
}

export interface VideoJobResponse {
  job: VideoJobView;
}

export const VIDEO_ARTIFACT_ROUTE_PREFIX = "/api/video-assembly/jobs/";

export function videoArtifactUrl(jobId: string, artifactKey: string): string {
  return `${VIDEO_ARTIFACT_ROUTE_PREFIX}${encodeURIComponent(jobId)}/artifacts/${encodeURIComponent(artifactKey)}`;
}

export function isTerminalVideoJobStatus(status: VideoJobStatus): boolean {
  return status === "succeeded" || status === "failed";
}

export function isVideoJobKind(value: unknown): value is VideoJobKind {
  return typeof value === "string" && (VIDEO_JOB_KINDS as readonly string[]).includes(value);
}

/** Legal status moves: queued → running | failed; running → succeeded | failed; terminal states are final. */
export function canTransitionVideoJob(from: VideoJobStatus, to: VideoJobStatus): boolean {
  if (from === "queued") return to === "running" || to === "failed";
  if (from === "running") return to === "succeeded" || to === "failed";
  return false;
}

/** queued → running (the worker actually picked it up). Returns a new record; throws on an illegal move. */
export function startVideoJob(job: VideoJobRecord, at: number): VideoJobRecord {
  if (!canTransitionVideoJob(job.status, "running")) throw new Error(`illegal job transition ${job.status} → running`);
  return { ...job, status: "running", phase: "queued", progress: null, startedAt: at };
}

/** Records measured progress of the running job. Illegal after it settled; percent is clamped to 0..100. */
export function progressVideoJob(job: VideoJobRecord, phase: VideoJobPhase, progress: number | null, at?: number): VideoJobRecord {
  if (job.status !== "running") throw new Error(`cannot report progress for a ${job.status} job`);
  if (phase === "queued") throw new Error("running jobs need a work phase");
  void at;
  const clamped = progress === null ? null : Math.max(0, Math.min(100, Math.round(progress)));
  return { ...job, phase, progress: clamped };
}

/** running/queued → succeeded | failed exactly once. Returns a new record; throws on an illegal move. */
export function settleVideoJob(job: VideoJobRecord, outcome: { ok: true } | { ok: false; error: VideoJobError }, at: number): VideoJobRecord {
  const to: VideoJobStatus = outcome.ok ? "succeeded" : "failed";
  if (!canTransitionVideoJob(job.status, to)) throw new Error(`illegal job transition ${job.status} → ${to}`);
  if (outcome.ok) return { ...job, status: "succeeded", phase: "finalizing", progress: 100, finishedAt: at };
  return { ...job, status: "failed", progress: null, finishedAt: at, error: sanitizeVideoError(outcome.error) };
}

/** Drops ASCII control characters (and optionally bidi overrides) without a control-character regex. */
function stripInvisible(value: string, options: { keep?: readonly number[]; bidi?: boolean; replaceWithSpace?: boolean } = {}): string {
  const keep = options.keep ?? [];
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const isControl = code <= 0x1f || code === 0x7f;
    const isBidi = options.bidi === true && (code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069));
    if ((isControl && !keep.includes(code)) || isBidi) {
      if (options.replaceWithSpace) out += " ";
      continue;
    }
    out += char;
  }
  return out;
}

/** Caps and trims any message before it is persisted or shown; strips control characters. */
export function sanitizeErrorMessage(message: string, fallback = "处理失败，请稍后重试。", max = 240): string {
  const cleaned = stripInvisible(message, { replaceWithSpace: true }).replace(/\s+/g, " ").trim();
  if (!cleaned) return fallback;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

export function sanitizeVideoError(error: VideoJobError): VideoJobError {
  return { code: error.code, message: sanitizeErrorMessage(error.message) };
}

/** True for a bare artifact key (no slashes, no dots, no drive letters). */
export function isVideoArtifactKey(key: string): boolean {
  return /^(?:audio|srt|mp4|brief|frame-\d{2})$/.test(key);
}

/** True for ids minted by the engine (24 lowercase hex characters). */
export function isSafeVideoId(id: string): boolean {
  return /^[a-f0-9]{24}$/.test(id);
}

/** Lower-case extension from a filename (POSIX or Windows separators), or null when not an allowed container. */
export function videoExtensionFor(filename: string): string | null {
  const base = filename.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = base.slice(dot).toLowerCase();
  return (VIDEO_ALLOWED_EXTENSIONS as readonly string[]).includes(ext) ? ext : null;
}

/** A display-only name: basename only, no control/bidi override characters, capped length. */
export function sanitizeDisplayName(name: string, fallback = "未命名素材"): string {
  const base = stripInvisible(name.split(/[\\/]/).pop() ?? "", { bidi: true }).trim();
  const capped = base.length > 120 ? base.slice(0, 117) + "…" : base;
  return capped || fallback;
}

// ---------------------------------------------------------------------------------------------------------------
// SRT

export class SrtParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SrtParseError";
  }
}

const TIMELINE = /^\s*(\d{1,3}):([0-5]\d):([0-5]\d)[,.](\d{1,3})\s*-->\s*(\d{1,3}):([0-5]\d):([0-5]\d)[,.](\d{1,3})(?:\s+.*)?$/;

function timelineMs(hours: string, minutes: string, seconds: string, fraction: string): number {
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 + Number(fraction.padEnd(3, "0"));
}

/** Formats milliseconds as SRT time `HH:MM:SS,mmm`. */
export function formatSrtTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const millis = total % 1000;
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

/**
 * Parses SRT text into normalized cues. Accepts a UTF-8 BOM, CRLF, `.` or `,` millisecond
 * separators, optional cue numbers and trailing cue settings. Rejects malformed timelines,
 * empty text, zero/negative durations and oversized input with a numbered SrtParseError.
 */
export function parseSrt(input: string): VideoSubtitleCue[] {
  if (typeof input !== "string") throw new SrtParseError("字幕内容必须是文本。");
  if (input.length > VIDEO_MAX_SRT_BYTES) throw new SrtParseError("字幕文件太大（上限 512 KB）。");
  const text = input.replace(/^\uFEFF/, "");
  const lines = text.split(/\r\n|\r|\n/);
  const cues: VideoSubtitleCue[] = [];
  let i = 0;
  while (i < lines.length) {
    while (i < lines.length && lines[i]!.trim() === "") i += 1;
    if (i >= lines.length) break;
    const blockStart = i + 1;
    // Optional numeric cue number on its own line.
    if (/^\s*\d+\s*$/.test(lines[i]!) && i + 1 < lines.length && TIMELINE.test(lines[i + 1]!)) i += 1;
    const match = TIMELINE.exec(lines[i] ?? "");
    if (!match) throw new SrtParseError(`SRT 第 ${i + 1} 行不是合法的时间轴（应为 00:00:01,000 --> 00:00:02,000）。`);
    const startMs = timelineMs(match[1]!, match[2]!, match[3]!, match[4]!);
    const endMs = timelineMs(match[5]!, match[6]!, match[7]!, match[8]!);
    i += 1;
    const body: string[] = [];
    while (i < lines.length && lines[i]!.trim() !== "") {
      // Tolerate a missing blank line between cues: a number followed by a timeline starts the next cue.
      if (/^\s*\d+\s*$/.test(lines[i]!) && i + 1 < lines.length && TIMELINE.test(lines[i + 1]!)) break;
      body.push(lines[i]!);
      i += 1;
    }
    const cleaned = stripInvisible(body.join("\n"), { keep: [0x09, 0x0a] }).trim();
    if (!cleaned) throw new SrtParseError(`SRT 第 ${blockStart} 条字幕没有文本。`);
    if (endMs <= startMs) throw new SrtParseError(`SRT 第 ${blockStart} 条字幕的结束时间必须晚于开始时间。`);
    if (cues.length >= VIDEO_MAX_SRT_CUES) throw new SrtParseError(`字幕条数太多（上限 ${VIDEO_MAX_SRT_CUES} 条）。`);
    cues.push({ index: cues.length + 1, startMs, endMs, text: cleaned });
  }
  if (cues.length === 0) throw new SrtParseError("没有找到可用的字幕条目。");
  return cues;
}

/** Serializes cues to canonical SRT with sequential numbering and a trailing newline. */
export function formatSrt(cues: readonly VideoSubtitleCue[]): string {
  return cues.map((cue, position) => `${position + 1}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${cue.text}\n`).join("\n");
}

// ---------------------------------------------------------------------------------------------------------------
// ffmpeg / ffprobe argument builders (arrays only; spawn without a shell)

export const VIDEO_SUBTITLE_FONT_PX: Record<VideoSubtitleFontSize, number> = { small: 16, medium: 22, large: 30 };

export function buildProbeArgs(input: string): string[] {
  return ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", input];
}

/** Extract a 16 kHz mono 16-bit PCM WAV track. Output is relative to the job working directory. */
export function buildAudioExtractArgs(input: string, output = "audio.wav"): string[] {
  return ["-hide_banner", "-y", "-nostdin", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-progress", "pipe:1", "-nostats", output];
}

/** The libass filter expression for a subtitle file name inside the working directory. */
export function buildSubtitleFilter(srtFile: string, options: VideoBurnOptions = VIDEO_BURN_DEFAULTS): string {
  if (!/^[a-z0-9._-]+$/i.test(srtFile) || srtFile.includes("..")) throw new Error("unsafe subtitle file name");
  const fontSize = VIDEO_SUBTITLE_FONT_PX[options.fontSize] ?? VIDEO_SUBTITLE_FONT_PX.medium;
  const alignment = options.position === "top" ? 8 : 2;
  const style = [
    "FontName=Microsoft YaHei", `Fontsize=${fontSize}`, "PrimaryColour=&H00FFFFFF", "OutlineColour=&H00000000",
    "BorderStyle=1", "Outline=2", "Shadow=0", `Alignment=${alignment}`, "MarginV=28",
  ].join(",");
  return `subtitles=${srtFile}:force_style='${style}'`;
}

/** Burn (hard-code) subtitles into a browser-friendly H.264/AAC MP4. */
export function buildSubtitleBurnArgs(input: string, srtFile: string, output = "output.mp4", options: VideoBurnOptions = VIDEO_BURN_DEFAULTS): string[] {
  return [
    "-hide_banner", "-y", "-nostdin", "-i", input,
    "-vf", buildSubtitleFilter(srtFile, options),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
    "-progress", "pipe:1", "-nostats", output,
  ];
}

/** Cut a WAV into fixed real-time windows so each transcription has a measured start offset. */
export function buildChunkArgs(inputWav: string, windowSec: number, pattern = "chunk-%03d.wav"): string[] {
  const window = Math.max(1, Math.round(windowSec));
  return ["-hide_banner", "-y", "-nostdin", "-i", inputWav, "-f", "segment", "-segment_time", String(window), "-reset_timestamps", "1", "-c:a", "pcm_s16le", "-progress", "pipe:1", "-nostats", pattern];
}

/** Grab one downscaled JPEG frame at `timestampSec`. */
export function buildFrameArgs(input: string, timestampSec: number, output: string): string[] {
  const at = Math.max(0, timestampSec);
  return ["-hide_banner", "-y", "-nostdin", "-ss", at.toFixed(3), "-i", input, "-frames:v", "1", "-q:v", "3", "-vf", `scale=${VIDEO_FRAME_WIDTH}:-2:force_original_aspect_ratio=decrease`, "-progress", "pipe:1", "-nostats", output];
}

/** Parses ffmpeg `-progress` key=value output (out_time_us/out_time_ms are microseconds). */
export function parseProgressOutTimeUs(key: string, value: string): number | null {
  if (key !== "out_time_us" && key !== "out_time_ms") return null;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Real percentage of encoded media from ffmpeg's reported output timestamp; null when unknown. */
export function progressPercentFromOutTime(outTimeUs: number, durationSec: number | null): number | null {
  if (durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) return null;
  if (!Number.isFinite(outTimeUs) || outTimeUs < 0) return null;
  return Math.max(0, Math.min(100, (outTimeUs / 1_000_000 / durationSec) * 100));
}

function parseFiniteNumber(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function parseFrameRate(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const [num, den] = value.split("/");
  const n = Number(num);
  const d = den === undefined ? 1 : Number(den);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0 || n <= 0) return null;
  return Math.round((n / d) * 1000) / 1000;
}

/** Reads ffprobe's JSON output into the small summary the workbench shows. Throws ffprobe_failed on garbage. */
export function parseProbeOutput(raw: string): VideoMediaInfo & { hasVideo: boolean; hasAudio: boolean } {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("ffprobe returned invalid JSON"); }
  if (!parsed || typeof parsed !== "object") throw new Error("ffprobe returned no media description");
  const root = parsed as { format?: Record<string, unknown>; streams?: unknown };
  const streams = Array.isArray(root.streams) ? root.streams as Array<Record<string, unknown>> : [];
  // Embedded cover art (attached_pic=1) is not a playable video stream; only streams without a disposition field are taken at face value.
  const videoStreams = streams.filter((stream) => stream.codec_type === "video");
  const video = videoStreams.find((stream) => !(stream.disposition && (stream.disposition as Record<string, unknown>).attached_pic === 1));
  const audio = streams.find((stream) => stream.codec_type === "audio");
  if (!video && !audio) throw new Error("ffprobe found no audio or video stream");
  const format = root.format ?? {};
  const duration = parseFiniteNumber(format.duration) ?? parseFiniteNumber(video?.duration) ?? null;
  return {
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    durationSec: duration !== null && duration > 0 ? Math.round(duration * 1000) / 1000 : null,
    width: video ? parseFiniteNumber(video.width) : null,
    height: video ? parseFiniteNumber(video.height) : null,
    videoCodec: video && typeof video.codec_name === "string" ? video.codec_name : null,
    audioCodec: audio && typeof audio.codec_name === "string" ? audio.codec_name : null,
    frameRate: video ? parseFrameRate(video.avg_frame_rate) ?? parseFrameRate(video.r_frame_rate) : null,
    bitrate: parseFiniteNumber(format.bit_rate),
    sizeBytes: parseFiniteNumber(format.size),
    formatName: typeof format.format_name === "string" ? format.format_name : null,
  };
}

/** Evenly spaced, mid-bin frame timestamps inside the media duration (never past its end). */
export function planFrameTimestamps(durationSec: number | null, maxFrames = 6): number[] {
  if (durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) return [0];
  const count = Math.max(1, Math.min(VIDEO_MAX_FRAMES, Math.floor(maxFrames)));
  if (durationSec < 0.5) return [0];
  const stamps: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = Math.min(Math.max(0, durationSec - 0.05), (durationSec * (i + 0.5)) / count);
    stamps.push(Math.round(t * 1000) / 1000);
  }
  return stamps;
}

export interface VideoTranscriptionWindow { index: number; startSec: number; endSec: number; }

/**
 * Fixed real-time windows covering the whole audio. The window grows for long media so at most
 * VIDEO_ASR_MAX_CHUNKS requests are sent; cue times are the real window boundaries, never guessed
 * from text length.
 */
export function planTranscriptionWindows(durationSec: number, maxChunks = VIDEO_ASR_MAX_CHUNKS): VideoTranscriptionWindow[] {
  const duration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const windowSec = Math.max(VIDEO_ASR_MIN_WINDOW_SEC, Math.ceil(duration / Math.max(1, maxChunks)));
  const count = Math.max(1, Math.ceil(duration / windowSec));
  const windows: VideoTranscriptionWindow[] = [];
  for (let i = 0; i < count; i += 1) {
    const startSec = i * windowSec;
    const endSec = Math.min(duration || windowSec, startSec + windowSec);
    windows.push({ index: i, startSec, endSec });
  }
  return windows;
}

/** Builds cues from per-window ASR text. Empty chunks are skipped; all-empty yields []. */
export function cuesFromTranscriptChunks(chunks: ReadonlyArray<{ startSec: number; endSec: number; text: string }>): VideoSubtitleCue[] {
  const cues: VideoSubtitleCue[] = [];
  for (const chunk of chunks) {
    const text = chunk.text.replace(/\r\n|\r/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
    if (!text) continue;
    const startMs = Math.max(0, Math.round(chunk.startSec * 1000));
    const endMs = Math.max(startMs + 1, Math.round(chunk.endSec * 1000));
    cues.push({ index: cues.length + 1, startMs, endMs, text });
  }
  return cues;
}
