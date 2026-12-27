// @vitest-environment happy-dom
// Camera uplink: pacing, JPEG budget compression, no empty frames, permission fallback and privacy cleanup.
import { describe, expect, it, vi } from "vitest";
import { DOUBAO_AV_JPEG_BUDGET_BYTES, isValidDoubaoAvJpeg } from "../../shared/doubao-realtime-wire";
import {
  CameraFramePump, LIVE_CAMERA_MIN_INTERVAL_MS, LiveCamera, LiveCameraError, acquireBrowserCamera, cameraFailure,
  fitCameraDimensions, fitJpegWithinBudget, type CameraFeed,
} from "./live-camera";

const jpeg = (size = 24, fill = 1): Uint8Array => {
  const bytes = new Uint8Array(Math.max(8, size));
  bytes.fill(fill);
  bytes[0] = 0xff; bytes[1] = 0xd8; bytes[2] = 0xff; bytes[3] = 0xe0;
  bytes[bytes.length - 2] = 0xff; bytes[bytes.length - 1] = 0xd9;
  return bytes;
};
const flush = async (): Promise<void> => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

/** Deterministic clock/timer harness for the pump: advance() runs due timers in order and flushes async captures. */
class Scheduler {
  now = 0;
  private sequence = 0;
  private readonly tasks = new Map<number, { at: number; run: () => void }>();
  readonly setTimeout = (run: () => void, ms: number): unknown => {
    const id = ++this.sequence;
    this.tasks.set(id, { at: this.now + Math.max(0, ms), run });
    return id;
  };
  readonly clearTimeout = (handle: unknown): void => { this.tasks.delete(handle as number); };
  get pending(): number { return this.tasks.size; }
  async advance(ms: number): Promise<void> {
    const target = this.now + ms;
    for (let guard = 0; guard < 1000; guard += 1) {
      const due = [...this.tasks.entries()].filter(([, task]) => task.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
      if (!due.length) break;
      const [id, task] = due[0]!;
      this.tasks.delete(id);
      this.now = task.at;
      task.run();
      await flush();
    }
    this.now = target;
    await flush();
  }
}

function pumpRig(sequence: Array<Uint8Array | null | Error>, sendResult = true) {
  const scheduler = new Scheduler();
  let index = 0;
  const grab = vi.fn(async () => {
    const next = sequence[Math.min(index, sequence.length - 1)] ?? null;
    index += 1;
    if (next instanceof Error) throw next;
    return next;
  });
  const sentAt: number[] = [];
  const send = vi.fn((frame: Uint8Array) => { if (sendResult) sentAt.push(scheduler.now); void frame; return sendResult; });
  const onError = vi.fn();
  const pump = new CameraFramePump({
    grab, send, onError, now: () => scheduler.now, setTimeout: scheduler.setTimeout, clearTimeout: scheduler.clearTimeout,
  });
  return { scheduler, grab, send, sentAt, onError, pump };
}

describe("CameraFramePump: at most 2 FPS, no overlapping captures, no empty or oversize frames", () => {
  it("sends only real complete JPEGs inside budget, never faster than 500 ms apart, and keeps a steady 2 FPS cadence", async () => {
    const a = jpeg(32, 1); const b = jpeg(40, 2); const c = jpeg(48, 3); const d = jpeg(56, 4);
    const rig = pumpRig([a, b, c, d]);
    rig.pump.start();
    await rig.scheduler.advance(0); expect(rig.send).toHaveBeenCalledTimes(1); expect(rig.send.mock.calls[0]![0]).toBe(a);
    await rig.scheduler.advance(LIVE_CAMERA_MIN_INTERVAL_MS - 1); expect(rig.send).toHaveBeenCalledTimes(1);
    await rig.scheduler.advance(1); expect(rig.send).toHaveBeenCalledTimes(2); expect(rig.send.mock.calls[1]![0]).toBe(b);
    await rig.scheduler.advance(500); expect(rig.send).toHaveBeenCalledTimes(3); expect(rig.send.mock.calls[2]![0]).toBe(c);
    await rig.scheduler.advance(500); expect(rig.send).toHaveBeenCalledTimes(4);
    expect(rig.sentAt).toEqual([0, 500, 1000, 1500]);
    rig.pump.stop();
    expect(rig.pump.isRunning).toBe(false);
  });

  it("drops null, truncated, oversize and rejected frames without calling send, and keeps attempts <=2 per second", async () => {
    const good = jpeg(32, 9); const truncated = jpeg(24).slice(0, -1); const oversize = jpeg(DOUBAO_AV_JPEG_BUDGET_BYTES + 1);
    const rig = pumpRig([good, null, truncated, oversize, good]);
    rig.pump.start();
    await rig.scheduler.advance(0);
    expect(rig.send).toHaveBeenCalledTimes(1);
    await rig.scheduler.advance(500); // null
    await rig.scheduler.advance(500); // truncated
    await rig.scheduler.advance(500); // oversize
    expect(rig.send).toHaveBeenCalledTimes(1);
    expect(rig.grab).toHaveBeenCalledTimes(4);
    await rig.scheduler.advance(500); // good again at 2000 ms
    expect(rig.send).toHaveBeenCalledTimes(2);
    expect(rig.send.mock.calls[1]![0]).toBe(good);
    expect(rig.sentAt).toEqual([0, 2000]);
    rig.pump.stop();
  });

  it("does not spend a send slot when the socket refuses a frame, and retries only on the next paced tick", async () => {
    const rig = pumpRig([jpeg(), jpeg(), jpeg()], false);
    rig.pump.start();
    await rig.scheduler.advance(0); expect(rig.send).toHaveBeenCalledTimes(1);
    await rig.scheduler.advance(499); expect(rig.send).toHaveBeenCalledTimes(1);
    await rig.scheduler.advance(1); expect(rig.send).toHaveBeenCalledTimes(2);
    rig.pump.stop();
  });

  it("stop() cancels pending async captures, clears its timer and never sends the late frame", async () => {
    const scheduler = new Scheduler();
    let resolveGrab!: (value: Uint8Array | null) => void;
    const grab = vi.fn(() => new Promise<Uint8Array | null>((resolve) => { resolveGrab = resolve; }));
    const send = vi.fn(() => true);
    const pump = new CameraFramePump({ grab, send, now: () => scheduler.now, setTimeout: scheduler.setTimeout, clearTimeout: scheduler.clearTimeout });
    pump.start();
    await scheduler.advance(0);
    expect(grab).toHaveBeenCalledTimes(1);
    expect(scheduler.pending).toBe(0); // timer fired; capture still in flight
    pump.stop();
    resolveGrab(jpeg());
    await flush();
    expect(send).not.toHaveBeenCalled();
    await scheduler.advance(5000);
    expect(grab).toHaveBeenCalledTimes(1);
    expect(scheduler.pending).toBe(0);
    expect(pump.isRunning).toBe(false);
  });

  it("a capture error reports once, stops the pump and schedules nothing more", async () => {
    const rig = pumpRig([new Error("track ended")]);
    rig.pump.start();
    await rig.scheduler.advance(0);
    expect(rig.onError).toHaveBeenCalledTimes(1);
    expect(rig.pump.isRunning).toBe(false);
    expect(rig.send).not.toHaveBeenCalled();
    await rig.scheduler.advance(5000);
    expect(rig.grab).toHaveBeenCalledTimes(1);
    expect(rig.scheduler.pending).toBe(0);
  });
});

describe("camera JPEG budget: <=1280x720, lower quality then resolution, never oversize", () => {
  it("fits dimensions to <=720p keeping the aspect ratio", () => {
    expect(fitCameraDimensions(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(fitCameraDimensions(1080, 1920)).toEqual({ width: 405, height: 720 });
    expect(fitCameraDimensions(640, 480)).toEqual({ width: 640, height: 480 });
    for (const bad of [[0, 480], [640, 0], [-1, 20], [Number.NaN, 20]]) expect(fitCameraDimensions(bad[0]!, bad[1]!)).toBeNull();
  });

  it("drops quality first, then resolution, returning only a complete JPEG within the 100 KiB budget", async () => {
    const attempts: Array<{ width: number; height: number; quality: number }> = [];
    const encode = vi.fn(async (width: number, height: number, quality: number) => {
      attempts.push({ width, height, quality });
      // Simulated JPEG size: 0.5 bytes per pixel per quality point.
      return jpeg(Math.max(16, Math.round(width * height * quality * 0.5)));
    });
    const result = await fitJpegWithinBudget(encode, 1920, 1080, DOUBAO_AV_JPEG_BUDGET_BYTES);
    expect(result).not.toBeNull();
    expect(result).toMatchObject({ width: 960, height: 540, quality: 0.36 });
    expect(result!.bytes.byteLength).toBeLessThanOrEqual(DOUBAO_AV_JPEG_BUDGET_BYTES);
    expect(isValidDoubaoAvJpeg(result!.bytes, DOUBAO_AV_JPEG_BUDGET_BYTES)).toBe(true);
    expect(attempts[0]).toEqual({ width: 1280, height: 720, quality: 0.82 });
    expect(attempts.slice(0, 4).every((item) => item.width === 1280 && item.height === 720)).toBe(true);
    expect(attempts[4]).toEqual({ width: 960, height: 540, quality: 0.82 });
    expect(attempts.every((item) => item.width <= 1280 && item.height <= 720)).toBe(true);
  });

  it("returns null when nothing fits or the encoder yields invalid/empty data, so no frame is sent", async () => {
    const oversized = vi.fn(async () => jpeg(DOUBAO_AV_JPEG_BUDGET_BYTES + 1));
    await expect(fitJpegWithinBudget(oversized, 640, 480)).resolves.toBeNull();
    expect(oversized).toHaveBeenCalledTimes(16);
    for (const bad of [async () => null, async () => new Uint8Array(0), async () => jpeg(64).slice(0, -1), async () => { throw new Error("encode"); }]) {
      await expect(fitJpegWithinBudget(bad, 640, 480)).resolves.toBeNull();
    }
  });
});

class FakeDocument {
  visibilityState: "visible" | "hidden" = "visible";
  private readonly listeners = new Set<() => void>();
  addEventListener(type: string, listener: () => void): void { if (type === "visibilitychange") this.listeners.add(listener); }
  removeEventListener(type: string, listener: () => void): void { if (type === "visibilitychange") this.listeners.delete(listener); }
  hide(): void { this.visibilityState = "hidden"; for (const listener of [...this.listeners]) listener(); }
  show(): void { this.visibilityState = "visible"; for (const listener of [...this.listeners]) listener(); }
  get listenerCount(): number { return this.listeners.size; }
}

function cameraRig(options: { acquire?: () => Promise<CameraFeed>; sendResult?: boolean } = {}) {
  const scheduler = new Scheduler();
  const doc = new FakeDocument();
  const states: Array<{ state: string; detail?: string }> = [];
  const frames = jpeg(64, 7);
  const feed: CameraFeed = { captureJpeg: vi.fn(async () => frames), stop: vi.fn() };
  const acquire = vi.fn(options.acquire ?? (async () => feed));
  const send = vi.fn(() => options.sendResult ?? true);
  const camera = new LiveCamera({
    acquire, send, document: doc as unknown as Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">,
    onState: (state, detail) => states.push({ state, ...(detail !== undefined ? { detail } : {}) }),
    now: () => scheduler.now, setTimeout: scheduler.setTimeout, clearTimeout: scheduler.clearTimeout,
  });
  return { scheduler, doc, states, feed, frames, acquire, send, camera };
}

describe("LiveCamera controller: explicit start, visibility privacy, permission fallback and dispose", () => {
  it("asks for the camera only on start(), then streams paced frames and marks on/off state", async () => {
    const rig = cameraRig();
    expect(rig.acquire).not.toHaveBeenCalled();
    expect(rig.camera.state).toBe("off");
    await rig.camera.start();
    expect(rig.acquire).toHaveBeenCalledTimes(1);
    expect(rig.camera.state).toBe("on");
    expect(rig.states.map((entry) => entry.state)).toEqual(["starting", "on"]);
    await rig.scheduler.advance(0); expect(rig.send).toHaveBeenCalledTimes(1);
    await rig.scheduler.advance(500); expect(rig.send).toHaveBeenCalledTimes(2);
    rig.camera.stop();
    expect(rig.camera.state).toBe("off");
    expect(rig.feed.stop).toHaveBeenCalledTimes(1);
    expect(rig.doc.listenerCount).toBe(0);
    expect(rig.scheduler.pending).toBe(0);
    await rig.scheduler.advance(3000);
    expect(rig.send).toHaveBeenCalledTimes(2);
  });

  it("stops tracks and timers immediately when the page is hidden and never silently reopens the camera on return", async () => {
    const rig = cameraRig();
    await rig.camera.start();
    await rig.scheduler.advance(0);
    expect(rig.send).toHaveBeenCalledTimes(1);
    rig.doc.hide();
    expect(rig.feed.stop).toHaveBeenCalledTimes(1);
    expect(rig.camera.state).toBe("off");
    expect(rig.states.at(-1)?.detail).toContain("后台");
    expect(rig.doc.listenerCount).toBe(0);
    expect(rig.scheduler.pending).toBe(0);
    await rig.scheduler.advance(3000);
    expect(rig.send).toHaveBeenCalledTimes(1);
    rig.doc.show();
    await rig.scheduler.advance(3000);
    expect(rig.acquire).toHaveBeenCalledTimes(1);
    expect(rig.send).toHaveBeenCalledTimes(1);
    rig.camera.dispose();
    rig.camera.dispose();
    expect(rig.feed.stop).toHaveBeenCalledTimes(1);
  });

  it("does not even ask for the camera when started while the page is already hidden", async () => {
    const rig = cameraRig();
    rig.doc.visibilityState = "hidden";
    await expect(rig.camera.start()).resolves.toBe(false);
    expect(rig.acquire).not.toHaveBeenCalled();
    expect(rig.states.at(-1)).toMatchObject({ state: "off", detail: expect.stringContaining("后台") });
  });

  it("a denied permission reports a notice and degrades to voice without throwing or retrying in a loop", async () => {
    const rig = cameraRig({ acquire: async () => { throw new DOMException("Permission denied", "NotAllowedError"); } });
    await expect(rig.camera.start()).resolves.toBe(false);
    expect(rig.camera.state).toBe("denied");
    expect(rig.states).toEqual([{ state: "starting" }, { state: "denied", detail: "摄像头权限被拒绝，已降级为纯语音。" }]);
    expect(rig.send).not.toHaveBeenCalled();
    await rig.scheduler.advance(3000);
    expect(rig.acquire).toHaveBeenCalledTimes(1);
    rig.camera.dispose();
  });

  it("a missing or busy camera maps to actionable unavailable notices", async () => {
    for (const [name, expected] of [["NotFoundError", "没有检测到可用摄像头"], ["NotReadableError", "可能被其他应用占用"], ["SecurityError", "摄像头权限被拒绝"]] as const) {
      const rig = cameraRig({ acquire: async () => { const error = new Error("device"); error.name = name; throw error; } });
      await expect(rig.camera.start()).resolves.toBe(false);
      expect(rig.camera.state).toBe(name === "SecurityError" ? "denied" : "unavailable");
      expect(rig.states.at(-1)?.detail).toContain(expected);
      rig.camera.dispose();
    }
    expect(cameraFailure({ name: "WeirdError" })).toEqual({ state: "error", message: "摄像头不可用，已降级为纯语音。" });
    expect(cameraFailure(new LiveCameraError("unavailable", "自定义"))).toEqual({ state: "unavailable", message: "自定义" });
  });

  it("a camera disconnected mid-call stops the pump, releases the feed and reports unavailable once", async () => {
    const rig = cameraRig();
    (rig.feed.captureJpeg as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new LiveCameraError("unavailable", "摄像头已断开，已降级为纯语音。"));
    await rig.camera.start();
    await rig.scheduler.advance(0);
    expect(rig.send).not.toHaveBeenCalled();
    expect(rig.feed.stop).toHaveBeenCalledTimes(1);
    expect(rig.camera.state).toBe("unavailable");
    expect(rig.states.at(-1)).toEqual({ state: "unavailable", detail: "摄像头已断开，已降级为纯语音。" });
    expect(rig.scheduler.pending).toBe(0);
    await rig.scheduler.advance(3000);
    expect(rig.feed.captureJpeg).toHaveBeenCalledTimes(1);
  });

  it("dispose during a pending permission prompt stops the late-acquired camera immediately and emits no on state", async () => {
    let resolveAcquire!: (feed: CameraFeed) => void;
    const feed: CameraFeed = { captureJpeg: vi.fn(async () => jpeg()), stop: vi.fn() };
    const rig = cameraRig({ acquire: () => new Promise<CameraFeed>((resolve) => { resolveAcquire = resolve; }) });
    void rig.camera.start();
    await flush();
    rig.camera.dispose();
    resolveAcquire(feed);
    await flush();
    expect(feed.stop).toHaveBeenCalledTimes(1);
    expect(feed.captureJpeg).not.toHaveBeenCalled();
    expect(rig.states.map((entry) => entry.state)).not.toContain("on");
  });
});

describe("browser camera adapter: mocked getUserMedia, canvas JPEG compression and release", () => {
  function browserRig() {
    const track = {
      readyState: "live", stop: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
    const video = {
      muted: false, playsInline: false, autoplay: false, srcObject: null as MediaStream | null, videoWidth: 1920, videoHeight: 1080,
      play: vi.fn(async () => {}), pause: vi.fn(),
    };
    let lastSize = 0;
    let lastType = ""; let lastQuality = 0;
    const context = { drawImage: vi.fn() };
    const canvas = {
      width: 0, height: 0, getContext: vi.fn(() => context),
      toBlob: vi.fn((callback: (blob: Blob | null) => void, type: string, quality: number) => {
        lastType = type; lastQuality = quality;
        lastSize = Math.max(16, Math.round(canvas.width * canvas.height * quality * 0.5));
        const bytes = jpeg(lastSize);
        callback({ arrayBuffer: async () => bytes.buffer } as unknown as Blob);
      }),
    };
    const getUserMedia = vi.fn(async () => stream);
    return { track, stream, video, canvas, context, getUserMedia, get lastSize() { return lastSize; }, get lastType() { return lastType; }, get lastQuality() { return lastQuality; } };
  }

  it("requests video-only <=1280x720 ideal 2 fps, downscales 1080p to 960x540 q0.36 to fit 100 KiB, and stops every track on release", async () => {
    const rig = browserRig();
    const feed = await acquireBrowserCamera({
      getUserMedia: rig.getUserMedia, document: {} as Document,
      createVideo: () => rig.video as unknown as HTMLVideoElement, createCanvas: () => rig.canvas as unknown as HTMLCanvasElement,
    });
    expect(rig.getUserMedia).toHaveBeenCalledTimes(1);
    expect(rig.getUserMedia).toHaveBeenCalledWith({ audio: false, video: {
      width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 }, frameRate: { ideal: 2, max: 2 },
    } });
    expect(rig.video.muted).toBe(true);
    expect(rig.video.srcObject).toBe(rig.stream);
    const jpg = await feed.captureJpeg();
    expect(jpg).not.toBeNull();
    expect(jpg!.byteLength).toBeLessThanOrEqual(DOUBAO_AV_JPEG_BUDGET_BYTES);
    expect(isValidDoubaoAvJpeg(jpg!, DOUBAO_AV_JPEG_BUDGET_BYTES)).toBe(true);
    expect(rig.canvas.width).toBe(960);
    expect(rig.canvas.height).toBe(540);
    expect(rig.lastType).toBe("image/jpeg");
    expect(rig.lastQuality).toBe(0.36);
    expect(rig.context.drawImage).toHaveBeenCalledWith(rig.video, 0, 0, 960, 540);
    feed.stop();
    feed.stop();
    expect(rig.track.stop).toHaveBeenCalledTimes(1);
    expect(rig.video.pause).toHaveBeenCalledTimes(1);
    expect(rig.video.srcObject).toBeNull();
  });

  it("returns no frame when the camera has produced no real picture yet, and reports a disconnected track", async () => {
    const rig = browserRig();
    rig.video.videoWidth = 0; rig.video.videoHeight = 0;
    const feed = await acquireBrowserCamera({
      getUserMedia: rig.getUserMedia, document: {} as Document,
      createVideo: () => rig.video as unknown as HTMLVideoElement, createCanvas: () => rig.canvas as unknown as HTMLCanvasElement,
    });
    await expect(feed.captureJpeg()).resolves.toBeNull();
    expect(rig.canvas.toBlob).not.toHaveBeenCalled();
    rig.track.readyState = "ended";
    await expect(feed.captureJpeg()).rejects.toMatchObject({ state: "unavailable", message: expect.stringContaining("已断开") });
    feed.stop();
  });

  it("propagates getUserMedia NotAllowedError for the controller to map to denied without acquiring tracks", async () => {
    const getUserMedia = vi.fn(async () => { throw new DOMException("denied", "NotAllowedError"); });
    await expect(acquireBrowserCamera({ getUserMedia, document: {} as Document })).rejects.toMatchObject({ name: "NotAllowedError" });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
});
