// Real end-to-end check against the machine's ffmpeg/ffprobe. Skipped automatically where the
// binaries are absent (unit tests above cover the same state machine with an injected runner).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import type { VideoJobView } from "../../shared/video-assembly.ts";
import { createVideoAssemblyEngine } from "./engine.ts";

const ffmpegReady = spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status === 0 && spawnSync("ffprobe", ["-version"], { windowsHide: true }).status === 0;

async function settle(engine: ReturnType<typeof createVideoAssemblyEngine>, id: string): Promise<VideoJobView> {
  for (let i = 0; i < 600; i += 1) {
    const job = engine.getJob(id);
    if (job && (job.status === "succeeded" || job.status === "failed")) return job;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("job did not settle in time: " + id);
}

describe.skipIf(!ffmpegReady)("video assembly with real ffmpeg", () => {
  const base = mkdtempSync(join(tmpdir(), "mb-video-real-"));
  afterAll(() => { rmSync(base, { recursive: true, force: true }); });

  it("probes, samples frames, burns subtitles and transcribes a generated clip into real files", async () => {
    const sample = join(base, "sample.mp4");
    execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-t", "2", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", sample], { windowsHide: true });
    const asrBytes: number[] = [];
    const engine = createVideoAssemblyEngine({
      rootDir: join(base, "data"),
      resolveAsr: () => ({ ok: true, run: async (bytes, mime) => { asrBytes.push(bytes.byteLength); expect(mime).toBe("audio/wav"); return { text: "你好，这是真实字幕测试" }; } }),
    });
    const media = engine.importLocalPath(sample);
    expect(media).toMatchObject({ name: "sample.mp4", ext: ".mp4" });

    // 1) Media facts + real frames + ASR transcript through the same configured-runner seam.
    const understood = await settle(engine, engine.createJob({ kind: "understand", mediaId: media.id, frames: 3 }).id);
    expect(understood.status, JSON.stringify(understood.error)).toBe("succeeded");
    expect(understood.info).toMatchObject({ width: 160, height: 90, videoCodec: "h264", audioCodec: "aac" });
    expect(understood.info?.durationSec ?? 0).toBeGreaterThan(1.5);
    expect(understood.asr).toEqual({ status: "ok", chunks: 1 });
    expect(understood.transcript).toBe("你好，这是真实字幕测试");
    const frames = understood.artifacts.filter((artifact) => artifact.key.startsWith("frame-"));
    expect(frames).toHaveLength(3);
    for (const frame of frames) expect(statSync(engine.artifact(understood.id, frame.key)!.path).size).toBeGreaterThan(500);
    expect(existsSync(engine.artifact(understood.id, "brief")!.path)).toBe(true);

    // 2) Real 16 kHz mono WAV extraction.
    const extracted = await settle(engine, engine.createJob({ kind: "extract-subtitles", mediaId: media.id }).id);
    expect(extracted.status, JSON.stringify(extracted.error)).toBe("succeeded");
    expect(asrBytes.length).toBeGreaterThanOrEqual(1);
    expect(asrBytes[0]!).toBeGreaterThan(32_000);
    const srt = readFileSync(engine.artifact(extracted.id, "srt")!.path, "utf8");
    expect(srt).toMatch(/^1\r?\n00:00:00,000 --> 00:00:0[12],\d{3}\r?\n你好，这是真实字幕测试/);
    const wav = readFileSync(engine.artifact(extracted.id, "audio")!.path);
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    // 16 kHz mono 16-bit PCM header: fmt chunk byte rate 32000, block align 2, channels 1, sample rate 16000.
    const fmt = wav.indexOf(Buffer.from("fmt "));
    expect(wav.readUInt16LE(fmt + 4)).toBe(16);
    expect(wav.readUInt16LE(fmt + 10)).toBe(1);
    expect(wav.readUInt32LE(fmt + 12)).toBe(16000);
    expect(wav.readUInt32LE(fmt + 16)).toBe(32000);

    // 3) Real libass burn produces a playable H.264/AAC MP4.
    const burned = await settle(engine, engine.createJob({ kind: "burn-subtitles", mediaId: media.id, srt, fontSize: "medium", position: "bottom" }).id);
    expect(burned.status, JSON.stringify(burned.error)).toBe("succeeded");
    const mp4Path = engine.artifact(burned.id, "mp4")!.path;
    expect(statSync(mp4Path).size).toBeGreaterThan(1000);
    const probed = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height", "-of", "csv=p=0", mp4Path], { encoding: "utf8", windowsHide: true });
    expect(probed.status).toBe(0);
    expect(probed.stdout).toContain("h264");
    const audioStream = spawnSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", mp4Path], { encoding: "utf8", windowsHide: true });
    expect(audioStream.stdout).toContain("aac");
    // The burned render is a different, re-encoded file from the imported source.
    expect(statSync(mp4Path).ino).not.toBe(statSync(sample).ino);

    // 4) A persisted restart sees every finished job and its artifacts.
    const restarted = createVideoAssemblyEngine({ rootDir: join(base, "data") });
    expect(restarted.listJobs().map((job) => job.status)).toEqual(["succeeded", "succeeded", "succeeded"]);
    expect(restarted.artifact(burned.id, "mp4")).not.toBeNull();
  }, 90_000);
});
