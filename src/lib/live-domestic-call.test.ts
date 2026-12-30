import { afterEach, describe, expect, it, vi } from "vitest";
import { dbToLinearGain, type NoiseSuppressionLevel } from "./live-audio-dsp";
import { resetLiveAudioPreferences, setLiveAudioPreferences } from "./live-audio-prefs";
import { LiveCameraError, type CameraFeed, type DesktopFrameResponse } from "./live-camera";
import { DOUBAO_AV_JPEG_BUDGET_BYTES } from "../../shared/doubao-realtime-wire";

interface RecordedEdge { from: unknown; to: unknown; kind: string }
interface AudioPreferenceOverrides { noiseSuppression?: NoiseSuppressionLevel; micGainPercent?: number; playbackVolumePercent?: number }
// Legacy tests feed calibrated tones and assert exact PCM, so they pin the gate off and neutral gains unless they opt in.
const LEGACY_AUDIO_PREFERENCES: AudioPreferenceOverrides = { noiseSuppression: "off", micGainPercent: 100, playbackVolumePercent: 100 };

function createPlayer(options: { withCompressor?: boolean; failAtCompressor?: boolean } = {}) {
  const edges: RecordedEdge[] = [];
  const buffers: Array<{ numberOfChannels: number; length: number; sampleRate: number; duration: number; data: Float32Array }> = [];
  const bufferSources: Array<Record<string, any>> = [];
  const oscillators: Array<Record<string, any>> = [];
  const gainNodes: Array<Record<string, any>> = [];
  const compressors: Array<Record<string, any>> = [];
  const destination = { name: "player.destination" };
  const resume = vi.fn(async () => {});
  const close = vi.fn(async () => {});
  const context: Record<string, any> = {
    state: "suspended",
    currentTime: 0,
    sampleRate: 48_000,
    destination,
    resume,
    close,
    createBuffer: vi.fn((numberOfChannels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length);
      const buffer = {
        numberOfChannels, length, sampleRate, duration: length / sampleRate, data,
        copyToChannel: vi.fn((values: Float32Array, channel: number) => {
          if (channel !== 0) throw new RangeError("this test plays mono only");
          data.set(values.subarray(0, length));
        }),
      };
      buffers.push(buffer);
      return buffer;
    }),
    createBufferSource: vi.fn(() => {
      const node: Record<string, any> = { buffer: null, startedAt: null as number | null, stopped: 0, onended: null as null | (() => void) };
      node.connect = vi.fn((to: unknown) => { edges.push({ from: node, to, kind: "buffer-source" }); });
      node.disconnect = vi.fn();
      node.start = vi.fn((when: number) => { node.startedAt = when; });
      node.stop = vi.fn(() => { node.stopped += 1; });
      bufferSources.push(node);
      return node;
    }),
    createGain: vi.fn(() => {
      const node: Record<string, any> = { kind: "leveling-gain", gain: { value: 1, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn() }, connectedTo: null as unknown };
      node.connect = vi.fn((to: unknown) => { node.connectedTo = to; edges.push({ from: node, to, kind: "leveling-gain" }); });
      node.disconnect = vi.fn();
      gainNodes.push(node);
      return node;
    }),
    createOscillator: vi.fn(() => {
      const node: Record<string, any> = { type: "sine", frequency: { value: 0 }, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      oscillators.push(node);
      return node;
    }),
  };
  if (options.withCompressor !== false) {
    context.createDynamicsCompressor = vi.fn(() => {
      const node: Record<string, any> = {
        kind: "compressor",
        threshold: { value: -24 }, knee: { value: 30 }, ratio: { value: 12 }, attack: { value: 0.003 }, release: { value: 0.25 },
        connectedTo: null as unknown,
      };
      node.connect = vi.fn((to: unknown) => {
        edges.push({ from: node, to, kind: "compressor" });
        if (options.failAtCompressor) throw new Error("destination refused limiter");
        node.connectedTo = to;
      });
      node.disconnect = vi.fn();
      compressors.push(node);
      return node;
    });
  }
  return { context: context as unknown as AudioContext, destination, resume, close, edges, buffers, bufferSources, oscillators, gainNodes, compressors };
}

function createCapture(sampleRate: number) {
  const edges: RecordedEdge[] = [];
  const resume = vi.fn(async () => {});
  const close = vi.fn(async () => {});
  const destination = { name: "capture.destination" };
  let receivedStream: MediaStream | null = null;
  const processor: Record<string, any> = { onaudioprocess: null as null | ((event: { inputBuffer: { getChannelData(channel: number): Float32Array } }) => void) };
  processor.connect = vi.fn((to: unknown) => { edges.push({ from: processor, to, kind: "script-processor" }); });
  processor.disconnect = vi.fn();
  const sourceNode: Record<string, any> = { connect: vi.fn((to: unknown) => { edges.push({ from: sourceNode, to, kind: "microphone-source" }); }), disconnect: vi.fn() };
  const sink: Record<string, any> = { kind: "capture-mute-sink", gain: { value: 1 }, connectedTo: null as unknown };
  sink.connect = vi.fn((to: unknown) => { sink.connectedTo = to; edges.push({ from: sink, to, kind: "capture-mute-sink" }); });
  sink.disconnect = vi.fn();
  const context: Record<string, any> = {
    state: "suspended", currentTime: 0, sampleRate, destination, resume, close,
    createMediaStreamSource: vi.fn((stream: MediaStream) => { receivedStream = stream; return sourceNode; }),
    createScriptProcessor: vi.fn((_bufferSize: number, _inputs: number, _outputs: number) => processor),
    createGain: vi.fn(() => sink),
  };
  return {
    context: context as unknown as AudioContext, resume, close, destination, processor, sourceNode, sink, edges,
    get receivedStream() { return receivedStream; },
    emit(samples: Float32Array | number[]) {
      const data = samples instanceof Float32Array ? samples : Float32Array.from(samples);
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: (_channel: number) => data } });
    },
  };
}

