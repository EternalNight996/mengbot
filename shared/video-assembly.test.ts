import { describe, expect, it } from "vitest";

import {
  VIDEO_ALLOWED_EXTENSIONS, VIDEO_MAX_SRT_BYTES, buildAudioExtractArgs, buildChunkArgs, buildFrameArgs, buildProbeArgs,
  buildSubtitleBurnArgs, buildSubtitleFilter, canTransitionVideoJob, cuesFromTranscriptChunks, formatSrt, formatSrtTime,
  isSafeVideoId, isTerminalVideoJobStatus, isVideoArtifactKey, isVideoJobKind, parseProbeOutput, parseProgressOutTimeUs,
  parseSrt, planFrameTimestamps, planTranscriptionWindows, progressPercentFromOutTime, progressVideoJob,
  sanitizeDisplayName, sanitizeErrorMessage, sanitizeVideoError, settleVideoJob, startVideoJob, videoArtifactUrl, videoExtensionFor,
  type VideoJobRecord,
} from "./video-assembly.ts";

function queuedJob(overrides: Partial<VideoJobRecord> = {}): VideoJobRecord {
  return {
    id: "a".repeat(24), kind: "extract-subtitles", status: "queued", phase: "queued", progress: null,
    createdAt: 1000, mediaId: "b".repeat(24), sourceName: "clip.mp4", artifacts: [], ...overrides,
  };
}

describe("SRT parsing and formatting", () => {
  it("parses BOM, CRLF, dot milliseconds, optional numbers and trailing cue settings", () => {
    const source = "\uFEFF1\r\n00:00:00.500 --> 00:00:02.000 X1:10 X2:20\r\n第一行\r\n第二行\r\n\r\n00:01:02,345 --> 00:01:03,000\r\nHello\r\n";
    const cues = parseSrt(source);
    expect(cues).toEqual([
      { index: 1, startMs: 500, endMs: 2000, text: "第一行\n第二行" },
      { index: 2, startMs: 62345, endMs: 63000, text: "Hello" },
    ]);
    expect(formatSrt(cues)).toBe("1\n00:00:00,500 --> 00:00:02,000\n第一行\n第二行\n\n2\n00:01:02,345 --> 00:01:03,000\nHello\n");
    expect(parseSrt(formatSrt(cues))).toEqual(cues);
  });

  it("formats times past an hour with millisecond padding", () => {
    expect(formatSrtTime(0)).toBe("00:00:00,000");
    expect(formatSrtTime(3_723_045)).toBe("01:02:03,045");
    expect(formatSrtTime(-5)).toBe("00:00:00,000");
  });

  it("rejects malformed timelines, empty text, zero-length cues and oversized input", () => {
    expect(() => parseSrt("")).toThrow(/没有找到/);
    expect(() => parseSrt("hello there")).toThrow(/不是合法的时间轴/);
    expect(() => parseSrt("1\n00:00:02,000 --> 00:00:01,000\nbackwards")).toThrow(/结束时间必须晚于开始时间/);
    expect(() => parseSrt("1\n00:00:01,000 --> 00:00:02,000\n\n2\n00:00:03,000 --> 00:00:04,000\nx")).toThrow(/没有文本/);
    expect(() => parseSrt("1\n00:00:01,000 --> 00:00:02,000\nx".padEnd(VIDEO_MAX_SRT_BYTES + 1, " "))).toThrow(/太大/);
    // A cue number followed by a timeline starts a new cue even when the blank separator line is missing.
    expect(parseSrt("1\n00:00:00,000 --> 00:00:01,000\nfirst\n2\n00:00:02,000 --> 00:00:03,000\nsecond")).toEqual([
      { index: 1, startMs: 0, endMs: 1000, text: "first" },
      { index: 2, startMs: 2000, endMs: 3000, text: "second" },
    ]);
  });
});