class TestSocket {
  static readonly OPEN = 1;
  // Browsers expose WebSocket.OPEN on both the constructor and each instance.
  readonly OPEN = TestSocket.OPEN;
  readyState = TestSocket.OPEN;
  binaryType = "";
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: Array<string | ArrayBuffer> = [];
  readonly send = vi.fn((data: string | ArrayBuffer) => {
    if (this.readyState !== TestSocket.OPEN) throw new Error("socket is not open");
    this.sent.push(data);
  });
  readonly close = vi.fn((_code?: number, _reason?: string) => { this.readyState = 3; });
  deliver(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  deliverBinary(samples: Int16Array) {
    const copy = samples.slice();
    this.onmessage?.({ data: copy.buffer });
  }
  get binaries(): ArrayBuffer[] { return this.sent.filter((entry): entry is ArrayBuffer => entry instanceof ArrayBuffer); }
  get messages(): Array<Record<string, unknown>> {
    return this.sent.filter((entry): entry is string => typeof entry === "string").map(entry => JSON.parse(entry) as Record<string, unknown>);
  }
}

function decodeLittleEndian(buffer: ArrayBuffer): number[] {
  const view = new DataView(buffer);
  const samples: number[] = [];
  for (let offset = 0; offset < view.byteLength; offset += 2) samples.push(view.getInt16(offset, true));
  return samples;
}

function tone(length: number, frequency = 220, amplitude = 0.7): Float32Array {
  return Float32Array.from({ length }, (_, index) => Math.sin((index * 2 * Math.PI * frequency) / 48_000) * amplitude);
}

async function flushMicrotasks(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

describe("the live call's capture and playback audio", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) { try { cleanup(); } catch { /* a test may already have closed everything */ } }
    vi.useRealTimers();
  });

  async function startHarness(options: { withCompressor?: boolean; failAtCompressor?: boolean; captureRate?: number; micMode?: "resolve" | "reject" | "pending"; playback?: { enabled?: boolean; volume?: number; gainDb?: number; thresholdDb?: number; kneeDb?: number; ratio?: number; attackSeconds?: number; releaseSeconds?: number }; audioPreferences?: AudioPreferenceOverrides | null; feedback?: { ackSound?: boolean; ackSpeech?: boolean; progress?: boolean }; acquireCamera?: () => Promise<CameraFeed>; captureDesktopFrame?: () => Promise<DesktopFrameResponse>; targetVideo?: "camera" | "desktop" } = {}) {
    vi.useFakeTimers();
    const player = createPlayer(options);
    const capture = createCapture(options.captureRate ?? 48_000);
    const contexts: AudioContext[] = [player.context, capture.context];
    const audioContext = vi.fn((_options?: AudioContextOptions) => {
      const next = contexts.shift();
      if (!next) throw new Error("the renderer opened an unexpected AudioContext");
      return next;
    });
    const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
    const stream = { getTracks: vi.fn(() => tracks) } as unknown as MediaStream;
    let resolvePending!: (value: MediaStream) => void;
    const pendingMedia = new Promise<MediaStream>(resolve => { resolvePending = resolve; });
    const micMode = options.micMode ?? "resolve";
    const getUserMedia = vi.fn((_constraints: MediaStreamConstraints): Promise<MediaStream> => {
      if (micMode === "pending") return pendingMedia;
      if (micMode === "reject") return Promise.reject(new Error("NotAllowedError: microphone denied"));
      return Promise.resolve(stream);
    });
    let socket!: TestSocket;
    const socketFactory = vi.fn((_url: string) => { socket = new TestSocket(); return socket as unknown as WebSocket; });
    const handlers = { onReady: vi.fn(), onCaption: vi.fn(), onInterrupted: vi.fn(), onEnded: vi.fn(), onNotice: vi.fn(), onStatus: vi.fn(), onWarning: vi.fn(), onLatency: vi.fn(), onTask: vi.fn(), onCamera: vi.fn(), onVideo: vi.fn() };
    const { openDomesticAudio } = await import("./live-domestic-call");
    // undefined -> isolated legacy defaults (gate off); null -> follow the real local preference store; object -> pin overrides.
    const pinnedAudio = options.audioPreferences === null ? undefined : { ...LEGACY_AUDIO_PREFERENCES, ...(options.audioPreferences ?? {}) };
    const audio = await openDomesticAudio(
      { botId: "bot1", threadId: "t1", ...(options.targetVideo ? { video: options.targetVideo } : {}) }, handlers,
      {
        socket: socketFactory, audioContext, getUserMedia,
        ...(options.playback ? { playback: options.playback } : {}),
        ...(options.feedback ? { feedback: options.feedback } : {}),
        ...(pinnedAudio ? { audioPreferences: pinnedAudio } : {}),
        ...(options.acquireCamera ? { acquireCamera: options.acquireCamera } : {}),
        ...(options.captureDesktopFrame ? { captureDesktopFrame: options.captureDesktopFrame } : {}),
      },
    );
    cleanups.push(() => audio.hangUp());
    const connectMicrophone = async () => {
      socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
      await flushMicrotasks();
    };
    return { audio, socket, player, capture, tracks, stream, audioContext, socketFactory, getUserMedia, handlers, connectMicrophone, resolvePending };
  }

  it("keeps the negotiated 16 kHz rate when capture runs at 48 kHz and sends one complete 640-byte frame per 20 ms", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, handlers } = harness;
    await harness.connectMicrophone();

    expect(socketFactoryUrl(harness.socketFactory)).toContain("/api/live/domestic?");
    expect(socket.binaryType).toBe("arraybuffer");
    expect(handlers.onReady).toHaveBeenCalledWith({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    expect(harness.getUserMedia).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    expect(harness.audioContext).toHaveBeenCalledTimes(2);
    expect(harness.audioContext.mock.calls[0]).toEqual([]);
    expect(harness.audioContext.mock.calls[1]?.[0]).toEqual({ sampleRate: 16_000 });
    expect(capture.context.sampleRate).toBe(48_000);
    expect(capture.context.createScriptProcessor).toHaveBeenCalledWith(512, 1, 1);
    expect(capture.receivedStream).toBe(harness.stream);
    expect(capture.sink.gain.value).toBe(0);
    expect(capture.edges).toEqual([
      { from: capture.sourceNode, to: capture.processor, kind: "microphone-source" },
      { from: capture.processor, to: capture.sink, kind: "script-processor" },
      { from: capture.sink, to: capture.destination, kind: "capture-mute-sink" },
    ]);
    expect(player.resume).toHaveBeenCalledTimes(1);
    expect(capture.resume).toHaveBeenCalledTimes(1);

    // A second ready message cannot retune the encoder while this microphone pipeline is alive.
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 24_000, outputRate: 48_000 });
    await flushMicrotasks();
    expect(handlers.onReady).toHaveBeenLastCalledWith({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 48_000 });
    expect(harness.audioContext).toHaveBeenCalledTimes(2);
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);

    const actual = tone(4096); // 85.33 ms from a 48 kHz capture context
    capture.emit(actual);
    expect(socket.binaries.length).toBe(0); // enqueue only; no unsized burst leaves synchronously
    for (let expected = 1; expected <= 4; expected++) {
      vi.advanceTimersByTime(20);
      expect(socket.binaries.length).toBe(expected);
      expect(socket.binaries.every(buffer => buffer.byteLength === 640)).toBe(true);
    }
    vi.advanceTimersByTime(200);
    expect(socket.binaries.length).toBe(4); // 1366 samples = 4 frames + one 86-sample partial frame still held
    const decoded = socket.binaries.flatMap(decodeLittleEndian);
    const resampled = Float32Array.from({ length: 1366 }, (_, index) => actual[index * 3]!);
    expect(decoded).toEqual(Array.from(toPcm16(resampled)).slice(0, 1280)); // the remaining 86 samples are held, not padded
    expect(decoded.length).toBe(1280);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    audio.hangUp();
  });

  it("pure voice never asks for the camera: a ready frame without video starts no camera and sends no video_frame", async () => {
    const feed: CameraFeed = { captureJpeg: vi.fn(async () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 0xff, 0xd9])), stop: vi.fn() };
    const acquireCamera = vi.fn(async () => feed);
    const harness = await startHarness({ acquireCamera });
    await harness.connectMicrophone();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(harness.handlers.onReady).toHaveBeenCalledWith({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    expect(acquireCamera).not.toHaveBeenCalled();
    expect(feed.captureJpeg).not.toHaveBeenCalled();
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);
    expect(harness.getUserMedia.mock.calls[0]?.[0]).toHaveProperty("audio");
    expect(harness.socket.messages.some((message) => message.type === "video_frame" || message.type === "video_gate")).toBe(false);
    expect(harness.handlers.onCamera).not.toHaveBeenCalled();
    harness.audio.hangUp();
  });

  it("a video-ready SeedRealtime session asks for the camera only then, sends paced JPEG control frames and releases on hang-up", async () => {
    const frame = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 7, 8, 9, 0xff, 0xd9]);
    const feed: CameraFeed = { captureJpeg: vi.fn(async () => frame), stop: vi.fn() };
    const acquireCamera = vi.fn(async () => feed);
    const harness = await startHarness({ acquireCamera });
    expect(acquireCamera).not.toHaveBeenCalled();
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    expect(harness.handlers.onReady).toHaveBeenCalledWith({ provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    expect(acquireCamera).toHaveBeenCalledTimes(1);
    expect(harness.handlers.onCamera.mock.calls.map((call) => call[0])).toEqual(["starting", "on"]);
    expect(harness.socket.messages).toContainEqual({ type: "video_gate", enabled: true });
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    const first = harness.socket.messages.filter((message) => message.type === "video_frame");
    expect(first).toHaveLength(1);
    expect(Buffer.from(String(first[0]!.image), "base64")).toEqual(Buffer.from(frame));
    expect(JSON.stringify(Object.keys(first[0]!)).length).toBeGreaterThan(0);
    expect(harness.socket.binaries.filter((buffer) => buffer.byteLength !== 640)).toEqual([]);
    // At most one frame per 500 ms; no extra heartbeat/empty frames are emitted between captures.
    await vi.advanceTimersByTimeAsync(499);
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(2);
    // Closing the camera is local: tracks stop, gate closes, audio socket stays open for pure-voice continuation.
    harness.audio.setCameraEnabled?.(false);
    expect(feed.stop).toHaveBeenCalledTimes(1);
    expect(harness.handlers.onCamera).toHaveBeenLastCalledWith("off", undefined);
    expect(harness.socket.messages.at(-1)).toEqual({ type: "video_gate", enabled: false });
    await vi.advanceTimersByTimeAsync(1_200);
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(2);
    expect(harness.socket.close).not.toHaveBeenCalled();
    // Hang-up disposes any camera resources idempotently.
    harness.audio.hangUp();
    expect(feed.stop).toHaveBeenCalledTimes(1);
  });

  it("camera permission denial or absence keeps the camera-mode call running as pure voice on the same socket", async () => {
    const acquireCamera = vi.fn(async () => { const error = new Error("denied"); error.name = "NotAllowedError"; throw error; });
    const harness = await startHarness({ acquireCamera });
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    expect(harness.handlers.onCamera).toHaveBeenLastCalledWith("denied", "摄像头权限被拒绝，已降级为纯语音。");
    expect(harness.handlers.onEnded).not.toHaveBeenCalled();
    expect(harness.socket.close).not.toHaveBeenCalled();
    // The microphone pipeline still starts and audio remains usable; no video gate/frame is sent after denial.
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);
    expect(harness.socket.messages).toContainEqual({ type: "video_gate", enabled: false });
    await vi.advanceTimersByTimeAsync(1_500);
    expect(harness.socket.messages.some((message) => message.type === "video_frame")).toBe(false);
    expect(harness.socket.messages.some((message) => message.type === "input_image_buffer.append")).toBe(false);
    // Repeated ready from a reconnect does not re-prompt a camera the person already denied.
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    expect(acquireCamera).toHaveBeenCalledTimes(1);
    harness.audio.hangUp();
  });

  it("a camera that disconnects mid-call is released and reported, while the audio socket stays open", async () => {
    const feed: CameraFeed = { captureJpeg: vi.fn(async () => { throw new LiveCameraError("unavailable", "摄像头已断开，已降级为纯语音。"); }), stop: vi.fn() };
    const harness = await startHarness({ acquireCamera: vi.fn(async () => feed) });
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(harness.handlers.onCamera).toHaveBeenLastCalledWith("unavailable", "摄像头已断开，已降级为纯语音。");
    expect(feed.stop).toHaveBeenCalledTimes(1);
    expect(harness.handlers.onEnded).not.toHaveBeenCalled();
    expect(harness.socket.close).not.toHaveBeenCalled();
    expect(harness.socket.messages.some((message) => message.type === "video_frame")).toBe(false);
    harness.audio.hangUp();
  });

  it("an abnormal vendor drop stops the camera at once, and only a restart of a camera that was capturing resumes after reconnect", async () => {
    const frame = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 7, 7, 0xff, 0xd9]);
    const feeds: CameraFeed[] = [];
    const acquireCamera = vi.fn(async () => { const feed: CameraFeed = { captureJpeg: vi.fn(async () => frame), stop: vi.fn() }; feeds.push(feed); return feed; });
    const harness = await startHarness({ acquireCamera });
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(feeds).toHaveLength(1);
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(1);
    // Vendor session dropped: tracks/timers stop immediately and the gate closes before any reconnect attempt finishes.
    harness.socket.deliver({ kind: "status", state: "reconnecting", reason: "upstream dropped", attempt: 1, maxAttempts: 5, delayMs: 500 });
    expect(feeds[0]!.stop).toHaveBeenCalledTimes(1);
    expect(harness.handlers.onCamera).toHaveBeenLastCalledWith("off", "连接中断，摄像头已关闭。");
    expect(harness.socket.messages.at(-1)).toEqual({ type: "video_gate", enabled: false });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(1);
    // Reconnected vendor session declares video again: ask for the camera again and resume paced frames.
    harness.socket.deliver({ kind: "status", state: "reconnected" });
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    expect(acquireCamera).toHaveBeenCalledTimes(2);
    expect(harness.handlers.onCamera.mock.calls.slice(-2).map((call) => call[0])).toEqual(["starting", "on"]);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(2);
    // A repeated ready without a drop does not reacquire; a camera the person closed stays closed across a reconnect.
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    expect(acquireCamera).toHaveBeenCalledTimes(2);
    harness.audio.setCameraEnabled?.(false);
    expect(feeds[1]!.stop).toHaveBeenCalledTimes(1);
    harness.socket.deliver({ kind: "status", state: "reconnecting", reason: "upstream dropped", attempt: 1, maxAttempts: 5 });
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    expect(acquireCamera).toHaveBeenCalledTimes(2);
    harness.audio.hangUp();
  });

  it("manual Desktop on a video-declared session captures real screen JPEGs at <=2 FPS, closes the camera first, and stops capture on off/hang-up without reconnecting", async () => {
    const desktopFrames = [1, 2, 3, 4, 5].map((mark) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, mark, 0x11, 0x22, 0xff, 0xd9]));
    let desktopIndex = 0;
    const captureDesktopFrame = vi.fn(async (): Promise<DesktopFrameResponse> => ({ ok: true, mime: "image/jpeg", image: desktopFrames[Math.min(desktopIndex++, desktopFrames.length - 1)]!, width: 1280, height: 720 }));
    const cameraFrames: CameraFeed[] = [];
    const acquireCamera = vi.fn(async () => { const feed: CameraFeed = { captureJpeg: vi.fn(async () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0xc0, 0x01, 0x02, 0xff, 0xd9])), stop: vi.fn() }; cameraFrames.push(feed); return feed; });
    const harness = await startHarness({ captureDesktopFrame, acquireCamera, targetVideo: "desktop" });
    expect(harness.socketFactory.mock.calls[0]?.[0]).toContain("video=desktop");
    // Nothing is captured before ready declares video; the default automatic camera is never requested for a Desktop call.
    expect(captureDesktopFrame).not.toHaveBeenCalled();
    expect(acquireCamera).not.toHaveBeenCalled();
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(acquireCamera).not.toHaveBeenCalled();
    expect(harness.handlers.onCamera).not.toHaveBeenCalled();
    expect(captureDesktopFrame).toHaveBeenCalledTimes(1);
    expect(harness.handlers.onVideo.mock.calls.map((call) => call[0])).toEqual([
      { source: "desktop", state: "preparing" }, { source: "desktop", state: "on" },
    ]);
    const frames = () => harness.socket.messages.filter((message) => message.type === "video_frame");
    expect(frames()).toHaveLength(1);
    expect(Buffer.from(String(frames()[0]!.image), "base64")).toEqual(Buffer.from(desktopFrames[0]!));
    expect(harness.socket.messages).toContainEqual({ type: "video_gate", enabled: true });
    // Desktop pacing is 520 ms (still <=2 FPS and above the shared 500 ms floor): no extra captures or empty heartbeats.
    await vi.advanceTimersByTimeAsync(519);
    expect(frames()).toHaveLength(1);
    expect(captureDesktopFrame).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(frames()).toHaveLength(2);
    expect(captureDesktopFrame).toHaveBeenCalledTimes(2);
    expect(Buffer.from(String(frames()[1]!.image), "base64")).toEqual(Buffer.from(desktopFrames[1]!));
    await vi.advanceTimersByTimeAsync(520);
    expect(frames()).toHaveLength(3);
    expect(captureDesktopFrame).toHaveBeenCalledTimes(3);

    // Choosing Camera replaces Desktop on this same AV session: desktop pump stops, camera acquires and sends its own JPEG.
    harness.audio.setVideoSource?.("camera", true);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(acquireCamera).toHaveBeenCalledTimes(1);
    expect(harness.handlers.onVideo.mock.calls.slice(-2).map((call) => call[0])).toEqual([
      { source: "camera", state: "preparing" }, { source: "camera", state: "on" },
    ]);
    expect(harness.handlers.onCamera.mock.calls.map((call) => call[0])).toEqual(["starting", "on"]);
    const afterCamera = frames().length;
    expect(afterCamera).toBe(4);
    expect(Buffer.from(String(frames().at(-1)!.image), "base64")).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xc0, 0x01, 0x02, 0xff, 0xd9]));
    const desktopCallsAtCameraOn = captureDesktopFrame.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1_100);
    expect(captureDesktopFrame).toHaveBeenCalledTimes(desktopCallsAtCameraOn); // desktop source really stopped
    expect(frames().length).toBeGreaterThan(afterCamera); // camera continued at its own pace
    // Enabling the already-active camera again is idempotent (no second capture controller/permission prompt).
    harness.audio.setVideoSource?.("camera", true);
    expect(acquireCamera).toHaveBeenCalledTimes(1);

    // Camera off: its track stops, gate closes, no more camera or desktop frames; the AV socket stays open.
    harness.audio.setVideoSource?.("camera", false);
    expect(cameraFrames[0]!.stop).toHaveBeenCalledTimes(1);
    expect(harness.handlers.onVideo).toHaveBeenLastCalledWith({ source: "camera", state: "off" });
    expect(harness.socket.messages.at(-1)).toEqual({ type: "video_gate", enabled: false });
    const stoppedFrames = frames().length;
    await vi.advanceTimersByTimeAsync(1_400);
    expect(frames()).toHaveLength(stoppedFrames);
    expect(captureDesktopFrame).toHaveBeenCalledTimes(desktopCallsAtCameraOn);
    expect(harness.socket.close).not.toHaveBeenCalled();
    expect(harness.handlers.onEnded).not.toHaveBeenCalled();

    // Desktop can be chosen again on the same session; its fresh feed resumes and no camera is reopened.
    harness.audio.setVideoSource?.("desktop", true);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(harness.handlers.onVideo.mock.calls.slice(-2).map((call) => call[0])).toEqual([
      { source: "desktop", state: "preparing" }, { source: "desktop", state: "on" },
    ]);
    expect(captureDesktopFrame.mock.calls.length).toBeGreaterThan(desktopCallsAtCameraOn);
    expect(acquireCamera).toHaveBeenCalledTimes(1);
    expect(frames().length).toBeGreaterThan(stoppedFrames);

    // Hang-up/dispose stops the desktop pump: no further IPC capture or video frames.
    const beforeHangup = captureDesktopFrame.mock.calls.length;
    const framesBeforeHangup = frames().length;
    harness.audio.hangUp();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(captureDesktopFrame).toHaveBeenCalledTimes(beforeHangup);
    expect(frames()).toHaveLength(framesBeforeHangup);
    expect(cameraFrames[0]!.stop).toHaveBeenCalledTimes(1);
  });

  it("desktop permission denial or a missing bridge reports error, keeps audio live and sends no frames; a later retry can still succeed", async () => {
    let mode: "denied" | "ok" | "skipped" = "denied";
    const okFrame = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x55, 0x31, 0x32, 0xff, 0xd9]);
    const captureDesktopFrame = vi.fn(async (): Promise<DesktopFrameResponse> => mode === "denied"
      ? { ok: false, code: "permission", reason: "屏幕录制权限被拒绝或未授权，无法共享桌面画面。" }
      : mode === "skipped" ? { ok: true, skipped: true, code: "rate-limited" } : { ok: true, mime: "image/jpeg", image: okFrame });
    const harness = await startHarness({ captureDesktopFrame, targetVideo: "desktop" });
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(harness.handlers.onVideo).toHaveBeenLastCalledWith({ source: "desktop", state: "error", detail: "屏幕录制权限被拒绝或未授权，无法共享桌面画面。" });
    expect(harness.handlers.onCamera).not.toHaveBeenCalled();
    expect(harness.socket.messages.some((message) => message.type === "video_frame")).toBe(false);
    expect(harness.socket.messages).toContainEqual({ type: "video_gate", enabled: false });
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1); // microphone still captured
    expect(harness.handlers.onEnded).not.toHaveBeenCalled();
    expect(harness.socket.close).not.toHaveBeenCalled();
    // A denied attempt is not active; retrying explicitly asks main again (the OS prompt/result may have changed).
    harness.audio.setVideoSource?.("desktop", true);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(captureDesktopFrame).toHaveBeenCalledTimes(2);
    expect(harness.handlers.onVideo).toHaveBeenLastCalledWith({ source: "desktop", state: "error", detail: "屏幕录制权限被拒绝或未授权，无法共享桌面画面。" });

    mode = "ok";
    harness.audio.setVideoSource?.("desktop", true);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(harness.handlers.onVideo.mock.calls.slice(-2).map((call) => call[0])).toEqual([
      { source: "desktop", state: "preparing" }, { source: "desktop", state: "on" },
    ]);
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(1);
    harness.audio.hangUp();
    // A browser page without the Electron frame bridge fails clearly and never pretends to share the screen.
    const noBridge = await startHarness({ targetVideo: "desktop" });
    noBridge.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(noBridge.handlers.onVideo).toHaveBeenLastCalledWith({ source: "desktop", state: "error", detail: "桌面画面共享仅支持 MengBot 桌面客户端，已保持纯语音通话。" });
    expect(noBridge.socket.messages.some((message) => message.type === "video_frame")).toBe(false);
    expect(noBridge.handlers.onEnded).not.toHaveBeenCalled();
    noBridge.audio.hangUp();
  });

  it("desktop frames over the allowed budget, truncated or skipped are never sent; the shared pump remains paced and silent", async () => {
    const truncated = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
    const oversize = new Uint8Array(DOUBAO_AV_JPEG_BUDGET_BYTES + 1); oversize[0] = 0xff; oversize[1] = 0xd8; oversize[oversize.length - 2] = 0xff; oversize[oversize.length - 1] = 0xd9;
    let reply: DesktopFrameResponse = { ok: true, image: oversize };
    const captureDesktopFrame = vi.fn(async () => reply);
    const harness = await startHarness({ captureDesktopFrame, targetVideo: "desktop" });
    harness.socket.deliver({ kind: "ready", provider: "MengBot 聚合 · SeedRealtime", inputRate: 16_000, outputRate: 24_000, video: true });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(harness.handlers.onVideo).toHaveBeenLastCalledWith({ source: "desktop", state: "on" });
    expect(harness.socket.messages.some((message) => message.type === "video_frame")).toBe(false);
    reply = { ok: true, image: truncated };
    await vi.advanceTimersByTimeAsync(520);
    expect(harness.socket.messages.some((message) => message.type === "video_frame")).toBe(false);
    reply = { ok: true, skipped: true, code: "rate-limited" };
    await vi.advanceTimersByTimeAsync(520);
    expect(harness.socket.messages.some((message) => message.type === "video_frame")).toBe(false);
    expect(captureDesktopFrame).toHaveBeenCalledTimes(3);
    expect(captureDesktopFrame.mock.calls.length).toBeLessThanOrEqual(3);
    // A good frame afterwards is delivered once and only once.
    const good = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x77, 0x31, 0x32, 0xff, 0xd9]);
    reply = { ok: true, image: good };
    await vi.advanceTimersByTimeAsync(520);
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(1);
    // The next paced tick is another 520 ms away: never more than one frame per interval, no catch-up burst.
    await vi.advanceTimersByTimeAsync(519);
    expect(harness.socket.messages.filter((message) => message.type === "video_frame")).toHaveLength(1);
    expect(Buffer.from(String(harness.socket.messages.find((message) => message.type === "video_frame")!.image), "base64")).toEqual(Buffer.from(good));
    harness.audio.hangUp();
  });

  it("drops queued, partial and muted microphone audio, then resumes with only fresh frames", async () => {
    const harness = await startHarness();
    const { audio, socket, capture } = harness;
    await harness.connectMicrophone();

    capture.emit(tone(4800, 330, 0.5)); // 1600 resampled samples = 5 full 20 ms frames waiting in the pacer
    expect(socket.binaries.length).toBe(0);
    audio.mute(true);
    audio.mute(true);
    vi.advanceTimersByTime(100);
    expect(socket.binaries.length).toBe(0);

    capture.emit(tone(4800, 660, 0.9));
    vi.advanceTimersByTime(100);
    expect(socket.binaries.length).toBe(0);

    audio.mute(false);
    vi.advanceTimersByTime(20); // the previously full queue must not leak after unmuting
    expect(socket.binaries.length).toBe(0);
    capture.emit(new Float32Array(4800).fill(0.25));
    expect(socket.binaries.length).toBe(0);
    vi.advanceTimersByTime(20);
    expect(socket.binaries.length).toBe(1);
    expect(socket.binaries[0]!.byteLength).toBe(640);
    expect(decodeLittleEndian(socket.binaries[0]!)).toEqual(new Array(320).fill(Math.round(0.25 * 0x7fff)));
    vi.advanceTimersByTime(80); // four more ticks deliver the remaining fresh frames
    expect(socket.binaries.length).toBe(5);
    expect(socket.binaries.every(buffer => buffer.byteLength === 640)).toBe(true);
    vi.advanceTimersByTime(100);
    expect(socket.binaries.length).toBe(5);
    expect(harness.capture.processor.onaudioprocess).not.toBeNull();
    audio.hangUp();
  });

  it("hangs up idempotently: one close request, all resources released once, no later frames or callbacks", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, tracks, handlers } = harness;
    await harness.connectMicrophone();
    capture.emit(tone(4800));
    socket.deliverBinary(Int16Array.from([100, -100]));
    const downlink = player.bufferSources[0]!;

    audio.hangUp();
    audio.hangUp();
    expect(socket.messages).toEqual([{ type: "close" }]);
    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledWith(1000, "hung up");
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(capture.processor.onaudioprocess).toBeNull();
    expect(capture.processor.disconnect).toHaveBeenCalledTimes(1);
    expect(capture.sourceNode.disconnect).toHaveBeenCalledTimes(1);
    expect(capture.sink.disconnect).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(downlink.stop).toHaveBeenCalledTimes(1);
    expect(player.gainNodes[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(player.compressors[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).not.toHaveBeenCalled();
  });

  it("reports a provider end once, releases audio, and ignores the following close", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, tracks, handlers } = harness;
    await harness.connectMicrophone();
    capture.emit(tone(4800));
    socket.deliverBinary(Int16Array.from([100, -100])); // two samples heard = four bytes

    socket.deliver({ kind: "ended", reason: "provider hung up" });
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledWith("provider hung up — recording the microphone (sent 0 · heard 4 bytes)");
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(1);
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    socket.onclose?.();
    socket.onerror?.();
    socket.deliver({ kind: "ended", reason: "again" });
    socket.deliver({ kind: "transcript", role: "assistant", text: "late" });
    audio.hangUp();
    audio.mute(true);
    vi.advanceTimersByTime(1000);
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onCaption).not.toHaveBeenCalled();
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(socket.close).not.toHaveBeenCalled();
  });

  it("turns a socket error into one ended notice and releases the call", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, tracks, handlers } = harness;
    await harness.connectMicrophone();

    socket.onerror?.();
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledWith("The call's audio connection failed — recording the microphone (sent 0 · heard 0 bytes)");
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledWith();
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    socket.onclose?.();
    socket.onerror?.();
    audio.hangUp();
    vi.advanceTimersByTime(1000);
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.messages).toEqual([]);
  });

  it("ends once and closes the player when the microphone is denied", async () => {
    const harness = await startHarness({ micMode: "reject" });
    const { audio, socket, player, capture, handlers } = harness;
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    await flushMicrotasks();

    expect(handlers.onReady).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledWith("NotAllowedError: microphone denied");
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(harness.audioContext).toHaveBeenCalledTimes(1);
    expect(capture.resume).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledWith(1000, "microphone unavailable");
    expect(socket.messages).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    socket.onclose?.();
    audio.hangUp();
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
  });

  it("stops a microphone that resolves after the user already hung up", async () => {
    const harness = await startHarness({ micMode: "pending" });
    const { audio, socket, player, capture, tracks, handlers } = harness;
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    await flushMicrotasks();
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);
    expect(harness.audioContext).toHaveBeenCalledTimes(1);

    audio.hangUp();
    expect(socket.messages).toEqual([{ type: "close" }]);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.context.createMediaStreamSource).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    harness.resolvePending(harness.stream);
    await flushMicrotasks();
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(capture.context.createMediaStreamSource).not.toHaveBeenCalled();
    expect(capture.resume).not.toHaveBeenCalled();
    expect(harness.audioContext).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("inserts one shared +8 dB gain and soft limiter in the playback path without altering samples or acks", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, handlers } = harness;
    await harness.connectMicrophone();
    const first = Int16Array.from([0, 16_384, -16_384, 32_767, -32_768]);
    socket.deliverBinary(first);

    expect(player.gainNodes.length).toBe(1);
    expect(player.compressors.length).toBe(1);
    const leveling = player.gainNodes[0]!;
    const limiter = player.compressors[0]!;
    expect(leveling.gain.value).toBeCloseTo(2.5118864315, 8);
    expect(limiter.threshold.value).toBe(-8);
    expect(limiter.knee.value).toBe(6);
    expect(limiter.ratio.value).toBe(20);
    expect(limiter.attack.value).toBeCloseTo(0.003, 8);
    expect(limiter.release.value).toBeCloseTo(0.15, 8);
    const nodeName = (node: unknown) => node === player.bufferSources[0] ? "source" : node === leveling ? "leveling" : node === limiter ? "limiter" : node === player.destination ? "destination" : "other";
    expect(player.edges.map(edge => ({ from: nodeName(edge.from), to: nodeName(edge.to), kind: edge.kind }))).toEqual([
      { from: "leveling", to: "limiter", kind: "leveling-gain" },
      { from: "limiter", to: "destination", kind: "compressor" },
      { from: "source", to: "leveling", kind: "buffer-source" }, // graph is built before the first chunk is attached
    ]);
    expect(player.buffers.length).toBe(1);
    expect(player.buffers[0]!.sampleRate).toBe(24_000);
    expect(player.buffers[0]!.numberOfChannels).toBe(1);
    expect(Array.from(player.buffers[0]!.data)).toEqual(Array.from(toFloat32(first)));
    expect(player.bufferSources[0]!.startedAt).toBeCloseTo(0.02, 8);
    // The microphone-side zero gain is a separate sink and leaves playback leveling untouched.
    expect(capture.sink.gain.value).toBe(0);
    expect(leveling.gain.value).not.toBe(0);

    const second = Int16Array.from([8192, -8192]);
    socket.deliverBinary(second);
    expect(player.gainNodes.length).toBe(1); // reused, not rebuilt per provider chunk
    expect(player.compressors.length).toBe(1);
    expect(player.bufferSources.length).toBe(2);
    expect(player.bufferSources[1]!.connect).toHaveBeenCalledWith(leveling);
    expect(player.buffers[1]!.sampleRate).toBe(24_000);
    expect(Array.from(player.buffers[1]!.data)).toEqual(Array.from(toFloat32(second)));
    const firstEnd = 0.02 + first.length / 24_000;
    expect(player.bufferSources[1]!.startedAt).toBeCloseTo(firstEnd, 8);

    player.bufferSources[0]!.onended?.();
    expect(socket.messages).toEqual([{ type: "ack" }]);
    audio.interrupt();
    // No context was provided (legacy provider): the local interrupt reports measured progress without inventing ids.
    expect(socket.messages).toEqual([{ type: "ack" }, { type: "interrupt", playedMs: 0 }, { type: "cancel_task" }]);
    expect(player.bufferSources[1]!.stop).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(0); // already finished and acknowledged
    expect(handlers.onInterrupted).not.toHaveBeenCalled(); // a local barge-in is sent to the provider, not reported back as a provider event
    socket.deliver({ kind: "interrupted" });
    expect(handlers.onInterrupted).toHaveBeenCalledTimes(1);
    socket.deliver({ kind: "interrupted" }); // id-less legacy duplicates are idempotent too
    expect(handlers.onInterrupted).toHaveBeenCalledTimes(1);
    expect(socket.messages).toEqual([{ type: "ack" }, { type: "interrupt", playedMs: 0 }, { type: "cancel_task" }]);
    audio.hangUp();
  });

  it("passes explicit playback overrides through to the shared gain and compressor", async () => {
    const harness = await startHarness({ playback: { enabled: true, gainDb: 12, thresholdDb: -10, kneeDb: 3, ratio: 4, attackSeconds: 0.01, releaseSeconds: 0.2 } });
    await harness.connectMicrophone();
    harness.socket.deliverBinary(Int16Array.from([1000, -1000]));
    const { player } = harness;
    expect(player.gainNodes.length).toBe(1);
    expect(player.gainNodes[0]!.gain.value).toBeCloseTo(10 ** (12 / 20), 8);
    const limiter = player.compressors[0]!;
    expect(limiter.threshold.value).toBe(-10);
    expect(limiter.knee.value).toBe(3);
    expect(limiter.ratio.value).toBe(4);
    expect(limiter.attack.value).toBeCloseTo(0.01, 8);
    expect(limiter.release.value).toBeCloseTo(0.2, 8);
    harness.audio.hangUp();
  });

  it("keeps direct playback when enhancement is disabled or the compressor is unavailable", async () => {
    for (const options of [{ playback: { enabled: false } }, { withCompressor: false }]) {
      const harness = await startHarness(options);
      await harness.connectMicrophone();
      harness.socket.deliverBinary(Int16Array.from([1234, -2345]));
      const { player } = harness;
      expect(player.gainNodes.length).toBe(0); // never apply an ungated boost
      expect(player.compressors.length).toBe(0);
      expect(player.bufferSources.length).toBe(1);
      expect(player.edges).toEqual([{ from: player.bufferSources[0], to: player.destination, kind: "buffer-source" }]);
      expect(Array.from(player.buffers[0]!.data)).toEqual(Array.from(toFloat32(Int16Array.from([1234, -2345]))));
      harness.socket.deliverBinary(Int16Array.from([100]));
      expect(player.bufferSources[1]!.connect).toHaveBeenCalledWith(player.destination);
      harness.audio.hangUp();
    }
  });

  it("falls back to direct playback if wiring the limiter throws, without leaking a half-built graph", async () => {
    const harness = await startHarness({ failAtCompressor: true });
    await harness.connectMicrophone();
    harness.socket.deliverBinary(Int16Array.from([100, 200]));
    const { player, socket } = harness;
    expect(player.gainNodes.length).toBe(1);
    expect(player.compressors.length).toBe(1);
    expect(player.gainNodes[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(player.compressors[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[0]!.connect).toHaveBeenCalledWith(player.destination);
    socket.deliverBinary(Int16Array.from([300, 400]));
    expect(player.gainNodes.length).toBe(1); // the fallback is cached too
    expect(player.bufferSources[1]!.connect).toHaveBeenCalledWith(player.destination);
    expect(Array.from(player.buffers[1]!.data)).toEqual(Array.from(toFloat32(Int16Array.from([300, 400]))));
    harness.audio.hangUp();
  });

  it("plays one tiny local acknowledgment earcon when a task starts, never again for progress/heartbeat/terminal, without touching answer playback", async () => {
    const h = await startHarness({ feedback: { ackSound: true, ackSpeech: false, progress: true } });
    const marks: Array<{ stage: string; fields: Record<string, unknown> }> = [];
    h.handlers.onLatency.mockImplementation((mark: { stage: string; fields: Record<string, unknown> }) => { marks.push(mark); });
    await h.connectMicrophone();
    h.socket.deliver({ kind: "task", id: "op-1", seq: 1, phase: "running", stage: "thinking", step: "think", elapsedMs: 0, ack: true, canCancel: true });
    expect(h.handlers.onTask).toHaveBeenCalledWith(expect.objectContaining({ kind: "task", id: "op-1", phase: "running", stage: "thinking" }));
    expect(h.player.oscillators).toHaveLength(2);
    expect(h.player.oscillators.every((oscillator) => oscillator.type === "sine" && oscillator.start.mock.calls.length === 1 && oscillator.stop.mock.calls.length === 1)).toBe(true);
    expect(marks.filter((mark) => mark.stage === "ack.decision")).toEqual([expect.objectContaining({ fields: { sound: true, speech: false, enabled: true } })]);
    expect(marks.filter((mark) => mark.stage === "filler.play.first")).toEqual([expect.objectContaining({ fields: { sound: true, speech: false } })]);
    // Progress, a slow notice, a repeat of the same id and the terminal frame never replay the ack.
    h.socket.deliver({ kind: "task", id: "op-1", seq: 2, phase: "running", stage: "acting", step: "screen", elapsedMs: 50, ack: true, canCancel: true });
    h.socket.deliver({ kind: "task", id: "op-1", seq: 3, phase: "slow", stage: "acting", step: "screen", elapsedMs: 30000, heartbeat: true, canWait: true, canCancel: true });
    h.socket.deliver({ kind: "task", id: "op-1", seq: 4, phase: "completed", stage: "acting", step: "screen", elapsedMs: 500 });
    expect(h.player.oscillators).toHaveLength(2);
    expect(marks.filter((mark) => mark.stage === "ack.decision")).toHaveLength(1);
    expect(h.handlers.onTask).toHaveBeenCalledTimes(4);
    // The provider's answer is still ordinary streamed audio on its own player clock: the earcon occupies no reply slot.
    (h.player.context as unknown as { currentTime: number }).currentTime = 0;
    h.socket.deliverBinary(new Int16Array(2_400));
    expect(h.player.bufferSources).toHaveLength(1);
    expect(h.player.bufferSources[0]!.startedAt).toBeCloseTo(0.02, 8);
    // Manual interrupt stops the earcon and cancels waiting in the bridge as well as telling the provider to stop.
    h.audio.continueWaiting?.("op-1");
    h.audio.cancelTask?.("op-1");
    expect(h.socket.messages).toEqual([{ type: "task_wait", id: "op-1" }, { type: "cancel_task", id: "op-1" }]);
    h.audio.interrupt();
    expect(h.player.oscillators.every((oscillator) => oscillator.stop.mock.calls.length >= 2)).toBe(true);
    expect(h.socket.messages.slice(-2)).toEqual([{ type: "interrupt", playedMs: 0 }, { type: "cancel_task" }]);
  });

  it("supports opt-in local spoken acknowledgment, stops it on mute, and is completely silent when both ack switches are off", async () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    class FakeUtterance { text: string; lang = ""; rate = 1; volume = 1; constructor(text: string) { this.text = text; } }
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    try {
      const h = await startHarness({ feedback: { ackSound: false, ackSpeech: true, progress: true } });
      const marks: Array<{ stage: string; fields: Record<string, unknown> }> = [];
      h.handlers.onLatency.mockImplementation((mark: { stage: string; fields: Record<string, unknown> }) => { marks.push(mark); });
      await h.connectMicrophone();
      h.socket.deliver({ kind: "task", id: "op-7", seq: 1, phase: "running", stage: "thinking", step: "think", elapsedMs: 0, ack: true });
      expect(speak).toHaveBeenCalledTimes(1);
      expect(speak.mock.calls[0]![0]).toMatchObject({ text: "好，我来处理。", lang: "zh-CN" });
      expect(h.player.oscillators).toHaveLength(0);
      expect(marks.find((mark) => mark.stage === "filler.play.first")?.fields).toEqual({ sound: false, speech: true });
      h.audio.mute(true);
      expect(cancel).toHaveBeenCalledTimes(1);
      // Frames without ack:true or with a protocol-invalid shape never trigger feedback.
      h.audio.mute(false);
      h.socket.deliver({ kind: "task", id: "op-8", seq: 2, phase: "running", stage: "thinking", step: "think", elapsedMs: 0 });
      h.socket.deliver({ kind: "task", id: "op-9", phase: "running", stage: "bogus", step: "think", elapsedMs: 0, ack: true });
      expect(speak).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
    const quiet = await startHarness({ feedback: { ackSound: false, ackSpeech: false, progress: true } });
    const quietMarks: Array<{ stage: string; fields: Record<string, unknown> }> = [];
    quiet.handlers.onLatency.mockImplementation((mark: { stage: string; fields: Record<string, unknown> }) => { quietMarks.push(mark); });
    await quiet.connectMicrophone();
    quiet.socket.deliver({ kind: "task", id: "op-q", seq: 1, phase: "running", stage: "acting", step: "screen", elapsedMs: 0, ack: true });
    expect(quiet.player.oscillators).toHaveLength(0);
    expect(quietMarks.filter((mark) => mark.stage === "ack.decision")).toEqual([expect.objectContaining({ fields: { sound: false, speech: false, enabled: false } })]);
    expect(quietMarks.some((mark) => mark.stage === "filler.play.first")).toBe(false);
    expect(quiet.handlers.onTask).toHaveBeenCalledTimes(1);
  });

  it("marks when a reply first speaks and when its first chunk starts playing, carrying only stage names and numbers", async () => {
    const h = await startHarness();
    const marks: Array<{ stage: string; since: Record<string, number>; fields: Record<string, unknown> }> = [];
    h.handlers.onLatency.mockImplementation((mark: (typeof marks)[number]) => { marks.push(mark); });
    // A running player advances its clock with the fake timers; a suspended one would not sound yet.
    (h.player.context as unknown as { state: string }).state = "running";
    await h.connectMicrophone();
    vi.advanceTimersByTime(40);
    h.socket.deliver({ kind: "transcript", role: "user", text: "draw a cat", final: false });
    vi.advanceTimersByTime(80);
    h.socket.deliver({ kind: "transcript", role: "user", text: "draw a cat", final: true, transcriptKind: "done" });
    vi.advanceTimersByTime(120);
    expect(marks.map((mark) => mark.stage)).toEqual(["call.ready", "asr.user_partial_first", "asr.user_final"]);
    expect(marks[2]!.since).toMatchObject({ "asr.user_partial_first": 80, "call.ready": 120 });
    expect(marks[2]!.fields).toEqual({ chars: 10 });
    // 2400 samples of 16-bit PCM: the first chunk of the reply is scheduled 20 ms out, not played yet.
    h.socket.deliverBinary(new Int16Array(2_400));
    expect(marks.map((mark) => mark.stage)).toEqual(["call.ready", "asr.user_partial_first", "asr.user_final", "tts.first_audio_received"]);
    expect(marks[3]).toMatchObject({ since: { "asr.user_final": 120, "call.ready": 240 }, fields: { bytes: 4_800, sampleRate: 24_000, queuedMs: 20 } });
    vi.advanceTimersByTime(19);
    expect(marks.some((mark) => mark.stage === "tts.first_audio_played")).toBe(false);
    vi.advanceTimersByTime(1);
    const played = marks.find((mark) => mark.stage === "tts.first_audio_played");
    expect(played).toBeDefined();
    expect(played!.since).toMatchObject({ "tts.first_audio_received": 20 });
    expect(played!.fields).toEqual({ queueMs: 20 });
    // Later chunks of the same reply are streaming playback, not another first chunk.
    h.socket.deliverBinary(new Int16Array(2_400));
    vi.advanceTimersByTime(200);
    expect(marks.filter((mark) => mark.stage === "tts.first_audio_received")).toHaveLength(1);
    expect(marks.filter((mark) => mark.stage === "tts.first_audio_played")).toHaveLength(1);
    expect(JSON.stringify(marks)).not.toContain("cat");
  });

  it("binds each audio.context to the very next binary and acknowledges only natural completions with the original context", async () => {
    const harness = await startHarness();
    const { audio, socket, player, handlers } = harness;
    await harness.connectMicrophone();
    const firstContext = { runId: "run-1", turnId: "turn-1", chunkId: "chunk-1" };
    const secondContext = { runId: "run-1", turnId: "turn-1", chunkId: "chunk-2" };

    socket.deliver({ kind: "audio.context", context: firstContext });
    socket.deliverBinary(new Int16Array(24_000)); // 1 s at 24 kHz
    expect(player.bufferSources.length).toBe(1);
    // One context names one frame: a bare follow-up cannot reuse it or become another receipt-less chunk.
    socket.deliverBinary(new Int16Array(240));
    expect(player.bufferSources.length).toBe(1);

    socket.deliver({ kind: "audio.context", context: secondContext });
    socket.deliverBinary(new Int16Array(12_000)); // 0.5 s
    socket.deliverBinary(new Int16Array(120)); // orphan: the pending context is already consumed
    expect(player.bufferSources.length).toBe(2);
    expect(socket.messages).toEqual([]); // queued audio is not acknowledged

    const first = player.bufferSources[0]!;
    const second = player.bufferSources[1]!;
    first.onended?.();
    first.onended?.(); // a provider/fake may deliver the event twice
    expect(socket.messages).toEqual([{ type: "ack", context: firstContext }]);
    second.onended?.();
    second.onended?.();
    expect(socket.messages).toEqual([
      { type: "ack", context: firstContext },
      { type: "ack", context: secondContext },
    ]);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(socket.messages.some((message) => message.type === "ack" && message.context === undefined)).toBe(false);
    audio.hangUp();
  });

  it("stops on vendor interrupted, fills the chunk id from the playing node, reports real playedMs once and drops stale audio", async () => {
    const harness = await startHarness();
    const { audio, socket, player, handlers } = harness;
    await harness.connectMicrophone();
    const firstContext = { runId: "run-1", turnId: "turn-1", chunkId: "chunk-1" };
    const secondContext = { runId: "run-1", turnId: "turn-1", chunkId: "chunk-2" };
    const nextContext = { runId: "run-2", turnId: "turn-2", chunkId: "chunk-3" };
    socket.deliver({ kind: "audio.context", context: firstContext });
    socket.deliverBinary(new Int16Array(24_000)); // scheduled at 0.02 s, lasts 1 s
    socket.deliver({ kind: "audio.context", context: secondContext });
    socket.deliverBinary(new Int16Array(24_000)); // queued from 1.02 s, not heard yet
    (player.context as unknown as { currentTime: number }).currentTime = 0.42;

    // MOSS response.audio.stop names only run/turn; the page supplies the actual chunk and heard progress.
    socket.deliver({ kind: "interrupted", reason: "stop", context: { runId: "run-1", turnId: "turn-1" } });
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[1]!.stop).toHaveBeenCalledTimes(1);
    expect(socket.messages).toEqual([
      { type: "interrupt-ack", context: firstContext, playedMs: 400 },
    ]);
    expect(handlers.onInterrupted).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(harness.tracks.every((track) => track.stop.mock.calls.length === 0)).toBe(true);
    expect(player.close).not.toHaveBeenCalled();
    expect(socket.close).not.toHaveBeenCalled();

    // Browsers may still deliver onended for a stopped source: that is never an ack.
    player.bufferSources[0]!.onended?.();
    player.bufferSources[1]!.onended?.();
    expect(socket.messages).toHaveLength(1);
    // A repeated vendor event is idempotent: no second stop/ack.
    socket.deliver({ kind: "interrupted", reason: "interrupted", context: firstContext });
    socket.deliver({ kind: "interrupted", reason: "stop", context: { runId: "run-1", turnId: "turn-1" } });
    expect(socket.messages).toHaveLength(1);
    expect(handlers.onInterrupted).toHaveBeenCalledTimes(1);

    // Old reply audio arriving late is ignored whether bare or still paired with a suppressed context.
    socket.deliverBinary(new Int16Array(480));
    socket.deliver({ kind: "audio.context", context: secondContext });
    socket.deliverBinary(new Int16Array(480));
    expect(player.bufferSources.length).toBe(2);
    expect(player.buffers.length).toBe(2);

    // The next reply plays normally; a duplicate stop for the old reply must not silence it.
    socket.deliver({ kind: "audio.context", context: nextContext });
    socket.deliverBinary(new Int16Array(12_000));
    expect(player.bufferSources.length).toBe(3);
    socket.deliver({ kind: "interrupted", context: firstContext });
    expect(player.bufferSources[2]!.stop).not.toHaveBeenCalled();
    expect(socket.messages).toHaveLength(1);
    player.bufferSources[2]!.onended?.();
    expect(socket.messages).toEqual([
      { type: "interrupt-ack", context: firstContext, playedMs: 400 },
      { type: "ack", context: nextContext },
    ]);
    expect(handlers.onInterrupted).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    audio.hangUp();
  });

  it("answers a vendor stop after natural playback with the recorded chunk and its full heard duration", async () => {
    const harness = await startHarness();
    const { audio, socket, player, handlers } = harness;
    await harness.connectMicrophone();
    const context = { runId: "run-9", turnId: "turn-9", chunkId: "chunk-9" };
    socket.deliver({ kind: "audio.context", context });
    socket.deliverBinary(new Int16Array(24_000)); // 1 s
    player.bufferSources[0]!.onended?.();
    expect(socket.messages).toEqual([{ type: "ack", context }]);

    socket.deliver({ kind: "interrupted", reason: "interrupted", context: { runId: "run-9", turnId: "turn-9" } });
    expect(player.bufferSources[0]!.stop).not.toHaveBeenCalled();
    expect(socket.messages).toEqual([
      { type: "ack", context },
      { type: "interrupt-ack", context, playedMs: 1000 },
    ]);
    expect(handlers.onInterrupted).toHaveBeenCalledTimes(1);
    socket.deliver({ kind: "interrupted", context });
    expect(socket.messages).toHaveLength(2);
    audio.hangUp();
  });

  it("barges in on a partial user transcript immediately, keeps the microphone/call alive and ignores non-keywords or assistant text", async () => {
    const harness = await startHarness();
    const { audio, socket, player, handlers, capture } = harness;
    await harness.connectMicrophone();
    const oldContext = { runId: "run-1", turnId: "turn-1", chunkId: "chunk-1" };
    const nextContext = { runId: "run-2", turnId: "turn-2", chunkId: "chunk-2" };
    socket.deliver({ kind: "audio.context", context: oldContext });
    socket.deliverBinary(new Int16Array(24_000)); // scheduled at 0.02 s, lasts 1 s
    (player.context as unknown as { currentTime: number }).currentTime = 0.52;

    socket.deliver({ kind: "transcript", role: "user", text: "先打断，" });
    expect(handlers.onCaption).toHaveBeenLastCalledWith("user", "先打断，");
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(1);
    expect(socket.messages).toEqual([{ type: "interrupt", playedMs: 500, context: oldContext }, { type: "cancel_task" }]);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(handlers.onInterrupted).not.toHaveBeenCalled(); // a local keyword is not reported back as a provider event
    expect(player.close).not.toHaveBeenCalled();
    expect(capture.close).not.toHaveBeenCalled();
    expect(harness.tracks.every((track) => track.stop.mock.calls.length === 0)).toBe(true);
    expect(socket.close).not.toHaveBeenCalled();

    // A late browser onended for the stopped node neither acks nor ends the call.
    player.bufferSources[0]!.onended?.();
    expect(socket.messages).toHaveLength(2);
    // Late audio for the old reply is not queued again, with or without its old context.
    socket.deliver({ kind: "audio.context", context: oldContext });
    socket.deliverBinary(new Int16Array(480));
    socket.deliverBinary(new Int16Array(480));
    expect(player.bufferSources.length).toBe(1);

    // The microphone keeps sending fresh frames after the local barge-in.
    const beforeUplink = socket.binaries.length;
    capture.emit(tone(4800));
    vi.advanceTimersByTime(20);
    expect(socket.binaries.length).toBe(beforeUplink + 1);

    // Words that merely contain “停” but are not an interruption request, and any assistant words, do nothing.
    for (const text of ["停车", "停止", "停下脚步", "先停车", "我正在停车"]) {
      socket.deliver({ kind: "transcript", role: "user", text });
    }
    expect(socket.messages).toHaveLength(2);

    socket.deliver({ kind: "audio.context", context: nextContext });
    socket.deliverBinary(new Int16Array(12_000));
    expect(player.bufferSources.length).toBe(2);
    expect(player.bufferSources[1]!.stop).not.toHaveBeenCalled();
    // Assistant subtitles quoting a phrase never trigger local barge-in.
    socket.deliver({ kind: "transcript", role: "assistant", text: "先打断" });
    expect(player.bufferSources[1]!.stop).not.toHaveBeenCalled();
    expect(socket.messages).toHaveLength(2);
    // A later user utterance continues to be recognized and captioned without ending the call.
    socket.deliver({ kind: "transcript", role: "user", text: "帮我查一下天气" });
    expect(handlers.onCaption).toHaveBeenLastCalledWith("user", "帮我查一下天气");
    expect(socket.messages).toHaveLength(2);
    player.bufferSources[1]!.onended?.();
    expect(socket.messages).toEqual([
      { type: "interrupt", playedMs: 500, context: oldContext },
      { type: "cancel_task" },
      { type: "ack", context: nextContext },
    ]);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    audio.hangUp();
  });

  it("keeps the call, microphone and player alive across reconnect, repeated ready, failure and warnings; manual hang-up still closes", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, handlers, tracks } = harness;
    await harness.connectMicrophone();
    expect(harness.audioContext).toHaveBeenCalledTimes(2);
    const afterReconnect = { runId: "run-2", turnId: "turn-2", chunkId: "chunk-2" };
    const afterFailed = { runId: "run-3", turnId: "turn-3", chunkId: "chunk-3" };

    socket.deliver({ kind: "status", state: "reconnecting", reason: "upstream dropped", attempt: 1, maxAttempts: 5 });
    socket.deliver({ kind: "reconnecting", attempt: 1, maxAttempts: 5, delayMs: 500, reason: "upstream dropped" });
    expect(handlers.onStatus).toHaveBeenCalledTimes(1);
    expect(handlers.onStatus).toHaveBeenLastCalledWith({ state: "reconnecting", reason: "upstream dropped", attempt: 1, maxAttempts: 5 });
    socket.deliver({ kind: "status", state: "reconnecting", reason: "upstream dropped", attempt: 2, maxAttempts: 5 });
    expect(handlers.onStatus).toHaveBeenCalledTimes(2);
    expect(handlers.onStatus).toHaveBeenLastCalledWith({ state: "reconnecting", reason: "upstream dropped", attempt: 2, maxAttempts: 5 });

    // Upstream is gone but the local call is not: microphone frames keep flowing (the bridge drops them if it must).
    capture.emit(tone(4800));
    vi.advanceTimersByTime(20);
    expect(socket.binaries.length).toBe(1);
    for (const gone of [socket, player, capture]) expect(gone.close).not.toHaveBeenCalled();
    expect(tracks.every((track) => track.stop.mock.calls.length === 0)).toBe(true);
    expect(handlers.onEnded).not.toHaveBeenCalled();

    socket.deliver({ kind: "status", state: "reconnected" });
    expect(handlers.onStatus).toHaveBeenLastCalledWith({ state: "reconnected" });
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 24_000, outputRate: 24_000 });
    await flushMicrotasks();
    expect(handlers.onReady).toHaveBeenLastCalledWith({ provider: "MOSS-Live", inputRate: 16_000, outputRate: 24_000 });
    expect(harness.audioContext).toHaveBeenCalledTimes(2); // no second AudioContext, no retuned encoder
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);
    expect(tracks.every((track) => track.stop.mock.calls.length === 0)).toBe(true);
    expect(handlers.onEnded).not.toHaveBeenCalled();

    socket.deliver({ kind: "audio.context", context: afterReconnect });
    socket.deliverBinary(new Int16Array(12_000));
    player.bufferSources[0]!.onended?.();
    expect(socket.messages).toEqual([{ type: "ack", context: afterReconnect }]);

    // Exhausted retries are a visible non-terminal state: no close, no hang-up, no resource release.
    socket.deliver({ kind: "status", state: "failed", reason: "upstream unavailable" });
    socket.deliver({ kind: "warning", code: "reconnect_exhausted", reason: "upstream unavailable" });
    expect(handlers.onStatus).toHaveBeenLastCalledWith({ state: "failed", reason: "upstream unavailable" });
    expect(handlers.onWarning).toHaveBeenLastCalledWith({ code: "reconnect_exhausted", reason: "upstream unavailable" });
    for (const code of ["provider_error", "session_update_error", "voice_change_error", "session_closing"]) {
      socket.deliver({ kind: "warning", code, reason: "still recoverable", providerCode: "E-1" });
    }
    expect(handlers.onWarning).toHaveBeenLastCalledWith({ code: "session_closing", reason: "still recoverable", providerCode: "E-1" });
    expect(socket.messages.some((message) => message.type === "close")).toBe(false);
    for (const alive of [socket, player, capture]) expect(alive.close).not.toHaveBeenCalled();
    expect(tracks.every((track) => track.stop.mock.calls.length === 0)).toBe(true);
    expect(handlers.onEnded).not.toHaveBeenCalled();

    // Audio and uplink still work after the exhausted state; only the person decides when to leave.
    socket.deliver({ kind: "audio.context", context: afterFailed });
    socket.deliverBinary(new Int16Array(12_000));
    expect(player.bufferSources.length).toBe(2);
    capture.emit(tone(4800));
    vi.advanceTimersByTime(20);
    expect(socket.binaries.length).toBe(2);
    player.bufferSources[1]!.onended?.();
    expect(socket.messages).toEqual([
      { type: "ack", context: afterReconnect },
      { type: "ack", context: afterFailed },
    ]);

    // One more chunk is still sounding when the person hangs up: shutdown force-stops it without a receipt.
    const lastContext = { runId: "run-3", turnId: "turn-3", chunkId: "chunk-4" };
    socket.deliver({ kind: "audio.context", context: lastContext });
    socket.deliverBinary(new Int16Array(12_000));
    expect(player.bufferSources.length).toBe(3);
    audio.hangUp();
    expect(socket.messages[socket.messages.length - 1]).toEqual({ type: "close" });
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledWith(1000, "hung up");
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[2]!.stop).toHaveBeenCalledTimes(1);
    expect(player.bufferSources[1]!.stop).not.toHaveBeenCalled(); // it finished naturally before the hang-up
    player.bufferSources[2]!.onended?.(); // resource was force-stopped: its late onended cannot ack
    expect(socket.messages).toHaveLength(3);
    expect(handlers.onEnded).not.toHaveBeenCalled();
  });

  it("takes the normal user hang-up path exactly once for an explicit final done user transcript", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, tracks, handlers } = harness;
    await harness.connectMicrophone();
    const context = { runId: "run-1", turnId: "turn-1", chunkId: "chunk-1" };
    socket.deliver({ kind: "audio.context", context });
    socket.deliverBinary(new Int16Array(24_000)); // still sounding when the user says goodbye

    // Partial updates of the same words never hang up, never become a barge-in and keep the reply playing.
    socket.deliver({ kind: "transcript", role: "user", text: "结束通话" });
    socket.deliver({ kind: "transcript", role: "user", text: "结束通话", final: false, transcriptKind: "updated" });
    expect(handlers.onCaption).toHaveBeenLastCalledWith("user", "结束通话", { final: false, kind: "updated" });
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(player.bufferSources[0]!.stop).not.toHaveBeenCalled();
    expect(socket.messages).toEqual([]);
    expect(socket.close).not.toHaveBeenCalled();

    socket.deliver({ kind: "transcript", role: "user", text: " 结束通话！ ", final: true, transcriptKind: "done" });
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledWith("user hung up", { userInitiated: true });
    expect(socket.messages).toEqual([{ type: "close" }]); // no interrupt / interrupt-ack for a hang-up command
    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledWith(1000, "hung up");
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(1);
    expect(player.close).toHaveBeenCalledTimes(1);
    expect(capture.close).toHaveBeenCalledTimes(1);
    expect(capture.processor.onaudioprocess).toBeNull();
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(handlers.onInterrupted).not.toHaveBeenCalled();

    // Late callbacks and repeated done frames are idempotent: no second close, ack, caption or ended event.
    player.bufferSources[0]!.onended?.();
    socket.deliver({ kind: "transcript", role: "user", text: "结束通话", final: true, transcriptKind: "done" });
    socket.deliver({ kind: "audio.context", context });
    socket.deliverBinary(new Int16Array(480));
    socket.onclose?.();
    socket.onerror?.();
    audio.hangUp();
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onCaption).toHaveBeenCalledTimes(3);
    expect(socket.messages).toEqual([{ type: "close" }]);
    expect(socket.send).toHaveBeenCalledTimes(1);
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(player.bufferSources.length).toBe(1);
    expect(player.close).toHaveBeenCalledTimes(1);
  });

  it("ignores final-looking hang-up text unless it is a final done user transcript matching the whole sentence", async () => {
    const harness = await startHarness();
    const { audio, socket, player, capture, handlers } = harness;
    await harness.connectMicrophone();
    socket.deliver({ kind: "audio.context", context: { runId: "run-1", turnId: "turn-1", chunkId: "chunk-1" } });
    socket.deliverBinary(new Int16Array(12_000));

    // Even a final done user transcript containing a negation, question, reversed phrase or extra content is only speech.
    for (const text of ["不要结束", "别挂", "别挂断", "不用挂", "结束了吗？", "什么时候结束", "结束什么", "挂了吗", "挂什么", "不用聊了吗", "还没结束", "先别挂", "不要结束通话", "可以结束通话吗", "挂了吧？", "好的，结束通话，谢谢"]) {
      socket.deliver({ kind: "transcript", role: "user", text, final: true, transcriptKind: "done" });
    }
    // A positive phrase is ignored when it is not a final done user transcript.
    for (const frame of [
      { kind: "transcript", role: "user", text: "结束通话" },
      { kind: "transcript", role: "user", text: "结束通话", final: false, transcriptKind: "done" },
      { kind: "transcript", role: "user", text: "结束通话", final: "true", transcriptKind: "done" },
      { kind: "transcript", role: "user", text: "结束通话", final: 1, transcriptKind: "done" },
      { kind: "transcript", role: "user", text: "结束通话", final: true, transcriptKind: "updated" },
      { kind: "transcript", role: "user", text: "结束通话", final: true, transcriptKind: "revised" },
      { kind: "transcript", role: "assistant", text: "结束通话", final: true, transcriptKind: "done" },
      { kind: "transcript", role: "system", text: "结束通话", final: true },
    ]) {
      socket.deliver(frame);
    }
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(socket.close).not.toHaveBeenCalled();
    expect(socket.messages).toEqual([]);
    expect(player.close).not.toHaveBeenCalled();
    expect(capture.close).not.toHaveBeenCalled();
    for (const track of harness.tracks) expect(track.stop).not.toHaveBeenCalled();
    expect(player.bufferSources[0]!.stop).not.toHaveBeenCalled(); // no false barge-in either
    expect(harness.tracks.every((track) => track.stop.mock.calls.length === 0)).toBe(true);

    // A real final phrase still ends the call after all those ignored frames.
    socket.deliver({ kind: "transcript", role: "user", text: "挂了吧？", final: true, transcriptKind: "done" });
    expect(handlers.onEnded).not.toHaveBeenCalled();
    socket.deliver({ kind: "transcript", role: "user", text: "挂了吧。", final: true, transcriptKind: "done" });
    expect(handlers.onEnded).toHaveBeenCalledTimes(1);
    expect(handlers.onEnded).toHaveBeenCalledWith("user hung up", { userInitiated: true });
    expect(socket.messages).toEqual([{ type: "close" }]);
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(1);
    audio.hangUp();
  });

  it("still treats a final barge-in cue as only an interruption, never as a hang-up", async () => {
    const harness = await startHarness();
    const { audio, socket, player, handlers } = harness;
    await harness.connectMicrophone();
    const oldContext = { runId: "run-1", turnId: "turn-1", chunkId: "chunk-1" };
    const nextContext = { runId: "run-2", turnId: "turn-2", chunkId: "chunk-2" };
    socket.deliver({ kind: "audio.context", context: oldContext });
    socket.deliverBinary(new Int16Array(24_000));

    socket.deliver({ kind: "transcript", role: "user", text: "先打断！", final: true, transcriptKind: "done" });
    expect(handlers.onEnded).not.toHaveBeenCalled();
    expect(socket.close).not.toHaveBeenCalled();
    expect(socket.readyState).toBe(socket.OPEN);
    expect(player.close).not.toHaveBeenCalled();
    expect(player.bufferSources[0]!.stop).toHaveBeenCalledTimes(1);
    expect(socket.messages).toEqual([{ type: "interrupt", playedMs: 0, context: oldContext }, { type: "cancel_task" }]);

    // Local barge-in keeps the call and microphone alive, so the next reply is played normally.
    socket.deliver({ kind: "audio.context", context: nextContext });
    socket.deliverBinary(new Int16Array(12_000));
    expect(player.bufferSources.length).toBe(2);
    player.bufferSources[1]!.onended?.();
    expect(socket.messages).toEqual([
      { type: "interrupt", playedMs: 0, context: oldContext },
      { type: "cancel_task" },
      { type: "ack", context: nextContext },
    ]);
    expect(handlers.onEnded).not.toHaveBeenCalled();
    audio.hangUp();
  });

  it("gates low-level capture, opens on nearby speech, applies microphone gain before encoding and hard-limits clipping", async () => {
    const harness = await startHarness({ audioPreferences: { noiseSuppression: "standard", micGainPercent: 200, playbackVolumePercent: 100 } });
    const { audio, socket, capture } = harness;
    await harness.connectMicrophone();
    const floor = dbToLinearGain(-24);
    const frameOf = (samples: Float32Array) => {
      const before = socket.binaries.length;
      capture.emit(samples);
      vi.advanceTimersByTime(100); // 4800 samples at 48 kHz -> 1600 at 16 kHz -> five 20 ms frames
      expect(socket.binaries.length).toBe(before + 5);
      return decodeLittleEndian(socket.binaries[before + 4]!); // last frame: any soft onset has settled
    };
    const near = (decoded: number[], expected: number) => {
      expect(decoded.length).toBe(320);
      for (const sample of decoded) expect(Math.abs(sample - expected)).toBeLessThanOrEqual(1);
    };

    // -60 dBFS room noise: standard gate floor (-24 dB) then 2.0x microphone gain.
    const gated = frameOf(new Float32Array(4800).fill(0.001));
    const expectedGated = 0.001 * floor * 2 * 0x7fff;
    expect(expectedGated).toBeGreaterThan(3);
    near(gated, Math.round(expectedGated));
    expect(Math.max(...gated.map(Math.abs))).toBeLessThan(0.001 * 2 * 0x7fff * 0.1); // far quieter than ungated 2x

    // Nearby speech (-8 dBFS): the gate opens and 0.4 x 2.0x = 0.8 passes through linearly.
    capture.emit(new Float32Array(4800).fill(0.4)); // warm-up word lets the soft gate attack settle before measuring
    vi.advanceTimersByTime(100);
    near(frameOf(new Float32Array(4800).fill(0.4)), Math.round(0.4 * 2 * 0x7fff));
    // A hot microphone with 2.0x gain saturates at full scale instead of wrapping to a negative PCM value.
    const clipped = frameOf(new Float32Array(4800).fill(0.8));
    expect(Math.min(...clipped)).toBe(0x7fff);
    expect(Math.max(...clipped)).toBe(0x7fff);

    audio.hangUp();
  });

  it("follows stored local preferences by default and applies gain, gate and playback-volume slider changes to a running call without reopening audio", async () => {
    resetLiveAudioPreferences();
    cleanups.push(() => resetLiveAudioPreferences());
    const harness = await startHarness({ audioPreferences: null });
    const { audio, socket, capture, player } = harness;
    await harness.connectMicrophone();
    const floor = dbToLinearGain(-24);
    const basePlayback = dbToLinearGain(8);
    const emitLowAndReadLastFrame = () => {
      const before = socket.binaries.length;
      capture.emit(new Float32Array(4800).fill(0.001));
      vi.advanceTimersByTime(100);
      expect(socket.binaries.length).toBe(before + 5);
      return decodeLittleEndian(socket.binaries[before + 4]!);
    };
    const near = (decoded: number[], expected: number) => {
      for (const sample of decoded) expect(Math.abs(sample - expected)).toBeLessThanOrEqual(1);
    };

    // Fresh install: the stored default is the standard gate at 1.0x gain, so room noise is already attenuated.
    near(emitLowAndReadLastFrame(), Math.round(0.001 * floor * 0x7fff));

    // Sliders move during a call: 200% microphone gain takes effect on the very next captured block.
    setLiveAudioPreferences({ micGainPercent: 200, playbackVolumePercent: 50 });
    near(emitLowAndReadLastFrame(), Math.round(0.001 * floor * 2 * 0x7fff));

    // First downlink chunk builds the shared chain with the current 50% playback volume.
    socket.deliverBinary(Int16Array.from([100, -100]));
    expect(player.gainNodes.length).toBe(1);
    expect(player.gainNodes[0]!.gain.value).toBeCloseTo(basePlayback * 0.5, 8);
    const firstBuffer = player.buffers[0]!;

    // Moving volume to 150% only changes the existing gain node: same graph, same buffer sample rate and samples.
    setLiveAudioPreferences({ playbackVolumePercent: 150, noiseSuppression: "off" });
    expect(player.gainNodes.length).toBe(1);
    expect(player.gainNodes[0]!.gain.value).toBeCloseTo(basePlayback * 1.5, 8);
    expect(player.buffers[0]).toBe(firstBuffer);
    expect(player.buffers[0]!.sampleRate).toBe(24_000);
    expect(player.bufferSources.length).toBe(1);
    // With the gate switched off live, the same low-level hum passes through at 2.0x gain.
    near(emitLowAndReadLastFrame(), Math.round(0.001 * 2 * 0x7fff));

    // Back to the standard gate, half gain and muted playback.
    setLiveAudioPreferences({ noiseSuppression: "standard", micGainPercent: 50, playbackVolumePercent: 0 });
    expect(player.gainNodes[0]!.gain.value).toBe(0);
    near(emitLowAndReadLastFrame(), Math.round(0.001 * floor * 0.5 * 0x7fff));
    setLiveAudioPreferences({ playbackVolumePercent: 100 });
    expect(player.gainNodes[0]!.gain.value).toBeCloseTo(basePlayback, 8);

    // Nothing was reconstructed or retuned by any slider move.
    expect(harness.getUserMedia).toHaveBeenCalledTimes(1);
    expect(harness.audioContext).toHaveBeenCalledTimes(2);
    expect(player.close).not.toHaveBeenCalled();
    expect(capture.close).not.toHaveBeenCalled();
    expect(socket.close).not.toHaveBeenCalled();
    audio.hangUp();
  });
});