describe("names, ids and extensions", () => {
  it("accepts only known video containers, case-insensitively and without double extensions", () => {
    for (const ext of VIDEO_ALLOWED_EXTENSIONS) expect(videoExtensionFor("clip" + ext.toUpperCase())).toBe(ext);
    expect(videoExtensionFor("C:\\videos\\a.MOV")).toBe(".mov");
    expect(videoExtensionFor("clip.mp4.exe")).toBeNull();
    expect(videoExtensionFor("clip")).toBeNull();
    expect(videoExtensionFor(".mp4")).toBeNull();
    expect(videoExtensionFor("clip.zip")).toBeNull();
  });

  it("keeps only a capped basename for display, stripping paths and invisible direction controls", () => {
    expect(sanitizeDisplayName("C:\\Users\\me\\clip.mp4")).toBe("clip.mp4");
    expect(sanitizeDisplayName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeDisplayName("a\u0000b\u202Eclip.mp4")).toBe("abclip.mp4");
    expect(sanitizeDisplayName("x".repeat(200))).toHaveLength(118);
    expect(sanitizeDisplayName("  ")).toBe("未命名素材");
  });

  it("recognizes only server-minted ids and artifact keys", () => {
    expect(isSafeVideoId("0123456789abcdef01234567")).toBe(true);
    expect(isSafeVideoId("../../etc")).toBe(false);
    expect(isSafeVideoId("A".repeat(24))).toBe(false);
    expect(isSafeVideoId("a".repeat(23))).toBe(false);
    for (const key of ["audio", "srt", "mp4", "brief", "frame-01", "frame-08"]) expect(isVideoArtifactKey(key)).toBe(true);
    for (const key of ["../audio", "frame-1", "frame-100", "output.mp4", "input.srt", "", "audio/../x"]) expect(isVideoArtifactKey(key)).toBe(false);
    expect(videoArtifactUrl("a".repeat(24), "frame-01")).toBe("/api/video-assembly/jobs/" + "a".repeat(24) + "/artifacts/frame-01");
  });
});