function socketFactoryUrl(factory: ReturnType<typeof vi.fn>): string {
  return String(factory.mock.calls[0]?.[0] ?? "");
}

import {
  DEFAULT_BARGE_IN_CONFIG, DEFAULT_HANG_UP_CONFIG, domesticBridgeUrl, isBargeInUtterance, isHangUpUtterance, normalizeUtterance, toFloat32, toPcm16,
} from "./live-domestic-call";

describe("PCM for a China-hosted call", () => {
  it("turns float samples into signed 16-bit bytes and back", () => {
    const pcm = toPcm16(new Float32Array([0, 0.5, -0.5, 1, -1]));
    expect(Array.from(pcm)).toEqual([0, Math.round(0.5 * 0x7fff), Math.round(-0.5 * 0x8000), 0x7fff, -0x8000]);
    const back = toFloat32(pcm);
    expect(back.length).toBe(5);
    expect(back[0]).toBe(0);
    expect(back[1]).toBeCloseTo(0.5, 3);
  });

  it("clamps rather than wrapping a loud sample", () => {
    expect(Array.from(toPcm16(new Float32Array([2, -2])))).toEqual([0x7fff, -0x8000]);
  });

  it("keeps an empty buffer empty", () => {
    expect(toPcm16(new Float32Array(0)).length).toBe(0);
    expect(toFloat32(new Int16Array(0)).length).toBe(0);
  });
});

describe("the bridge address", () => {
  it("points at the same origin's audio channel with the bot and chat", () => {
    const url = new URL(domesticBridgeUrl({ botId: "bot1", threadId: "t1" }, "/api/live/domestic"));
    expect(url.pathname).toBe("/api/live/domestic");
    expect(url.searchParams.get("botId")).toBe("bot1");
    expect(url.searchParams.get("threadId")).toBe("t1");
    expect(url.protocol).toBe("ws:");
  });
});

describe("spoken interruption cues", () => {
  it("normalizes punctuation, symbols, whitespace and case", () => {
    expect(normalizeUtterance(" 先 打 断！…")).toBe("先打断");
    expect(normalizeUtterance("Stop, please!")).toBe("stopplease");
    expect(normalizeUtterance("等等……")).toBe("等等");
    expect(normalizeUtterance("")).toBe("");
  });

  it("matches barge-in phrases in partial user speech, including short whole-utterance cues", () => {
    for (const text of ["先打断", "先打断，", "打断一下", "我想打断你", "先别说了", "别说了吧", "打住！", "停一下", "先停一下。", "暂停一下", "等一下", "等一下啊", "等等", "停", "停。", "先停", "暂停"]) {
      expect(isBargeInUtterance(text), text).toBe(true);
    }
    expect(isBargeInUtterance("先 打 断！")).toBe(true);
  });

  it("does not mistake ordinary words containing 停 for an interruption request", () => {
    for (const text of ["", "   ", "停车", "停止", "停下脚步", "先停车", "我正在停车", "他停了一下", "没有停"]) {
      expect(isBargeInUtterance(text), text).toBe(false);
    }
    expect(DEFAULT_BARGE_IN_CONFIG.wholeUtterance).toContain("停");
    expect(DEFAULT_BARGE_IN_CONFIG.phrases).not.toContain("停");
  });

  it("accepts configured phrases and whole-utterance cues", () => {
    const custom = { phrases: ["安静一下"], wholeUtterance: ["够了"] };
    expect(isBargeInUtterance("你先安静一下", custom)).toBe(true);
    expect(isBargeInUtterance("够了！", custom)).toBe(true);
    expect(isBargeInUtterance("够了啊", custom)).toBe(false);
    expect(isBargeInUtterance("先打断", custom)).toBe(false);
  });
});