describe("ffmpeg argument builders", () => {
  it("extracts a 16 kHz mono PCM WAV with machine-readable progress", () => {
    const args = buildAudioExtractArgs("/tmp/in put.mp4");
    expect(args).toContain("/tmp/in put.mp4");
    expect(args.slice(args.indexOf("-vn"), args.indexOf("-vn") + 7)).toEqual(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"]);
    expect(args.slice(-4)).toEqual(["-progress", "pipe:1", "-nostats", "audio.wav"]);
  });

  it("burns subtitles with libass and a fixed style for each size and position", () => {
    const filter = buildSubtitleFilter("input.srt", { fontSize: "large", position: "top" });
    expect(filter).toBe("subtitles=input.srt:force_style='FontName=Microsoft YaHei,Fontsize=30,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=0,Alignment=8,MarginV=28'");
    expect(buildSubtitleFilter("input.srt", { fontSize: "small", position: "bottom" })).toContain("Fontsize=16");
    expect(buildSubtitleFilter("input.srt", { fontSize: "medium", position: "bottom" })).toContain("Alignment=2");
    expect(() => buildSubtitleFilter("a.srt:force_style=x")).toThrow(/unsafe/);
    expect(() => buildSubtitleFilter("../a.srt")).toThrow(/unsafe/);
    const args = buildSubtitleBurnArgs("C:\\media\\clip one.mp4", "input.srt", "output.mp4", { fontSize: "medium", position: "bottom" });
    expect(args[args.indexOf("-i") + 1]).toBe("C:\\media\\clip one.mp4");
    expect(args[args.indexOf("-vf") + 1]).toBe(buildSubtitleFilter("input.srt"));
    expect(args).toEqual(expect.arrayContaining(["-c:v", "libx264", "-c:a", "aac", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats"]));
    expect(args[args.length - 1]).toBe("output.mp4");
  });

  it("builds probe, chunk and frame commands as plain argument arrays", () => {
    expect(buildProbeArgs("/v/a.mp4")).toEqual(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "/v/a.mp4"]);
    const chunk = buildChunkArgs("audio.wav", 12.4);
    expect(chunk.slice(chunk.indexOf("-f"), chunk.indexOf("-f") + 8)).toEqual(["-f", "segment", "-segment_time", "12", "-reset_timestamps", "1", "-c:a", "pcm_s16le"]);
    expect(chunk[chunk.length - 1]).toBe("chunk-%03d.wav");
    const frame = buildFrameArgs("/v/a.mp4", 1.23456, "frame-01.jpg");
    expect(frame[frame.indexOf("-ss") + 1]).toBe("1.235");
    expect(frame[frame.indexOf("-frames:v") + 1]).toBe("1");
    expect(frame[frame.indexOf("-vf") + 1]).toBe("scale=640:-2:force_original_aspect_ratio=decrease");
    expect(frame[frame.length - 1]).toBe("frame-01.jpg");
    expect(buildFrameArgs("/v/a.mp4", -3, "frame-02.jpg")[frame.indexOf("-ss") + 1]).toBe("0.000");
  });
});

describe("job state machine", () => {
  it("walks queued → running → succeeded and clamps measured progress", () => {
    const queued = queuedJob();
    expect(isTerminalVideoJobStatus(queued.status)).toBe(false);
    const running = startVideoJob(queued, 2000);
    expect(running).toMatchObject({ status: "running", phase: "queued", progress: null, startedAt: 2000 });
    expect(queued.status).toBe("queued");
    expect(progressVideoJob(running, "rendering", 42.6)).toMatchObject({ phase: "rendering", progress: 43 });
    expect(progressVideoJob(running, "transcribing", 140).progress).toBe(100);
    expect(progressVideoJob(running, "transcribing", -9).progress).toBe(0);
    expect(progressVideoJob(running, "probing", null).progress).toBeNull();
    const done = settleVideoJob(running, { ok: true }, 3000);
    expect(done).toMatchObject({ status: "succeeded", progress: 100, finishedAt: 3000 });
    expect(done.error).toBeUndefined();
    expect(isTerminalVideoJobStatus(done.status)).toBe(true);
    expect(() => settleVideoJob(done, { ok: true }, 4000)).toThrow(/illegal/);
    expect(() => progressVideoJob(done, "rendering", 50)).toThrow(/cannot report progress/);
  });

  it("fails from queued or running, sanitizes the error and refuses to revive a terminal job", () => {
    const fromQueued = settleVideoJob(queuedJob(), { ok: false, error: { code: "interrupted", message: "  服务重启\n 已中断  " } }, 1500);
    expect(fromQueued).toMatchObject({ status: "failed", progress: null, finishedAt: 1500, error: { code: "interrupted", message: "服务重启 已中断" } });
    const running = startVideoJob(queuedJob(), 1100);
    expect(settleVideoJob(running, { ok: false, error: { code: "asr_not_configured", message: "" } }, 1200).error).toEqual({ code: "asr_not_configured", message: "处理失败，请稍后重试。" });
    expect(() => startVideoJob(fromQueued, 5000)).toThrow(/illegal/);
    expect(() => settleVideoJob(queuedJob({ status: "failed" }), { ok: false, error: { code: "internal_error", message: "x" } }, 2000)).toThrow(/illegal/);
    expect(canTransitionVideoJob("queued", "succeeded")).toBe(false);
    expect(canTransitionVideoJob("running", "queued")).toBe(false);
    expect(canTransitionVideoJob("running", "failed")).toBe(true);
  });

  it("caps and cleans user-facing messages", () => {
    expect(sanitizeErrorMessage("  a\u0000 b\n c  ")).toBe("a b c");
    expect(sanitizeErrorMessage("", "fallback")).toBe("fallback");
    expect(sanitizeErrorMessage("x".repeat(400))).toHaveLength(240);
    expect(sanitizeVideoError({ code: "invalid_srt", message: " bad \n srt " })).toEqual({ code: "invalid_srt", message: "bad srt" });
    expect(isVideoJobKind("burn-subtitles")).toBe(true);
    expect(isVideoJobKind("shell")).toBe(false);
  });

  it("marks unfinished jobs from a previous process as interrupted", () => {
    const running = startVideoJob(queuedJob(), 1500);
    const settled = settleVideoJob(running, { ok: false, error: { code: "interrupted", message: "服务重启时该任务仍在运行，已中断；请重新运行。" } }, 9000);
    expect(settled.status).toBe("failed");
    expect(settled.error?.code).toBe("interrupted");
  });
});

describe("ffprobe, frames, transcription windows and progress", () => {
  const probe = JSON.stringify({
    format: { duration: "25.04", bit_rate: "117828", size: "382943", format_name: "mov,mp4,m4a,3gp,3g2,mj2" },
    streams: [
      { codec_type: "video", codec_name: "h264", width: 160, height: 90, avg_frame_rate: "10/1", r_frame_rate: "10/1" },
      { codec_type: "audio", codec_name: "aac" },
    ],
  });

  it("parses ffprobe JSON into media facts", () => {
    expect(parseProbeOutput(probe)).toEqual({
      hasVideo: true, hasAudio: true, durationSec: 25.04, width: 160, height: 90, videoCodec: "h264", audioCodec: "aac",
      frameRate: 10, bitrate: 117828, sizeBytes: 382943, formatName: "mov,mp4,m4a,3gp,3g2,mj2",
    });
    expect(parseProbeOutput(JSON.stringify({ format: {}, streams: [{ codec_type: "audio", codec_name: "mp3" }] }))).toMatchObject({ hasVideo: false, hasAudio: true, width: null, frameRate: null });
    expect(() => parseProbeOutput("not json")).toThrow(/invalid JSON/);
    expect(() => parseProbeOutput(JSON.stringify({ format: {}, streams: [] }))).toThrow(/no audio or video stream/);
    // Cover art is not a video stream when a real audio stream exists.
    expect(parseProbeOutput(JSON.stringify({ format: {}, streams: [{ codec_type: "video", disposition: { attached_pic: 1 } }, { codec_type: "audio" }] })).hasVideo).toBe(false);
  });

  it("samples frames at real mid-bin timestamps inside the duration", () => {
    expect(planFrameTimestamps(26, 6)).toEqual([2.167, 6.5, 10.833, 15.167, 19.5, 23.833]);
    expect(planFrameTimestamps(0.2, 6)).toEqual([0]);
    expect(planFrameTimestamps(null, 6)).toEqual([0]);
    expect(planFrameTimestamps(10, 99)).toHaveLength(8);
    for (const stamp of planFrameTimestamps(5, 8)) { expect(stamp).toBeGreaterThanOrEqual(0); expect(stamp).toBeLessThan(5); }
  });

  it("plans real-time transcription windows capped at 20 requests", () => {
    expect(planTranscriptionWindows(25.04)).toEqual([{ index: 0, startSec: 0, endSec: 12 }, { index: 1, startSec: 12, endSec: 24 }, { index: 2, startSec: 24, endSec: 25.04 }]);
    expect(planTranscriptionWindows(3)).toEqual([{ index: 0, startSec: 0, endSec: 3 }]);
    const long = planTranscriptionWindows(600);
    expect(long.length).toBeLessThanOrEqual(20);
    expect(long[0]).toEqual({ index: 0, startSec: 0, endSec: 30 });
    expect(long[long.length - 1]!.endSec).toBe(600);
  });

  it("builds SRT cues from chunk boundaries and skips empty chunks", () => {
    expect(cuesFromTranscriptChunks([
      { startSec: 0, endSec: 12, text: " 第一段 " },
      { startSec: 12, endSec: 24, text: "   " },
      { startSec: 24, endSec: 25.04, text: "第 2 行\n第二行" },
    ])).toEqual([
      { index: 1, startMs: 0, endMs: 12000, text: "第一段" },
      { index: 2, startMs: 24000, endMs: 25040, text: "第 2 行\n第二行" },
    ]);
    expect(cuesFromTranscriptChunks([{ startSec: 0, endSec: 1, text: "" }])).toEqual([]);
    expect(formatSrt(cuesFromTranscriptChunks([{ startSec: 0, endSec: 2, text: "x" }]))).toBe("1\n00:00:00,000 --> 00:00:02,000\nx\n");
  });

  it("converts ffmpeg out_time values into measured percentages only", () => {
    expect(parseProgressOutTimeUs("out_time_us", "12500000")).toBe(12_500_000);
    expect(parseProgressOutTimeUs("out_time_ms", "5000000")).toBe(5_000_000);
    expect(parseProgressOutTimeUs("frame", "10")).toBeNull();
    expect(parseProgressOutTimeUs("out_time_us", "N/A")).toBeNull();
    expect(progressPercentFromOutTime(12_500_000, 25)).toBe(50);
    expect(progressPercentFromOutTime(99_000_000, 25)).toBe(100);
    expect(progressPercentFromOutTime(1_000_000, 0)).toBeNull();
    expect(progressPercentFromOutTime(1_000_000, null)).toBeNull();
    expect(progressPercentFromOutTime(-1, 25)).toBeNull();
  });
});