describe("explicit spoken hang-up cues", () => {
  it("matches only a whole affirmative final sentence from the six conservative phrases", () => {
    for (const text of ["结束通话", "结束吧", "挂断", "挂了吧", "不用聊了", "挂了"]) {
      expect(isHangUpUtterance(text), text).toBe(true);
    }
    for (const text of ["  结束通话。 ", "结束吧！", "“挂断”", "挂了吧...", "不用聊了。", "挂了\t", " 「 挂了 」 "]) {
      expect(isHangUpUtterance(text), text).toBe(true);
    }
    expect(DEFAULT_HANG_UP_CONFIG.phrases).toEqual(["结束通话", "结束吧", "挂断", "挂了吧", "不用聊了", "挂了"]);
  });

  it("never hangs up on negations, questions, reversed orders or sentences with extra content", () => {
    const rejected = [
      "不要结束", "别挂", "别挂断", "不用挂", "不结束", "结束了吗", "结束了吗？", "什么时候结束", "结束什么",
      "挂了吗", "挂了吗？", "挂什么", "不用聊了吗", "不用聊了吗？", "还没结束", "先别挂", "不要结束通话",
      "结束通话吗", "可以结束通话吗", "挂了吧？", "挂了吧？ ", " “挂了吧？” ", "挂了?", "挂了吧?。", "结束通话？？",
      "好的，结束通话，谢谢", "结束通话吧", "我想结束通话", "先别结束通话", "挂了。谢谢", "挂了，拜拜", "不用聊了吧",
      "那你挂了吧", "要不结束吧", "还没挂断", "别结束吧", "不用结束通话", "结束通话好吗", "",
    ];
    for (const text of rejected) expect(isHangUpUtterance(text), text).toBe(false);
  });

  it("keeps hang-up commands disjoint from barge-in cues and accepts configured phrases", () => {
    for (const phrase of DEFAULT_HANG_UP_CONFIG.phrases) expect(isBargeInUtterance(phrase), phrase).toBe(false);
    for (const cue of ["先打断", "打断", "停一下", "停", "先停", "打住", "别说了", "等一下", "暂停"]) {
      expect(isHangUpUtterance(cue), cue).toBe(false);
    }
    const custom = { phrases: ["就这样吧"] };
    expect(isHangUpUtterance("就这样吧。", custom)).toBe(true);
    expect(isHangUpUtterance("就这样吧？", custom)).toBe(false);
    expect(isHangUpUtterance("结束通话", custom)).toBe(false);
  });
});

describe("starting the audio of a China-hosted call", () => {
  function fakeContext(state: AudioContextState, resume: () => Promise<void>) {
    const node = { connect() {}, disconnect() {}, start() {}, stop() {}, onended: null as null | (() => void) };
    return {
      state,
      currentTime: 0,
      sampleRate: 16_000,
      destination: {},
      resume,
      close: async () => {},
      createBuffer: () => ({ copyToChannel() {}, duration: 0 }),
      createBufferSource: () => node,
      createGain: () => ({ connect() {}, gain: { value: 0 } }),
      createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
      createScriptProcessor: () => ({ connect() {}, disconnect() {}, onaudioprocess: null }),
    } as unknown as AudioContext;
  }

  class FakeSocket {
    static readonly OPEN = 1;
    readyState = 0;
    binaryType = "arraybuffer";
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    readonly sent: unknown[] = [];
    send(data: unknown) { this.sent.push(data); }
    close() { this.readyState = 3; }
    deliver(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
  }

  it("resumes the suspended player when the provider is ready", async () => {
    const { openDomesticAudio } = await import("./live-domestic-call");
    const resume = vi.fn(async () => {});
    const socket = new FakeSocket();
    const audio = await openDomesticAudio(
      { botId: "bot1", threadId: "t1" },
      { onReady() {}, onCaption() {}, onInterrupted() {}, onEnded() {} },
      {
        socket: () => socket as unknown as WebSocket,
        audioContext: () => fakeContext("suspended", resume),
        getUserMedia: async () => ({ getTracks: () => [] }) as unknown as MediaStream,
      },
    );
    socket.readyState = FakeSocket.OPEN;
    socket.deliver({ kind: "ready", provider: "MOSS-Live", inputRate: 16_000, outputRate: 48_000 });
    await Promise.resolve();
    await Promise.resolve();
    expect(resume).toHaveBeenCalled();
    audio.hangUp();
  });
});
